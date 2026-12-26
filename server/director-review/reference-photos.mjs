import path from 'node:path';
import {existsSync} from 'node:fs';
import {MediaReceipts} from '../file-intake/media-receipts.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {fail,hashOK,invalid,object,sha256,stableId} from './model.mjs';
import {readReviewImage} from './images.mjs';
import {imageFormat,photoLimit,thumbnail} from './photo-codec.mjs';

// Knowing a digest from evidence is insufficient to adopt someone else's photo.
// Proofs re-read the bytes, and are specific to a library/project/video/version.
export function photoProof(scope,bytes) {
  return createHash('sha256').update(JSON.stringify(scope)+'\n').update(bytes).digest('hex');
}
const conflict=()=>fail('REVIEW_CONTENT_CHANGED','图片已变化，请重新核对原图',409);
const forbidden=()=>fail('REVIEW_REFERENCE_PROOF','需用本次原图核对参考图归属',403);
const folder='导演台参考图';

export class ReferencePhotos {
  constructor(owner,intake) {
    this.owner=owner;
    this.intake=intake;
    this.pending=new Map();
  }
  scope(p,s,v){
    this.owner.version(p,s,v);
    this.owner.guardWrite();
    return [this.owner.libraryId(),p,s,v];
  }
  async current(p,s,v) {
    const scope=this.scope(p,s,v);
    if((await this.owner.entry(p,s)).currentContentVersionId!==v)
      fail('REVIEW_CONTENT_CHANGED','当前视频版本已变化',409);
    return scope;
  }
  async match(p,hash,byteSize,{photosOnly=false}={}){
    const db=this.owner.db;
    // A matching project version is the best provenance. Never search another
    // project's creative versions or use evidence labels as a file locator.
    const versions=photosOnly?[]:db.prepare(`SELECT v.id,v.asset_id FROM creative_asset_versions v
      JOIN creative_assets a ON a.id=v.asset_id WHERE a.project_id=? AND v.snapshot LIKE ?
      ORDER BY v.version DESC,v.id`).all(p,'%'+hash+'%');
    for(const row of versions){
      const ref={assetId:row.asset_id,assetVersionId:row.id,sha256:hash};
      const match=await this.checked(p,ref,byteSize);
      if(match)return match;
    }
    // Scanned photos need not yet have a hash. Narrow them by byte length
    // and verify the file itself, including indexed hits.
    const photos=db.prepare(`SELECT a.id FROM assets a JOIN roots r ON r.id=a.root_id
      WHERE a.kind='photo' AND a.trashed=0 AND COALESCE(r.retired,0)=0 AND a.size=?
      AND (a.sha256=? OR a.sha256 IS NULL OR a.sha256='') ORDER BY a.sha256 DESC,a.id`).all(byteSize,hash);
    for(const row of photos){
      const match=await this.checked(p,{source:'hosted',mediaAssetId:row.id,sha256:hash},byteSize);
      if(match)return match;
    }
    return null;
  }
  async checked(p,ref,byteSize){
    try {
      const {bytes}=await readReviewImage(this.owner,p,ref,false);
      if(bytes.length===byteSize)return {ref,bytes};
    }catch(e){
      if(!['REVIEW_NOT_FOUND','REVIEW_CONTENT_CHANGED','SOURCE_CHANGED','REVIEW_INVALID_IMAGE'].includes(e.code))throw e;
    }
  }
  prune(now=Date.now()){
    for(const [key,value] of this.pending)if(!value.busy&&value.until<=now)this.pending.delete(key);
  }
  async resolve(p,s,v,input){
    object(input,['sha256','byteSize','proof'],'photo');
    const {sha256:hash,byteSize,proof}=input;
    if(!hashOK(hash)||!hashOK(proof))invalid('photo.sha256/proof');
    if(!Number.isSafeInteger(byteSize)||byteSize<1||byteSize>photoLimit)invalid('photo.byteSize');
    const scope=await this.current(p,s,v);
    const match=await this.match(p,hash,byteSize);
    if(match){
      if(photoProof(scope,match.bytes)!==proof)forbidden();
      return {state:'reuse',ref:match.ref};
    }
    const now=Date.now();
    this.prune(now);
    if(this.pending.has(hash))return {state:'pending',retryAfterMs:500};
    if(this.pending.size>=256)fail('REVIEW_BUSY','待上传图片过多',429);
    const uploadId=randomUUID();
    this.pending.set(hash,{scope,byteSize,proof,uploadId,until:now+60000});
    return {state:'upload',uploadId};
  }
  async upload(p,s,v,hash,uploadId,readBytes) {
    const ticket=this.pending.get(hash);
    const scope=this.scope(p,s,v);
    if(!ticket||ticket.busy||ticket.uploadId!==uploadId||ticket.until<=Date.now()||
      JSON.stringify(scope)!==JSON.stringify(ticket.scope))forbidden();
    ticket.busy=true;
    try{
      const bytes=await readBytes(ticket.byteSize);
      if(bytes.length!==ticket.byteSize||sha256(bytes)!==hash||photoProof(scope,bytes)!==ticket.proof)conflict();
      await thumbnail(bytes);
      await this.current(p,s,v);
      const existing=await this.match(p,hash,bytes.length);
      if(existing)return {state:'reuse',ref:existing.ref};
      const mediaAssetId=await this.importPhoto(bytes,hash);
      const ref={source:'hosted',mediaAssetId,sha256:hash};
      await readReviewImage(this.owner,p,ref,true);
      return {state:'stored',ref};
    }finally{this.pending.delete(hash);}
  }
  async importPhoto(bytes,hash,directory=folder){
    const intake=this.intake;
    if(!intake||intake.libraryId!==this.owner.libraryId())
      fail('REVIEW_STORAGE_UNAVAILABLE','摄影照片收纳未就绪',503);
    if(process.env.MEDIA_READONLY_FILES==='1')fail('REVIEW_READ_ONLY','素材库文件只读',403);
    try{await intake.createFolder('photo',{name:directory});}
    catch(e){if(e.code!=='FOLDER_EXISTS')throw e;}
    const target=await intake.prepare({kind:'photo',scope:'library',directory});
    const requestId=randomUUID(),ext=imageFormat(bytes);
    let fileName=hash+'.'+ext;
    // A missing file can still have a catalog entry. Leave that ID intact.
    if(this.owner.db.prepare('SELECT id FROM assets WHERE path=?').get(path.join(target.target,fileName)))
      fileName=hash+'-'+requestId+'.'+ext;
    await intake.start(target,{requestId,fileName,bytes:bytes.length});
    let receipt=await intake.upload(target,requestId,Readable.from([bytes]));
    if(receipt.status==='duplicate'){
      const same=intake.read(target,requestId).candidates.find(c=>c.hash===hash);
      receipt=await intake.resolve(target,requestId,same?{choice:'reuse',candidateId:same.id}:{choice:'rename'});
    }
    if(receipt.status!=='ready'||!receipt.assetId)conflict();
    // A cleanup failure must never turn a committed receipt into a retry.
    try{await intake.cleanup(target,requestId);}
    catch(e){console.warn('Director reference stage cleanup deferred',requestId,e.code);}
    return receipt.assetId;
  }
  // A portable JSON snapshot keeps its original media ID forever. Only
  // an explicit, byte-verified restore can map it to a new local photo ID.
  recoveryId(project,ref){
    return stableId([this.owner.libraryId(),project,ref.mediaAssetId,ref.sha256]);
  }
  receipts(create){
    if(this.recovery)return this.recovery;
    const base=path.join(this.intake?.dataDir??this.owner.catalog.lib.dataDir,'director-review','photo-links');
    if(!create&&!existsSync(base))return null;
    return this.recovery=new MediaReceipts(base).init();
  }
  bound(project,ref){
    if(ref.source!=='hosted')return ref;
    try {
      const link=this.receipts(false)?.read(this.recoveryId(project,ref));
      if(link)return {...ref,mediaAssetId:link.mediaAssetId};
    }catch(e){if(e.code!=='IMPORT_NOT_FOUND')throw e;}
    return ref;
  }
  async restore(hash,bytes,items){
    this.owner.guardWrite();
    this.prune();
    if(this.pending.has(hash))fail('REVIEW_BUSY','同图正在收纳，请稍后重试',409);
    this.pending.set(hash,{busy:true});
    try{
      const missing=[];
      for(const item of items){
        const {project,ref}=item;
        try{await readReviewImage(this.owner,project,this.bound(project,ref),true);}
        catch(e){if(e.status!==404)throw e;missing.push(item);}
      }
      if(!missing.length)return false;
      const found=await this.match(null,hash,bytes.length,{photosOnly:true});
      const mediaAssetId=found?.ref.mediaAssetId??await this.importPhoto(bytes,hash);
      for(const {project,ref} of missing){
        const current=this.bound(project,ref);
        if(current.mediaAssetId!==mediaAssetId){
          try{await readReviewImage(this.owner,project,current,true);continue;}
          catch(e){if(e.status!==404)throw e;}
          const id=this.recoveryId(project,ref);
          this.receipts(true).write({id,version:1,mediaAssetId});
        }
        await readReviewImage(this.owner,project,this.bound(project,ref),true);
      }
      return !found;
    }finally{this.pending.delete(hash);}
  }
  async verify(p,s,v,items,proofs){
    const refs=new Map(items.filter(r=>r.source==='hosted').map(r=>[r.mediaAssetId,r]));
    if(!refs.size&&proofs===undefined)return;
    object(proofs??{},[...refs.keys()],'referenceProofs');
    const scope=this.scope(p,s,v);
    for(const ref of refs.values()){
      if(!hashOK(proofs?.[ref.mediaAssetId]))forbidden();
      const {bytes}=await readReviewImage(this.owner,p,ref,false);
      if(photoProof(scope,bytes)!==proofs[ref.mediaAssetId])forbidden();
      await thumbnail(bytes);
    }
    for(const item of items)if(item.source==='hosted'&&refs.get(item.mediaAssetId).sha256!==item.sha256)conflict();
  }
}
