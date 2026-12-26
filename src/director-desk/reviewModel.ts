import type {ByteRange, FramesPage, MappingDto, NoteDto, SnapshotDto, Time} from './contract';
import type {ReviewClient} from './reviewClient';
import {noteByline,seconds} from './desk-adapter.mjs';
import {formatTime} from './frame-model.mjs';

export type SavedNote=NoteDto & {
  revision:number;contentVersionId:string;
  capture:NoteDto['capture'] & {designShotIdsAtCapture:string[];selectedDesignShotIds:string[];snapshotId:string|null};
  currentResolution:NoteDto['currentResolution'] & {changedSinceCapture:boolean;segmentIds:string[]};
};
export type ShotInput={id:string;number:string;title:string;original:string;intent:string;from:string;to:string;excerpt:string};
export const blankShot=(i:number):ShotInput=>({id:crypto.randomUUID(),number:String(i+1).padStart(2,'0'),title:'',original:'',intent:'',from:'',to:'',excerpt:''});
const bytes=(v:string)=>new TextEncoder().encode(v).length;
function exactRange(full:string,excerpt:string):ByteRange {
  const index=full.indexOf(excerpt);
  if(index<0||full.lastIndexOf(excerpt)!==index) throw Error('按镜片段或共用约束必须在实发全文中唯一出现。无法确认时留空，直接对读全文。');
  const startByte=bytes(full.slice(0,index));
  return {startByte,endByte:startByte+bytes(excerpt)};
}
export function makeSnapshot(rows:ShotInput[],form:FormData) {
  const read=(k:string)=>String(form.get(k)??'');
  const label=read('label').trim(),fullText=read('fullText'),global=read('global');
  if (!label || !(fullText||read('document')||rows.some(r=>r.original))) throw Error('请填写来源和至少一份当次原文。');
  const shotRanges=rows.filter(s=>s.excerpt).map(s=>({shotId:s.id,ranges:[exactRange(fullText,s.excerpt)]}));
  if(global&&!shotRanges.length) throw Error('未分镜时直接展示全文，请把共用约束留空。');
  const designShots=rows.map(s=>{
    const start=Math.round(Number(s.from)*1e6),end=Math.round(Number(s.to)*1e6);
    if((s.from||s.to)&&(!s.from||!s.to||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=end)) throw Error('请核对镜 '+s.number+' 的片内起止时间。');
    return {id:s.id,shotNumber:s.number,title:s.title||null,intent:s.intent||null,original:{text:s.original||null},
      plannedInClip:s.from?{start:String(start),end:String(end),timeBase:{num:'1',den:'1000000'}}:null,cameraMapRefs:[]};
  });
  const verified=form.has('verified');
  return {schemaVersion:1,recordMode:'manual_backfill',sourceRecord:{sourceType:'manual_document',label},designShots,
    storyboardDocument:{text:read('document')||null},wholeClipIntent:read('intent')||null,
    submission:{fullText:fullText||null,segmentation:{mode:shotRanges.length?'verified_ranges':'unsegmented',shotRanges,globalRanges:global?[exactRange(fullText,global)]:[]}},
    generation:{modelId:read('model')||null,taskId:read('task')||null},
    evidence:{origin:'manual_backfill',verifier:{kind:'user',actorId:'local-user',displayName:'本机用户'},verifiedAt:verified?Date.now():null,
      claims:['storyboardDocument','submission.fullText'].map((fieldPath,i)=>({fieldPath,basisLabel:label,
        state:!(i?fullText:read('document')||rows.some(r=>r.original))?'missing':verified?'verified':'unverified'}))}};
}

export type Cut={id:string;start:number;end:number;ids:string[];note:string};
export async function makeMapping(client:ReviewClient,V:string,timingRevision:string,total:number,snapshot:SnapshotDto,mapping:MappingDto,cuts:Cut[],missing:string[]) {
  const sorted=[...cuts].sort((a,b)=>a.start-b.start);
  if(!sorted.length) throw Error('请先添加实片段。');
  const times=new Map<number,Time>();
  for(const [i,c] of sorted.entries()) {
    if(!Number.isInteger(c.start)||!Number.isInteger(c.end)||c.start<0||c.end<=c.start||c.end>total||i&&sorted[i-1].end>c.start) throw Error('请检查第 '+(i+1)+' 段的范围。首末帧均计入，段落不能重叠。');
  }
  // Always read the source PTS, including the final video boundary. Never use the audio tail or nominal fps.
  for(const n of new Set(sorted.flatMap(c=>[c.start,c.end]))) {
    if(times.has(n))continue;
    const offset=Math.min(n,total-1);
    const page=await client.get<FramesPage>(V+'/frames?timingRevision='+encodeURIComponent(timingRevision)+'&offset='+offset+'&limit=128');
    if(page.timingRevision!==timingRevision||page.total!==total||page.items[0]?.frameIndex!==offset)throw Error('帧表已变，请刷新后核对。');
    for(const item of page.items) {
      times.set(item.frameIndex,item.start);
      if(item.frameIndex===total-1)times.set(total,item.endExclusive);
    }
  }
  const segments=sorted.map(c=>({id:c.id,state:'corrected',basis:'manual_observation',note:c.note,designShotIds:c.ids,
    frameRange:{startFrame:c.start,endFrameExclusive:c.end},range:{start:times.get(c.start),endExclusive:times.get(c.end)}}));
  const shotCoverage=snapshot.designShots.map(s=>{
    const segmentIds=sorted.filter(c=>c.ids.includes(s.id)).map(c=>c.id);
    return {designShotId:s.id,segmentIds,status:segmentIds.length?'corrected':missing.includes(s.id)?'not_generated':'uncorrected'};
  });
  return {segments,shotCoverage,snapshotId:snapshot.id,timingRevision,expectedRevision:mapping.revision};
}

export async function pages<T>(client:ReviewClient,path:string,signal?:AbortSignal,expectedMapping?:string|null){
  const items:T[]=[];
  let revision:string|undefined;
  for(;;){
    const page=await client.get<{items:T[];total:number;currentMappingId?:string|null;notesRevision?:string}>(path+(path.includes('?')?'&':'?')+'offset='+items.length+'&limit=100'+(revision?'&notesRevision='+encodeURIComponent(revision):''),signal);
    if(revision&&page.notesRevision!==revision)throw Error('批注已更新，请刷新。');
    revision=page.notesRevision;
    if(expectedMapping!==undefined&&page.currentMappingId!==expectedMapping)throw Error('切点已更新，请重新打开对照。');
    items.push(...page.items);
    if(items.length===page.total)return items;
    if(!page.items.length||items.length>page.total)throw Error('分页结果有变化，请刷新。');
  }
}
export function noteText(name:string,version:string,snapshot:SnapshotDto|null,notes:SavedNote[]){
  const titles=new Map(snapshot?.designShots.map(s=>[s.id,'镜 '+s.shotNumber]));
  return [name+' · 内容版本 '+version,...(['marker','observation','judgment'] as const).map((kind,i)=>{
    const list=notes.filter(n=>n.kind===kind).map(n=>{
      const r=n.currentResolution,ids=r.designShotIds.map(id=>titles.get(id)??id).join('+')||'未对应';
      const changed=r.changedSinceCapture?'（打点时 '+(n.capture.designShotIdsAtCapture.map(id=>titles.get(id)??id).join('+')||'未对应')+'）':'';
      return [formatTime(seconds(n.capture.time)),ids+changed,noteByline(n),n.text||'（未写原话）',...(n.blind?.reason?['复核原因 · '+n.blind.reason]:[])].join('  ');
    });
    return ['批注原话','实片观察','原因判断'][i]+'\n'+(list.join('\n')||'无');
  })].join('\n\n');
}
