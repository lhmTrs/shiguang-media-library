import {assertOpen,roundActive,round} from './blind.mjs';
import {signedAuthor} from './review-edits-model.mjs';
import {canonical} from '../project-assets/model.mjs';
import {choice,compareTime,counter,digest,fail,invalid,object,stableId,uuid} from './model.mjs';
import {REVIEW_BASE_TABLES,REVIEW_EDIT_TABLES} from './schema.mjs';
import {captureRecord,emptyMapping,localReviewer,mappingContents,noteText,resolveContext,shotIds} from './review-edits-model.mjs';

const [,REQUESTS,,SNAPSHOTS]=REVIEW_BASE_TABLES;
const [MAPPINGS,NOTES,HISTORY]=REVIEW_EDIT_TABLES;
const parse=row=>row?JSON.parse(row.data_json):null;
const missing=()=>fail('REVIEW_NOT_FOUND','未找到此内容版本下的导演台记录',404);
const conflict=(resource,currentRevision,currentId)=>fail('REVIEW_REVISION_CONFLICT','审片记录已更新，请保留修改并重新核对',409,
  {resource,currentRevision,currentId});
const page=(rows,{offset,limit})=>({items:rows.slice(offset,offset+limit),total:rows.length,offset,limit});
const same=(a,b)=>canonical(a)===canonical(b);
const pointChanged=(a,b)=>a.snapshotId!==b.snapshotId||
  !same([...a.segmentIds].sort(),[...b.segmentIds].sort())||
  !same([...a.designShotIds].sort(),[...b.designShotIds].sort());

export class ReviewEdits {
  constructor(review) {this.review=review;}
  get db(){return this.review.db;}
  require(p,s,v) {
    this.review.version(p,s,v);
    if(!this.review.editsReady()) fail('REVIEW_STORAGE_UNAVAILABLE','此素材库的校正与批注存储尚未准备',503);
  }
  row(table,p,s,v,id) {
    const row=this.review.row(table,p,s,id);
    if(row?.version_id!==v) missing();
    return parse(row);
  }
  record(table,p,s,v,id,revision,createdAt,value) {
    this.review.insert(table,{id,project_id:p,source_id:s,version_id:v,revision,created_at:createdAt,data_json:canonical(value)});
  }
  mutable(p,s,v,operation,input,fields,apply,extra={}) {
    this.require(p,s,v);
    object(input,['requestId','expectedContentVersionId',...fields],'body');
    uuid(input.expectedContentVersionId,'expectedContentVersionId');
    if(input.expectedContentVersionId!==v) fail('REVIEW_CONTENT_CHANGED','目标内容版本已变化',409);
    const id=this.review.requestId(p,s,v,operation,input.requestId);
    const hashInput={...input,...extra};
    return this.review.write(p,()=>{
      assertOpen(this.review,p,s,v);
      const receipt=this.review.replay(this.review.row(REQUESTS,p,s,id),hashInput);
      if(receipt) return {...receipt,replayed:true};
      const result=apply();
      this.record(REQUESTS,p,s,v,id,result.mapping?.revision??result.note.revision,Date.now(),
        {operation,requestId:input.requestId,hash:digest(hashInput),receipt:result});
      return result;
    },{reviewOnly:true});
  }
  mapping(p,s,v,id) {
    this.require(p,s,v);
    if(id===null) return emptyMapping();
    if(id!==undefined) return this.row(MAPPINGS,p,s,v,uuid(id,'mappingId'));
    return parse(this.db.prepare(`SELECT * FROM ${MAPPINGS} WHERE version_id=? ORDER BY revision DESC LIMIT 1`).get(v))??emptyMapping();
  }
  mappingHistory(p,s,v,paging) {
    this.require(p,s,v);
    return page(this.review.rows(MAPPINGS,p,s,v).map(parse),paging);
  }
  replaceMapping(p,s,v,input) {
    return this.mutable(p,s,v,'mapping.replace',input,['expectedRevision','snapshotId','timingRevision','segments','shotCoverage'],()=>{
      const current=this.mapping(p,s,v);
      const expected=counter(input.expectedRevision,'expectedRevision');
      if(expected!==current.revision) conflict('mapping',current.revision,current.id);
      const snapshotId=input.snapshotId===null?null:uuid(input.snapshotId,'snapshotId');
      const timingRevision=input.timingRevision===null?null:uuid(input.timingRevision,'timingRevision');
      const snapshot=snapshotId===null?null:this.row(SNAPSHOTS,p,s,v,snapshotId);
      const timing=timingRevision===null?{timing:{videoEnd:null},frames:[]}:this.review.getTiming(p,s,v,timingRevision);
      const contents=mappingContents(input,snapshot,timing);
      const now=Math.max(Date.now(),...current.segments.map(s=>s.createdAt),...current.shotCoverage.map(s=>s.confirmedAt??0));
      const revision=expected+1,id=stableId([v,'mapping',revision]);
      const oldSegments=new Map(current.segments.map(({author,createdAt,...segment})=>[segment.id,{segment,author,createdAt}]));
      const oldCoverage=new Map(current.shotCoverage.map(row=>[row.designShotId,row]));
      const segments=contents.segments.map(segment=>{
        const prior=oldSegments.get(segment.id);
        return prior&&current.snapshotId===snapshotId&&current.timingRevision===timingRevision&&same(prior.segment,segment)?
          {...segment,author:prior.author,createdAt:prior.createdAt}:{...segment,author:localReviewer,createdAt:now};
      });
      const shotCoverage=contents.shotCoverage.map(row=>{
        const old=oldCoverage.get(row.designShotId);
        const prior=current.snapshotId===snapshotId&&old?.status==='not_generated'&&old.reason===row.reason?old:null;
        return {...row,confirmedBy:row.status==='not_generated'?prior?.confirmedBy??localReviewer:null,
          confirmedAt:row.status==='not_generated'?prior?.confirmedAt??now:null};
      });
      const mapping={id,revision,snapshotId,timingRevision,segments,shotCoverage};
      this.record(MAPPINGS,p,s,v,id,revision,now,mapping);
      return {mapping};
    });
  }
  view(p,s,v,mappingId) {
    const mapping=this.mapping(p,s,v,mappingId);
    const snapshotId=mapping.id?mapping.snapshotId:this.review.snapshots(p,s,v).activeSnapshotId;
    const snapshot=snapshotId===null?null:this.row(SNAPSHOTS,p,s,v,snapshotId);
    const timing=mapping.id&&mapping.timingRevision===null?
      this.review.timingWithoutIndex(p,s,v):this.review.getTiming(p,s,v,mapping.timingRevision??undefined).timing;
    return {mapping,snapshot,timing};
  }
  resolve(view,clock) {return resolveContext(view.mapping,view.snapshot,view.timing,clock);}
  captured(p,s,v,capture) {
    object(capture,['time','observedFrameIndex','frameObservation','timingRevision','mappingId','snapshotId','selectedDesignShotIds','backfill'],'capture');
    const mapping=this.mapping(p,s,v,capture.mappingId??null);
    const snapshot=capture.snapshotId==null?null:this.row(SNAPSHOTS,p,s,v,uuid(capture.snapshotId,'capture.snapshotId'));
    const {timing,frames}=capture.timingRevision==null?
      {timing:{videoEnd:null},frames:[]}:this.review.getTiming(p,s,v,capture.timingRevision);
    const record=captureRecord(capture,mapping,snapshot,timing,frames);
    if(record.backfill!==undefined) this.backfill(p,s,v,record.backfill,record);
    return record;
  }
  backfill(p,s,v,input,capture) {
    object(input,['sourceRevision','preparationOperationId','contentProof'],'capture.backfill');
    const revision=counter(input.sourceRevision,'capture.backfill.sourceRevision');
    const op=parse(this.review.row(REQUESTS,p,s,uuid(input.preparationOperationId,'capture.backfill.preparationOperationId')));
    const proof=input.contentProof;
    const version=parse(this.review.version(p,s,v));
    const source=this.review.source(p,s);
    if(!proof||proof.libraryId!==this.review.libraryId()||proof.projectId!==p||proof.sourceId!==s||
      proof.sourceRevision!==revision||proof.contentVersionId!==v||proof.sha256!==version.sha256||
      op?.operation!=='prepare'||op.status!=='succeeded'||op.contentVersionId!==v||op.libraryId!==proof.libraryId||
      op.input.expectedSourceRevision!==revision||source.revision!==revision||
      version.registration?.libraryId!==proof.libraryId||version.registration.sourceRevision!==revision||
      !same(version.registration.identity,source.source.identity)||
      capture.mappingId!==null||capture.snapshotId!==null||capture.timingRevision!==null||capture.frameObservation!=='unknown')
      fail('REVIEW_NOTE_CAPTURE_UNVERIFIED','原打点的内容归属仍待核对',409);
    object(proof,['libraryId','projectId','sourceId','sourceRevision','contentVersionId','sha256'],'capture.backfill.contentProof');
  }
  projected(note,view) {
    const resolved=this.resolve(view,note.capture.time);
    const snapshotId=view.snapshot?.id??null;
    const selected=note.selectedDesignShotIds;
    const retainsSelection=selected.length&&snapshotId===note.capture.snapshotId&&
      (!view.mapping.id||selected.every(id=>resolved.designShotIds.includes(id)));
    const currentResolution={...resolved,snapshotId,
      ...(retainsSelection?{designShotIds:selected,state:'explicit_selection'}:{})};
    currentResolution.changedSinceCapture=pointChanged(currentResolution,{
      snapshotId:note.capture.snapshotId,segmentIds:note.capture.segmentIdsAtCapture,designShotIds:note.capture.designShotIdsAtCapture
    });
    return {...note,currentResolution};
  }
  noteId(v,clientId){return stableId([v,'note',uuid(clientId,'clientNoteId')]);}
  historyRow(p,s,v,note,now) {
    this.record(HISTORY,p,s,v,stableId([note.id,note.revision]),note.revision,now,note);
  }
  async addNote(p,s,v,input) {
    assertOpen(this.review,p,s,v);
    if(input?.capture?.backfill!==undefined){
      this.require(p,s,v);
      const key=this.review.requestId(p,s,v,'note.append',input.requestId);
      const original=this.review.replay(this.review.row(REQUESTS,p,s,key),input);
      if(original) return {...original,replayed:true};
      if((await this.review.entry(p,s)).currentContentVersionId!==v)
        fail('REVIEW_NOTE_CAPTURE_UNVERIFIED','原打点的内容归属仍待核对',409);
    }
    return this.mutable(p,s,v,'note.append',input,['clientNoteId','capture','kind','text','category'],()=>{
      const id=this.noteId(v,input.clientNoteId);
      if(this.review.row(NOTES,p,s,id)) fail('REVIEW_NOTE_ID_CONFLICT','此打点已保存',409,{noteId:id});
      const capture=this.captured(p,s,v,input.capture),now=Date.now();
      const note={id,clientNoteId:input.clientNoteId,contentVersionId:v,revision:1,...noteText(input),
        author:signedAuthor(input.text),createdAt:now,updatedAt:now,capture,selectedDesignShotIds:capture.selectedDesignShotIds};
      this.record(NOTES,p,s,v,id,note.revision,now,note);
      this.historyRow(p,s,v,note,now);
      return {note:this.projected(note,this.view(p,s,v))};
    });
  }
  reviseNote(p,s,v,id,input) {
    uuid(id,'noteId');
    return this.mutable(p,s,v,'note.revise',input,['expectedRevision','kind','text','category','selectedDesignShotIds'],()=>{
      const prior=this.row(NOTES,p,s,v,id);
      if(prior.blind||prior.author.kind==='agent')fail('REVIEW_NOTE_LOCKED','保留 AI 原话，请另加补充。',409);
      if(counter(input.expectedRevision,'expectedRevision')!==prior.revision) conflict('note',prior.revision,id);
      const snapshot=prior.capture.snapshotId===null?null:this.row(SNAPSHOTS,p,s,v,prior.capture.snapshotId);
      const selectedDesignShotIds=shotIds(input.selectedDesignShotIds??prior.selectedDesignShotIds,snapshot,'selectedDesignShotIds');
      const updatedAt=Math.max(prior.updatedAt,Date.now());
      const note={...prior,...noteText(input),selectedDesignShotIds,revision:prior.revision+1,updatedAt};
      this.db.prepare(`UPDATE ${NOTES} SET revision=?,data_json=? WHERE id=?`).run(note.revision,canonical(note),id);
      this.historyRow(p,s,v,note,updatedAt);
      return {note:this.projected(note,this.view(p,s,v))};
    },{noteId:id});
  }
  noteByClient(p,s,v,id) {
    assertOpen(this.review,p,s,v);
    const view=this.view(p,s,v);
    return {note:this.projected(this.row(NOTES,p,s,v,this.noteId(v,id)),view)};
  }
  noteHistory(p,s,v,id,paging) {
    assertOpen(this.review,p,s,v);
    this.require(p,s,v);
    uuid(id,'noteId');
    const note=this.row(NOTES,p,s,v,id);
    const rows=[];
    const first=paging.offset+1;
    const last=Math.min(note.revision,paging.offset+paging.limit);
    for(let rev=first;rev<=last;rev++) rows.push(this.row(HISTORY,p,s,v,stableId([id,rev])));
    return {items:rows,total:note.revision,...paging};
  }
  notesInView(p,s,v,view,{personal=false,designShotId,segmentId,start,end}={}) {
    if(roundActive(round(this.review,p,s,v))) return [];
    const rows=this.db.prepare(`SELECT * FROM ${NOTES} WHERE version_id=? ORDER BY created_at,id`).all(v);
    return rows.map(parse).filter(note=>(!personal||note.author.kind==='user'&&note.author.actorId===localReviewer.actorId)&&
      (!start||compareTime(note.capture.time,start)>=0)&&(!end||compareTime(note.capture.time,end)<0))
      .map(note=>this.projected(note,view))
      .filter(({currentResolution:r})=>(!designShotId||r.designShotIds.includes(designShotId))&&(!segmentId||r.segmentIds.includes(segmentId)));
  }
  withinContext({currentResolution:r},context) {
    return r.segmentIds.some(id=>context.segmentIds.includes(id))||
      r.designShotIds.some(id=>context.designShotIds.includes(id));
  }
  notesRevision(view,items) {
    return digest([view.mapping.id,view.snapshot?.id??null,view.timing.timingRevision??null,
      items.map(({id,revision})=>[id,revision])]);
  }
  notes(p,s,v,options) {
    const view=this.view(p,s,v,options.mappingId);
    const clock=options.currentAt??options.remainingAt;
    const context=clock?this.resolve(view,clock):null;
    const rows=this.notesInView(p,s,v,view,options).filter(note=>!context||
      this.withinContext(note,context)===Boolean(options.currentAt));
    const notesRevision=this.notesRevision(view,rows);
    if(options.notesRevision!==undefined&&options.notesRevision!==notesRevision)
      fail('REVIEW_NOTES_VIEW_CHANGED','分页期间审片意见或归属已更新，请从第一页重新读取',409);
    return {...page(rows,options),currentMappingId:view.mapping.id,notesRevision};
  }
  workspaceNotes(p,s,v,view,context) {
    const rows=this.notesInView(p,s,v,view);
    const matches=rows.filter(note=>this.withinContext(note,context));
    const limit=100,complete=matches.length<=limit;
    return {state:'ready',current:{items:matches.slice(0,limit),total:matches.length,complete,nextOffset:complete?null:limit,
      notesRevision:this.notesRevision(view,matches)},
      remaining:{total:rows.length-matches.length,offset:0,limit}};
  }
}
