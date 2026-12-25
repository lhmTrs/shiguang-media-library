import {array,choice,compareTime,digest,fail,hashOK,invalid,object,sha256,text,time,uuid} from './model.mjs';

const missingDoc = () => ({state:'missing',text:null,sha256:null});
const metadata = (v,p,max=512) => text(v,p,max,{nullable:true});
function checked(value,path) {
  if (value!==null && !hashOK(value)) invalid(path);
  return value;
}
function mismatch(path) {
  fail('REVIEW_SNAPSHOT_INVALID','原文或来源摘要不一致',422,undefined,[{path,code:'DIGEST_MISMATCH',message:'摘要不一致'}]);
}
function document(value,p) {
  if (value===undefined || value===null) return missingDoc();
  object(value,['text','sha256','state'],p);
  if (value.text===null) {
    if ((value.state??'missing')!=='missing' || value.sha256!=null) invalid(p);
    return missingDoc();
  }
  const body=text(value.text,p+'.text',2*1024*1024);
  const sha=sha256(body);
  if (value.sha256!=null && sha!==value.sha256) mismatch(p+'.sha256');
  if ((value.state??'available')!=='available') invalid(p+'.state');
  return {state:'available',text:body,sha256:sha};
}
function range(value,p) {
  if (value===undefined || value===null) return null;
  object(value,['start','end','timeBase'],p);
  const start=time({ticks:value.start,timeBase:value.timeBase},p+'.start');
  const end=time({ticks:value.end,timeBase:value.timeBase},p+'.end');
  if(compareTime(start,end)>=0) invalid(p);
  return {start:start.ticks,end:end.ticks,timeBase:start.timeBase};
}
function imageRef(value,p) {
  object(value,['assetId','assetVersionId','sha256','originalLabel'],p);
  if(!hashOK(value.sha256)) invalid(p+'.sha256');
  return {assetId:uuid(value.assetId,p+'.assetId'),assetVersionId:uuid(value.assetVersionId,p+'.assetVersionId'),
    sha256:value.sha256,originalLabel:metadata(value.originalLabel??null,p+'.originalLabel')};
}
function refs(value, p, max) {
  return array(value??[],p,max).map((v,i)=>imageRef(v,p+'['+i+']'));
}
function submission(value, ids) {
  const p='snapshot.submission';
  const v=value??{fullText:null};
  object(v,['fullText','sha256','state','segmentation'],p);
  const doc=document({text:v.fullText,sha256:v.sha256,state:v.state},p);
  const seg=v.segmentation??{mode:'unsegmented',globalRanges:[],shotRanges:[]};
  object(seg,['mode','globalRanges','shotRanges'],p+'.segmentation');
  const mode=choice(seg.mode,['verified_ranges','unsegmented'],p+'.segmentation.mode');
  const bytes=Buffer.from(doc.text??'');
  const utf8Boundary=i=>i===bytes.length || (bytes[i]&0xc0)!==0x80;
  const all=[];
  const ranges=(values,key)=>array(values,key,1000).map((r,i)=>{
    const q=key+'['+i+']';
    object(r,['startByte','endByte'],q);
    const {startByte:a,endByte:b}=r;
    if (!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>bytes.length||!utf8Boundary(a)||!utf8Boundary(b)) invalid(q,'原文范围必须落在 UTF-8 字符边界');
    all.push([a,b]);
    return {startByte:a,endByte:b};
  });
  const globalRanges=ranges(seg.globalRanges,p+'.globalRanges');
  const shotRanges=array(seg.shotRanges,p+'.shotRanges',500).map((r,i)=>{
    const q=p+'.shotRanges['+i+']';
    object(r,['shotId','ranges'],q);
    if(!ids.has(r.shotId)) invalid(q+'.shotId');
    return {shotId:r.shotId,ranges:ranges(r.ranges,q+'.ranges')};
  });
  if(new Set(shotRanges.map(r=>r.shotId)).size!==shotRanges.length||
      mode==='unsegmented'&&(globalRanges.length||shotRanges.length)||
      mode==='verified_ranges'&&(!doc.text||!shotRanges.length||shotRanges.some(r=>!r.ranges.length))) invalid(p+'.segmentation');
  all.sort((a,b)=>a[0]-b[0]);
  if(all.some((r,i)=>i>0&&r[0]<all[i-1][1])) invalid(p+'.segmentation','提交原文段落不能重叠');
  return {fullText:doc.text,sha256:doc.sha256,state:doc.state,segmentation:{mode,globalRanges,shotRanges}};
}
export function actor(value, local) {
  object(value,['kind','actorId','displayName'],'actor');
  if(value.kind==='user') {
    if(Object.keys(value).length!==1) invalid('actor');
    return local;
  }
  choice(value.kind,['agent'],'actor.kind');
  return {kind:'agent',actorId:text(value.actorId,'actor.actorId',128,{empty:false}),
    displayName:text(value.displayName,'actor.displayName',120,{empty:false})};
}
function evidence(value) {
  const p='snapshot.evidence';
  object(value,['origin','verifier','verifiedAt','claims'],p);
  const verifier=value.verifier;
  object(verifier,['kind','actorId','displayName'],p+'.verifier');
  const verifiedAt=value.verifiedAt??null;
  if(verifiedAt!==null&&(!Number.isSafeInteger(verifiedAt)||verifiedAt<1)) invalid(p+'.verifiedAt');
  const claims=array(value.claims,p+'.claims',2000).map((v,i)=>{
    const k=p+'.claims['+i+']';
    object(v,['fieldPath','state','basisLabel','basisObjectId','basisSha256'],k);
    const state=choice(v.state,['verified','unverified','missing'],k+'.state');
    if(state==='verified'&&(verifiedAt===null||!v.basisLabel)) invalid(k,'已核实材料须记录依据与核实时间');
    return {fieldPath:text(v.fieldPath,k+'.fieldPath',200,{empty:false}),state,
      basisLabel:metadata(v.basisLabel??null,k+'.basisLabel'),
      basisObjectId:metadata(v.basisObjectId??null,k+'.basisObjectId'),
      basisSha256:checked(v.basisSha256??null,k+'.basisSha256')};
  });
  if(new Set(claims.map(v=>v.fieldPath)).size!==claims.length) invalid(p+'.claims');
  return {origin:choice(value.origin,['manual_backfill','provider_receipt'],p+'.origin'),
    verifier:{kind:choice(verifier.kind,['user','agent'],p+'.verifier.kind'),
      actorId:text(verifier.actorId,p+'.verifier.actorId',128,{empty:false}),
      displayName:text(verifier.displayName,p+'.verifier.displayName',120,{empty:false})},verifiedAt,claims};
}
export function snapshotInput(v) {
  const p='snapshot';
  object(v,['schemaVersion','recordMode','sourceRecord','designShots','storyboardDocument','wholeClipIntent','submission','references','generation','evidence'],p);
  if(Buffer.byteLength(JSON.stringify(v))>2*1024*1024) fail('REVIEW_PAYLOAD_TOO_LARGE','随片快照超过 2 MiB',413);
  if(v.schemaVersion!==1||v.recordMode!=='manual_backfill') invalid(p+'.recordMode');
  const source=v.sourceRecord;
  const sourceRecord={};
  object(source,['sourceType','sourceObjectId','sourceRevision','label','sourceDigest'],p+'.sourceRecord');
  sourceRecord.sourceType=choice(source.sourceType,['manual_document','library_history','generation_receipt'],p+'.sourceRecord.sourceType');
  for(const k of ['sourceObjectId','sourceRevision','label']) sourceRecord[k]=metadata(source[k]??null,p+'.sourceRecord.'+k);
  sourceRecord.sourceDigest=checked(source.sourceDigest??null,p+'.sourceRecord.sourceDigest');
  const ids=new Set();
  let cameraTotal=0;
  const designShots=array(v.designShots,p+'.designShots',500).map((shot,i)=>{
    const q=p+'.designShots['+i+']';
    object(shot,['id','formalShotId','shotNumber','title','intent','original','plannedInSource','plannedInClip','cameraMapRefs'],q);
    const id=uuid(shot.id,q+'.id');
    if(ids.has(id)) invalid(q+'.id','镜头标识重复');
    ids.add(id);
    const cameraMapRefs=refs(shot.cameraMapRefs,q+'.cameraMapRefs',100);
    cameraTotal+=cameraMapRefs.length;
    if(cameraTotal>100) fail('REVIEW_PAYLOAD_TOO_LARGE','机位图引用超过上限',413);
    return {id,formalShotId:metadata(shot.formalShotId??null,q+'.formalShotId',160),
      shotNumber:text(shot.shotNumber,q+'.shotNumber',120,{empty:false}),
      title:metadata(shot.title??null,q+'.title'),intent:metadata(shot.intent??null,q+'.intent',20000),
      original:document(shot.original,q+'.original'),plannedInSource:range(shot.plannedInSource,q+'.plannedInSource'),
      plannedInClip:range(shot.plannedInClip,q+'.plannedInClip'),cameraMapRefs};
  });
  const ref=v.references??{orderVersion:'1',items:[]};
  object(ref,['orderVersion','manifestSha256','items'],p+'.references');
  const items=array(ref.items,p+'.references.items',100).map((r,i)=>{
    const q=p+'.references.items['+i+']';
    if(r?.source==='hosted'){
      object(r,['order','role','source','mediaAssetId','sha256','originalLabel'],q);
      if(r.order!==i+1) invalid(q+'.order');
      if(!hashOK(r.sha256)) invalid(q+'.sha256');
      return {order:r.order,role:choice(r.role,['reference','first_frame','last_frame'],q+'.role'),
        source:'hosted',mediaAssetId:uuid(r.mediaAssetId,q+'.mediaAssetId'),sha256:r.sha256,
        originalLabel:metadata(r.originalLabel??null,q+'.originalLabel')};
    }
    object(r,['order','role','assetId','assetVersionId','sha256','originalLabel'],q);
    const {order,role,...identity}=r;
    if(order!==i+1) invalid(q+'.order','参考图顺序须从1连续编号');
    return {order,role:choice(role,['reference','first_frame','last_frame'],q+'.role'),...imageRef(identity,q)};
  });
  const orderVersion=text(ref.orderVersion,p+'.references.orderVersion',128,{empty:false});
  const manifestSha256=digest({schemaVersion:1,orderVersion,items});
  if(ref.manifestSha256!=null&&ref.manifestSha256!==manifestSha256) mismatch(p+'.references.manifestSha256');
  const generation=v.generation??{};
  const g=p+'.generation';
  object(generation,['provider','modelId','requestedParameters','taskId'],g);
  const params=generation.requestedParameters??null;
  if(params!==null) {
    object(params,['durationSeconds','aspectRatio','resolution','seed','mode','audio','quality','modelVersion'],g+'.requestedParameters');
    for(const [k,x] of Object.entries(params)) {
      if(typeof x==='string') text(x,g+'.requestedParameters.'+k,200);
      else if(typeof x!=='boolean'&&!(typeof x==='number'&&Number.isFinite(x))) invalid(g+'.requestedParameters.'+k);
    }
  }
  return {schemaVersion:1,recordMode:v.recordMode,sourceRecord,designShots,
    storyboardDocument:document(v.storyboardDocument,p+'.storyboardDocument'),
    wholeClipIntent:metadata(v.wholeClipIntent??null,p+'.wholeClipIntent',20000),submission:submission(v.submission,ids),
    references:{orderVersion,manifestSha256,items},generation:{provider:metadata(generation.provider??null,g+'.provider'),
      modelId:metadata(generation.modelId??null,g+'.modelId'),taskId:metadata(generation.taskId??null,g+'.taskId'),requestedParameters:params},evidence:evidence(v.evidence)};
}

export function shotContext(snapshot, shot) {
  const s=snapshot?.submission;
  const bytes=Buffer.from(s?.fullText??'');
  const slice=r=>bytes.subarray(r.startByte,r.endByte).toString('utf8');
  const ranges=s?.segmentation.shotRanges.find(r=>r.shotId===shot?.id)?.ranges;
  return {shot:shot??null,originalText:shot?shot.original.text:snapshot?.storyboardDocument.text??null,submission:{
    mode:s?.segmentation.mode??'unsegmented',shotText:ranges?.map(slice).join('\n')??null,
    fullText:s?.segmentation.mode==='verified_ranges'&&ranges?.length?null:s?.fullText??null,
    globalText:s?.segmentation.globalRanges.map(slice)??[]},
    cameraMaps:shot?.cameraMapRefs??[],references:snapshot?.references.items??[],evidence:snapshot?.evidence??null};
}
