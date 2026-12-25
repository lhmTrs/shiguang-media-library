import {prepareReferencePhotos} from '../../shared/director-reference-photos.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {picture} from './director-reference-cases.mjs';
import {sha256} from '../../server/director-review/model.mjs';
import {photoProof} from '../../server/director-review/reference-photos.mjs';

export async function photoHttp({origin,cookie,session,p,s,v,P,V,call,draft}){
  const bytes=picture(),hash=sha256(bytes),proof=photoProof([session.instanceId,p,s,v],bytes);
  const body={sha256:hash,proof,byteSize:bytes.length};
  const check=()=>call(V+'/reference-images/resolve',{method:'POST',body});
  assert.equal((await call(V+'/reference-images/resolve',{method:'POST',body,noHeader:true})).status,400);
  const list=async()=> (await fetch(origin+'/api/assets?kind=photo',{headers:{cookie}})).json();
  const before=(await list()).total;
  const first=await check();
  assert.equal(first.status,200,await first.clone().text());
  const ticket=await first.json();
  assert.equal(ticket.state,'upload');
  const put=token=>fetch(origin+P+V+'/reference-images/'+hash,{method:'PUT',headers:{
    cookie,origin,'X-Local-Token':token,'X-Shiguang-Library-Id':session.instanceId,
    'Content-Type':'application/octet-stream','X-Review-Upload-Id':ticket.uploadId},body:bytes});
  assert.equal((await put('invalid')).status,403);
  const upload=await put(session.token);
  assert.equal(upload.status,201,await upload.clone().text());
  const {ref}=await upload.json();
  assert.equal((await put(session.token)).status,403);
  assert.deepEqual(await (await check()).json(),{state:'reuse',ref});
  const after=await list();
  assert.equal(after.total,before+1);
  assert.ok(after.items.some(item=>item.id===ref.mediaAssetId&&item.kind==='photo'));
  const requests=[];
  const request=async(suffix,options)=>{
    requests.push(options.method);
    const result=await fetch(origin+P+V+suffix,{...options,headers:{...options.headers,
      cookie,origin,'X-Local-Token':session.token,'X-Shiguang-Library-Id':session.instanceId}});
    assert.ok(result.ok,await result.clone().text());
    return result.json();
  };
  const scope={libraryId:session.instanceId,projectId:p,sourceId:s,contentVersionId:v};
  const slots=[{file:new File([bytes],'a.png')},{file:new File([bytes],'b.png'),role:'last_frame'}];
  const {references,referenceProofs}=await prepareReferencePhotos(scope,slots,request);
  assert.deepEqual(requests,['POST']);
  assert.deepEqual(referenceProofs,{[ref.mediaAssetId]:proof});
  assert.deepEqual(references.items.map(i=>i.order),[1,2]);
  const data=draft(randomUUID(),{references});
  const create=await call(V+'/snapshots',{method:'POST',body:{requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,
    actor:{kind:'user'},snapshot:data,referenceProofs}});
  assert.equal(create.status,201,await create.clone().text());
  const url=origin+(await create.json()).snapshot.references.items[0].previewUrl;
  assert.equal((await fetch(url)).status,401);
  const original=await fetch(url,{headers:{cookie}});
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
  const packUrl=origin+'/api/director-review/reference-pack';
  const headers={cookie,origin,'X-Local-Token':session.token,'X-Shiguang-Library-Id':session.instanceId,
    'Content-Type':'application/octet-stream'};
  const pack=await fetch(packUrl,{headers});
  assert.equal(pack.status,200);
  const restore=await fetch(packUrl,{method:'POST',headers,body:await pack.arrayBuffer()});
  assert.equal(restore.status,200,await restore.clone().text());
  assert.deepEqual(await restore.json(),{images:1,imported:0,reused:1});
  requests.length=0;
  const different=new File([picture('green')],'a.png');
  const more=await prepareReferencePhotos(scope,[{file:different},{file:different}],request);
  assert.deepEqual(requests,['POST','PUT']);
  assert.notEqual(more.references.items[0].mediaAssetId,ref.mediaAssetId);
  assert.equal((await list()).total,before+2);
  const small=await fetch(url+'&thumb=1',{headers:{cookie}});
  assert.equal(small.headers.get('content-type'),'image/jpeg');
  assert.equal((await fetch(url+'&thumb=1',{method:'HEAD',headers:{cookie}})).headers.get('content-length'),small.headers.get('content-length'));
}
