import {imageFormat,thumbnail,photoLimit} from './photo-codec.mjs';
import path from 'node:path';
import {fileStamp} from '../project-videos/verification.mjs';
import {digest,fail,sha256} from './model.mjs';

const types={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
export const refKey=r=>digest(r.source==='hosted'?['hosted',r.mediaAssetId,r.sha256]:
  [r.assetId,r.assetVersionId,r.sha256]).slice(0,32);

function photoSource(db,ref) {
  const asset=db.prepare(`SELECT a.* FROM assets a JOIN roots r ON r.id=a.root_id
    WHERE a.id=? AND a.kind='photo' AND a.trashed=0 AND COALESCE(r.retired,0)=0`).get(ref.mediaAssetId);
  if(!asset)return {availability:'missing'};
  if(asset.sha256 && asset.sha256!==ref.sha256)return {availability:'mismatch'};
  const type=types[path.extname(asset.path).toLowerCase()];
  if(!type||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>photoLimit)return {availability:'missing'};
  return {availability:'available',asset,type};
}
export function imageSource(db,projectId,ref) {
  if(ref.source==='hosted')return photoSource(db,ref);
  // Only an image binding in this exact creative version may authorize lookup.
  const row=db.prepare(`SELECT v.snapshot FROM creative_asset_versions v
    JOIN creative_assets a ON a.id=v.asset_id WHERE a.project_id=? AND v.asset_id=? AND v.id=?`)
    .get(projectId,ref.assetId,ref.assetVersionId);
  if(!row)return {availability:'missing'};
  let snapshot;
  try{snapshot=JSON.parse(row.snapshot);}catch{return {availability:'missing'};}
  const image=snapshot.images?.find(b=>b.expected_sha256===ref.sha256);
  if(!image)return {availability:'mismatch'};
  const asset=db.prepare("SELECT * FROM assets WHERE id=? AND kind='photo' AND trashed=0").get(image.media_asset_id);
  if(!asset)return {availability:'missing'};
  if(asset.sha256&&asset.sha256!==ref.sha256)return {availability:'mismatch'};
  const type=types[path.extname(asset.path).toLowerCase()];
  if(!type || !Number.isSafeInteger(asset.size) || asset.size<1 || asset.size>photoLimit)
    return {availability:'missing'};
  return {availability:'available',asset,type};
}

export async function readReviewImage(store,projectId,ref,head,thumb=false) {
  try {return await verifiedImage(store,projectId,ref,head,thumb);}
  catch(e) {
    if(['ENOENT','ENOTDIR','SOURCE_MISSING'].includes(e.code)) fail('REVIEW_NOT_FOUND','原图文件缺失',404);
    throw e;
  }
}
async function verifiedImage(store,projectId,ref,head,thumb) {
  const ctx=imageSource(store.db,projectId,ref);
  if(ctx.availability==='missing') fail('REVIEW_NOT_FOUND','原图版本不可用',404);
  if(ctx.availability==='mismatch') fail('REVIEW_CONTENT_CHANGED','图片与当次参考摘要不一致',409);
  const filename=await store.catalog.lib.checked(ctx.asset.path,ctx.asset.root_id);
  const opened=await store.media.open({path:filename});
  try {
    if(opened.identity.size!==ctx.asset.size) fail('REVIEW_CONTENT_CHANGED','图片与当次参考摘要不一致',409);
    const bytes=Buffer.alloc(ctx.asset.size);
    let offset=0;
    while(offset<bytes.length) {
      const {bytesRead}=await opened.handle.read(bytes,offset,bytes.length-offset,offset);
      if(bytesRead===0) fail('REVIEW_CONTENT_CHANGED','图片读取期间变化',409);
      offset+=bytesRead;
    }
    const next=imageSource(store.db,projectId,ref);
    if(digest(fileStamp(await opened.handle.stat()))!==digest(opened.identity) ||
      sha256(bytes)!==ref.sha256 || next.asset?.id!==ctx.asset.id || next.asset?.path!==ctx.asset.path)
      fail('REVIEW_CONTENT_CHANGED','图片读取期间变化或摘要不同',409);
    if(ref.source==='hosted' && types['.'+imageFormat(bytes)]!==ctx.type)
      fail('REVIEW_CONTENT_CHANGED','参考图类型与文件不一致',409);
    if(thumb){
      const small=await thumbnail(bytes);
      return {bytes:head?null:small,size:small.length,type:'image/jpeg'};
    }
    return {bytes:head?null:bytes,size:bytes.length,type:ctx.type};
  }finally{await store.media.release(opened.handle);}
}
