import {previousSection, sectionHash} from "./section-route";
import {forgetReload, loadReload, offset, pageNo, recovered, takePosition, stringIds, textId, useCapture, useTabReload} from './reload-position';
import {UpdreamTaskEntry} from './updream/UpdreamTaskEntry';
import {NoticesEntry} from './notices/NoticesEntry';
import {confirmStoryboardLeave, hasStoryboardLeaveGuard} from './storyboard/leave-guard';
import {GlobalErrorBoundary, GlobalFeedback, useFeedbackToast} from './global-feedback';
import { ComicReader } from "./comics/ComicReader";
import { Users, ListMusic, ScrollText, BookOpen } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { KeywordSearch, KeywordTokens, type SearchMode } from "./KeywordSearch";
import {
  Aperture,
  Clapperboard,
  Library,
  Pencil,
  RotateCcw,
  Power,
  Image,
  Film,
  AudioLines,
  Music2,
  Star,
  CircleHelp,
  HardDrive,
  Search,
  FolderPlus,
  FolderKanban,
  FolderOpen,
  RefreshCw,
  List,
  Grid2X2,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Download,
  FilePenLine,
  Layers,
  FolderInput,
  Trash2,
  Tag,
  Check,
  History,
  Undo2,
  Settings,
  Copy,
  ExternalLink,
  Volume2,
  CircleAlert,
  LoaderCircle,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  PanelRightClose,
  SlidersHorizontal,
  MoreHorizontal,
  Database,
  ListPlus,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import "./style.css";
import {useLibraryStats} from "./useLibraryStats";
import {hostReads,hostBusyMessage} from "./host-read";
import {BackgroundReadStatus} from "./BackgroundReadStatus";
import "./themes.css";
import "./library-workspace.css";
import { applyTheme, readTheme } from "./theme";
import type { ThemeId } from "./theme-list";
import { AuditionControls } from "./AuditionControls";
import { TagRuleFilter, emptyTagRules, type TagRules } from "./TagRuleFilter";
import { clearTagFacetCache, loadTagFacets } from "./tag-facet-cache";
import { DuplicateAudioManager } from "./DuplicateAudioManager";
import { QuickCategoryDialog } from "./QuickCategoryDialog";
import { TagManager } from "./TagManager";
import { OpenAISettings } from "./OpenAISettings";
import { CloudConnectionSettings } from "./CloudConnectionSettings";
import { AccountEntry, CloudLoginPage } from "./CloudAccount";
import { CloudWorkspace } from "./CloudWorkspace";
import { CloudUploadTaskCenter } from "./CloudUploadTaskCenter";
import type { RetryQualification } from "./cloud-upload-task-client";
import { useCloudAuth } from "./cloud-auth";
import { MusicAnalysisPanel } from "./MusicAnalysisPanel";
import { AssetEditDialog } from "./AssetEditDialog";
import { CategoryFilter } from "./CategoryFilter";
import { CategoryPairFields } from "./CategoryPairFields";
import { AssetCategoryDialog } from "./AssetCategoryDialog";
import { AssetActions } from "./AssetActions";
import {MediaViewer, assetMediaView, mediaDoubleClick} from './MediaViewer';
import { QuickTagDialog } from "./QuickTagDialog";
import { MissingCleanupDialog, type CleanupResult } from "./MissingCleanupDialog";
import { readMergePairs } from "./AssetMergeDialog";
import { OfflineRepairDialog } from "./OfflineRepairDialog";
import { ProjectHistory } from "./ProjectManager";
import { AgentShare } from "./AgentShare";
import { ProjectUsage } from "./ProjectUsage";
import { ProjectFolders, type FolderPage } from "./series/ProjectFolders";
import { ProjectPathBar } from "./series/ProjectPathBar";
import type { GroupedProject, Series } from "./series/model";
import { NavigationSettings } from "./NavigationSettings";
import { ToolbarPopover } from "./ToolbarPopover";
import { FolderBrowser } from "./FolderBrowser";
import { MoveDestinationPicker } from "./MoveDestinationPicker";
import { readRefreshSeconds, REFRESH_STORAGE_KEY } from "./refresh-preferences";
import { displayDirectoryOptions, type DirectoryOption } from "./directory-labels";
import { MetadataBatchHistory } from "./MetadataBatchHistory";
import { SeriesAssetList, type AssetSeries } from "./SeriesAssetList";
import { PaginationControls } from "./PaginationControls";
import type {GenerationFocus,GenerationTask} from './storyboard/generation-types';
import {ProjectVideoWorkspace} from "./project-videos/ProjectVideoWorkspace";
import {prefixForProject} from "./project-videos/display-name.mjs";
import {ProjectMusicWorkspace} from "./project-music/ProjectMusicWorkspace";
import {ScriptAreaWorkspace} from "./script-area/ScriptAreaWorkspace";
import {TrialPage,isTrialHash} from "./script-area/TrialPage";
import {FileIntakeWindow,FileTaskEntry} from "./file-intake";
import { StoryboardWorkspace } from "./StoryboardWorkspace";
import { PromptTemplateWorkspace,type PromptWorkspaceHandle } from "./PromptTemplateWorkspace";
import {CodexTaskEntry,useCodexTasks} from './CodexTaskDrawer';
import {ConciergeWorkspace} from './concierge';
import type {CodexTask} from './codex-task-types';
import { ProjectAssetWorkspace, type SeasonSettingsFocus } from "./ProjectAssetWorkspace";
import { readStoryboardAppearance, storyboardAppearanceKey } from "./storyboard/preferences";
import type {ShotFocus} from "./storyboard/shot-navigation";
import { deskSearch, readDeskSearch } from "./director-desk/frame-model.mjs";
import { initialView, libraryRoute, viewPaths, readMemory, memoryKey, readGroups, groupDefaults, navigationGroupsKey, readLayouts, defaultLayout, readSearchPreferences, readVolume, saveStored, removeStored } from "./browser-preferences";
import { clearProjectLocations, emptyProjectLocation, readProjectLocation, recentProjectLimit, saveProjectLocation } from "./browser-preferences";
import { usePaperTrial } from "./paper/trial";
import { BackgroundTasks, type TaskSummary } from "./paper/BackgroundTasks";
import { RowThumb } from "./paper/RowThumb";
import "./paper/paper.css";
import { hasPastedPath, pastedPath, setServerPlatform, usePlatformWords } from "./platform-words";

const navigationGroups = [
  { id: "find", label: "素材查找", icon: Search, items: ["all", "photo", "video", "sfx", "music", "favorites"] },
  { id: "design", label: "项目设计和管理", icon: FolderKanban, items: ["projects", "projectUsage", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "storyboard", "comic", "promptTemplates"] },
  { id: "manage", label: "素材管理", icon: FolderOpen, items: ["categoryManagement", "tagManagement", "duplicates", "review", "offline", "missing"] },
];
/** 「新样子（试用）」里一次只开一组的两组，以及各自的名字（剪辑时用素材，做漫剧时用项目）。 */
const paperGroupLabels: Record<string, string> = { find: "素材", design: "项目" };
/** 试用里“项目”组的第一项叫“全部项目”：和“全部素材”对齐，也不和组名“项目”重名。 */
const paperItemLabels: Record<string, string> = { projects: "全部项目" };
const paperGroupOf = (view: string) => navigationGroups.find(group => group.id in paperGroupLabels && group.items.includes(view))?.id ?? null;

export type Asset = {
  id: string;
  name: string;
  path: string;
  root_id: string;
  ext: string;
  kind: string;
  size: number;
  mtime: number;
  created_ms: number | null;
  captured_ms: number | null;
  capture_source: string;
  capture_status: string;
  capture_error: string;
  category: string;
  sub: string;
  basis: string;
  review: number;
  confirmed: number;
  tags: string[];
  note: string;
  favorite: number;
  reveal_count: number;
  file_status: string;
  file_checked_ms: number;
  file_check_reason: string;
  online: number;
  trashed: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  probe: string;
  error: string;
};
type MysqlState = {
  config: {
    host: string;
    port: number;
    database: string;
    user: string;
    hasPassword: boolean;
  };
  status: string;
  lastSync: string | null;
  counts: { roots: number; assets: number; operations: number } | null;
  error: string;
  mode: "mysql" | "sqlite";
  configuredMode: "mysql" | "sqlite";
  restartRequired: boolean;
};
type Root = {
  id: string;
  name: string;
  path: string;
  kind: string;
  online: number;
  /** 仅注销：不再扫描/监听/参与导航，但记录与素材属性都保留、可恢复 */
  retired?: number;
  revision?: number;
  reconciled_ms?: number | null;
  managed_added_ms?: number | null;
  management_order?: number;
};
type RelocateResult = {
  needsConfirm?: boolean;
  warnings?: string[];
  matchRatio?: number;
  matched?: number;
  total?: number;
  newPath?: string;
  ok?: boolean;
  rolledBack?: boolean;
  report?: { moved: number; renamed: number; adopted: number; added: number; missing: number; conflicts: number };
};
type Stats = {
  total: number;
  kinds: { kind: string; n: number }[];
  favorites: number;
  review: number;
  offline: number;
  missing: number;
  categories: DirectoryOption[];
  formats: string[];
};
type Job = {
  type?: string;
  id: string;
  rootId: string;
  status: string;
  label: string;
  count: number;
  errors: string[];
};
type Operation = {
  id: string;
  asset_id: string;
  action: string;
  source: string;
  target: string;
  status: string;
  error: string;
  created_at: string;
  undone: number;
};
type Plan = {
  id: string;
  name?: string;
  source?: string;
  target?: string;
  ok: boolean;
  error?: string;
  warning?: string;
  duplicateTagsRemoved?: number;
};
type Modal =
  | "folders"
  | "history"
  | "settings"
  | "rename"
  | "move"
  | "trash"
  | "tags"
  | "zoom"
  | null;
let token = "";
type LocalSession = { token: string; app: string; instanceId: string; trashAvailable: boolean; folderPickerAvailable?: boolean };
let localSession: LocalSession | null = null;
let sessionEstablishing: Promise<LocalSession> | null = null;
let libraryIdentityChanged = false;
function libraryIdentityError() {
  if (!libraryIdentityChanged) {
    libraryIdentityChanged = true;
    window.dispatchEvent(new Event('shiguang-library-identity-changed'));
  }
  return Object.assign(Error('素材库实例已变化，请刷新页面并核对当前素材库后继续'), { code: 'LOCAL_INSTANCE_CHANGED', status: 409 });
}
async function establishLocalSession(force = false): Promise<LocalSession> {
  if (sessionEstablishing) return sessionEstablishing;
  if (!force && localSession && token) return localSession;
  sessionEstablishing = (async () => {
    const response = await hostReads.fetch('/api/session', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error('无法建立本机会话，请检查素材管理器服务后重试');
    const next = await response.json() as LocalSession;
    if (next.app !== 'shiguang-local-media' || typeof next.token !== 'string' || !next.token || typeof next.instanceId !== 'string') throw Error('本机服务身份无法确认，请检查地址后刷新页面');
    if (localSession && next.instanceId !== localSession.instanceId) throw libraryIdentityError();
    localSession = next; token = next.token; setServerPlatform((next as { platform?: unknown }).platform); return next;
  })();
  try { return await sessionEstablishing; }
  finally { sessionEstablishing = null; }
}
async function readLibraryIdentity(){return(await establishLocalSession(true)).instanceId;}
async function api<T = unknown>(url: string, body?: unknown, method?: string, options?: { signal?: AbortSignal; reviewUploadId?: string }): Promise<T> {
  const verb = (method || (body ? 'POST' : 'GET')).toUpperCase();
  if (url === '/session' && verb === 'GET') return await establishLocalSession() as T;
  const projectRequest = /^\/(?:projects|project-series|project-scripts|comics|director-review)(?:[/?]|$)/.test(url);
  if (projectRequest && libraryIdentityChanged) throw libraryIdentityError();
  const expectedInstance = (await establishLocalSession()).instanceId;
  const assertCurrent = async () => {
    if (await readLibraryIdentity() !== expectedInstance) throw libraryIdentityError();
  };
  const perform = async (recovered = false): Promise<T> => {
    const sentToken = token, headers: Record<string, string> = {};
    // FormData: leave Content-Type unset so the browser writes the multipart boundary itself.
    const binary = body instanceof Blob, form = body instanceof FormData;
    if (body && !form) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
    if (options?.reviewUploadId && binary && verb==='PUT' && url.startsWith('/director-review/projects/'))
      headers['X-Review-Upload-Id'] = options.reviewUploadId;
    if (verb !== 'GET') headers['X-Local-Token'] = sentToken;
    if (projectRequest) {
      if (libraryIdentityChanged) throw libraryIdentityError();
      headers['X-Shiguang-Library-Id'] = expectedInstance;
    }
    const response = await hostReads.fetch('/api' + url, { method: verb, headers, body: binary || form ? body as BodyInit : body ? JSON.stringify(body) : undefined, signal: options?.signal }, assertCurrent);
    const result = await response.json();
    if (projectRequest && (verb === 'GET' && libraryIdentityChanged || response.status === 409 && result.code === 'LOCAL_INSTANCE_CHANGED')) {
      throw libraryIdentityError();
    }
    // Only these exact local middleware refusals prove the handler never ran.
    // Never replay a generation or another business write after re-establishing a session.
    const localRefusal = !result.code && (response.status === 401 && result.error === '本机会话失效，请刷新页面' || response.status === 403 && result.error === '本机会话校验失败');
    if (!recovered && localRefusal) {
      await establishLocalSession(sentToken === token);
      if (verb === 'GET' || url === '/prompt-codex/connect' && verb === 'POST') return perform(true);
      throw Object.assign(Error('本机会话已恢复，刚才的操作未执行。请核对后再次点击；生成请求不会自动重发。'), { code: 'LOCAL_SESSION_RESTORED', status: 409 });
    }
    if (!response.ok) throw Object.assign(Error(hostBusyMessage(result.code,result.error || '请求失败')), {
      diagnostic: result.diagnostic, code: result.code, kind: result.kind, status: response.status, accepted:result.accepted,
      retryAfterMs: result.retryAfterMs, requestId: result.requestId, details: result.details,
      // 剧本区 422（泳道图校验）的问题列表在顶层；原样交给界面。
      issues: Array.isArray(result.issues) ? result.issues : undefined,
    });
    if (verb !== 'GET') clearTagFacetCache();
    return result;
  };
  return verb === 'GET' ? hostReads.track(() => perform()) : perform();
}
const kindNames: Record<string, string> = {
  photo: "摄影照片",
  video: "视频素材",
  sfx: "音效",
  music: "音乐",
  mixed: "混合素材",
};
const kindIcons: Record<string, LucideIcon> = {
  photo: Image,
  video: Film,
  sfx: AudioLines,
  music: Music2,
};
const bytes = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(2) + " GB"
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + " MB"
      : (n / 1000).toFixed(1) + " KB";
const time = (n: number | null) =>
  n === null
    ? "—"
    : `${Math.floor(n / 60)
        .toString()
        .padStart(2, "0")}:${Math.floor(n % 60)
        .toString()
        .padStart(2, "0")}`;
const audioAsset = (a: Asset) =>
  ["sfx", "music"].includes(a.kind) &&
  !["mp4", "mov", "m4v", "mkv", "avi", "mts", "m2ts", "webm"].includes(a.ext);
function useMergeDetails(value: { selected: Asset | null; tagText: string; note: string; editCategory: string; editSub: string; editKind: string; captureEdit: string; editingAsset: Asset | null }) {
  const latest = React.useRef(value);
  React.useLayoutEffect(() => { latest.current = value; });
  return latest;
}

function IconButton({
  icon: Icon,
  title,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: LucideIcon;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={"icon-button " + (active ? "active" : "")}
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon size={18} />
    </button>
  );
}
function Thumbnail({
  asset,
  large = false,
}: {
  asset: Asset;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [asset.id, asset.mtime]);
  const Icon = kindIcons[asset.kind] || Film;
  const source =
    asset.kind === "photo" &&
    ["jpg", "jpeg", "png", "webp", "gif"].includes(asset.ext)
      ? "original"
      : "thumb";
  return (
    <div className={"thumbnail " + (large ? "large" : "")}>
      {!asset.online ? (
        <>
          <HardDrive size={30} />
          <span>素材离线</span>
        </>
      ) : failed ? (
        <>
          <Icon size={30} />
          <span>预览不可用</span>
        </>
      ) : (
        <img
          loading="lazy"
          src={`/api/media/${asset.id}/${source}`}
          alt={asset.name}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
function Wave({ asset }: { asset: Asset }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [asset.id]);
  return (
    <div className="wave">
      {!failed && asset.online ? (
        <img
          src={`/api/media/${asset.id}/wave`}
          alt="音频波形"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>波形暂不可用</span>
      )}
    </div>
  );
}
type EntryStatus = { known?: boolean; identityKey?: string; host?: { ready?: boolean; canRegister?: boolean; version?: number; code?: string }; proof?: { known?: boolean; version?: number }; dispatchStarted?: boolean; local?: { engine?: string; rootsOverflow?: boolean; rootMetadataUnknown?: boolean; roots: { rootId: string; name: string }[]; registrationAssetIds: string[]; proofAdmission?: { known: boolean; mode?: string; expectedVersion?: number } } };
type EntryPlan = { queueFingerprint: string; pending: unknown[]; scope: string };
function UploadTaskEntry({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<EntryStatus | null>(null), [rootId, setRootId] = useState("");
  const [groupObservation, setGroupObservation] = useState<{identityKey: string; groups: {groupId: string; name: string}[]} | null>(null);
  const observedIdentity = useRef<string | null>(null); observedIdentity.current = status?.identityKey || null;
  const [plan, setPlan] = useState<EntryPlan | null>(null), [agreed, setAgreed] = useState(false), [automatic, setAutomatic] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [pending, setPending] = useState(false);
  useFeedbackToast(error, {source: '素材管理'});
  const [pendingDescription, setPendingDescription] = useState("");
  const alive = useRef(true), generation = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);
  const storageKey = "shiguang.upload-task-entry.intent";
  useEffect(() => { try { const raw = localStorage.getItem(storageKey); setPending(raw !== null); if (raw && raw.length <= 8192) { const value = JSON.parse(raw); setPendingDescription(`${String(value.route || "未知操作").slice(0,80)} · 原命令 ${String(value.input?.clientCommandId || "此操作无命令查询合同").slice(0,80)}`); } } catch { setPending(true); } }, []);
  async function request<T>(route: string, body?: unknown): Promise<T> {
    const response = await fetch("/api/cloud-upload-tasks/control/" + route, { method: body === undefined ? "GET" : "POST", headers: body === undefined ? {} : { "content-type": "application/json", "x-local-token": token, "x-task-identity": status?.identityKey || "" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const value = await response.json(); if (!response.ok) throw Error(value?.error?.code || "ENTRY_UNKNOWN"); return value;
  }
  async function run(work: () => Promise<void>) { if (busy) return; setBusy(true); setError(""); const current = generation.current; try { await work(); } catch (e) { if (alive.current && generation.current === current) setError((e as Error).message); } finally { if (alive.current && generation.current === current) setBusy(false); } }
  async function readStatus() { const value = await request<EntryStatus>("status"); if (alive.current) setStatus(value); }
  async function mutate(route: string, input: unknown) {
    if (!navigator.locks?.request) throw Error("浏览器无法协调原操作，禁止提交");
    return navigator.locks.request("shiguang.upload-entry:" + (status?.identityKey || "unknown"), { mode: "exclusive", ifAvailable: true }, async lock => {
      if (!lock) throw Error("另一页面正在处理原操作，禁止提交");
      return submitWithIntent(route, input);
    });
  }
  async function submitWithIntent(route: string, input: unknown) {
    if (!status?.identityKey) throw Error("请先核对当前账户和库状态");
    if (localStorage.getItem(storageKey) !== null) throw Error("原操作结果尚未核清，请保留现场并查询状态");
    const intent = JSON.stringify({ identityKey: status.identityKey, route, input }); localStorage.setItem(storageKey, intent);
    if (localStorage.getItem(storageKey) !== intent) throw Error("无法保存原操作，禁止提交");
    setPending(true); setPendingDescription(route + " · 原意图已保存"); const result = await request<{ ready?: boolean; known?: boolean; phase?: string; unknown?: boolean }>(route, input);
    if (result.unknown === true || result.known === false || result.ready === false || result.phase === "INIT_PENDING" || result.phase === "UNKNOWN") throw Error("原操作结果未知，请查询状态；不会自动重试");
    if (localStorage.getItem(storageKey) !== intent) throw Error("原操作记录已变化，请核对结果");
    localStorage.removeItem(storageKey); if (alive.current) setPending(false); await readStatus();
  }
  const admission = status?.local?.proofAdmission, disabled = busy || pending;
  return <main aria-label="批量上传入口" style={{ height: "100%", overflowY: "auto", overflowX: "hidden", padding: "16px", boxSizing: "border-box", overflowWrap: "anywhere" }}><header className="section-head"><h1>批量上传</h1><button onClick={onClose}>返回账户</button></header>
    <section className="card"><h2>环境与扫描证明</h2><p>打开此页不登记、不扫描、不恢复或启动任务。每一步均需明确操作。</p>
      <button disabled={busy} onClick={() => void run(readStatus)}>核对当前上传状态</button>
      <button disabled={busy || !status?.identityKey || pending} onClick={() => void run(async () => { const result = await request<{known:boolean;allowed:boolean}>("session-check", {}); if (!result.known || !result.allowed) throw Error("云端会话或本地环境尚未核清"); await readStatus(); })}>明确核对云端会话</button>
      {error && <p role="alert">{error}</p>}{pending && <p role="status">已保留原操作：{pendingDescription}。结果尚未核清，禁止再次发起；请查询状态并交管理员核对原命令。</p>}
      {status?.local?.engine === "mysql" && <p role="status">当前 MySQL 模式尚不支持批量上传，请保留当前库配置。</p>}
      {status?.local?.rootsOverflow && <p role="status">目录超过本入口一次支持的32个，未截取部分目录。请先核对目录范围。</p>}
      {status?.local?.rootMetadataUnknown && <p role="status">目录名称信息尚未核清，暂不能选择扫描范围。</p>}
      {status && <p role="status">{status.known ? "当前账户与库已核对" : "上传环境未知或不可用"} · {status.host?.ready ? "上传记录已登记" : "上传记录未就绪"} · {status.proof?.known ? "本次扫描会话已准入" : "尚无本次扫描会话"}</p>}
      <button disabled={disabled || !status?.known || status.host?.canRegister !== true || !status.local?.registrationAssetIds.length} onClick={() => void run(() => mutate("host-registration", { clientCommandId: crypto.randomUUID(), expectedVersion: status?.host?.version ?? 0, assetIds: status?.local?.registrationAssetIds }))}>明确登记上传记录</button>
      <button disabled={disabled || !status?.host?.ready || status.proof?.known === true || admission?.known !== true} onClick={() => void run(() => mutate("proof-admission", { mode: admission?.mode, expectedVersion: admission?.expectedVersion, clientCommandId: crypto.randomUUID() }))}>明确准入扫描证明会话</button>
      <label>待完整核对的素材目录<select aria-label="待完整核对的素材目录" value={rootId} onChange={e => setRootId(e.target.value)}><option value="">请选择目录</option>{status?.local?.roots.map(r => <option key={r.rootId} value={r.rootId}>{r.name}</option>)}</select></label>
      <button disabled={disabled || !status?.proof?.known || !rootId} onClick={() => void run(() => mutate("full-scan", { rootId, confirmed: true }))}>明确完整核对所选目录</button><p>完整核对只生成当前范围证据，不自动建队列或上传。目录或内容变化后需重新核对。</p>
    </section>
    <button disabled={busy || !status?.known || pending} onClick={() => void run(async () => {
      const identityKey = status?.identityKey; if (!identityKey) throw Error("请先核对当前会话");
      setGroupObservation(null); const value = await request<{groups:{groupId:string;name:string}[]}>("groups", {});
      if (!alive.current || observedIdentity.current !== identityKey) throw Error("当前账户已变化");
      setGroupObservation({identityKey,groups:value.groups});
    })}>明确读取当前小组范围</button><p>小组范围由当前账户能力返回；提交时仍由服务重新核对成员与权限。</p>
    <CloudUploadTaskCenter groups={groupObservation?.identityKey === status?.identityKey ? groupObservation?.groups : undefined} readRetryQualification={async ({batchId,itemId,itemVersion,identityKey,signal}) => {
      const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
      if (!uuid.test(batchId) || !uuid.test(itemId) || !Number.isSafeInteger(itemVersion) || itemVersion < 0 || observedIdentity.current !== identityKey) throw Error("重试资格范围尚未核清");
      const response = await fetch(`/api/cloud-upload-tasks/batches/${batchId}/items/${itemId}/retry-qualification?itemVersion=${itemVersion}`, { headers: {"x-task-identity":identityKey}, signal });
      const value = await response.json(); if (!response.ok) throw Error(value?.error?.code || "RETRY_CONTEXT_UNAVAILABLE");
      if (signal.aborted || !alive.current || observedIdentity.current !== identityKey) throw Error("当前账户已变化");
      return {...value.data,identityKey} as RetryQualification & {identityKey:string};
    }} apiBase="/api/cloud-upload-tasks" identityKey={status?.identityKey || null} getLocalToken={() => token || null} apiAvailable={status?.known === true} canCreate={status?.host?.ready === true && status?.proof?.known === true && !pending} schedulerReady={status?.host?.ready === true && status?.proof?.known === true && !pending} fetcher={(input, init) => {
      const target = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.origin);
      if (target.origin !== location.origin || !(target.pathname === "/api/cloud-upload-tasks" || target.pathname.startsWith("/api/cloud-upload-tasks/"))) return Promise.reject(Error("TASK_ROUTE_INVALID"));
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined)); headers.set("x-task-identity", status?.identityKey || ""); return fetch(input, { ...init, headers });
    }} onClose={onClose}/>
    <section className="card"><h2>明确启动当前账户与库的整个待处理队列</h2><p>此操作覆盖当前服务、账户、设备和库下全部未完成任务，包含历史会话任务；不只针对刚创建的一个批次。历史任务须逐批明确继续，不会自动恢复。</p>
      <button disabled={busy || !status?.proof?.known} onClick={() => void run(async () => { const value = await request<EntryPlan>("queue-plan"); if (alive.current) { setPlan(value); setAgreed(false); } })}>核对整个待处理队列</button>
      {plan && <><p>待处理 {plan.pending.length} 个批次；本次核对指纹：{plan.queueFingerprint}。</p><label><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}/>我确认操作当前命名空间的全部未完成任务</label>
      <label><input type="checkbox" checked={automatic} onChange={e => setAutomatic(e.target.checked)}/>明确启用调度，并包含同范围后来明确加入的任务</label>
      <button disabled={disabled || !agreed} onClick={() => void run(() => mutate("recover", { scope: "CURRENT_NAMESPACE_ALL_PENDING", queueFingerprint: plan.queueFingerprint, confirmed: true }))}>明确恢复整个队列记录（不启动）</button>
      <button disabled={disabled || !agreed || !automatic} onClick={() => void run(() => mutate("start", { scope: "CURRENT_NAMESPACE_ALL_PENDING", queueFingerprint: plan.queueFingerprint, confirmed: true, automatic, recover: false }))}>明确启动整个队列</button></>}
    </section>
  </main>;
}

// A new link owns the project. Only legacy video links get it from the desk.
function addressProject() {
  const route = libraryRoute(location.hash);
  return route?.project ?? (route?.view === "projectVideos" ? readDeskSearch(location.search)?.projectId : null) ?? null;
}
function libraryAddress(view: string, id: string, openTask = false) {
  const desk = readDeskSearch(location.search);
  const hash = sectionHash(view, id, openTask && view === 'promptTemplates'
    ? '#/prompt-templates?tab=codex' : location.hash);
  if (desk && (view !== "projectVideos" || desk.projectId !== id)) {
    return location.pathname + deskSearch(location.search, null) + hash;
  }
  return hash;
}

function App() {
  const words = usePlatformWords();
  const codexNavigation=useRef(0);
  const cancelCodexNavigation=useCallback(()=>{codexNavigation.current++;},[]);
  const [uploadTasksOpen, setUploadTasksOpen] = useState(false);
  const [workspaceInitialTab, setWorkspaceInitialTab] = useState<"security" | "audio">("security");
  const cloudAuth = useCloudAuth(api);
  const cloudAuthRef = useRef(cloudAuth);
  cloudAuthRef.current = cloudAuth;
  const [loginOpen, setLoginOpen] = useState(() => location.hash === "#/login");
  const [workspaceOpen, setWorkspaceOpen] = useState(() => location.hash === "#/account");
  const loginClosing = useRef(false);
  useEffect(() => {
    const sync = () => {
      cancelCodexNavigation();
      const next = location.hash === "#/login";
      setLoginOpen(next);
      setWorkspaceOpen(location.hash === "#/account");
      if (!next) loginClosing.current = false;
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate",sync);
    return () => {window.removeEventListener("hashchange", sync);window.removeEventListener("popstate",sync);};
  }, []);
  const closeLogin = useCallback(() => {
    cancelCodexNavigation();
    if (loginClosing.current) return;
    loginClosing.current = true;
    cloudAuthRef.current.invalidate();
    if (history.state?.shiguangLogin) {
      history.back();
    } else if (location.hash === "#/login") {
      history.replaceState({ shiguangView: viewRef.current }, "", libraryAddress(viewRef.current, routeProject.current));
    }
    setLoginOpen(false);
  }, []);
  const openLogin = useCallback(() => {
    cancelCodexNavigation();
    loginClosing.current = false;
    cloudAuthRef.current.invalidate();
    setModal(null);
    setMobileNav(false);
    setWorkspaceOpen(false);
    if (location.hash !== "#/login") {
      history.pushState({ shiguangLogin: true }, "", "#/login");
    }
    // 可能刚从高级设置保存过配置；进入登录页前校准共享状态。
    void cloudAuthRef.current.readStatus().catch(() => undefined);
    setLoginOpen(true);
  }, []);
  const closeWorkspace = useCallback(() => {
    cancelCodexNavigation();
    cloudAuthRef.current.invalidate();
    if (history.state?.shiguangWorkspace) {
      history.back();
    } else if (location.hash === "#/account") {
      history.replaceState({ shiguangView: viewRef.current }, "", libraryAddress(viewRef.current, routeProject.current));
    }
    setWorkspaceOpen(false);
  }, []);
  const openWorkspace = useCallback(() => {
    cancelCodexNavigation();
    setModal(null);
    setMobileNav(false);
    if (location.hash !== "#/account") {
      history.pushState({ shiguangWorkspace: true }, "", "#/account");
    }
    setWorkspaceOpen(true);
  }, []);
  const [ready,setReady]=useState(false),[sessionError,setSessionError]=useState(''),[sessionRetry,retrySession]=useState(0);
  useFeedbackToast(sessionError, {source: '素材管理'});
  // 「素材目录管理」专用的全量列表（含已注销）；侧栏导航与筛选仍用 roots（只在管的）
  const [allRoots, setAllRoots] = useState<Root[]>([]);
  const [rootEdit, setRootEdit] = useState<{ id: string; name: string; kind: string; path: string } | null>(null);
  const loadAllRoots = useCallback(async () => {
    setAllRoots(await api<Root[]>("/roots/all"));
  }, []);
  const [roots, setRoots] = useState<Root[]>([]),
    [assets, setAssets] = useState<Asset[]>([]),
    [filterCategories, setFilterCategories] = useState<Stats["categories"]>([]),
    [filterTags, setFilterTags] = useState<{ id: string; name: string; n: number }[]>([]),
    [allCategories, setAllCategories] = useState<(DirectoryOption & { id: string; name: string })[]>([]),
    [total, setTotal] = useState(0),
    [pages, setPages] = useState(0);
  const [memory, setMemory] = useState(readMemory);
  const [layoutPreferences, setLayoutPreferences] = useState(readLayouts);
  const [view, setView] = useState(initialView),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [searchMode, setSearchMode] = useState<SearchMode>(() => readSearchPreferences().mode),
    [nameOnly, setNameOnly] = useState(() => readSearchPreferences().nameOnly),
    [rootFilter, setRootFilter] = useState<string[]>([]),
    [category, setCategory] = useState(""),
    [ext, setExt] = useState(""),
    [duration, setDuration] = useState(""),
    [createdFrom, setCreatedFrom] = useState(""),
    [createdTo, setCreatedTo] = useState(""),
    [dateField, setDateField] = useState<"created" | "captured">("created"),
    [captureUnknown, setCaptureUnknown] = useState(false),
    [sort, setSort] = useState(() => { try { const saved = localStorage.getItem("shiguang.assetSort"); return saved && ["name", "revealCount", "projectCount", "recent", "createdNewest", "createdOldest", "capturedNewest", "capturedOldest", "size"].includes(saved) ? saved : "revealCount"; } catch { return "revealCount"; } }),
    [onlyFavorites, setOnlyFavorites] = useState(false),
    [page, setPage] = useState(1),
    [layout, setLayout] = useState<"list" | "grid">(() => readLayouts()[initialView()] || defaultLayout(initialView()));
  const viewRef = useRef(view);
  const syncAddress = useRef<(initial?: boolean, leaveChecked?: boolean) => void>(() => {});
  const [fileTaskVideoFocus,setFileTaskVideoFocus] = useState<{projectId:string;videoId:string;request:number}>();
  const [selected, setSelected] = useState<Asset | null>(null),
    [checked, setChecked] = useState<Set<string>>(new Set()),
    [busy, setBusy] = useState(false),
    // 全局"正在处理"指示：run() 会往里压标签，遮罩层据此显示（栈式，嵌套调用也正确）
    [workLabels, setWorkLabels] = useState<string[]>([]),
    [showWork, setShowWork] = useState(false),
    // 素材列表正在重新读取：只做内联提示，不遮挡已显示的内容
    [refreshing, setRefreshing] = useState(false),
    [loading, setLoading] = useState(true),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  useFeedbackToast(notice, {source: '素材管理', kind: 'auto'});
  useFeedbackToast(error, {source: '素材管理'});
  const [mediaPreview, setMediaPreview] = useState<{asset: Asset; scope: string; resumeTime?: number} | null>(null);
  const [tagRules, setTagRules] = useState<TagRules>(emptyTagRules);
  const [detailsHidden, setDetailsHidden] = useState(() => { try { return localStorage.getItem("shiguang.detailsHidden") === "true"; } catch { return false; } });
  const [detailsWidth, setDetailsWidth] = useState(() => { try { const n = Number(localStorage.getItem("shiguang.detailsWidth")); return Number.isFinite(n) && n >= 280 ? Math.min(n, 600) : 340; } catch { return 340; } });
  const [playerHeight, setPlayerHeight] = useState(0);
  const [topbarHeight, setTopbarHeight] = useState(72);
  const specialFrame=useRef<HTMLDivElement>(null),[specialTaskTop,setSpecialTaskTop]=useState(124);
  useEffect(()=>{
    const frame=specialFrame.current;if(!frame)return;
    const header=frame.querySelector('.codex-special-content header');
    const measure=()=>setSpecialTaskTop(Math.ceil((header||frame.firstElementChild)?.getBoundingClientRect().bottom||72));
    measure();const observer=new ResizeObserver(measure);observer.observe(frame);if(header)observer.observe(header);
    return()=>observer.disconnect();
  },[loginOpen,workspaceOpen,uploadTasksOpen]);
  const playerRef = useRef<HTMLDivElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const [projectAssetFocus,setProjectAssetFocus]=useState({id:"",request:0});
  const [seasonSettingsFocus, setSeasonSettingsFocus] = useState<SeasonSettingsFocus & { projectId: string }>();
  const seasonSettingsSequence = useRef(0);
  const selectSeasonSettingsProject = useRef<(id: string) => boolean>(() => false);
  const [generationFocus,setGenerationFocus]=useState<GenerationFocus|null>(null);
  const [projectVideoBusy,setProjectVideoBusy]=useState(false);
  const [projectUsageBusy, setProjectUsageBusy] = useState(false);
  useEffect(() => { if (view !== "projectUsage") setProjectUsageBusy(false); }, [view]);
  const [storyboardShotFocus,setStoryboardShotFocus]=useState<ShotFocus|null>(null),[storyboardDirty,setStoryboardDirty]=useState(false);
  const assetProjectSwitchGuard = useRef<(() => boolean) | null>(null);
  const registerProjectSwitchGuard = useCallback((guard: (() => boolean) | null) => {
    assetProjectSwitchGuard.current = guard;
  }, []);
  // 剧本区自己一份：两个页面都常驻，各自的未保存修改各问各的。
  const scriptProjectSwitchGuard = useRef<(() => boolean) | null>(null), [scriptFocus, setScriptFocus] = useState(0);
  const registerScriptSwitchGuard = useCallback((guard: (() => boolean) | null) => {
    scriptProjectSwitchGuard.current = guard;
  }, []);
  const openStoryboardTaskProject = useRef<(id: string, then?: () => void, isCurrent?: () => boolean) => boolean>(() => false);
  const codexTasks=useCodexTasks(api,setNotice),promptWorkspace=useRef<PromptWorkspaceHandle>(null);
  const openUploadTasks=()=>{cancelCodexNavigation();setWorkspaceInitialTab('audio');setUploadTasksOpen(true);};
  const closeUploadTasks=()=>{cancelCodexNavigation();setUploadTasksOpen(false);};
  async function openCodexTask(task:CodexTask){
    const request=++codexNavigation.current,isCurrent=()=>codexNavigation.current===request;
    if(task.type==='storyboard'){
      const [detail,session]=await Promise.all([api<GenerationTask>('/storyboard-generation/tasks/'+encodeURIComponent(task.taskId)),api<{instanceId:string}>('/session')]);if(!isCurrent())return;
      if(detail.taskId!==task.taskId||detail.projectId!==task.projectId)throw Error('分镜任务目标不符，未跳转');
      await promptWorkspace.current?.prepareLeave(isCurrent);if(!isCurrent())return;
      // 分镜有未保存修改时先问「保存 / 放弃 / 留着」，确认并切好项目后再打开任务；期间又点了别的任务就不再执行。
      const go=()=>{if(!isCurrent())return;setGenerationFocus({projectId:detail.projectId,taskId:detail.taskId,request,libraryId:session.instanceId});setLoginOpen(false);setWorkspaceOpen(false);setUploadTasksOpen(false);navigate('storyboard',false,true);codexTasks.setOpen(false);};
      if (!openStoryboardTaskProject.current(detail.projectId, go, isCurrent)) return;
      go();return;
    }
    if(!task.templateId||!task.conversationId)throw Error('普通Codex任务的对话身份缺失，未跳转');
    if(!promptWorkspace.current)throw Error('工作台暂未就绪，请重试');
    try{await promptWorkspace.current.openTask({templateId:task.templateId,conversationId:task.conversationId,turnId:task.taskId,request},isCurrent);}catch(error){if(isCurrent())throw error;return;}
    if(!isCurrent())return;
    setLoginOpen(false);setWorkspaceOpen(false);setUploadTasksOpen(false);navigate('promptTemplates',false,true);codexTasks.setOpen(false);
  }
  useEffect(() => { try { localStorage.setItem("shiguang.detailsHidden", String(detailsHidden)); localStorage.setItem("shiguang.detailsWidth", String(detailsWidth)); } catch {} }, [detailsHidden, detailsWidth]);
  const [advancedFilters, setAdvancedFilters] = useState(() => readSearchPreferences().expanded);
  const folderView = true;
  const filterMemory = useRef(new Map<string, {
    q: string; searchMode: SearchMode; nameOnly: boolean; rootFilter: string[]; category: string; tagRules: TagRules; ext: string;
    duration: string; createdFrom: string; createdTo: string; dateField: "created" | "captured";
    captureUnknown: boolean; onlyFavorites: boolean;
  }>());
  const [navCollapsed, setNavCollapsed] = useState(() => { try { return readMemory().navigation && localStorage.getItem("shiguang.navCollapsed") === "true"; } catch { return false; } });
  const [hiddenNav, setHiddenNav] = useState<string[]>(() => { try { const value = JSON.parse(localStorage.getItem("shiguang.hiddenNav") || "[]"); return Array.isArray(value) ? value.filter((v: unknown): v is string => typeof v === "string" && v !== "all") : []; } catch { return []; } });
  const [expandedNavGroups, setExpandedNavGroups] = useState(readGroups);
  useEffect(() => { saveStored(memoryKey, memory); }, [memory]);
  useEffect(() => { if (memory.navigation) saveStored(navigationGroupsKey, expandedNavGroups); else removeStored(navigationGroupsKey, 'shiguang.navCollapsed'); }, [expandedNavGroups, memory.navigation]);
  useEffect(() => {
    if (memory.location) { try { localStorage.setItem('shiguang.lastView', view); } catch {} }
    else removeStored('shiguang.lastView');
  }, [view, memory.location]);
  useEffect(() => { setLayoutPreferences(old => old[view] === layout ? old : { ...old, [view]: layout }); }, [view, layout]);
  useEffect(() => { if (memory.display) saveStored('shiguang.assetLayouts.v1', layoutPreferences); else removeStored('shiguang.assetLayouts.v1', 'shiguang.searchPreferences.v1', 'shiguang.volume', 'shiguang.scriptWidth.v1'); }, [layoutPreferences, memory.display]);
  useEffect(() => { if (memory.display) saveStored('shiguang.searchPreferences.v1', { mode: searchMode, nameOnly, expanded: advancedFilters }); }, [searchMode, nameOnly, advancedFilters, memory.display]);
  const [storyboardAppearance, setStoryboardAppearance] = useState(readStoryboardAppearance);
  useEffect(() => { try { localStorage.setItem(storyboardAppearanceKey, JSON.stringify(storyboardAppearance)); } catch {} }, [storyboardAppearance]);
  const [navSettings, setNavSettings] = useState(false);
  const closeNavSettings = useCallback(() => setNavSettings(false), []);
  const [refreshSeconds, setRefreshSeconds] = useState(readRefreshSeconds);
  useEffect(() => { try { localStorage.setItem(REFRESH_STORAGE_KEY, String(refreshSeconds)); } catch {} }, [refreshSeconds]);
  // 界面风格：值由 localStorage 驱动、写在 <html data-theme> 上，切换只影响 CSS 变量。
  const [theme, setTheme] = useState<ThemeId>(() => readTheme());
  useEffect(() => { applyTheme(theme); }, [theme]);
  // 「新样子（试用）」：只记在本浏览器（src/paper/trial.ts）。关着时下面这些都不参与渲染。
  const [paperTrial, setPaperTrial] = usePaperTrial();
  // 侧栏「素材」「项目」两组一次只开一组；当前页面所在的组自动展开。两组都能收起。
  const [paperGroup, setPaperGroup] = useState<string | null>(() => paperGroupOf(view) ?? "find");
  useEffect(() => { const group = paperGroupOf(view); if (group) setPaperGroup(group); }, [view]);
  const [taskSummaries, setTaskSummaries] = useState<{ updream: TaskSummary; file: TaskSummary }>({ updream: { active: 0, attention: 0 }, file: { active: 0, attention: 0 } });
  const onUpdreamSummary = useCallback((summary: TaskSummary) => setTaskSummaries(previous => ({ ...previous, updream: summary })), []);
  const onFileSummary = useCallback((summary: TaskSummary) => setTaskSummaries(previous => ({ ...previous, file: summary })), []);
  useEffect(() => { try { if (memory.navigation) localStorage.setItem("shiguang.navCollapsed", String(navCollapsed)); } catch {} }, [navCollapsed, memory.navigation]);
  useEffect(() => { try { localStorage.setItem("shiguang.hiddenNav", JSON.stringify(hiddenNav)); } catch {} }, [hiddenNav]);
  const [compactActions, setCompactActions] = useState(() => { try { return localStorage.getItem("shiguang.assetActions") !== "full"; } catch { return true; } });
  const [projects, setProjects] = useState<GroupedProject[]>([]), [projectRevision, setProjectRevision] = useState(0);
  const [projectDirectory, setProjectDirectory] = useState<{ projects: GroupedProject[]; series: Series[] } | null>(null);
  const namePrefixFor = useCallback((id: string) =>
    prefixForProject(projectDirectory?.projects.find(project => project.id === id), projectDirectory?.series),
  [projectDirectory]);
  const [directoryError, setDirectoryError] = useState("");
  const projectReadVersion = useRef(0);
  const [projectsKnown,setProjectsKnown]=useState(false),[projectsError,setProjectsError]=useState('');
  useFeedbackToast(projectsError, {source: '素材管理'});
  const [activeProject, setActiveProject] = useState("");
  const [projectLibraryId, setProjectLibraryId] = useState("");
  const [comicVisit, setComicVisit] = useState(0);
  const projectLibrary = useRef("");
  const [projectLocation, setProjectLocation] = useState(emptyProjectLocation);
  const pendingProjectVisit = useRef("");
  const routeProject = useRef("");
  const invalidProject = "链接中的项目或剧集不在当前素材库，请在顶栏重新选择。";
  React.useLayoutEffect(() => {
    routeProject.current = activeProject;
    if (!projectsKnown || !activeProject || libraryRoute(location.hash)?.view !== view) return;
    const address = libraryAddress(view, activeProject);
    if (address === location.hash) return;
    // A user episode change is a history step. Hydration of an old link is not.
    if (pendingProjectVisit.current === activeProject) {
      history.pushState({ shiguangView: view }, "", address);
    } else {
      history.replaceState(history.state, "", address);
    }
  }, [activeProject, projectsKnown, view]);
  useTabReload(projectLibraryId,view,activeProject,memory.location,projectsKnown);
  const pendingBrowse = useRef<{ key?: string; rows?: Asset[]; position: ReturnType<typeof recovered> } | null>(null);
  const [projectMembers, setProjectMembers] = useState<{ asset_id: string; status: string }[]>([]);
  const [projectUsageCounts,setProjectUsageCounts] = useState<Record<string,number>>({});
  useEffect(()=>{let live=true;if(ready)void api<{asset_id:string;n:number}[]>("/projects/usage-counts").then(rows=>{if(live)setProjectUsageCounts(Object.fromEntries(rows.map(row=>[row.asset_id,Number(row.n)])));}).catch(()=>{});return()=>{live=false;};},[ready,projectRevision]);
  useEffect(() => {
    const changed = () => {
      forgetReload();
      pendingBrowse.current = null;
      projectReadVersion.current++;
      cancelCodexNavigation();
      pendingProjectVisit.current = "";
      projectLibrary.current = "";
      setProjectLibraryId("");
      setProjects([]);
      setProjectsKnown(false);
      setProjectDirectory(null);
      setSeasonSettingsFocus(undefined);
      setActiveProject("");
      setProjectLocation(emptyProjectLocation);
      setDirectoryError("素材库已变化，请刷新页面后重新读取项目");
      setProjectsError("素材库已变化，请刷新页面后重新读取项目");
    };
    window.addEventListener("shiguang-library-identity-changed", changed);
    return () => window.removeEventListener("shiguang-library-identity-changed", changed);
  }, [cancelCodexNavigation]);
  // Commit a confirmed selection before paint. An immediate reload must also leave
  // the most recent project available to a newly opened tab.
  React.useLayoutEffect(() => {
    if (!projectsKnown) return;
    const byId = new Map(projects.map(project => [project.id, project]));
    const visited = pendingProjectVisit.current === activeProject ? byId.get(activeProject) : undefined;
    if (visited) pendingProjectVisit.current = "";
    setProjectLocation(previous => {
      const recent = previous.recent.filter(id => byId.has(id) && id !== visited?.id);
      const lastInContainer = Object.fromEntries(Object.entries(previous.lastInContainer).filter(([key, id]) => {
        const project = byId.get(id);
        return project?.series_id && (key === "series:" + project.series_id ||
          key === (project.season_id ?? "root:" + project.series_id));
      }));
      if (visited?.series_id) {
        lastInContainer["series:" + visited.series_id] = visited.id;
        lastInContainer[visited.season_id ?? "root:" + visited.series_id] = visited.id;
      }
      if (visited) recent.unshift(visited.id);
      return {
        projectId: visited?.id ?? (byId.has(previous.projectId) ? previous.projectId : ""),
        recent: recent.slice(0, recentProjectLimit),
        lastInContainer,
      };
    });
  }, [activeProject, projects, projectsKnown]);
  React.useLayoutEffect(() => {
    if (!memory.location) clearProjectLocations();
    else if (projectLibraryId && projectsKnown) saveProjectLocation(projectLibraryId, projectLocation);
  }, [memory.location, projectLibraryId, projectLocation, projectsKnown]);
  useEffect(() => {
    if (!ready || !projectLibraryId) return;
    const controller = new AbortController();
    const version = projectReadVersion.current;
    const live = () => !controller.signal.aborted && version === projectReadVersion.current;
    setProjectsError('');
    setDirectoryError('');
    const options = { signal: controller.signal };
    const projectRead = api<GroupedProject[]>("/projects", undefined, undefined, options);
    const directoryRead = api<Series[]>("/project-series", undefined, undefined, options);
    void projectRead.then(rows => {
      if (!live()) return;
      setProjects(rows);
      setProjectsKnown(true);
      // Resolve a deep link only at startup. A background list update must
      // never perform a pending browser navigation before the draft guards.
      const requested = addressProject();
      const linked = rows.find(p => p.id === requested);
      if (requested !== null && !linked) setNotice(invalidProject);
      setActiveProject(id => {
        if (!projectsKnown && requested !== null) return linked?.id ?? "";
        if (rows.some(p => p.id === id)) return id;
        return requested === null ? rows[0]?.id || "" : "";
      });
    }).catch(error => { if (live()) setProjectsError(error.message || "项目列表读取失败"); });
    void Promise.all([projectRead, directoryRead]).then(([projects, series]) => {
      if (live()) setProjectDirectory({ projects, series });
    }).catch(error => { if (live()) setDirectoryError(error.message || "项目目录读取失败"); });
    return () => controller.abort();
  }, [ready, projectLibraryId, projectRevision]);
  useEffect(() => {
    let live = true; setProjectMembers([]);
    if (ready && activeProject) api<typeof projectMembers>(`/projects/${activeProject}/members`).then(rows => { if (live) setProjectMembers(rows); }).catch(e => { if (live) fail(e); });
    return () => { live = false; };
  }, [ready, activeProject, projectRevision]);
  function refreshProjects() {
    if (!projectLibrary.current) return;
    projectReadVersion.current++;
    setProjectRevision(n => n + 1);
  }
  /** 每次发起需要异步确认的项目切换都领一个编号；确认（含保存）结束时编号已不是最新，说明期间又发起了别的切换或任务，旧的续接一律不执行。 */
  const projectSwitchTicket = useRef(0);
  /** retry：分镜有未保存修改时先问「保存 / 放弃 / 留着」（异步），选保存成功或放弃后再执行 retry；留着就不切换。 */
  function projectChangeAllowed(id: string, retry?: () => void, storyboardChecked = false) {
    if (!projectLibrary.current) return false;
    if (id === activeProject) return true;
    if (busy || projectVideoBusy || projectUsageBusy) {
      setNotice("请等待当前项目的操作完成，再切换项目");
      return false;
    }
    if (storyboardDirty && !storyboardChecked) {
      if (retry && hasStoryboardLeaveGuard()) { const ticket = ++projectSwitchTicket.current; void confirmStoryboardLeave("切换项目").then(ok => { if (ok && ticket === projectSwitchTicket.current) retry(); }); return false; }
      if (!confirm("当前分镜有未保存草稿，切换后可在原项目恢复。继续切换？")) return false;
    }
    return (assetProjectSwitchGuard.current?.() ?? true) && (scriptProjectSwitchGuard.current?.() ?? true);
  }
  function activateProject(id: string) {
    if (!projectLibrary.current || id === activeProject) return;
    forgetReload();
    pendingProjectVisit.current = id;
    if (!id) setProjectLocation(previous => ({ ...previous, projectId: "" }));
    setChecked(new Set());
    setMediaPreview(null);
    if (view === "projectUsage") pauseAudition();
    setSeasonSettingsFocus(undefined);
    setActiveProject(id);
  }
  function selectKnownProject(id: string, storyboardChecked = false, then?: () => void) {
    if (!projects.some(project => project.id === id)) return false;
    cancelCodexNavigation();
    if (!projectChangeAllowed(id, () => { if (selectKnownProject(id, true)) then?.(); }, storyboardChecked)) return false;
    activateProject(id);
    return true;
  }
  // Async task navigation may outlive the render in which it started.
  // Read current guards before opening a task, including retained history.
  openStoryboardTaskProject.current = (id, then, isCurrent) => {
    // 续接执行前先核「这次任务导航是否还是最新」，再做切项目等副作用；过期就什么都不做
    if (!projectChangeAllowed(id, then && (() => { if (isCurrent && !isCurrent()) return; if (projectChangeAllowed(id, undefined, true)) { if (isCurrent && !isCurrent()) return; activateProject(id); then(); } }))) return false;
    activateProject(id);
    return true;
  };
  function projectsChanged(id?: string) {
    if (id && id !== activeProject && projectChangeAllowed(id)) {
      cancelCodexNavigation();
      activateProject(id);
    }
    refreshProjects();
  }
  function openProjectPage(page: FolderPage, projectId: string) {
    const go = () => {
      const routes = { usage: "projectUsage", assets: "projectAssets", videos: "projectVideos", storyboard: "storyboard" };
      if (page === "assets") setProjectAssetFocus(previous => ({ id: projectId, request: previous.request + 1 }));
      navigate(routes[page], false, false, true);
    };
    // 分镜未保存时先问「保存 / 放弃 / 留着」，确认后再切项目并打开页面
    if (!projectId || !selectKnownProject(projectId, false, go)) return;
    go();
  }
  selectSeasonSettingsProject.current = selectKnownProject;
  async function openSeasonSettings(seasonId: string, projectId: string, signal: AbortSignal) {
    if (signal.aborted || !projectLibrary.current || !seasonId || !projectId) return;
    const libraryId = projectLibrary.current;
    const ticket = ++codexNavigation.current;
    const isCurrent = () => !signal.aborted && ticket === codexNavigation.current && projectLibrary.current === libraryId;
    try {
      const context = await api<{ project: { id: string }; season: { id: string } | null }>(
        `/projects/${encodeURIComponent(projectId)}/asset-context`, undefined, undefined, { signal },
      );
      if (!isCurrent()) return;
      if (context?.project?.id !== projectId || context.season?.id !== seasonId) {
        refreshProjects();
        setNotice("这一集的所属季已变化，请从项目目录重新打开本季设定");
        return;
      }
      if (!selectSeasonSettingsProject.current(projectId)) return;
      navigate("projectAssets");
      setSeasonSettingsFocus({ seasonId, projectId, request: ++seasonSettingsSequence.current });
    } catch (error) {
      if (!isCurrent()) return;
      const detail = error as { status?: number; message?: string };
      if (detail.status === 404) refreshProjects();
      setNotice(detail.status === 404 ? "找不到这一集，请从项目目录重新选择" : detail.message || "未能核对本季，请重试");
    }
  }
  const projectFolderSeasonActions = { onOpenSeasonSettings: openSeasonSettings };

  async function addToProject(ids: string[]) {
    if (!activeProject) { navigate("projects"); setNotice("请先选择或新建一个项目"); return; }
    const result = await api<{ added: number; alreadyAdded: number }>(`/projects/${activeProject}/items`, { ids });
    projectsChanged();
    setNotice(`已加入 ${result.added} 个候选素材${result.alreadyAdded ? `，${result.alreadyAdded} 个已在项目中` : ""}`);
  }
  useEffect(() => { try { localStorage.setItem("shiguang.assetActions", compactActions ? "compact" : "full"); } catch {} }, [compactActions]);
  useEffect(() => { try { localStorage.setItem("shiguang.assetSort", sort); } catch {} }, [sort]);
  const [inPoint, setInPoint] = useState(0), [outPoint, setOutPoint] = useState(0), [loop, setLoop] = useState(false), [stepping, setStepping] = useState(false);
  const stepInFlight = useRef(false);
  const pendingAudition = useRef<string | null>(null);
  const [modal, setModal] = useState<Modal>(null),
    [mobileNav, setMobileNav] = useState(false),
    [jobs, setJobs] = useState<Job[]>([]),
    [pending, setPending] = useState(0),
    [ops, setOps] = useState<Operation[]>([]),
    [trashAvailable, setTrashAvailable] = useState(false),
    [cache, setCache] = useState({ bytes: 0, files: 0, active: 0 });
  useEffect(() => {
    if (modal === "folders") void loadAllRoots().catch(() => {});
  }, [modal, loadAllRoots]);

  // 太快完成的操作不必闪一下遮罩：延迟 180ms 才显示
  useEffect(() => {
    if (!workLabels.length) {
      setShowWork(false);
      return;
    }
    const timer = setTimeout(() => setShowWork(true), 180);
    return () => clearTimeout(timer);
  }, [workLabels.length]);

  // 有扫描/参数读取任务在跑时轮询任务状态，否则"扫描中"的进度不会自己动
  const jobsActive = jobs.some((j) => j.status === "running") || pending > 0;
  const rootScanning = (rootId: string) => jobs.some((j) => j.rootId === rootId && j.status === "running");
  // 列表正在读取（搜索/筛选/翻页/刷新都会走到这里）
  const listLoading = loading || refreshing;
  // 空列表的首次加载已经有自己的大转圈，不再叠一层蒙层
  const showTableMask = listLoading && assets.length > 0;
  const [seriesMode, setSeriesMode] = useState(() => { try { return localStorage.getItem("shiguang.seriesMode") !== "flat"; } catch { return true; } });
  const [pageSize, setPageSize] = useState(() => { try { const value = Number(localStorage.getItem("shiguang.pageSize")); return [20,50,60,100,200].includes(value) ? value : 60; } catch { return 60; } });
  useEffect(() => { try { localStorage.setItem("shiguang.pageSize", String(pageSize)); } catch {} }, [pageSize]);
  const [seriesGroups, setSeriesGroups] = useState<AssetSeries[]>([]);
  const [seriesRevision, setSeriesRevision] = useState("");
  const [seriesEntries, setSeriesEntries] = useState(0), [seriesCount, setSeriesCount] = useState(0);
  const [seriesAssets, setSeriesAssets] = useState<Asset[]>([]);
  const [seriesFocus, setSeriesFocus] = useState<{ key: string; assetId: string } | null>(null);
  const grouped = seriesMode && layout === "list";
  const displayedAssets = grouped ? seriesAssets : assets;
  useEffect(() => { try { localStorage.setItem("shiguang.seriesMode", seriesMode ? "group" : "flat"); } catch {} }, [seriesMode]);
  // 蒙层要贴合"当前可见的那部分列表"：页面整体滚动、列表可能高于一屏，
  // 直接用 absolute inset:0 会把转圈甩到屏幕外（Element 的 v-loading 在小表格里没这个问题）
  const resultsBodyRef = useRef<HTMLDivElement | null>(null);
  const [maskRect, setMaskRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!showTableMask) return;
    const measure = () => {
      const el = resultsBodyRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const top = Math.max(r.top, 0);
      const bottom = Math.min(r.bottom, window.innerHeight);
      if (bottom - top < 40) {
        setMaskRect(null); // 已完全滚出视口，不必显示
        return;
      }
      setMaskRect({ top, left: Math.max(r.left, 0), width: r.width, height: bottom - top });
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [showTableMask]);
  useEffect(() => {
    if (!ready || !jobsActive) return;
    const timer = setInterval(() => {
      void api<{ jobs: Job[]; metadata: { pending: number } }>("/jobs")
        .then((j) => {
          setJobs(j.jobs);
          setPending(j.metadata.pending);
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [ready, jobsActive]);
  const [folderPath, setFolderPath] = useState(""), [folderPickerAvailable, setFolderPickerAvailable] = useState(false);
  useEffect(() => {
    if (!mobileNav) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileNav(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [mobileNav]);
  const [folderKind, setFolderKind] = useState("mixed"),
    [targetRoot, setTargetRoot] = useState(""),
    [relative, setRelative] = useState(""),
    [name, setName] = useState(""),
    [prefix, setPrefix] = useState(""),
    [plans, setPlans] = useState<Plan[] | null>(null),
    [confirmation, setConfirmation] = useState(""),
    [operationIds, setOperationIds] = useState<string[]>([]),
    [batchTags, setBatchTags] = useState("");
  const [destinationReady, setDestinationReady] = useState(false);
  const [tagText, setTagText] = useState(""),
    [note, setNote] = useState(""),
    [editCategory, setEditCategory] = useState(""),
    [editSub, setEditSub] = useState(""),
    [editKind, setEditKind] = useState("sfx");
  const [captureEdit, setCaptureEdit] = useState("");
  const [showMusicAI, setShowMusicAI] = useState(false);
  useEffect(() => setShowMusicAI(false), [selected?.id]);
  const [quickCategory, setQuickCategory] = useState<Asset | null>(null);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const editScroll = useRef<{ top: number; left: number; results: number } | null>(null);
  function openAssetEditor(asset: Asset) {
    editScroll.current = { top: window.scrollY, left: window.scrollX, results: document.querySelector(".results")?.scrollTop || 0 };
    setEditingAsset(asset);
  }
  function closeAssetEditor() {
    setEditingAsset(null);
    const saved = editScroll.current;
    if (saved) requestAnimationFrame(() => { window.scrollTo(saved.left, saved.top); const results = document.querySelector(".results"); if (results) results.scrollTop = saved.results; });
  }
  function syncDetailFields(asset: Asset) {
    if (selected?.id !== asset.id) return;
    setTagText(asset.tags.join("，")); setNote(asset.note); setEditCategory(asset.category); setEditSub(asset.sub); setEditKind(asset.kind);
  }
  const [categoryAsset, setCategoryAsset] = useState<Asset | null>(null);
  const [tagAsset, setTagAsset] = useState<Asset | null>(null);
  const [cleanupIds, setCleanupIds] = useState<string[] | null>(null);
  const [repairIds, setRepairIds] = useState<string[] | null>(null);
  const [fileChecking, setFileChecking] = useState(false);
  const fileCheckInFlight = useRef(false);
  const [fileCheckFeedback, setFileCheckFeedback] = useState<{ kind: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [editRevision, setEditRevision] = useState(0);
  const [mysqlState, setMysqlState] = useState<MysqlState | null>(null);
  const [mysqlFeedback, setMysqlFeedback] = useState("");
  const [mysqlForm, setMysqlForm] = useState({
    host: "127.0.0.1",
    port: 3306,
    database: "shiguang_media",
    user: "",
    password: "",
  });
  useEffect(() => {
    if (modal !== "settings") return;
    const timer = setInterval(() => {
      api<MysqlState>("/mysql")
        .then(setMysqlState)
        .catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [modal]);
  const [rootMenuOpen, setRootMenuOpen] = useState(false);
  const rootMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rootMenuOpen) return;
    const closeOutside = (e: PointerEvent) => {
      if (!rootMenu.current?.contains(e.target as Node)) setRootMenuOpen(false);
    };
    const closeEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRootMenuOpen(false);
        rootMenu.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [rootMenuOpen]);
  const [playing, setPlaying] = useState<Asset | null>(null),
    [isPlaying, setIsPlaying] = useState(false),
    [position, setPosition] = useState(0),
    [length, setLength] = useState(0),
    [volume, setVolume] = useState(readVolume),
    [proxy, setProxy] = useState(false),
    [videoProxy, setVideoProxy] = useState(false),
    [mediaError, setMediaError] = useState(""),
    [proxyLoading, setProxyLoading] = useState(false);
  useFeedbackToast(mediaError, {source: '素材管理'});
  const audio = useRef<HTMLAudioElement>(null),
    video = useRef<HTMLVideoElement>(null),
    requestSeq = useRef(0);
  const auditionGeneration = useRef(0);
  const wantsPlayback = useRef(false);
  const [auditionActive, setAuditionActive] = useState(false);
  function playbackIntent(active: boolean) {
    wantsPlayback.current = active;
    setAuditionActive(active);
  }
  function pauseAudition() {
    auditionGeneration.current++;
    playbackIntent(false);
    audio.current?.pause();
    setIsPlaying(false);
  }
  function resumeAudition() {
    auditionGeneration.current++;
    playbackIntent(true);
    const generation = auditionGeneration.current;
    void audio.current?.play().catch(e => {
      if (generation === auditionGeneration.current && wantsPlayback.current && e?.name !== "AbortError") {
        pauseAudition(); setMediaError("播放失败，请检查文件或生成兼容预览");
      }
    });
  }
  const [continuous, setContinuous] = useState(() => {
    try { return localStorage.getItem("shiguang.continuousAudition") === "true"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("shiguang.continuousAudition", String(continuous)); } catch {} }, [continuous]);
  function changeContinuous(value: boolean) {
    auditionGeneration.current++;
    if (!value && audio.current?.ended) pauseAudition();
    setContinuous(value);
    if (value) setLoop(false);
  }
  function changeLoop(value: boolean) {
    auditionGeneration.current++;
    setLoop(value);
    if (value) setContinuous(false);
  }
  // 后台同步的基线：每次真正读到数据后都用最新修订号覆盖，避免"刚打开就多刷一轮"
  const lastSync = useRef<{ revisions: Map<string, number>; running: number; pending: number; primed: boolean }>({
    revisions: new Map(),
    running: 0,
    pending: 0,
    primed: false,
  });
  const refreshRef = useRef<(opts?: { silent?: boolean }) => Promise<void>>(async () => {});
  const foregroundRequests = useRef(0), foregroundRevision = useRef(0), backgroundRequest = useRef(false), browseRead = useRef<AbortController|null>(null);
  const pauseBackground = useRef(false);
  pauseBackground.current = busy || loading || Boolean(selected && (
    tagText !== selected.tags.join("，") || note !== selected.note || editCategory !== selected.category ||
    editSub !== selected.sub || editKind !== selected.kind || captureEdit !== (selected.captured_ms === null ? "" :
      new Date(selected.captured_ms + 8 * 3600000).toISOString().slice(0, 16))
  ));
  function backgroundBlocked() {
    return pauseBackground.current || foregroundRequests.current > 0 || document.visibilityState !== "visible" ||
      Boolean(document.querySelector('[role="dialog"], dialog[open], .modal-backdrop')) ||
      Boolean(document.activeElement?.matches('textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), [contenteditable="true"]'));
  }
  const globalStats=useLibraryStats<Stats>({ready,request:api,readIdentity:readLibraryIdentity,refreshSeconds,blocked:backgroundBlocked}),stats=globalStats.stats;
  useEffect(()=>{
    const changed=()=>{void globalStats.refresh(true);};
    window.addEventListener('shiguang-review-photos-stored',changed);
    return ()=>window.removeEventListener('shiguang-review-photos-stored',changed);
  },[globalStats.refresh]);
  const previousJobsActive=useRef(jobsActive);
  useEffect(()=>{if(previousJobsActive.current&&!jobsActive)void globalStats.refresh(true);previousJobsActive.current=jobsActive;},[jobsActive,globalStats.refresh]);
  function fail(e: unknown) {
    setError(e instanceof Error ? e.message : String(e));
  }
  function categoryLabel(id: string) {
    const option = allCategories.find(c => c.id === id) || filterCategories.find(c => c.id === id);
    return option ? displayDirectoryOptions([option], allCategories.length ? allCategories : filterCategories)[0].category : "";
  }
  /** 给重操作带上"正在做什么"，全局遮罩会显示这句话 */
  function runWith(label: string, fn: () => Promise<void>) {
    return run(fn, label);
  }
  async function run(fn: () => Promise<void>, label = "正在处理…") {
    setBusy(true);
    setError("");
    setWorkLabels((prev) => [...prev, label]);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setWorkLabels((prev) => prev.slice(0, -1));
      setBusy(false);
      void globalStats.refresh(true);
    }
  }
  function databaseAction(fn: () => Promise<void>) {
    void run(async () => {
      setMysqlFeedback("");
      try {
        await fn();
      } catch (e) {
        setMysqlFeedback(e instanceof Error ? e.message : "数据库操作失败");
      }
    });
  }
  function assetParams(targetPage = page) {
    const params = new URLSearchParams({
      q: search,
      qMode: searchMode,
      qField: nameOnly ? "name" : "all",
      view,
      page: String(targetPage),
      pageSize: String(pageSize),
      sort,
    });
    if (grouped) params.set("series", "1");
    if (kindNames[view]) params.set("kind", view);
    for (const rootId of rootFilter) params.append("root", rootId);
    if (category) params.set("category", category);
    if (Object.values(tagRules).some(v => v.length)) params.set("tagRules", JSON.stringify(tagRules));
    if (ext) params.set("ext", ext);
    if (duration) params.set("duration", duration);
    if (captureUnknown && dateField === "captured")
      params.set("captureUnknown", "1");
    else {
      if (createdFrom)
        params.set(
          dateField === "captured" ? "capturedFrom" : "createdFrom",
          createdFrom,
        );
      if (createdTo)
        params.set(
          dateField === "captured" ? "capturedTo" : "createdTo",
          createdTo,
        );
    }
    if (onlyFavorites) params.set("favorite", "1");
    return params;
  }
  const [listError,setListError]=useState(''),[auxiliaryError,setAuxiliaryError]=useState('');
  useFeedbackToast(listError, {source: '素材管理'});
  useFeedbackToast(auxiliaryError, {source: '素材管理'});
  const browseKey = useRef("");
  browseKey.current = assetParams().toString();
  // Bind restoration to the first committed query after session hydration.
  // A different filter, page, or library invalidates it even before the list arrives.
  const restoreKey = JSON.stringify([projectLibraryId, browseKey.current, q]);
  React.useLayoutEffect(() => {
    const pending = pendingBrowse.current;
    if (!ready || !pending) return;
    if (!memory.location || (pending.key !== undefined && pending.key !== restoreKey)) {
      pendingBrowse.current = null;
    } else {
      pending.key = restoreKey;
    }
  }, [ready, memory.location, restoreKey]);
  // Scroll only after React has committed this response's rows. A frame callback
  // can otherwise run while the previous empty list is still mounted.
  React.useLayoutEffect(() => {
    const pending = pendingBrowse.current;
    if (!pending || pending.rows !== assets || pending.key !== restoreKey) return;
    pendingBrowse.current = null;
    const {position} = pending;
    window.scrollTo(0,offset(position.scroll));
    document.querySelector('main')?.scrollTo(0,offset(position.main));
    document.querySelector('.results')?.scrollTo(offset(position.x),offset(position.y));
    resultsBodyRef.current?.scrollTo(offset(position.left),offset(position.top));
  }, [assets, restoreKey]);
  // Assets can arrive before the projects list. Keep the restoration scope
  // stable while the URL identity is being validated. This never issues a request.
  const previewProject = projectsKnown ? activeProject : addressProject() ?? activeProject;
  const previewContext = view + ':' + previewProject + ':' + browseKey.current;
  const mediaVideo = useRef<HTMLVideoElement>(null);
  const previewAsset = mediaPreview?.scope === previewContext ? mediaPreview.asset : null;
  useEffect(() => setMediaPreview(null), [previewContext]);
  function openAssetPreview(asset: Asset) {
    if (['photo', 'video'].includes(asset.kind)) setMediaPreview({asset, scope: previewContext});
  }
  const [categoryChoicesRevision, setCategoryChoicesRevision] = useState(0);
  const facetQuery = assetParams(1).toString();
  useEffect(() => {
    let live = true;
    if (["storyboard", "comic", "promptTemplates", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "projectUsage"].includes(view)) return;
    const timer = setTimeout(() => {
      void loadTagFacets(new URLSearchParams(facetQuery), api).then(result => {
        if (live) setFilterTags(result.items);
      }).catch(() => {
        if (live) setNotice("标签数量暂未更新，已保留现有选项；可点击刷新重试");
      });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [facetQuery, categoryChoicesRevision]);
  useEffect(() => {
    if (category && allCategories.length && !allCategories.some(c => c.id === category)) { setCategory(""); setPage(1); }
  }, [allCategories, category]);
  useEffect(() => {
    if (!categoryChoicesRevision) return;
    let live = true;
    // Schedule after the list has committed; category statistics never hold its loading mask open.
    const timer = setTimeout(() => {
      void api<(DirectoryOption & { id: string; name: string })[]>("/categories" + (view === "missing" ? "?view=missing" : "")).then(categories => {
        if (live) setAllCategories(categories.filter(c => c.id !== "uncategorized"));
      }).catch(() => {
        if (live) setNotice("分类列表暂未更新，已保留现有分类；可点击刷新重试");
      });
    }, 0);
    return () => { live = false; clearTimeout(timer); };
  }, [categoryChoicesRevision, view]);
  /**
   * 重新读取界面数据。
   * `silent: true` 用于后台同步：不显示列表蒙层，避免外部变化引起的刷新把界面
   * 周期性地"变成加载中"（用户会以为一直在读盘）。
   */
  async function refresh(opts: { silent?: boolean; stats?: boolean } = {}) {
    if(opts.stats!==false)void globalStats.refresh();
    if (["storyboard", "comic", "promptTemplates", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "projectUsage"].includes(view)) return;
    if (opts.silent && (backgroundBlocked() || backgroundRequest.current)) return;
    browseRead.current?.abort();
    const controller = new AbortController(); browseRead.current = controller;
    const foreground = !opts.silent;
    const foregroundId = foreground ? ++foregroundRevision.current : 0;
    if (foreground) { foregroundRequests.current++; setRefreshing(true); if(listError&&error===listError)setError(''); setListError(''); }
    else backgroundRequest.current = true;
    const seq = ++requestSeq.current;
    const params = assetParams();
    try {
    // Auxiliary status must not gate or discard a successful primary list.
    void Promise.allSettled([api<Root[]>("/roots",undefined,undefined,{signal:controller.signal}),api<{jobs:Job[];metadata:{pending:number}}>("/jobs",undefined,undefined,{signal:controller.signal})]).then(([rootsRead,jobsRead])=>{
      if(controller.signal.aborted)return;
      if(seq!==requestSeq.current||params.toString()!==browseKey.current)return;
      if(rootsRead.status==='fulfilled')setRoots(rootsRead.value);
      if(jobsRead.status==='fulfilled'){setJobs(jobsRead.value.jobs);setPending(jobsRead.value.metadata.pending);}
      const failures=[rootsRead,jobsRead].filter(r=>r.status==='rejected') as PromiseRejectedResult[];
      setAuxiliaryError(failures.map(r=>r.reason instanceof Error?r.reason.message:'目录或任务信息读取失败').join('；'));
      if(rootsRead.status==='fulfilled'&&jobsRead.status==='fulfilled')lastSync.current={revisions:new Map(rootsRead.value.map(root=>[root.id,Number(root.revision)])),running:jobsRead.value.jobs.filter(j=>j.status==='running').length,pending:jobsRead.value.metadata.pending,primed:true};
    });
    const data = await api<{
        items: Asset[];
        total: number;
        page: number;
        pages: number;
        categories: Stats["categories"];
        groups?: AssetSeries[]; revision?: string; entries?: number; seriesCount?: number;
      }>((params.get("series") === "1" ? "/asset-series?" : "/assets?") + params,undefined,undefined,{signal:controller.signal});
    if (seq !== requestSeq.current || params.toString() !== browseKey.current || (opts.silent && backgroundBlocked())) return;
    setFilterCategories(data.categories);
    setCategoryChoicesRevision(n => n + 1);
    setAssets(data.items);
    setSeriesGroups(data.groups || []);
    setSeriesRevision(data.revision || "");
    setSeriesEntries(data.entries || 0); setSeriesCount(data.seriesCount || 0);
    const freshSelected = data.items.find((a) => a.id === selected?.id);
    if (freshSelected) {
      if (opts.silent) {
        setTagText(freshSelected.tags.join("，"));
        setNote(freshSelected.note);
        setEditCategory(freshSelected.category);
        setEditSub(freshSelected.sub);
        setEditKind(freshSelected.kind);
        setCaptureEdit(freshSelected.captured_ms === null ? "" :
          new Date(freshSelected.captured_ms + 8 * 3600000).toISOString().slice(0, 16));
      }
      setSelected((prev) =>
        prev?.id === freshSelected.id
          ? {
              ...prev,
              ...(opts.silent ? freshSelected : {}),
              captured_ms: freshSelected.captured_ms,
              capture_source: freshSelected.capture_source,
              capture_status: freshSelected.capture_status,
              capture_error: freshSelected.capture_error,
              duration: freshSelected.duration,
              width: freshSelected.width,
              height: freshSelected.height,
              probe: freshSelected.probe,
              error: freshSelected.error,
              online: freshSelected.online,
              file_status: freshSelected.file_status,
              file_checked_ms: freshSelected.file_checked_ms,
              file_check_reason: freshSelected.file_check_reason,
            }
          : prev,
      );
      if (
        selected?.capture_status === "pending" &&
        freshSelected.captured_ms !== null
      ) {
        setCaptureEdit(
          (prev) =>
            prev ||
            new Date(freshSelected.captured_ms! + 8 * 3600000)
              .toISOString()
              .slice(0, 16),
        );
      }
    }
    setTotal(data.total);
    setPages(data.pages);
    setPage(data.page);
    const pending = pendingBrowse.current;
    if (pending) {
      const {position} = pending;
      if (position.page === data.page && pending.key === restoreKey) {
        pending.rows = data.items;
        const item=data.items.find(a=>a.id===position.item);
        if(item)setSelected(item);
        const preview=data.items.find(a=>a.id===position.preview);
        if(preview && ['photo','video'].includes(preview.kind))
          setMediaPreview({asset:preview,scope:previewContext,resumeTime:offset(position.time)});
      } else pendingBrowse.current = null;
    }
    setListError('');
    } catch(e) {
      if(controller.signal.aborted||seq!==requestSeq.current||params.toString()!==browseKey.current)return;
      setListError(e instanceof Error?e.message:'素材列表读取失败');throw e;
    } finally {
      if (foreground) {
        foregroundRequests.current--;
        if (foregroundId === foregroundRevision.current) setRefreshing(false);
      } else backgroundRequest.current = false;
    }
  }
  refreshRef.current = refresh;
  // Full-library inspection is an explicit action, never a page-refresh side effect.
  async function checkFiles() {
    if (fileCheckInFlight.current) return;
    fileCheckInFlight.current = true; setFileChecking(true); setFileCheckFeedback(null);
    try {
      const result = await api<{ checked: number; cached: number; missing: number; deferred?: boolean }>("/maintenance/files", { force:true });
      if (result.deferred) { setFileCheckFeedback({ kind: 'warning', message: '素材任务进行中，本次未执行完整检查，请稍后重试。' }); return; }
      const message = `已检查 ${result.checked} 条，发现 ${result.missing} 条疑似失效，已归入失效素材；未删除任何记录。`;
      setFileCheckFeedback({ kind: 'success', message });
      setEditRevision(n => n + 1);
      try { await refreshRef.current(); }
      catch { setFileCheckFeedback({ kind: 'warning', message: `${message} 页面数据未能更新，请重新读取。` }); }
    } catch (e) { setFileCheckFeedback({ kind: 'error', message: `文件状态检查未完成：${e instanceof Error ? e.message : '请稍后重试'}。素材记录已保留。` }); }
    finally { fileCheckInFlight.current = false; setFileChecking(false); }
  }
  useEffect(() => {
    let current=true;setSessionError('');
    api<LocalSession>("/session")
      .then((s) => {
        if (!current || libraryIdentityChanged) return;
        token = s.token;
        setTrashAvailable(s.trashAvailable);
        setFolderPickerAvailable(s.folderPickerAvailable !== false);
        if (projectLibrary.current !== s.instanceId) {
          const location = readMemory().location ? readProjectLocation(s.instanceId) : emptyProjectLocation;
          projectLibrary.current = s.instanceId;
          setProjectLocation(location);
          const tabProject=loadReload(s.instanceId,viewRef.current);
          setActiveProject(addressProject() === null ? tabProject || location.projectId : "");
          const list=takePosition('list');
          if (list.page) {
            pendingBrowse.current={position:list};
            setRootFilter(stringIds(list.roots)); setCategory(textId(list.category));
            setExt(textId(list.ext)); setDuration(textId(list.duration));
            setCreatedFrom(textId(list.from)); setCreatedTo(textId(list.to));
            setDateField(list.dateField==='captured'?'captured':'created');
            setOnlyFavorites(list.favorites===true);setCaptureUnknown(list.unknown===true);
            setTagRules({all:stringIds(list.all),any:stringIds(list.any),none:stringIds(list.none)});
            setPage(pageNo(list.page));
          }
          setProjectLibraryId(s.instanceId);
        }
        setReady(true);
      })
      .catch(e=>{if(current)setSessionError(e instanceof Error?e.message:'素材库连接未能建立');});
    return()=>{current=false;};
  }, [sessionRetry]);
  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 220);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!ready) return;
    let current=true;setLoading(true);
    refresh({stats:false})
      .catch(e=>{if(current)fail(e);})
      .finally(() => {if(current)setLoading(false);});
    return()=>{current=false;browseRead.current?.abort();};
  }, [
    ready,
    view,
    search,
    searchMode,
    nameOnly,
    grouped,
    pageSize,
    rootFilter,
    category,
    tagRules,
    ext,
    duration,
    createdFrom,
    createdTo,
    dateField,
    captureUnknown,
    sort,
    onlyFavorites,
    page,
  ]);
  // Probe revisions first; keep background work out of active edits and foreground requests.
  useEffect(() => {
    if (!ready || !refreshSeconds) return;
    let live = true, inFlight = false;
    const tick = async () => {
      if (!live || inFlight || backgroundBlocked() || backgroundRequest.current) return;
      inFlight = true;
      try {
        const [r, j] = await Promise.all([
          api<Root[]>("/roots"),
          api<{ jobs: Job[]; metadata: { pending: number } }>("/jobs"),
        ]);
        if (!live || backgroundBlocked()) return;
        const running = j.jobs.filter((x) => x.status === "running").length;
        const seen = lastSync.current;
        const revisionsChanged = r.length !== seen.revisions.size || r.some((root) => seen.revisions.get(root.id) !== Number(root.revision));
        const justFinished = seen.primed && running < seen.running;
        const pendingDropped = seen.primed && j.metadata.pending < seen.pending;
        if (revisionsChanged || justFinished || pendingDropped) {
          await refreshRef.current({ silent: true });
        } else {
          setRoots(r);
          setJobs(j.jobs);
          setPending(j.metadata.pending);
        }
        if (live && !backgroundBlocked()) lastSync.current = {
          revisions: new Map(r.map((root) => [root.id, Number(root.revision)])), running, pending: j.metadata.pending, primed: true,
        };
      } catch {
        // 后台同步失败不打扰用户，下一轮再试
      } finally {
        inFlight = false;
      }
    };
    const t = setInterval(() => void tick(), refreshSeconds * 1000);
    return () => { live = false; clearInterval(t); };
  }, [ready, refreshSeconds]);
  useEffect(() => {
    if(!pendingBrowse.current)setPage(1);
    setChecked(new Set());
  }, [
    view,
    search,
    searchMode,
    nameOnly,
    grouped,
    pageSize,
    rootFilter,
    category,
    tagRules,
    ext,
    duration,
    createdFrom,
    createdTo,
    dateField,
    captureUnknown,
    onlyFavorites,
  ]);
  useEffect(() => {
    if (!selected) return;
    setTagText(selected.tags.join("，"));
    setNote(selected.note);
    setEditCategory(selected.category);
    setEditSub(selected.sub);
    setEditKind(selected.kind);
    setCaptureEdit(
      selected.captured_ms === null
        ? ""
        : new Date(selected.captured_ms + 8 * 3600000)
            .toISOString()
            .slice(0, 16),
    );
    setMediaError("");
    setVideoProxy(false);
    setProxyLoading(false);
  }, [selected?.id]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        setModal(null);
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [busy]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 4000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => { if (memory.display) saveStored('shiguang.volume', volume); }, [volume, memory.display]);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
  }, [volume, playing]);
  function navigate(v: string, fromHistory = false, fromCodexTask = false, leaveChecked = false) {
    if (!Object.hasOwn(viewPaths, v)) return;
    // 分镜页有未保存修改时，先问「保存 / 放弃 / 留着」（STORYBOARD-CHANGE-LOG v1）；选留着就不切换，浏览器后退也退回分镜页。
    if (!leaveChecked && view === "storyboard" && v !== view) {
      void confirmStoryboardLeave().then(ok => { if (ok) navigate(v, fromHistory, fromCodexTask, true); else if (fromHistory) history.pushState({ shiguangView: view }, "", previousSection(view, activeProject)); });
      return;
    }
    if(!fromCodexTask)cancelCodexNavigation();
    if (!fromHistory) {
      const target = pendingProjectVisit.current || activeProject || addressProject() || "";
      const reopenComic = v === "comic" && view === "comic";
      const address = reopenComic ? sectionHash(v, target, "") : libraryAddress(v, target, fromCodexTask);
      if (reopenComic) setComicVisit(n => n + 1);
      if (location.hash !== address) history.pushState({ shiguangView: v }, "", address);
    }
    if (v !== view) {
      forgetReload();
      pendingBrowse.current=null;
      filterMemory.current.set(view, { q, searchMode, nameOnly, rootFilter, category, tagRules, ext, duration, createdFrom, createdTo, dateField, captureUnknown, onlyFavorites });
      const saved = filterMemory.current.get(v);
      setQ(saved?.q || "");
      setSearch(saved?.q || "");
      setSearchMode(saved?.searchMode || searchMode);
      setNameOnly(saved?.nameOnly ?? nameOnly);
      setRootFilter(saved?.rootFilter || []);
      setCategory(saved?.category || "");
      setTagRules(saved?.tagRules || emptyTagRules());
      setExt(saved?.ext || "");
      setDuration(saved?.duration || "");
      setCreatedFrom(saved?.createdFrom || "");
      setCreatedTo(saved?.createdTo || "");
      setDateField(saved?.dateField || "created");
      setCaptureUnknown(saved?.captureUnknown || false);
      setOnlyFavorites(saved?.onlyFavorites || false);
    }
    if (["storyboard", "comic", "promptTemplates", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "projectUsage"].includes(v) || view === "projectUsage" && v !== view) pauseAudition();
    if (v !== "projectAssets") setSeasonSettingsFocus(undefined);
    viewRef.current = v;
    setView(v);
    setRootMenuOpen(false);
    setPage(1);
    setSelected(null);
    setMediaPreview(null);
    setMobileNav(false);
    setLayout(layoutPreferences[v] || defaultLayout(v));
  }
  syncAddress.current = (initial = false, leaveChecked = false) => {
    if (["#/login", "#/account"].includes(location.hash)) return;
    const route = libraryRoute(location.hash);
    const next = route?.view ?? (initial && !location.hash ? viewRef.current : "all");
    const requested = addressProject();
    const target = projectsKnown && requested !== null
      ? projects.find(project => project.id === requested)?.id ?? "" : activeProject;
    if (projectsKnown && requested !== null && !target) setNotice(invalidProject);
    if (target !== activeProject) {
      const previous = previousSection(view, activeProject);
      const destination = location.href;
      const state = history.state;
      // A browser back/forward operation must respect the same draft and busy
      // guards as the project picker, including asynchronous confirmations.
      const resume = () => {
        if (location.hash !== previous) return;
        history.replaceState(state, "", destination);
        syncAddress.current(false, true);
      };
      if (!projectChangeAllowed(target, resume, leaveChecked)) {
        history.replaceState(history.state, "", previous);
        return;
      }
      activateProject(target);
      navigate(next, true, false, true);
    } else if (next !== viewRef.current) {
      navigate(next, true);
    }
    if (requested === null || (projectsKnown && target && target === activeProject)) {
      const canonical = libraryAddress(next, activeProject);
      if (location.hash !== canonical) history.replaceState(history.state, "", canonical);
    }
  };
  useEffect(() => {
    const changed = () => syncAddress.current();
    window.addEventListener('hashchange', changed); window.addEventListener('popstate', changed);
    // Reconcile the current address in case it changed between render and effect setup.
    syncAddress.current(true);
    return () => { window.removeEventListener('hashchange', changed); window.removeEventListener('popstate', changed); };
  }, []);
  function resetBrowserPreferences() {
    forgetReload();
    pendingBrowse.current=null;
    setExpandedNavGroups({ ...groupDefaults }); setNavCollapsed(false); setLayoutPreferences({}); setLayout(defaultLayout(view));
    setSearchMode('all'); setNameOnly(false); setAdvancedFilters(false); setVolume(.7);
    setSort('revealCount'); setSeriesMode(true); setPageSize(60); setCompactActions(true); setDetailsHidden(false); setDetailsWidth(340);
    pendingProjectVisit.current = "";
    clearProjectLocations();
    setProjectLocation(emptyProjectLocation);
    // 剧本正文宽度（ProjectScript）：清掉记忆，并通知已打开的剧本页回到「适中」（剧本组件可能尚未挂载）。
    removeStored('shiguang.scriptWidth.v1'); window.dispatchEvent(new Event('shiguang-browser-preferences-reset'));
    setNotice('导航与浏览偏好已恢复默认，模板、项目和素材数据保留');
  }
  async function patch(a: Asset, patch: unknown) {
    const updated = await api<Asset>("/assets/" + a.id, patch, "PATCH");
    setSelected((prev) => (prev?.id === a.id ? updated : prev));
    setAssets((prev) => prev.map((x) => (x.id === a.id ? updated : x)));
    await refresh();
  }
  function toggleCheck(id: string) {
    setChecked((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }
  function play(a: Asset, automatic = false) {
    if (automatic && !wantsPlayback.current) return;
    if (a.ext === "ncm") {
      setError("NCM 格式暂不支持直接试听，仍可分类及在文件管理器中定位原文件。");
      return;
    }
    video.current?.pause();
    if (window.matchMedia("(min-width: 851px)").matches) setSelected(a);
    if (playing?.id === a.id) {
      if (wantsPlayback.current) pauseAudition();
      else resumeAudition();
      return;
    }
    auditionGeneration.current++;
    playbackIntent(true);
    setPlaying(a);
    setIsPlaying(false);
    setProxy(false);
    setMediaError("");
    setPosition(0);
    setLength(a.duration || 0);
    setInPoint(0); setOutPoint(a.duration || 0); setLoop(false);
  }
  useEffect(() => {
    let live = true;
    if (playing) {
      const generation = auditionGeneration.current;
      audio.current?.load();
      if (wantsPlayback.current) audio.current
        ?.play()
        .catch(e => { if (live && generation === auditionGeneration.current && wantsPlayback.current && e?.name !== "AbortError") { pauseAudition(); setMediaError("播放失败，可生成兼容预览"); } });
    }
    return () => { live = false; };
  }, [playing?.id, proxy]);
  function toggleAudition(active = !wantsPlayback.current) {
    if (!audio.current) return;
    if (active) resumeAudition();
    else pauseAudition();
  }
  function seekAudition(value: number) {
    auditionGeneration.current++;
    const n = Math.max(loop ? inPoint : 0, Math.min(loop && outPoint > inPoint ? outPoint - 0.01 : length, value));
    if (audio.current && Number.isFinite(n)) audio.current.currentTime = n;
    setPosition(n);
  }
  function auditionRange(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > length + 0.01 || end - start < 0.05) return;
    setInPoint(start); setOutPoint(Math.min(length, end));
  }
  const libraryView = !["projects", "projectUsage", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "storyboard", "comic", "promptTemplates", "categoryManagement", "tagManagement", "duplicates", "missing"].includes(view);
  // Search text stays ephemeral. Avoid restoring its page into unrelated results.
  useCapture('list',(libraryView || view==='missing') && ready && !q && !search,()=>{
    // A second reload before the list response must keep the original selection and preview.
    const pending = pendingBrowse.current;
    if (pending?.key === restoreKey) return pending.position;
    const results=document.querySelector('.results'), body=resultsBodyRef.current;
    return {page,roots:rootFilter,category,ext,duration,from:createdFrom,to:createdTo,dateField,
      favorites:onlyFavorites,unknown:captureUnknown,all:tagRules.all,any:tagRules.any,none:tagRules.none,
      scroll:window.scrollY,main:document.querySelector('main')?.scrollTop,
      preview:previewAsset?.id,time:mediaVideo.current?.currentTime,
      item:selected?.id,x:results?.scrollLeft,y:results?.scrollTop,left:body?.scrollLeft,top:body?.scrollTop};
  });

  const auditionContext = useRef({ id: playing?.id, view });
  auditionContext.current = { id: playing?.id, view };
  const auditionQueue = displayedAssets.filter(a => audioAsset(a) && a.ext !== "ncm" && a.online);
  const auditionIndex = auditionQueue.findIndex(a => a.id === (playing?.id || selected?.id));
  async function stepAudition(direction: number, automatic = false) {
    if (!libraryView || stepInFlight.current || (automatic && ((!grouped && auditionIndex < 0) || !wantsPlayback.current))) return false;
    stepInFlight.current = true; setStepping(true);
    const key = browseKey.current;
    const generation = auditionGeneration.current;
    try {
      if (grouped) {
        const params = assetParams();
        params.set("direction", String(direction));
        params.set("currentId", playing?.id || selected?.id || "");
        const result = await api<{ item: Asset | null; page?: number; seriesKey?: string }>("/asset-series/adjacent?" + params);
        if (key !== browseKey.current || generation !== auditionGeneration.current || auditionContext.current.id !== playing?.id || auditionContext.current.view !== view || (automatic && !wantsPlayback.current)) return false;
        if (!result.item) return false;
        pendingAudition.current = result.item.id;
        setSeriesFocus({ key: result.seriesKey!, assetId: result.item.id });
        setPage(result.page!); play(result.item, automatic); return true;
      }
      const next = auditionIndex < 0 ? (direction > 0 ? auditionQueue[0] : auditionQueue.at(-1)) : auditionQueue[auditionIndex + direction];
      if (next) { pendingAudition.current = next.id; play(next, automatic); return true; }
      for (let p = page + direction; p >= 1 && p <= pages; p += direction) {
        const data = await api<{ items: Asset[] }>("/assets?" + assetParams(p));
        if (key !== browseKey.current || generation !== auditionGeneration.current || auditionContext.current.id !== playing?.id || auditionContext.current.view !== view || (automatic && !wantsPlayback.current)) return false;
        const queue = data.items.filter(a => audioAsset(a) && a.ext !== "ncm" && a.online), candidate = direction > 0 ? queue[0] : queue.at(-1);
        if (candidate) { pendingAudition.current = candidate.id; setPage(p); play(candidate, automatic); return true; }
      }
    } catch (e) { fail(e); } finally { stepInFlight.current = false; setStepping(false); }
    return false;
  }
  useEffect(() => {
    if (!pendingAudition.current) return;
    const row = document.querySelector(`[data-asset-id="${pendingAudition.current}"]`);
    if (row) { row.scrollIntoView({ block: "nearest" }); pendingAudition.current = null; }
  }, [playing?.id, assets, seriesAssets]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"]') || target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="combobox"],[role="slider"],[role="menu"],.tag-rule-panel')) return;
      if (e.code === "Space" && !target.closest("button,a")) { e.preventDefault(); if (playing) toggleAudition(); else if (selected && audioAsset(selected)) play(selected); else if (auditionQueue[0] && libraryView) play(auditionQueue[0]); else if (grouped && libraryView && total) void stepAudition(1); }
      if (libraryView && ["ArrowUp", "ArrowDown"].includes(e.key)) { e.preventDefault(); void stepAudition(e.key === "ArrowDown" ? 1 : -1); }
    };
    window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (!loop || !isPlaying || outPoint - inPoint < 0.05) return;
    let frame = 0;
    const tick = () => { const el = audio.current; if (el && (el.currentTime >= outPoint || el.currentTime < inPoint)) { el.currentTime = inPoint; setPosition(inPoint); } frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [loop, inPoint, outPoint, isPlaying, playing?.id]);
  function openOperation(type: Modal) {
    const ids = checked.size ? [...checked] : selected ? [selected.id] : [];
    if (!ids.length) {
      setError("请先选择素材");
      return;
    }
    setOperationIds(ids);
    setName(
      ids.length === 1
        ? (assets.find((a) => a.id === ids[0]) || selected)?.name || ""
        : "",
    );
    setPrefix("");
    setRelative("");
    setDestinationReady(false);
    setConfirmation("");
    setTargetRoot(roots[0]?.id || "");
    setPlans(null);
    setBatchTags("");
    setModal(type);
  }
  function trashAsset(asset: Asset) {
    if (!trashAvailable || !asset.online || busy) return;
    setOperationIds([asset.id]);
    setPlans(null);
    setConfirmation("");
    setError("");
    setModal("trash");
  }
  function moveAsset(asset: Asset) {
    setDestinationReady(false);
    setOperationIds([asset.id]); setTargetRoot(asset.root_id); setRelative("");
    setPlans(null); setConfirmation(""); setError(""); setModal("move");
  }
  async function revealAsset(asset: Asset) {
    const result = await api<{ asset: Asset }>(`/assets/${asset.id}/reveal`, {});
    setAssets(prev => prev.map(a => a.id === asset.id ? result.asset : a));
    setSelected(prev => prev?.id === asset.id ? result.asset : prev);
    await refreshRef.current();
  }
  async function restoredAsset(assetId: string) {
    const updated = await api<Asset>(`/assets/${assetId}`);
    setSelected(previous => previous?.id === assetId ? updated : previous);
    setChecked(previous => new Set([...previous].filter(id => id !== assetId)));
    setEditRevision(n => n + 1);
    // Foreground refresh preserves the separate unsaved note/tag/detail inputs.
    await refreshRef.current();
  }
  const mergeDetails = useMergeDetails({ selected, tagText, note, editCategory, editSub, editKind, captureEdit, editingAsset });
  function beforeAssetMerge(canonicalId: string, donorId: string) {
    if (selected?.id === donorId && (tagText !== selected.tags.join("，") || note !== selected.note || editCategory !== selected.category || editSub !== selected.sub || editKind !== selected.kind || captureEdit !== (selected.captured_ms === null ? "" : new Date(selected.captured_ms + 8 * 3600000).toISOString().slice(0, 16)))) {
      window.alert("被吸收记录有未保存的详情草稿。请先保存或复制并处理草稿，再回来合并；本次没有提交。");
      return false;
    }
    if (editingAsset?.id === donorId) { window.alert("被吸收记录仍在编辑，请先保存并关闭编辑窗口，再合并。"); return false; }
    return true;
  }
  async function mergedAsset(canonicalId: string, donorId: string) {
    const updated = await api<Asset>(`/assets/${canonicalId}`);
    // The GET may outlive its render/modal. Read the latest committed detail
    // snapshot now; a functional selection update alone does not refresh closures.
    const hasDonorDraft = (current: typeof mergeDetails.current) => {
      const detail = current.selected;
      return detail?.id === donorId && (current.tagText !== detail.tags.join("，") || current.note !== detail.note || current.editCategory !== detail.category || current.editSub !== detail.sub || current.editKind !== detail.kind || current.captureEdit !== (detail.captured_ms === null ? "" : new Date(detail.captured_ms + 8 * 3600000).toISOString().slice(0, 16)));
    };
    if (hasDonorDraft(mergeDetails.current) || mergeDetails.current.editingAsset?.id === donorId) setNotice("该记录已被合并。未保存草稿仍保留供复制；旧记录不能再直接保存，请核对保留记录。");
    setSelected(previous => {
      if (previous?.id === canonicalId) return updated;
      if (previous?.id !== donorId) return previous;
      const current = mergeDetails.current;
      // A queued selection not represented by the committed detail snapshot is
      // also preserved; lack of a matching snapshot is not proof of a clean draft.
      return current.selected?.id === donorId && !hasDonorDraft(current) && current.editingAsset?.id !== donorId ? null : previous;
    });
    setChecked(previous => new Set([...previous].filter(id => id !== canonicalId && id !== donorId)));
    setAssets(previous => previous.filter(asset => asset.id !== donorId).map(asset => asset.id === canonicalId ? updated : asset));
    setEditRevision(n => n + 1);
    // Same selected ID does not reset the independent detail draft inputs.
    await refreshRef.current();
  }
  function assetActions(asset: Asset, grid = false) {
    if (view === "missing" || view === "offline") return <div className={"asset-quick-actions" + (grid ? " asset-card-actions" : "")} onClick={e => e.stopPropagation()}>
      {['photo', 'video'].includes(asset.kind) && <IconButton icon={asset.kind === 'photo' ? Image : Film} title={'查看素材：' + asset.name} onClick={() => openAssetPreview(asset)}/>}
      {!folderView && <IconButton icon={FilePenLine} title={"修改分类：" + asset.name} onClick={() => setCategoryAsset(asset)}/>}
      <IconButton icon={Search} title={"尝试修复：" + asset.name} disabled={busy || fileChecking} onClick={() => setRepairIds([asset.id])}/>
      <IconButton icon={Trash2} title={"核对并清理库内记录：" + asset.name} disabled={busy || fileChecking} onClick={() => setCleanupIds([asset.id])}/>
    </div>;
    let hasMergeRecord = false; try { hasMergeRecord = readMergePairs(asset.id).length > 0; } catch { hasMergeRecord = true; }
    return <AssetActions asset={asset} grid={grid} compact={compactActions} busy={busy} canTrash={trashAvailable}
      preview={['photo', 'video'].includes(asset.kind) ? () => openAssetPreview(asset) : undefined}
      reveal={() => void run(() => revealAsset(asset))} trash={() => trashAsset(asset)}
      tags={() => setTagAsset(asset)} category={!folderView ? () => setCategoryAsset(asset) : undefined}
      extraCategory={!folderView ? () => setQuickCategory(asset) : undefined}
      move={folderView ? () => moveAsset(asset) : undefined}
      project={() => void run(() => addToProject([asset.id]))} inProject={projectMembers.some(m => m.asset_id === asset.id)}
      favorite={() => void run(() => patch(asset, { favorite: !asset.favorite }))}
      reviewMerge={(hasMergeRecord || selected?.id === asset.id) ? () => setRepairIds([asset.id]) : undefined}/>;
  }
  function operationInput() {
    return {
      ids: operationIds,
      action: modal,
      name,
      prefix,
      rootId: targetRoot,
      relative,
    };
  }
  async function loadHistory() {
    setOps(await api<Operation[]>("/operations"));
  }
  async function openModal(type: Modal) {
    setError("");
    setModal(type);
    if (type === "history") await run(loadHistory);
    if (type === "settings")
      await run(async () => {
        setCache(await api("/cache"));
        const state = await api<MysqlState>("/mysql");
        setMysqlState(state);
        setMysqlForm({
          ...state.config,
          password: "",
        });
      });
  }
  const currentProject = projects.find(project => project.id === activeProject);
  const title =
    view === "projectVideos" ? "生成视频" : view === "projectMusic" ? "项目音乐" : view === "projectAssets" ? "项目资产" : view === "projectScripts" ? "剧本" : view === "comic" ? "漫画分镜" : view === "storyboard" ? "分镜设计" : view === "promptTemplates" ? "提示词模板" : view === "projects" ? (paperTrial ? paperItemLabels.projects : "项目") : view === "projectUsage" ? "素材使用" : view === "duplicates" ? "重复音频" : view === "tagManagement"
      ? "标签管理"
      : view === "categoryManagement"
        ? "分类管理"
        : view === "all"
          ? "全部素材"
          : view === "favorites"
            ? "收藏"
            : view === "review"
              ? "待确认素材"
              : view === "missing" ? "失效素材" : view === "offline"
                ? "离线素材"
                : kindNames[view];
  const count = (v: string) =>
    !stats ? "—" : v === "all"
      ? stats.total
      : v === "favorites"
        ? stats.favorites
        : v === "review"
          ? stats.review
          : v === "missing" ? stats.missing : v === "offline"
            ? stats.offline
            : stats.kinds.find((k) => k.kind === v)?.n || 0;
  const navs: [string, string, LucideIcon][] = [
    ["all", "全部素材", Library],
    ["photo", "摄影照片", Image],
    ["video", "视频素材", Film],
    ["sfx", "音效", AudioLines],
    ["music", "音乐", Music2],
    ["projects", "项目", FolderKanban],
    ["projectUsage", "素材使用", Layers],
    ["projectAssets", "项目资产", Users],
    ["projectScripts", "剧本", ScrollText],
    ["projectVideos", "生成视频", Film],
    ["projectMusic", "项目音乐", ListMusic],
    ["storyboard", "分镜设计", Clapperboard],
    ["comic", "漫画分镜", BookOpen],
    ["promptTemplates", "提示词模板", Sparkles],
    ["favorites", "收藏", Star],
    ["categoryManagement", "分类管理", FolderOpen],
    ["tagManagement", "标签管理", Tag],
    ["duplicates", "重复音频", Copy],
    ["review", "待确认", CircleHelp],
    ["offline", "离线素材", HardDrive],
    ["missing", "失效素材", CircleAlert],
  ];
  const filtersActive = !!(
    q ||
    nameOnly ||
    rootFilter.length ||
    category ||
    Object.values(tagRules).some(v => v.length) ||
    ext ||
    duration ||
    createdFrom ||
    createdTo ||
    captureUnknown ||
    onlyFavorites
  );
  const allChecked =
    displayedAssets.length > 0 && displayedAssets.every((a) => checked.has(a.id));
  useEffect(() => {
    const player = playerRef.current;
    const topbar = topbarRef.current;
    const measure = () => { setPlayerHeight(player ? Math.ceil(player.getBoundingClientRect().height) : 0); setTopbarHeight(topbar ? Math.ceil(topbar.getBoundingClientRect().height) : 72); };
    const observer = new ResizeObserver(measure);
    if (player) observer.observe(player);
    if (topbar) observer.observe(topbar);
    measure();
    return () => observer.disconnect();
  }, [!!playing]);
  function resizeDetails(clientX: number) {
    setDetailsWidth(Math.max(280, Math.min(600, window.innerWidth - 80, window.innerWidth - clientX)));
  }
  const specialPage=loginOpen ? (
      <CloudLoginPage
        auth={cloudAuth}
        onBack={closeLogin}
        onAdvanced={() => {
          closeLogin();
          setModal("settings");
        }}
      />
    ) : uploadTasksOpen ? <UploadTaskEntry key={`${cloudAuth.view?.accountId || "signed-out"}:${cloudAuth.view?.deviceId || ""}:${cloudAuth.view?.sessionId || ""}`} onClose={closeUploadTasks}/> : workspaceOpen ? (
      <CloudWorkspace
        auth={cloudAuth}
        request={api}
        onBack={closeWorkspace}
        onLogin={openLogin}
        onNotice={setNotice}
        initialTab={workspaceInitialTab}
        onOpenUploadTasks={openUploadTasks}
      />
    ) : null;
  // 顶栏里这几样在「新样子（试用）」里换了位置（项目路径进左边，三类任务和文件检查收进「后台任务」），内容不变。
  const projectPathBar = <ProjectPathBar projects={projects} series={projectDirectory?.series ?? []}
              value={activeProject} recent={projectLocation.recent} lastInContainer={projectLocation.lastInContainer}
              disabled={busy || projectVideoBusy || projectUsageBusy || !projectsKnown}
              onSelect={selectKnownProject} onManage={() => navigate("projects")}/>;
  const updreamTaskEntry = <UpdreamTaskEntry request={api} onSummary={paperTrial ? onUpdreamSummary : undefined} onView={async(projectId:string,videoId?:string)=>{
            if(!projectId||!selectKnownProject(projectId))return;
            if(videoId)setFileTaskVideoFocus(p=>({projectId,videoId,request:(p?.request||0)+1}));
            navigate('projectVideos');
          }}/>;
  const fileTaskEntry = <FileTaskEntry request={api} onSummary={paperTrial ? onFileSummary : undefined} onView={async(projectId,videoId)=>{
            if(projectId){if(!selectKnownProject(projectId))return;if(videoId)setFileTaskVideoFocus(p=>({projectId,videoId,request:(p?.request||0)+1}));navigate('projectVideos');}
            else {navigate('all');const ticket=codexNavigation.current;if(videoId){try{const asset=await api<Asset>(`/assets/${encodeURIComponent(videoId)}`);if(ticket!==codexNavigation.current||viewRef.current!=='all')return;setSelected(asset);setDetailsHidden(false);}catch(e){if(ticket===codexNavigation.current)fail(e);}}}
          }}/>;
  const fileCheckEntry = (
          <div className="file-check-entry">
            <button className="plain file-check-button" aria-label="检查文件状态" aria-busy={fileChecking || undefined} aria-describedby={fileCheckFeedback ? 'file-check-feedback' : undefined} disabled={!ready || fileChecking} title={fileChecking ? '正在核对整个素材库，可切换栏目；请勿重复发起。' : '手动完整检查整个素材库的文件状态，可能耗时；不会删除原文件或记录。'} onClick={() => void checkFiles()}>
              <RefreshCw size={16} className={fileChecking ? 'spin' : ''} aria-hidden="true"/>
              <span className="file-check-label">{fileChecking ? '检查中…' : '检查文件状态'}</span>
            </button>
            {fileCheckFeedback && <div id="file-check-feedback" className="file-check-feedback" data-kind={fileCheckFeedback.kind} role={fileCheckFeedback.kind === 'error' ? 'alert' : 'status'}>
              {fileCheckFeedback.kind === 'success' ? <Check size={17} aria-hidden="true"/> : <CircleAlert size={17} aria-hidden="true"/>}
              <p>{fileCheckFeedback.message}</p>
              <IconButton icon={X} title="关闭文件检查提示" onClick={() => setFileCheckFeedback(null)}/>
            </div>}
          </div>
  );
  return (
    <><div hidden={!!specialPage} className={"app library-workspace" + (navCollapsed ? " nav-collapsed" : "") + (detailsHidden ? " details-hidden" : "")} style={{ "--details-width": `${detailsWidth}px`, "--player-height": `${playerHeight}px`, "--inspector-top": `${topbarHeight}px` } as React.CSSProperties}>
      {mobileNav && <button className="navigation-scrim" aria-label="关闭导航" onClick={() => setMobileNav(false)}/>}
      {navSettings && <NavigationSettings items={[...navs.map(([id, label]): [string, string] => [id, label]), ["roots", "素材目录"]]} hidden={hiddenNav}
        toggle={id => { setHiddenNav(prev => prev.includes(id) ? prev.filter(v => v !== id) : [...prev, id]); if (view === id) navigate("all"); }}
        memory={memory} setMemory={setMemory} resetBrowserPreferences={resetBrowserPreferences}
        reset={() => setHiddenNav([])} theme={theme} setTheme={setTheme} paperTrial={paperTrial} setPaperTrial={setPaperTrial} refreshSeconds={refreshSeconds} setRefreshSeconds={setRefreshSeconds} storyboardAppearance={storyboardAppearance} setStoryboardAppearance={setStoryboardAppearance} close={closeNavSettings}/>}
      <aside className={"sidebar " + (mobileNav ? "visible" : "")}>
        <div className="brand">
          <span className="brand-icon">
            <Aperture size={25} />
          </span>
          <div className="brand-name">
            <strong>拾光</strong>
            <span>本地素材库</span>
          </div>
          <button className="icon-button sidebar-mobile-close" title="关闭导航" onClick={() => setMobileNav(false)}><X size={18}/></button>
        </div>
        <div className="sidebar-controls">
          <button className="icon-button sidebar-collapse" title={navCollapsed ? "展开侧栏" : "折叠侧栏"} aria-label={navCollapsed ? "展开侧栏" : "折叠侧栏"} aria-expanded={!navCollapsed} onClick={() => setNavCollapsed(v => !v)}>{navCollapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}</button>
          <button className="icon-button" title="界面设置" aria-label="界面设置" onClick={() => setNavSettings(true)}><SlidersHorizontal size={17}/></button>
        </div>
        {(globalStats.error||globalStats.reading&&!stats)&&<div className="sidebar-statistics" role={globalStats.error?'alert':'status'}><span>{globalStats.error?(stats?'数量暂未更新，保留上次确认值':'数量未读到，请重试'):'正在读取数量…'}</span>{globalStats.error&&<button disabled={globalStats.reading} title={globalStats.error} aria-label={globalStats.identityChanged?'刷新页面核对素材库':'重试侧栏数量'} onClick={()=>globalStats.identityChanged?location.reload():void globalStats.refresh()}><RefreshCw size={14}/><span>{globalStats.identityChanged?'核对素材库':'重试'}</span></button>}</div>}
        <div className="sidebar-scroll">
        <nav aria-label="主导航">
          {navigationGroups.map(({ id, label: groupLabel, icon: GroupIcon, items }) => {
            const visibleItems = navs.filter(([value]) => items.includes(value) && !hiddenNav.includes(value))
              .map(([value, itemLabel, Icon]): typeof navs[number] => [value, paperTrial ? paperItemLabels[value] ?? itemLabel : itemLabel, Icon]);
            if (!visibleItems.length) return null;
            const paired = paperTrial && id in paperGroupLabels, label = paired ? paperGroupLabels[id] : groupLabel;
            const expanded = paired ? paperGroup === id : expandedNavGroups[id];
            return <section key={id} className="sidebar-nav-group" aria-label={label}>
              <button type="button" className={"nav-item nav-group-toggle" + (!expanded && items.includes(view) ? " has-current" : "")}
                title={label} aria-label={label} aria-expanded={expanded} aria-controls={`navigation-${id}`}
                onClick={() => paired ? setPaperGroup(current => current === id ? null : id) : setExpandedNavGroups(previous => ({ ...previous, [id]: !previous[id] }))}>
                {paperTrial ? <>
                  <GroupIcon size={18} className="sgp-rail-icon" aria-hidden="true"/>
                  <span>{label}</span>
                  {!expanded && <small className="sgp-group-count">{visibleItems.length}</small>}
                  <ChevronRight size={13} className="nav-group-chevron" aria-hidden="true"/>
                </> : <>
                <ChevronRight size={14} className="nav-group-chevron" aria-hidden="true"/>
                <GroupIcon size={18} aria-hidden="true"/>
                <span>{label}</span>
                </>}
              </button>
              <div id={`navigation-${id}`} className="nav-group-items" hidden={!expanded}>
                {visibleItems.map(([value, itemLabel, Icon]) => <button key={value} type="button"
                  title={itemLabel} aria-label={itemLabel} aria-current={view === value ? "page" : undefined}
                  className={view === value ? "nav-item selected" : "nav-item"} onClick={() => navigate(value)}>
                  <Icon size={19} aria-hidden="true"/>
                  <span>{itemLabel}</span>
                  {!["projects", "projectUsage", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "storyboard", "comic", "promptTemplates", "categoryManagement", "tagManagement", "duplicates"].includes(value) && <small>{count(value).toLocaleString()}</small>}
                </button>)}
              </div>
            </section>;
          })}
        </nav>
        {!hiddenNav.includes("roots") && <>
        <section className="sidebar-nav-group sidebar-roots" aria-label="素材目录">
        <div className="roots-heading">
          <button type="button" className="nav-item nav-group-toggle" aria-label="素材目录" aria-expanded={expandedNavGroups.roots} aria-controls="navigation-roots" title="素材目录"
            onClick={() => setExpandedNavGroups(previous => ({ ...previous, roots: !previous.roots }))}>
            {paperTrial ? <><FolderOpen size={18} className="sgp-rail-icon" aria-hidden="true"/><span>素材目录</span>{!expandedNavGroups.roots && <small className="sgp-group-count">{roots.length}</small>}<ChevronRight size={13} className="nav-group-chevron" aria-hidden="true"/></>
              : <><ChevronRight size={14} className="nav-group-chevron" aria-hidden="true"/><FolderOpen size={18} aria-hidden="true"/><span>素材目录</span></>}
          </button>
          <IconButton icon={FolderPlus} title="管理素材目录" onClick={() => void openModal("folders")}/>
        </div>
        <div id="navigation-roots" className="root-nav nav-group-items" hidden={!expandedNavGroups.roots}>
          {roots.map((r) => (
            <button
              key={r.id}
              title={r.path}
              onClick={() => {
                if (!libraryView) navigate("all");
                setRootFilter(
                  rootFilter.length === 1 && rootFilter[0] === r.id
                    ? []
                    : [r.id],
                );
                setPage(1);
              }}
              className={
                rootFilter.includes(r.id) ? "root-item selected" : "root-item"
              }
            >
              <FolderOpen size={16} />
              <span>{r.name}</span>
              <i className={r.online ? "online-dot" : "offline-dot"} />
            </button>
          ))}
        </div>
        </section>
        </>}
        </div>
        <div className="sidebar-bottom">
          <button title="操作记录" aria-label="操作记录" onClick={() => void openModal("history")}>
            <History size={18} />
            <span>操作记录</span>
          </button>
          <button title="设置与缓存" aria-label="设置与缓存" onClick={() => void openModal("settings")}>
            <Settings size={18} />
            <span>设置与缓存</span>
          </button>
          <div>
            <i className="online-dot" />
            本机 · 不上传素材
          </div>
        </div>
      </aside>
      <main aria-busy={refreshing || showWork || undefined}>
        <header ref={topbarRef} className="topbar library-topbar">
          <IconButton
            icon={Menu}
            title={mobileNav ? "关闭导航" : "展开导航"}
            onClick={() => setMobileNav(!mobileNav)}
          />
          {paperTrial ? <nav className="sgp-path" aria-label="位置">
            <div className="topbar-project-slot">{projectPathBar}</div>
            <span className="sgp-path-sep" aria-hidden="true">/</span>
            <span className="sgp-path-page" aria-current="page">{title}</span>
          </nav> : <div className="breadcrumb">
            {["projects", "projectUsage", "projectAssets", "projectScripts", "projectVideos", "projectMusic", "storyboard", "comic", "promptTemplates"].includes(view) ? "项目设计和管理" : "素材库"}<span>/</span>
            {title}
          </div>}
          <BackgroundReadStatus/>
          {!paperTrial && <div className="topbar-project-slot">{projectPathBar}</div>}
          <div className="topbar-actions">
          <NoticesEntry request={api} onOpenLink={link=>{
            // 有没保存的改动时，切项目要先确认；确认后再切到对应页面。
            if(link.projectId&&!selectKnownProject(link.projectId,false,()=>navigate(link.view)))return false;
            navigate(link.view);
          }}/>
          {paperTrial ? <BackgroundTasks active={taskSummaries.updream.active + taskSummaries.file.active + (codexTasks.overview?.activeCount ?? 0)}
            attention={taskSummaries.updream.attention + taskSummaries.file.attention + codexTasks.unread + (fileCheckFeedback && !fileChecking ? 1 : 0)}
            busyLabel={fileChecking ? "正在检查文件" : undefined} footer={fileCheckEntry}>
            {updreamTaskEntry}
            {/* Updream 入口只在本机登记过任务时才出现（和原来顶栏一样）；收进这里以后留一行说明，免得找不到。 */}
            {!taskSummaries.updream.shown && <span className="sgp-tasks-empty">Updream 视频任务 · 最近没有</span>}
            <CodexTaskEntry controller={codexTasks}/>
            {fileTaskEntry}
          </BackgroundTasks> : <>
          {updreamTaskEntry}
          <CodexTaskEntry controller={codexTasks}/>
          {fileTaskEntry}
          {fileCheckEntry}
          </>}
          {jobs.some(j=>j.type!=="codex-generation"&&["running","queued"].includes(j.status)) && (
            <span className="work-pill" role="status" aria-live="polite">
              <span className="spinner" aria-hidden="true" />
              {jobs.some((j) => j.type !== "codex-generation" && j.status === "running") ? "正在读取文件…" : "正在读取参数…"}
            </span>
          )}
          {libraryView && <button className="icon-button details-toggle" title={detailsHidden ? "显示素材详情" : "隐藏素材详情"} aria-label={detailsHidden ? "显示素材详情" : "隐藏素材详情"} aria-expanded={!detailsHidden} aria-controls="asset-details" onClick={() => { if (detailsHidden && !selected && assets[0]) setSelected(assets[0]); setDetailsHidden(v => !v); }}>{detailsHidden ? <PanelRightOpen size={18}/> : <PanelRightClose size={18}/>}</button>}
          {libraryView && <button className="primary add-root-button" aria-label="添加素材目录" onClick={() => void openModal("folders")}>
            <FolderPlus size={17} />
            <span className="add-root-label">添加素材目录</span>
          </button>}
          <AccountEntry auth={cloudAuth} onLogin={openLogin} onWorkspace={openWorkspace} onNotice={setNotice} />
          </div>
        </header>
        {projectsError && ["projectUsage", "storyboard", "comic", "promptTemplates"].includes(view) && <div className="banner error" role="alert"><span>{projectsError}，项目列表未能更新，已有项目保留。</span><button onClick={refreshProjects}>重试项目列表</button></div>}
        <ProjectAssetWorkspace onOpenScript={() => { setScriptFocus(n => n + 1); navigate("projectScripts"); }} focusProject={projectAssetFocus} openSeasonSettings={seasonSettingsFocus?.projectId === activeProject ? seasonSettingsFocus : undefined} active={view === "projectAssets"} registerProjectSwitchGuard={registerProjectSwitchGuard} request={api} activeProject={activeProject} selectProject={selectKnownProject} refreshSeconds={refreshSeconds} onSettings={() => setNavSettings(true)} onOpenShot={target=>{if(!selectKnownProject(target.projectId))return;setStoryboardShotFocus(previous=>({...target,request:(previous?.request??0)+1}));navigate("storyboard");}}/>
        {ready && <PromptTemplateWorkspace ref={promptWorkspace} active={!specialPage&&view === "promptTemplates"} request={api} refreshSeconds={refreshSeconds} onSettings={() => setNavSettings(true)} projects={projects} activeProject={activeProject} onTaskViewing={codexTasks.viewed}/>}
        <ProjectVideoWorkspace namePrefixFor={namePrefixFor} focusVideo={fileTaskVideoFocus} onBusyChange={setProjectVideoBusy} active={view==="projectVideos"} projectId={activeProject} projects={projects} request={api} onProject={selectKnownProject} onStoryboard={()=>navigate("storyboard")}/>
        <ProjectMusicWorkspace active={view==="projectMusic"} projectId={activeProject} projects={projects} request={api}/>
        {ready && projectsKnown && view === "comic" && <ComicReader key={activeProject + ":" + comicVisit} project={activeProject} library={projectLibraryId} episode={projects.find(p=>p.id===activeProject)?.episode_no} request={api}/>}
        <ScriptAreaWorkspace active={view==="projectScripts"} projectId={activeProject} projects={projectDirectory?.projects ?? projects} series={projectDirectory?.series ?? []} request={api} registerProjectSwitchGuard={registerScriptSwitchGuard} scriptFocus={scriptFocus}/>
        <StoryboardWorkspace projectsKnown={projectsKnown} projectsError={projectsError} request={api} generationFocus={generationFocus} onTaskViewing={codexTasks.viewed} projects={projects} activeProject={activeProject} onAssets={() => {setProjectAssetFocus(p=>({id:activeProject,request:p.request+1}));navigate("projectAssets");}} onProjects={() => navigate("projects")} active={view === "storyboard"} refreshSeconds={refreshSeconds} appearance={storyboardAppearance} onAppearanceChange={setStoryboardAppearance} onSettings={() => setNavSettings(true)} shotFocus={storyboardShotFocus} onDirtyChange={setStoryboardDirty}/>
        {!ready || ["storyboard", "comic", "promptTemplates", "projectAssets", "projectScripts", "projectVideos", "projectMusic"].includes(view) ? null : view === "projects" ? <>
          {directoryError && <div className="banner error" role="alert"><span>{directoryError}</span>{projectLibraryId && <button onClick={refreshProjects}>重试项目目录</button>}</div>}
          {projectDirectory ? <ProjectFolders {...projectFolderSeasonActions} projects={projectDirectory.projects} series={projectDirectory.series}
            seriesChanged={refreshProjects} activeId={activeProject} select={selectKnownProject}
            request={api} changed={projectsChanged} openPage={openProjectPage} libraryId={projectLibraryId}/> :
            !directoryError && <div className="empty" role="status">正在读取项目目录…</div>}
        </> : view === "projectUsage" ? <div className="project-manager">
          <header className="project-heading"><h1>素材使用</h1></header>
          <section className="project-content" aria-label="项目素材篮">
            {currentProject ? <ProjectUsage key={currentProject.id} project={currentProject} request={api}
              revision={projectRevision + editRevision} changed={projectsChanged} play={play} playingId={playing?.id}
              isPlaying={isPlaying} edit={openAssetEditor} stopAudio={pauseAudition} browseLibrary={() => navigate("all")}
              onBusyChange={setProjectUsageBusy}
              headerActions={<AgentShare projectId={currentProject.id} projectName={currentProject.name} disabled={projectUsageBusy}/>}/> :
              projectsKnown ? <div className="project-items-empty project-unselected">
                <FolderKanban size={32} strokeWidth={1.5}/><h2>选择一个项目</h2>
                <button className="plain" onClick={() => navigate("projects")}>去项目页选择</button>
              </div> : !projectsError && <div className="empty" role="status">正在读取项目…</div>}
          </section>
        </div> : view === "duplicates" ? <DuplicateAudioManager request={api} play={play} edit={openAssetEditor} playingId={playing?.id} isPlaying={isPlaying} trash={trashAsset} canTrash={trashAvailable && !busy} revision={editRevision} changed={() => void refreshRef.current().catch(fail)} stopAudio={pauseAudition} runTask={runWith} cleared={ids => { const removed = new Set(ids); setSelected(prev => prev && removed.has(prev.id) ? null : prev); setPlaying(prev => prev && removed.has(prev.id) ? null : prev); setEditRevision(n => n + 1); }}/> : view === "tagManagement" ? (
          <TagManager
            trash={trashAsset}
            canTrash={trashAvailable && !busy}
            edit={openAssetEditor}
            revision={editRevision}
            request={api}
            stopPreview={pauseAudition}
            changed={() => void refreshRef.current().catch(fail)}
            preview={(a) => {
              if (audioAsset(a)) play(a);
              else {
                navigate(a.kind);
                setSelected(a);
              }
            }}
          />
        ) : view === "categoryManagement" ? (
          <FolderBrowser roots={roots} request={api} revision={editRevision} play={play} playingId={playing?.id} isPlaying={auditionActive} tags={setTagAsset} move={moveAsset} addToProject={addToProject} stopAudio={pauseAudition} categories={allCategories}/>
        ) : (
          <div className="library-browser">
            <section className="library-heading">
              <div>
                <h1>{title}</h1>
                <p>
                  <strong>{(listLoading||listError)&&!assets.length?"—":total.toLocaleString()}</strong> 个素材
                  {category && <> · {categoryLabel(category)}</>}
                </p>
              </div>
              <div className="heading-tools">
                <IconButton
                  icon={RefreshCw}
                  title="刷新列表（不扫描硬盘）"
                  onClick={() => void refresh().catch(fail)}
                />
                <button className="plain" disabled={busy} title="打开素材目录与任务，选择对应目录后点击重新扫描" onClick={() => void openModal("folders")}>
                  <FolderOpen size={16} />检查新增文件
                </button>
                <ToolbarPopover label="更多素材操作" icon={MoreHorizontal}>{close => <>
                  <button onClick={() => { close(); window.location.href = "/api/export" + (checked.size ? "?ids=" + [...checked].join(",") : ""); }}><Download size={16}/>导出清单{checked.size ? `（${checked.size} 项）` : ""}</button>
                </>}</ToolbarPopover>
                {(view === "missing" || view === "offline") && <button title="尝试修复所选记录（每次最多50条，仅预览候选）" disabled={busy || !checked.size || fileChecking || checked.size > 50} onClick={() => setRepairIds([...checked])}><Search size={16}/>尝试修复所选</button>}
                {(view === "missing" || view === "offline") && <button className="danger" disabled={!checked.size || fileChecking || checked.size > 200} onClick={() => setCleanupIds([...checked])}><Trash2 size={16}/>清理所选记录</button>}
              </div>
            </section>
            {auxiliaryError&&<div className="banner error" role="alert"><span>{auxiliaryError}。素材列表独立显示，目录或任务信息保留上次确认值。</span><button aria-label="重试目录和任务信息" onClick={()=>void refresh({stats:false}).catch(fail)}>重新读取</button></div>}
            {error && (
              <div className="banner error" role="alert">
                <CircleAlert size={17} />
                <span>{error}</span>
                {listError&&<button aria-label="重试素材列表" onClick={()=>void refresh({stats:false}).catch(fail)}>重新读取列表</button>}
                <IconButton
                  icon={X}
                  title="关闭提示"
                  onClick={() => setError("")}
                />
              </div>
            )}
            <div className="filters search-toolbar" data-expanded={advancedFilters}>
              <KeywordSearch value={q} change={setQ} mode={searchMode} changeMode={setSearchMode} nameOnly={nameOnly} changeNameOnly={setNameOnly}/>
              <CategoryFilter value={category} categories={displayDirectoryOptions(filterCategories, allCategories.length ? allCategories : filterCategories)} onChange={setCategory} formatName={name => name}/>
              <TagRuleFilter value={tagRules} tags={filterTags} change={setTagRules}/>
              <button className="plain advanced-filter-trigger" aria-label="更多筛选" aria-expanded={advancedFilters} aria-controls="advanced-asset-filters" onClick={() => { setAdvancedFilters(v => !v); setRootMenuOpen(false); }}><SlidersHorizontal size={16}/><span>筛选</span>{(rootFilter.length > 0 || ext || duration || createdFrom || createdTo || captureUnknown || onlyFavorites) && <i className="filter-indicator"/>}<ChevronDown size={14}/></button>
            </div>
            <div id="advanced-asset-filters" className="advanced-filters" hidden={!advancedFilters} role="region" aria-label="更多素材筛选">
              <div className="advanced-filter-fields">
              <div className="root-filter" ref={rootMenu}>
                <button
                  className="root-filter-trigger"
                  data-active={rootFilter.length > 0}
                  aria-label="筛选素材目录"
                  aria-expanded={rootMenuOpen}
                  aria-controls="root-filter-options"
                  onClick={() => setRootMenuOpen(!rootMenuOpen)}
                >
                  <FolderOpen size={16} />
                  <span>
                    {rootFilter.length === 0
                      ? "全部目录"
                      : rootFilter.length === 1
                        ? roots.find((r) => r.id === rootFilter[0])?.name ||
                          "已选目录"
                        : `已选 ${rootFilter.length} 个目录`}
                  </span>
                  <ChevronDown size={14} />
                </button>
                {rootMenuOpen && (
                  <div
                    className="root-filter-options"
                    id="root-filter-options"
                    role="group"
                    aria-label="素材目录勾选"
                  >
                    <div className="root-filter-heading">
                      <strong>
                        <FolderOpen size={15} />
                        素材目录 <small>{roots.length}</small>
                      </strong>
                      <button
                        className="text-button"
                        onClick={() => setRootFilter([])}
                      >
                        全部目录
                      </button>
                    </div>
                    <div className="root-filter-list">
                      {roots.length === 0 && <p>暂无素材目录</p>}
                      {roots.map((r) => (
                        <label
                          key={r.id}
                          title={r.path}
                          className={
                            rootFilter.includes(r.id) ? "is-selected" : ""
                          }
                        >
                          <input
                            type="checkbox"
                            checked={rootFilter.includes(r.id)}
                            onChange={(e) =>
                              setRootFilter((prev) =>
                                e.target.checked
                                  ? [...prev, r.id]
                                  : prev.filter((id) => id !== r.id),
                              )
                            }
                          />
                          <span className="directory-icon" aria-hidden="true">
                            <FolderOpen size={18} />
                          </span>
                          <span>
                            <strong>{r.name}</strong>
                            <small>{r.path}</small>
                          </span>
                          <i
                            aria-label={r.online ? "目录在线" : "目录离线"}
                            className={r.online ? "online-dot" : "offline-dot"}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="root-filter-footer">
                      <span>
                        {rootFilter.length
                          ? `已选 ${rootFilter.length} 个目录`
                          : "全部目录"}
                      </span>
                      <button
                        className="root-filter-done"
                        onClick={() => {
                          setRootMenuOpen(false);
                          rootMenu.current?.querySelector("button")?.focus();
                        }}
                      >
                        <Check size={14} />
                        完成
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <select
                aria-label="筛选格式"
                value={ext}
                onChange={(e) => setExt(e.target.value)}
              >
                <option value="">全部格式</option>
                {(stats?.formats??[]).map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选时长"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              >
                <option value="">全部时长</option>
                <option value="short">少于10秒</option>
                <option value="medium">10秒至1分钟</option>
                <option value="long">超过1分钟</option>
                <option value="unknown">时长未读取</option>
              </select>
              <label className="check-label"><input type="checkbox" checked={onlyFavorites} onChange={e => setOnlyFavorites(e.target.checked)}/>仅收藏</label>
            </div>
            <div className="date-filters">
              <span>
                <select
                  aria-label="日期类型"
                  value={dateField}
                  onChange={(e) => {
                    setDateField(e.target.value as "created" | "captured");
                    setCaptureUnknown(false);
                  }}
                >
                  <option value="created">创建日期</option>
                  <option value="captured">拍摄日期</option>
                </select>
                <small>北京时间</small>
              </span>
              <label>
                从
                <input
                  type="date"
                  aria-label={
                    (dateField === "captured" ? "拍摄" : "创建") + "日期起始"
                  }
                  disabled={captureUnknown}
                  value={createdFrom}
                  max={createdTo || undefined}
                  onChange={(e) => setCreatedFrom(e.target.value)}
                />
              </label>
              <label>
                至
                <input
                  type="date"
                  aria-label={
                    (dateField === "captured" ? "拍摄" : "创建") + "日期结束"
                  }
                  disabled={captureUnknown}
                  value={createdTo}
                  min={createdFrom || undefined}
                  onChange={(e) => setCreatedTo(e.target.value)}
                />
              </label>
              {(createdFrom || createdTo || captureUnknown) && (
                <IconButton
                  icon={X}
                  title={
                    "清除" +
                    (dateField === "captured" ? "拍摄" : "创建") +
                    "日期筛选"
                  }
                  onClick={() => {
                    setCreatedFrom("");
                    setCreatedTo("");
                    setCaptureUnknown(false);
                  }}
                />
              )}
              {dateField === "captured" && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={captureUnknown}
                    onChange={(e) => setCaptureUnknown(e.target.checked)}
                  />
                  拍摄时间未知
                </label>
              )}
            </div>
            </div>
            {filtersActive && (
              <div className="active-filter-bar" aria-label="当前筛选条件">
                {rootFilter.map((id) => (
                  <span className="filter-token" key={id}>
                    <FolderOpen size={13} />
                    {roots.find((r) => r.id === id)?.name || "目录"}
                    <IconButton
                      icon={X}
                      title={`取消目录筛选：${roots.find((r) => r.id === id)?.name || id}`}
                      onClick={() =>
                        setRootFilter((prev) =>
                          prev.filter((value) => value !== id),
                        )
                      }
                    />
                  </span>
                ))}
                <KeywordTokens value={q} change={setQ} mode={searchMode}/>
                {nameOnly && <span className="filter-token">仅搜索名称<IconButton icon={X} title="恢复搜索全部字段" onClick={() => setNameOnly(false)}/></span>}
                {category && (
                  <span className="filter-token">
                    {categoryLabel(category)}
                    <IconButton
                      icon={X}
                      title="取消分类筛选"
                      onClick={() => setCategory("")}
                    />
                  </span>
                )}
                {ext && (
                  <span className="filter-token">
                    {ext.toUpperCase()}
                    <IconButton
                      icon={X}
                      title="取消格式筛选"
                      onClick={() => setExt("")}
                    />
                  </span>
                )}
                {(Object.keys(tagRules) as (keyof TagRules)[]).flatMap(group => tagRules[group].map(tag => <span className="filter-token" key={group + tag}><Tag size={13}/>{{all: "包含", any: "任一", none: "排除"}[group]}：{tag}<IconButton icon={X} title={`取消${{all: "包含", any: "任一", none: "排除"}[group]}标签筛选：${tag}`} onClick={() => setTagRules(prev => ({...prev, [group]: prev[group].filter(value => value !== tag)}))}/></span>))}
                {duration && (
                  <span className="filter-token">
                    {
                      (
                        {
                          short: "少于10秒",
                          medium: "10秒至1分钟",
                          long: "超过1分钟",
                          unknown: "时长未知",
                        } as Record<string, string>
                      )[duration]
                    }
                    <IconButton
                      icon={X}
                      title="取消时长筛选"
                      onClick={() => setDuration("")}
                    />
                  </span>
                )}
                {(createdFrom || createdTo || captureUnknown) && (
                  <span className="filter-token">
                    {dateField === "captured" ? "拍摄" : "创建"}：
                    {captureUnknown
                      ? "未知"
                      : `${createdFrom || "不限"} → ${createdTo || "不限"}`}
                    <IconButton
                      icon={X}
                      title="取消日期筛选"
                      onClick={() => {
                        setCreatedFrom("");
                        setCreatedTo("");
                        setCaptureUnknown(false);
                      }}
                    />
                  </span>
                )}
                {onlyFavorites && (
                  <span className="filter-token">
                    <Star size={13} />
                    收藏
                    <IconButton
                      icon={X}
                      title="取消收藏筛选"
                      onClick={() => setOnlyFavorites(false)}
                    />
                  </span>
                )}
                <button className="text-button" onClick={() => {
                  setQ(""); setSearch(""); setSearchMode("all"); setNameOnly(false); setRootFilter([]); setCategory(""); setTagRules(emptyTagRules()); setExt(""); setDuration(""); setCreatedFrom(""); setCreatedTo(""); setCaptureUnknown(false); setOnlyFavorites(false);
                }}>重置筛选</button>
              </div>
            )}
            <div className="content-toolbar">
              <div className="library-results-summary">
                <span className="result-count" role="status">{listLoading ? "搜索中…" : listError&&!assets.length ? "结果未能读取" : `${total.toLocaleString()} 条结果${grouped && seriesCount ? ` · ${seriesCount} 个系列 · ${seriesEntries - seriesCount} 个独立素材` : ""}`}</span>
              </div>
              <div className="library-view-controls">
                {layout === "list" && <div className="segmented series-mode" aria-label="素材分组方式">
                  <button aria-pressed={!seriesMode} onClick={() => setSeriesMode(false)}>平铺</button>
                  <button aria-pressed={seriesMode} onClick={() => setSeriesMode(true)}>同系列分组</button>
                </div>}
                <select
                  aria-label="排序"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="name">名称排序</option>
                  <option value="revealCount">定位次数：从多到少</option>
                  <option value="projectCount">项目使用次数：从多到少</option>
                  <option value="recent">最近修改</option>
                  <option value="createdNewest">创建时间最新</option>
                  <option value="createdOldest">创建时间最早</option>
                  <option value="capturedNewest">拍摄时间最新</option>
                  <option value="capturedOldest">拍摄时间最早</option>
                  <option value="size">文件大小</option>
                </select>
                <div className="segmented">
                  <IconButton
                    icon={List}
                    title="列表视图"
                    active={layout === "list"}
                    onClick={() => setLayout("list")}
                  />
                  <IconButton
                    icon={Grid2X2}
                    title="网格视图"
                    active={layout === "grid"}
                    onClick={() => setLayout("grid")}
                  />
                </div>
                <ToolbarPopover label="显示设置" icon={Settings}>{() => <label className="check-label"><input type="checkbox" aria-label="显示完整操作" checked={!compactActions} onChange={e => setCompactActions(!e.target.checked)}/>显示完整操作</label>}</ToolbarPopover>
              </div>
            </div>
            <div className="workspace">
              <section className="results">
                {checked.size > 0 && view !== "missing" && (
                  <div className="batch-bar">
                    <span>已选 {checked.size} 项</span>
                    <IconButton icon={FolderPlus} title="批量加入当前项目" disabled={busy || checked.size > 200} onClick={() => void run(() => addToProject([...checked]))}/>
                    <IconButton
                      icon={Tag}
                      title="批量设置标签"
                      onClick={() => openOperation("tags")}
                    />
                    <IconButton
                      icon={Star}
                      title="批量收藏"
                      onClick={() =>
                        void runWith("正在处理选中的素材…", async () => {
                          await api("/batch", {
                            ids: [...checked],
                            patch: { favorite: 1 },
                          });
                          await refresh();
                          setNotice("已收藏所选素材");
                        })
                      }
                    />
                    <IconButton
                      icon={FilePenLine}
                      title="批量改名"
                      onClick={() => openOperation("rename")}
                    />
                    <IconButton
                      icon={FolderInput}
                      title="批量移动"
                      onClick={() => openOperation("move")}
                    />
                    <IconButton
                      icon={Trash2}
                      title={`移入${words.trash}`}
                      disabled={!trashAvailable}
                      onClick={() => openOperation("trash")}
                    />
                    <button
                      className="text-button"
                      onClick={() => setChecked(new Set())}
                    >
                      取消选择
                    </button>
                  </div>
                )}
                <div className="results-body" ref={resultsBodyRef}>
                {showTableMask && maskRect && (
                  <div
                    className="table-mask"
                    role="status"
                    aria-live="polite"
                    style={{ top: maskRect.top, left: maskRect.left, width: maskRect.width, height: maskRect.height }}
                  >
                    <span className="spinner spinner-lg" aria-hidden="true" />
                    <p>正在读取…</p>
                  </div>
                )}
                {listLoading && !assets.length ? (
                  <div className="empty">
                    <LoaderCircle className="spin" />
                    <h3>读取素材库</h3>
                  </div>
                ) : listError && !assets.length ? <div className="empty" role="status"><h3>素材列表未能读取</h3><p>请重新读取，当前并未确认素材库为空。</p></div> : !assets.length ? (
                  <div className="empty">
                    <Library size={40} />
                    <h3>
                      {filtersActive
                        ? "没有匹配的素材"
                        : view === "favorites"
                          ? "暂无收藏"
                          : view === "review"
                            ? "暂无待确认素材"
                            : view === "missing" ? "没有待清理的失效素材" : view === "offline"
                              ? "没有离线素材"
                              : "这里还没有素材"}
                    </h3>
                    {!filtersActive && (
                      <button
                        className="plain"
                        onClick={() => void openModal("folders")}
                      >
                        <FolderPlus size={16} />
                        管理目录
                      </button>
                    )}
                  </div>
                ) : layout === "list" ? (
                  <div className={"asset-table" + (view === "missing" ? " missing-assets" : "")}>
                    <div className="table-head">
                      <input
                        aria-label="选择当前显示的素材"
                        type="checkbox"
                        checked={allChecked}
                        onChange={() =>
                          setChecked(
                            allChecked
                              ? new Set()
                              : new Set(displayedAssets.map((a) => a.id)),
                          )
                        }
                      />
                      <span>名称</span>
                      <span>分类</span>
                      <span>时长</span>
                      <span>大小</span>
                      <span className="operations-heading">操作</span>
                    </div>
                    {(() => { const renderAsset = (a: Asset) => {
                      const Icon = kindIcons[a.kind];
                      return (
                        <div
                          key={a.id}
                          data-asset-id={a.id}
                          className={
                            "asset-row " +
                            (selected?.id === a.id ? "selected" : "")
                          }
                          onClick={() => setSelected(a)}
                          onDoubleClick={event => { if (mediaDoubleClick(event)) openAssetPreview(a); }}
                        >
                          <input
                            aria-label={"选择 " + a.name}
                            type="checkbox"
                            checked={checked.has(a.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleCheck(a.id)}
                          />
                          <div className="file-cell">
                            <button
                              className={"file-icon " + a.kind}
                              title={audioAsset(a) ? "试听" : "查看素材"}
                              onClick={(e) => {
                                e.stopPropagation();
                                audioAsset(a) ? play(a) : openAssetPreview(a);
                              }}
                            >
                              {playing?.id === a.id && auditionActive ? (
                                <Pause size={18} />
                              ) : audioAsset(a) ? (
                                <Play size={17} />
                              ) : paperTrial && ["photo", "video"].includes(a.kind) && a.online ? (
                                <RowThumb id={a.id} version={a.mtime} fallback={<Icon size={18} />} />
                              ) : (
                                <Icon size={18} />
                              )}
                            </button>
                            <div>
                              <button className="asset-name-button" title={a.name} onClick={(e) => { e.stopPropagation(); openAssetEditor(a); }}>{a.name}</button>
                              <span>
                                {a.ext.toUpperCase()}
                                <i>·</i>
                                {kindNames[a.kind]}
                                <i>·</i>定位 {a.reveal_count || 0} 次
                                {!!projectUsageCounts[a.id]&&<><i>·</i>已用于 {projectUsageCounts[a.id]} 个项目</>}
                                {projectMembers.some(m => m.asset_id === a.id) && <b className="project-member-badge">已加入项目</b>}
                                {!a.online && <b>离线</b>}
                                {!!a.review && (
                                  <b className="review-text">待确认</b>
                                )}
                              </span>
                              {view === "missing" && <small className="missing-file-info"><span>{a.path}</span><span>{a.file_check_reason} · 上次检查：{a.file_checked_ms ? new Date(a.file_checked_ms).toLocaleString("zh-CN") : "尚未检查"}</span></small>}
                            </div>
                          </div>
                          <div className="category-cell">
                            <span>{displayDirectoryOptions([{ category: a.category, rootId: a.root_id, rootName: roots.find(r => r.id === a.root_id)?.name, n: 1 }], allCategories)[0].category || "待确认"}</span>
                            <small>{a.sub || a.tags.join(" · ") || "—"}</small>
                          </div>
                          <span className="mono">{time(a.duration)}</span>
                          <span className="size-cell">{bytes(a.size)}</span>
                          {assetActions(a)}
                        </div>
                      );
                    }; return grouped ? <SeriesAssetList key={browseKey.current} groups={seriesGroups} assets={assets} query={assetParams().toString()} revision={seriesRevision} request={api} renderAsset={renderAsset} onVisible={setSeriesAssets} focus={seriesFocus}/> : assets.map(renderAsset); })()}
                  </div>
                ) : (
                  <div className="asset-grid">
                    {assets.map((a) => (
                      <article
                        data-asset-id={a.id}
                        className={
                          "asset-card " +
                          (selected?.id === a.id ? "selected" : "")
                        }
                        key={a.id}
                        onClick={() => setSelected(a)}
                        onDoubleClick={event => { if (mediaDoubleClick(event)) openAssetPreview(a); }}
                      >
                        <div className="card-top">
                          <input
                            aria-label={"选择 " + a.name}
                            type="checkbox"
                            checked={checked.has(a.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleCheck(a.id)}
                          />
                        </div>
                        {audioAsset(a) ? (
                          <div className="audio-tile">
                            <button
                              aria-label="试听"
                              onClick={(e) => {
                                e.stopPropagation();
                                play(a);
                              }}
                            >
                              <Play size={28} />
                            </button>
                            <span>{a.ext.toUpperCase()}</span>
                          </div>
                        ) : (
                          <Thumbnail asset={a} />
                        )}
                        <div className="card-info">
                          <button className="asset-name-button" title={a.name} onClick={(e) => { e.stopPropagation(); openAssetEditor(a); }}>{a.name}</button>
                          <span>
                            {kindNames[a.kind]} ·{" "}
                            {a.kind === "photo"
                              ? bytes(a.size)
                              : time(a.duration)}
                          </span>
                          {view === "missing" && <small className="missing-file-info">{a.path}<br/>{a.file_check_reason}</small>}
                        </div>
                        {assetActions(a, true)}
                      </article>
                    ))}
                  </div>
                )}
                </div>
                {/* 素材很少（不论选几条/页都只有一页）且稳定读取完成时不显示分页条，免得「共 N 项 · 第 1 页」停在中间、下面空一大块（UI 审计⑥）。
                    读取中、出错、参数读取中仍显示原提示；超过 20 项（最小每页数量）时照常显示，保留改每页数量的入口。 */}
                {!(!listLoading && !listError && pending === 0 && pages <= 1 && (grouped ? seriesEntries : total) <= 20) && (
                <footer className="pagination">
                  <span>
                    {(listLoading||listError)&&!assets.length?'数量尚未读到':`共 ${total.toLocaleString()} 项`}
                    {grouped && !(listLoading||listError) && <small> · {seriesEntries.toLocaleString()} 个列表条目</small>}
                    {refreshing && (
                      <span className="inline-loading" role="status">
                        <span className="spinner" aria-hidden="true" />读取中…
                      </span>
                    )}
                    {pending > 0 && (
                      <small> · {pending.toLocaleString()} 项参数读取中</small>
                    )}
                  </span>
                  <div className="pagination-options">
                    <label className="page-size-control" title={grouped ? "每条代表一个系列或独立素材；展开后的成员使用相同分页数量" : "每页显示的素材数量"}>
                      <select aria-label="每页显示数量" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); setChecked(new Set()); setSeriesFocus(null); }}>
                        {[20,50,60,100,200].map(size => <option key={size} value={size}>{size} 条/页</option>)}
                      </select>
                    </label>
                    {(listLoading||listError)&&!assets.length?null:<PaginationControls page={page} pages={pages} change={setPage} disabled={loading || refreshing}/>}
                  </div>
                </footer>
                )}
              </section>
              <aside id="asset-details" aria-label="素材详情" aria-hidden={detailsHidden} className={"details " + (selected ? "has-selection" : "")}>
                <div className="details-resizer" role="separator" aria-label="调整详情宽度" aria-orientation="vertical" aria-valuemin={280} aria-valuemax={600} aria-valuenow={detailsWidth} tabIndex={0}
                  onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
                  onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resizeDetails(e.clientX); }}
                  onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
                  onKeyDown={e => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) { e.preventDefault(); setDetailsWidth(n => e.key === "Home" ? 280 : e.key === "End" ? 600 : Math.max(280, Math.min(600, n + (e.key === "ArrowLeft" ? 20 : -20)))); } }}/>
                <div className="details-head">
                  <strong>素材详情</strong>
                    <IconButton
                      icon={X}
                      title="关闭详情"
                      onClick={() => setDetailsHidden(true)}
                    />
                </div>
                {!selected ? (
                  <div className="details-empty">
                    <Aperture size={36} />
                    <span>未选择素材</span>
                  </div>
                ) : (
                  <>
                    <div className="detail-identity">
                      <div className="detail-kicker"><span>{kindNames[selected.kind] || "素材"} / {selected.ext.toUpperCase()}</span><span className={"detail-availability " + (selected.file_status === "online" ? "online" : "")}><i/>{({ online: "文件存在", missing: "疑似失效", offline: "目录离线", unavailable: "无法访问", unknown: "未检查" } as Record<string, string>)[selected.file_status] || "未检查"}</span></div>
                      <h2 title={selected.name}>{selected.name}</h2>
                    </div>
                    <div className="preview">
                      {audioAsset(selected) ? (
                        <>
                          <div className="audio-preview">
                            <button
                              className="preview-play"
                              aria-label={playing?.id === selected.id && auditionActive ? "暂停详情试听" : "播放详情试听"}
                              title={playing?.id === selected.id && auditionActive ? "暂停试听" : "试听音频"}
                              disabled={
                                selected.ext === "ncm" || !selected.online
                              }
                              onClick={() => play(selected)}
                            >
                              {playing?.id === selected.id && auditionActive ? (
                                <Pause size={18} />
                              ) : (
                                <Play size={18} />
                              )}
                            </button>
                            <div className="detail-wave-body">{selected.ext !== "ncm" ? <Wave asset={selected}/> : <span className="detail-audio-unavailable">NCM 暂不支持试听</span>}<div className="detail-audio-time"><span>{playing?.id === selected.id && isPlaying ? "播放中" : playing?.id === selected.id ? "已暂停" : selected.ext.toUpperCase()}</span><span>{playing?.id === selected.id ? time(position) : "00:00"} / {time(selected.duration)}</span></div></div>
                          </div>
                        </>
                      ) : selected.kind === "photo" ? (
                        <button
                          className="image-preview"
                          aria-label={'查看原图：' + selected.name}
                          onClick={() => openAssetPreview(selected)}
                        >
                          <Thumbnail asset={selected} large />
                        </button>
                      ) : selected.online && !previewAsset ? (
                        <video
                          ref={video}
                          key={selected.id + String(videoProxy)}
                          src={`/api/media/${selected.id}/${videoProxy ? "proxy" : "original"}`}
                          poster={`/api/media/${selected.id}/thumb`}
                          controls
                          preload="metadata"
                          onPlay={pauseAudition}
                          onError={() => {
                            setProxyLoading(false);
                            setMediaError(
                              videoProxy
                                ? "兼容预览失败，请检查素材文件"
                                : "当前视频无法直接播放，可生成兼容预览",
                            );
                          }}
                          onLoadedMetadata={() => setProxyLoading(false)}
                        />
                      ) : (
                        <Thumbnail asset={selected} />
                      )}
                      {selected.kind === 'video' && <button type="button" className="plain" aria-haspopup="dialog" onClick={() => openAssetPreview(selected)}>大窗查看原视频</button>}
                      {mediaError && (
                        <div className="preview-error">
                          <span>{mediaError}</span>
                          <button
                            className="text-button"
                            disabled={proxyLoading || !selected.online}
                            onClick={() => {
                              setProxyLoading(true);
                              if (audioAsset(selected)) { auditionGeneration.current++; playbackIntent(true); setProxy(true); }
                              else setVideoProxy(true);
                              setMediaError("");
                              if (
                                audioAsset(selected) &&
                                playing?.id !== selected.id
                              ) {
                                playbackIntent(true); setPlaying(selected);
                              }
                            }}
                          >
                            {proxyLoading ? "预览生成中…" : "生成兼容预览"}
                          </button>
                        </div>
                      )}
                      {proxyLoading && (
                        <div className="preview-status">
                          <LoaderCircle size={15} className="spin" />
                          兼容预览生成中
                        </div>
                      )}
                    </div>
                    <div className="details-content">
                      <div className="detail-project-row"><div><small>当前项目</small><strong title={projects.find(p => p.id === activeProject)?.name || "未选择项目"}>{projects.find(p => p.id === activeProject)?.name || "未选择项目"}</strong></div><IconButton icon={projectMembers.some(m => m.asset_id === selected.id) ? Check : FolderPlus} title={projectMembers.some(m => m.asset_id === selected.id) ? "已加入当前项目" : "加入当前项目"} active={projectMembers.some(m => m.asset_id === selected.id)} disabled={busy || projectMembers.some(m => m.asset_id === selected.id)} onClick={() => void run(() => addToProject([selected.id]))}/></div>
                      <div className="detail-actions">
                        <IconButton
                          icon={Star}
                          title={selected.favorite ? "取消收藏" : "收藏"}
                          active={!!selected.favorite}
                          onClick={() =>
                            void run(() =>
                              patch(selected, { favorite: !selected.favorite }),
                            )
                          }
                        />
                        <IconButton
                          icon={ExternalLink}
                          title="在文件管理器中显示"
                          disabled={busy}
                          onClick={() =>
                            void run(() => revealAsset(selected))
                          }
                        />
                        <IconButton
                          icon={Copy}
                          title="复制原路径"
                          onClick={() =>
                            void run(async () => {
                              await navigator.clipboard.writeText(
                                selected.path,
                              );
                              setNotice("已复制原路径");
                            })
                          }
                        />
                        <IconButton
                          icon={FilePenLine}
                          title="改名"
                          disabled={!selected.online}
                          onClick={() => {
                            setChecked(new Set());
                            setOperationIds([selected.id]);
                            setName(selected.name);
                            setPlans(null);
                            setModal("rename");
                          }}
                        />
                        <IconButton
                          icon={FolderInput}
                          title="移动"
                          disabled={!selected.online}
                          onClick={() => {
                            setChecked(new Set());
                            setOperationIds([selected.id]);
                            setTargetRoot(roots[0]?.id || "");
                            setRelative("");
                            setPlans(null);
                            setModal("move");
                          }}
                        />
                        <IconButton
                          icon={Trash2}
                          title={`移入${words.trash}`}
                          disabled={!trashAvailable || !selected.online}
                          onClick={() => {
                            setOperationIds([selected.id]);
                            setPlans(null);
                            setModal("trash");
                          }}
                        />
                      </div>
                      <div className="detail-facts"><div><small>时长</small><strong>{time(selected.duration)}</strong></div><div><small>文件大小</small><strong>{bytes(selected.size)}</strong></div><div><small>定位次数</small><strong>{selected.reveal_count || 0}<span> 次</span></strong></div></div>
                      <details className="detail-file-info"><summary>文件信息<ChevronDown size={14}/></summary><dl>
                        <dt>文件状态</dt><dd>{({ online: "文件存在", missing: "疑似失效，待人工清理", offline: "目录离线", unavailable: "暂时无法访问", unknown: "尚未检查" } as Record<string, string>)[selected.file_status] || "尚未检查"}</dd>
                        <dt>最后检查</dt><dd>{selected.file_checked_ms ? new Date(selected.file_checked_ms).toLocaleString("zh-CN") : "尚未检查"}</dd>
                        <dt>文件位置打开次数</dt>
                        <dd>{selected.reveal_count || 0} 次</dd>
                        <dt>格式</dt>
                        <dd>{selected.ext.toUpperCase()}</dd>
                        <dt>文件大小</dt>
                        <dd>{bytes(selected.size)}</dd>
                        <dt>时长</dt>
                        <dd>{time(selected.duration)}</dd>
                        <dt>创建时间</dt>
                        <dd>
                          {selected.created_ms === null
                            ? "未知"
                            : new Date(selected.created_ms).toLocaleString(
                                "zh-CN",
                                { timeZone: "Asia/Shanghai", hour12: false },
                              )}
                        </dd>
                        <dt>拍摄时间</dt>
                        <dd>
                          {selected.captured_ms === null
                            ? selected.capture_status === "pending"
                              ? "读取中…"
                              : selected.capture_status === "error"
                                ? "读取失败"
                                : "未知"
                            : new Date(selected.captured_ms).toLocaleString(
                                "zh-CN",
                                { timeZone: "Asia/Shanghai", hour12: false },
                              )}
                        </dd>
                        {selected.capture_source && (
                          <>
                            <dt>时间来源</dt>
                            <dd>{selected.capture_source}</dd>
                          </>
                        )}
                        {selected.width && (
                          <>
                            <dt>尺寸</dt>
                            <dd>
                              {selected.width} × {selected.height}
                            </dd>
                          </>
                        )}
                        <dt>分类状态</dt>
                        <dd>
                          {selected.review ? "待确认" : "已归类"}
                        </dd>
                        <dt>分类依据</dt>
                        <dd>{selected.category}{selected.sub ? " / " + selected.sub : ""}</dd>
                      </dl></details>
                      {selected.error && (
                        <p className="muted-warning">{selected.error}</p>
                      )}
                      {selected.capture_error && (
                        <p className="muted-warning">
                          {selected.capture_error}
                        </p>
                      )}
                      {["photo", "video"].includes(selected.kind) && (
                        <div className="capture-edit">
                          <label className="field">
                            校正拍摄时间（北京时间）
                            <input
                              type="datetime-local"
                              aria-label="校正拍摄时间"
                              value={captureEdit}
                              onChange={(e) => setCaptureEdit(e.target.value)}
                            />
                          </label>
                          <button
                            className="plain"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await patch(selected, {
                                  capturedAt: captureEdit,
                                });
                                setNotice(
                                  captureEdit
                                    ? "已校正素材库中的拍摄时间"
                                    : "已重新读取内嵌拍摄时间",
                                );
                              })
                            }
                          >
                            保存时间
                          </button>
                        </div>
                      )}
                      <h3 className="detail-section-title">{folderView ? "属性与标记" : "分类与标记"}</h3>
                      <label className="field">
                        素材类型
                        <select
                          value={editKind}
                          onChange={(e) => setEditKind(e.target.value)}
                        >
                          {Object.entries(kindNames)
                            .filter(([k]) => k !== "mixed")
                            .map(([k, n]) => (
                              <option key={k} value={k}>
                                {n}
                              </option>
                            ))}
                        </select>
                      </label>
                      {!folderView && <CategoryPairFields key={selected.id + ":" + editRevision} category={editCategory} sub={editSub} categories={allCategories} request={api} disabled={busy}
                        categoryLabel="详情主分类" subLabel="详情子类" onChange={(parent, child) => { setEditCategory(parent); setEditSub(child); }}/>}
                      <label className="field">
                        标签
                        <input
                          placeholder="逗号分隔"
                          value={tagText}
                          onChange={(e) => setTagText(e.target.value)}
                        />
                      </label>
                      <div className="tags">
                        {selected.tags.map((t) => (
                          <span key={t}>{t}</span>
                        ))}
                      </div>
                      <label className="field">
                        备注
                        <textarea
                          aria-label="详情备注"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          rows={3}
                        />
                      </label>
                      <div className="save-actions">
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await patch(selected, {
                                kind: editKind,
                                ...(!folderView ? { category: editCategory, sub: editSub } : {}),
                                tags: tagText.split(/[,，、]/),
                                note,
                              });
                              setNotice("已保存素材信息");
                            })
                          }
                        >
                          <Check size={16} />
                          保存
                        </button>
                        {!!selected.review && <button className="plain" disabled={busy || !selected.online} onClick={() => moveAsset(selected)}><FolderInput size={16}/>移动到分类</button>}
                      </div>
                      {selected.kind === "music" && (
                        <>
                          <button
                            className="plain"
                            onClick={() => setShowMusicAI(!showMusicAI)}
                          >
                            <Sparkles size={16} />
                            {showMusicAI ? "收起音乐分析" : "分析音乐属性"}
                          </button>
                          {showMusicAI && (
                            <MusicAnalysisPanel
                              key={selected.id}
                              asset={selected}
                              request={api}
                              disabled={busy}
                              adopt={(names, description) => {
                                const merged = [
                                  ...new Set([
                                    ...tagText
                                      .split(/[,，、]/)
                                      .map((t) => t.trim())
                                      .filter(Boolean),
                                    ...names,
                                  ]),
                                ];
                                if (merged.length > 40) {
                                  setError("采用后超过 40 个标签，请减少勾选");
                                  return false;
                                }
                                if (
                                  description &&
                                  (note + "\n" + description).length > 4000
                                ) {
                                  setError("备注过长，请先精简备注");
                                  return false;
                                }
                                setTagText(merged.join("，"));
                                if (description && !note.includes(description))
                                  setNote(
                                    note
                                      ? note + "\n" + description
                                      : description,
                                  );
                                return true;
                              }}
                            />
                          )}
                        </>
                      )}
                      <div className="path-box">{selected.path}</div>
                      <ProjectHistory assetId={selected.id} request={api} revision={projectRevision}/>
                    </div>
                  </>
                )}
              </aside>
            </div>
            <div className="task-status">
              {jobs.some((j) => j.status === "running") ? (
                <>
                  <LoaderCircle size={14} className="spin" />
                  {jobs.some(j => j.type === "cleanup" && j.status === "running") ? "检查素材中 · 已检查" : "扫描中 · 已发现"}{" "}
                  {jobs
                    .filter((j) => j.status === "running")
                    .reduce((n, j) => n + j.count, 0)
                    .toLocaleString()}{" "}
                  项
                </>
              ) : (
                <>
                  <span className="online-dot" />
                  索引已保存
                </>
              )}
              <button onClick={() => void openModal("folders")}>
                查看任务
              </button>
            </div>
          </div>
        )}
      </main>
      {repairIds && <OfflineRepairDialog key={repairIds.join(",")} ids={repairIds} assets={assets} roots={roots} request={api} close={() => setRepairIds(null)} restored={id => { void restoredAsset(id).catch(fail); }} beforeMerge={beforeAssetMerge} merged={(canonical, donor) => { void mergedAsset(canonical, donor).catch(fail); }}/>}
      {cleanupIds && <MissingCleanupDialog key={cleanupIds.join(",")} ids={cleanupIds} request={api} close={() => setCleanupIds(null)} changed={async (result: CleanupResult) => {
        const removed = new Set(result.removedIds);
        setSelected(prev => prev && removed.has(prev.id) ? null : prev);
        setPlaying(prev => prev && removed.has(prev.id) ? null : prev);
        setChecked(prev => new Set([...prev].filter(id => !removed.has(id))));
        setEditRevision(n => n + 1); await refreshRef.current();
        setNotice(`已清理 ${result.removed} 条失效记录，元数据已备份`);
      }}/>}
      {tagAsset && <QuickTagDialog key={tagAsset.id} asset={tagAsset} request={api} close={() => setTagAsset(null)}
        changed={() => void run(async () => {
          const updated = await api<Asset>(`/assets/${tagAsset.id}`);
          syncDetailFields(updated);
          setSelected(prev => prev?.id === updated.id ? updated : prev);
          setPlaying(prev => prev?.id === updated.id ? updated : prev);
          setEditRevision(prev => prev + 1);
          await refreshRef.current();
          setNotice("素材标签已更新");
        })}/>}
      {categoryAsset && <AssetCategoryDialog key={categoryAsset.id} asset={categoryAsset} request={api}
        close={() => setCategoryAsset(null)} changed={async updated => {
          syncDetailFields(updated);
          setAssets(prev => prev.map(a => a.id === updated.id ? updated : a));
          setSelected(prev => prev?.id === updated.id ? updated : prev);
          setPlaying(prev => prev?.id === updated.id ? updated : prev);
          setEditRevision(prev => prev + 1);
          await refreshRef.current();
          setNotice(updated.review && !updated.confirmed ? "分类已保存，待确认状态保持不变" : "素材分类已保存");
        }}/>}
      {editingAsset && <AssetEditDialog
        key={editingAsset.id}
        asset={editingAsset}
        legacyCategories={!folderView}
        request={api}
        close={closeAssetEditor}
        play={play}
        changed={async (updated) => {
          syncDetailFields(updated);
          setAssets(prev => prev.map(a => a.id === updated.id ? updated : a));
          setSelected(prev => prev?.id === updated.id ? updated : prev);
          setPlaying(prev => prev?.id === updated.id ? updated : prev);
          setEditRevision(prev => prev + 1);
          await refreshRef.current();
        }}
      />}
      {quickCategory && (
        <QuickCategoryDialog
          asset={quickCategory}
          request={api}
          close={() => setQuickCategory(null)}
          changed={() => {
            void refreshRef.current().catch(fail);
            setNotice("已添加分类，原分类保留");
          }}
        />
      )}
      {previewAsset && <MediaViewer target={assetMediaView(previewAsset)} label="素材原图或视频预览" videoRef={mediaVideo} initialTime={mediaPreview?.resumeTime} autoPlay={mediaPreview?.resumeTime===undefined} onClose={() => setMediaPreview(null)} onPlay={pauseAudition}
        repairLabel="返回素材详情核对" onRepair={() => { setSelected(previewAsset); setDetailsHidden(false); }}/>}
      {playing && (
        <div ref={playerRef} className="player audition-player">
          <AuditionControls asset={playing} playing={auditionActive} position={position} length={length} volume={volume} inPoint={inPoint} outPoint={outPoint} loop={loop}
            toggle={toggleAudition} seek={seekAudition} previous={() => void stepAudition(-1)} next={() => void stepAudition(1)}
            hasPrevious={libraryView && !stepping && (grouped ? total > 1 : (auditionIndex > 0 || page > 1 || (auditionIndex < 0 && auditionQueue.length > 0)))}
            hasNext={libraryView && !stepping && (grouped ? total > 1 : (auditionIndex < auditionQueue.length - 1 || page < pages))}
            setVolume={setVolume} setRange={auditionRange} setLoop={changeLoop}
            continuous={continuous} setContinuous={changeContinuous} canContinue={libraryView}
            favorite={() => void run(async () => { const current = await api<Asset>("/assets/" + playing.id); const updated = await api<Asset>("/assets/" + playing.id, { favorite: !current.favorite }, "PATCH"); setPlaying(updated); await refreshRef.current(); })}
            close={() => { pauseAudition(); setPlaying(null); setLoop(false); setMediaError(""); }}/>
          {mediaError && <div className="audition-error" role="alert"><span>{mediaError}</span><button className="text-button" disabled={proxyLoading || proxy} onClick={() => { auditionGeneration.current++; playbackIntent(true); setProxyLoading(true); setMediaError(""); setProxy(true); }}>生成兼容预览</button></div>}
          <audio
            ref={audio}
            src={`/api/media/${playing.id}/${proxy ? "proxy" : "original"}`}
            onPlay={() => { if (!wantsPlayback.current) { audio.current?.pause(); return; } setIsPlaying(true); }}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={() => { const el = audio.current; if (el && loop && outPoint > inPoint && el.currentTime >= outPoint) el.currentTime = inPoint; setPosition(el?.currentTime || 0); }}
            onEnded={() => {
              setIsPlaying(false);
              if (!wantsPlayback.current) return;
              if (loop && outPoint > inPoint && audio.current) { audio.current.currentTime = inPoint; resumeAudition(); }
              else if (continuous && libraryView) {
                const generation = auditionGeneration.current;
                void stepAudition(1, true).then(advanced => {
                  if (!advanced && generation === auditionGeneration.current && audio.current?.ended) playbackIntent(false);
                });
              } else playbackIntent(false);
            }}
            onLoadedMetadata={() => {
              setLength(
                Number.isFinite(audio.current?.duration)
                  ? audio.current!.duration
                  : 0,
              );
              const duration = Number.isFinite(audio.current?.duration) ? audio.current!.duration : 0;
              setOutPoint(prev => prev > 0 ? Math.min(prev, duration) : duration);
              setInPoint(prev => Math.min(prev, Math.max(0, duration - 0.05)));
              setProxyLoading(false);
            }}
            onError={() => {
              pauseAudition();
              setProxyLoading(false);
              setMediaError(
                proxy
                  ? "兼容预览失败，请检查素材文件"
                  : "浏览器无法直接播放，可生成兼容预览",
              );
            }}
          />
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setModal(null);
          }}
        >
          <section
            className={"modal " + (modal === "folders" ? "library-folders-dialog" : modal === "zoom" ? "zoom-modal" : modal === "move" ? "move-modal" : "")}
            role="dialog"
            aria-modal="true"
            aria-label={
              {
                folders: "素材目录与任务",
                history: "操作记录",
                settings: "设置与缓存",
                rename: "重命名素材",
                move: "移动素材",
                trash: `移入${words.trash}`,
                tags: "批量标签",
                zoom: "照片预览",
              }[modal]
            }
          >
            <div className="modal-head">
              <h2>
                {
                  {
                    folders: "素材目录与任务",
                    history: "操作记录",
                    settings: "设置与缓存",
                    rename: "重命名素材",
                    move: "移动素材",
                    trash: `移入${words.trash}`,
                    tags: "批量设置标签",
                    zoom: "照片预览",
                  }[modal]
                }
              </h2>
              <IconButton
                icon={X}
                title="关闭窗口"
                disabled={busy}
                onClick={() => setModal(null)}
              />
            </div>
            <div className="modal-body">
              {modal === "folders" && (
                <>
                  <div className="add-folder library-folder-picker">
                    <select
                      aria-label="新增目录类型"
                      value={folderKind}
                      onChange={(e) => setFolderKind(e.target.value)}
                    >
                      {Object.entries(kindNames).map(([k, n]) => (
                        <option key={k} value={k}>
                          {n}
                        </option>
                      ))}
                    </select>
                    <button
                      className="primary"
                      disabled={busy || !folderPickerAvailable}
                      title={folderPickerAvailable ? "选择素材文件夹" : "此平台请使用下方绝对路径添加目录"}
                      onClick={() =>
                        void run(async () => {
                          const selection = await api<{ cancelled?: boolean }>("/folders/choose", { kind: folderKind });
                          if (selection.cancelled) return;
                          await refresh();
                          setNotice("已登记目录，开始扫描"); await loadAllRoots();
                        })
                      }
                    >
                      <FolderPlus size={17} />
                      {busy ? "等待文件夹选择…" : "选择文件夹"}
                    </button>
                  </div>
                  <div className="folder-path-entry"><label className="library-folder-path-field"><span>文件夹绝对路径</span><input aria-label="素材文件夹绝对路径" dir="ltr" placeholder="例如 D:\素材\音乐 或 /Volumes/素材" value={folderPath} onChange={e => setFolderPath(e.target.value)}/></label><button className="plain" disabled={busy || !hasPastedPath(folderPath)} onClick={() => void run(async () => { await api("/roots", { path: pastedPath(folderPath), kind: folderKind }); setFolderPath(""); await refresh(); await loadAllRoots(); setNotice("已登记目录，开始扫描"); })}><FolderPlus size={16}/>添加路径</button></div>
                  {allRoots.map((r) => (
                    <div className={"folder-record" + (r.retired ? " is-retired" : "")} key={r.id}>
                      <FolderOpen size={21} />
                      <div className="library-folder-info">
                        <strong>
                          {r.name}
                          {!r.retired && <small>{kindNames[r.kind]}</small>}
                        </strong>
                        <p className="library-folder-path" title={r.path} dir="ltr">{r.path}</p>
                        <span>{r.retired ? "已注销（可恢复）" : r.online ? "在线" : "离线"}</span>
                        <small className="root-management-info">{r.managed_added_ms ? `加入管理：${new Date(r.managed_added_ms).toLocaleString("zh-CN")}` : "历史加入时间未知"}{r.management_order ? ` · 保留顺序 ${r.management_order}` : ""}</small>
                      </div>
                      <div className="folder-actions">
                        {!r.retired && (
                          <button
                            className="plain"
                            disabled={busy || rootScanning(r.id)}
                            onClick={() =>
                              void runWith("正在扫描素材目录…", async () => {
                                await api("/roots/" + r.id + "/scan", {});
                                await refresh();
                              })
                            }
                          >
                            {rootScanning(r.id) ? (
                              <>
                                <span className="spinner" aria-hidden="true" />
                                扫描中…
                              </>
                            ) : (
                              <>
                                <RefreshCw size={15} />
                                重新扫描
                              </>
                            )}
                          </button>
                        )}
                        <button
                          className="plain"
                          disabled={busy}
                          title="改显示名、改目录类型，或填入新位置完成迁移"
                          onClick={() => setRootEdit(rootEdit?.id === r.id ? null : { id: r.id, name: r.name, kind: r.kind, path: r.path })}
                        >
                          <Pencil size={15} />
                          {r.retired ? "查看" : "编辑"}
                        </button>
                        {r.retired ? (
                          <>
                            <button
                              className="primary"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  await api("/roots/" + r.id + "/restore", {});
                                  await loadAllRoots();
                                  await refresh();
                                  setNotice("已恢复登记，并开始重新扫描");
                                })
                              }
                            >
                              <RotateCcw size={15} />
                              恢复
                            </button>
                            <button
                              className="plain"
                              disabled={busy}
                              title="备份并移除目录的管理记录，不删除原文件"
                              onClick={() =>
                                void run(async () => {
                                  const preview = await api("/roots/" + r.id + "/removal-preview", {}) as { confirmation: string; assets: number; favorites: number; tagged: number; notes: number; projectLinks: number; timelines: number; invalidatedImports: number };
                                  if (!window.confirm(`移除「${r.name}」的管理记录？\n\n素材索引：${preview.assets} 条\n含标签：${preview.tagged} 条 · 备注：${preview.notes} 条 · 收藏：${preview.favorites} 条\n项目关联：${preview.projectLinks} 条 · 时间线：${preview.timelines} 条\n\n将先备份元数据，再清理上述管理记录。项目和时间线本身保留，对应引用变为未匹配；涉及的旧导入将不能撤销（${preview.invalidatedImports} 条）。\n\n硬盘上的原文件不会删除。确认继续？`)) return;
                                  const result = await api("/roots/" + r.id, { confirmation: preview.confirmation }, "DELETE") as { removedAssets: number; backup: string };
                                  await loadAllRoots();
                                  setSelected(prev => prev?.root_id === r.id ? null : prev);
                                  if (playing?.root_id === r.id) { pauseAudition(); setPlaying(null); }
                                  setEditingAsset(prev => prev?.root_id === r.id ? null : prev);
                                  setChecked(new Set());
                                  setRootFilter(prev => prev.filter(id => id !== r.id));
                                  setPage(1);
                                  setEditRevision(n => n + 1);
                                  await refresh();
                                  setNotice(`已移除 ${result.removedAssets} 条管理记录，原文件未删除。元数据备份：${result.backup}`);
                                })
                              }
                            >
                              <Trash2 size={15} />
                              移除管理记录
                            </button>
                          </>
                        ) : (
                          <button
                            className="plain"
                            disabled={busy}
                            title="不再扫描与监听这个目录；文件与素材标签都保留，可随时恢复"
                            onClick={() =>
                              void run(async () => {
                                if (!window.confirm(`仅注销「${r.name}」？\n\n· 不会删除任何文件\n· 不会删除素材的标签、备注与项目关联\n· 该目录将不再被扫描与监听，之后可随时恢复`)) return;
                                await api("/roots/" + r.id + "/retire", {});
                                if (playing?.root_id === r.id) { pauseAudition(); setPlaying(null); }
                                setSelected(prev => prev?.root_id === r.id ? null : prev);
                                setEditingAsset(prev => prev?.root_id === r.id ? null : prev);
                                setChecked(new Set());
                                setRootFilter(prev => prev.filter(id => id !== r.id));
                                if (allCategories.some(c => c.id === category && c.rootId === r.id)) setCategory("");
                                setPage(1);
                                setEditRevision(n => n + 1);
                                await loadAllRoots();
                                await refresh();
                                setNotice("已注销，该目录素材已隐藏，文件与标签保留，可恢复");
                              })
                            }
                          >
                            <Power size={15} />
                            注销
                          </button>
                        )}
                      </div>
                      {!r.retired && !r.online && (
                        <p className="folder-warn">
                          ⚠️ 这个目录现在找不到（可能被改名、搬走或磁盘未挂载）。文件与素材标签都没有被改动：
                          在「编辑」里填入它的新位置即可完成迁移（保持同一批素材与全部属性），或选择「注销」。
                        </p>
                      )}
                      {rootEdit?.id === r.id && (
                        <div className="folder-edit">
                          <label>
                            显示名
                            <input aria-label="目录显示名" value={rootEdit.name} onChange={(e) => setRootEdit({ ...rootEdit, name: e.target.value })} />
                          </label>
                          <label>
                            目录类型
                            <select aria-label="目录类型" value={rootEdit.kind} onChange={(e) => setRootEdit({ ...rootEdit, kind: e.target.value })}>
                              {Object.entries(kindNames).map(([k, n]) => (
                                <option key={k} value={k}>{n}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            目录绝对路径（改动即为迁移：保持同一批素材与全部标签）
                            <input aria-label="目录绝对路径" value={rootEdit.path} onChange={(e) => setRootEdit({ ...rootEdit, path: e.target.value })} />
                          </label>
                          <div className="folder-edit-actions">
                            <button
                              className="primary"
                              disabled={busy || !rootEdit.name.trim() || !hasPastedPath(rootEdit.path)}
                              onClick={() =>
                                void runWith("正在迁移目录位置…", async () => {
                                  const next = pastedPath(rootEdit.path);
                                  const moved = next !== r.path;
                                  const metaChanged = rootEdit.name !== r.name || rootEdit.kind !== r.kind;
                                  if (metaChanged) await api("/roots/" + r.id, { name: rootEdit.name, kind: rootEdit.kind }, "PATCH");
                                  if (moved) {
                                    let answer = await api<RelocateResult>("/roots/" + r.id + "/relocate", { path: next });
                                    if (answer.needsConfirm) {
                                      const detail = (answer.warnings || []).map((w) => "· " + w).join("\n");
                                      const percent = Math.round((answer.matchRatio ?? 0) * 100);
                                      if (!window.confirm(`迁移前检查发现异常：\n\n${detail}\n\n重合度 ${percent}%（${answer.matched}/${answer.total}）\n目标：${answer.newPath}\n\n仍然迁移？`)) return;
                                      answer = await api<RelocateResult>("/roots/" + r.id + "/relocate", { path: next, confirm: true });
                                    }
                                    const rep = answer.report;
                                    setNotice(
                                      answer.ok === false
                                        ? `迁移完成但需核对：失联 ${rep?.missing ?? 0}、冲突 ${rep?.conflicts ?? 0}${answer.rolledBack ? "（已回滚到原路径）" : ""}`
                                        : `迁移完成：认领 ${rep?.adopted ?? 0}、新增 ${rep?.added ?? 0}、零冲突`,
                                    );
                                  } else if (metaChanged) setNotice("已更新目录信息");
                                  setRootEdit(null);
                                  await loadAllRoots();
                                  await refresh();
                                })
                              }
                            >
                              保存
                            </button>
                            <button className="plain" onClick={() => setRootEdit(null)}>取消</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  <h3>最近任务</h3>
                  {!jobs.length && <p className="muted">暂无扫描任务</p>}
                  {jobs.map((j) => (
                    <div className="job" key={j.id}>
                      {j.status === "running" && <span className="spinner" aria-hidden="true" />}
                      <strong>
                        {j.type === "codex-generation" ? "Codex 生成" : allRoots.find((r) => r.id === j.rootId)?.name ||
                          roots.find((r) => r.id === j.rootId)?.name ||
                          "素材扫描"}
                      </strong>
                      <span>
                        {
                          (
                            {
                              running: j.type === "codex-generation" ? "生成中" : "扫描中",
                              interrupted: "已停止",
                              cancelled: "已取消",
                              done: "完成",
                              partial: "部分完成",
                              failed: "失败",
                            } as Record<string, string>
                          )[j.status]
                        }{" "}
                        · {j.count.toLocaleString()} 项
                      </span>
                      {!!j.errors?.length && (
                        <details>
                          <summary>{j.errors.length} 条问题</summary>
                          {j.errors.map((e, i) => (
                            <p key={i}>{e}</p>
                          ))}
                        </details>
                      )}
                    </div>
                  ))}
                  {pending > 0 && (
                    <p className="muted">
                      媒体参数读取队列：{pending.toLocaleString()} 项
                    </p>
                  )}
                </>
              )}
              {modal === "history" && (
                <>
                  <MetadataBatchHistory request={api} runTask={runWith} changed={() => { setEditRevision(n => n + 1); void refreshRef.current().catch(fail); }}/>
                  <h3 className="file-history-heading">文件操作记录</h3>
                  {!ops.length ? (
                    <div className="empty">
                      <History size={32} />
                      <h3>暂无文件操作</h3>
                    </div>
                  ) : (
                    ops.map((o) => (
                      <div className="operation" key={o.id}>
                        <div className="operation-title">
                          <strong>
                            {{
                              rename: "改名",
                              move: "移动",
                              trash: `移入${words.trash}`,
                            }[o.action] || o.action}
                          </strong>
                          <span>
                            {o.undone
                              ? "已撤销"
                              : (
                                  {
                                    done: "完成",
                                    failed: "失败",
                                    interrupted: "中断，需核对",
                                    pending: "处理中",
                                  } as Record<string, string>
                                )[o.status]}
                          </span>
                          <small>
                            {new Date(o.created_at).toLocaleString("zh-CN")}
                          </small>
                        </div>
                        <p>{o.source}</p>
                        <p className="target-path">
                          → {o.target || words.systemTrash}
                        </p>
                        {o.error && <p className="muted-warning">{o.error}</p>}
                        {o.status === "done" && !o.undone && (
                          <button
                            className="plain"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  "将恢复至原位置。原位置如已有同名文件则取消，是否继续？",
                                )
                              )
                                void run(async () => {
                                  await api(
                                    "/operations/" + o.id + "/undo",
                                    {},
                                  );
                                  await loadHistory();
                                  await refresh();
                                  setEditRevision(prev => prev + 1);
                                  setNotice("已恢复文件");
                                });
                            }}
                          >
                            <Undo2 size={15} />
                            撤销
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </>
              )}
              {modal === "settings" && (
                <>
                  <OpenAISettings request={api} />
                  <details className="cloud-advanced">
                    <summary>高级云端设置（诊断 / 配置）</summary>
                    <CloudConnectionSettings request={api} onChanged={() => void cloudAuth.readStatus().catch(() => undefined)} />
                  </details>
                  <section className="database-settings">
                    <div className="database-heading">
                      <h3>
                        <Database size={18} />
                        本机 MySQL
                      </h3>
                      <span
                        className={
                          "database-status " +
                          (mysqlState?.status === "error"
                            ? "error"
                            : mysqlState?.status === "ready"
                              ? "ready"
                              : "")
                        }
                      >
                        {
                          (
                            {
                              disabled: "未启用",
                              pending: "等待同步",
                              syncing: "迁移中",
                              restart_required: "待重启",
                              ready: "MySQL 主数据库",
                              paused: "自动同步暂停",
                              error: "连接异常",
                            } as Record<string, string>
                          )[mysqlState?.status || "disabled"]
                        }
                      </span>
                    </div>
                    <div className="database-form">
                      <label className="field">
                        地址
                        <select
                          aria-label="MySQL 地址"
                          value={mysqlForm.host}
                          onChange={(e) =>
                            setMysqlForm({ ...mysqlForm, host: e.target.value })
                          }
                        >
                          <option value="127.0.0.1">127.0.0.1</option>
                          <option value="localhost">localhost</option>
                          <option value="::1">::1</option>
                        </select>
                      </label>
                      <label className="field">
                        端口
                        <input
                          aria-label="MySQL 端口"
                          type="number"
                          min="1"
                          max="65535"
                          value={mysqlForm.port}
                          onChange={(e) =>
                            setMysqlForm({
                              ...mysqlForm,
                              port: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        数据库
                        <input
                          aria-label="MySQL 数据库"
                          value={mysqlForm.database}
                          onChange={(e) =>
                            setMysqlForm({
                              ...mysqlForm,
                              database: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        用户名
                        <input
                          aria-label="MySQL 用户名"
                          autoComplete="off"
                          value={mysqlForm.user}
                          onChange={(e) =>
                            setMysqlForm({ ...mysqlForm, user: e.target.value })
                          }
                        />
                      </label>
                      <label className="field database-password">
                        密码（仅本机保存）
                        <input
                          aria-label="MySQL 密码"
                          type="password"
                          autoComplete="new-password"
                          placeholder={
                            mysqlState?.config.hasPassword
                              ? "已保存；留空保留原密码"
                              : ""
                          }
                          value={mysqlForm.password}
                          onChange={(e) =>
                            setMysqlForm({
                              ...mysqlForm,
                              password: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <div className="database-actions">
                      <button
                        className="plain"
                        disabled={busy || mysqlState?.status === "syncing"}
                        onClick={() =>
                          databaseAction(async () => {
                            await api("/mysql/test", {
                              ...mysqlForm,
                              password: mysqlForm.password || undefined,
                            });
                            setNotice("MySQL 连接成功");
                          })
                        }
                      >
                        <Database size={15} />
                        测试连接
                      </button>
                      <button
                        className="primary"
                        disabled={
                          busy ||
                          mysqlState?.status === "syncing" ||
                          mysqlState?.restartRequired ||
                          mysqlState?.mode === "mysql"
                        }
                        onClick={() =>
                          databaseAction(async () => {
                            globalStats.invalidate();
                            const state = await api<MysqlState>(
                              "/mysql/config",
                              {
                                ...mysqlForm,
                                password: mysqlForm.password || undefined,
                              },
                            );
                            setMysqlState(state);
                            setMysqlForm((prev) => ({ ...prev, password: "" }));
                            setNotice("数据已迁移，请正常关闭并重新启动拾光后使用 MySQL；重启前只读");
                          })
                        }
                      >
                        <Check size={15} />
                        迁移并启用 MySQL
                      </button>
                    </div>
                    {mysqlState?.restartRequired && (
                      <p role="status">数据已迁移，请正常关闭并重新启动拾光后使用 MySQL；重启前只读。</p>
                    )}
                    {mysqlState?.error && (
                      <p className="database-error" role="alert">
                        {mysqlState.error}
                      </p>
                    )}
                    {mysqlFeedback && (
                      <p className="database-error" role="alert">
                        {mysqlFeedback}
                      </p>
                    )}
                    <dl className="database-summary">
                      <dt>主数据库</dt>
                      <dd>
                        {mysqlState?.mode === "mysql"
                          ? `MySQL · ${mysqlState.config.database}`
                          : mysqlState?.restartRequired && mysqlState.configuredMode === "mysql"
                            ? "SQLite（当前只读；已迁移到 MySQL，待重启）"
                            : "SQLite（尚未迁移）"}
                      </dd>
                      <dt>迁移时间</dt>
                      <dd>
                        {mysqlState?.lastSync
                          ? new Date(mysqlState.lastSync).toLocaleString(
                              "zh-CN",
                              { timeZone: "Asia/Shanghai" },
                            )
                          : "尚未迁移"}
                      </dd>
                      <dt>已写入</dt>
                      <dd>
                        {mysqlState?.counts
                          ? `${mysqlState.counts.assets.toLocaleString()} 条素材 · ${mysqlState.counts.roots} 个目录 · ${mysqlState.counts.operations} 条操作`
                          : "—"}
                      </dd>
                    </dl>
                  </section>
                  <dl className="settings-list">
                    <dt>存储方式</dt>
                    <dd>
                      {mysqlState?.mode === "mysql"
                        ? "本机 MySQL（唯一读写数据库）"
                        : "本机 SQLite 索引"}
                    </dd>
                    <dt>原素材</dt>
                    <dd>保留在登记目录</dd>
                    <dt>预览缓存</dt>
                    <dd>
                      {cache.files} 个文件 · {bytes(cache.bytes)}
                    </dd>
                    <dt>{words.trash}</dt>
                    <dd>
                      {trashAvailable
                        ? `${words.macNative}可用`
                        : "不可用，删除已禁用"}
                    </dd>
                  </dl>
                  <button
                    className="plain"
                    disabled={busy || cache.active > 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          "仅删除生成的预览缓存，不影响原素材，是否继续？",
                        )
                      )
                        void runWith("正在清理缓存…", async () => {
                          await api("/cache/clear", {});
                          setCache(await api("/cache"));
                          setNotice("已清理预览缓存");
                        });
                    }}
                  >
                    <Trash2 size={16} />
                    清理预览缓存
                  </button>
                </>
              )}
              {modal === "zoom" && selected && (
                <Thumbnail asset={selected} large />
              )}
              {modal === "tags" && (
                <>
                  <p>
                    替换所选 {operationIds.length} 个素材的标签，不改动原文件。
                  </p>
                  <label className="field">
                    标签
                    <input
                      value={batchTags}
                      placeholder="逗号分隔"
                      onChange={(e) => setBatchTags(e.target.value)}
                    />
                  </label>
                </>
              )}
              {["rename", "move", "trash"].includes(modal) && (
                <>
                  <p className="operation-summary">
                    所选 {operationIds.length} 个素材
                    {modal === "trash"
                      ? `将移入${words.systemTrash}，可在操作记录中恢复。`
                      : "将修改原文件。请先核对下方路径。"}
                  </p>
                  {modal === "trash" && operationIds.length === 1 && <p className="trash-file-name">{assets.find(a => a.id === operationIds[0])?.name || (selected?.id === operationIds[0] ? selected.name : operationIds[0])}</p>}
                  {modal === "rename" &&
                    (operationIds.length === 1 ? (
                      <label className="field">
                        新文件名（保留扩展名）
                        <input
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            setPlans(null);
                          }}
                        />
                      </label>
                    ) : (
                      <label className="field">
                        给原文件名增加前缀
                        <input
                          value={prefix}
                          onChange={(e) => {
                            setPrefix(e.target.value);
                            setPlans(null);
                          }}
                        />
                      </label>
                    ))}
                  {modal === "move" && (
                    <MoveDestinationPicker roots={roots} rootId={targetRoot} directory={relative} api={api} disabled={busy}
                      onReady={setDestinationReady} onCreated={() => setEditRevision(n => n + 1)}
                      onChange={(root, directory) => {
                        setTargetRoot(root); setRelative(directory); setPlans(null); setConfirmation(""); setDestinationReady(false);
                      }} />
                  )}
                  {plans && (
                    <div className="plans">
                      {plans.map((p) => (
                        <div
                          className={"plan " + (!p.ok ? "failed" : "")}
                          key={p.id}
                        >
                          <strong>{p.name || p.id}</strong>
                          {p.ok ? (
                            <>
                              <p>{p.source}</p>
                              <p>→ {p.target || words.systemTrash}</p>
                              {p.warning && <p className="muted-warning">{p.warning}</p>}
                            </>
                          ) : (
                            <p>{p.error}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {error && (
                <div className="banner error" role="alert">
                  <CircleAlert size={16} />
                  <span>{error}</span>
                </div>
              )}
            </div>
            {["rename", "move", "trash", "tags"].includes(modal) && (
              <div className="modal-footer">
                <button
                  className="plain"
                  disabled={busy}
                  onClick={() => setModal(null)}
                >
                  取消
                </button>
                {modal === "tags" ? (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const result = await api<(Plan & { asset?: Asset })[]>(
                          "/batch",
                          {
                            ids: operationIds,
                            patch: { tags: batchTags.split(/[,，、]/) },
                          },
                        );
                        const bad = result.filter((p) => !p.ok);
                        if (bad.length)
                          throw Error(bad.map((p) => p.error).join("；"));
                        const updated = result.find(
                          (p) => p.id === selected?.id,
                        )?.asset;
                        if (updated) {
                          setSelected(updated);
                          setTagText(updated.tags.join("，"));
                        }
                        await refresh();
                        setModal(null);
                        setNotice("已更新标签");
                      })
                    }
                  >
                    保存标签
                  </button>
                ) : !plans || !confirmation ? (
                  <button
                    className="primary"
                    disabled={busy || (modal === "move" && !destinationReady)}
                    onClick={() =>
                      void run(async () => {
                        const result = await api<{
                          items: Plan[];
                          confirmation: string;
                        }>("/operations/preview", operationInput());
                        setPlans(result.items);
                        setConfirmation(result.confirmation);
                      })
                    }
                  >
                    检查目标路径
                  </button>
                ) : (
                  <button
                    className={modal === "trash" ? "danger" : "primary"}
                    disabled={busy || !plans.some((p) => p.ok) || (modal === "move" && !destinationReady)}
                    onClick={() =>
                      void runWith(modal === "move" ? "正在移动素材…" : modal === "trash" ? `正在移入${words.trash}…` : "正在重命名素材…", async () => {
                        pauseAudition();
                        video.current?.pause();
                        const result = await api<Plan[]>("/operations", {
                          confirmation,
                        });
                        setConfirmation("");
                        setPlans(result);
                        await refresh();
                        setEditRevision(prev => prev + 1);
                        const ok = result.filter((p) => p.ok).length;
                        const warning = result.find(p => p.warning)?.warning;
                        const removed = Math.max(0, ...result.map(p => p.duplicateTagsRemoved || 0));
                        setChecked(new Set());
                        if (playing && operationIds.includes(playing.id))
                          setPlaying(null);
                        if (selected && operationIds.includes(selected.id))
                          setSelected(null);
                        else if (selected && removed) {
                          const fresh = await api<Asset>("/assets/" + selected.id);
                          setSelected(prev => prev?.id === fresh.id ? { ...prev, tags: fresh.tags } : prev);
                          setTagText(fresh.tags.join("，"));
                        }
                        if (result.every((p) => p.ok)) {
                          setModal(null);
                          setNotice(`已完成 ${ok} 项操作${removed ? `，已移除 ${removed} 个素材的重复音频标签` : ""}`);
                          if (warning) setError(warning);
                        } else
                          setError(
                            `已完成 ${ok} 项，${result.length - ok} 项未完成，请查看结果。`,
                          );
                      })
                    }
                  >
                    {busy
                      ? "处理中…"
                      : `确认${modal === "trash" ? `移入${words.trash}` : modal === "move" ? "移动" : "改名"}`}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {/* 首次读取素材库：全屏转圈，避免看到空壳 */}
      {!ready && (
        <div className="work-overlay" role={sessionError?'alert':'status'} aria-live="polite">
          <div className="work-card">
            {sessionError?<><p>{sessionError}</p><button onClick={()=>retrySession(n=>n+1)}>重试连接素材库</button></>:<><span className="spinner spinner-lg" aria-hidden="true"/><p>正在读取素材库…</p></>}
          </div>
        </div>
      )}
      {/* 正在处理：遮罩挡住点击（按钮同时被 busy 禁用），并显示在做什么 */}
      {showWork && (
        <div className="work-overlay" role="status" aria-live="polite">
          <div className="work-card">
            <span className="spinner spinner-lg" aria-hidden="true" />
            <p>{workLabels[workLabels.length - 1] || "正在处理…"}</p>
          </div>
        </div>
      )}
    </div>{specialPage&&<div ref={specialFrame} className="codex-special-page"><div className="codex-task-overlaybar"><CodexTaskEntry controller={codexTasks}/></div><div className="codex-special-content">{specialPage}</div></div>}<div className="codex-task-host" style={{"--inspector-top":`${specialPage?specialTaskTop:topbarHeight}px`} as React.CSSProperties}><ConciergeWorkspace controller={codexTasks} request={api} activeProject={activeProject} projects={projects} onNavigate={openCodexTask}/></div></>
  );
}
const fileIntakeMatch=window.location.hash.match(/^#\/file-intake\/([a-f0-9-]{36})$/i);
// 泳道图试画页：独立整页，没有侧栏（给 agent 的无头浏览器用，人也能用）。
const scriptMapTrial=!fileIntakeMatch&&isTrialHash(window.location.hash);
createRoot(document.getElementById("root")!).render(<><GlobalErrorBoundary>{fileIntakeMatch?<FileIntakeWindow handoffId={fileIntakeMatch[1]}/>:scriptMapTrial?<TrialPage request={api}/>:<App />}</GlobalErrorBoundary>{!fileIntakeMatch&&!scriptMapTrial&&<GlobalFeedback />}</>);
