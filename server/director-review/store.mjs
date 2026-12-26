import {assertOpen,neutralMapping,round,roundActive,publicRound} from './blind.mjs';
import {ReferencePhotos} from './reference-photos.mjs';
import {imageSource,refKey,readReviewImage} from './images.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {canonical} from '../project-assets/model.mjs';
import {fileStamp} from '../project-videos/verification.mjs';
import {actor,shotContext,snapshotInput} from './snapshot.mjs';
import {counter,digest,fail,hashOK,invalid,object,stableId,uuid} from './model.mjs';
import {normalizeProbe,readProbe,unknownTiming} from './timing.mjs';
import {REVIEW_BASE_TABLES,REVIEW_EDIT_TABLES,reviewColumns} from './schema.mjs';
import {ReviewEdits} from './review-edits.mjs';
import {emptyMapping,resolveContext} from './review-edits-model.mjs';

const [VERSIONS, REQUESTS, TIMINGS, SNAPSHOTS]=REVIEW_BASE_TABLES;
const payload=row=>row?JSON.parse(row.data_json):null;
const same=(a,b)=>canonical(a)===canonical(b);
export const summary=s=>{
  const {id,revision,createdAt,createdBy,recordMode,verificationState,sha256}=s;
  return {id,revision,createdAt,createdBy,recordMode,verificationState,sha256};
};
const noNotes=()=>({state:'not_implemented',current:{items:[],total:0,complete:true},remaining:{total:0,offset:0,limit:100}});
export function reviewTableExists(db,table) {
  return db.kind==='mysql'
    ? !!db.prepare('SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?').get(table)
    : !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
}
export const reviewSchemaReady=db=>REVIEW_BASE_TABLES.every(table=>reviewTableExists(db,table));
export const reviewEditsReady=db=>REVIEW_EDIT_TABLES.every(table=>reviewTableExists(db,table));
function unavailable() { fail('REVIEW_STORAGE_UNAVAILABLE','此素材库的导演台存储尚未准备',503); }
function missing() { fail('REVIEW_NOT_FOUND','未找到当前项目的导演台对象',404); }
function changed() { fail('REVIEW_CONTENT_CHANGED','视频修订或内容已变化，请重新核对',409); }

export class DirectorReview {
  constructor(catalog,{libraryId,managedIntake,activity=fn=>fn()}) {
    this.catalog=catalog;
    this.libraryId=libraryId;
    this.activity=activity;
    this.running=new Map();
    this.schemaDb=null;
    this.editSchemaDb=null;
    this.edits=new ReviewEdits(this);
    this.photos=new ReferencePhotos(this,managedIntake);
  }
  get db(){return this.catalog.db;}
  get media(){return this.catalog.media;}
  ready(){
    if(this.schemaDb===this.db) return true;
    if(!reviewSchemaReady(this.db)) return false;
    this.schemaDb=this.db;
    return true;
  }
  editsReady(){
    if(this.editSchemaDb===this.db) return true;
    if(!reviewEditsReady(this.db)) return false;
    this.editSchemaDb=this.db;
    return true;
  }
  read(fn){return this.db.transaction(fn)();}
  require(){if(!this.ready()) unavailable();}
  project(p,lock=false){
    uuid(p,'projectId');
    try{this.catalog.videos.storyboards.project(p,lock);}
    catch(e){if(e.status===400||e.status===404) missing();throw e;}
  }
  source(p,s){
    this.project(p);
    uuid(s,'sourceId');
    let source;
    try{source=this.catalog.videos.source(p,s);}
    catch(e){if(e.status===404) missing();throw e;}
    const m=this.catalog.metadata(p,source);
    const reject=this.catalog.folders.inRejectArea(p,this.catalog.folders.folderId(p,source.path));
    if(m.data.removedAt||!this.catalog.videos.authorized(source)||reject) missing();
    return {source,revision:m.row?.revision??0,registeredSha:m.data.sha256??null};
  }
  guardWrite(){
    if(this.catalog.lib.migrating||this.media.closing||this.catalog.closing)
      fail('REVIEW_STORAGE_UNAVAILABLE','应用正在维护或关闭',423);
  }
  scope(p,s){this.project(p);uuid(s,'sourceId');this.require();}
  rows(table,p,s,v) {
    return v===undefined
      ? this.db.prepare(`SELECT * FROM ${table} WHERE project_id=? AND source_id=? ORDER BY revision DESC,created_at DESC,id`).all(p,s)
      : this.db.prepare(`SELECT * FROM ${table} WHERE project_id=? AND source_id=? AND version_id=? ORDER BY revision DESC,created_at DESC,id`).all(p,s,v);
  }
  row(table,p,s,id) {
    return this.db.prepare(`SELECT * FROM ${table} WHERE id=? AND project_id=? AND source_id=?`).get(id,p,s);
  }
  version(p,s,v) {
    this.scope(p,s);uuid(v,'contentVersionId');
    const row=this.row(VERSIONS,p,s,v);
    if(!row) missing();
    return row;
  }
  insert(table,row) {
    this.db.prepare(`INSERT INTO ${table}(${reviewColumns.join(',')}) VALUES(?,?,?,?,?,?,?)`).run(...reviewColumns.map(k=>row[k]));
    return row;
  }
  updateRequest(row,value) {this.db.prepare(`UPDATE ${REQUESTS} SET data_json=? WHERE id=?`).run(canonical(value),row.id);}
  write(p,fn,{reviewOnly=false}={}) {
    this.guardWrite();
    const owner=reviewOnly?this.catalog.videos.storyboards:this.catalog.videos;
    return owner.tx(()=>{this.project(p,true);this.guardWrite();return fn();});
  }
  pending(p,s,revision) {
    return [...this.running.values()].find(o=>o.projectId===p&&o.sourceId===s&&o.expectedSourceRevision===revision)??null;
  }
  async entry(p,s) {
    const ctx=this.source(p,s);
    const pending=this.pending(p,s,ctx.revision);
    let state=pending&&!pending.versionId?'preparing':'unverified', current=null, previewAvailable=false;
    try {
      await this.media.verify(ctx.source);
      previewAvailable=ctx.source.supported;
      const later=this.source(p,s);
      if(later.revision!==ctx.revision||!same(later.source.identity,ctx.source.identity)) changed();
      if(this.ready()){
        const known=this.rows(VERSIONS,p,s).find(row=>{
          const v=payload(row);
          return v.registration?.libraryId===this.libraryId()&&v.registration.sourceRevision===ctx.revision&&
            same(v.registration.identity,ctx.source.identity)&&(!ctx.registeredSha||ctx.registeredSha===v.sha256);
        });
        if(known){current=known.id;state='verified';}
      }
    }catch(e){
      if(!['SOURCE_CHANGED','SOURCE_MISSING','REVIEW_CONTENT_CHANGED','REVIEW_NOT_FOUND'].includes(e.code)) throw e;
      state='changed';
    }
    return {sourceRevision:ctx.revision,contentIdentityState:state,currentContentVersionId:current,
      operationId:pending?.id??null,previewAvailable};
  }
  versionDTO(row,entry) {
    const v=payload(row),current=entry?.currentContentVersionId===row.id;
    const latest=payload(this.db.prepare(`SELECT * FROM ${SNAPSHOTS} WHERE version_id=? ORDER BY revision DESC LIMIT 1`).get(row.id));
    return {id:row.id,sha256:v.sha256,byteSize:v.byteSize,createdAt:row.created_at,state:current?'current':'historical',
      mediaAvailability:current?(entry.previewAvailable?'available':'unavailable'):entry?.contentIdentityState==='changed'?'changed':'unavailable',
      snapshotState:latest?.verificationState??'missing'};
  }
  async versions(p,s) {
    this.scope(p,s);
    let entry;
    try{entry=await this.entry(p,s);}catch(e){if(e.status!==404) throw e;}
    const items=this.rows(VERSIONS,p,s).map(r=>this.versionDTO(r,entry));
    if(!entry&&!items.length) missing();
    return {items,currentContentVersionId:entry?.currentContentVersionId??null,
      contentIdentityState:entry?.contentIdentityState??'unverified',sourceState:entry?'available':'unavailable'};
  }
  requestId(p,s,v,op,requestId) {return stableId([p,s,v,op,uuid(requestId,'requestId')]);}
  receipt(p,s,v,op,requestId) {
    this.scope(p,s);
    if(v&&op!=='snapshot.append')assertOpen(this,p,s,v);
    const row=this.row(REQUESTS,p,s,this.requestId(p,s,v,op,requestId));
    if(!row) missing();
    const r=payload(row);
    return {operation:r.operation,requestId:r.requestId,receipt:r.receipt,recordedAt:row.created_at};
  }
  replay(row,input) {
    if(!row) return null;
    const data=payload(row);
    if(data.hash!==digest(input)) fail('REVIEW_REQUEST_CONFLICT','同一请求编号的参数不同',409);
    return data.receipt;
  }
  prepare(p,s,input) {
    this.scope(p,s);
    object(input,['requestId','expectedSourceRevision','expectedContentVersionId','includeFrameIndex'],'body');
    const {requestId,expectedSourceRevision,expectedContentVersionId:v,includeFrameIndex}=input;
    counter(expectedSourceRevision,'expectedSourceRevision');
    if(typeof includeFrameIndex!=='boolean'||includeFrameIndex!==(v!==null)) invalid('includeFrameIndex','首步核对身份，第二步才核对帧索引');
    if(v!==null) this.version(p,s,v);
    // Preparation receipts at P must be recoverable with requestId alone.
    const id=this.requestId(p,s,null,'prepare',requestId);
    const prior=this.replay(this.row(REQUESTS,p,s,id),input);
    if(prior) return {...prior,replayed:true};
    const ctx=this.source(p,s);
    if(ctx.revision!==expectedSourceRevision) changed();
    if(this.pending(p,s,ctx.revision)||this.running.size>=2) fail('REVIEW_PREPARATION_BUSY','已有核对在进行',409);
    const receipt={requestId,status:'queued',operationId:id};
    const data={operation:'prepare',hash:digest(input),requestId,receipt,status:'queued',
      contentVersionId:null,timingRevision:null,error:null,libraryId:this.libraryId(),input};
    const row=this.write(p,()=>this.insert(REQUESTS,{id,project_id:p,source_id:s,version_id:v??id,revision:0,created_at:Date.now(),data_json:canonical(data)}));
    const task={id,projectId:p,sourceId:s,expectedSourceRevision,versionId:v};
    this.running.set(id,task);
    // Track lifecycle before returning HTTP 202. App shutdown already joins media work.
    this.media.track(()=>this.activity(()=>this.runPreparation(row,data,ctx))).catch(()=>{
      try{this.updateRequest(row,{...data,status:'unknown',error:{code:'REVIEW_PREPARATION_UNKNOWN',message:'核对未确认'}});}catch{}
    }).finally(()=>this.running.delete(id));
    return receipt;
  }
  async pinned(ctx,p,s,fn) {
    const authority=this.catalog.verification.authority(p,s);
    const opened=await this.media.open(ctx.source);
    try {
      const result=await fn(opened);
      const next=this.source(p,s);
      if(next.revision!==ctx.revision || authority!==this.catalog.verification.authority(p,s) ||
        !same(fileStamp(await opened.handle.stat()),opened.identity)) changed();
      await this.media.verify(next.source);
      return result;
    }finally{await this.media.release(opened.handle);}
  }
  async hash(handle,size) {
    const digest=createHash('sha256'), block=Buffer.alloc(1024*1024), deadline=performance.now()+12000;
    for(let offset=0;offset<size;) {
      this.guardWrite();
      if(performance.now()>deadline) fail('REVIEW_MEDIA_UNAVAILABLE','视频摘要读取超时',503);
      const {bytesRead}=await handle.read(block,0,Math.min(size-offset,block.length),offset);
      if(!bytesRead) changed();
      digest.update(block.subarray(0,bytesRead));offset+=bytesRead;
    }
    return digest.digest('hex');
  }
  async runPreparation(row,data,ctx) {
    const p=row.project_id,s=row.source_id,{expectedContentVersionId:v}=data.input;
    this.updateRequest(row,{...data,status:'running'});
    try {
      let version,timingResult;
      const result=await this.pinned(ctx,p,s,async({handle,identity})=>{
        const sha=await this.hash(handle,identity.size);
        if(ctx.registeredSha&&ctx.registeredSha!==sha) changed();
        if(v) {
          version=this.version(p,s,v);
          if(payload(version).sha256!==sha) changed();
          try{timingResult=normalizeProbe(await readProbe(this.media,handle),sha);}
          catch(e){
            if(this.media.closing) throw e;
            timingResult={timing:unknownTiming('unverified',sha,'REVIEW_FRAME_INDEX_UNAVAILABLE'),frames:[]};
          }
        }
        return {sha,identity};
      });
      this.write(p,()=>{
        if(data.libraryId!==this.libraryId()||this.source(p,s).revision!==ctx.revision) changed();
        const id=stableId([p,s,result.sha]);
        const known=this.row(VERSIONS,p,s,id);
        if(v&&v!==id) changed();
        const details={sha256:result.sha,byteSize:result.identity.size,registration:{
          libraryId:this.libraryId(),sourceRevision:ctx.revision,identity:result.identity}};
        if(known) this.db.prepare(`UPDATE ${VERSIONS} SET data_json=? WHERE id=?`).run(canonical(details),id);
        else this.insert(VERSIONS,{id,project_id:p,source_id:s,version_id:id,revision:0,created_at:Date.now(),data_json:canonical(details)});
        const timingRevision=timingResult?randomUUID():null;
        if(timingResult) {
          timingResult.timing.timingRevision=timingRevision;
          this.insert(TIMINGS,{id:timingRevision,project_id:p,source_id:s,version_id:id,revision:Date.now(),created_at:Date.now(),data_json:canonical(timingResult)});
        }
        this.updateRequest(row,{...data,status:'succeeded',contentVersionId:id,timingRevision});
      });
    } catch(e) {
      this.updateRequest(row,{...data,status:'failed',error:{
        code:['REVIEW_CONTENT_CHANGED','SOURCE_CHANGED','VIDEO_CONFLICT'].includes(e.code)?'REVIEW_CONTENT_CHANGED':'REVIEW_MEDIA_UNAVAILABLE',
        message:'无法核准本次视频内容或媒体时间'}});
    }
  }
  operation(p,s,id) {
    this.scope(p,s);uuid(id,'operationId');
    const data=payload(this.row(REQUESTS,p,s,id));
    if(data?.operation!=='prepare') missing();
    const status=['queued','running'].includes(data.status)&&!this.running.has(id)?'unknown':data.status;
    return {operationId:id,status,contentVersionId:data.contentVersionId,timingRevision:data.timingRevision,
      error:status==='unknown'?{code:'REVIEW_PREPARATION_UNKNOWN',message:'原核对已中断'}:data.error};
  }
  getTiming(p,s,v,id) {
    const version=this.version(p,s,v);
    if(id!==undefined) uuid(id,'timingRevision');
    const row=id?this.row(TIMINGS,p,s,id):this.db.prepare(`SELECT * FROM ${TIMINGS} WHERE version_id=? ORDER BY revision DESC, id DESC LIMIT 1`).get(v);
    if(row?.version_id===v) return payload(row);
    if(id) missing();
    const pending=[...this.running.values()].some(o=>o.versionId===v);
    return {timing:unknownTiming(pending?'pending':'not_prepared',payload(version).sha256),frames:[]};
  }
  snapshots(p,s,v){
    this.version(p,s,v);
    const rows=this.rows(SNAPSHOTS,p,s,v);
    return {items:rows.map(r=>summary(payload(r))),activeSnapshotId:rows[0]?.id??null,revision:rows[0]?.revision??0};
  }
  snapshot(p,s,v,id) {
    this.version(p,s,v);uuid(id,'snapshotId');
    const row=this.row(SNAPSHOTS,p,s,id);
    if(row?.version_id!==v) missing();
    return this.projectSnapshot(payload(row),p,s,v);
  }
  projectSnapshot(snapshot,p,s,v) {
    const base=`/api/director-review/projects/${p}/videos/${s}/versions/${v}/snapshots/${snapshot.id}/images/`;
    const projectRef=ref=>{
      const {availability}=imageSource(this.db,p,this.photos.bound(p,ref));
      return {...ref,availability,previewUrl:availability==='available'?
        base+refKey(ref)+'?libraryId='+encodeURIComponent(this.libraryId()):null};
    };
    return {...snapshot,designShots:snapshot.designShots.map(shot=>({...shot,cameraMapRefs:shot.cameraMapRefs.map(projectRef)})),
      references:{...snapshot.references,items:snapshot.references.items.map(projectRef)}};
  }
  image(p,s,v,snapshotId,key,head,thumb=false) {
    this.version(p,s,v);uuid(snapshotId,'snapshotId');
    const row=this.row(SNAPSHOTS,p,s,snapshotId);
    if(row?.version_id!==v) missing();
    const snapshot=payload(row);
    const refs=[...snapshot.references.items,...snapshot.designShots.flatMap(shot=>shot.cameraMapRefs)];
    const ref=refs.find(r=>refKey(r)===key);
    if(!ref) missing();
    return readReviewImage(this,p,this.photos.bound(p,ref),head,thumb);
  }
  async addSnapshot(p,s,v,request) {
    this.version(p,s,v);
    if(!request||typeof request!=='object'||Array.isArray(request))invalid('body');
    // Transient possession proofs are not part of the snapshot or retry key.
    const {referenceProofs,...input}=request;
    object(input,['requestId','expectedContentVersionId','expectedRevision','actor','snapshot'],'body');
    if(input.expectedContentVersionId!==v) changed();
    counter(input.expectedRevision,'expectedRevision');
    const id=this.requestId(p,s,v,'snapshot.append',input.requestId);
    const prior=this.replay(this.row(REQUESTS,p,s,id),input);
    if(prior) return {...prior,replayed:true};
    const entry=await this.entry(p,s);
    if(entry.currentContentVersionId!==v) changed();
    const value=snapshotInput(input.snapshot);
    await this.photos.verify(p,s,v,value.references.items,referenceProofs);
    const by=actor(input.actor,{kind:'user',actorId:'local-user',displayName:'本机用户'});
    return this.write(p,()=>{
      if(this.source(p,s).revision!==entry.sourceRevision) changed();
      assertOpen(this,p,s,v);
      const duplicate=this.replay(this.row(REQUESTS,p,s,id),input);
      if(duplicate) return {...duplicate,replayed:true};
      const now=this.snapshots(p,s,v);
      if(input.expectedRevision!==now.revision) fail('REVIEW_REVISION_CONFLICT','随片原文已更新',409,
        {resource:'snapshot',currentRevision:now.revision,currentId:now.activeSnapshotId});
      const revision=now.revision+1,createdAt=Date.now(),snapshotId=randomUUID();
      const verifiedFields=new Set(value.evidence.claims.filter(c=>c.state==='verified').map(c=>c.fieldPath));
      const storyboardVerified=(value.storyboardDocument.state==='available'||value.designShots.some(shot=>shot.original.state==='available'))&&
        ['storyboardDocument','storyboardDocument.text','designShots'].some(k=>verifiedFields.has(k));
      const submissionVerified=value.submission.state==='available'&&
        ['submission','submission.fullText'].some(k=>verifiedFields.has(k));
      const verified=storyboardVerified&&submissionVerified;
      const snapshot={...value,id:snapshotId,revision,createdAt,createdBy:by,sha256:digest(value),
        verificationState:verified?'verified':'unverified'};
      this.insert(SNAPSHOTS,{id:snapshotId,project_id:p,source_id:s,version_id:v,revision,created_at:createdAt,data_json:canonical(snapshot)});
      const receipt={snapshot:this.projectSnapshot(snapshot,p,s,v),revision};
      this.insert(REQUESTS,{id,project_id:p,source_id:s,version_id:v,revision,created_at:createdAt,
        data_json:canonical({operation:'snapshot.append',hash:digest(input),requestId:input.requestId,receipt})});
      return receipt;
    });
  }
  timingWithoutIndex(p,s,v) {
    return unknownTiming('not_prepared',payload(this.version(p,s,v)).sha256);
  }
  async workspace(p,s,v,clock) {
    this.version(p,s,v);
    let entry;
    try{entry=await this.entry(p,s);}catch(e){if(e.status!==404) throw e;}
    return this.read(()=>{
      const version=this.version(p,s,v);
      const active=this.snapshots(p,s,v).activeSnapshotId;
      const latestTiming=this.getTiming(p,s,v).timing;
      const ready=this.editsReady();
      const view=ready?this.edits.view(p,s,v):{
        mapping:emptyMapping(),snapshot:active?payload(this.row(SNAPSHOTS,p,s,active)):null,timing:latestTiming};
      const {mapping,timing}=view;
      const blind=round(this,p,s,v);
      const snapshot=view.snapshot?this.projectSnapshot(view.snapshot,p,s,v):null;
      const context=resolveContext(mapping,snapshot,timing,clock);
      const shot=context.designShotIds.length===1&&context.state!=='ambiguous'?
        snapshot?.designShots.find(x=>x.id===context.designShotIds[0])??null:null;
      return {contentVersion:{...this.versionDTO(version,entry),snapshotState:snapshot?.verificationState??'missing'},
        snapshotSummary:snapshot?summary(snapshot):null,
        timing,mapping:roundActive(blind)?neutralMapping(mapping):mapping,blind:publicRound(blind),notes:ready?this.edits.workspaceNotes(p,s,v,view,context):noNotes(),
        currentContext:{...shotContext(snapshot,shot),resolution:context.state,
          segmentIds:context.segmentIds,designShotIds:context.designShotIds,precision:context.precision},
        notices:[...(snapshot?[]:['REVIEW_SNAPSHOT_MISSING']),
          ...(!ready?['REVIEW_MAPPING_NOT_IMPLEMENTED','REVIEW_NOTES_NOT_IMPLEMENTED']:[]),
          ...(mapping.id&&active!==mapping.snapshotId?['REVIEW_MAPPING_SNAPSHOT_OUTDATED']:[]),
          ...(mapping.id&&latestTiming.timingRevision!==mapping.timingRevision?['REVIEW_MAPPING_TIMING_OUTDATED']:[])]};
    });
  }
  async openMedia(p,s,v) {
    const row=this.version(p,s,v), ctx=this.source(p,s), stored=payload(row);
    if(!ctx.source.supported) fail('REVIEW_MEDIA_UNAVAILABLE','这个文件不能由当前播放器读取',415);
    const registration=stored.registration;
    if(!registration||registration.libraryId!==this.libraryId()||registration.sourceRevision!==ctx.revision||
      !same(registration.identity,ctx.source.identity)||(hashOK(ctx.registeredSha)&&ctx.registeredSha!==stored.sha256)) changed();
    const authority=this.catalog.verification.authority(p,s);
    const opened=await this.media.open(ctx.source).catch(e=>{if(e.code==='SOURCE_CHANGED') changed();throw e;});
    try {
      if(authority!==this.catalog.verification.authority(p,s)) changed();
      return {...opened,path:ctx.source.path};
    } catch(e){await this.media.release(opened.handle);throw e;}
  }
}
