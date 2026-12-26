import {array,counter,digest,fail,hashOK,invalid,object,sha256,stableId,text,uuid} from './model.mjs';
import {captureRecord,noteText} from './review-edits-model.mjs';
import {REVIEW_BASE_TABLES,REVIEW_EDIT_TABLES} from './schema.mjs';

const [,REQUESTS]=REVIEW_BASE_TABLES;
const [,NOTES]=REVIEW_EDIT_TABLES;
const operation='blind.round';
const conflict=message=>fail('REVIEW_BLIND_CONFLICT',message,409);
const forbidden=()=>fail('REVIEW_BLIND_FORBIDDEN','请核对本次盲审的专用邀请。',403);
export const roundId=v=>stableId(['blind',v]);
export const roundActive=r=>!!r && !r.closedAt;
export function round(store,p,s,v){
  const row=store.row(REQUESTS,p,s,store.requestId(p,s,v,operation,v));
  return row?JSON.parse(row.data_json):null;
}
export function assertOpen(store,p,s,v){
  if(roundActive(round(store,p,s,v)))fail('REVIEW_BLIND_SEALED','独立盲审中，暂时封存批注与切点说明。',423);
}
export function publicRound(r){
  if(!r)return {state:'idle'};
  return {state:!r.closedAt?'collecting':r.stopReason?'incomplete':'released',startedAt:r.startedAt,
    closedAt:r.closedAt,stopReason:r.stopReason,
    followCount:r.participants.reduce((n,m)=>n+m.follow.length,0),
    participants:r.participants.map(m=>({name:m.name,submitted:!!m.first}))};
}
export function neutralMapping(m){
  return {...m,segments:m.segments.map(s=>({...s,note:''})),
    shotCoverage:m.shotCoverage.map(c=>c.reason?{...c,reason:'盲审中'}:c)};
}
function roster(body){
  const participants=array(body.participants,'participants',8);
  if(participants.length<2||!hashOK(body.ownerHash))invalid('participants');
  const hashes=new Set([body.ownerHash]),names=new Set();
  for(const m of participants){
    object(m,['name','keyHash'],'participant');
    const name=text(m.name,'name',80,{empty:false});
    if(!/^[\p{L}\p{N}][\p{L}\p{N} ._·-]{0,31}$/u.test(name)||name.trim()!==name||name==='本机用户'||
      names.has(name.toLowerCase())||!hashOK(m.keyHash)||hashes.has(m.keyHash))invalid('participants','审片人名称和邀请必须各自唯一');
    names.add(name.toLowerCase());hashes.add(m.keyHash);
  }
  return {participants,ownerHash:body.ownerHash};
}
export function startRound(store,p,s,v,body){
  object(body,['expectedContentVersionId','participants','ownerHash'],'body');
  if(body.expectedContentVersionId!==v)conflict('请核对视频版本。');
  const config=roster(body);
  return store.write(p,()=>{
    store.edits.require(p,s,v);
    const old=round(store,p,s,v);
    if(old){
      if(old.hash===digest(config))return publicRound(old);
      conflict('这个视频版本已发起过盲审。请查看本轮进度。');
    }
    const {mapping,snapshot}=store.edits.view(p,s,v);
    const {timing}=store.getTiming(p,s,v,mapping.timingRevision??undefined);
    if(!timing.frameIndexAvailable)conflict('请等导演台核准帧表后再发起盲审。');
    const now=Date.now();
    const r={operation,requestId:v,hash:digest(config),startedAt:now,closedAt:null,stopReason:null,
      mappingId:mapping.id,snapshotId:snapshot?.id??null,timingRevision:timing.timingRevision,
      ownerHash:config.ownerHash,participants:config.participants.map(m=>({...m,first:null,follow:[]}))};
    store.edits.record(REQUESTS,p,s,v,store.requestId(p,s,v,operation,v),1,now,r);
    return publicRound(r);
  },{reviewOnly:true});
}
const author=(v,index,name)=>({kind:'agent',actorId:stableId([roundId(v),index]),displayName:name});
const secretHash=key=>hashOK(key)?sha256(key):forbidden();
function batchNotes(store,p,s,v,r,member,index,body,stage){
  const first=stage==='first';
  const reason=first?null:text(body.reason,'reason',900,{empty:false});
  const items=array(body.items,'items',200);
  if(body.noIssues!==undefined&&typeof body.noIssues!=='boolean')invalid('noIssues');
  if((!items.length&&(!first||body.noIssues!==true))||(items.length&&body.noIssues))invalid('items');
  const normalized=items.map(item=>{
    object(item,['frame','kind','category','text'],'item');
    return {frame:counter(item.frame,'frame'),...noteText(item)};
  });
  const hash=digest({items:normalized,reason,stage}),requestId=uuid(body.requestId,'requestId');
  const prior=[member.first,...member.follow].find(x=>x?.requestId===requestId);
  if(prior){
    if(prior.hash!==hash)conflict('同一提交编号的内容已变化。');
    return prior;
  }
  if(first&&(member.first||r.closedAt))conflict('首轮已锁定，不能覆盖。');
  if(!first&&(!r.closedAt||!member.first))conflict('交叉复核尚未开放，或未提交首轮。');
  if(!first&&member.follow.length>=100)conflict('本轮补充次数已达上限。');
  const edits=store.edits, view=edits.view(p,s,v,r.mappingId);
  const {timing,frames}=store.getTiming(p,s,v,r.timingRevision);
  if((view.snapshot?.id??null)!==r.snapshotId)conflict('盲审快照已变化，请核对本轮资料。');
  const now=Date.now();
  const ids=normalized.map(({frame,...data},i)=>{
    const point=frames[frame];
    if(!point||point.frameIndex!==frame)invalid('frame');
    if(!data.text.trim())invalid('text');
    const capture=captureRecord({time:point.start,observedFrameIndex:frame,frameObservation:'presented',
      timingRevision:r.timingRevision,mappingId:r.mappingId,snapshotId:r.snapshotId,selectedDesignShotIds:[]},
      view.mapping,view.snapshot,timing,frames);
    const clientNoteId=stableId([v,index,requestId,i]),id=edits.noteId(v,clientNoteId);
    const note={id,clientNoteId,contentVersionId:v,revision:1,...data,author:author(v,index,member.name),
      blind:{roundId:roundId(v),stage,reason},createdAt:now,updatedAt:now,capture,selectedDesignShotIds:[]};
    edits.record(NOTES,p,s,v,id,1,now,note);
    edits.historyRow(p,s,v,note,now);
    return id;
  });
  const batch={requestId,hash,ids,at:now,reason};
  if(first)member.first=batch;else member.follow.push(batch);
  if(!r.closedAt&&r.participants.every(x=>x.first))r.closedAt=now;
  return batch;
}
export function submitRound(store,p,s,v,body,stage){
  const stop=stage==='stop';
  object(body,stop?['key','expectedContentVersionId','reason']:
    ['key','expectedContentVersionId','requestId','items',stage==='first'?'noIssues':'reason'],'body');
  if(body.expectedContentVersionId!==v)conflict('请核对视频版本。');
  const hash=secretHash(body.key);
  return store.write(p,()=>{
    store.edits.require(p,s,v);
    const id=store.requestId(p,s,v,operation,v);
    const r=round(store,p,s,v);
    if(!r)forbidden();
    let receipt;
    if(stop){
      if(hash!==r.ownerHash)forbidden();
      if(r.closedAt)conflict('本轮已结束。');
      r.stopReason=text(body.reason,'reason',900,{empty:false});r.closedAt=Date.now();
    }else{
      const index=r.participants.findIndex(x=>x.keyHash===hash);
      if(index<0)forbidden();
      const member=r.participants[index];
      const batch=batchNotes(store,p,s,v,r,member,index,body,stage);
      receipt={name:member.name,stage,ids:batch.ids,at:batch.at};
    }
    store.updateRequest({id},r);
    return {...publicRound(r),receipt};
  },{reviewOnly:true});
}

// Verify the archive against the immutable notes, not just the frontend labels.
export function validateRounds(requests,notes,history,bad){
  const owned=new Set();
  for(const {value:r,version_id:v,created_at:started} of requests.values()){
    if(r.operation!==operation)continue;
    const config=roster({ownerHash:r.ownerHash,participants:r.participants.map(({name,keyHash})=>({name,keyHash}))});
    if(r.requestId!==v||digest(config)!==r.hash||started!==r.startedAt||
      !(r.closedAt===null||Number.isSafeInteger(r.closedAt)&&r.closedAt>=started)||
      (r.stopReason!==null&&(!r.closedAt||!text(r.stopReason,'stopReason',900,{empty:false})))||
      (!!r.closedAt&&!r.stopReason)!==r.participants.every(m=>m.first))bad();
    r.participants.forEach((m,index)=>{
      if(!Array.isArray(m.follow)||m.follow.length>100||m.follow.length&&(!m.first||!r.closedAt))bad();
      if(!m.first)return;
      for(const batch of [m.first,...m.follow]){
        const stage=batch===m.first?'first':'follow';
        uuid(batch.requestId,'requestId');
        if(!Number.isSafeInteger(batch.at)||batch.at<started||!Array.isArray(batch.ids)||batch.ids.length>200||
          (stage==='first'?batch.reason!==null||r.closedAt&&batch.at>r.closedAt:
            !batch.ids.length||batch.at<r.closedAt||!text(batch.reason,'reason',900,{empty:false})))bad();
        const items=batch.ids.map((id,i)=>{
          const n=notes.get(id)?.value;
          if(!n||owned.has(id)||n.revision!==1||n.contentVersionId!==v||n.createdAt!==batch.at||
            n.clientNoteId!==stableId([v,index,batch.requestId,i])||
            digest(n.author)!==digest(author(v,index,m.name))||
            digest(n.blind)!==digest({roundId:roundId(v),stage,reason:batch.reason})||
            n.capture.snapshotId!==r.snapshotId||n.capture.mappingId!==r.mappingId||
            n.capture.timingRevision!==r.timingRevision)bad();
          owned.add(id);
          return {frame:n.capture.observedFrameIndex,...noteText(n)};
        });
        if(batch.hash!==digest({items,reason:batch.reason,stage}))bad();
      }
    });
  }
  for(const {value:n} of history.values())if(!!n.blind!==owned.has(n.id))bad();
}
