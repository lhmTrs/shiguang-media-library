import React,{useEffect,useRef,useState} from 'react';
import {versionPath} from './reviewClient';
import {noteText,pages,type SavedNote} from './reviewModel';
import {Cuts,Originals} from './ReviewEditors';
import {formatTime} from './frame-model.mjs';
import {BlindReview} from './BlindReview';
import type {BlindStatus} from './contract';
import {noteByline,seconds} from './desk-adapter.mjs';
import type {DeskData,DeskVideo,ReviewMark} from './types';
import type {MappingDto,SnapshotDto,SnapshotSummary} from './contract';

type Props={data:DeskData;video:DeskVideo;frame:number|null;total:number;seek:(frame:number)=>void;jump:(time:number)=>void;
  marks:ReviewMark[];onSaved:(id:string)=>void;refresh:()=>void;chosen:string;setChosen:(id:string)=>void;
  blind?:BlindStatus;onBlind:(status:BlindStatus)=>void;notes:SavedNote[];notesReady:boolean;reloadNotes:()=>void;};
const message=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重新核对。';
export function ReviewPanel({data,video,frame,total,seek,jump,marks,onSaved,refresh,chosen,setChosen,blind,onBlind,notes,notesReady,reloadNotes}:Props){
  const client=data.client!,version=data.status.contentVersionId!,V=versionPath(video,version);
  const {snapshot,mapping}=data.review!;
  const [panel,show]=useState('');
  const [busy,setBusy]=useState(false),[info,setInfo]=useState(''),[error,setError]=useState('');
  const [replacement,setReplacement]=useState<SnapshotDto|null>(null);
  const [editing,setEditing]=useState<SavedNote|null>(null);
  const [history,setHistory]=useState<SavedNote[]>([]),[originals,setOriginals]=useState<SnapshotDto[]>([]);
  const [maps,setMaps]=useState<MappingDto[]>([]),[copy,setCopy]=useState('');
  const sealed=blind?.state==='collecting';
  useEffect(()=>{if(sealed){setHistory([]);setMaps([]);setCopy('');setEditing(null);show('');}},[sealed]);
  const mark=marks.find(m=>m.id===chosen);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(chosen&&!sealed){show('批注');setEditing(null);setHistory([]);root.current?.scrollIntoView({block:'nearest'});}},[chosen]);
  async function act(task:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError('');setInfo('');
    try{await task();}catch(e){if(alive.current)setError(message(e));}
    finally{if(alive.current)setBusy(false);}
  }
  const common={client,V,version,submit:(task:()=>Promise<void>)=>void act(async()=>{
    await task();if(alive.current){show('');refresh();}
  })};
  function toggle(name:string){
    setInfo('');setError('');setCopy('');
    show(panel===name?'':name);
    if(name==='校正切点'&&panel!==name){
      setReplacement(null);
      void act(async()=>{
        const list=await client.get<{activeSnapshotId:string|null}>(V+'/snapshots');
        if(list.activeSnapshotId&&list.activeSnapshotId!==snapshot?.id)
          setReplacement(await client.get<SnapshotDto>(V+'/snapshots/'+list.activeSnapshotId));
      });
    }
    if(name==='历史'&&panel!==name)void act(async()=>{
      const list=await client.get<{items:SnapshotSummary[]}>(V+'/snapshots');
      const snapshots=[];
      for(const item of list.items)snapshots.push(await client.get<SnapshotDto>(V+'/snapshots/'+item.id));
      setOriginals(snapshots);
      setMaps(await pages<MappingDto>(client,V+'/mapping/revisions'));
    });
  }
  function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    void act(async()=>{
      const body={requestId:crypto.randomUUID(),expectedContentVersionId:version,
        text:String(form.get('text')??''),kind:form.get('kind'),category:form.get('category')||null};
      if(editing){
        await client.post(V+'/notes/'+editing.id+'/revisions',{...body,expectedRevision:editing.revision});
      }else if(mark){
        if(mark.contentVersionId!==version||mark.libraryId!==client.libraryId||mark.sourceId!==video.id||mark.projectId!==video.projectId)throw Error('打点归属待核。');
        // Keep the mapping and the actual presentation clock at keypress, even if an editor corrected the cuts meanwhile.
        let time=mark.captureTime;
        if(mark.observedFrameIndex!==null&&mark.timingRevision){
          const page=await client.get<import('./contract').FramesPage>(V+'/frames?timingRevision='+encodeURIComponent(mark.timingRevision)+'&offset='+mark.observedFrameIndex+'&limit=1');
          const row=page.items[0];
          if(page.timingRevision!==mark.timingRevision||row?.frameIndex!==mark.observedFrameIndex)throw Error('打点时的帧表不可用。');
          if(seconds(time)<seconds(row.start)||seconds(time)>=seconds(row.endExclusive)){
            if(Math.abs(seconds(time)-seconds(row.start))>0.000001)throw Error('帧号与打点时间不一致，请重新核对。');
            time=row.start;
          }
        }
        const capture={time,observedFrameIndex:mark.observedFrameIndex,frameObservation:mark.frameObservation,
          timingRevision:mark.timingRevision,mappingId:mark.mappingId??null,snapshotId:mark.snapshotId??null,
          selectedDesignShotIds:form.getAll('selected')};
        const result=await client.post<{note:SavedNote}>(V+'/notes',{...body,clientNoteId:mark.clientNoteId,capture});
        if(result.note?.clientNoteId!==mark.clientNoteId||result.note.contentVersionId!==version)throw Error('保存回执未核准，保留本机点。');
        onSaved(mark.id);
      }else return;
      if(alive.current){setEditing(null);setChosen('');reloadNotes();setHistory([]);setInfo('已保存到当前视频版本。');}
    });
  }
  const buttons=['批注','当次资料','校正切点','历史'];
  return <div ref={root} className="dd-review">
    {blind&&<BlindReview status={blind} path={V} client={client} version={version} frame={frame} total={total} onChange={onBlind}/>}
    {!sealed&&<div className="dd-review-bar">{buttons.map(name=><button key={name} disabled={busy||data.status.notes!=='ready'&&name!=='当次资料'} aria-pressed={panel===name} onClick={()=>toggle(name)}>{name}</button>)}
      <button disabled={busy||!notesReady} onClick={()=>void act(async()=>{
        const text=noteText(video.name,version,snapshot,notes);
        try {await navigator.clipboard.writeText(text);setInfo('已复制全片 '+notes.length+' 条记录。');setCopy('');}
        catch {setCopy(text);setInfo('可选中下方文字复制。');}
      })}>复制意见</button>
    </div>}
    {busy&&<p role="status">正在核对…</p>}{info&&<p role="status">{info}</p>}
    {error&&<p role="alert">{error}</p>}{!sealed&&copy&&<textarea readOnly onFocus={e=>e.target.select()} value={copy}/>}
    {!sealed&&panel&&<fieldset disabled={busy} className="dd-editor">
      {panel==='当次资料'&&<Originals key={V} {...common} video={video} snapshot={snapshot}/>}
      {panel==='校正切点'&&((replacement||snapshot)&&total&&data.status.timingRevision?<>
        {replacement&&<p>正在为新补录的 v{replacement.revision} 重新对应。保留原来的帧范围，请逐段重新指明对应镜号。保存后才会切换原文。</p>}
        <Cuts key={(replacement||snapshot)!.id} {...common} snapshot={(replacement||snapshot)!} timing={data.status.timingRevision} total={total}
          mapping={replacement?{...mapping,snapshotId:replacement.id,shotCoverage:[],segments:mapping.segments.map(s=>({...s,designShotIds:[]}))}:mapping}
          frame={frame} seek={seek}/>
      </>:<p>请先补录当次资料并等待帧表核准。</p>)}
      {panel==='历史'&&<>
        {!busy&&!originals.length&&!maps.length&&!error&&<p>还没有历史版本。</p>}
        {originals.map(s=><details key={s.id}><summary>原文 v{s.revision} · {new Date(s.createdAt).toLocaleString()}</summary>
          <pre>{s.storyboardDocument.text??s.designShots.map(d=>d.shotNumber+' '+(d.original.text??'缺稿')).join('\n')}</pre><pre>{s.submission.fullText??'缺实发全文'}</pre>
          <details><summary>来源和完整记录</summary><pre>{JSON.stringify(s,null,2)}</pre></details></details>)}
        {maps.map(m=><details key={m.id}><summary>切点 v{m.revision}</summary>{m.segments.map(s=><p key={s.id}>{s.frameRange?'F'+s.frameRange.startFrame+' – F'+(s.frameRange.endFrameExclusive-1):'未核帧'} · {s.designShotIds.map(id=>originals.find(o=>o.id===m.snapshotId)?.designShots.find(d=>d.id===id)?.shotNumber||id).join('+')||'额外镜'}</p>)}</details>)}
      </>}
      {panel==='批注'&&<>
        <div className="dd-review-bar">{marks.map(m=><button key={m.id} aria-pressed={chosen===m.id} onClick={()=>{setEditing(null);setChosen(m.id);jump(m.time);}}>未存 {formatTime(m.time)}</button>)}</div>
        {!editing&&!mark&&<p className="dd-muted">按 M 打点，再点时间补原话。普通预览中未核实版本的点只供对照。</p>}
        {(editing||mark)&&<form key={editing?.id||mark?.id} onSubmit={submit}>
          <strong>{editing?'修订 '+formatTime(seconds(editing.capture.time)):'保存 '+formatTime(mark!.time)}</strong>
          <textarea aria-label="批注原话" name="text" defaultValue={editing?.text??''} placeholder="保留你的原话，也可以留空"/>
          <div className="dd-pair"><select name="kind" aria-label="记录类型" defaultValue={editing?.kind??'marker'}><option value="marker">个人批注</option><option value="observation">实片观察</option><option value="judgment">原因判断</option></select>
          <select name="category" aria-label="问题分类" defaultValue={editing?.category??''}><option value="">不分类</option><option value="storyboard">分镜</option><option value="prompt">提示词</option><option value="generation">生成</option><option value="unclear">待判断</option></select></div>
          {!editing&&snapshot&&mark?.snapshotId===snapshot.id&&<details><summary>指定设计镜（默认按打点时刻）</summary>{snapshot.designShots.map(s=><label key={s.id}><input type="checkbox" name="selected" value={s.id}/>镜 {s.shotNumber}　</label>)}</details>}
          <button type="submit">{editing?'保存修订':'保存批注'}</button>
        </form>}
        <h3>全片记录 · {notesReady?notes.length:'读取中'}</h3>
        {notes.map(n=><div key={n.id} className="dd-review-line">
          <button onClick={()=>jump(seconds(n.capture.time))}>{formatTime(seconds(n.capture.time))}</button> <strong className={n.author.kind==='agent'?'dd-blind-author':undefined}>{noteByline(n)}</strong>
          {n.currentResolution.changedSinceCapture&&<span className="dd-tag" data-tone="warn">归属已变 · {n.capture.designShotIdsAtCapture.map(id=>snapshot?.designShots.find(s=>s.id===id)?.shotNumber||id).join('+')||'未对应'} → {n.currentResolution.designShotIds.map(id=>snapshot?.designShots.find(s=>s.id===id)?.shotNumber||id).join('+')||'未对应'}</span>}
          <span className="dd-muted"> · {n.kind==='observation'?'实片观察':n.kind==='judgment'?'原因判断':'批注'} · {n.currentResolution.designShotIds.map(id=>snapshot?.designShots.find(s=>s.id===id)?.shotNumber||id).join('+')||'未对应'}</span>
          <p>{n.text||'（未写原话）'}</p>{n.blind?.reason&&<p className="dd-muted">复核原因 · {n.blind.reason}</p>}
          {n.author.kind==='user'&&<button onClick={()=>{setChosen('');setEditing(n);setHistory([]);}}>修订原话</button>}
          <button onClick={()=>void act(async()=>setHistory(await pages<SavedNote>(client,V+'/notes/'+n.id+'/revisions')))}>查看历次原话</button>
          {history.filter(h=>h.id===n.id).map(h=><p key={h.revision}>v{h.revision} · {h.text||'（未写原话）'}</p>)}
        </div>)}
      </>}
    </fieldset>}
  </div>;
}
