import type {NoteDto, ReviewText} from './contract';
import type {DeskTransport} from './desk-adapter.mjs';
import type {DeskVideo} from './types';

/** 合成后端的反例开关（测试和本机演示用）。 */
export type FixtureOverride = {
  /** 测试用：把客户端每步等待上限调短。 */
  stepTimeoutMs?: number;
  timing?: {mode: 'cfr'; fpsNum: number; fpsDen: number; frameCount: number} | {mode: 'vfr'; frameTimes: number[]; endTime: number};
  timingPrecision?: 'frame_index_verified' | 'time_only' | 'estimated';
  nominalFrameRate?: {num: string; den: string};
  frameIndexAvailable?: boolean;
  frameFault?: 'page-revision' | 'duplicate-index' | 'missing-last-page' | 'gap' | 'reversed' | 'end-mismatch';
  timingOutcome?: 'unverified' | 'failed';
  segments?: {id: string; startFrame: number; endFrame: number; designShotIds: string[]}[];
  storage?: 'unavailable' | 'maintenance';
  identity?: 'changed';
  mediaPinned?: boolean;
  mediaGetFails?: boolean;
  replaceAfterStep1?: boolean;
  dropAccepted?: boolean;
  busyOnPost?: boolean;
  preexistingOperation?: boolean;
  receiptVersionId?: string;
  step2ReceiptVersionId?: string;
  entryRevision?: number;
  prepareDelayMs?: number;
  timingDelayMs?: number;
  errors?: Partial<Record<'entry' | 'prepare' | 'workspace' | 'snapshot' | 'timing' | 'frames' | 'head', {status: number; code: string; message?: string}>>;
  snapshot?: 'missing';
  snapshotId?: string;
  references?: import('./contract').ImageRef[];
  designShots?: import('./contract').DesignShotDto[];
  submission?: {fullText: string | null; globalRanges: {startByte: number; endByte: number}[]; shotRanges: {shotId: string; ranges: {startByte: number; endByte: number}[]}[]; mode?: 'verified_ranges' | 'unsegmented'};
  claims?: {fieldPath: string; state: 'verified' | 'unverified' | 'missing'; basisLabel: string | null; basisSha256?: string | null}[];
  originals?: Record<string, ReviewText>;
  plans?: Record<string, [number, number] | null>;
  storyboardDocument?: {text: string | null; sha256: string | null; state: 'available' | 'missing'};
  notes?: NoteDto[];
  extraNotice?: string;
};
export class FixtureError extends Error { constructor(status: number, code: string, message?: string); status: number; code: string }
export function shotId(n: string): string;
export function buildSubmission(): {fullText: string; globalRanges: {startByte: number; endByte: number}[]; shotRanges: {shotId: string; ranges: {startByte: number; endByte: number}[]}[]; mode: 'verified_ranges'};
export function resetFixtureBackend(): void;
export function createFixtureTransport(video: DeskVideo, mode?: 'batch1' | 'preview', override?: FixtureOverride): DeskTransport & {stats: {posts: any[]; gets: string[]; heads: number}};
