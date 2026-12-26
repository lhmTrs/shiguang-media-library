import {assertOpen,neutralMapping,publicRound,round,roundActive,startRound,submitRound} from './blind.mjs';
import {pipeline} from 'node:stream/promises';
import {exportPhotos,restorePhotos} from './reference-pack.mjs';
import express from 'express';
import {compareTime,counter,decimalInteger,fail,hashOK,sha256,invalid,time,uuid} from './model.mjs';
import {resolveTime} from './timing.mjs';
import {shotContext} from './snapshot.mjs';

const P='/projects/:projectId/videos/:sourceId';
const V=P+'/versions/:contentVersionId';
const target=(q,t='ticks')=>time({ticks:q[t],timeBase:{num:q.timeBaseNum,den:q.timeBaseDen}},'time');
const paging=(q,key,fallback)=>q[key]===undefined?fallback:counter(Number(decimalInteger(q[key],key)),key);
const pages=q=>{
  const offset=paging(q,'offset',0),limit=paging(q,'limit',100);
  if(limit<1||limit>500) invalid('limit');
  return {offset,limit};
};
const mappingId=q=>q.mappingId==='null'?null:q.mappingId===undefined?undefined:uuid(q.mappingId,'mappingId');
function noteQuery(q) {
  const start=q.startTicks===undefined?null:target(q,'startTicks');
  const end=q.endTicks===undefined?null:target(q,'endTicks');
  if(start&&end&&compareTime(start,end)>=0) invalid('endTicks');
  if(q.view!==undefined&&!['director','personal'].includes(q.view)) invalid('view');
  if(q.designShotId!==undefined&&(typeof q.designShotId!=='string'||q.designShotId.length>128||!q.designShotId)) invalid('designShotId');
  if(q.segmentId!==undefined) uuid(q.segmentId,'segmentId');
  if(q.currentAtTicks!==undefined&&q.remainingAtTicks!==undefined) invalid('currentAtTicks');
  if(q.notesRevision!==undefined&&!hashOK(q.notesRevision)) invalid('notesRevision');
  return {...pages(q),mappingId:mappingId(q),personal:q.view==='personal',start,end,
    designShotId:q.designShotId,segmentId:q.segmentId,notesRevision:q.notesRevision,
    currentAt:q.currentAtTicks===undefined?null:target(q,'currentAtTicks'),
    remainingAt:q.remainingAtTicks===undefined?null:target(q,'remainingAtTicks')};
}
export function directorReviewRouter(store,{sendMedia,activity=fn=>fn()}) {
  const router=express.Router();
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    const h=req.get('X-Shiguang-Library-Id');
    const media=['GET','HEAD'].includes(req.method)&&/^\/projects\/[^/]+\/videos\/[^/]+\/versions\/[^/]+\/(?:media|snapshots\/[^/]+\/images\/[^/]+)\/?$/.test(req.path);
    const q=media?req.query.libraryId:undefined;
    const library=h??q;
    if(library===undefined) return next(Object.assign(Error('缺少素材库身份'),{code:'REVIEW_INVALID_INPUT',status:400}));
    if(typeof library!=='string'||library!==store.libraryId()||q!==undefined&&q!==library)
      return next(Object.assign(Error('素材库身份不一致'),{code:'REVIEW_LIBRARY_CHANGED',status:409}));
    next();
  });
  router.use(express.json({limit:'2200kb'}));
  const route=(method,url,fn)=>router[method](url,(req,res,next)=>{
    const {projectId:p,sourceId:s,contentVersionId:v}=req.params;
    try{Promise.resolve(activity(()=>store.media.track(()=>fn(req,res,p,s,v)))).catch(next);}catch(e){next(e);}
  });
  route('get','/reference-pack',async(_req,res)=>{
    res.type('application/octet-stream');
    await pipeline(exportPhotos(store),res);
  });
  route('post','/reference-pack',async(req,res)=>{
    if(!req.is('application/octet-stream'))invalid('pack');
    res.json(await restorePhotos(store,req));
  });
  route('get',P+'/entry',async(_req,res,p,s)=>res.json(await store.entry(p,s)));
  route('get',P+'/versions',async(_req,res,p,s)=>res.json(await store.versions(p,s)));
  route('post',P+'/preparations',(req,res,p,s)=>{
    const {replayed,...result}=store.prepare(p,s,req.body);
    res.status(replayed?200:202).json(result);
  });
  route('get',P+'/preparations/:operationId',(req,res,p,s)=>res.json(store.operation(p,s,req.params.operationId)));
  route('get',P+'/requests/:requestId',(req,res,p,s)=>{
    if(req.query.operation!=='prepare') invalid('operation');
    res.json(store.receipt(p,s,null,'prepare',req.params.requestId));
  });
  route('get',V+'/requests/:requestId',(req,res,p,s,v)=>{
    store.version(p,s,v);
    const op=req.query.operation;
    if(!['snapshot.append','mapping.replace','note.append','note.revise'].includes(op)) invalid('operation');
    res.json(store.receipt(p,s,v,op,req.params.requestId));
  });
  route('get',V+'/timing',(req,res,p,s,v)=>res.json(store.getTiming(p,s,v,req.query.timingRevision).timing));
  route('get',V+'/frames',(req,res,p,s,v)=>{
    if(req.query.timingRevision===undefined) invalid('timingRevision');
    const {timing,frames}=store.getTiming(p,s,v,req.query.timingRevision);
    if(!timing.frameIndexAvailable) fail('REVIEW_FRAME_INDEX_UNAVAILABLE','这条视频尚无已核准的帧索引',409);
    const offset=paging(req.query,'offset',0), limit=paging(req.query,'limit',100);
    if(limit<1||limit>1000) invalid('limit');
    res.json({timingRevision:timing.timingRevision,total:frames.length,offset,limit,items:frames.slice(offset,offset+limit)});
  });
  route('get',V+'/resolve-time',(req,res,p,s,v)=>{
    const {timing,frames}=store.getTiming(p,s,v,req.query.timingRevision);
    return res.json(resolveTime(timing,frames,target(req.query)));
  });
  route('post',V+'/reference-images/resolve',async(req,res,p,s,v)=>{
    res.json(await store.photos.resolve(p,s,v,req.body));
  });
  route('put',V+'/reference-images/:sha256',async(req,res,p,s,v)=>{
    const result=await store.photos.upload(p,s,v,req.params.sha256,req.get('X-Review-Upload-Id'),async size=>{
      if(!req.is('application/octet-stream')||Number(req.get('Content-Length'))!==size)invalid('image');
      const chunks=[];
      let length=0;
      for await(const chunk of req){
        length+=chunk.length;
        if(length>size)invalid('image');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    });
    res.status(result.state==='stored'?201:200).json(result);
  });
  route('get',V+'/snapshots',(_req,res,p,s,v)=>res.json(store.snapshots(p,s,v)));
  route('get',V+'/snapshots/:snapshotId',(req,res,p,s,v)=>res.json(store.snapshot(p,s,v,req.params.snapshotId)));
  route('get',V+'/snapshots/:snapshotId/shots/:shotId/context',(req,res,p,s,v)=>{
    const snapshot=store.snapshot(p,s,v,req.params.snapshotId);
    const shot=snapshot.designShots.find(x=>x.id===req.params.shotId);
    if(!shot) fail('REVIEW_NOT_FOUND','未找到这份快照中的镜头',404);
    return res.json(shotContext(snapshot,shot));
  });
  route('post',V+'/snapshots',async(req,res,p,s,v)=>{
    const {replayed,...result}=await store.addSnapshot(p,s,v,req.body);
    return res.status(replayed?200:201).json(result);
  });
  const edits=store.edits;
  route('get',V+'/blind',(_req,res,p,s,v)=>{
    edits.require(p,s,v);
    res.json(publicRound(round(store,p,s,v)));
  });
  route('post',V+'/blind/start',(req,res,p,s,v)=>res.json(startRound(store,p,s,v,req.body)));
  route('post',V+'/blind/verify',(req,res,p,s,v)=>{
    edits.require(p,s,v);
    const r=round(store,p,s,v);
    if(req.body?.expectedContentVersionId!==v||!hashOK(req.body?.key)||
      !r?.participants.some(m=>m.name===req.body.name&&m.keyHash===sha256(req.body.key)))fail('REVIEW_BLIND_FORBIDDEN','管理码不匹配。',403);
    res.json(publicRound(r));
  });
  for(const step of ['first','follow','stop']){
    route('post',V+'/blind/'+step,(req,res,p,s,v)=>res.json(submitRound(store,p,s,v,req.body,step)));
  }
  const display=(p,s,v,m)=>roundActive(round(store,p,s,v))?neutralMapping(m):m;
  route('get',V+'/mapping',(_req,res,p,s,v)=>res.json(display(p,s,v,edits.mapping(p,s,v))));
  route('get',V+'/mapping/revisions',(req,res,p,s,v)=>res.json(store.read(()=>{assertOpen(store,p,s,v);return edits.mappingHistory(p,s,v,pages(req.query));})));
  route('get',V+'/mapping/revisions/:mappingId',(req,res,p,s,v)=>res.json(display(p,s,v,edits.mapping(p,s,v,req.params.mappingId))));
  route('put',V+'/mapping',(req,res,p,s,v)=>{
    const {replayed,...result}=edits.replaceMapping(p,s,v,req.body);
    return res.json(result);
  });
  route('get',V+'/resolve-context',(req,res,p,s,v)=>res.json(store.read(()=>
    edits.resolve(edits.view(p,s,v,mappingId(req.query)),target(req.query)))));
  route('get',V+'/notes',(req,res,p,s,v)=>res.json(store.read(()=>edits.notes(p,s,v,noteQuery(req.query)))));
  route('get',V+'/notes/by-client-id/:clientNoteId',(req,res,p,s,v)=>
    res.json(store.read(()=>edits.noteByClient(p,s,v,req.params.clientNoteId))));
  route('post',V+'/notes',async(req,res,p,s,v)=>{
    const {replayed,...result}=await edits.addNote(p,s,v,req.body);
    return res.status(replayed?200:201).json(result);
  });
  route('get',V+'/notes/:noteId/revisions',(req,res,p,s,v)=>
    res.json(store.read(()=>edits.noteHistory(p,s,v,req.params.noteId,pages(req.query)))));
  route('post',V+'/notes/:noteId/revisions',(req,res,p,s,v)=>{
    const {replayed,...result}=edits.reviseNote(p,s,v,req.params.noteId,req.body);
    return res.json(result);
  });
  route('get',V+'/workspace',async(req,res,p,s,v)=>{
    const clock=req.query.timeTicks===undefined?null:target(req.query,'timeTicks');
    return res.json(await store.workspace(p,s,v,clock));
  });
  const serve=async(req,res,p,s,v)=>{
    const opened=await store.openMedia(p,s,v);
    const release=store.media.attach(res,opened.handle);
    if(!release) return;
    try {await sendMedia(req,res,opened.path,opened.handle);}
    catch(e){release();throw e;}
  };
  const image=async(req,res,p,s,v)=>{
    const result=await store.image(p,s,v,req.params.snapshotId,req.params.refKey,req.method==='HEAD',req.query.thumb==='1');
    res.set({'Content-Type':result.type,'Content-Length':String(result.size),'X-Content-Type-Options':'nosniff'});
    res.end(result.bytes??undefined);
  };
  route('head',V+'/snapshots/:snapshotId/images/:refKey',image);
  route('get',V+'/snapshots/:snapshotId/images/:refKey',image);
  route('head',V+'/media',serve);
  route('get',V+'/media',serve);
  router.use((_req,_res,next)=>next(Object.assign(Error('导演台接口不可用'),{code:'REVIEW_NOT_FOUND',status:404})));
  router.use((error,_req,res,next)=>{
    if(res.headersSent) return next(error);
    const mediaConflict=['SOURCE_CHANGED','VIDEO_CONFLICT','TARGET_CHANGED'].includes(error.code);
    if(mediaConflict)return res.status(409).json({code:'REVIEW_CONTENT_CHANGED',message:'视频内容或授权已变化',error:'视频内容或授权已变化'});
    if(error.code==='SOURCE_MISSING')return res.status(404).json({code:'REVIEW_NOT_FOUND',message:'原视频文件已丢失',error:'原视频文件已丢失'});
    const known=typeof error.code==='string'&&error.code.startsWith('REVIEW_');
    const tooLarge=error.type==='entity.too.large';
    const badJSON=error.type==='entity.parse.failed';
    const message=known?error.message:tooLarge?'请求超过容量上限':badJSON?'JSON 格式无效':'暂时无法读取或保存导演台资料';
    return res.status(known?error.status:tooLarge?413:badJSON?400:503).json({
      code:known?error.code:tooLarge?'REVIEW_PAYLOAD_TOO_LARGE':badJSON?'REVIEW_INVALID_INPUT':'REVIEW_STORAGE_UNAVAILABLE',
      message,error:message,...(known&&error.details?{details:error.details}:{}),...(known&&error.issues?{issues:error.issues}:{})});
  });
  return router;
}
