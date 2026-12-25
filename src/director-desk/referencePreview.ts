import {useEffect,useState} from 'react';

export function versionImage(url:string) {
  return url.startsWith('/api/director-review/projects/') && url.includes('/images/') && url.includes('?libraryId=');
}
export function thumbnailUrl(url:string) {
  return versionImage(url) ? url+'&thumb=1' : url;
}

// Image error events contain no HTTP status. Recheck only this snapshot's own
// image endpoint. A late reply must never relabel the next image or snapshot.
export function useImageFailure(key:string,url:string|null) {
  const [failure,setFailure]=useState<{key:string;label:string}|null>(null);
  const failed=failure?.key===key;
  useEffect(()=>setFailure(old=>old?.key===key?old:null),[key,url]);
  useEffect(()=>{
    if(!failed||!url||!versionImage(url))return;
    const controller=new AbortController();
    fetch(url,{method:'HEAD',signal:controller.signal,cache:'no-store',redirect:'error',mode:'same-origin'})
      .then(r=>{
        if(controller.signal.aborted)return;
        if(r.status===404||r.status===409)setFailure({key,label:r.status===404?'图源缺失':'摘要不符'});
      }).catch(()=>{});
    return ()=>controller.abort();
  },[key,url,failed]);
  return {failure:failed?failure.label:'',reject:()=>setFailure({key,label:'读不到原图'})};
}
