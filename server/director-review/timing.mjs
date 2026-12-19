import {pipeline} from 'node:stream/promises';
import {spawn} from '../background-process.mjs';
import {heldInput} from '../held-input.mjs';
import {resolveVideoProbe} from '../storyboard-video/probe-tool.mjs';
import {compareTime,fail} from './model.mjs';

const frameLimit = 60000;
const scale = value => {
  const parts = /^([1-9]\d{0,12})\/([1-9]\d{0,12})$/.exec(value);
  return parts ? {num:parts[1], den:parts[2]} : null;
};
const exactInteger = value => /^-?\d{1,18}$/.test(String(value)) &&
  (typeof value === 'string' || Number.isSafeInteger(value)) ? BigInt(value) : null;
const decimalTime = value => {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(String(value));
  return m ? {ticks:String(BigInt(m[1]+(m[2]??''))), timeBase:{num:'1',den:String(10**(m[2]?.length??0))}} : null;
};
const at = (ticks,timeBase) => ({ticks:String(ticks),timeBase});
export const unknownTiming = (state, contentSha256, reasonCode = null) => ({
  state, timingRevision:null, contentSha256, videoStreamIndex:null, precision:'estimated',
  frameRateMode:'unknown', nominalFrameRate:null, averageFrameRate:null, totalFrames:null,
  videoEnd:null, containerEnd:null, frameIndexAvailable:false, reasonCode, originalStartPts:null,
});
export function normalizeProbe(raw, sha) {
  const base = unknownTiming('unverified',sha,'REVIEW_FRAME_INDEX_UNAVAILABLE');
  const video = raw.streams?.[0];
  const timeBase = scale(video?.time_base);
  if (!video || !timeBase) return {timing:base,frames:[]};
  const duration = exactInteger(video.duration_ts);
  const timing = {...base, videoStreamIndex:video.index, nominalFrameRate:scale(video.r_frame_rate),
    averageFrameRate:scale(video.avg_frame_rate), videoEnd:duration>0n?at(duration,timeBase):null,
    containerEnd:decimalTime(raw.format?.duration), precision:'time_only'};
  const input = raw.frames;
  if (!Array.isArray(input) || !input.length || input.length > frameLimit) return {timing,frames:[]};
  const starts = input.map(f => exactInteger(f.pts));
  if (starts.some((p,i) => p === null || i > 0 && p <= starts[i-1])) return {timing,frames:[]};
  const start = starts[0];
  const lastDuration = exactInteger(input.at(-1).duration ?? input.at(-1).pkt_duration);
  if (!(lastDuration>0n) || (duration!==null && duration!==starts.at(-1)-start+lastDuration)) return {timing,frames:[]};
  const end = starts.at(-1)+lastDuration;
  const intervals = starts.map((p,i) => (starts[i+1]??end)-p);
  if (input.some((f,i) => {
    const reported = exactInteger(f.duration ?? f.pkt_duration);
    return reported !== null && reported !== intervals[i];
  })) return {timing,frames:[]};
  const cfr = intervals.every(d=>d===intervals[0]);
  const frames = starts.map((p,i) => ({frameIndex:i,start:at(p-start,timeBase),
    endExclusive:at(p-start+intervals[i],timeBase),originalPts:String(p),keyFrame:input[i].key_frame===1}));
  return {timing:{...timing,state:'ready',precision:'frame_index_verified',frameRateMode:cfr?'cfr':'vfr',
    totalFrames:frames.length,videoEnd:at(end-start,timeBase),reasonCode:null,frameIndexAvailable:true,
    originalStartPts:String(start)},frames};
}

export async function readProbe(media, handle) {
  if (media.closing || media.children.size >= 2) fail('REVIEW_MEDIA_UNAVAILABLE','媒体探测暂不可用',503);
  const tool = await resolveVideoProbe({command:media.command,explicit:media.probeExplicit});
  if (media.closing || media.children.size >= 2) fail('REVIEW_MEDIA_UNAVAILABLE','媒体探测暂不可用',503);
  const pipe = process.platform==='win32';
  const args = ['-v','error','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,avi,mpegts',
    '-select_streams','V:0','-show_frames','-show_streams','-show_format','-show_entries',
    'stream=index,time_base,r_frame_rate,avg_frame_rate,duration_ts:frame=pts,duration,pkt_duration,key_frame:format=duration',
    '-of','json',pipe?'pipe:0':'/dev/fd/3'];
  const child=spawn(tool.command,args,{stdio:pipe?['pipe','pipe','pipe']:['ignore','pipe','pipe',handle.fd],shell:false,windowsHide:true});
  media.children.add(child);
  const ended=new Promise(resolve=>child.once('close',resolve));
  media.exits.set(child,ended);
  let broken=false, bytes=0;
  const chunks=[];
  function stop(){broken=true;if(child.pid && child.exitCode===null) child.kill('SIGTERM');}
  child.once('error',()=>{broken=true;});
  child.stderr.resume();
  child.stdout.on('data',chunk=>{
    bytes+=chunk.length;
    if (bytes>8*1024*1024) stop();
    else if(!broken) chunks.push(chunk);
  });
  const input=pipe?heldInput(handle):null;
  if(input) child.once('close',()=>input.destroy());
  const feed=input?pipeline(input,child.stdin).catch(e=>{
    if(!['EPIPE','ERR_STREAM_PREMATURE_CLOSE'].includes(e.code)) stop();
  }):null;
  const timer=setTimeout(stop,10000);
  try {
    const code=await ended;
    if (feed) await feed;
    if (broken || code!==0) fail('REVIEW_FRAME_INDEX_UNAVAILABLE','未取得可靠帧索引',409);
    return JSON.parse(Buffer.concat(chunks).toString());
  } finally {
    clearTimeout(timer);
    media.children.delete(child);
    media.exits.delete(child);
  }
}

export function resolveTime(timing,frames,target) {
  const atVideoEnd=timing.videoEnd!==null&&compareTime(target,timing.videoEnd)>=0;
  let first=0,last=frames.length;
  while(first<last) {
    const mid=(first+last)>>1;
    if(compareTime(frames[mid].endExclusive,target)<=0) first=mid+1;
    else last=mid;
  }
  const hit=frames[first];
  const frame=hit&&!atVideoEnd&&compareTime(hit.start,target)<=0?hit:null;
  return {frameIndex:frame?.frameIndex??null, frameInterval:frame?{start:frame.start,endExclusive:frame.endExclusive}:null,
    confidence:timing.frameIndexAvailable?'verified':timing.precision==='time_only'?'time_only':'estimated',atVideoEnd};
}
