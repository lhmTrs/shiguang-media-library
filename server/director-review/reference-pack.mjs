// Companion to storyboard JSON. Only new hosted references are included.
// Each original occurs once, even when used in many snapshots or projects.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {digest,fail,sha256} from './model.mjs';
import {readReviewImage} from './images.mjs';
import {thumbnail,photoLimit} from './photo-codec.mjs';

export function hostedEntries(rows=[]){
  const entries=new Map();
  for(const row of rows){
    const snapshot=JSON.parse(row.data_json);
    for(const ref of snapshot.references.items){
      if(ref.source!=='hosted')continue;
      const item={project:row.project_id,ref};
      entries.set(JSON.stringify([item.project,ref.mediaAssetId,ref.sha256]),item);
    }
  }
  return [...entries].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,item])=>item);
}
function inventory(store){
  store.require();
  const rows=store.db.prepare('SELECT project_id,data_json FROM director_review_snapshots').all();
  const entries=hostedEntries(rows);
  const byHash=new Map();
  for(const item of entries){
    if(!byHash.has(item.ref.sha256))byHash.set(item.ref.sha256,[]);
    byHash.get(item.ref.sha256).push(item);
  }
  const checksum=digest(entries.map(({project,ref})=>[project,ref.mediaAssetId,ref.sha256]));
  return {byHash,checksum};
}
export async function missingPhotos(store,entries){
  if(!store)return {includedInJson:false,unchecked:true};
  const missing=new Set(),mismatch=new Set(),unchecked=new Set();
  for(const {project,ref} of entries){
    try{await readReviewImage(store,project,store.photos.bound(project,ref),true);}
    catch(e){
      if(e.status===404)missing.add(ref.sha256);
      else if(e.status===409)mismatch.add(ref.sha256);
      else unchecked.add(ref.sha256);
    }
  }
  return {includedInJson:false,missing:[...missing],mismatch:[...mismatch],unchecked:[...unchecked]};
}

export async function* exportPhotos(store){
  const {checksum,byHash}=inventory(store);
  yield Buffer.from('SG-PHOTOS-1\n'+checksum+'\n');
  for(const [hash,items] of byHash){
    let data;
    for(const {project,ref} of items){
      try{data=await readReviewImage(store,project,store.photos.bound(project,ref),false);break;}
      catch(e){if(![404,409].includes(e.status))throw e;}
    }
    if(!data)fail('REVIEW_NOT_FOUND','原图缺失，无法导出完整图包',404);
    const prefix=Buffer.alloc(36);
    prefix.write(hash,0,32,'hex');
    prefix.writeUInt32BE(data.size,32);
    yield prefix;
    yield data.bytes;
  }
  yield Buffer.from('END\n');
}

const bad=()=>fail('REVIEW_BACKUP_INVALID','图包与快照不符、内容损坏或不完整',400);
function reader(stream){
  const iterator=stream[Symbol.asyncIterator]();
  let remaining=Buffer.alloc(0);
  return async function read(length){
    if(!length){
      if(remaining.length||!(await iterator.next()).done)bad();
      return;
    }
    const output=Buffer.alloc(length);
    let pos=0;
    while(pos<length){
      if(!remaining.length){
        const {done,value}=await iterator.next();
        if(done)bad();
        remaining=value;
      }
      const n=remaining.copy(output,pos,0,length-pos);
      remaining=remaining.subarray(n);
      pos+=n;
    }
    return output;
  };
}
export async function restorePhotos(store,stream){
  store.guardWrite();
  const {byHash,checksum}=inventory(store);
  const header=Buffer.from('SG-PHOTOS-1\n'+checksum+'\n');
  const read=reader(stream);
  if(!(await read(header.length)).equals(header))bad();
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sg-director-restore-'));
  let imported=0;
  try{
    for(const hash of byHash.keys()){
      const prefix=await read(36),size=prefix.readUInt32BE(32);
      if(prefix.toString('hex',0,32)!==hash||size<1||size>photoLimit)bad();
      const bytes=await read(size);
      if(sha256(bytes)!==hash)bad();
      await thumbnail(bytes);
      await fs.writeFile(path.join(dir,hash),bytes,{flag:'wx',mode:0o600});
    }
    if((await read(4)).toString()!=='END\n')bad();
    await read(0);
    // Reject incomplete packs before any catalog write. A storage failure
    // during publication is retryable; verified photos are reused on retry.
    if(inventory(store).checksum!==checksum)bad();
    for(const [hash,items] of byHash){
      const bytes=await fs.readFile(path.join(dir,hash));
      if(sha256(bytes)!==hash)bad();
      if(await store.photos.restore(hash,bytes,items))imported++;
    }
    return {images:byHash.size,imported,reused:byHash.size-imported};
  }finally{await fs.rm(dir,{recursive:true,force:true});}
}
