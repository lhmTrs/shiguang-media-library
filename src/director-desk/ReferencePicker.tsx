import React,{useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Images,X} from 'lucide-react';
import type {ImageRef} from './contract';

export type PhotoSlot={id:string;file:File;role:ImageRef['role'];originalLabel:string};

function LocalPreview({file}:{file:File}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const local=URL.createObjectURL(file);
    setUrl(local);
    return ()=>URL.revokeObjectURL(local);
  },[file]);
  return <img alt="" loading="lazy" src={url||undefined}/>;
}

export function ReferencePicker({slots,change}:{slots:PhotoSlot[];change:(slots:PhotoSlot[])=>void}){
  const input=useRef<HTMLInputElement>(null);
  const [error,setError]=useState('');
  function add(files:File[]){
    if(!files.length)return;
    if(slots.length+files.length>100)return setError('最多 100 张，请减少本次选择。');
    const invalid=files.find(f=>!f.size||f.size>25*1024*1024||!/^image\/(png|jpeg|gif|webp)$/i.test(f.type));
    if(invalid)return setError('未添加本批图片，请检查格式或大小。'+invalid.name);
    setError('');
    change([...slots,...files.map(file=>({id:crypto.randomUUID(),file,role:'reference' as const,originalLabel:file.name}))]);
  }
  function move(i:number,delta:number){
    const next=slots.slice();
    [next[i],next[i+delta]]=[next[i+delta],next[i]];
    change(next);
  }
  return <section className="dd-photo-picker" aria-label="当次参考图">
    <div className="dd-photo-title"><strong>当次参考图{slots.length?' · '+slots.length:''}</strong>
      <input hidden aria-label="选择参考图文件" ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={e=>{add(Array.from(e.target.files??[]));e.target.value='';}}/>
      <button type="button" disabled={slots.length>=100} onClick={()=>input.current?.click()}><Images size={14}/>添加图片</button>
    </div>
    <small className="dd-muted">保存时复用已有图，新图归入「摄影照片 / 导演台参考图」。支持 JPG、PNG、WebP、GIF，单张最多 25 MiB。</small>
    {error&&<div role="alert">{error}</div>}
    {slots.length>0&&<small>按实发顺序排列。调整图号后，请核对提示词中的 [图N]。</small>}
    {slots.map((s,i)=>{
      const n=i+1;
      return <div className="dd-photo-row" key={s.id}>
        <LocalPreview file={s.file}/>
        <div><strong>图{n}</strong> <span title={s.originalLabel}>{s.originalLabel}</span>
          <div className="dd-photo-actions">
            <select aria-label={'图'+n+'用途'} value={s.role} onChange={e=>change(slots.map(x=>x===s?{...x,role:e.target.value as PhotoSlot['role']}:x))}>
              <option value="reference">参考图</option><option value="first_frame">首帧</option><option value="last_frame">尾帧</option>
            </select>
            <button type="button" aria-label={'上移图'+n} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp size={14}/></button>
            <button type="button" aria-label={'下移图'+n} disabled={n===slots.length} onClick={()=>move(i,1)}><ArrowDown size={14}/></button>
            <button type="button" aria-label={'移除图'+n} onClick={()=>{setError('');change(slots.filter(x=>x!==s));}}><X size={14}/></button>
          </div>
        </div>
      </div>;
    })}
  </section>;
}
