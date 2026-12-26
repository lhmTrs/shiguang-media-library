import {photoHttp} from './helpers/director-photo-http.mjs';
import {photoProof} from '../server/director-review/reference-photos.mjs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import test from 'node:test';
import path from 'node:path';
import net from 'node:net';
import {createShutdownClient} from '../scripts/shutdown-client.mjs';
import {readShutdownReceipt} from '../server/application-shutdown.mjs';
import {fixture,imported,initialize,replaceBytes} from './helpers/project-video-desktop-fixture.mjs';
import {DirectorReview,reviewSchemaReady} from '../server/director-review/store.mjs';
import {ensureReviewSchema,reviewSchema} from '../server/director-review/schema.mjs';
import {normalizeProbe,resolveTime} from '../server/director-review/timing.mjs';
import {reviewBackup,restoreReviewRows,validateReviewBackup} from '../server/director-review/backup.mjs';
import {compareTime,digest,sha256} from '../server/director-review/model.mjs';

const clipTime=(ticks,den=24)=>({ticks:String(ticks),timeBase:{num:'1',den:String(den)}});
const sha='a'.repeat(64);
const libraryId=randomUUID();
const pauses=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function settled(review,p,s,op) {
  for(let i=0;i<200;i++){
    const result=review.operation(p,s,op);
    if(!['queued','running'].includes(result.status)){assert.equal(result.status,'succeeded',JSON.stringify(result));return result;}
    await pauses(30);
  }
  assert.fail('Prepared operation did not settle');
}
function draft(shotId, extra={}) {
  const fullText='全片\r\n镜头甲\n';
  return {schemaVersion:1,recordMode:'manual_backfill',sourceRecord:{sourceType:'manual_document',label:'合成稿'},
    designShots:[{id:shotId,shotNumber:'7',title:'合成镜头',intent:null,original:{text:'屋脊'} ,plannedInClip:{
      start:'375',end:'458',timeBase:{num:'1',den:'24'}}}],
    storyboardDocument:{text:'合成正文\r\n第一镜'},
    submission:{fullText,segmentation:{mode:'verified_ranges',globalRanges:[{startByte:0,endByte:8}],
      shotRanges:[{shotId,ranges:[{startByte:8,endByte:Buffer.byteLength(fullText)}]}]}},
    evidence:{origin:'manual_backfill',verifier:{kind:'agent',actorId:'fixture-agent',displayName:'合成代理'},
      verifiedAt:Date.now(),claims:[{fieldPath:'submission.fullText',state:'verified',basisLabel:'合成回执'}]},...extra};
}
function oldTables(f){
  return Object.fromEntries(['storyboard_documents','storyboard_versions','storyboard_video_plans',
    'storyboard_video_takes','project_video_prompts','project_video_records'].map(t=>[t,f.lib.db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()]));
}
function encode(f) {
  const video=f.file+'.track.mp4';
  const run=args=>{
    const result=spawnSync('ffmpeg',['-nostdin','-y','-v','error',...args]);
    assert.equal(result.status,0,result.stderr.toString());
  };
  run(['-f','lavfi','-i','color=s=64x64:r=24','-frames:v','529','-c:v','libx264','-pix_fmt','yuv420p',
    '-threads','1',video]);
  run(['-i',video,'-f','lavfi','-i','anullsrc=r=48000:cl=mono','-t','22.08',
    '-c:v','copy','-c:a','aac','-movflags','+faststart',f.file]);
}

test('real video preparation is split, frame boundaries are exact, and immutable originals survive backup',async t=>{
  const f=await fixture(t);encode(f);f.bytes=await fs.readFile(f.file);
  const source=await imported(f),p=f.project.id,s=source.id;
  const imageDir=path.join(f.dir,'owned-stills');
  await fs.mkdir(imageDir);
  const imageFile=path.join(imageDir,'机位.png');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64');
  await fs.writeFile(imageFile,png);
  const root=await f.lib.addRoot(imageDir,'photo'),scan=f.lib.scan(root.id);
  for(let i=0;scan.status==='running'&&i<100;i++)await pauses(20);
  assert.equal(scan.status,'done');
  const mediaId=f.lib.db.prepare('SELECT id FROM assets WHERE root_id=?').get(root.id).id;
  const img=await f.assets.create({project_id:p,kind:'scene',name:'合成机位'});
  img.images.push({id:randomUUID(),look_id:null,media_asset_id:mediaId,reference_type:'参考',purpose:'合成机位',locks:'',ignores:'',
    confirmed:true,archived_at:null,crop:{x:50,y:50,zoom:1}});
  img.default_image_id=img.images[0].id;
  await f.assets.save(img.id,img,img.revision);
  const ref={assetId:img.id,assetVersionId:f.assets.versions(img.id)[0].id,sha256:sha256(png),originalLabel:'原机位'};

  initialize(f);
  const before=digest(oldTables(f)), originalHash=sha256(await fs.readFile(source.path));
  const review=new DirectorReview(f.catalog,{libraryId:()=>libraryId});
  assert.equal(reviewSchemaReady(f.lib.db),false);
  assert.equal((await review.entry(p,s)).previewAvailable,true);
  await assert.rejects(review.versions(p,s),{code:'REVIEW_STORAGE_UNAVAILABLE'});
  assert.equal(Object.hasOwn(f.storyboards.backup(),'director_review'),false);
  ensureReviewSchema(f.lib.db);
  ensureReviewSchema(f.lib.db);
  const entry=await review.entry(p,s);
  assert.equal(entry.contentIdentityState,'unverified');
  const body={requestId:randomUUID(),expectedSourceRevision:entry.sourceRevision,expectedContentVersionId:null,includeFrameIndex:false};
  const accepted=review.prepare(p,s,body);
  assert.equal(accepted.status,'queued');
  assert.equal(review.prepare(p,s,body).replayed,true);
  assert.throws(()=>review.prepare(p,s,{...body,expectedSourceRevision:entry.sourceRevision+1}),{code:'REVIEW_REQUEST_CONFLICT'});
  const identity=await settled(review,p,s,accepted.operationId);
  const v=identity.contentVersionId;
  assert.equal(identity.timingRevision,null);
  assert.equal((await review.entry(p,s)).currentContentVersionId,v);
  assert.equal(review.getTiming(p,s,v).timing.state,'not_prepared');
  const empty=await review.workspace(p,s,v,clipTime(375));
  assert.equal(empty.snapshotSummary,null);
  assert.equal(empty.notes.state,'ready');
  const reused=await review.photos.resolve(p,s,v,{sha256:ref.sha256,byteSize:png.length,proof:photoProof([libraryId,p,s,v],png)});
  assert.equal(reused.ref.assetVersionId,ref.assetVersionId);
  const request={requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,actor:{kind:'user'},snapshot:draft(randomUUID(),{references:{orderVersion:'src-v1',items:[{...ref,order:1,role:'reference'}]}})};
  const saved=await review.addSnapshot(p,s,v,request);
  assert.equal(saved.snapshot.createdBy.kind,'user');
  const reference=saved.snapshot.references.items[0];
  assert.equal(reference.availability,'available');
  const key=reference.previewUrl.split('/').at(-1).split('?')[0];
  assert.deepEqual((await review.image(p,s,v,saved.snapshot.id,key,false)).bytes,png);
  await fs.writeFile(imageFile,Buffer.alloc(png.length));
  await assert.rejects(review.image(p,s,v,saved.snapshot.id,key,false),{code:'REVIEW_CONTENT_CHANGED'});
  assert.equal(saved.snapshot.submission.fullText,'全片\r\n镜头甲\n');
  const workspace=await review.workspace(p,s,v,clipTime(375));
  assert.equal(workspace.currentContext.resolution,'estimated');
  assert.equal(workspace.currentContext.submission.shotText,'镜头甲\n');
  const noShot=await review.workspace(p,s,v,clipTime(10));
  assert.equal(noShot.currentContext.resolution,'unmapped');
  assert.equal(noShot.currentContext.submission.fullText,'全片\r\n镜头甲\n');
  await assert.rejects(review.addSnapshot(p,s,v,{...request,requestId:randomUUID()}),{code:'REVIEW_REVISION_CONFLICT'});
  assert.equal((await review.addSnapshot(p,s,v,request)).replayed,true);
  const wrong=structuredClone(request);wrong.requestId=randomUUID();wrong.expectedRevision=1;
  wrong.snapshot.submission.segmentation.shotRanges[0].ranges[0].startByte=9;
  await assert.rejects(review.addSnapshot(p,s,v,wrong),{code:'REVIEW_INVALID_INPUT'});
  const second=review.prepare(p,s,{...body,requestId:randomUUID(),expectedContentVersionId:v,includeFrameIndex:true});
  const indexed=await settled(review,p,s,second.operationId);
  const {timing,frames}=review.getTiming(p,s,v,indexed.timingRevision);
  assert.equal(timing.precision,'frame_index_verified',JSON.stringify(timing));
  assert.equal(timing.totalFrames,529);
  assert.equal(compareTime(timing.videoEnd,clipTime(529)),0);
  assert.equal(compareTime(timing.containerEnd,timing.videoEnd),1);
  for(const frame of [374,375,433,457,458,528]) assert.equal(resolveTime(timing,frames,clipTime(frame)).frameIndex,frame);
  assert.equal(resolveTime(timing,frames,clipTime(529)).frameIndex,null);
  assert.equal(resolveTime(timing,frames,clipTime(22080,1000)).atVideoEnd,true);
  const opened=await review.openMedia(p,s,v);await review.media.release(opened.handle);
  assert.throws(()=>review.snapshot(f.other.id,s,v,saved.snapshot.id),{code:'REVIEW_NOT_FOUND'});
  assert.equal(digest(oldTables(f)),before);
  assert.equal(sha256(await fs.readFile(source.path)),originalHash);
  const backup=f.storyboards.backup();
  f.storyboards.validateBackup(backup);
  const counterfeit=structuredClone(backup.director_review);
  const indexedRow=counterfeit.director_review_timings[0],changedTiming=JSON.parse(indexedRow.data_json);
  changedTiming.frames[1].start.ticks='99999';
  indexedRow.data_json=JSON.stringify(changedTiming);
  assert.throws(()=>validateReviewBackup(counterfeit,[f.lib.db.prepare('SELECT * FROM media_projects WHERE id=?').get(p)]),{code:'REVIEW_BACKUP_INVALID'});

  const other=await fixture(t);ensureReviewSchema(other.lib.db);
  const reviewed=reviewBackup(f.lib.db);
  validateReviewBackup(reviewed,[f.lib.db.prepare('SELECT * FROM media_projects WHERE id=?').get(p)]);
  other.lib.db.transaction(()=>restoreReviewRows(other.lib.db,reviewed))();
  assert.deepEqual(reviewBackup(other.lib.db),reviewed);
  assert.equal(JSON.parse(other.lib.db.prepare('SELECT data_json FROM director_review_versions WHERE id=?').get(v).data_json).registration,undefined);
  await replaceBytes(f,source);
  assert.equal((await review.entry(p,s)).contentIdentityState,'changed');
  await assert.rejects(review.openMedia(p,s,v),{code:'REVIEW_CONTENT_CHANGED'});
  assert.equal(review.snapshot(p,s,v,saved.snapshot.id).submission.fullText,'全片\r\n镜头甲\n');
  assert.equal(digest(oldTables(f)),before);

});


test('variable PTS and fraction bounds are exact, while missing or contradictory timing downgrades',()=>{
  const stream={index:0,time_base:'1/24000',r_frame_rate:'24000/1001',avg_frame_rate:'24000/1001',duration_ts:4004};
  const raw={streams:[stream],format:{duration:'0.200000'},frames:[
    {pts:-1001,duration:1001,key_frame:1},{pts:0,duration:2002},{pts:2002,duration:1001}]};
  const {timing,frames}=normalizeProbe(raw,sha);
  assert.equal(timing.frameRateMode,'vfr');
  assert.equal(timing.totalFrames,3);
  assert.equal(timing.originalStartPts,'-1001');
  assert.equal(resolveTime(timing,frames,clipTime(1001,24000)).frameIndex,1);
  assert.equal(resolveTime(timing,frames,clipTime(4004,24000)).frameIndex,null);
  const incomplete=normalizeProbe({...raw,frames:[{duration:1}]},sha);
  assert.equal(incomplete.timing.precision,'time_only');
  assert.deepEqual(incomplete.frames,[]);
  const fractional=normalizeProbe({...raw,streams:[{...stream,duration_ts:2002}],frames:[{pts:0,duration:1001},{pts:1001,duration:1001}]},sha);
  assert.equal(fractional.timing.frameRateMode,'cfr');
  assert.deepEqual(fractional.timing.nominalFrameRate,{num:'24000',den:'1001'});
});

test('application serves the version-pinned range through its ordinary session and library gates',{timeout:60000},async t=>{
  const f=await fixture(t),source=await imported(f),p=f.project.id,s=source.id;
  const slot=net.createServer();
  slot.listen(0,'127.0.0.1');await once(slot,'listening');
  const port=slot.address().port;
  assert.ok(port!==4317&&port!==3306);
  await new Promise(resolve=>slot.close(resolve));
  const home=path.join(f.dir,'profile');await fs.mkdir(home);
  const data=path.join(f.dir,'data'),origin='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,HOME:home,USERPROFILE:home,
    LOCALAPPDATA:path.join(home,'local'),MEDIA_DATA_DIR:data,MEDIA_PERSONAL_ITEM_DIR:path.join(f.dir,'owned'),
    MEDIA_UPDREAM_QUEUE_DIR:path.join(f.dir,'absent-queue'),SHIGUANG_CLOUD_RELEASE_CONFIG:path.join(f.dir,'absent-config'),
    MEDIA_SKIP_IMPORT:'1',MEDIA_SKIP_RECONCILE:'1',MEDIA_NO_WATCH:'1',MEDIA_CODEX_AUTOCONNECT:'0',
    MEDIA_DISABLE_DESKTOP_NATIVE:'1',SHIGUANG_AUDIO_ANALYSIS:'0',CONTAINER:'1',PORT:String(port)},
    stdio:['ignore','pipe','pipe'],windowsHide:true});
  let record,logs='',ended=false;
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>logs=(logs+b).slice(-4000));
  const exit=once(child,'exit');child.once('exit',()=>ended=true);
  try {
    for(let i=0;i<250&&!record;i++){
      if(ended)throw Error(logs);
      try{const r=JSON.parse(await fs.readFile(path.join(data,'server.json'),'utf8'));if(r.pid===child.pid)record=r;}catch{}
      if(!record)await pauses(50);
    }
    assert.equal(record?.url,origin);
    assert.equal(record?.port,port);
    const sr=await fetch(origin+'/api/session'),session=await sr.json(),cookie=sr.headers.get('set-cookie').split(';')[0];
    const P='/api/director-review/projects/'+p+'/videos/'+s;
    const call=(suffix,opts={})=>fetch(origin+P+suffix,{method:opts.method??'GET',headers:{
      ...(opts.noCookie?{}:{cookie}),origin,'X-Local-Token':opts.token??session.token,
      ...(opts.noHeader?{}:{'X-Shiguang-Library-Id':opts.library??session.instanceId}),
      ...(opts.range?{range:opts.range}:{}),...(opts.body?{'Content-Type':'application/json'}:{})},
      ...(opts.body?{body:JSON.stringify(opts.body)}:{})});
    assert.equal((await call('/entry',{noCookie:true})).status,401);
    assert.equal((await call('/entry',{noHeader:true})).status,400);
    assert.equal((await call('/entry',{library:'elsewhere'})).status,409);
    const {sourceRevision}=await (await call('/entry')).json();
    assert.equal(reviewSchemaReady(f.lib.db),false,'server startup must not create review tables');
    const legacyBackup=await fetch(origin+'/api/storyboard/backup',{headers:{cookie}});
    assert.equal(legacyBackup.status,200);
    assert.ok(!Object.hasOwn(await legacyBackup.json(),'director_review'));
    assert.equal((await call('/versions')).status,503);
    ensureReviewSchema(f.lib.db);

    const input={expectedSourceRevision:sourceRevision,expectedContentVersionId:null,includeFrameIndex:false,requestId:randomUUID()};
    assert.equal((await call('/preparations',{method:'POST',body:input,token:'wrong'})).status,403);
    const r=await call('/preparations',{method:'POST',body:input});
    assert.equal(r.status,202,await r.clone().text());
    const accepted=await r.json();let result;
    for(let n=0;n<150;n++){
      result=await (await call('/preparations/'+accepted.operationId)).json();
      if(!['queued','running'].includes(result.status))break;
      await pauses(30);
    }
    assert.equal(result.status,'succeeded',JSON.stringify(result));
    const V='/versions/'+result.contentVersionId;
    const media=await call(V+'/media?libraryId='+session.instanceId,{noHeader:true,range:'bytes=0-7'});
    assert.equal(media.status,206);
    assert.deepEqual(Buffer.from(await media.arrayBuffer()),f.bytes.subarray(0,8));
    const head=await call(V+'/media?libraryId='+session.instanceId,{method:'HEAD',noHeader:true});
    assert.equal(head.headers.get('content-length'),String(f.bytes.length));
    assert.equal((await call(V+'/media?libraryId=other')).status,409);
    const v=result.contentVersionId;
    assert.equal((await call(V+'/notes',{method:'POST',body:{}})).status,400);
    const mappingRequest={requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,
      snapshotId:null,timingRevision:null,segments:[],shotCoverage:[]};
    const mapped=await call(V+'/mapping',{method:'PUT',body:mappingRequest});
    assert.equal(mapped.status,200,await mapped.clone().text());
    const {mapping}=await mapped.json();
    const body={requestId:randomUUID(),expectedContentVersionId:v,clientNoteId:randomUUID(),
      capture:{time:clipTime(0),mappingId:mapping.id},kind:'marker',text:'',category:null};
    assert.equal((await call(V+'/notes',{method:'POST',body,token:'wrong'})).status,403);
    const saved=await call(V+'/notes',{method:'POST',body});
    assert.equal(saved.status,201,await saved.clone().text());
    const {note}=await saved.json();
    assert.equal((await call(V+'/notes',{method:'POST',body})).status,200);
    assert.equal((await call(V+'/notes',{method:'POST',body:{...body,requestId:randomUUID()}})).status,409);
    assert.equal((await (await call(V+'/notes/by-client-id/'+body.clientNoteId)).json()).note.id,note.id);
    const changed=await call(V+'/notes/'+note.id+'/revisions',{method:'POST',body:{requestId:randomUUID(),
      expectedContentVersionId:v,expectedRevision:1,kind:'observation',text:'合成实际观察',category:'unclear'}});
    assert.equal(changed.status,200,await changed.clone().text());
    const history=await (await call(V+'/notes/'+note.id+'/revisions')).json();
    assert.deepEqual(history.items.map(n=>n.text),['','合成实际观察']);
    assert.equal((await (await call(V+'/notes?view=personal&mappingId='+mapping.id)).json()).total,1);
    assert.equal((await (await call(V+'/workspace')).json()).notes.state,'ready');
    await photoHttp({origin,cookie,session,p,s,v,P,V,call,draft});
  } finally {
    if(!ended){
      if(process.platform==='win32'){
        if(!record?.runId){child.unref();child.stdout.unref();child.stderr.unref();throw Error('Owned app identity unavailable');}
        const root=await fs.realpath(path.join(data,record.receiptDirectory));
        const receipt=await createShutdownClient({budgetMs:30000,readReceipt:()=>readShutdownReceipt(root)})
          .stop({url:origin,libraryId:record.instanceId,runId:record.runId,requestId:randomUUID()});
        if(receipt.phase!=='CLOSED_KNOWN'){
          child.unref();child.stdout.unref();child.stderr.unref();throw Error('Owned app shutdown not confirmed');
        }
      }else child.kill('SIGTERM');
    }
    let timer;
    try{assert.deepEqual(await Promise.race([exit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Owned app still running')),12000);})]),[0,null]);}
    finally{clearTimeout(timer);}
  }
});

test('calibration and notes retain independent histories, ownership, receipts and restored data',async t=>{
  const f=await fixture(t);
  encode(f);
  f.bytes=await fs.readFile(f.file);
  const source=await imported(f),p=f.project.id,s=source.id;
  initialize(f);
  const before=digest(oldTables(f));
  const review=new DirectorReview(f.catalog,{libraryId:()=>libraryId});
  // An existing first-batch library remains readable until the explicit upgrade.
  for(const sql of reviewSchema(false).slice(0,4)) f.lib.db.exec(sql);
  const {sourceRevision}=await review.entry(p,s);
  const prep={requestId:randomUUID(),expectedSourceRevision:sourceRevision,expectedContentVersionId:null,includeFrameIndex:false};
  const first=await settled(review,p,s,review.prepare(p,s,prep).operationId);
  const v=first.contentVersionId;
  const legacy=reviewBackup(f.lib.db);
  assert.equal(Object.keys(legacy).length,4);
  assert.equal((await review.workspace(p,s,v,null)).notes.state,'not_implemented');
  assert.throws(()=>review.edits.mapping(p,s,v),{code:'REVIEW_STORAGE_UNAVAILABLE'});
  ensureReviewSchema(f.lib.db);
  ensureReviewSchema(f.lib.db);
  restoreReviewRows(f.lib.db,validateReviewBackup(legacy,[{id:p,project_kind:'normal'}]));
  const second=await settled(review,p,s,review.prepare(p,s,{...prep,requestId:randomUUID(),expectedContentVersionId:v,includeFrameIndex:true}).operationId);
  const firstShot=randomUUID(),secondShot=randomUUID(),missingShot=randomUUID();
  const initial=draft(firstShot);
  initial.designShots.push({id:secondShot,shotNumber:'8',original:{text:'另一镜'}},{id:missingShot,shotNumber:'9',original:null});
  const snapBody={requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,actor:{kind:'user'},snapshot:initial};
  const {snapshot}=await review.addSnapshot(p,s,v,snapBody);
  const edits=review.edits,seg=randomUUID(),extra=randomUUID(),split=randomUUID();
  const corrected=(id,start,end,designShotIds)=>({id,range:{start:clipTime(start),endExclusive:clipTime(end)},
    frameRange:{startFrame:start,endFrameExclusive:end},designShotIds,state:'corrected',basis:'manual_observation',note:''});
  const write={requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,snapshotId:snapshot.id,
    timingRevision:second.timingRevision,segments:[corrected(seg,375,458,[firstShot,secondShot]),
      corrected(split,460,470,[firstShot]),corrected(extra,470,529,[])],
    shotCoverage:[{designShotId:firstShot,status:'corrected',segmentIds:[seg,split]},
      {designShotId:secondShot,status:'corrected',segmentIds:[seg]},
      {designShotId:missingShot,status:'not_generated',segmentIds:[],reason:'逐帧确认缺镜'}]};
  const invalid=structuredClone(write);
  invalid.segments[1]=corrected(split,457,470,[firstShot]);
  assert.throws(()=>edits.replaceMapping(p,s,v,invalid),{code:'REVIEW_INVALID_INPUT'});
  invalid.segments[1]=corrected(split,460,470,[firstShot]);
  invalid.segments[0].frameRange.startFrame=374;
  assert.throws(()=>edits.replaceMapping(p,s,v,invalid),{code:'REVIEW_INVALID_INPUT'});
  assert.equal(edits.mapping(p,s,v).revision,0);
  const mapped=edits.replaceMapping(p,s,v,write).mapping;
  assert.equal(mapped.shotCoverage[2].confirmedBy.actorId,'local-user');
  assert.deepEqual(edits.replaceMapping(p,s,v,write),{mapping:mapped,replayed:true});
  assert.throws(()=>edits.replaceMapping(p,s,v,{...write,segments:[]}),{code:'REVIEW_REQUEST_CONFLICT'});
  assert.throws(()=>edits.replaceMapping(p,s,v,{...write,requestId:randomUUID()}),{code:'REVIEW_REVISION_CONFLICT'});
  const resolve=frame=>edits.resolve(edits.view(p,s,v),clipTime(frame));
  assert.equal(resolve(374).state,'unmapped');
  assert.equal(resolve(375).state,'ambiguous');
  assert.deepEqual(resolve(457).designShotIds,[firstShot,secondShot]);
  assert.equal(resolve(458).state,'unmapped');
  assert.deepEqual(resolve(460).designShotIds,[firstShot]);
  assert.deepEqual(resolve(470).segmentIds,[extra]);
  assert.deepEqual(resolve(470).designShotIds,[]);
  assert.equal(resolve(529).state,'unmapped');

  const marker={requestId:randomUUID(),expectedContentVersionId:v,clientNoteId:randomUUID(),kind:'marker',text:'',category:null,
    capture:{time:clipTime(375),frameObservation:'presented',observedFrameIndex:375,timingRevision:second.timingRevision,
      mappingId:mapped.id,snapshotId:snapshot.id,selectedDesignShotIds:[secondShot]}};
  await assert.rejects(edits.addNote(p,s,v,{...marker,capture:{...marker.capture,observedFrameIndex:374}}),{code:'REVIEW_INVALID_INPUT'});
  const {note}=await edits.addNote(p,s,v,marker);
  assert.equal(note.capture.resolutionAtCapture,'explicit_selection');
  assert.equal(note.currentResolution.changedSinceCapture,false);
  const ordinary={...marker,requestId:randomUUID(),clientNoteId:randomUUID(),
    capture:{time:clipTime(1),backfill:{sourceRevision,preparationOperationId:first.operationId}}};
  await assert.rejects(edits.addNote(p,s,v,ordinary),{code:'REVIEW_NOTE_CAPTURE_UNVERIFIED'});
  const backfill=structuredClone(ordinary);
  backfill.capture.backfill.contentProof={libraryId,projectId:p,sourceId:s,sourceRevision,contentVersionId:v,
    sha256:(await review.versions(p,s)).items[0].sha256};
  const verifiedBackfill=await edits.addNote(p,s,v,backfill);
  assert.equal(verifiedBackfill.note.capture.frameObservation,'unknown');

  const correctedWrite={...write,requestId:randomUUID(),expectedRevision:1,
    segments:[corrected(seg,375,458,[firstShot]),write.segments[1],write.segments[2]],
    shotCoverage:[write.shotCoverage[0],{designShotId:secondShot,status:'uncorrected',segmentIds:[]},write.shotCoverage[2]]};
  const correctedMap=edits.replaceMapping(p,s,v,correctedWrite).mapping;
  const pageArgs={offset:0,limit:100};
  const current=edits.noteByClient(p,s,v,marker.clientNoteId).note;
  assert.deepEqual(current.capture,note.capture);
  assert.deepEqual(current.currentResolution.designShotIds,[firstShot]);
  assert.equal(current.currentResolution.changedSinceCapture,true);
  assert.equal(edits.notes(p,s,v,{...pageArgs,mappingId:mapped.id,designShotId:secondShot}).total,1);
  assert.equal(edits.notes(p,s,v,{...pageArgs,mappingId:correctedMap.id,designShotId:secondShot}).total,0);
  assert.equal(edits.notes(p,s,v,{...pageArgs,remainingAt:clipTime(375)}).total,1);
  const late=await edits.addNote(p,s,v,{...marker,requestId:randomUUID(),clientNoteId:randomUUID()});
  assert.deepEqual(late.note.capture.designShotIdsAtCapture,[secondShot]);
  assert.deepEqual(late.note.currentResolution.designShotIds,[firstShot]);
  const revise={requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:1,kind:'judgment',category:'unclear',
    text:' 怀疑是这里\r\n',selectedDesignShotIds:[]};
  const firstPage=edits.notes(p,s,v,{offset:0,limit:1,mappingId:correctedMap.id});
  const nextPage={offset:1,limit:1,mappingId:correctedMap.id,notesRevision:firstPage.notesRevision};
  assert.equal(edits.notes(p,s,v,nextPage).total,3);
  const amended=edits.reviseNote(p,s,v,note.id,revise).note;
  assert.throws(()=>edits.notes(p,s,v,nextPage),{code:'REVIEW_NOTES_VIEW_CHANGED'});
  assert.deepEqual(amended.capture,note.capture);
  assert.deepEqual(edits.reviseNote(p,s,v,note.id,revise),{note:amended,replayed:true});
  assert.throws(()=>edits.reviseNote(p,s,v,late.note.id,revise),{code:'REVIEW_REQUEST_CONFLICT'});
  assert.throws(()=>edits.reviseNote(p,s,v,note.id,{...revise,requestId:randomUUID()}),{code:'REVIEW_REVISION_CONFLICT'});
  assert.deepEqual(review.receipt(p,s,v,'note.append',marker.requestId).receipt,{note});
  assert.deepEqual(edits.noteHistory(p,s,v,note.id,pageArgs).items.map(n=>n.text),['',revise.text]);
  const latestSnapshot=(await review.addSnapshot(p,s,v,{...snapBody,requestId:randomUUID(),expectedRevision:1})).snapshot;
  assert.notEqual(latestSnapshot.id,snapshot.id);
  const work=await review.workspace(p,s,v,clipTime(375));
  assert.equal(work.snapshotSummary.id,snapshot.id);
  assert.equal(work.currentContext.shot.id,firstShot);
  assert.equal(work.notes.current.total,2);
  const currentPage=edits.notes(p,s,v,{...pageArgs,mappingId:correctedMap.id,currentAt:clipTime(375),
    notesRevision:work.notes.current.notesRevision});
  assert.deepEqual(currentPage.items,work.notes.current.items);
  assert.deepEqual(work.notices,['REVIEW_MAPPING_SNAPSHOT_OUTDATED']);
  assert.equal(digest(oldTables(f)),before);

  for(let revision=2;revision<=52;revision++)
    edits.replaceMapping(p,s,v,{...correctedWrite,requestId:randomUUID(),expectedRevision:revision});
  assert.equal(edits.mappingHistory(p,s,v,{offset:50,limit:10}).total,53);
  assert.deepEqual(edits.mapping(p,s,v,mapped.id),mapped);
  const archive=f.storyboards.backup();
  f.storyboards.validateBackup(archive);
  const tampered=structuredClone(archive.director_review);
  const rows=tampered.director_review_note_revisions;
  const row=rows.find(x=>x.revision===1&&JSON.parse(x.data_json).id===note.id);
  const forged=JSON.parse(row.data_json);forged.capture.snapshotId=randomUUID();row.data_json=JSON.stringify(forged);
  assert.throws(()=>validateReviewBackup(tampered,[{id:p,project_kind:'normal'}]),{code:'REVIEW_BACKUP_INVALID'});
  const target=await fixture(t);
  target.projects.save(target.project.id,{name:'空库夹具的保留项目'});
  target.projects.save(target.other.id,{name:'空库夹具的另一个保留项目'});
  ensureReviewSchema(target.lib.db);
  await target.storyboards.restore(archive);
  const restored=new DirectorReview(target.catalog,{libraryId:()=>randomUUID()});
  assert.deepEqual(reviewBackup(target.lib.db),archive.director_review);
  assert.equal(restored.edits.mapping(p,s,v).revision,53);
  assert.deepEqual(restored.edits.noteHistory(p,s,v,note.id,pageArgs).items.map(n=>n.text),['',revise.text]);
});

test('blind review seals old notes, commits batches atomically, preserves signatures and first answers across restore',async t=>{
  const {startRound,submitRound}=await import('../server/director-review/blind.mjs');
  const f=await fixture(t);encode(f);f.bytes=await fs.readFile(f.file);
  const source=await imported(f),p=f.project.id,s=source.id;
  initialize(f);ensureReviewSchema(f.lib.db);
  const review=new DirectorReview(f.catalog,{libraryId:()=>libraryId}),e=review.edits;
  const {sourceRevision}=await review.entry(p,s);
  const {contentVersionId:v}=await settled(review,p,s,review.prepare(p,s,{
    requestId:randomUUID(),expectedSourceRevision:sourceRevision,expectedContentVersionId:null,includeFrameIndex:false}).operationId);
  const {timingRevision}=await settled(review,p,s,review.prepare(p,s,{
    requestId:randomUUID(),expectedSourceRevision:sourceRevision,expectedContentVersionId:v,includeFrameIndex:true}).operationId);
  const old={requestId:randomUUID(),expectedContentVersionId:v,clientNoteId:randomUUID(),
    capture:{time:clipTime(0)},kind:'marker',text:'Gemini｜prior judgment'};
  const note=(await e.addNote(p,s,v,old)).note;
  assert.equal(note.author.displayName,'Gemini');
  const map=e.replaceMapping(p,s,v,{requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,
    snapshotId:null,timingRevision,segments:[{id:randomUUID(),range:{start:clipTime(0),endExclusive:clipTime(50)},
    frameRange:{startFrame:0,endFrameExclusive:50},designShotIds:[],state:'corrected',basis:'manual_observation',note:'old cut judgment'}],shotCoverage:[]});
  const args=[review,p,s,v],keys=['a','b','c'].map(x=>x.repeat(64));
  const config={expectedContentVersionId:v,participants:['Codex','Gemini'].map((name,i)=>({name,keyHash:sha256(keys[i])})),ownerHash:sha256(keys[2])};
  const start=startRound(...args,config);
  assert.equal(start.state,'collecting');
  assert.deepEqual(startRound(...args,config),start);
  assert.throws(()=>startRound(...args,{...config,ownerHash:sha256('new')}),{status:409});
  const item={frame:4,kind:'observation',text:'first secret',category:'prompt'};
  const submit={requestId:randomUUID(),expectedContentVersionId:v,key:keys[0],items:[item]};
  const post=(body,stage='first')=>submitRound(...args,body,stage);
  assert.throws(()=>post({...submit,key:keys[2]}),{status:403});
  assert.throws(()=>post({...submit,items:[item,{...item,frame:88888}]}),{status:400});
  const locked=post(submit);
  assert.deepEqual(locked,post(submit));
  assert.throws(()=>post({...submit,requestId:randomUUID()}),{status:409});
  assert.throws(()=>post({...submit,requestId:randomUUID(),reason:'early'},'follow'),{status:409});
  const page={limit:100,offset:0};
  assert.equal(e.notes(p,s,v,page).total,0);
  assert.throws(()=>e.noteHistory(p,s,v,note.id,page),{status:423});
  assert.throws(()=>e.noteByClient(p,s,v,note.clientNoteId),{status:423});
  assert.throws(()=>review.receipt(p,s,v,'note.append',old.requestId),{status:423});
  await assert.rejects(e.addNote(p,s,v,old),{status:423});
  const w=await review.workspace(p,s,v,clipTime(4));
  assert.equal(w.blind.state,'collecting');assert.equal(w.notes.current.total,0);
  assert.equal(w.mapping.id,map.mapping.id);
  assert.doesNotMatch(JSON.stringify(w),/old cut judgment|first secret|prior judgment|keyHash/);
  const archive=()=>reviewBackup(f.lib.db);
  const validate=data=>validateReviewBackup(data,[{id:p,project_kind:'normal'}]);
  validate(archive());
  assert.ok(!JSON.stringify(archive()).includes(keys[0]));
  const second=post({...submit,key:keys[1],requestId:randomUUID(),items:[{...item,text:'second'}]});
  assert.equal(second.state,'released');
  const id=locked.receipt.ids[0];
  assert.throws(()=>e.reviseNote(p,s,v,id,{requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:1,kind:'marker',text:'overwrite'}),{code:'REVIEW_NOTE_LOCKED'});
  const follow={...submit,requestId:randomUUID(),reason:'checked frame',items:[{...item,text:'correction'}]};
  assert.deepEqual(post(follow,'follow'),post(follow,'follow'));
  const list=e.notes(p,s,v,page).items;
  assert.equal(list.length,4);
  assert.equal(list.find(n=>n.id===id).author.displayName,'Codex');
  assert.equal(list.find(n=>n.blind?.stage==='follow').blind.reason,follow.reason);
  assert.equal(list.find(n=>n.id===id).text,item.text);
  const copy=validate(archive()), target=await fixture(t);ensureReviewSchema(target.lib.db);
  restoreReviewRows(target.lib.db,copy);
  assert.deepEqual(reviewBackup(target.lib.db),copy);
  const row=copy.director_review_note_revisions.find(x=>JSON.parse(x.data_json).id===id);
  row.data_json=row.data_json.replace('Codex','Claude');
  assert.throws(()=>validate(copy),{code:'REVIEW_BACKUP_INVALID'});
});

test('an explicit clean review may be empty, only the owner can release an incomplete round',async t=>{
  const {startRound,submitRound,round,publicRound}=await import('../server/director-review/blind.mjs');
  const f=await fixture(t);encode(f);f.bytes=await fs.readFile(f.file);
  const source=await imported(f),p=f.project.id,s=source.id;
  initialize(f);ensureReviewSchema(f.lib.db);
  const review=new DirectorReview(f.catalog,{libraryId:()=>libraryId});
  const {sourceRevision}=await review.entry(p,s);
  const prepare=async v=>settled(review,p,s,review.prepare(p,s,{requestId:randomUUID(),expectedSourceRevision:sourceRevision,
    expectedContentVersionId:v,includeFrameIndex:v!==null}).operationId);
  const {contentVersionId:v}=await prepare(null);
  const args=[review,p,s,v],key='a'.repeat(64),owner='b'.repeat(64);
  const config={expectedContentVersionId:v,ownerHash:sha256(owner),participants:[
    {keyHash:sha256(key),name:'Codex'},{keyHash:sha256('c'.repeat(64)),name:'Gemini'}]};
  assert.throws(()=>startRound(...args,config),{status:409});
  await prepare(v);
  assert.throws(()=>startRound(...args,{...config,participants:[config.participants[0],config.participants[0]]}),{status:400});
  startRound(...args,config);
  const body={key,expectedContentVersionId:v,requestId:randomUUID(),items:[]};
  assert.throws(()=>submitRound(...args,body,'first'),{status:400});
  const done=submitRound(...args,{...body,noIssues:true},'first');
  assert.equal(done.state,'collecting');
  assert.ok(done.participants[0].submitted);
  const stop={key,expectedContentVersionId:v,reason:'未收齐，人工终止'};
  assert.throws(()=>submitRound(...args,stop,'stop'),{status:403});
  assert.equal(publicRound(round(...args)).state,'collecting');
  const result=submitRound(...args,{...stop,key:owner},'stop');
  assert.equal(result.state,'incomplete');
  assert.equal(result.stopReason,stop.reason);
  assert.throws(()=>submitRound(...args,{...body,noIssues:true,key:'c'.repeat(64)},'first'),{status:409});
  validateReviewBackup(reviewBackup(f.lib.db),[{id:p,project_kind:'normal'}]);
});
