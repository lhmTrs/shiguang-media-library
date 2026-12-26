import {canonical,idOK} from '../project-assets/model.mjs';
import {compareTime,hashOK,digest,fail,stableId,time} from './model.mjs';
import {REVIEW_BASE_TABLES,REVIEW_TABLES,reviewColumns} from './schema.mjs';
import {snapshotInput} from './snapshot.mjs';
import {reviewTableExists} from './store.mjs';
import {validateReviewEdits} from './review-edits-backup.mjs';

const [VERSIONS,REQUESTS,TIMINGS,SNAPSHOTS]=REVIEW_TABLES;
const read=r=>JSON.parse(r.data_json);
const bad=()=>fail('REVIEW_BACKUP_INVALID','导演台备份的版本、内容或归属无效',400);
const cleanRow=(table,row)=>{
  if(table!==VERSIONS) return row;
  const {sha256,byteSize}=read(row);
  return {...row,data_json:canonical({sha256,byteSize})};
};
export function reviewBackup(db) {
  const tables=tablesFor(db);
  if(!tables.length)return undefined;
  if(tables.length!==REVIEW_BASE_TABLES.length&&tables.length!==REVIEW_TABLES.length||
    !REVIEW_BASE_TABLES.every(table=>tables.includes(table)))
    fail('REVIEW_STORAGE_UNAVAILABLE','导演台存储尚未完整准备，无法生成备份',503);
  return Object.fromEntries(tables.map(table=>[table,db.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map(r=>cleanRow(table,r))]));
}
function assertTiming(value,row,version) {
  const {timing,frames}=value;
  if(timing?.timingRevision!==row.id||timing.contentSha256!==read(version).sha256||
    !Array.isArray(frames)||frames.length>60000)bad();
  if(timing.videoEnd!==null)time(timing.videoEnd,'videoEnd');
  if(timing.containerEnd!==null)time(timing.containerEnd,'containerEnd');
  if(timing.frameIndexAvailable!==true){
    if(timing.frameIndexAvailable!==false||frames.length||timing.totalFrames!==null||
      !['time_only','estimated'].includes(timing.precision))bad();
    return;
  }
  if(timing.totalFrames!==frames.length||!frames.length||timing.precision!=='frame_index_verified'||
    !['cfr','vfr'].includes(timing.frameRateMode)||timing.videoEnd===null)bad();
  let previous={ticks:'0',timeBase:{num:'1',den:'1'}};
  for(const [i,frame] of frames.entries()){
    const start=time(frame.start,'frame.start'),end=time(frame.endExclusive,'frame.endExclusive');
    if(frame.frameIndex!==i||typeof frame.keyFrame!=='boolean'||!/^-?\d{1,18}$/.test(frame.originalPts)||
      compareTime(start,end)>=0||compareTime(start,previous)!==0)bad();
    previous=end;
  }
  if(compareTime(previous,timing.videoEnd)!==0)bad();
}
function tablesFor(db) {
  return REVIEW_TABLES.filter(table=>reviewTableExists(db,table));
}
function archivedSnapshot(projected){
  const clean=({availability:_,previewUrl:__,...ref})=>ref;
  return {...projected,designShots:projected.designShots.map(s=>({...s,cameraMapRefs:s.cameraMapRefs.map(clean)})),
    references:{...projected.references,items:projected.references.items.map(clean)}};
}
export function validateReviewBackup(input,projects) {
  if(!input||typeof input!=='object'||Array.isArray(input)) bad();
  const keys=canonical(Object.keys(input).sort());
  const hasEdits=keys===canonical([...REVIEW_TABLES].sort());
  if(!hasEdits&&keys!==canonical([...REVIEW_BASE_TABLES].sort())) bad();
  const scope=new Set(projects.filter(p=>p.project_kind==='normal').map(p=>p.id));
  const versions=new Map(), receiptKeys=new Set();
  for(const table of hasEdits?REVIEW_TABLES:REVIEW_BASE_TABLES) {
    if(!Array.isArray(input[table])||input[table].length>100000) bad();
    const ids=new Set();
    for(const row of input[table]) {
      if(!row||canonical(Object.keys(row).sort())!==canonical([...reviewColumns].sort())||
        !idOK(row.id)||ids.has(row.id)||!scope.has(row.project_id)||!idOK(row.source_id)||!idOK(row.version_id)||
        !Number.isSafeInteger(row.revision)||row.revision<0||!Number.isSafeInteger(row.created_at)||row.created_at<1||
        typeof row.data_json!=='string'||Buffer.byteLength(row.data_json)>24*1024*1024) bad();
      ids.add(row.id);
      let value;
      try{value=read(row);}catch{bad();}
      if(!value||typeof value!=='object'||Array.isArray(value)) bad();
      if(table===VERSIONS) {
        if(Object.keys(value).sort().join()!=='byteSize,sha256'||!hashOK(value.sha256)||
          !Number.isSafeInteger(value.byteSize)||value.byteSize<1||row.id!==row.version_id||
          row.id!==stableId([row.project_id,row.source_id,value.sha256])) bad();
        versions.set(row.id,row);
        continue;
      }
      const version=versions.get(row.version_id);
      const own=version?.project_id===row.project_id&&version.source_id===row.source_id;
      if(table===REQUESTS&&value.operation==='prepare') {
        if(row.id!==stableId([row.project_id,row.source_id,null,'prepare',value.requestId])||
          !idOK(value.requestId)||!hashOK(value.hash)||value.hash!==digest(value.input)||
          !['queued','running','succeeded','failed','unknown'].includes(value.status)||
          row.version_id!==row.id&&!own||value.contentVersionId!=null&&
          (versions.get(value.contentVersionId)?.project_id!==row.project_id||versions.get(value.contentVersionId)?.source_id!==row.source_id)||
          value.receipt?.operationId!==row.id||value.receipt?.requestId!==value.requestId) bad();
        continue;
      }
      if(!own) bad();
      if(table===SNAPSHOTS) {
        const {id,revision,createdAt,createdBy,sha256,verificationState,...body}=value;
        if(id!==row.id||createdAt!==row.created_at||revision!==row.revision||!createdBy||
          !['verified','unverified'].includes(verificationState)||sha256!==digest(body)) bad();
        try {if(!snapshotInput(body))bad();}catch{bad();}
        const key=row.version_id+'/'+row.revision;
        if(receiptKeys.has(key)) bad();
        receiptKeys.add(key);
      }
      if(table===TIMINGS){try{assertTiming(value,row,version);}catch{bad();}}
      if(table===REQUESTS&&(!['snapshot.append',...(hasEdits?['mapping.replace','note.append','note.revise','blind.round']:[])].includes(value.operation)||!idOK(value.requestId)||!hashOK(value.hash)||
        row.id!==stableId([row.project_id,row.source_id,row.version_id,value.operation,value.requestId]))) bad();
    }
  }
  const snapshots=new Map(input[SNAPSHOTS].map(row=>[row.id,row]));
  const timings=new Map(input[TIMINGS].map(row=>[row.id,row]));
  for(const row of input[REQUESTS]) {
    const value=read(row);
    if(value.operation==='prepare'){
      if(value.timingRevision!=null&&timings.get(value.timingRevision)?.version_id!==value.contentVersionId) bad();
      continue;
    }
    if(value.operation!=='snapshot.append') continue;
    const snapshot=snapshots.get(value.receipt?.snapshot?.id);
    if(snapshot?.version_id!==row.version_id||value.receipt.revision!==snapshot.revision) bad();
    try{
      if(canonical(archivedSnapshot(value.receipt.snapshot))!==canonical(read(snapshot)))bad();
    }catch{bad();}
  }
  if(hasEdits) try{validateReviewEdits(input,versions,snapshots,timings,bad);}catch{bad();}
  return input;
}
export function restoreReviewRows(db,input) {
  const tables=REVIEW_TABLES.filter(table=>Object.hasOwn(input,table));
  if(tables.some(table=>!reviewTableExists(db,table)))
    fail('REVIEW_STORAGE_UNAVAILABLE','先准备导演台存储才能恢复备份',503);
  for(const table of tables) for(const row of input[table]){
    const old=db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(row.id);
    if(old) {
      if(canonical(cleanRow(table,old))!==canonical(row)) fail('REVIEW_RESTORE_CONFLICT','已有不同的导演台版本，未覆盖',409);
    } else {
      db.prepare(`INSERT INTO ${table}(${reviewColumns.join(',')}) VALUES(?,?,?,?,?,?,?)`).run(...reviewColumns.map(k=>row[k]));
    }
  }
}
