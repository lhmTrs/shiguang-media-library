import {useEffect,useRef} from 'react';
import {frameMid,type ResolvedSegment,type Timeline} from './frame-model.mjs';

/** One muted decoder, only for visible cards. Never use the unconfirmed preview or the main player's clock. */
export function useShotThumbnails(url:string,segments:ResolvedSegment[],timeline:Timeline|null,current:number) {
  const strip=useRef<HTMLElement>(null);
  useEffect(()=>{
    const root=strip.current;
    if(!root||!url||!timeline||!segments.length)return;
    const source=new URL(url,location.origin);
    if(source.origin!==location.origin||!source.pathname.startsWith('/api/director-review/'))return;
    const decoder=document.createElement('video');
    decoder.muted=true;decoder.playsInline=true;decoder.preload='metadata';
    const pending=new Set<HTMLCanvasElement>();
    let drawing:HTMLCanvasElement|undefined,stopped=false;
    function next(){
      if(stopped||drawing||decoder.readyState<1||!pending.size)return;
      const canvas=pending.values().next().value!;
      pending.delete(canvas);
      const frame=segments[Number(canvas.dataset.shot)]?.startFrame;
      if(frame==null||!timeline){next();return;}
      drawing=canvas;
      decoder.currentTime=frameMid(timeline,frame);
    }
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const canvas=entry.target as HTMLCanvasElement;
        if(entry.isIntersecting)pending.add(canvas);else pending.delete(canvas);
      }
      next();
    },{root,rootMargin:'0px 140px'});
    decoder.onloadedmetadata=next;
    decoder.onseeked=()=>{
      if(!drawing||stopped)return;
      const canvas=drawing;drawing=undefined;
      const scale=Math.min(canvas.width/decoder.videoWidth,canvas.height/decoder.videoHeight);
      const w=decoder.videoWidth*scale,h=decoder.videoHeight*scale;
      if(Number.isFinite(scale)&&decoder.readyState>=2){
        canvas.getContext('2d')?.drawImage(decoder,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
        canvas.dataset.ready='true';observer.unobserve(canvas);pending.delete(canvas);
      }
      next();
    };
    const stop=()=>{
      stopped=true;observer.disconnect();pending.clear();
      decoder.onloadedmetadata=decoder.onseeked=decoder.onerror=null;
      decoder.removeAttribute('src');decoder.load();
    };
    decoder.onerror=stop;
    root.querySelectorAll<HTMLCanvasElement>('canvas[data-shot]').forEach(canvas=>{
      canvas.dataset.ready='false';canvas.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);observer.observe(canvas);
    });
    decoder.src=source.href;
    return stop;
  },[url,segments,timeline]);
  useEffect(()=>{
    const root=strip.current,card=root?.querySelector<HTMLElement>('[aria-current=true]');
    if(!root||!card)return;
    const rect=root.getBoundingClientRect(),item=card.getBoundingClientRect();
    if(item.left<rect.left||item.right>rect.right)root.scrollLeft+=item.left-rect.left-(root.clientWidth-item.width)/2;
  },[current]);
  return strip;
}
