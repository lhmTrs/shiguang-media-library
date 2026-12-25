import React,{useState} from 'react';
import type {MappingDto,SnapshotDto} from './contract';
import {blankShot,makeMapping,makeSnapshot,type Cut} from './reviewModel';
import type {DeskVideo} from './types';
import {ReferencePicker,type PhotoSlot} from './ReferencePicker';
import type {ReviewClient} from './reviewClient';

type Submit=(task:()=>Promise<void>)=>void;
type Common={client:ReviewClient;V:string;version:string;submit:Submit};
export function Originals({client,V,version,submit,snapshot,video}:Common&{video:DeskVideo;snapshot:SnapshotDto|null}){
  const [slots,setSlots]=useState<PhotoSlot[]>([]);
  const saving=React.useRef<AbortController|null>(null);
  React.useEffect(()=>()=>saving.current?.abort(),[client,V]);
  const [rows,setRows]=useState(()=>[blankShot(0)]);
  const [json,setJson]=useState('');
  const [advanced,setAdvanced]=useState(false);
  const [base,setBase]=useState<number|null>(null);
  const [error,setError]=useState('');
  React.useEffect(()=>{
    const c=new AbortController();
    client.get<{revision:number}>(V+'/snapshots',c.signal).then(v=>setBase(v.revision)).catch(e=>{if(!c.signal.aborted)setError(e.message);});
    return ()=>c.abort();
  },[client,V]);
  function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    submit(async()=>{
      const draft=advanced?JSON.parse(json):makeSnapshot(rows,form);
      if(draft.recordMode!=='manual_backfill'||draft.evidence?.origin!=='manual_backfill')throw Error('只接受人工补录的当次资料。');
      if(saving.current)return;
      const controller=new AbortController();
      saving.current=controller;
      try{
        const photos=slots.length ? await client.preparePhotos(video,version,slots,controller.signal) : null;
        controller.signal.throwIfAborted();
        await client.post(V+'/snapshots',{requestId:crypto.randomUUID(),expectedContentVersionId:version,
          expectedRevision:base,actor:{kind:'user'},snapshot:photos?{...draft,references:photos.references}:draft,
          ...(photos?{referenceProofs:photos.referenceProofs}:{})},controller.signal);
      }finally{saving.current=null;}
    });
  }
  return <form onSubmit={save}>
    <p className="dd-muted">只记录这条候选的当次资料。{snapshot?'保存完整新版本，未填字段不继承，旧版留在历史里。':'留空表示缺稿。'}</p>
    <label><input type="checkbox" disabled={slots.length>0} checked={advanced} onChange={e=>setAdvanced(e.target.checked)}/> 导入含机位图、参考顺序的完整快照 JSON</label>
    {advanced?<textarea required aria-label="快照 JSON" rows={9} value={json} onChange={e=>setJson(e.target.value)} placeholder="粘贴 ReviewSnapshotInput，图片须包含版本及摘要"/>:<>
      <ReferencePicker slots={slots} change={setSlots}/>
      <input name="label" required placeholder="来源或版本依据" aria-label="原文来源"/>
      <textarea name="document" aria-label="整份分镜稿" placeholder="当次分镜全文"/>
      <textarea name="fullText" aria-label="实发全文" rows={4} placeholder="实际发出的提示词全文，保留原文"/>
      <textarea name="global" aria-label="共用约束" placeholder="可选 · 从上面摘录共用约束"/>
      <input name="intent" placeholder="原稿已有的整段意图"/>
      <div className="dd-pair"><input name="model" placeholder="生成模型"/><input name="task" placeholder="任务号"/></div>
      {rows.map((row,i)=>{
        const edit=(key:keyof typeof row)=>({value:row[key],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setRows(rows.map(s=>s===row?{...s,[key]:e.target.value}:s))});
        return <fieldset key={row.id}><legend>设计镜 {i+1}</legend>
          <div className="dd-pair"><input required placeholder="镜号" {...edit('number')}/><input placeholder="镜名" {...edit('title')}/></div>
          <div className="dd-pair"><input type="number" min="0" step="any" placeholder="计划起秒" {...edit('from')}/><input type="number" min="0" step="any" placeholder="计划止秒" {...edit('to')}/></div>
          <textarea placeholder="这一镜的原分镜" {...edit('original')}/>
          <textarea placeholder="从实发全文逐字摘录本镜，无法确定就留空" {...edit('excerpt')}/>
          <input placeholder="原稿已有意图" {...edit('intent')}/>
          <button type="button" onClick={()=>setRows(rows.filter(x=>x!==row))}>移除本行</button>
        </fieldset>;
      })}
      <button type="button" onClick={()=>setRows([...rows,blankShot(rows.length)])}>添加设计镜</button>
      <label><input name="verified" type="checkbox"/> 我已对照来源核实所填原文</label>
    </>}
    {slots.length>0&&<small className="dd-muted">新图先收纳，再保存资料。若保存中断，已收纳的照片会保留，重试会先查重。移除全部图片后可切换 JSON 导入。</small>}
    {error&&<p role="alert">{error}</p>}
    {base!==null&&base!==(snapshot?.revision??0)&&<p>当前切点对应旧稿。历史中已有 v{base}，本次会追加新版本。</p>}
    <button type="submit" disabled={base===null}>保存当次资料</button>
  </form>;
}

export function Cuts({client,V,version,submit,snapshot,mapping,total,frame,timing,seek}:Common&{
  snapshot:SnapshotDto;mapping:MappingDto;total:number;frame:number|null;timing:string;seek:(n:number)=>void;
}){
  const [rows,setRows]=useState<Cut[]>(()=>mapping.segments.flatMap(s=>s.frameRange?[{id:s.id,start:s.frameRange.startFrame,end:s.frameRange.endFrameExclusive,ids:s.designShotIds,note:s.note}]:[]));
  const [missing,setMissing]=useState<string[]>(()=>mapping.shotCoverage.flatMap(c=>c.status==='not_generated'?[c.designShotId]:[]));
  if(mapping.segments.some(s=>!s.frameRange)||mapping.id&&(mapping.timingRevision!==timing||mapping.snapshotId!==snapshot.id))return <p>现有对应不属于当前稿或帧表，不能直接覆盖。</p>;
  function save(){
    submit(async()=>{
      const body=await makeMapping(client,V,timing,total,snapshot,mapping,rows,missing);
      await client.put(V+'/mapping',{requestId:crypto.randomUUID(),expectedContentVersionId:version,...body});
    });
  }
  const free=snapshot.designShots.filter(s=>!rows.some(r=>r.ids.includes(s.id)));
  return <>
    <p className="dd-muted">按实片填首帧和末帧，两端都计入。多选表示合镜，不选是额外镜。拆镜可重复选同一镜。</p>
    {rows.map((r,i)=>{
      const edit=(v:Partial<Cut>)=>setRows(rows.map(s=>s===r?{...s,...v}:s));
      return <fieldset key={r.id}><legend>实片段 {i+1}</legend>
        <div className="dd-pair">{(['首帧','末帧'] as const).map((text,k)=>{
          const value=k?r.end-1:r.start,change=(n:number)=>edit(k?{end:n+1}:{start:n});
          return <div key={text}><label>{text}<input type="number" min="0" max={total-1} value={Number.isFinite(value)?value:''} onChange={e=>change(e.target.valueAsNumber)}/></label>
            <button disabled={frame===null} onClick={()=>change(frame!)}>取当前帧</button><button disabled={!(value>=0&&value<total)} onClick={()=>seek(value)}>定位</button></div>;
        })}</div>
        <div>{snapshot.designShots.map(s=><label key={s.id}><input type="checkbox" checked={r.ids.includes(s.id)} onChange={e=>{
          edit({ids:e.target.checked?[...r.ids,s.id]:r.ids.filter(id=>id!==s.id)});setMissing(missing.filter(id=>id!==s.id));
        }}/> 镜 {s.shotNumber}　</label>)}</div>
        <input placeholder="校正依据（可选）" value={r.note} onChange={e=>edit({note:e.target.value})}/>
        <button onClick={()=>setRows(rows.filter(s=>s!==r))}>移除本段</button>
      </fieldset>;
    })}
    <button onClick={()=>setRows([...rows,{id:crypto.randomUUID(),start:rows.at(-1)?.end??0,end:total,ids:[],note:''}])}>添加实片段</button>
    {!!free.length&&<fieldset><legend>确认未生成（未选保留待核）</legend>{free.map(s=><label key={s.id}><input type="checkbox" checked={missing.includes(s.id)} onChange={e=>setMissing(e.target.checked?[...missing,s.id]:missing.filter(id=>id!==s.id))}/> 镜 {s.shotNumber}　</label>)}</fieldset>}
    <button disabled={!rows.length} onClick={save}>保存切点校正</button>
  </>;
}
