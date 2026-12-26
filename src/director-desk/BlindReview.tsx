import React,{useState} from 'react';
import type {BlindStatus} from './contract';
import type {ReviewClient} from './reviewClient';

const hex=(b:Uint8Array)=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
const hash=async(s:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const keyFor=(owner:string,v:string,name:string)=>hash(JSON.stringify([owner,v,name]));
const labels={idle:'独立盲审',collecting:'盲审中',released:'交叉复核',incomplete:'盲审未完成'};
type Props={status:BlindStatus;client:ReviewClient;path:string;version:string;frame:number|null;total:number;
  onChange:(next:BlindStatus)=>void};
type Item={frame:number;kind:string;category:string|null;text:string};
export function BlindReview({status,client,path,version,frame,total,onChange}:Props){
  const [open,setOpen]=useState(false),[names,setNames]=useState('Codex，Gemini');
  const [owner,setOwner]=useState(''),[copied,setCopied]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[info,setInfo]=useState('');
  const [invite,setInvite]=useState(''),[items,setItems]=useState<Item[]>([]);
  const [text,setText]=useState(''),[kind,setKind]=useState('observation'),[category,setCategory]=useState('');
  const [reason,setReason]=useState(''),[stop,setStop]=useState('');
  const [requestId,setId]=useState(()=>crypto.randomUUID());
  const idle=status.state==='idle',collecting=status.state==='collecting';
  const members=status.participants??[];
  const done=members.filter(m=>m.submitted).length;
  const submit=async(task:()=>Promise<string>)=>{
    if(busy)return;
    setBusy(true);setError('');setInfo('');
    try{setInfo(await task());}catch(e){setError(e instanceof Error?e.message:'操作失败，请重试。');}
    finally{setBusy(false);}
  };
  const refresh=()=>client.get<BlindStatus>(path+'/blind').then(onChange);
  const post=async(step:string,data:object)=>{
    const next=await client.post<BlindStatus & {receipt?:{name:string}}>(path+'/blind/'+step,{expectedContentVersionId:version,...data});
    if(step!=='verify')onChange(next);return next;
  };
  const copyOwner=async()=>{
    const token=owner||hex(crypto.getRandomValues(new Uint8Array(32)));
    setOwner(token);
    await navigator.clipboard.writeText(token);setCopied(true);
    return '管理码已复制。请先保存到私密位置，关闭页面后用它找回邀请。';
  };
  const start=async()=>{
    const list=names.split(/[,，、]/).map(n=>n.trim()).filter(Boolean);
    if(list.length<2||list.length>8||new Set(list.map(n=>n.toLowerCase())).size!==list.length)
      throw Error('请填写 2 至 8 个不同的审片人名称。');
    const participants=await Promise.all(list.map(async name=>({name,keyHash:await hash(await keyFor(owner,version,name))})));
    await post('start',{ownerHash:await hash(owner),participants});
    return '已封存旧意见。请将每份邀请单独发给对应审片人。';
  };
  const copyInvite=async(name:string)=>{
    if(!/^[0-9a-f]{64}$/.test(owner))throw Error('请先填入发起时保存的管理码。');
    const key=await keyFor(owner,version,name);
    await post('verify',{key,name});
    await navigator.clipboard.writeText(JSON.stringify({path,name,key,libraryId:client.libraryId}));
    return '已复制 '+name+' 的专属邀请。只发给本人，复核时仍用这份邀请。';
  };
  const send=async()=>{
    let ticket;
    try{ticket=JSON.parse(invite);}catch{throw Error('请粘贴完整的专属邀请。');}
    if(ticket?.path!==path||ticket.libraryId!==client.libraryId||!ticket.key)throw Error('邀请和当前视频版本不符。');
    if(text.trim())throw Error('还有未加入的文字，请先加入本轮或清空。');
    if(!collecting&&(!items.length||!reason.trim()))throw Error('复核请填写补充意见和原因。');
    if(!window.confirm(collecting?(items.length?'提交后首轮原话将锁定，确认提交？':'确认本轮没有发现问题？提交后不能补写首轮。'):'保留原话并追加复核意见？'))return '';
    await post('verify',{key:ticket.key,name:ticket.name});
    const result=await post(collecting?'first':'follow',{key:ticket.key,requestId,items,...(collecting?{noIssues:!items.length}:{reason})});
    setItems([]);setId(crypto.randomUUID());setReason('');setInvite('');
    return result.receipt?.name+' 已提交 '+items.length+' 条。';
  };
  return <div className="dd-blind">
    <button type="button" className="dd-blind-head" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <strong>{labels[status.state]}</strong><span>{idle?'发起':done+' / '+members.length+' 已交'} {open?'▴':'▾'}</span>
    </button>
    {collecting&&<p className="dd-muted">原意见已隐藏，全部交齐后自动公开。</p>}
    <fieldset hidden={!open} disabled={busy} className="dd-blind-body">
      {idle?<><p>单独发给各 AI，请勿共享邀请。请在审片人打开视频前发起。首轮提交后锁定，每个视频版本可发起一次。盲审期间暂停下载含批注的分镜备份。</p>
        <label>审片人 · 用逗号分隔<input value={names} onChange={e=>setNames(e.target.value)} /></label>
        <button type="button" onClick={()=>submit(copyOwner)}>复制管理码</button>
        <button type="button" disabled={!copied||!total} onClick={()=>submit(start)}>已保存管理码，发起盲审</button>
        {!total&&<small>等待核准帧表</small>}</>:<>
        {status.stopReason&&<p>提前结束 · {status.stopReason}</p>}
        {members.map(m=><div className="dd-blind-row" key={m.name}><strong>{m.name}</strong>
          <span>{m.submitted?'已锁定':'未提交'}</span>
          <button type="button" onClick={()=>submit(()=>copyInvite(m.name))}>复制邀请</button></div>)}
        <button type="button" onClick={()=>submit(async()=>{await refresh();return '已更新进度。';})}>更新进度</button>
        <details><summary>发起人管理</summary>
          <label>管理码 · 仅自己保管<input type="password" autoComplete="off" value={owner} onChange={e=>setOwner(e.target.value.trim())} /></label>
          {collecting&&<><input aria-label="提前结束原因" placeholder="仅在无法收齐时填写原因" value={stop} onChange={e=>setStop(e.target.value)} />
            <button type="button" disabled={!stop.trim()||!owner} onClick={()=>submit(async()=>{
              if(!window.confirm('提前公开已交意见并标为未完成？这将结束本轮盲审。'))return '';
              await post('stop',{key:owner,reason:stop});return '本轮未完成，已保留现有记录。';
            })}>提前结束并公开</button></>}
        </details>
        <details><summary>{collecting?'受邀审片人 · 提交首轮':'受邀审片人 · 追加复核'}</summary>
          <input type="password" autoComplete="off" aria-label="专属邀请" placeholder="粘贴自己的专属邀请" value={invite} onChange={e=>setInvite(e.target.value)}/>
          <div className="dd-pair"><select aria-label="盲审类型" value={kind} onChange={e=>setKind(e.target.value)}><option value="observation">实片观察</option><option value="judgment">原因判断</option></select>
            <select aria-label="盲审分类" value={category} onChange={e=>setCategory(e.target.value)}><option value="">不分类</option><option value="storyboard">分镜</option><option value="prompt">提示词</option><option value="generation">生成</option><option value="unclear">待判断</option></select></div>
          <textarea aria-label="盲审原话" placeholder="暂停到对应帧，填写一条意见" value={text} onChange={e=>setText(e.target.value)}/>
          <button type="button" disabled={frame===null||!text.trim()} onClick={()=>{
            if(frame===null)return;
            setItems([...items,{frame,text,kind,category:category||null}]);setText('');
          }}>加入本轮 · {frame===null?'请先暂停':'F'+frame}</button>
          {items.map((item,i)=><div className="dd-blind-row" key={i}>F{item.frame} {item.text}
            <button type="button" onClick={()=>setItems(items.filter((_,j)=>j!==i))}>移除</button></div>)}
          <small>未提交内容仅保留在当前页面。提交后不能覆盖原话。</small>
          {!collecting&&<input aria-label="复核原因" placeholder="补充或更正的原因" value={reason} onChange={e=>setReason(e.target.value)}/>}
          <button type="button" disabled={!invite} onClick={()=>submit(send)}>{collecting?(items.length?'锁定并提交首轮':'无问题，提交首轮'):'追加复核'}</button>
        </details>
      </>}
      {info&&<p role="status">{info}</p>}{error&&<p role="alert">{error}</p>}
    </fieldset>
  </div>;
}
