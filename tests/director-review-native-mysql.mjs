import {photoCases} from './helpers/director-reference-cases.mjs';
// Explicit native test using a private initialized daemon and an owned loopback port.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {fixture,imported} from './helpers/project-video-desktop-fixture.mjs';
import {startOwnedNativeMysql,activateAndRestart} from './helpers/mysql-activate.mjs';
import {assertOwnedMysqlTarget} from './helpers/mysql-target-guard.mjs';
import {MysqlStorage} from '../server/mysql.mjs';
import {Projects} from '../server/projects.mjs';
import {ProjectAssets} from '../server/project-assets/store.mjs';
import {StoryboardDatabase} from '../server/storyboard/database.mjs';
import {createStoryboardVideo} from '../server/storyboard-video/index.mjs';
import {ProjectVideos} from '../server/project-videos/store.mjs';
import {DirectorReview,reviewSchemaReady} from '../server/director-review/store.mjs';
import {ensureReviewSchema} from '../server/director-review/schema.mjs';
import {reviewBackup} from '../server/director-review/backup.mjs';

test('isolated native MySQL conversion retains director versions, timing, snapshots and receipts', {timeout:90000},async t=>{
  const binary=process.env.DIRECTOR_REVIEW_MYSQLD;
  assert.ok(binary&&path.isAbsolute(binary),'Select an explicit native mysqld with DIRECTOR_REVIEW_MYSQLD');
  const cleanups=[];
  const f=await fixture({after:fn=>cleanups.push(fn)});
  let owned,next;
  try {
    owned=await startOwnedNativeMysql(binary);
    const dbname=await owned.schema('director_review'),config=owned.config(dbname);
    assertOwnedMysqlTarget(config,owned.config(dbname));
    assert.equal(await fs.realpath(owned.inventory.server.datadir),path.join(owned.directory,'mysql'));
    const storage=await new MysqlStorage(f.lib.dataDir).init();storage.attach(f.lib);
    ensureReviewSchema(f.lib.db);
    const source=await imported(f),p=f.project.id,s=source.id;
    const review=new DirectorReview(f.catalog,{libraryId:()=>storage.sourceId});
    const {sourceRevision}=await review.entry(p,s);
    const input={requestId:randomUUID(),expectedSourceRevision:sourceRevision,expectedContentVersionId:null,includeFrameIndex:false};
    const complete=async op=>{
      for(let i=0;i<250;i++){
        const r=review.operation(p,s,op);
        if(!['queued','running'].includes(r.status)){assert.equal(r.status,'succeeded',JSON.stringify(r));return r;}
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      assert.fail('Owned operation did not settle');
    };
    const identity=await complete(review.prepare(p,s,input).operationId),v=identity.contentVersionId;
    const timing=await complete(review.prepare(p,s,{...input,requestId:randomUUID(),expectedContentVersionId:v,includeFrameIndex:true}).operationId);
    assert.ok(timing.timingRevision);
    const frozen=await review.addSnapshot(p,s,v,{requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,actor:{kind:'user'},
      snapshot:{schemaVersion:1,recordMode:'manual_backfill',sourceRecord:{sourceType:'manual_document'},designShots:[],
        storyboardDocument:{text:'合成原稿'},submission:{fullText:'实际合成提交'},
        evidence:{origin:'manual_backfill',verifier:{kind:'user',actorId:'local-user',displayName:'本机用户'},verifiedAt:null,claims:[]}}});
    const expectedContentVersionId=v;
    const clip=ticks=>({ticks:String(ticks),timeBase:{num:'1',den:'8'}});
    const mappingInput={requestId:randomUUID(),expectedContentVersionId,expectedRevision:0,
      snapshotId:frozen.snapshot.id,timingRevision:timing.timingRevision,segments:[{id:randomUUID(),
        range:{start:clip(0),endExclusive:clip(1)},frameRange:{startFrame:0,endFrameExclusive:1},state:'corrected',
        basis:'manual_observation',designShotIds:[],note:'原生 MySQL 合成段'}],shotCoverage:[]};
    const mapping=review.edits.replaceMapping(p,s,v,mappingInput).mapping;
    const noteInput={requestId:randomUUID(),expectedContentVersionId,clientNoteId:randomUUID(),kind:'marker',text:'',
      capture:{time:clip(0),mappingId:mapping.id,snapshotId:frozen.snapshot.id,timingRevision:timing.timingRevision,
        frameObservation:'presented',observedFrameIndex:0,selectedDesignShotIds:[]}};
    const {note}=await review.edits.addNote(p,s,v,noteInput);
    const before=reviewBackup(f.lib.db);
    next=await activateAndRestart({storage,lib:f.lib,config,rebuild:(lib,newStorage)=>{
      new Projects(lib).init();
      const assets=new ProjectAssets(lib).init(),board=new StoryboardDatabase(lib,assets).init();
      const entry=createStoryboardVideo({lib,storyboards:board,command:'ffprobe',instanceId:f.entry.bindingV2.instanceId});
      const catalog=new ProjectVideos(entry.store,{directory:f.catalog.directory,desktopNative:f.native});
      return {board,entry,catalog,review:new DirectorReview(catalog,{libraryId:()=>newStorage.sourceId})};
    }});
    assert.equal(next.lib.db.kind,'mysql');
    assert.ok(reviewSchemaReady(next.lib.db));
    assert.deepEqual(reviewBackup(next.lib.db),before);
    const owner=next.owners.review;
    assert.equal((await owner.entry(p,s)).currentContentVersionId,v);
    assert.equal(owner.snapshot(p,s,v,frozen.snapshot.id).submission.fullText,'实际合成提交');
    assert.equal(owner.getTiming(p,s,v,timing.timingRevision).timing.totalFrames,32);
    assert.equal(owner.receipt(p,s,null,'prepare',input.requestId).receipt.operationId,identity.operationId);
    assert.deepEqual(owner.edits.mapping(p,s,v),mapping);
    assert.deepEqual(owner.edits.noteByClient(p,s,v,noteInput.clientNoteId),{note});
    const noteRevision={requestId:randomUUID(),expectedContentVersionId,expectedRevision:1,kind:'observation',text:'MySQL 回读后修改'};
    const amended=owner.edits.reviseNote(p,s,v,note.id,noteRevision).note;
    assert.equal(amended.revision,2);
    assert.deepEqual(owner.edits.reviseNote(p,s,v,note.id,noteRevision),{note:amended,replayed:true});
    const updated=owner.edits.replaceMapping(p,s,v,{...mappingInput,requestId:randomUUID(),expectedRevision:1,segments:[]});
    assert.equal(updated.mapping.revision,2);
    assert.equal(owner.edits.noteByClient(p,s,v,noteInput.clientNoteId).note.currentResolution.changedSinceCapture,true);
    const [{status:a},{status:b}]=await Promise.allSettled([1,2].map(text=>Promise.resolve().then(()=>
      owner.edits.reviseNote(p,s,v,note.id,{...noteRevision,text:String(text),requestId:randomUUID(),expectedRevision:2}))));
    assert.deepEqual([a,b].sort(),['fulfilled','rejected']);
    next.owners.board.validateBackup(next.owners.board.backup());
    await photoCases(owner,p,s,v,f.dir,next.owners.board);
    t.diagnostic('Actual native MySQL 8.2 conversion and fresh owner read-back passed');
  } finally {
    try{
      if(next){
        await next.owners.catalog.close();await next.owners.entry.close();
        await next.lib.db.closeNormally();
      }
    }finally{
      try{for(const run of cleanups)await run();}finally{if(owned)await owned.finish();}
    }
  }
});
