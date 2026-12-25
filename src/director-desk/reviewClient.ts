import {ReviewError, type DeskTransport} from './desk-adapter.mjs';
import {prepareReferencePhotos} from '../../shared/director-reference-photos.mjs';
import type {DeskVideo} from './types';

type PhotoResponse = Awaited<ReturnType<Parameters<typeof prepareReferencePhotos>[2]>>;
type Request = <T>(url:string, body?:unknown, method?:string, options?:{signal?:AbortSignal;reviewUploadId?:string})=>Promise<T>;
export interface ReviewClient extends DeskTransport {
  libraryId:string;
  preparePhotos(video:DeskVideo,version:string,slots:Parameters<typeof prepareReferencePhotos>[1],signal:AbortSignal):ReturnType<typeof prepareReferencePhotos>;
  put<T>(path:string, body:unknown, signal?:AbortSignal):Promise<T>;
}
export function versionPath(video:DeskVideo, version:string) {
  return '/api/director-review/projects/'+encodeURIComponent(video.projectId)+'/videos/'+encodeURIComponent(video.id)+'/versions/'+encodeURIComponent(version);
}
export async function reviewClient(request:Request):Promise<ReviewClient> {
  const {instanceId:libraryId} = await request<{instanceId:string}>('/session');
  if (!libraryId) throw Error('尚未确认素材库，无法打开对照。');
  function check(path:string) {
    if (!path.startsWith('/api/director-review/projects/') || new URL(path, location.origin).origin !== location.origin)
      throw Error('无效的审片地址');
    return path.slice(4);
  }
  const mediaUrl=(path:string)=>{ check(path); return path+'?libraryId='+encodeURIComponent(libraryId); };
  async function send<T>(path:string, method:string, body?:unknown, signal?:AbortSignal) {
    try { return await request<T>(check(path),body,method,{signal}); }
    catch (e) {
      if (e instanceof Error && 'status' in e && typeof e.status==='number') {
        const fields = e as Error & {code?:string;details?:{resource?:string}};
        throw new ReviewError(e.status,fields.code||'',e.message,fields.details?.resource);
      }
      throw e;
    }
  }
  return {libraryId,mediaUrl,
    async preparePhotos(video,version,slots,signal) {
      const base=check(versionPath(video,version));
      let stored=false;
      try {
        return await prepareReferencePhotos({libraryId,projectId:video.projectId,sourceId:video.id,contentVersionId:version},slots,
          async(suffix,init)=>{
            signal.throwIfAborted();
            const path=base+suffix;
            if(init.method==='POST')return request(path,JSON.parse(String(init.body)),'POST',{signal});
            const reviewUploadId=new Headers(init.headers).get('X-Review-Upload-Id');
            if(!reviewUploadId||init.method!=='PUT'||!(init.body instanceof Uint8Array))throw Error('缺少参考图上传凭据或原图。');
            const result=await request<PhotoResponse>(path,
              new Blob([new Uint8Array(init.body)]),'PUT',{signal,reviewUploadId});
            if(result.state==='stored')stored=true;
            return result;
          },{signal});
      }finally{
        if(stored)window.dispatchEvent(new Event('shiguang-review-photos-stored'));
      }
    },
    get:(p,s)=>send(p,'GET',undefined,s), post:(p,b,s)=>send(p,'POST',b,s), put:(p,b,s)=>send(p,'PUT',b,s),
    async head(path,signal) {
      const r=await fetch(mediaUrl(path),{method:'HEAD',signal,cache:'no-store',redirect:'error',
        headers:{'X-Shiguang-Library-Id':libraryId}});
      return r.status===200 && !!r.headers.get('Content-Type')?.startsWith('video/');
    }};
}
