export type CfrTimeline = {mode: 'cfr'; fpsNum: number; fpsDen: number; frameCount: number; startTime: number};
export type VfrTimeline = {mode: 'vfr'; frameTimes: number[]; endTime: number; frameCount: number};
export type Timeline = CfrTimeline | VfrTimeline;
export type RawTimeline =
  | {mode: 'cfr'; verified: boolean; fpsNum: number; fpsDen: number; frameCount: number; startTime?: number}
  | {mode: 'vfr'; verified: boolean; frameTimes: number[]; endTime: number};
export type RawSegment = {key: string; cutStatus: 'verified' | 'estimated'; startFrame?: number | null; endFrame?: number | null; plan?: {startTime: number; endTime: number} | null};
export type ResolvedSegment = {key: string; startFrame: number | null; endFrame: number | null; startTime: number; endTime: number; estimated: boolean};
export type DeskLocation = {projectId: string; videoId: string; frame: number | null; time: number | null};

export function normalizeTimeline(raw: unknown): Timeline | null;
export function frameCount(timeline: Timeline | null): number;
export function frameStart(timeline: Timeline | null, n: number): number;
export function frameEnd(timeline: Timeline | null, n: number): number;
export function frameMid(timeline: Timeline | null, n: number): number;
export function frameAt(timeline: Timeline | null, seconds: number): number;
export function firstFrameFrom(timeline: Timeline | null, seconds: number): number;
export function clampFrame(timeline: Timeline | null, n: number): number;
export function videoEnd(timeline: Timeline | null): number;
export function resolveSegments(timeline: Timeline | null, segments: RawSegment[]): ResolvedSegment[];
export function segmentsAt(resolved: ResolvedSegment[], frame: number | null, seconds: number): number[];
export function segmentIndexAt(resolved: ResolvedSegment[], frame: number | null, seconds: number): number;
export function resolutionAt(resolved: ResolvedSegment[], frame: number | null, seconds: number): {state: 'estimated' | 'corrected' | 'ambiguous' | 'unmapped'; indices: number[]};
export function loopShouldWrap(segment: ResolvedSegment | undefined, frame: number, lookahead?: number): boolean;
export function loopLookahead(timeline: Timeline | null, rate: number, refreshHz?: number): number;
export function nearestCut(resolved: ResolvedSegment[], frame: number): number;
export function cutWindow(timeline: Timeline | null, cut: number, side: number): {startFrame: number; endFrame: number} | null;
export function formatTime(seconds: number): string;
export function formatFrame(frame: number | null | undefined): string;
export function deskSearch(search: string, value: {projectId: string; videoId: string; frame?: number | null; time?: number | null} | null): string;
export function readDeskSearch(search: string): DeskLocation | null;
