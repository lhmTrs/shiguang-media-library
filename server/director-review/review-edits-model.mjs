import {array,choice,compareTime,counter,invalid,object,text,time,uuid} from './model.mjs';

const states=['uncorrected','estimated','corrected'];
import {resolveTime} from './timing.mjs';

export const localReviewer=Object.freeze({kind:'user',actorId:'local-user',displayName:'本机用户'});
export const emptyMapping=()=>({id:null,revision:0,snapshotId:null,timingRevision:null,segments:[],shotCoverage:[]});

export function identifiers(value,path,allowed,limit=500,parse=uuid) {
  const ids=array(value,path,limit).map(id=>parse(id,path));
  if(new Set(ids).size!==ids.length||ids.some(id=>!allowed.has(id))) invalid(path,'存在重复或不属于此版本的编号');
  return ids;
}
export function shotIds(value,snapshot,path) {
  const allowed=new Set(snapshot?.designShots.map(s=>s.id));
  return identifiers(value,path,allowed,500,(id,p)=>text(id,p,128,{empty:false}));
}
const contains=(range,clock)=>range!==null&&compareTime(range.start,clock)<=0&&compareTime(clock,range.endExclusive)<0;
const plannedRange=shot=>shot?.plannedInClip?{
  start:{ticks:shot.plannedInClip.start,timeBase:shot.plannedInClip.timeBase},
  endExclusive:{ticks:shot.plannedInClip.end,timeBase:shot.plannedInClip.timeBase}
}:null;

export function mappingContents(input,snapshot,{timing,frames}) {
  const shots=new Map(snapshot?.designShots.map(s=>[s.id,s]));
  const byId=new Map();
  const segments=array(input.segments,'segments',2000).map((segment,i)=>{
    const p='segments['+i+']';
    object(segment,['id','range','frameRange','designShotIds','state','basis','note','author','createdAt'],p);
    const id=uuid(segment.id,p+'.id');
    if(byId.has(id)) invalid(p+'.id');
    const state=choice(segment.state,states,p+'.state');
    const basis=choice(segment.basis,['clip_plan','manual_observation'],p+'.basis');
    if(state==='estimated'&&basis!=='clip_plan'||state==='corrected'&&basis!=='manual_observation') invalid(p+'.basis');
    const designShotIds=shotIds(segment.designShotIds,snapshot,p+'.designShotIds');
    let range=null,frameRange=null;
    if(segment.range!=null){
      object(segment.range,['start','endExclusive'],p+'.range');
      range={start:time(segment.range.start,p+'.range.start'),endExclusive:time(segment.range.endExclusive,p+'.range.endExclusive')};
      if(compareTime(range.start,range.endExclusive)>=0||!timing.videoEnd||compareTime(range.endExclusive,timing.videoEnd)>0)
        invalid(p+'.range','时段必须在已知画面区间内且长度为正');
    }else if(state!=='uncorrected') invalid(p+'.range');
    if(state==='estimated'&&(!designShotIds.length||designShotIds.some(shotId=>{
      const plan=plannedRange(shots.get(shotId));
      return !plan||compareTime(plan.start,range.start)!==0||compareTime(plan.endExclusive,range.endExclusive)!==0;
    }))) invalid(p+'.range','估算段须取自快照的片内计划');
    if(segment.frameRange!=null){
      const fp=p+'.frameRange';
      object(segment.frameRange,['startFrame','endFrameExclusive'],fp);
      const startFrame=counter(segment.frameRange.startFrame,fp+'.startFrame');
      const endFrameExclusive=counter(segment.frameRange.endFrameExclusive,fp+'.endFrameExclusive');
      if(state!=='corrected'||!timing.frameIndexAvailable||startFrame>=endFrameExclusive||endFrameExclusive>frames.length||
        compareTime(frames[startFrame].start,range.start)!==0||compareTime(frames[endFrameExclusive-1].endExclusive,range.endExclusive)!==0)
        invalid(fp,'帧范围必须与同一时间修订的核准边界相符');
      frameRange={startFrame,endFrameExclusive};
    }
    const normalized={id,range,frameRange,designShotIds,state,basis,note:text(segment.note??'',p+'.note',20000)};
    byId.set(id,normalized);
    return normalized;
  });
  const corrected=segments.filter(s=>s.state==='corrected').sort((a,b)=>compareTime(a.range.start,b.range.start));
  if(corrected.some((s,i)=>i>0&&compareTime(s.range.start,corrected[i-1].range.endExclusive)<0))
    invalid('segments','已校正的片内段不能重叠');
  const coverageIds=new Set();
  const shotCoverage=array(input.shotCoverage,'shotCoverage',500).map((row,i)=>{
    const p='shotCoverage['+i+']';
    object(row,['designShotId','status','segmentIds','confirmedBy','confirmedAt','reason'],p);
    const {designShotId}=row;
    if(!shots.has(designShotId)||coverageIds.has(designShotId)) invalid(p+'.designShotId');
    coverageIds.add(designShotId);
    const status=choice(row.status,[...states,'not_generated'],p+'.status');
    const segmentIds=identifiers(row.segmentIds,p+'.segmentIds',byId,2000);
    const linked=segments.filter(s=>s.designShotIds.includes(designShotId));
    const exactLinks=linked.length===segmentIds.length&&linked.every(segment=>segmentIds.includes(segment.id));
    if(!exactLinks||status==='not_generated'&&linked.length||
      (status==='corrected'||status==='estimated')&&!linked.some(segment=>segment.state===status)) invalid(p+'.segmentIds');
    return {designShotId,status,segmentIds,reason:text(row.reason??null,p+'.reason',20000,{nullable:true})};
  });
  return {segments,shotCoverage};
}

export function resolveContext(mapping,snapshot,timing,clock) {
  let hits=[];
  if(clock&&(!timing.videoEnd||compareTime(clock,timing.videoEnd)<0)){
    if(mapping.id){
      hits=mapping.segments.filter(s=>contains(s.range,clock));
      const corrected=hits.filter(s=>s.state==='corrected');
      if(corrected.length) hits=corrected;
    }else hits=(snapshot?.designShots??[]).filter(s=>contains(plannedRange(s),clock))
      .map(s=>({id:null,designShotIds:[s.id],state:'estimated',frameRange:null}));
  }
  const designShotIds=[...new Set(hits.flatMap(s=>s.designShotIds))];
  const state=hits.length>1||designShotIds.length>1?'ambiguous':hits[0]?.state??'unmapped';
  const precision=hits.length===1&&hits[0].frameRange?'frame_index_verified':
    state==='estimated'||state==='ambiguous'&&hits.some(s=>s.state==='estimated')?'estimated':'time_only';
  return {mappingId:mapping.id,segmentIds:hits.map(s=>s.id).filter(Boolean),designShotIds,state,precision};
}

// Legacy agent clients sign the text. This is attribution, not authentication.
export function signedAuthor(value) {
  const name=/^(Codex|Gemini|Claude)｜/.exec(value)?.[1];
  return name?{kind:'agent',actorId:'signed-'+name.toLowerCase(),displayName:name}:localReviewer;
}
export function noteText(input) {
  return {kind:choice(input.kind,['marker','observation','judgment'],'kind'),
    text:text(input.text,'text',20000),
    category:choice(input.category??null,[null,'storyboard','prompt','generation','unclear'],'category')};
}

export function captureRecord(capture,mapping,snapshot,timing,frames) {
  const clock=time(capture.time,'capture.time');
  const observedFrameIndex=capture.observedFrameIndex??null;
  const frameObservation=choice(capture.frameObservation??'unknown',['presented','estimated','unknown'],'capture.frameObservation');
  const timingRevision=capture.timingRevision??null;
  if(observedFrameIndex!==null) counter(observedFrameIndex,'capture.observedFrameIndex');
  if(frameObservation==='presented'&&(timingRevision===null||observedFrameIndex===null||
    resolveTime(timing,frames,clock).frameIndex!==observedFrameIndex)||
    frameObservation==='unknown'&&observedFrameIndex!==null) invalid('capture.frameObservation');
  const mappingId=capture.mappingId??null,snapshotId=capture.snapshotId??null;
  if(mapping.id&&mapping.snapshotId!==snapshotId) invalid('capture.snapshotId');
  if(mapping.id&&timingRevision!==null&&mapping.timingRevision!==timingRevision) invalid('capture.timingRevision');
  const selectedDesignShotIds=shotIds(capture.selectedDesignShotIds??[],snapshot,'capture.selectedDesignShotIds');
  const resolved=resolveContext(mapping,snapshot,timing,clock);
  return {time:clock,observedFrameIndex,frameObservation,timingRevision,mappingId,snapshotId,selectedDesignShotIds,
    ...(capture.backfill===undefined?{}:{backfill:capture.backfill}),
    designShotIdsAtCapture:selectedDesignShotIds.length?selectedDesignShotIds:resolved.designShotIds,
    segmentIdsAtCapture:resolved.segmentIds,resolutionAtCapture:selectedDesignShotIds.length?'explicit_selection':resolved.state};
}
