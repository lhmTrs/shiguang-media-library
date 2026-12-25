// A reload belongs to this tab. Fresh links keep the existing library-wide
// "recent project" behaviour. Only explicitly registered browsing fields and
// offsets are recorded; never serialize a component, draft or operation.
import {useLayoutEffect} from 'react';
import {readMemory, libraryRoute} from './browser-preferences';

const key = 'shiguang.reload-position.v1';
type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => x && typeof x === 'object' && !Array.isArray(x) ? x as Fields : {};
export const textId = (x: unknown) => typeof x === 'string' && x.length <= 512 ? x : '';
export const offset = (x: unknown) => typeof x === 'number' && x >= 0 && Number.isFinite(x) ? x : 0;
export const pageNo = (x: unknown) => Number.isSafeInteger(x) && offset(x)>0 ? Number(x) : 1;
export const stringIds = (x: unknown) => Array.isArray(x) ? x.map(textId).filter(Boolean) : [];
const readers = new Map<string, {project?: string; capture:()=>Fields}>();
let pending: Fields = {};
let initialProject = '';
export function forgetReload(){
  pending={}; initialProject='';
  try { sessionStorage.removeItem(key); } catch { /* storage disabled */ }
}
export function loadReload(library:string,view:string) {
  try {
    const raw=sessionStorage.getItem(key);
    forgetReload();
    if(!raw || raw.length>65536 || !readMemory().location ||
        (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type!=='reload')return '';
    const data=fields(JSON.parse(raw));
    const route=libraryRoute(location.hash);
    if((data.hash!==undefined && data.hash!==location.hash) || data.library!==library || data.view!==view || route?.view!==view ||
       (route.project!==null && route.project!==data.project))return '';
    initialProject=textId(data.project);
    pending=fields(data.parts);
    return initialProject;
  } catch { return ''; }
}
export function recovered(part:string,project?:string):Fields {
  return project!==undefined && (!project||initialProject!==project) ? {} : fields(pending[part]);
}
export function useCapture(part:string,enabled:boolean,capture:()=>Fields,project?:string){
  useLayoutEffect(()=>{
    if(!enabled)return;
    const reader={project,capture};
    readers.set(part,reader);
    return ()=>{if(readers.get(part)===reader)readers.delete(part);};
  });
}
export function useTabReload(library:string,view:string,project:string,remember:boolean,ready:boolean) {
  useLayoutEffect(()=>{
    if(!remember)forgetReload();
    const save=()=>{
      try {
        // A second reload while /session is still pending must not erase the first one.
        if(!library)return;
        sessionStorage.removeItem(key);
        if(!remember||!readMemory().location||libraryRoute(location.hash)?.view!==view)return;
        const parts:Fields=initialProject===project ? {...pending} : {};
        for(const [name,reader] of readers){
          if(reader.project===undefined || reader.project===project)parts[name]=reader.capture();
        }
        const raw=JSON.stringify({library,view,hash:location.hash,project:project || (ready ? "" : initialProject),parts});
        if(raw.length<=65536)sessionStorage.setItem(key,raw);
      } catch { /* privacy mode or full storage must not block navigation */ }
    };
    window.addEventListener('pagehide',save);
    return ()=>window.removeEventListener('pagehide',save);
  },[library,view,project,remember,ready]);
}

// Consume only after the owning project and its data have loaded. This avoids
// jumping back on a later remount or on the next background refresh.
export function takePosition(part:string,project?:string) {
  const value=recovered(part,project);
  if(project===undefined || initialProject===project)delete pending[part];
  return value;
}
