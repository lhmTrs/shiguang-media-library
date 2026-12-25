import {offset, recovered, takePosition, useCapture} from '../reload-position';
import {notifyFeedback, useFeedbackToast} from '../global-feedback';
import { shortVideoName } from './display-name.mjs';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Archive, Check, ChevronDown, ChevronRight, Clapperboard, Copy, CornerDownRight, Ellipsis, Film, Folder as FolderIcon, History, FolderInput, FolderOpen, FolderPlus, Layers, Play, RefreshCw, Search, Upload, X } from 'lucide-react';
import type {
  AdoptedShot, Folder, ImportRequest, ProjectVideo, ProjectVideoCollection, ProjectVideoWorkspaceProps,
  PromptInput, Receipt, ReferencePrompt, UpdateVideoRequest, UpgradePreview,
} from './types';
import './project-videos.css';
import {MediaViewer} from '../MediaViewer';
import {Modal, ModalActions} from './Modal';
import {FolderCards} from './FolderBrowser';
import {FolderOperations, type FolderAction} from './FolderOperations';
import {ShotBindingDialog} from './ShotBindingDialog';
import {createShotBindingApi} from './shot-binding-api';
import {adoptedShotsText, unbindConfirmation} from './shot-binding-model.mjs';
import {migrationText, migrationView} from '../storyboard/shot-video-model.mjs';
import {VIDEO_DRAG_TYPE, folderTarget, folderContains, folderTrail, readVideoDrag} from './folders';
import {rememberImportTarget} from '../import-presets.mjs';
import {openUpdreamTasks} from '../updream/api';
import '../updream/updream.css';
import {actionPending, capability, revealDispatched, skippedText, useDesktopAction} from './desktop-actions';
import {ContentChangeBanner, ContentChangeDialog, useContentChange} from './ContentChange';
import {MAX_REJECT, RejectBanner, RejectDialog, rejectNeedsCheck, rejectSubtree, useRejectTask} from './RejectArea';
import type {FolderView} from './types';
import {hasPastedPath, pastedPath, serverIsMac, shortcut, usePlatformWords} from '../platform-words';
import {DirectorDesk, type DeskExit} from '../director-desk/DirectorDesk';
import {createDirectorDeskApi} from '../director-desk/directorDeskApi';
import {deskSearch, formatTime, readDeskSearch} from '../director-desk/frame-model.mjs';
import type {PlayerPosition} from '../director-desk/FramePlayer';
import {useReviewMarks} from './review-marks';

type MenuName = 'more' | 'dir' | 'detail' | 'ctx';
type FolderCardContext = {id: string; trigger: HTMLButtonElement};
type PromptDraft = { mode: PromptInput['mode']; id: string; title: string; text: string };
type EditDraft = { expectedRevision: number; title: string; notes: string; prompt: PromptDraft };
type Task = {
  kind: 'import' | 'upgrade' | 'relink'; requestId: string; queryId: string;
  receipt: Receipt | null; uploadAttempted: boolean; error: string;
  api: <T = any>(suffix: string, body?: unknown, method?: string) => Promise<T>;
  file?: File; folderId: string; folderName: string;
};
type RelinkConfirmation = { video: ProjectVideo; path: string } | null;
const noPrompt = (): PromptDraft => ({ mode: 'none', id: '', title: '', text: '' });
const promptInput = (p: PromptDraft): PromptInput => p.mode === 'new'
  ? { mode: 'new', title: p.title.trim() || undefined, text: p.text.trim() }
  : p.mode === 'existing' ? { mode: 'existing', id: p.id } : { mode: 'none' };
const promptValid = (p: PromptDraft, prompts: ReferencePrompt[]) => p.mode === 'none'
  || (p.mode === 'new' ? !!p.text.trim() : prompts.some(item => item.id === p.id));
const editFor = (v: ProjectVideo): EditDraft => ({
  expectedRevision: v.revision, title: v.name, notes: v.notes || '',
  prompt: { ...noPrompt(), mode: v.promptId ? 'existing' : 'none', id: v.promptId || '' },
});
const pending = (t: Task | null) => !!t && (!t.receipt || ['waiting', 'uploading', 'running'].includes(t.receipt.status));
const terminal = (r: Receipt | null) => !!r && ['ready', 'failed', 'cancelled'].includes(r.status);
const message = (error: unknown) => error instanceof Error ? error.message : String(error || '请求失败');
const receiptLabel: Record<Receipt['status'], string> = {
  waiting: '等待处理', uploading: '正在接收文件', duplicate: '目标文件夹有同名视频，等待选择',
  running: '后台处理中', ready: '处理已结束', failed: '处理失败', unknown: '结果待核对', cancelled: '已取消导入',
};
const statusLabel: Record<ProjectVideo['status'], string> = {
  available: '可预览', unsupported: '格式不支持预览', missing: '文件缺失', changed: '文件状态待核验', untrusted: '文件待核验', unchecked: '尚未核验，打开时检查',
};
const statusShort: Record<ProjectVideo['status'], string> = {
  available: '', unsupported: '格式不支持', missing: '文件缺失', changed: '待核验', untrusted: '待核验', unchecked: '未核验',
};
function bytes(value: number) {
  if (!Number.isFinite(value) || value < 0) return '未知';
  if (value < 1024) return `${value} B`;
  const i = Math.min(3, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** i).toFixed(i === 1 ? 0 : 2)} ${['B', 'KB', 'MB', 'GB'][i]}`;
}
function duration(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '时长待读取';
  const seconds = Math.floor(value / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
function shotsLabel(shots: AdoptedShot[] | null) {
  return shots === null ? '采用关系待确认' : adoptedShotsText(shots) || '尚未被分镜采用';
}
const adoptionBadge = (shots: AdoptedShot[] | null) => shots === null ? '采用待确认' : shots.length ? `已采用 · ${shots.length} 镜` : '候选';


function PromptFields({ value, prompts, disabled, onChange }: {
  value: PromptDraft; prompts: ReferencePrompt[]; disabled: boolean; onChange: (next: PromptDraft) => void;
}) {
  const id = useId();
  const selected = prompts.find(p => p.id === value.id);
  return <fieldset className="pv-prompt-fields" disabled={disabled}>
    <legend>参考提示词</legend>
    <div className="pv-prompt-modes">
      {([{ mode: 'none', label: '无参考提示词' }, { mode: 'new', label: '粘贴新提示词' }, { mode: 'existing', label: '选择已存提示词' }] as const).map(item =>
        <label key={item.mode}><input type="radio" name={id} checked={value.mode === item.mode}
          onChange={() => onChange({ ...value, mode: item.mode })}/>{item.label}</label>)}
    </div>
    {value.mode === 'none' && <p className="pv-muted">可直接保存视频，稍后补充参考提示词。提示词关联与是否采用相互独立。</p>}
    {value.mode === 'new' && <>
      <label className="pv-field">提示词标题（可选）<input value={value.title} onChange={e => onChange({ ...value, title: e.target.value })}/></label>
      <label className="pv-field">提示词正文<textarea rows={7} value={value.text} required onChange={e => onChange({ ...value, text: e.target.value })} placeholder="粘贴用于生成该视频的完整提示词"/></label>
    </>}
    {value.mode === 'existing' && <>
      <label className="pv-field">本项目已存提示词<select aria-label="本项目已存提示词" value={value.id} onChange={e => onChange({ ...value, id: e.target.value })}>
        <option value="">请选择参考提示词</option>
        {value.id && !selected && <option value={value.id} disabled>原提示词已不可用，请重新选择</option>}
        {prompts.map(p => <option key={p.id} value={p.id}>{p.title || p.text.slice(0, 50) || '未命名提示词'}</option>)}
      </select></label>
      {!prompts.length && <p className="pv-muted">本项目暂无已存提示词，可以选择粘贴新提示词。</p>}
      {selected && <details className="pv-prompt-preview" open><summary>预览提示词 · {selected.title || '未命名'}</summary><pre>{selected.text}</pre></details>}
    </>}
  </fieldset>;
}

function Player({ name, mediaUrl, thumbnailUrl, available = true }: {
  name: string; mediaUrl: string; thumbnailUrl?: string | null; available?: boolean;
}) {
  const [failed, setFailed] = useState(false), words = usePlatformWords();
  return <div className="pv-player">
    {available && mediaUrl && !failed
      ? <video key={mediaUrl} src={mediaUrl} poster={thumbnailUrl || undefined} controls playsInline preload="metadata" aria-label={`预览：${name}`} onError={() => setFailed(true)}/>
      : <div className="pv-player-empty"><Film size={36}/><p>{failed ? `浏览器无法播放此文件，${words.openFallback}查看。` : '此视频当前无法在页面中预览。'}</p></div>}
  </div>;
}

/** Sessions remain mounted so switching projects or hiding this page preserves drafts. */
export function ProjectVideoWorkspace(props: ProjectVideoWorkspaceProps) {
  const [sessions, setSessions] = useState<string[]>(() => props.active && props.projectId ? [props.projectId] : []);
  const [importOwner, setImportOwner] = useState('');
  const importOwnerRef = useRef('');
  const acquireImport = useCallback((id: string) => {
    if (importOwnerRef.current) return false;
    importOwnerRef.current = id; setImportOwner(id); return true;
  }, []);
  const releaseImport = useCallback((id: string) => {
    if (importOwnerRef.current === id) { importOwnerRef.current = ''; setImportOwner(''); }
  }, []);
  const currentId = props.projectId;
  useEffect(() => {
    if (props.active && props.projectId) setSessions(old => old.includes(props.projectId) ? old : [...old, props.projectId]);
  }, [props.active, props.projectId]);
  // 地址栏带着导演台位置（刷新、后退）而当前项目不是那条视频的项目时，先切到那个项目，由它的会话打开导演台。
  const [addressTick, setAddressTick] = useState(0);
  useEffect(() => { const changed = () => setAddressTick(t => t + 1); window.addEventListener('popstate', changed); return () => window.removeEventListener('popstate', changed); }, []);
  useEffect(() => {
    const desk = readDeskSearch(location.search);
    if (props.active && desk && desk.projectId !== props.projectId && props.projects.some(p => p.id === desk.projectId)) props.onProject(desk.projectId);
  }, [props.active, props.projectId, props.projects, addressTick]);
  return <section className="pv-workspace" hidden={!props.active} aria-label="项目生成视频">
    <header className="pv-header">
      <div className="pv-title"><Film size={20}/><h1>生成视频</h1><span>项目视频库</span></div>
      <button type="button" className="pv-updream-history" onClick={() => openUpdreamTasks('history')}><History size={14} aria-hidden="true"/>Updream 任务记录</button>
    </header>
    {importOwner && importOwner !== currentId && <div className="pv-notice" role="status">“{props.projects.find(p => p.id === importOwner)?.name || '原项目'}”有一笔导入待结束，浏览与切换不受影响。<button type="button" onClick={() => props.onProject(importOwner)}>返回原导入任务</button></div>}
    {!currentId && <div className="pv-empty"><Film size={38}/><h2>先选择一个项目</h2><p>在页面顶部的“当前项目”中选择。导入的视频固定归属于该项目。</p></div>}
    {sessions.map(id => <ProjectVideoSession key={id} {...props} projectId={id}
      active={props.active && id === currentId} importOwner={importOwner} acquireImport={acquireImport} releaseImport={releaseImport}/>) }
  </section>;
}

function ProjectVideoSession({ active, projectId, projects, request, onStoryboard, importOwner, acquireImport, releaseImport, focusVideo, namePrefixFor }: ProjectVideoWorkspaceProps & {
  importOwner: string; acquireImport: (id: string) => boolean; releaseImport: (id: string) => void;
}) {
  const words = usePlatformWords(), fm = words.fileManager;
  const [collection, setCollection] = useState<ProjectVideoCollection | null>(null);
  // Names renamed by the intake rule start with this episode's 「剧名SxxEyy_」; cards show the rest, hover keeps the full name.
  // Only a title that is still the file name is shortened: a title typed by hand is shown exactly as typed.
  const namePrefix = namePrefixFor?.(projectId) ?? null;
  const shownName = (v: {name?: string; fileName: string}) => !v.name || v.name === v.fileName ? shortVideoName(v.fileName, namePrefix) : v.name;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useFeedbackToast(error, {source: '生成视频'});
  const [notice, setNotice] = useState('');
  useFeedbackToast(notice, {source: '生成视频', kind: 'auto'});
  // 默认打开项目根目录：建了文件夹就是为了收纳，进入页面时只看根目录的视频和文件夹；“全部视频”仍可一键切换。
  const [folderId, setFolderId] = useState<FolderView>('root');
  const folderRef = useRef<FolderView>('root');
  const [folderAction, setFolderAction] = useState<FolderAction | null>(null);
  const [operationPending, setOperationPending] = useState(false);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [taskSending, setTaskSending] = useState(false);
  const taskSendingRef = useRef(false);
  const [sending, setSending] = useState('');
  const [selectedId, setSelectedId] = useState('');
  // 多选（#46）：multiPicked 只保存两个以上的选择；单选直接由 selectedId 表示（显示单个详情）。
  // picked 由两者推出，不靠副作用同步，避免框选连续更新时被旧的同步结果覆盖。
  const [multiPicked, setMultiPicked] = useState<string[]>([]);
  const picked = multiPicked.length > 1 ? multiPicked : selectedId ? [selectedId] : [];
  const anchorRef = useRef('');
  const [ctxPos, setCtxPos] = useState<{x: number; y: number; folder?: FolderCardContext} | null>(null);
  const [marquee, setMarquee] = useState<{x: number; y: number; w: number; h: number} | null>(null);
  const [revealConfirm, setRevealConfirm] = useState(false);
  // 合同 D 的任务状态放在项目会话层：弹窗收起、切页、切项目都不会丢掉原请求
  const contentChange = useContentChange(projectId, request, (videoId, removed) => { if (removed) setSelectedId(old => old === videoId ? '' : old); void refresh(); });
  // 废片收纳（#55）：同样放在项目会话层，原请求不随弹窗或切页丢失
  const reject = useRejectTask(projectId, request, () => void refresh());
  const openContentChange = (video: ProjectVideo, mode: 'review' | 'remove' = 'review') => {
    if (!contentChange.open(video, mode)) setNotice('另一个视频的处理还没有结清，请先在页面顶部查看它的结果。');
  };
  const autoRevealRef = useRef('');
  const desktop = useDesktopAction(projectId, request);
  const applyPick = (next: string[]) => { if (next.length > 1) { setMultiPicked(next); setSelectedId(''); } else { setMultiPicked([]); setSelectedId(next[0] || ''); } };
  const focusedRequest = useRef<number>();
  const [expandedId, setExpandedId] = useState('');
  const relinkButton = useRef<HTMLButtonElement>(null);
  const playbackPositions = useRef(new Map<string, {content: string; seconds: number}>());
  const playbackContent = useRef(new Map<string, string>());
  const positionKey = (video: ProjectVideo) => `shiguang.projectVideoPosition.v1:${projectId}:${video.id}`;
  const contentKey = (video: ProjectVideo) => JSON.stringify([video.bytes, video.durationMs, video.codec]);
  function forgetPosition(video: ProjectVideo) { playbackPositions.current.delete(video.id); try { localStorage.removeItem(positionKey(video)); } catch { /* Memory still works without browser storage. */ } }
  function initialPosition(video: ProjectVideo) {
    if (video.status === 'changed') return 0;
    let saved = playbackPositions.current.get(video.id);
    if (!saved) { try { saved = JSON.parse(localStorage.getItem(positionKey(video)) || 'null') || undefined; } catch { /* Ignore invalid optional cache. */ } }
    return saved?.content === contentKey(video) && Number.isFinite(saved.seconds) && saved.seconds >= 0 ? saved.seconds : 0;
  }
  function rememberPosition(video: ProjectVideo, seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0 || playbackContent.current.get(video.id) !== contentKey(video)) return;
    const saved = {content: contentKey(video), seconds}; playbackPositions.current.set(video.id, saved);
    try { localStorage.setItem(positionKey(video), JSON.stringify(saved)); } catch { /* Preserve position within the mounted session. */ }
  }
  const [edits, setEdits] = useState<Record<string, EditDraft>>({});
  const [view, setView] = useState<'videos' | 'prompts'>('videos');
  const [query, setQuery] = useState('');
  const [queryScope, setQueryScope] = useState<'all' | 'name' | 'prompt'>('all');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [openMenu, setOpenMenu] = useState<MenuName | ''>('');
  const [bindingVideoId, setBindingVideoId] = useState('');
  const sessionRef = useRef<HTMLDivElement>(null);
  const [adoptionFilter, setAdoptionFilter] = useState<'all' | 'candidate' | 'adopted'>('all');
  const [importOpen, setImportOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [importPrompt, setImportPrompt] = useState<PromptDraft>(noPrompt);
  const [importConfirm, setImportConfirm] = useState(false);
  const [candidateId, setCandidateId] = useState('');
  const [task, setTaskState] = useState<Task | null>(null);
  const taskRef = useRef<Task | null>(null);
  const [querying, setQuerying] = useState(false);
  const queryRef = useRef(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgrade, setUpgrade] = useState<UpgradePreview | null>(null);
  const [confirmation, setConfirmation] = useState<RelinkConfirmation>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestRef = useRef(request); requestRef.current = request;
  const libraryId = useRef<string>();
  useEffect(() => {
    let current = true;
    void request<{instanceId: string}>('/session').then(value => {if (current) libraryId.current = value.instanceId;}).catch(() => {});
    return () => {current = false; libraryId.current = undefined;};
  }, [request]);
  const activeRef = useRef(active); activeRef.current = active;
  const generation = useRef(0);
  const listSerial = useRef(0);
  const sendingRef = useRef(false);
  const terminalSeen = useRef(new Set<string>());
  const prompts = collection?.prompts || [];
  const videos = collection?.videos || [];
  const projectName = collection?.project.name || projects.find(p => p.id === projectId)?.name || '当前项目';
  const readOnly = !!collection?.readOnly;
  const locked = !!sending || readOnly;
  const migration = migrationView(collection?.migration), protectionBlocked = !!migration?.blocked, adoptionUnknown = migration?.adoptionKnown === false;
  const protectionHint = migration ? `绑定数据${migration.shortLabel}` : undefined;
  const importUnavailable = !!importOwner && importOwner !== projectId;
  const unresolved = !!task && !terminal(task.receipt);
  const selected = videos.find(v => v.id === selectedId);
  const draft = selected ? edits[selected.id] || editFor(selected) : null;
  const importTask = task?.kind === 'import' ? task : null;
  const duplicate = importOpen && importTask?.receipt?.status === 'duplicate';
  const candidates = duplicate ? importTask?.receipt?.candidates || [] : [];
  const candidate = candidates.find(c => c.id === candidateId) || candidates[0];
  useEffect(() => setOverwriteConfirmed(false), [importTask?.requestId, importTask?.receipt?.adoptionStamp]);
  const isCurrent = (ticket: number) => activeRef.current && generation.current === ticket;
  const api = <T,>(suffix: string, body?: unknown, method?: string) => requestRef.current<T>(
    `/project-videos/projects/${encodeURIComponent(projectId)}${suffix}`, body, method,
  );
  const putTask = (next: Task | null) => {
    taskRef.current = next;
    setTaskState(next);
  };

  function frozenAPI() {
    const original = requestRef.current;
    const base = `/project-videos/projects/${encodeURIComponent(projectId)}`;
    return <T,>(suffix: string, body?: unknown, method?: string) => original<T>(base + suffix, body, method);
  }
  const folders = collection?.folders || [];
  // 显示用的位置一律是项目内的文件夹名路径（如“第一场 / 补拍”），不显示 folder.path 这类磁盘绝对路径。
  const roles = collection?.folderRoles;
  const rejectSet = useMemo(() => rejectSubtree(folders, roles), [folders, roles]);
  const rejectCheck = rejectNeedsCheck(folders, roles);
  const rejectName = roles?.rejectFolderId ? folderTrail(folders, roles.rejectFolderId).map(f => f.name).join(' / ') : '';
  const folderLabel = (id: string) => id === 'root' ? '项目根目录' : folderTrail(folders, id).map(f => f.name).join(' / ');
  const folderName = folderId === 'all' || folderId === 'root' || folderId === 'reject' ? '项目根目录' : folderLabel(folderId) || '当前文件夹';
  const folderBlocked = (id: string) => !!taskRef.current && !terminal(taskRef.current.receipt) && taskRef.current.kind === 'import' && folderContains(folders, id, taskRef.current.folderId);
  useCapture('videos',active && !!collection,()=>({
    folderId,view,queryScope,attentionOnly,adoptionFilter,
    preview:deskRef.current?'':expandedId,time:previewVideo.current?.currentTime,
    selected:multiPicked.length ? '' : selectedId,
    top:sessionRef.current?.querySelector('.pv-library')?.scrollTop,
    detail:sessionRef.current?.querySelector('.pv-detail-scroll')?.scrollTop,
  }),projectId);
  function navigateFolder(id: FolderView) {
    takePosition('videos',projectId);
    // Re-clicking the current folder must not blank the list: the folder effect would not run again.
    if (id === folderRef.current) { void refresh(); return; }
    folderRef.current = id; listSerial.current += 1; setFolderId(id); setSelectedId(''); setMultiPicked([]); setExpandedId('');
    setCollection(old => old ? {...old, videos: [], breadcrumbs: [], currentFolderId: id} : old);
  }
  const warnedDrafts = useRef(new Set<string>());
  const priorEditing = useRef<{id: string; key: string; dirty: boolean} | null>(null);
  useEffect(() => {
    const prior = priorEditing.current;
    if (prior?.dirty && (!active || selectedId !== prior.id) && !warnedDrafts.current.has(prior.key)) {
      warnedDrafts.current.add(prior.key);
      notifyFeedback({source: '生成视频', kind: 'warning', message: '视频资料尚未保存，草稿已按视频保留。返回该视频可继续编辑。'});
    }
    priorEditing.current = active && selected && draft ? {id: selected.id, key: selected.id + JSON.stringify(draft), dirty: JSON.stringify(draft) !== JSON.stringify(editFor(selected))} : null;
  });

  async function refresh(selectId?: string) {
    if (!activeRef.current) return;
    const ticket = generation.current; const serial = ++listSerial.current; const targetFolder = folderRef.current;
    setLoading(true); setError('');
    try {
      const next = await api<ProjectVideoCollection>(`?folderId=${encodeURIComponent(targetFolder)}`);
      if (!isCurrent(ticket) || serial !== listSerial.current || folderRef.current !== targetFolder) return;
      if (next.project.id !== projectId || next.videos.some(v => v.projectId !== projectId)) throw Error('项目响应不匹配，已保留原页面。');
      // Resolve folder IDs against this project's current tree. Explicit jumps win.
      if(selectId || focusVideo?.projectId===projectId || readDeskSearch(location.search))takePosition('videos',projectId);
      const folder=recovered('videos',projectId).folderId;
      if(typeof folder==='string' && folder!==targetFolder &&
         (folder==='all'||folder==='reject'||next.folders.some(f=>f.id===folder))){
        folderRef.current=folder;
        setFolderId(folder);
        return;
      }
      const pos=takePosition('videos',projectId);
      if(pos.folderId===targetFolder){
        if(pos.view==='prompts')setView('prompts');
        if(pos.queryScope==='name'||pos.queryScope==='prompt')setQueryScope(pos.queryScope);
        if(pos.adoptionFilter==='candidate'||pos.adoptionFilter==='adopted')setAdoptionFilter(pos.adoptionFilter);
        setAttentionOnly(pos.attentionOnly===true);
        selectId=next.videos.find(v=>v.id===pos.selected)?.id;
        const preview=next.videos.find(v=>v.id===pos.preview && v.status!=='changed');
        if(preview){
          setPreviewStart({videoId:preview.id,time:offset(pos.time),playing:false});
          setExpandedId(preview.id);
        }
        requestAnimationFrame(()=>{
          if(!isCurrent(ticket)||serial!==listSerial.current)return;
          sessionRef.current?.querySelector('.pv-library')?.scrollTo(0,offset(pos.top));
          sessionRef.current?.querySelector('.pv-detail-scroll')?.scrollTo(0,offset(pos.detail));
        });
      }
      for (const video of next.videos) {
        const content = video.status === 'changed' ? 'changed' : contentKey(video);
        const prior = playbackContent.current.get(video.id);
        if (video.status === 'changed' || prior && prior !== content) forgetPosition(video);
        playbackContent.current.set(video.id, content);
      }
      setCollection(next);
      setSelectedId(old => selectId && next.videos.some(v => v.id === selectId) ? selectId : next.videos.some(v => v.id === old) ? old : '');
    } catch (e) { if (isCurrent(ticket) && serial === listSerial.current) setError(message(e)); }
    finally { if (isCurrent(ticket) && serial === listSerial.current) setLoading(false); }
  }

  function receive(receipt: Receipt) {
    const current = taskRef.current;
    if (!current) return;
    if (receipt.id !== current.requestId || receipt.projectId && receipt.projectId !== projectId || receipt.folderId && current.kind === 'import' && receipt.folderId !== current.folderId) throw Error('任务回执与原项目或目录不匹配，请查询原请求。');
    putTask({ ...current, queryId: receipt.id, receipt, error: '' });
    if (receipt.status === 'unknown') setError(`${projectName}：${receipt.error || '原任务结果待核对，请返回原导入任务查询；不会自动重发。'}`);
    if (receipt.status === 'duplicate') {
      const key = `${receipt.id}:duplicate:${receipt.adoptionStamp || ''}`;
      if (!terminalSeen.current.has(key)) { terminalSeen.current.add(key); setNotice(`${projectName} / ${current.folderName} 有同名视频，请返回原导入任务选择处理方式；已接收的文件不会重传。`); }
    }
    if (!terminal(receipt)) return;
    if (current.kind === 'import') releaseImport(projectId);
    const key = `${receipt.id}:${receipt.status}`;
    if (terminalSeen.current.has(key)) return;
    terminalSeen.current.add(key);
    if (receipt.status === 'ready') {
      setNotice(current.kind === 'import' ? `已保存到 ${projectName} / ${receipt.folderName || current.folderName}：${receipt.finalName || receipt.fileName || current.file?.name || '视频'}。`
        : current.kind === 'relink' ? '重新定位任务已结束，请核对视频状态。' : receipt.results?.length ? '旧视频升级任务已结束，请核对逐项结果。' : '旧视频升级检查已完成，本项目无需复制旧视频。');
      void refresh(receipt.videoId);
    } else if (receipt.status === 'failed') setError(`${projectName}：${receipt.error || '任务失败，请核对原请求。'}`);
  }

  useEffect(() => {
    generation.current += 1;
    if (active) {
      setTaskState(taskRef.current);
      setLoading(false);
      void refresh();
      if (taskRef.current?.receipt && terminal(taskRef.current.receipt)) receive(taskRef.current.receipt);
    }
    return () => { generation.current += 1; listSerial.current += 1; };
    // request identity changes must not discard inputs or invalidate an in-flight operation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, projectId, folderId]);

  useEffect(() => {
    if (!active || !focusVideo || focusVideo.projectId !== projectId || focusedRequest.current === focusVideo.request) return;
    // A specific result may be in another folder. Browse all, preserving every
    // per-video edit draft, then select only the explicitly requested video.
    if (folderId !== 'all') {folderRef.current = 'all'; setFolderId('all'); return;}
    focusedRequest.current = focusVideo.request;
    void refresh(focusVideo.videoId);
  }, [active, projectId, folderId, focusVideo]);

  async function queryTask() {
    const current = taskRef.current;
    if (!current?.queryId || queryRef.current || taskSendingRef.current) return;
    queryRef.current = true; setQuerying(true);
    try {
      const receipt = await current.api<Receipt>(`/imports/${encodeURIComponent(current.queryId)}`);
      if (taskRef.current?.requestId !== current.requestId) return;
      if (current.error) setError('');
      receive(receipt);
      if (receipt.status === 'waiting' && !taskRef.current?.uploadAttempted) await uploadContent();
    } catch (e) { taskError(e); }
    finally { queryRef.current = false; setQuerying(false); }
  }

  useEffect(() => {
    if (!pending(task) || task?.error || taskSending || querying || !task?.queryId) return;
    const timer = window.setTimeout(() => { void queryTask(); }, 1600);
    return () => window.clearTimeout(timer);
  }, [task, taskSending, querying]);

  async function run(label: string, work: (ticket: number) => Promise<void>) {
    if (sendingRef.current || !activeRef.current) return;
    sendingRef.current = true; setSending(label); setError(''); setNotice('');
    const ticket = generation.current;
    try { await work(ticket); }
    catch (e) { if (isCurrent(ticket)) setError(message(e)); }
    finally { sendingRef.current = false; setSending(''); }
  }

  function acceptFiles(files: FileList | File[]) {
    if (locked || importUnavailable || taskRef.current && !terminal(taskRef.current.receipt)) return;
    if (files.length !== 1) { setError('一次只能选择一个视频文件。'); return; }
    const next = files[0];
    if (!next.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|mts|m2ts)$/i.test(next.name)) {
      setError('请选择一个视频文件。'); return;
    }
    if (!next.size) { setError('不能导入空文件。'); return; }
    setOverwriteConfirmed(false); setCandidateId(''); putTask(null); setFile(next); setImportConfirm(false); setImportOpen(true); setError('');
  }

  async function uploadContent() {
    const current = taskRef.current;
    if (!current?.file || current.kind !== 'import' || current.uploadAttempted || current.receipt?.status !== 'waiting') return;
    putTask({ ...current, uploadAttempted: true, error: '' });
    const receipt = await current.api<Receipt>(`/imports/${encodeURIComponent(current.queryId)}/content`, current.file, 'PUT');
    if (taskRef.current?.requestId === current.requestId) receive(receipt);
  }

  function taskError(e: unknown) {
    const current = taskRef.current;
    const text = `结果尚未确认：${message(e)}。输入已保留，请查询原请求；不会自动重发。`;
    if (current) putTask({ ...current, error: text });
    setError(`${projectName}：${text}`);
  }

  async function startImport() {
    if (!file || taskRef.current || taskSendingRef.current || readOnly || !promptValid(importPrompt, prompts) || !acquireImport(projectId)) return;
    taskSendingRef.current = true; setTaskSending(true); setError('');
    const requestId = crypto.randomUUID();
    const target = folderTarget(folderRef.current);
    rememberImportTarget(libraryId.current, 'video', {projectId, folderId: target});
    const body: ImportRequest = { requestId, folderId: target, fileName: file.name, bytes: file.size,
      title: title.trim() || undefined, notes: notes.trim() || undefined, prompt: promptInput(importPrompt) };
    const original = {kind: 'import' as const, requestId, queryId: requestId, receipt: null, uploadAttempted: false, error: '', api: frozenAPI(), file, folderId: target, folderName};
    putTask(original);
    try { receive(await original.api<Receipt>('/imports', body, 'POST')); await uploadContent(); }
    catch (e) { taskError(e); }
    finally { taskSendingRef.current = false; setTaskSending(false); }
  }

  async function resolveDuplicate(choice: 'overwrite' | 'rename' | 'cancel') {
    const current = taskRef.current;
    if (!current || current.receipt?.status !== 'duplicate' || taskSendingRef.current || querying || current.error || readOnly) return;
    if (choice === 'overwrite' && (!candidate || !overwriteConfirmed)) return;
    taskSendingRef.current = true; setTaskSending(true); setError('');
    try {
      const receipt = await current.api<Receipt>(`/imports/${encodeURIComponent(current.queryId)}/resolve`,
        {choice, ...(candidate ? {candidateId: candidate.id} : {}), ...(choice === 'overwrite' ? {adoptionStamp: current.receipt.adoptionStamp, confirmUnbind: true, ...(candidate?.adoptedShots?.length ? unbindConfirmation(candidate.adoptedShots) : {})} : {})}, 'POST');
      if (choice === 'cancel' && ['failed', 'cancelled'].includes(receipt.status)) { releaseImport(projectId); putTask(null); setImportConfirm(false); setError(''); setNotice('已取消本次导入，文件与资料输入保留。'); return; }
      receive(receipt); await uploadContent();
    } catch (e) { taskError(e); }
    finally { taskSendingRef.current = false; setTaskSending(false); }
  }

  async function saveVideo(video: ProjectVideo, value: EditDraft) {
    if (!value.title.trim() || !promptValid(value.prompt, prompts)) return;
    await run('正在保存视频资料…', async ticket => {
      const body: UpdateVideoRequest = { expectedRevision: value.expectedRevision, title: value.title.trim(), notes: value.notes, prompt: promptInput(value.prompt) };
      const next = await api<ProjectVideo>(`/videos/${encodeURIComponent(video.id)}`, body, 'PATCH');
      if (next.projectId !== projectId || next.id !== video.id) throw Error('保存响应不匹配，请刷新资料核对。');
      setEdits(old => { if (old[video.id] && JSON.stringify(old[video.id]) !== JSON.stringify(value)) return old; const copy = { ...old }; delete copy[video.id]; return copy; });
      setCollection(old => old ? { ...old, videos: old.videos.map(v => v.id === next.id ? next : v) } : old);
      setNotice('视频资料已保存。'); void refresh();
    });
  }

  async function previewUpgrade() {
    if (taskRef.current?.kind === 'upgrade' && !terminal(taskRef.current.receipt)) { setUpgradeOpen(true); return; }
    if (taskRef.current && !terminal(taskRef.current.receipt)) return;
    putTask(null);
    setUpgradeOpen(true); setUpgrade(null);
    await run('正在读取旧视频升级预览…', async ticket => {
      const next = await api<UpgradePreview>('/upgrade');
      if (isCurrent(ticket)) setUpgrade(next);
    });
  }

  async function startUpgrade() {
    if (!upgrade || taskRef.current && !terminal(taskRef.current.receipt)) return;
    await run('正在提交旧视频升级…', async ticket => {
      const requestId = crypto.randomUUID();
      putTask({ kind: 'upgrade', requestId, queryId: requestId, receipt: null, uploadAttempted: false, error: '', api: frozenAPI(), folderId: 'root', folderName: '项目根目录' });
      try {
        const receipt = await api<Receipt>('/upgrade', { requestId, previewHash: upgrade.previewHash }, 'POST');
        receive(receipt);
      } catch (e) { taskError(e); }
    });
  }

  async function confirmRelink() {
    const action = confirmation;
    if (!action) return;
    await run('正在检查并复制视频…', async ticket => {
      const requestId = crypto.randomUUID();
      putTask({ kind: 'relink', requestId, queryId: requestId, receipt: null, uploadAttempted: false, error: '', api: frozenAPI(), folderId: 'root', folderName: '项目根目录' });
      try {
        const receipt = await api<Receipt>(`/videos/${encodeURIComponent(action.video.id)}/relink`, {
          requestId, expectedRevision: action.video.revision, path: pastedPath(action.path),
        }, 'POST');
        receive(receipt); setConfirmation(null);
      } catch (e) { taskError(e); }
    });
  }

  const attention = (v: ProjectVideo) => !v.managed || ['missing', 'changed', 'untrusted', 'unsupported'].includes(v.status);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return videos.filter(v => {
      const reference = prompts.find(p => p.id === v.promptId);
      const nameHit = `${v.name}\n${v.fileName}`.toLocaleLowerCase().includes(q);
      const promptHit = `${reference?.title || ''}\n${reference?.text || ''}`.toLocaleLowerCase().includes(q);
      return (!q || queryScope !== 'prompt' && nameHit || queryScope !== 'name' && promptHit)
        && (adoptionUnknown || adoptionFilter === 'all' || (adoptionFilter === 'adopted' ? (v.adoptedShots?.length ?? 0) > 0 : (v.adoptedShots?.length ?? 0) === 0))
        && (!attentionOnly || attention(v));
    });
  }, [videos, prompts, query, queryScope, adoptionFilter, adoptionUnknown, attentionOnly]);
  const groups = useMemo(() => {
    if (view === 'videos') return [{ id: 'all', title: '', text: '', videos: filtered }];
    const result = new Map<string, { id: string; title: string; text: string; videos: ProjectVideo[] }>();
    for (const video of filtered) {
      const id = video.promptId || 'none'; const prompt = prompts.find(p => p.id === video.promptId);
      if (!result.has(id)) result.set(id, { id, title: prompt?.title || (video.promptId ? '未命名参考提示词' : '无参考提示词'), text: prompt?.text || '', videos: [] });
      result.get(id)!.videos.push(video);
    }
    return Array.from(result.values());
  }, [view, filtered, prompts]);

  function taskPanel(current: Task) {
    return <div className="pv-task" role="status" aria-live="polite">
      <strong>{current.kind === 'upgrade' ? '旧视频升级' : current.kind === 'relink' ? '重新定位' : '视频导入'} · {current.receipt ? receiptLabel[current.receipt.status] : '提交结果待核对'}</strong>
      {sending && <p>{sending}</p>}
      {pending(current) && !current.error && <progress aria-label="后台任务处理中"/>}
      <p>请求编号：<code>{current.queryId || current.requestId}</code></p>
      {current.receipt?.fileName && <p>保存文件名：{current.receipt.finalName || current.receipt.fileName}</p>}<p>固定保存位置：{projectName} / {current.folderName}</p>
      {(current.error || current.receipt?.error) && <p className="pv-error">{current.error || current.receipt?.error}</p>}
      {current.kind === 'relink' && !current.queryId && <p>尚未取得后台回执编号，请刷新视频资料核对位置与状态，再决定后续操作。</p>}
      <div className="pv-actions">
        <button type="button" disabled={taskSending || querying || !current.queryId} onClick={() => void queryTask()}><RefreshCw size={14}/>{querying ? '正在核对…' : '查询原请求'}</button>
        {current.kind === 'relink' && !current.queryId && <button type="button" disabled={loading || !!sending} onClick={() => void refresh()}>刷新视频资料核对</button>}
        {current.kind === 'import' && current.receipt?.status === 'waiting' && !current.uploadAttempted && <button type="button" disabled={taskSending || querying || !current.file} onClick={() => void queryTask()}>确认上传所选文件</button>}
      </div>
      {!!current.receipt?.results?.length && <ul className="pv-task-results">{current.receipt.results.map((item, i) => <li key={`${item.sourceId}:${i}`}><strong>{item.name}</strong><span>{item.status}</span>{item.error && <p className="pv-error">{item.error}</p>}</li>)}</ul>}
      {current.receipt?.status === 'ready' && <p>后台回执已完成；请以刷新后的视频记录和逐项结果为准。</p>}
    </div>;
  }

  const bindingVideo = active ? videos.find(video => video.id === bindingVideoId) : undefined;
  const bindingApi = useMemo(() => createShotBindingApi((url, body, method) => requestRef.current(url, body, method), projectId), [projectId]);
  useEffect(() => setBindingVideoId(''), [projectId]);
  const modalOpen = !!bindingVideo || importOpen || upgradeOpen || !!confirmation || !!folderAction || revealConfirm || !!contentChange.video && contentChange.visible || !!reject.mode && reject.visible;
  const expandedVideo = active && !modalOpen ? videos.find(video => video.id === expandedId) : undefined;
  useEffect(() => setExpandedId(''), [active, projectId, modalOpen]);
  useEffect(() => { if (expandedId && !videos.some(video => video.id === expandedId)) setExpandedId(''); }, [collection, expandedId]);
  // ---- 分镜导演台：同窗口全屏层，叠在列表上面，列表、文件夹、筛选、选中和滚动都不卸载 ----
  // 进入时先停掉普通预览再打开导演台，返回时先关导演台再接回预览：任何时刻只有一个播放器出声。
  // 地址栏带视频 ID 和当前帧（帧未核准时带时间），刷新、后退、前进都回到同一位置。
  const deskApi = useMemo(() => createDirectorDeskApi(request), [request]);
  const reviewMarks = useReviewMarks();
  /** 本地点的位置：库、项目、源；内容版本只有导演台确认播放的就是这一版时才给（勘误第 17 条）。 */
  const markPlace = (video: ProjectVideo, contentVersionId: string | null) => ({libraryId: libraryId.current ?? null, projectId, sourceId: video.id,
    contentVersionId, sourceRevision: video.revision, localHint: contentKey(video)});
  const [desk, setDesk] = useState<{video: ProjectVideo; initial: {frame: number | null; time: number | null; playing: boolean}} | null>(null);
  const deskRef = useRef(desk); deskRef.current = desk;
  const deskLive = useRef<PlayerPosition | null>(null), deskUrlAt = useRef(0), deskLookup = useRef('');
  const previewVideo = useRef<HTMLVideoElement | null>(null);
  const [previewStart, setPreviewStart] = useState<{videoId: string; time: number; playing: boolean} | null>(null);
  const [addressTick, setAddressTick] = useState(0);
  const deskUrl = (value: Parameters<typeof deskSearch>[1]) => location.pathname + deskSearch(location.search, value) + location.hash;
  const deskReady = (video: ProjectVideo) => video.status === 'available' || video.status === 'unchecked';
  function enterDesk(video: ProjectVideo) {
    const element = expandedId === video.id ? previewVideo.current : null;
    const time = element && Number.isFinite(element.currentTime) ? element.currentTime : initialPosition(video);
    const playing = !!element && !element.paused && !element.ended;
    element?.pause();
    rememberPosition(video, time);
    deskLive.current = null; setOpenMenu(''); setExpandedId(''); setPreviewStart(null);
    setDesk({video, initial: {frame: null, time, playing}});
    const state = history.state && typeof history.state === 'object' ? history.state : {};
    history.pushState({...state, shiguangDesk: true}, '', deskUrl({projectId, videoId: video.id, time}));
  }
  function finishDesk(exit: DeskExit | PlayerPosition | null) {
    const current = deskRef.current; if (!current) return;
    const time = exit?.time ?? current.initial.time ?? 0;
    setDesk(null); rememberPosition(current.video, time);
    setPreviewStart({videoId: current.video.id, time, playing: !!exit?.playing});
    setExpandedId(current.video.id);
  }
  function leaveDesk(exit: DeskExit) {
    deskLive.current = {...exit, exact: exit.frame !== null};
    if (history.state?.shiguangDesk) history.back(); // 地址退回列表，由下面的对齐逻辑关闭导演台
    else { history.replaceState(history.state, '', deskUrl(null)); finishDesk(exit); }
  }
  function deskMoved(position: PlayerPosition) {
    deskLive.current = position;
    const current = deskRef.current, now = Date.now(); if (!current || position.playing && now - deskUrlAt.current < 1000) return;
    deskUrlAt.current = now;
    const next = deskUrl({projectId, videoId: current.video.id, frame: position.exact ? position.frame : null, time: position.time});
    if (next !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', next);
  }
  useEffect(() => { const changed = () => setAddressTick(t => t + 1); window.addEventListener('popstate', changed); return () => window.removeEventListener('popstate', changed); }, []);
  // 让导演台跟地址栏一致：后退离开、前进回来、刷新后重开都走这里。
  useEffect(() => {
    const target = readDeskSearch(location.search), open = deskRef.current;
    if (!active) {
      if (open) setDesk(null);
      if (target?.projectId === projectId) history.replaceState(history.state, '', deskUrl(null));
      return;
    }
    if (!target || target.projectId !== projectId) { if (open) finishDesk(deskLive.current); return; }
    if (open && open.video.id === target.videoId) return;
    const show = (video: ProjectVideo) => { setExpandedId(''); setPreviewStart(null); deskLive.current = null; setDesk({video, initial: {frame: target.frame, time: target.time, playing: false}}); };
    const found = videos.find(v => v.id === target.videoId);
    if (found) { show(found); return; }
    if (!collection || deskLookup.current === target.videoId) return;
    deskLookup.current = target.videoId;
    void api<ProjectVideoCollection>('?folderId=all').then(all => {
      deskLookup.current = '';
      if (!activeRef.current || readDeskSearch(location.search)?.videoId !== target.videoId) return;
      const video = all.videos.find(v => v.id === target.videoId && v.projectId === projectId);
      if (video) show(video);
      else { history.replaceState(history.state, '', deskUrl(null)); setNotice('地址里的视频不在这个项目里，已回到视频列表。'); }
    }).catch(e => { deskLookup.current = ''; setError(message(e)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, addressTick, collection]);
  const previewMark = (e: React.KeyboardEvent<HTMLDialogElement>, video: ProjectVideo) => {
    if (e.key.toLowerCase() !== 'm' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as Element).closest('input, textarea, select')) return;
    const element = previewVideo.current; if (!element) return;
    // 普通预览用原生播放器，读不到核准的实际帧：帧证据一律 null + unknown。
    e.preventDefault(); reviewMarks.addMark({...markPlace(video, null), time: element.currentTime, observedFrameIndex: null, frameObservation: 'unknown', timingRevision: null, preparationOperationId: null});
  };
  const importFrozen = !!taskRef.current || !!sending;
  const editChanged = !!selected && !!draft && JSON.stringify(draft) !== JSON.stringify(editFor(selected));
  const childFolderCount = folders.filter(f => f.parentId === (folderId === 'all' ? 'root' : folderId)).length;
  // 实际渲染成卡片的子文件夹（不含废片收纳处子树）
  const visibleChildFolderCount = folders.filter(f => f.parentId === (folderId === 'all' ? 'root' : folderId) && !rejectSet.has(f.id)).length;
  // The whole project has nothing yet (no videos here, no folders, nothing in the reject bin, no search or filter):
  // hide the all-zero search, chips and count, and show one card in the grid that opens the import.
  // FE1-R2: legacy (pre-upgrade) videos live outside any folder, so an empty root is not an empty project while any remain.
  const legacyLeft = collection?.legacyUpgrade?.count ?? (collection?.legacyUpgrade?.completed ? 0 : 1);
  const projectEmpty = !!collection && !loading && !videos.length && folderId !== 'reject' && !folders.some(f => !rejectSet.has(f.id)) && !(roles?.rejectVideoCount) && !legacyLeft
    && !query.trim() && (adoptionUnknown || adoptionFilter === 'all') && !attentionOnly;
  const importDisabled = readOnly || !collection || importUnavailable || unresolved && task?.kind !== 'import';
  function openImport() {
    if (taskRef.current?.kind !== 'import' && terminal(taskRef.current?.receipt || null)) putTask(null);
    setImportOpen(true); setUpgradeOpen(false);
  }
  const draftDirty = (video: ProjectVideo) => !!edits[video.id] && JSON.stringify(edits[video.id]) !== JSON.stringify(editFor(video));
  // “全部视频”聚合时服务端不逐个核验，状态都是“尚未核验”；页头已说明，卡片上不再逐张重复。
  const showStatus = (video: ProjectVideo) => video.status !== 'available' && !(folderId === 'all' && video.status === 'unchecked');
  // 只有字面 'root' 是项目根目录；folderId 为 null 表示项目托管目录之外的旧来源，如实标注，不冒充根目录，也不显示磁盘路径。
  const cardFolder = (video: ProjectVideo) => video.folderId === 'root' ? '项目根目录'
    : !video.folderId ? (video.managed ? '未核对目录' : '旧视频 · 原位置')
    : folderLabel(video.folderId) || (video.folderName && !/^([/\\]|[A-Za-z]:)/.test(video.folderName) ? video.folderName : '未核对目录');
  const discardDraft = (id: string) => setEdits(old => { const next = { ...old }; delete next[id]; return next; });
  const openRelink = (video: ProjectVideo) => { if (terminal(taskRef.current?.receipt || null)) putTask(null); setConfirmation({ video, path: '' }); };
  // Video moves always open the move-video preview; nothing is moved by the drop itself.
  const moveVideoTo = (videoId: string, target: string) => {
    if (readOnly || sending || modalOpen) return;
    if (protectionBlocked) { setNotice(migrationText(migration)); return; }
    if (operationPending) { setNotice(moveBusyNote); return; }
    const video = videos.find(v => v.id === videoId); if (!video || video.folderId === target || !video.managed) return;
    if (target === 'reject' || rejectSet.has(target)) { if (!video.inRejectArea) markReject([videoId]); return; } // 移入废片区域一律走解除采用确认
    setOpenMenu(''); setExpandedId(''); setFolderAction({kind: 'move-video', sourceId: videoId, destinationFolderId: target, label: video.name});
  };
  /** 上一笔文件夹操作（含移动）还在后台完成：不开始新的移动，并说明原因，不能像「点了没反应」。 */
  const moveBusyNote = '上一笔移动还在完成中，完成后再移动。';
  /**
   * 多选移动（move-videos，一次 1–50 个，一次核对一次确认）。只剩一个时沿用单个移动。
   * 旧视频（未托管）和废片里的视频先排除并说明；已在目标目录的由弹窗按所选目标排除。
   */
  function moveVideosTo(ids: string[], target?: string) {
    if (protectionBlocked) { setNotice(migrationText(migration)); return; }
    if (readOnly || sending || modalOpen) return;
    if (operationPending) { setNotice(moveBusyNote); return; }
    const list = ids.map(id => videos.find(v => v.id === id)).filter((v): v is ProjectVideo => !!v);
    if (target && (target === 'reject' || rejectSet.has(target))) { markReject(list.map(v => v.id)); return; } // 移入废片一律走解除采用确认
    const skipped: {name: string; reason: string}[] = [];
    const movable = list.filter(v => {
      if (!v.managed) { skipped.push({name: v.name || v.fileName, reason: '旧视频，升级后才能移动'}); return false; }
      if (v.inRejectArea) { skipped.push({name: v.name || v.fileName, reason: '在废片里，请用「移回…」'}); return false; }
      return true;
    });
    if (!movable.length) { setNotice(skipped.length ? `所选视频都不能移动：${skipped[0].reason}。` : '没有可以移动的视频。'); return; }
    if (movable.length > MAX_REJECT) { setNotice(`一次最多移动 ${MAX_REJECT} 个视频，请分批操作。`); return; }
    if (movable.length === 1 && !skipped.length) { if (target) moveVideoTo(movable[0].id, target); else setFolderAction({kind: 'move-video', sourceId: movable[0].id, label: movable[0].name}); return; }
    setOpenMenu(''); setExpandedId('');
    setFolderAction({kind: 'move-videos', label: `${list.length} 个视频`, items: movable.map(v => ({id: v.id, name: v.name || v.fileName, folderId: v.folderId ?? null})), skipped, ...(target ? {destinationFolderId: target} : {})});
  }
  /** 标记为废片（1–50 个）：只收已托管的视频；收纳处没有时先设置。 */
  function markReject(ids: string[]) {
    if (protectionBlocked) { setNotice(migrationText(migration)); return; }
    const list = ids.map(id => videos.find(v => v.id === id)).filter((v): v is ProjectVideo => !!v && !v.inRejectArea);
    const movable = list.filter(v => v.managed);
    if (!movable.length) { setNotice(list.length ? '所选视频是旧视频，升级后才能移入废片。' : '所选视频已经在废片里。'); return; }
    if (movable.length > MAX_REJECT) { setNotice(`一次最多标记 ${MAX_REJECT} 个视频为废片，请分批操作。`); return; }
    if (movable.length < list.length) setNotice(`${list.length - movable.length} 个旧视频需升级后才能移入废片，本次只处理其余 ${movable.length} 个。`);
    setOpenMenu(''); setExpandedId('');
    void reject.open(movable.map(v => ({id: v.id, name: v.name || v.fileName})), {roles, folders}).then(ok => { if (!ok) setNotice('上一笔废片收纳还没有结清，请先在页面顶部查看它的结果。'); });
  }
  const openRejectRole = () => { if (!reject.openRole({roles, folders})) setNotice('上一笔废片收纳还没有结清，请先在页面顶部查看它的结果。'); };
  const rejectBlocked = locked || operationPending || reject.attention || protectionBlocked;
  const folderCards = <FolderCards folders={folders.filter(f => !rejectSet.has(f.id))} current={folderId} breadcrumbs={collection?.breadcrumbs} projectId={projectId} onNavigate={navigateFolder} onMoveVideo={readOnly || !!sending || modalOpen ? undefined : moveVideosTo} moveBlockedReason={operationPending ? '上一笔移动完成后才能放进来' : undefined}
    onCardMenu={(id, x, y, trigger) => openContext(x, y, {id, trigger})}/>;
  const orderedFolders = useMemo(() => {
    const out: {folder: typeof folders[number]; depth: number}[] = [];
    const walk = (parentId: string, depth: number, seen: Set<string>) => {
      for (const folder of folders.filter(f => f.parentId === parentId && !seen.has(f.id))) { out.push({folder, depth}); walk(folder.id, depth + 1, new Set([...seen, folder.id])); }
    };
    walk('root', 0, new Set());
    return out.filter(({folder}) => !rejectSet.has(folder.id)); // 收纳处子树不在普通文件夹栏显示，由末尾的“废片”入口进入
  }, [folders, rejectSet]);
  const [dropFolder, setDropFolder] = useState('');
  // Folder chips accept internal video drags only; external files are stopped here and sent to the import entry.
  const folderDrop = (id: string, available = true) => ({
    onDragOver: (e: React.DragEvent) => {
      const types = Array.from(e.dataTransfer.types);
      if (types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; return; }
      if (!types.includes(VIDEO_DRAG_TYPE) || !available || readOnly || sending || modalOpen) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropFolder(id);
    },
    onDragLeave: (e: React.DragEvent) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDropFolder(old => old === id ? '' : old); },
    onDrop: (e: React.DragEvent) => {
      setDropFolder('');
      if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); e.stopPropagation(); notifyFeedback({source: '生成视频', kind: 'info', message: '请用“导入视频”入口导入外部文件。'}); return; }
      const videoIds = readVideoDrag(e.dataTransfer, projectId); if (!videoIds || !available) return;
      e.preventDefault(); e.stopPropagation(); moveVideosTo(videoIds, id);
    },
  });
  useEffect(() => { setOpenMenu(''); }, [active, projectId, modalOpen, folderId]);
  useEffect(() => { setOpenMenu(old => old === 'ctx' ? old : ''); }, [selectedId]);
  useEffect(() => {
    if (!openMenu) return;
    const menu = sessionRef.current?.querySelector<HTMLElement>(`[data-pv-menu="${openMenu}"]`);
    (menu?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? menu)?.focus();
    const down = (e: PointerEvent) => { if (!(e.target instanceof Element) || !e.target.closest(`[data-pv-menu-wrap="${openMenu}"]`)) setOpenMenu(''); };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [openMenu, ctxPos]);
  function menuKeys(e: React.KeyboardEvent<HTMLDivElement>, name: string) {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); setOpenMenu('');
      const trigger = name === 'ctx'
        ? ctxPos?.folder?.trigger ?? sessionRef.current?.querySelector<HTMLElement>(`[data-video-id="${CSS.escape(anchorRef.current)}"]`)
        : sessionRef.current?.querySelector<HTMLElement>(`[data-pv-menu-wrap="${name}"] > button`);
      trigger?.focus();
    }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) items[(index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1]?.focus(); }
    else if (e.key === 'Tab') setOpenMenu('');
  }
  const menuWrap = (name: MenuName, trigger: React.ReactNode, props: {label?: string; className?: string; disabled?: boolean; title?: string}, items: React.ReactNode, align: 'left' | 'right' = 'right') =>
    <div className="pv-menu-wrap" data-pv-menu-wrap={name}>
      <button type="button" className={props.className} aria-label={props.label} title={props.title} disabled={props.disabled} aria-haspopup="menu" aria-expanded={openMenu === name} onClick={() => setOpenMenu(old => old === name ? '' : name)}>{trigger}</button>
      {openMenu === name && <div className={`pv-menu pv-menu-${align}`} role="menu" data-pv-menu={name} onKeyDown={e => menuKeys(e, name)}>{items}</div>}
    </div>;
  const menuItem = (label: string, onClick: () => void, options: {disabled?: boolean; danger?: boolean; hint?: string} = {}) =>
    <button type="button" role="menuitem" className={options.danger ? 'pv-danger' : undefined} disabled={options.disabled} onClick={() => { setOpenMenu(''); onClick(); }}><span>{label}</span>{options.hint && <small>{options.hint}</small>}</button>;
  const legacyCount = collection?.legacyUpgrade?.count;
  // Upgrade entries follow how many videos still aren't managed copies, not a one-time "done" mark:
  // a project marked done earlier can gain non-managed videos again. An older service without a
  // count keeps its own completed flag.
  const needsUpgrade = legacyCount !== undefined ? legacyCount > 0 : !!collection && !collection.legacyUpgrade?.completed;
  const upgradeBlocked = locked || !collection || unresolved && task?.kind !== 'upgrade';
  const dirBlocked = !['all', 'root'].includes(folderId) && folderBlocked(folderId);
  const dirDisabled = locked || operationPending || dirBlocked || protectionBlocked;
  // 「成片」是每集的保留文件夹：拾光里不能改名、移动、删除（后端同样拒绝 FOLDER_RESERVED）
  const currentFolder = folders.find(folder => folder.id === folderId);
  const contextFolderId = ctxPos?.folder?.id;
  const contextFolder = contextFolderId ? folders.find(folder => folder.id === contextFolderId) : undefined;
  const folderReserved = (folder: Folder) => roles?.finalFolderId === folder.id || folder.role === 'final' || folder.locked;
  const dirReserved = currentFolder && folderReserved(currentFolder);
  function deleteFolderItem(folder: Folder, trigger?: HTMLButtonElement) {
    const reserved = folderReserved(folder), receiving = folderBlocked(folder.id);
    const hint = reserved ? '成片保留文件夹不能删除'
      : !folder.available ? '目录不可用'
      : receiving ? '该文件夹或其子目录正在接收视频'
      : operationPending ? '上一笔完成后可用' : protectionHint;
    return menuItem('删除文件夹…', () => {
      trigger?.focus();
      setFolderAction({kind: 'delete-folder', folderId: folder.id, label: `项目根目录 / ${folderLabel(folder.id)}`});
    }, {disabled: locked || operationPending || protectionBlocked || !folder.available || reserved || receiving, danger: true, hint});
  }
  const receivingId = task?.kind === 'import' && !terminal(task.receipt) ? task.folderId : '';
  const attentionCount = videos.filter(attention).length;
  const formId = `pv-detail-form-${projectId}`;
  // ---- 多选、框选、右键与桌面操作（#46，合同 v1）----
  const visibleOrder = groups.flatMap(group => group.videos.map(video => video.id));
  const visibleKey = visibleOrder.join('|');
  const pickedOrdered = visibleOrder.filter(id => picked.includes(id));
  /** 拖动已选中的视频时带整组（和访达一样）；拖未选中的只带它自己。多个时用「N 个视频」做拖动预览。 */
  function startVideoDrag(e: React.DragEvent, id: string) {
    const group = picked.length > 1 && picked.includes(id) ? pickedOrdered : [id];
    e.dataTransfer.setData(VIDEO_DRAG_TYPE, JSON.stringify({projectId, videoId: id, videoIds: group})); e.dataTransfer.effectAllowed = 'move';
    if (group.length > 1) {
      const badge = document.createElement('div'); badge.className = 'pv-drag-badge'; badge.textContent = `${group.length} 个视频`;
      document.body.appendChild(badge); e.dataTransfer.setDragImage(badge, 12, 12); setTimeout(() => badge.remove(), 0);
    }
  }
  const multi = picked.length > 1;
  // 过滤或切换后，多选里看不见的视频被移出，避免一键复制看不见的旧项；单选沿用原来的行为。
  useEffect(() => { if (picked.length > 1) { const next = picked.filter(id => visibleOrder.includes(id)); if (next.length !== picked.length) applyPick(next); } }, [visibleKey]);
  const caps = collection?.capabilities, clipCap = capability(caps, 'clipboard'), revealCap = capability(caps, 'revealMany'), maxSelection = caps?.maxSelection || 50;
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
  function pickCard(e: React.MouseEvent, id: string) {
    if (e.metaKey || e.ctrlKey && !isMac) { anchorRef.current = id; applyPick(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]); return; }
    if (e.shiftKey && anchorRef.current && visibleOrder.includes(anchorRef.current)) {
      const a = visibleOrder.indexOf(anchorRef.current), b = visibleOrder.indexOf(id);
      applyPick(visibleOrder.slice(Math.min(a, b), Math.max(a, b) + 1)); return;
    }
    anchorRef.current = id; applyPick([id]);
  }
  function openContext(x: number, y: number, folder?: FolderCardContext) {
    setCtxPos({x: Math.max(8, Math.min(x, window.innerWidth - 268)), y: Math.max(8, Math.min(y, window.innerHeight - 230)), folder});
    setOpenMenu('ctx');
  }
  function copySelection(ids: string[]) {
    if (!ids.length) return;
    if (!clipCap.available) { setError(`不能复制到系统剪贴板：${clipCap.reason}`); return; }
    if (ids.length > maxSelection) { setError(`一次最多复制 ${maxSelection} 个视频，当前已选 ${ids.length} 个。`); return; }
    if (!desktop.settled) { setError('上一笔桌面操作还没有结束或结果待核对，请先查看它的结果。'); return; }
    desktop.clear(); void desktop.start('clipboard', ids);
  }
  function revealSelection(ids: string[]) {
    if (!ids.length) return;
    if (ids.length === 1) { void run(`正在${fm}中显示…`, async () => { await api(`/videos/${encodeURIComponent(ids[0])}/reveal`, {}, 'POST'); }); return; }
    if (!revealCap.available) { setError(`不能批量${words.reveal}：${revealCap.reason}`); return; }
    if (ids.length > maxSelection) { setError(`一次最多定位 ${maxSelection} 个视频，当前已选 ${ids.length} 个。`); return; }
    if (!desktop.settled) { setError('上一笔桌面操作还没有结束或结果待核对，请先查看它的结果。'); return; }
    // 用户要求：所选视频能在同一个访达窗口里打开时，核对通过后直接打开，不再弹确认；分散在多个目录时才弹窗确认。
    // 先按已知目录预判：同一目录则后台核对、不弹窗；核对结果仍以后台返回的目录数为准（见下方 effect）。
    const folderKeys = new Set(ids.map(id => videos.find(v => v.id === id)?.folderId ?? `none:${id}`));
    desktop.clear(); autoRevealRef.current = 'pending';
    if (folderKeys.size !== 1 || [...folderKeys][0].startsWith('none:')) { autoRevealRef.current = ''; setRevealConfirm(true); }
    void desktop.start('reveal-preview', ids).then(requestId => { if (autoRevealRef.current === 'pending') autoRevealRef.current = requestId || ''; });
  }
  function libraryKeys(e: React.KeyboardEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"], .pv-menu, .pv-selection-bar')) return;
    const mod = e.metaKey || e.ctrlKey && !isMac, key = e.key.toLowerCase();
    if (mod && key === 'a') { e.preventDefault(); applyPick(visibleOrder); }
    else if (mod && key === 'c' && pickedOrdered.length) { e.preventDefault(); copySelection(pickedOrdered); }
    else if (e.key === 'Escape' && picked.length > 1) { e.preventDefault(); applyPick([]); }
  }
  function marqueeStart(e: React.PointerEvent<HTMLElement>) {
    if (e.button !== 0 || (e.target as Element).closest('.pv-card, button, a, input, select, textarea, summary, details, label, .pv-menu, .pv-selection-bar, .pv-drop-overlay')) return;
    const host = e.currentTarget, box = host.getBoundingClientRect(), start = {x: e.clientX, y: e.clientY};
    const base = e.metaKey || e.ctrlKey || e.shiftKey ? pickedOrdered : [];
    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-video-id]'));
    let moved = false;
    host.setPointerCapture?.(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      moved = true;
      const left = Math.min(start.x, ev.clientX), top = Math.min(start.y, ev.clientY), right = Math.max(start.x, ev.clientX), bottom = Math.max(start.y, ev.clientY);
      setMarquee({x: left - box.left + host.scrollLeft, y: top - box.top + host.scrollTop, w: right - left, h: bottom - top});
      const hits = cards.filter(card => { const r = card.getBoundingClientRect(); return r.left < right && r.right > left && r.top < bottom && r.bottom > top; }).map(card => card.dataset.videoId || '');
      applyPick(visibleOrder.filter(id => base.includes(id) || hits.includes(id)));
    };
    const up = () => {
      host.removeEventListener('pointermove', move); host.removeEventListener('pointerup', up); host.removeEventListener('pointercancel', up);
      setMarquee(null);
      if (!moved && !base.length) applyPick([]);
      host.focus({preventScroll: true});
    };
    host.addEventListener('pointermove', move); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  }
  const pickedVideos = pickedOrdered.map(id => videos.find(v => v.id === id)).filter((v): v is ProjectVideo => !!v);
  const pickedFolders = new Set(pickedVideos.map(v => v.folderId ?? 'none')).size;
  const actionTargets = pickedOrdered.length ? pickedOrdered : selectedId ? [selectedId] : [];
  const copyDisabledReason = !clipCap.available ? clipCap.reason : actionTargets.length > maxSelection ? `一次最多 ${maxSelection} 个` : '';
  const revealDisabledReason = actionTargets.length > 1 && !revealCap.available ? revealCap.reason : actionTargets.length > maxSelection ? `一次最多 ${maxSelection} 个` : '';
  const desktopAction = desktop.action, desktopReceipt = desktopAction?.receipt || null;
  // 同一目录的核对完成后：后台也确认只有 1 个目录且有可定位文件 → 直接派发；否则（多目录、全部不能定位）打开确认窗。
  useEffect(() => {
    const a = desktopAction, r = desktopReceipt;
    if (!a || a.kind !== 'reveal-preview' || !autoRevealRef.current || autoRevealRef.current !== 'pending' && autoRevealRef.current !== a.requestId) return;
    if (a.busy || a.unknown || a.error || !r || ['queued', 'checking', 'dispatching'].includes(r.status)) return;
    autoRevealRef.current = '';
    const folders = r.folderCount ?? r.folders?.length ?? 0;
    if (r.status !== 'failed' && folders <= 1 && (r.eligible?.length || 0) > 0 && r.previewToken) { const ids = a.ids, token = r.previewToken; desktop.clear(); void desktop.start('reveal', ids, {previewToken: token}); }
    else setRevealConfirm(true);
  }, [desktopAction]);
  const desktopPending = actionPending(desktopAction);
  // 进行中或结果待核对时，不允许开始新的桌面操作（只能先查询原请求或确认收起）。
  const desktopBlocked = desktopPending || !!desktopAction?.unknown;
  // 访达粘贴说明（⌘V / ⌘⌥V）只在服务端是 Mac 时给；别的系统没有这一步，只留剪辑软件的说明。
  const clipboardTips = (serverIsMac() ? '能否粘贴由剪辑软件决定。在访达中请用 ⌘V 粘贴（⌘⌥V 会把原文件移出素材库）；' : '能否粘贴由剪辑软件决定。') + '用 Premiere 时建议在 首选项 → 媒体 中关闭“导入时将 XMP ID 写入文件”。';
  const taskTone = !task ? '' : task.error || task.receipt?.status === 'unknown' || task.receipt?.status === 'duplicate' ? 'warn' : task.receipt?.status === 'failed' ? 'bad' : '';
  return <div className="pv-session" hidden={!active} ref={sessionRef}>
    <div className="pv-content" aria-hidden={modalOpen || undefined}>
      <div className="pv-bar">
        <div className="pv-bar-row">
          {!projectEmpty && <label className="pv-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="搜索视频" value={query} onChange={e => setQuery(e.target.value)} placeholder={folderId === 'all' ? '搜索全部视频' : '搜索当前目录'}/>
            <select aria-label="搜索范围" value={queryScope} onChange={e => setQueryScope(e.target.value as typeof queryScope)}><option value="all">名称和提示词</option><option value="name">只搜名称</option><option value="prompt">只搜提示词</option></select></label>}
          {!projectEmpty && <div className="pv-chips" role="group" aria-label="按采用状态筛选">
            {(['all', 'candidate', 'adopted'] as const).map(key => <button key={key} type="button" aria-pressed={(adoptionUnknown ? 'all' : adoptionFilter) === key} disabled={adoptionUnknown && key !== 'all'} title={adoptionUnknown && key !== 'all' ? '采用关系待确认' : undefined} onClick={() => setAdoptionFilter(key)}>{{all: '全部', candidate: '候选', adopted: '已采用'}[key]}<span>{key === 'all' ? videos.length : adoptionUnknown ? '—' : videos.filter(v => (key === 'adopted') === (v.adoptedShots?.length ?? 0) > 0).length}</span></button>)}
            {(attentionCount > 0 || attentionOnly) && <button type="button" className="pv-chip-attention" aria-pressed={attentionOnly} title="文件缺失、待核验、格式不支持或待升级" onClick={() => setAttentionOnly(on => !on)}>需处理<span>{attentionCount}</span></button>}
          </div>}
          <div className="pv-bar-actions">
            <button type="button" className="pv-primary" disabled={importDisabled} title={importUnavailable ? '另一个项目有一笔导入待结束；浏览和切换不受影响' : undefined} onClick={openImport}><Upload size={16}/>导入视频</button>
            {menuWrap('more', <Ellipsis size={18}/>, {label: '更多视频操作', className: 'pv-icon-button'}, <>
              <button type="button" role="menuitemcheckbox" aria-checked={view === 'prompts'} onClick={() => { setOpenMenu(''); setView(old => old === 'prompts' ? 'videos' : 'prompts'); }}><span>按参考提示词分组</span>{view === 'prompts' && <Check size={14}/>}</button>
              {menuItem(loading ? '正在刷新…' : '刷新视频资料', () => void refresh(), {disabled: loading})}
              {needsUpgrade && <><hr/>{menuItem('升级旧视频…', () => void previewUpgrade(), {disabled: upgradeBlocked, hint: legacyCount !== undefined ? `${legacyCount} 个待升级` : undefined})}</>}
            </>)}
          </div>
        </div>
        <nav className="pv-folder-bar" aria-label="视频文件夹（可把视频卡片拖到这里）">
          <button type="button" className="pv-folder-chip" aria-current={folderId === 'all' ? 'page' : undefined} title="聚合所有文件夹；文件状态在进入文件夹或打开视频时核验" onClick={() => navigateFolder('all')}><Layers size={14}/><span>全部视频</span></button>
          <button type="button" className={`pv-folder-chip${dropFolder === 'root' ? ' is-drop-target' : ''}`} aria-current={folderId === 'root' ? 'page' : undefined} onClick={() => navigateFolder('root')} {...folderDrop('root')}><FolderOpen size={14}/><span>项目根目录</span>{receivingId === 'root' && <small className="pv-receiving">接收中</small>}</button>
          {orderedFolders.map(({folder, depth}) => <button key={folder.id} type="button" className={`pv-folder-chip${dropFolder === folder.id ? ' is-drop-target' : ''}`} aria-current={folderId === folder.id ? 'page' : undefined} title={folderLabel(folder.id) || folder.name} onClick={() => navigateFolder(folder.id)} {...folderDrop(folder.id, folder.available)}>
            {depth ? <CornerDownRight size={13}/> : <FolderIcon size={14}/>}<span>{folder.name}</span>{(folder.role === 'final' || roles?.finalFolderId === folder.id) && <small title="成片保留文件夹，不能改名、移动或删除">保留</small>}{!folder.available && <small>不可用</small>}{receivingId === folder.id && <small className="pv-receiving">接收中</small>}</button>)}
          <button type="button" className={`pv-folder-chip pv-folder-reject${dropFolder === 'reject' ? ' is-drop-target' : ''}`} aria-current={folderId === 'reject' ? 'page' : undefined} title={roles?.rejectFolderId ? `废片收纳处：${rejectName || '需核对'}` : '还没有设置废片收纳处'} onClick={() => navigateFolder('reject')} {...folderDrop('reject')}><Archive size={14}/><span>废片</span><small>{roles?.rejectVideoCount ?? 0}</small>{rejectCheck && <small>需核对</small>}</button>
          <button type="button" className="pv-folder-chip pv-folder-new" disabled={locked || operationPending || !collection} onClick={() => setFolderAction({kind: 'create', parentId: folderTarget(folderId)})}><FolderPlus size={14}/><span>新建文件夹</span></button>
          {menuWrap('dir', <><span>当前目录</span><ChevronDown size={13}/></>, {className: 'pv-folder-chip', disabled: folderId === 'all' || folderId === 'reject', title: folderId === 'all' || folderId === 'reject' ? '这是聚合视图，不是一个具体目录' : `管理“${folderName}”`}, <>
            {!['all', 'root'].includes(folderId) && <>
              {menuItem('重命名文件夹…', () => setFolderAction({kind: 'rename-folder', folderId, label: folderName}), {disabled: dirDisabled || dirReserved})}
              {menuItem('移动文件夹…', () => setFolderAction({kind: 'move-folder', folderId, label: folderName}), {disabled: dirDisabled || dirReserved})}
              {currentFolder && deleteFolderItem(currentFolder)}
              {dirReserved && <p className="pv-menu-note">「成片」是这一集的保留文件夹，不能改名、移动或删除；里面的视频照常管理。</p>}
              {dirBlocked && <p className="pv-menu-note">该文件夹或其子目录正在接收视频，等原导入结束后再操作。</p>}
              <hr/>
            </>}
            {menuItem('刷新当前目录', () => void run('正在刷新当前目录…', async () => { await api('/folders/refresh', {folderId}, 'POST'); void refresh(); }), {disabled: locked || loading || folderId === 'all', hint: `重新认领${fm}中改过名的目录和文件`})}
          </>, 'left')}
        </nav>
      </div>
      <div className="pv-notices">
        {sending && <p className="pv-banner" role="status"><RefreshCw size={14} className="pv-spin"/>{sending}</p>}
        {error && <div className="pv-banner" data-tone="bad" role="alert"><AlertCircle size={15}/><span className="pv-banner-text">{error}</span><button type="button" className="pv-banner-close" aria-label="关闭错误提示" onClick={() => setError('')}><X size={14}/></button></div>}
        {migration && <div className="pv-banner" data-tone={migration.status === 'failed' ? 'bad' : 'warn'} role="status"><AlertTriangle size={15}/><span className="pv-banner-text">{migrationText(migration)}</span></div>}
        {notice && <p className="pv-banner" role="status"><Check size={15}/><span className="pv-banner-text">{notice}</span></p>}
        {task && !modalOpen && <div className="pv-banner pv-task-banner" data-tone={taskTone || undefined} role="status" aria-live="polite">
          <strong>{task.kind === 'upgrade' ? '旧视频升级' : task.kind === 'relink' ? '重新定位' : '视频导入'} · {task.receipt ? receiptLabel[task.receipt.status] : '提交结果待核对'}</strong>
          <span className="pv-banner-text">{task.kind === 'import' ? `固定保存到 ${projectName} / ${task.folderName}：${task.receipt?.finalName || task.receipt?.fileName || task.file?.name || '视频'} ` : ''}<code>{task.queryId || task.requestId}</code></span>
          {pending(task) && !task.error && <progress aria-label="后台任务处理中"/>}
          <button type="button" disabled={taskSending || querying || !task.queryId} onClick={() => void queryTask()}><RefreshCw size={13}/>{querying ? '正在核对…' : '查询原请求'}</button>
          {task.kind === 'import' && task.receipt?.status === 'waiting' && !task.uploadAttempted && <button type="button" disabled={taskSending || querying || !task.file} onClick={() => void queryTask()}>确认上传所选文件</button>}
          {task.kind === 'relink' && !task.queryId && <button type="button" disabled={loading || !!sending} onClick={() => void refresh()}>刷新视频资料核对</button>}
          {task.kind === 'import' && <button type="button" onClick={() => setImportOpen(true)}>{task.receipt?.status === 'duplicate' ? '选择处理方式' : '打开导入详情'}<ChevronRight size={13}/></button>}
          {task.kind === 'upgrade' && <button type="button" onClick={() => setUpgradeOpen(true)}>查看升级结果<ChevronRight size={13}/></button>}
          {terminal(task.receipt) && <button type="button" className="pv-banner-close" aria-label="收起任务提示" onClick={() => putTask(null)}><X size={13}/></button>}
        </div>}
        {desktopAction && !(revealConfirm && desktopAction.kind !== 'clipboard') && <div className="pv-banner pv-desktop-banner" data-tone={desktopAction.unknown || desktopReceipt?.status === 'partial' || desktopReceipt?.status === 'unknown' ? 'warn' : desktopAction.error || desktopReceipt?.status === 'failed' ? 'bad' : undefined} role="status" aria-live="polite">
          {desktopPending ? <><RefreshCw size={14} className="pv-spin"/><span className="pv-banner-text">{desktopAction.kind === 'clipboard' ? '正在核验并复制' : '正在核对'}所选 {desktopAction.ids.length} 个视频{desktopReceipt?.total ? `（${desktopReceipt.processed || 0} / ${desktopReceipt.total}）` : '…'}</span>{!!desktopReceipt?.total && <progress value={desktopReceipt.processed || 0} max={desktopReceipt.total}/>}</>
          : desktopAction.unknown ? <><AlertTriangle size={15}/><span className="pv-banner-text">{desktopAction.kind === 'clipboard' ? '复制' : words.reveal}结果待核对。{desktopAction.error || desktopReceipt?.error || ''} <code>{desktopAction.requestId}</code></span><button type="button" onClick={() => void desktop.query()}><RefreshCw size={13}/>查询原请求</button><button type="button" onClick={() => desktop.clear(true)}>已核对，收起</button></>
          : desktopAction.error ? <><AlertCircle size={15}/><span className="pv-banner-text">{desktopAction.code === 'CLIPBOARD_CHANGED' ? '剪贴板在核验期间被其他内容改变，没有覆盖。需要时请再点一次复制。' : desktopAction.error}</span><button type="button" className="pv-banner-close" aria-label="收起提示" onClick={() => desktop.clear()}><X size={13}/></button></>
          : desktopReceipt && <><Check size={15}/><span className="pv-banner-text">
              {desktopAction.kind === 'clipboard'
                ? desktopReceipt.code === 'CLIPBOARD_CHANGED' ? '剪贴板在核验期间被其他内容改变，没有覆盖。需要时请再点一次复制。'
                  : desktopReceipt.count ? `已将 ${desktopReceipt.count} 个视频文件复制到系统剪贴板。` : `没有复制：${desktopReceipt.error || '所选视频都不能复制'}。`
                : desktopAction.kind === 'reveal-preview' ? `已核对 ${desktopReceipt.eligible?.length ?? 0} 个文件，尚未${words.reveal}。`
                : revealDispatched(desktopReceipt) ? `已请求在${fm}显示 ${desktopReceipt.count ?? desktopReceipt.requested?.length ?? 0} 个文件${desktopReceipt.folderCount ? `（${desktopReceipt.folderCount} 个目录）` : ''}。` : `没有打开${fm}：所选文件都不能定位。`}
              {!!desktopReceipt.skipped?.length && ` 跳过 ${desktopReceipt.skipped.length} 个。`}
              {desktopAction.kind === 'clipboard' && !!desktopReceipt.copied?.some(item => item.managed === false) && ' 其中包含原位置的旧视频文件。'}</span>
              {desktopAction.kind === 'reveal-preview' && !!desktopReceipt.eligible?.length && !!desktopReceipt.previewToken && <button type="button" onClick={() => setRevealConfirm(true)}>继续确认…</button>}
              <button type="button" className="pv-banner-close" aria-label="收起提示" onClick={() => desktop.clear()}><X size={13}/></button>
              {(!!desktopReceipt.skipped?.length || desktopAction.kind === 'clipboard' && !!desktopReceipt.count) && <details className="pv-banner-details"><summary>{desktopReceipt.skipped?.length ? '查看跳过原因与说明' : '粘贴说明'}</summary>
                {!!desktopReceipt.skipped?.length && <ul>{skippedText(desktopReceipt.skipped).map(line => <li key={line}>{line}</li>)}</ul>}
                {desktopAction.kind === 'clipboard' && <p>{clipboardTips}</p>}</details>}</>}
        </div>}
        <ContentChangeBanner ctl={contentChange}/>
        <RejectBanner ctl={reject}/>
        {folderId === 'reject' && collection && <div className="pv-banner pv-reject-head" data-tone={rejectCheck ? 'warn' : undefined} role="status"><Archive size={15}/>
          <span className="pv-banner-text">{!roles?.rejectFolderId ? '还没有设置废片收纳处。可以在视频上选“标记为废片…”，或先指定一个文件夹作为收纳处。'
            : rejectCheck ? `收纳目录需核对：原收纳处找不到或不可用，没有用同名目录顶替。可以重新设置收纳处。`
            : `废片收纳处：${rejectName}（含子文件夹）· ${roles.rejectVideoCount} 个视频。“全部视频”默认不显示废片；移回后不会自动恢复原来的采用。`}</span>
          <button type="button" disabled={rejectBlocked || readOnly} onClick={openRejectRole}>{roles?.rejectFolderId ? '更改或取消收纳处…' : '设置收纳处…'}</button></div>}
        {!!collection && needsUpgrade && (legacyCount ?? 0) > 0 && !(task?.kind === 'upgrade' && unresolved) && <div className="pv-banner" data-tone="warn"><AlertTriangle size={15}/><span className="pv-banner-text">{legacyCount} 个旧视频还不是项目托管副本。升级前保留既有采用，但不能在分镜中新增绑定。</span><button type="button" disabled={upgradeBlocked} onClick={() => void previewUpgrade()}>核对并升级…</button></div>}
      </div>
      <div className={`pv-main${selected && draft || multi ? ' pv-has-detail' : ''}`}>
        {/* 外部视频文件拖到列表区任意位置即可导入（先核对再复制）；提示只在拖动时出现，平时不占一行。 */}
        <section className={`pv-library${dragging ? ' pv-dragging' : ''}`} aria-label="视频列表" tabIndex={-1} onKeyDown={libraryKeys} onPointerDown={marqueeStart}
          onDragOver={e => { if (!e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(VIDEO_DRAG_TYPE)) return; e.preventDefault(); if (!locked && !importUnavailable && !(task && !terminal(task.receipt))) { e.dataTransfer.dropEffect = 'copy'; setDragging(true); } else e.dataTransfer.dropEffect = 'none'; }}
          onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
          onDrop={e => { setDragging(false); if (!e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(VIDEO_DRAG_TYPE)) return; e.preventDefault(); if (!locked) acceptFiles(e.dataTransfer.files); }}>
          {!projectEmpty && <div className="pv-library-head"><span>{childFolderCount ? `${childFolderCount} 个文件夹 · ` : ''}{filtered.length} / {videos.length} 个视频{folderId === 'all' ? ' · 全部文件夹聚合，文件状态打开时核验' : ''}{loading && collection ? ' · 正在刷新…' : ''}</span><span className="pv-save-location" title={folderName}>导入到：<strong>{folderName}</strong></span></div>}
          {dragging && <div className="pv-drop-overlay" role="status"><Upload size={18}/><span>松开导入一个视频到“{folderName}”，会先核对再复制</span></div>}
          {!collection && loading && <p className="pv-empty">正在读取项目视频…</p>}
          {view === 'prompts' && childFolderCount > 0 && <div className="pv-cards pv-folder-cards" role="group" aria-label="当前层子文件夹">{folderCards}</div>}
          {projectEmpty && <div className="pv-cards"><button type="button" className="pv-card pv-card-empty" disabled={importDisabled} onClick={openImport}><Upload size={20} aria-hidden="true"/><strong>还没有生成视频</strong>{!importDisabled && <small>拖入视频或点击导入</small>}</button></div>}
          {!projectEmpty && groups.map(group => <section key={group.id} className="pv-group">
            {view === 'prompts' && <header><h2>{group.title}<small>{group.videos.length} 个视频</small></h2>{group.text && <details><summary>查看完整参考提示词</summary><pre>{group.text}</pre></details>}</header>}
            <div className="pv-cards" role="group" aria-label={view === 'videos' ? '当前目录的文件夹与视频' : group.title}>{view === 'videos' && folderCards}{group.videos.map(video => <div className="pv-card-entry" key={video.id}><button type="button" data-video-id={video.id} className={`pv-card${picked.includes(video.id) ? ' pv-selected' : ''}${multi && picked.includes(video.id) ? ' pv-multi' : ''}`} aria-pressed={picked.includes(video.id)} draggable={video.managed && !readOnly} onDragStart={e => startVideoDrag(e, video.id)} onDragEnd={() => setDropFolder('')} onClick={e => pickCard(e, video.id)} onDoubleClick={() => { anchorRef.current = video.id; applyPick([video.id]); setExpandedId(video.id); }}
              onContextMenu={e => { e.preventDefault(); if (!picked.includes(video.id)) { anchorRef.current = video.id; applyPick([video.id]); } openContext(e.clientX, e.clientY); }}
              onKeyDown={e => {
                if ((e.key === 'ContextMenu' || e.key === 'F10' && e.shiftKey)) { e.preventDefault(); if (!picked.includes(video.id)) { anchorRef.current = video.id; applyPick([video.id]); } const r = e.currentTarget.getBoundingClientRect(); openContext(r.left + 24, r.top + 24); return; }
                if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); if (!e.repeat) { anchorRef.current = video.id; applyPick([video.id]); setExpandedId(video.id); } } }} aria-haspopup="dialog" aria-keyshortcuts="Enter" title={`单击查看资料；${shortcut('mod')} 单击多选、${shortcut('shift')} 单击连选、空白处拖动框选；右键可复制或${words.reveal}；双击或按 Enter 查看原视频`}>
              <span className="pv-thumbnail">{(video.thumbnailUrl || video.thumbUrl) ? <img src={video.thumbnailUrl || video.thumbUrl} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }}/> : null}<Film size={30} aria-hidden="true"/>
                <span className={`pv-adoption-badge${video.adoptedShots?.length ? ' is-adopted' : ''}`}>{adoptionBadge(video.adoptedShots)}</span><span className="pv-duration">{duration(video.durationMs)}</span></span>
              <span className="pv-card-body"><strong title={video.name || video.fileName}>{shownName(video)}</strong>
                <small className="pv-card-prompt">{video.promptId ? prompts.find(p => p.id === video.promptId)?.title || '已关联参考提示词' : '无参考提示词'}</small>
                {(folderId === 'all' || folderId === 'reject') && <small className="pv-card-folder" title={cardFolder(video)}>{cardFolder(video)}</small>}
                {(showStatus(video) || !video.managed || draftDirty(video)) && <span className="pv-card-flags">{showStatus(video) && <span data-status={video.verification?.state === 'content_changed' ? 'missing' : video.status} title={statusLabel[video.status]}>{video.verification?.state === 'content_changed' ? '内容已变化' : statusShort[video.status]}</span>}{!video.managed && <span data-tone="warn">待升级</span>}{draftDirty(video) && <span data-tone="draft">草稿未保存</span>}</span>}</span>
            </button></div>)}</div>
          </section>)}
          {marquee && <div className="pv-marquee" aria-hidden="true" style={{left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h}}/>}
          {multi && <div className="pv-selection-bar" role="toolbar" aria-label="已选视频操作"><strong>已选 {picked.length} 个视频</strong>
            <button type="button" className="pv-primary" disabled={!!copyDisabledReason || desktopBlocked} title={copyDisabledReason || `复制到系统剪贴板（${shortcut('mod', 'C')}）`} onClick={() => copySelection(pickedOrdered)}><Copy size={14}/>复制</button>
            <button type="button" disabled={!!revealDisabledReason || desktopBlocked || locked} title={revealDisabledReason || `在${fm}中定位这些文件`} onClick={() => revealSelection(pickedOrdered)}><FolderOpen size={14}/>{words.reveal}</button>
            {folderId !== 'reject' && <button type="button" disabled={locked || readOnly || protectionBlocked} title={protectionHint ?? (operationPending ? moveBusyNote : '移动到项目内的其他文件夹，会先核对影响；拖动其中任一个也会带着整组一起拖')} onClick={() => moveVideosTo(pickedOrdered)}><FolderInput size={14}/>移动到…</button>}
            {folderId !== 'reject' && <button type="button" disabled={rejectBlocked} title={`移入废片收纳处（一次最多 ${MAX_REJECT} 个），会先核对影响`} onClick={() => markReject(pickedOrdered)}><Archive size={14}/>标记为废片</button>}
            <button type="button" onClick={() => applyPick([])}>取消选择</button>
            {(copyDisabledReason || revealDisabledReason) && <small>{copyDisabledReason || revealDisabledReason}</small>}</div>}
          {/* 当前目录没有视频、但上面已经摆着可进入的子文件夹卡片时，不再显示大空态（筛选无结果仍提示） */}
          {!loading && !projectEmpty && !filtered.length && !(!videos.length && visibleChildFolderCount > 0 && (view === 'prompts' || groups.length > 0)) && <div className="pv-empty"><Film size={32}/><h2>{videos.length ? '没有符合筛选条件的视频' : folderId === 'all' ? '本项目还没有生成视频' : '当前目录还没有视频'}</h2><p>{videos.length ? '调整搜索、采用状态或“需处理”筛选。' : childFolderCount ? '可进入上方子文件夹，或导入视频到当前目录。' : '导入一个生成结果，保存后即可在分镜中采用。'}</p></div>}
        </section>
        {multi && <aside className="pv-detail pv-detail-multi" aria-label="已选视频">
          <header className="pv-detail-head"><div className="pv-detail-title"><small>多选</small><h2>已选 {picked.length} 个视频</h2></div>
            <button type="button" className="pv-icon-button pv-ghost" aria-label="取消选择" onClick={() => applyPick([])}><X size={17}/></button></header>
          <div className="pv-detail-scroll">
            <dl className="pv-metadata">
              <div><dt>所在目录</dt><dd>{pickedFolders} 个</dd></div>
              <div><dt>已采用</dt><dd>{adoptionUnknown ? '待确认' : `${pickedVideos.filter(v => v.adoptedShots?.length).length} 个`}</dd></div>
              <div><dt>文件需处理</dt><dd>{pickedVideos.filter(v => ['missing', 'changed', 'untrusted'].includes(v.status)).length} 个（复制时会逐个核验，不能复制的会列出原因）</dd></div>
              <div><dt>旧视频</dt><dd>{pickedVideos.filter(v => !v.managed).length} 个（原位置文件，复制的是原文件）</dd></div>
            </dl>
            <ul className="pv-picked-list">{pickedVideos.slice(0, 12).map(v => <li key={v.id}><span title={v.name || v.fileName}>{shownName(v)}</span><small>{cardFolder(v)}</small></li>)}{pickedVideos.length > 12 && <li className="pv-muted">另外 {pickedVideos.length - 12} 个…</li>}</ul>
            <div className="pv-actions">
              <button type="button" className="pv-primary" disabled={!!copyDisabledReason || desktopBlocked} onClick={() => copySelection(pickedOrdered)}><Copy size={14}/>复制到剪贴板</button>
              <button type="button" disabled={!!revealDisabledReason || desktopBlocked || locked} onClick={() => revealSelection(pickedOrdered)}><FolderOpen size={14}/>{words.reveal}</button>
            </div>
            {(copyDisabledReason || revealDisabledReason) && <p className="pv-muted">{copyDisabledReason || revealDisabledReason}</p>}
            <p className="pv-muted">复制的是素材库里的原文件，不另外生成副本。{clipboardTips}</p>
          </div>
        </aside>}
        {selected && draft && <aside className="pv-detail" aria-label="视频详情">
          <header className="pv-detail-head"><div className="pv-detail-title"><small>视频详情</small><h2 title={selected.name || selected.fileName}>{selected.name || selected.fileName}</h2></div>
            {menuWrap('detail', <Ellipsis size={17}/>, {label: '视频操作', className: 'pv-icon-button pv-ghost'}, <>
              {menuItem('移动到…', () => { setExpandedId(''); setFolderAction({kind: 'move-video', sourceId: selected.id, label: selected.name}); }, {disabled: locked || operationPending || protectionBlocked || !selected.managed, hint: !selected.managed ? '升级后可移动' : operationPending ? '上一笔完成后可用' : '会先核对影响'})}
              {selected.inRejectArea
                ? menuItem('移回…', () => { setExpandedId(''); setFolderAction({kind: 'move-video', sourceId: selected.id, destinationFolderId: 'root', label: selected.name}); }, {disabled: rejectBlocked || !selected.managed, hint: '不会自动恢复采用'})
                : menuItem('标记为废片…', () => markReject([selected.id]), {disabled: rejectBlocked || !selected.managed, hint: protectionHint ?? (selected.adoptedShots?.length ? '会先确认解除采用' : '移入废片收纳处')})}
              {menuItem('复制到剪贴板', () => copySelection([selected.id]), {disabled: !!copyDisabledReason || desktopBlocked, hint: copyDisabledReason ? '不可用' : shortcut('mod', 'C')})}
              {['changed', 'untrusted'].includes(selected.status) && menuItem('处理内容变化…', () => openContentChange(selected), {disabled: locked || unresolved || protectionBlocked, hint: protectionHint})}
              {menuItem('重新定位…', () => openRelink(selected), {disabled: locked || unresolved})}
              <hr/>
              {menuItem('移除视频记录…', () => openContentChange(selected, 'remove'), {disabled: locked || unresolved || !collection || protectionBlocked, danger: true, hint: protectionHint})}
            </>)}
            <button type="button" className="pv-icon-button pv-ghost" aria-label="关闭详情" onClick={() => setSelectedId('')}><X size={17}/></button>
          </header>
          <div className="pv-detail-meta"><span className={`pv-pill${selected.adoptedShots?.length ? ' is-adopted' : ''}`}>{adoptionBadge(selected.adoptedShots)}</span><span className="pv-pill" data-status={selected.status}>{selected.verification?.metadataChanged && selected.status === 'available' ? '仅元数据变化，内容一致' : statusLabel[selected.status]}</span>{!selected.managed && <span className="pv-pill" data-tone="warn">旧视频 · 待升级</span>}
            <span className="pv-meta-actions"><button type="button" className="pv-view-button" disabled={locked} title={`在${fm}中定位这个文件，可直接拖进剪辑软件`} onClick={() => revealSelection([selected.id])}><FolderOpen size={13}/>{words.reveal}</button>
            <button type="button" className="pv-view-button" title="也可以双击卡片或按 Enter" onClick={() => setExpandedId(selected.id)}><Play size={13}/>查看原视频</button>
            <button type="button" className="pv-view-button" disabled={!deskReady(selected)} title="进入分镜导演台，对读这一镜当时的分镜和实发提示词" onClick={() => enterDesk(selected)}><Clapperboard size={13}/>分镜对照</button></span></div>
          <div className="pv-detail-scroll">
            {draft.expectedRevision !== selected.revision && <div className="pv-callout" data-tone="bad" role="alert"><strong>资料已被其他操作更新，草稿仍保留。</strong><span>请核对最新资料后重新编辑保存；当前草稿不能直接覆盖。</span><button type="button" onClick={() => discardDraft(selected.id)}>放弃草稿，使用当前资料</button></div>}
            {['missing', 'changed', 'untrusted'].includes(selected.status) && <div className="pv-callout" data-tone={selected.status === 'missing' ? 'bad' : 'warn'}><strong>{selected.status === 'missing' ? '原视频文件缺失' : selected.verification?.state === 'content_changed' ? '视频内容已发生变化' : '文件状态待核验'}</strong><span>{selected.status === 'missing' ? '指定同一内容文件的新位置，后台核验一致后复制回项目托管位置；原采用关系保持。' : selected.verification?.state === 'content_changed' ? '位置和名称没变，但画面或声音与登记时不同。可以预览当前内容，再决定继续使用还是不再使用；在你决定前，原采用关系保持。' : '文件状态与登记时不一致，需要核验后预览。这不一定代表内容改变，原采用关系保持。可以先核对并预览当前内容。'}</span>
              <span className="pv-callout-actions">{selected.status !== 'missing' && <button type="button" disabled={locked || unresolved || protectionBlocked} title={protectionHint} onClick={() => openContentChange(selected)}>处理内容变化…</button>}<button type="button" ref={relinkButton} disabled={locked || unresolved} onClick={() => openRelink(selected)}>重新定位…</button></span></div>}
            {selected.status === 'unsupported' && <div className="pv-callout" data-tone="warn"><span>浏览器不支持此视频格式（{selected.codec || '未知编码'}）的预览，{words.openFallback}。采用不受影响。</span></div>}
            {!selected.managed && <div className="pv-callout" data-tone="warn"><span>旧视频保留既有采用。建议先升级为项目托管副本，再右键选「对应到分镜镜头…」。</span>{needsUpgrade && <button type="button" disabled={upgradeBlocked} onClick={() => void previewUpgrade()}>核对并升级…</button>}</div>}
            <form id={formId} className="pv-detail-form" onSubmit={e => { e.preventDefault(); if (!locked) void saveVideo(selected, draft); }}>
              <fieldset disabled={locked}><legend className="pv-sr-only">编辑视频资料</legend>
                <PromptFields value={draft.prompt} prompts={prompts} disabled={locked} onChange={prompt => setEdits(old => ({ ...old, [selected.id]: { ...draft, prompt } }))}/>
                <div className="pv-basic-fields"><h3>视频资料</h3>
                <label className="pv-field">视频名称<input value={draft.title} required onChange={e => setEdits(old => ({ ...old, [selected.id]: { ...draft, title: e.target.value } }))}/></label>
                <label className="pv-field">备注（可选）<textarea value={draft.notes} rows={2} onChange={e => setEdits(old => ({ ...old, [selected.id]: { ...draft, notes: e.target.value } }))}/></label>
                </div>
              </fieldset>
            </form>
            <section className="pv-adoption"><h3>实际采用镜号</h3><p>{shotsLabel(selected.adoptedShots)}</p><button type="button" disabled={locked} onClick={onStoryboard}>前往分镜查看采用<ChevronRight size={14}/></button></section>
            <details className="pv-file-info"><summary>文件信息与路径</summary><dl className="pv-metadata"><div><dt>原文件名</dt><dd>{selected.fileName}</dd></div><div><dt>时长 / 编码</dt><dd>{duration(selected.durationMs)} · {selected.codec || '未知编码'}</dd></div><div><dt>文件大小</dt><dd>{bytes(selected.bytes)}</dd></div><div><dt>存放</dt><dd>{selected.managed ? '项目托管副本' : '旧视频 · 原位置'}</dd></div><div><dt>存放位置</dt><dd className="pv-path">{selected.path || '未提供路径'}</dd></div></dl></details>
          </div>
          <footer className={`pv-savebar${editChanged ? ' is-dirty' : ''}`}><span role="status">{draft.expectedRevision !== selected.revision ? '资料已更新，草稿不能直接保存' : editChanged ? '有未保存的修改（草稿按视频保留）' : '已保存'}</span>
            {editChanged && draft.expectedRevision === selected.revision && <button type="button" disabled={locked} onClick={() => discardDraft(selected.id)}>放弃草稿</button>}
            <button className="pv-primary" type="submit" form={formId} disabled={locked || !editChanged || !draft.title.trim() || !promptValid(draft.prompt, prompts) || draft.expectedRevision !== selected.revision}>保存资料</button></footer>
        </aside>}
      </div>
    </div>
    {openMenu === 'ctx' && ctxPos && (ctxPos.folder ? contextFolder : actionTargets.length > 0) && <div data-pv-menu-wrap="ctx" className="pv-context-host" style={{left: ctxPos.x, top: ctxPos.y}}>
      <div className="pv-menu pv-context-menu" role="menu" tabIndex={-1} aria-label={contextFolder ? '文件夹操作' : '视频操作'} data-pv-menu="ctx" onKeyDown={e => menuKeys(e, 'ctx')}>
        {contextFolder ? deleteFolderItem(contextFolder, ctxPos.folder?.trigger) : <>
        {menuItem(`复制 ${actionTargets.length} 个视频文件`, () => copySelection(actionTargets), {disabled: !!copyDisabledReason || desktopBlocked, hint: copyDisabledReason ? '不可用' : shortcut('mod', 'C')})}
        {menuItem(actionTargets.length > 1 ? `${words.reveal} ${actionTargets.length} 个` : words.reveal, () => revealSelection(actionTargets), {disabled: !!revealDisabledReason || desktopBlocked || locked})}
        {actionTargets.length === 1 && <>
          <hr/>
          {menuItem('查看原视频', () => setExpandedId(actionTargets[0]))}
          {(() => { const v = videos.find(x => x.id === actionTargets[0]); return v && menuItem('分镜对照', () => enterDesk(v), {disabled: !deskReady(v), hint: deskReady(v) ? '对读当时的分镜和提示词' : '文件需先核对'}); })()}
          {menuItem('对应到分镜镜头…', () => setBindingVideoId(actionTargets[0]), {disabled: locked || protectionBlocked, hint: protectionHint})}
          {menuItem('移动到…', () => { const v = videos.find(x => x.id === actionTargets[0]); if (v) setFolderAction({kind: 'move-video', sourceId: v.id, label: v.name}); }, {disabled: locked || operationPending || protectionBlocked || !videos.find(x => x.id === actionTargets[0])?.managed, hint: operationPending ? '上一笔完成后可用' : undefined})}
          {videos.find(x => x.id === actionTargets[0])?.inRejectArea && menuItem('移回…', () => { const v = videos.find(x => x.id === actionTargets[0]); if (v) setFolderAction({kind: 'move-video', sourceId: v.id, destinationFolderId: 'root', label: v.name}); }, {disabled: rejectBlocked, hint: '不会自动恢复采用'})}
        </>}
        {actionTargets.length > 1 && actionTargets.some(id => !videos.find(v => v.id === id)?.inRejectArea) && <><hr/>{menuItem(`移动 ${actionTargets.length} 个到…`, () => moveVideosTo(actionTargets), {disabled: locked || readOnly, hint: operationPending ? '上一笔完成后可用' : undefined})}</>}
        {actionTargets.some(id => !videos.find(v => v.id === id)?.inRejectArea) && <><hr/>{menuItem(actionTargets.length > 1 ? `标记 ${actionTargets.length} 个为废片…` : '标记为废片…', () => markReject(actionTargets), {disabled: rejectBlocked, hint: '会先核对影响'})}</>}
        {(copyDisabledReason || revealDisabledReason) && <p className="pv-menu-note">{copyDisabledReason || revealDisabledReason}</p>}
        </>}
      </div>
    </div>}
    {expandedVideo && !desk && <MediaViewer label="项目原视频预览" initialTime={previewStart?.videoId === expandedVideo.id ? previewStart.time : initialPosition(expandedVideo)} onPosition={seconds => rememberPosition(expandedVideo, seconds)}
      autoPlay={previewStart?.videoId === expandedVideo.id ? previewStart.playing : true} videoRef={previewVideo} onKey={e => previewMark(e, expandedVideo)}
      headerActions={<button type="button" className="pv-desk-entry" disabled={!deskReady(expandedVideo)} title="进入分镜导演台：沿用当前画面、播放状态和打点" onClick={() => enterDesk(expandedVideo)}><Clapperboard size={16}/>分镜对照</button>}
      footerExtra={(() => { const list = reviewMarks.view(markPlace(expandedVideo, null)).current; return <span className="pv-review-marks" role="status" aria-live="polite">按 M 打点，播放不停{list.length ? <>；已打 <strong>{list.length}</strong> 处，最近 {formatTime(list[list.length - 1].time)}（只存本机、未保存，关闭标签页会丢失）</> : null}</span>; })()}
      target={{
      key: [projectId, expandedVideo.id, expandedVideo.revision, expandedVideo.status, expandedVideo.supported].join(':'),
      name: expandedVideo.name || expandedVideo.fileName, kind: 'video', src: expandedVideo.mediaUrl, poster: expandedVideo.thumbnailUrl,
      reason: expandedVideo.status === 'changed' ? '视频内容或文件属性与登记时不同，需核验后预览；原采用关系保持。'
        : expandedVideo.status === 'missing' ? '原视频文件缺失，请返回详情重新定位同内容文件。'
        : expandedVideo.status === 'untrusted' ? '原视频身份待核验，请返回详情重新定位，已有采用关系不会自动改变。'
        : expandedVideo.status === 'unchecked' ? undefined
        : expandedVideo.status === 'unsupported' || !expandedVideo.supported ? '浏览器不支持此视频格式，请返回详情核对格式信息。'
        : expandedVideo.status !== 'available' ? '原视频当前不可用，请返回详情核对。' : undefined,
    }} onClose={() => { setExpandedId(''); setPreviewStart(null); }} repairLabel="返回详情重新定位" onRepair={() => { requestAnimationFrame(() => relinkButton.current?.focus()); }}/>}
    {desk && active && <DirectorDesk key={desk.video.id} video={{...desk.video, name: desk.video.name || desk.video.fileName}} api={deskApi} initial={desk.initial}
      onSaved={reviewMarks.removeSaved} marksFor={contentVersionId => reviewMarks.view(markPlace(desk.video, contentVersionId))} storageError={reviewMarks.storageError}
      onMark={evidence => reviewMarks.addMark({...markPlace(desk.video, evidence.contentVersionId), ...evidence})}
      onPosition={deskMoved} onClose={leaveDesk}/>}
    {bindingVideo && <ShotBindingDialog key={bindingVideo.id} video={bindingVideo} projectId={projectId} projects={projects} api={bindingApi} onSaved={() => void refresh(bindingVideo.id)} onClose={() => setBindingVideoId('')}/>}
    <input className="pv-sr-only" ref={fileInput} type="file" tabIndex={-1} accept="video/*,.mkv,.m2ts,.mts" onChange={e => { if (e.target.files?.length) acceptFiles(e.target.files); e.target.value = ''; }}/>
    {active && importOpen && <Modal title={duplicate ? '目标文件夹有同名视频' : importConfirm ? '确认导入视频' : '导入视频'} locked={false} onClose={() => { setImportOpen(false); setImportConfirm(false); }}>
      <p className="pv-notice">固定归属项目：<strong>{projectName}</strong> / <strong>{importTask?.folderName || folderName}</strong>。复制原文件到项目托管位置，原文件保留。</p>
      {error && <p className="pv-error" role="alert">{error}</p>}
      {importTask && taskPanel(importTask)}
      {duplicate ? <>
        <p>目标文件夹有同名文件。请选择覆盖、递增重命名保留双方，或取消导入；相同内容可以另存为独立副本。</p>
        <label className="pv-field">同名目标视频<select aria-label="同名目标视频" value={candidate?.id || ''} disabled={taskSending || querying} onChange={e => {setCandidateId(e.target.value); setOverwriteConfirmed(false);}}>{candidates.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        {candidate && <><Player key={candidate.id} name={candidate.name} mediaUrl={candidate.mediaUrl}/><h3>覆盖将解除的精确镜号</h3><p>{shotsLabel(candidate.adoptedShots || [])}</p><p className="pv-muted">如果目标视频已用在外部剪辑工程里，覆盖后那边会看到新内容或失去链接。</p><label className="pv-check"><input type="checkbox" checked={overwriteConfirmed} disabled={taskSending || querying} onChange={e => setOverwriteConfirmed(e.target.checked)}/>我已核对目标及上述镜号，确认覆盖并解除目标采用</label></>}
        <ModalActions><button type="button" disabled={readOnly || taskSending || querying || !!importTask?.error} onClick={() => void resolveDuplicate('cancel')}>取消本次导入，保留输入</button><button type="button" disabled={readOnly || taskSending || querying || !!importTask?.error} onClick={() => void resolveDuplicate('rename')}>保留双方，递增重命名</button><button type="button" className="pv-danger" disabled={readOnly || taskSending || querying || !!importTask?.error || !candidate || !overwriteConfirmed || protectionBlocked} title={protectionHint} onClick={() => void resolveDuplicate('overwrite')}>确认覆盖同名目标</button></ModalActions>

      </> : <>
        <div className="pv-import-file"><Film size={24}/><div><strong>{file?.name || '尚未选择视频'}</strong><p>{file ? bytes(file.size) : '一次导入一个视频文件'}</p></div><button type="button" disabled={importFrozen} onClick={() => fileInput.current?.click()}>{file ? '更换文件' : '选择文件'}</button></div>
        <form onSubmit={e => { e.preventDefault(); if (importConfirm) void startImport(); else if (file && promptValid(importPrompt, prompts)) setImportConfirm(true); }}>
          <fieldset disabled={importFrozen || importConfirm}><legend className="pv-sr-only">导入资料</legend>
            <label className="pv-field">视频名称（可选）<input value={title} onChange={e => setTitle(e.target.value)} placeholder="留空使用文件名"/></label>
            <label className="pv-field">备注（可选）<textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)}/></label>
            <PromptFields value={importPrompt} prompts={prompts} disabled={importFrozen || importConfirm} onChange={setImportPrompt}/>
          </fieldset>
          {importConfirm && !importTask && <p className="pv-notice">确认将“{file?.name}”复制并保存到“{projectName}”？视频记录立即持久保存，稍后可选择是否在分镜中采用。</p>}
          {!importTask && <ModalActions><button type="button" disabled={locked} onClick={() => { setImportOpen(false); setImportConfirm(false); }}>取消</button>{importConfirm && <button type="button" disabled={locked} onClick={() => setImportConfirm(false)}>返回修改</button>}<button type="submit" className="pv-primary" disabled={locked || taskSending || importUnavailable || !file || !promptValid(importPrompt, prompts)}>{importConfirm ? '确认复制并导入' : '下一步，核对导入'}</button></ModalActions>}
        </form>
        {importTask && terminal(importTask.receipt) && <ModalActions><button type="button" disabled={locked} onClick={() => { setImportOpen(false); setImportConfirm(false); }}>返回视频列表</button><button type="button" className="pv-primary" disabled={locked} onClick={() => { putTask(null); setFile(null); setTitle(''); setNotes(''); setImportPrompt(noPrompt()); setImportConfirm(false); }}>开始另一笔导入</button></ModalActions>}
      </>}
    </Modal>}
    {active && upgradeOpen && <Modal title="旧视频升级" locked={false} onClose={() => setUpgradeOpen(false)}>
      <p className="pv-notice">项目：<strong>{projectName}</strong>。{upgrade && !upgrade.items.length ? '无需复制文件，确认后完成本次升级检查。' : '升级会复制旧视频至本项目托管位置，保留原文件与既有采用关系。'}</p>
      {error && <p className="pv-error" role="alert">{error}</p>}
      {task?.kind === 'upgrade' ? taskPanel(task) : <>
        {!upgrade ? <p>{sending ? '正在读取预览…' : '未取得升级预览。'}{!sending && <button type="button" onClick={() => void previewUpgrade()}>重新读取预览</button>}</p> : <>
          <dl className="pv-metadata"><div><dt>需复制</dt><dd>{bytes(upgrade.bytes)}</dd></div><div><dt>可用空间</dt><dd>{upgrade.freeBytes === null ? '暂时无法读取，提交时由后台检查' : bytes(upgrade.freeBytes)}</dd></div></dl>
          {upgrade.freeBytes !== null && upgrade.freeBytes < upgrade.bytes && <p className="pv-error">可用空间不足，无法开始升级。</p>}
          <ul className="pv-upgrade-items">{upgrade.items.map(item => <li key={item.id}><strong>{item.name}</strong><p className="pv-path">{item.path}</p><p>{bytes(item.bytes)} · {statusLabel[item.status as ProjectVideo['status']] || item.status}</p>{item.requiresRelink && <p className="pv-error">缺少读取授权：请先在这个视频的详情里「重新定位」。升级不会自动取得授权，其余视频照常升级。</p>}<p>采用镜号：{shotsLabel(item.adoptedShots)}</p></li>)}</ul>
          {!upgrade.items.length && <p className="pv-muted">本项目无需复制旧视频。确认完成后，将停用升级入口。</p>}
          <ModalActions><button type="button" onClick={() => setUpgradeOpen(false)}>取消</button><button type="button" className="pv-primary" disabled={locked || upgrade.freeBytes !== null && upgrade.freeBytes < upgrade.bytes || !!task && !terminal(task.receipt)} onClick={() => void startUpgrade()}>{upgrade.items.length ? '确认一次，后台复制升级' : '确认完成并停用升级入口'}</button></ModalActions>
        </>}
      </>}
      {task?.kind === 'upgrade' && terminal(task.receipt) && <ModalActions><button type="button" onClick={() => setUpgradeOpen(false)}>返回视频列表</button>{needsUpgrade && <button type="button" className="pv-primary" onClick={() => { putTask(null); void previewUpgrade(); }}>重新核对剩余旧视频</button>}</ModalActions>}
    </Modal>}
    {active && revealConfirm && <Modal title={`${words.reveal}所选视频`} locked={false} onClose={() => { const a = desktopAction; if (a?.kind === 'reveal-preview' && !actionPending(a) && !a.unknown) desktop.clear(); setRevealConfirm(false); }}>
      {(() => {
        const a = desktopAction, r = desktopReceipt;
        if (!a) return <p className="pv-muted">没有进行中的核对。</p>;
        if (actionPending(a)) return <div className="pv-task" role="status"><strong>{a.kind === 'reveal' ? `正在请求${fm}显示…` : `正在核对所选 ${a.ids.length} 个视频…`}</strong>{!!r?.total && <progress value={r.processed || 0} max={r.total}/>}<p className="pv-muted">关闭窗口不会取消，结果会显示在页面顶部。</p></div>;
        if (a.unknown) return <div className="pv-task" role="status"><strong>结果待核对</strong><p>{a.error || r?.error}</p><code>{a.requestId}</code><ModalActions><button type="button" onClick={() => { desktop.clear(true); setRevealConfirm(false); }}>已核对，关闭</button><button type="button" className="pv-primary" onClick={() => void desktop.query()}>查询原请求</button></ModalActions></div>;
        if (a.error) return <><p className="pv-error" role="alert">{a.code === 'PREVIEW_STALE' ? `所选文件在核对之后发生了变化，没有打开${fm}。请重新核对。` : a.error}</p>
          <ModalActions><button type="button" onClick={() => { desktop.clear(); setRevealConfirm(false); }}>关闭</button>{a.kind === 'reveal' || a.code === 'PREVIEW_STALE' ? <button type="button" className="pv-primary" onClick={() => { const ids = a.ids; desktop.clear(); void desktop.start('reveal-preview', ids); }}>重新核对</button> : null}</ModalActions></>;
        if (a.kind === 'reveal-preview' && r) {
          const eligible = r.eligible || [];
          return <>
            {eligible.length ? <p>将在 <strong>{r.folderCount ?? r.folders?.length ?? 1}</strong> 个目录中定位 <strong>{eligible.length}</strong> 个文件。</p> : <p className="pv-error">所选视频都不能{words.reveal}。</p>}
            {!!r.folders?.length && <ul className="pv-picked-list">{r.folders.map(f => <li key={f.key}><span>{f.label}</span><small>{f.count} 个</small></li>)}</ul>}
            {!!r.skipped?.length && <details open><summary>跳过 {r.skipped.length} 个</summary><ul>{skippedText(r.skipped).map(line => <li key={line}>{line}</li>)}</ul></details>}
            <p className="pv-muted">{fm}会尽量在这些目录中选中文件；能否打开新窗口由{fm}决定。</p>
            <ModalActions><button type="button" onClick={() => { desktop.clear(); setRevealConfirm(false); }}>取消</button>
              <button type="button" className="pv-primary" disabled={!eligible.length || !r.previewToken} onClick={() => { const ids = a.ids, token = r.previewToken; desktop.clear(); void desktop.start('reveal', ids, {previewToken: token}); }}><FolderOpen size={15}/>在{fm}中定位 {eligible.length} 个文件</button></ModalActions>
          </>;
        }
        if (a.kind === 'reveal' && r) return <>{revealDispatched(r) ? <p>已请求在{fm}显示 {r.count ?? r.requested?.length ?? 0} 个文件{r.folderCount ? `（${r.folderCount} 个目录）` : ''}。</p> : <p className="pv-error" role="alert">没有打开{fm}：所选文件都不能定位。</p>}{!!r.skipped?.length && <details><summary>跳过 {r.skipped.length} 个</summary><ul>{skippedText(r.skipped).map(line => <li key={line}>{line}</li>)}</ul></details>}
          <ModalActions><button type="button" className="pv-primary" onClick={() => { desktop.clear(); setRevealConfirm(false); }}>完成</button></ModalActions></>;
        return null;
      })()}
    </Modal>}
    {active && contentChange.video && contentChange.visible && <ContentChangeDialog ctl={contentChange} writeBlocked={locked || protectionBlocked} onStoryboard={onStoryboard}/>}
    {active && reject.mode && reject.visible && <RejectDialog ctl={reject} allFolders={folders}/>}
    <FolderOperations action={folderAction} active={active} folders={folders} projectId={projectId} request={request} canTrash={!!collection?.canTrash} readOnly={readOnly} folderBlocked={folderBlocked} excludeTargets={rejectSet} onClose={() => setFolderAction(null)} onComplete={receipt => {if (receipt?.status === 'ready' && folderAction?.kind === 'delete-folder' && folderAction.folderId === folderRef.current) navigateFolder('root'); else { if (receipt?.status === 'ready' && folderAction?.kind === 'move-videos') applyPick([]); void refresh(); }}} onPending={setOperationPending}
      rolesRevision={roles?.revision} onOpenFolder={id => navigateFolder(id)}/>
    {active && confirmation && <Modal title="重新定位视频" locked={locked} onClose={() => setConfirmation(null)}>
      <p>项目：<strong>{projectName}</strong> · {confirmation.video.name}</p>
      {error && <p className="pv-error" role="alert">{error}</p>}
      <p className="pv-notice">明确指定同一内容文件的新位置。后台核验内容一致后复制到项目托管位置，保留既有绑定与新位置的原文件。</p>
      <p className="pv-path">记录位置：{confirmation.video.path}</p>
      <label className="pv-field">同内容视频文件的绝对路径<input value={confirmation.path} disabled={locked || task?.kind === 'relink' && unresolved} placeholder="粘贴文件的完整路径" onChange={e => setConfirmation({ ...confirmation, path: e.target.value })}/></label>
      {task?.kind === 'relink' && taskPanel(task)}
      <ModalActions><button type="button" disabled={locked} onClick={() => setConfirmation(null)}>取消</button><button type="button" className="pv-primary" disabled={locked || !hasPastedPath(confirmation.path) || task?.kind === 'relink' && unresolved} onClick={() => void confirmRelink()}>确认核验并复制</button></ModalActions>
    </Modal>}
  </div>;
}

export default ProjectVideoWorkspace;
