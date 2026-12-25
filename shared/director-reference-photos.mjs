// Browser / Node upload adapter. The caller owns authentication and the
// version-scoped transport. Do not persist the proofs with the snapshot.
async function hash(bytes){
  if(!globalThis.crypto?.subtle)throw Error('需要支持本地摘要计算的环境，未上传图片');
  const result=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function prepareReferencePhotos({libraryId,projectId,sourceId,contentVersionId},slots,request,{signal}={}){
  if(!Array.isArray(slots)||slots.length>100)throw Error('参考图数量超过限制');
  for(const {file,role='reference',originalLabel=null} of slots){
    if(!file?.arrayBuffer||!file.size||file.size>25*1024*1024)throw Error('请选择 25 MiB 以内的非空图片');
    if(!['reference','first_frame','last_frame'].includes(role)||
      originalLabel!==null&&(typeof originalLabel!=='string'||originalLabel.length>512))throw Error('请检查参考图用途和标签');
  }
  const scope=[libraryId,projectId,sourceId,contentVersionId];
  const prefix=new TextEncoder().encode(JSON.stringify(scope)+'\n');
  const items=[],known=new Map(),referenceProofs={};
  for(const {file,role='reference',originalLabel=null} of slots){
    signal?.throwIfAborted();
    const bytes=new Uint8Array(await file.arrayBuffer());
    const sha256=await hash(bytes);
    if(!known.has(sha256)){
      const input=new Uint8Array(prefix.length+bytes.length);
      input.set(prefix);input.set(bytes,prefix.length);
      const proof=await hash(input);
      const body=JSON.stringify({sha256,byteSize:bytes.length,proof});
      for(let attempt=0;;attempt++){
        signal?.throwIfAborted();
        let result=await request('/reference-images/resolve',{
          method:'POST',headers:{'Content-Type':'application/json'},body,signal});
        if(result.state==='pending'){
          if(attempt>=130)throw Error('同一张参考图仍在收纳，请稍后再试');
          await new Promise(resolve=>setTimeout(resolve,500));
          continue;
        }
        if(result.state==='upload'&&result.uploadId){
          signal?.throwIfAborted();
          result=await request('/reference-images/'+sha256,{
            method:'PUT',headers:{'Content-Type':'application/octet-stream','X-Review-Upload-Id':result.uploadId},
            body:bytes,signal});
        }
        const {ref}=result;
        if(!['reuse','stored'].includes(result.state)||ref?.sha256!==sha256)throw Error('参考图收纳结果与原图不符');
        if(ref.source==='hosted')referenceProofs[ref.mediaAssetId]=proof;
        known.set(sha256,ref);
        break;
      }
    }
    items.push({...known.get(sha256),order:items.length+1,role,originalLabel});
  }
  return {references:{orderVersion:'1',items},referenceProofs};
}
