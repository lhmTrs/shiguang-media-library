import type {CameraMapRef, ImageRef, MappingDto, NoteDto, ReviewText, SnapshotDto, Time, TimingDto} from './contract';
import type {RawTimeline} from './frame-model.mjs';
import type {DeskData, DeskImage, DeskNote, DeskSegment, DeskText, DeskVideo} from './types';

export class ReviewError extends Error {
  constructor(status: number, code: string, message?: string, resource?: string | null);
  status: number; code: string; resource: string | null;
}
export type ErrorKind = 'storage' | 'maintenance' | 'library-changed' | 'session' | 'forbidden' | 'not-found' | 'content-changed' | 'busy' | 'network' | 'server';
export function classifyError(error: unknown, resource?: string | null): {kind: ErrorKind; status: number; code: string; message: string; resource: string | null; text: string};
export function seconds(time: Time | null | undefined): number;
export function compareTime(a: Time, b: Time): -1 | 0 | 1 | null;
export function toMicroTime(value: number): Time | null;
export function plannedSeconds(range: {start: string; end: string; timeBase: {num: string; den: string}} | null): {startTime: number; endTime: number} | null;
export function decodeRanges(fullText: string | null, ranges: {startByte: number; endByte: number}[]): {ok: true; text: string} | {ok: false; reason: string};
export function pickClaim(claims: SnapshotDto['evidence']['claims'] | undefined, side: 'storyboard' | 'submission'): {label: string; verified: boolean; conflict: boolean};
export function originalOf(original: ReviewText | null | undefined): string | null;
export function noteByline(note:NoteDto):string;
export function deskNote(note: NoteDto): DeskNote;
export function uniqueNotes(lists: DeskNote[][]): DeskNote[];
export type SnapshotView = Pick<DeskData, 'promptSplit' | 'segmentationIssue' | 'wholePrompt' | 'storyboardDocument' | 'sharedConstraints' | 'provenance' | 'references' | 'referenceClaims' | 'shots'>;
export function snapshotView(snapshot: SnapshotDto, notes?: NoteDto[]): SnapshotView;
export function segmentsFromSnapshot(snapshot: SnapshotDto, mapping: MappingDto | null): DeskSegment[];
export function noticeText(code: unknown): string;
export function readFrameTable(transport: DeskTransport, V: string, timing: TimingDto, signal?: AbortSignal): Promise<{ok: true; frameTimes: number[]; endTime: number} | {ok: false; reason: string}>;
export function timelineFrom(transport: DeskTransport, V: string, timing: TimingDto, signal?: AbortSignal): Promise<{timeline: RawTimeline | null; precision: 'frame_index_verified' | 'time_only' | 'estimated'; reason: string | null}>;
export function precisionLabel(input: {precision: string | null; timelineOk: boolean; frameCallback: boolean; mediaConfirmed: boolean; exact: boolean}): {kind: 'verified' | 'time-only' | 'estimated'; text: string};
export const STEP_TIMEOUT_MS: number;
export function emptyData(video: DeskVideo, source: DeskData['source'], contentKey: string): DeskData;
export interface DeskTransport {
  get<T = any>(path: string, signal?: AbortSignal): Promise<T>;
  post<T = any>(path: string, body: unknown, signal?: AbortSignal): Promise<T>;
  head(path: string, signal?: AbortSignal): Promise<boolean>;
  mediaUrl(path: string): string;
}
export type OpenOptions = {pollMs?: number; stepTimeoutMs?: number; initialTime?: number; retryTiming?: boolean; contentKey?: string;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; now?: () => number; newRequestId?: () => string};
export function openWithTransport(transport: DeskTransport, source: DeskData['source'], video: DeskVideo, onData: (data: DeskData) => void, signal: AbortSignal, options?: OpenOptions): Promise<void>;
export type {CameraMapRef, ImageRef, DeskImage, DeskText};
