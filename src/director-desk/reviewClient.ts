import {ReviewError, type DeskTransport} from './desk-adapter.mjs';
import type {DeskVideo} from './types';

type Request = <T>(url:string, body?:unknown, method?:string, options?:{signal?:AbortSignal})=>Promise<T>;
export interface ReviewClient extends DeskTransport {
  libraryId:string;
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
    get:(p,s)=>send(p,'GET',undefined,s), post:(p,b,s)=>send(p,'POST',b,s), put:(p,b,s)=>send(p,'PUT',b,s),
    async head(path,signal) {
      const r=await fetch(mediaUrl(path),{method:'HEAD',signal,cache:'no-store',redirect:'error',
        headers:{'X-Shiguang-Library-Id':libraryId}});
      return r.status===200 && !!r.headers.get('Content-Type')?.startsWith('video/');
    }};
}
