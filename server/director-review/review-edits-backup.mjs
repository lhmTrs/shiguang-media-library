import {validateRounds} from './blind.mjs';
import {signedAuthor} from './review-edits-model.mjs';
import {canonical,idOK} from '../project-assets/model.mjs';
import {stableId} from './model.mjs';
import {captureRecord,emptyMapping,localReviewer,mappingContents,noteText,shotIds} from './review-edits-model.mjs';
import {REVIEW_BASE_TABLES,REVIEW_EDIT_TABLES} from './schema.mjs';

const [,REQUESTS]=REVIEW_BASE_TABLES;
const [MAPPINGS,NOTES,HISTORY]=REVIEW_EDIT_TABLES;
const same=(a,b)=>canonical(a)===canonical(b);
const parsed=row=>({...row,value:JSON.parse(row.data_json)});
const index=rows=>new Map(rows.map(row=>[row.id,parsed(row)]));
const unknown={timing:{videoEnd:null},frames:[]};

export function validateReviewEdits(input,versions,snapshots,timings,bad) {
  const mappings=index(input[MAPPINGS]), history=index(input[HISTORY]), notes=index(input[NOTES]);
  const archivedSnapshots=index([...snapshots.values()]), archivedTimings=index([...timings.values()]);
  const requests=index(input[REQUESTS]);
  validateRounds(requests,notes,history,bad);
  function linked(index,id,v,absent=null){
    if(id===null) return absent;
    const row=index.get(id);
    if(!row||row.version_id!==v) bad();
    return row.value;
  }
  for(const {value:m,id,version_id:v,revision,created_at} of mappings.values()){
    if(m.id!==id||!revision||m.revision!==revision||id!==stableId([v,'mapping',revision])) bad();
    const body=mappingContents(m,linked(archivedSnapshots,m.snapshotId,v),linked(archivedTimings,m.timingRevision,v,unknown));
    const segments=m.segments.map(({author,createdAt,...s})=>{
      if(!same(author,localReviewer)||!Number.isSafeInteger(createdAt)||createdAt<1||createdAt>created_at) bad();
      return s;
    });
    const shotCoverage=m.shotCoverage.map(({confirmedBy,confirmedAt,...row})=>{
      if(row.status==='not_generated'?
        !same(confirmedBy,localReviewer)||!Number.isSafeInteger(confirmedAt)||confirmedAt<1||confirmedAt>created_at:
        confirmedBy!==null||confirmedAt!==null) bad();
      return row;
    });
    if(!same({segments,shotCoverage},body)) bad();
    if(revision>1&&!mappings.has(stableId([v,'mapping',revision-1]))) bad();
  }
  function validatePoint(note,v) {
    const capture=note.capture;
    const snapshot=linked(archivedSnapshots,capture.snapshotId,v);
    const mapping=linked(mappings,capture.mappingId,v,emptyMapping());
    const {timing,frames}=linked(archivedTimings,capture.timingRevision,v,unknown);
    if(!same(capture,captureRecord(capture,mapping,snapshot,timing,frames))) bad();
    if(capture.backfill!==undefined){
      const {sourceRevision,preparationOperationId,contentProof}=capture.backfill;
      const op=requests.get(preparationOperationId);
      const version=versions.get(v);
      if(!Number.isSafeInteger(sourceRevision)||sourceRevision<0||!contentProof||!idOK(contentProof.libraryId)||
        contentProof.projectId!==version.project_id||contentProof.sourceId!==version.source_id||
        contentProof.sourceRevision!==sourceRevision||contentProof.contentVersionId!==v||
        contentProof.sha256!==JSON.parse(version.data_json).sha256||op?.value.operation!=='prepare'||
        op.value.status!=='succeeded'||op.value.contentVersionId!==v||op.value.libraryId!==contentProof.libraryId||
        op.value.input.expectedSourceRevision!==sourceRevision||capture.frameObservation!=='unknown'||
        capture.mappingId!==null||capture.timingRevision!==null||capture.snapshotId!==null) bad();
    }
    return snapshot;
  }
  for(const row of history.values()){
    const {value:n,version_id:v,revision,created_at}=row,head=notes.get(n.id);
    if(!head||head.version_id!==v||!idOK(n.clientNoteId)||n.id!==stableId([v,'note',n.clientNoteId])||
      n.contentVersionId!==v||row.id!==stableId([n.id,revision])||n.revision!==revision||revision<1||
      revision>head.revision||(!n.blind&&!same(n.author,localReviewer)&&!(n.revision===1&&head.revision===1&&same(n.author,signedAuthor(n.text))))||n.updatedAt!==created_at||
      !Number.isSafeInteger(n.createdAt)||n.createdAt<1||n.updatedAt<n.createdAt) bad();
    const base=revision===1?n:history.get(stableId([n.id,1]))?.value;
    const previous=revision>1?history.get(stableId([n.id,revision-1]))?.value:null;
    if(!base||revision>1&&(!previous||n.updatedAt<previous.updatedAt)||
      n.createdAt!==base.createdAt||!same(n.capture,base.capture)) bad();
    const snapshot=revision===1?validatePoint(n,v):linked(archivedSnapshots,n.capture.snapshotId,v);
    const body=noteText(n);
    if(!same(body,{kind:n.kind,text:n.text,category:n.category})||
      !same(n.selectedDesignShotIds,shotIds(n.selectedDesignShotIds,snapshot,'selectedDesignShotIds'))||
      revision===1&&!same(n.selectedDesignShotIds,n.capture.selectedDesignShotIds)) bad();
  }
  for(const {value:n,version_id:v,id,revision,created_at} of notes.values()){
    const archived=history.get(stableId([id,revision]));
    if(n.id!==id||n.contentVersionId!==v||n.revision!==revision||n.createdAt!==created_at||
      !archived||!same(n,archived.value)) bad();
  }
  for(const {value:r,version_id:v,revision} of requests.values()){
    if(r.operation==='mapping.replace'){
      const saved=linked(mappings,r.receipt?.mapping?.id,v);
      if(saved?.revision!==revision||!same(saved,r.receipt.mapping)) bad();
    }
    if(r.operation==='note.append'||r.operation==='note.revise'){
      if(!r.receipt?.note) bad();
      const {currentResolution,...note}=r.receipt.note;
      const saved=linked(history,stableId([note.id,revision]),v);
      if(!same(saved,note)||!currentResolution||
        (r.operation==='note.append')!==(revision===1)) bad();
      const currentMapping=linked(mappings,currentResolution.mappingId,v,emptyMapping());
      const snapshot=linked(archivedSnapshots,currentResolution.snapshotId,v);
      if(currentMapping.id&&currentMapping.snapshotId!==currentResolution.snapshotId||
        !Array.isArray(currentResolution.segmentIds)||currentResolution.segmentIds.some(id=>!currentMapping.segments.some(s=>s.id===id))||
        typeof currentResolution.changedSinceCapture!=='boolean') bad();
      shotIds(currentResolution.designShotIds,snapshot,'currentResolution.designShotIds');
    }
  }
}
