import {spawn} from '../background-process.mjs';
import {fail} from './model.mjs';

export const photoLimit=25*1024*1024;
export function imageFormat(bytes) {
  if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'png';
  if(bytes.subarray(0,3).toString('hex')==='ffd8ff')return 'jpg';
  if(bytes.toString('latin1',0,4)==='RIFF'&&bytes.toString('latin1',8,12)==='WEBP')return 'webp';
  if(/^GIF8[79]a/.test(bytes.toString('latin1',0,6)))return 'gif';
  fail('REVIEW_INVALID_IMAGE','只接受 JPEG、PNG、WebP 或 GIF 原图',422);
}

// The decoder only sees a bounded buffer, never a client path or URL.
const queue=[];
let decoding=0;
export async function thumbnail(bytes) {
  if(decoding<4)decoding++;
  else {
    if(queue.length>=8)fail('REVIEW_BUSY','图片解码繁忙，请稍后重试',429);
    await new Promise(resolve=>queue.push(resolve));
  }
  try{return await decode(bytes);}
  finally{
    if(queue.length)queue.shift()();
    else decoding--;
  }
}
async function decode(bytes) {
  const codec={jpg:'mjpeg',png:'png',gif:'gif',webp:'webp'}[imageFormat(bytes)];
  const child=spawn('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','pipe',
    '-max_pixels','40000000','-threads','1','-f','image2pipe','-c:v',codec,'-i','pipe:0',
    '-frames:v','1','-vf',"scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease",
    '-threads','1','-c:v','mjpeg','-q:v','3','-f','image2pipe','pipe:1'],
    {stdio:['pipe','pipe','ignore'],timeout:10000,killSignal:'SIGKILL'});
  const chunks=[];
  let size=0;
  child.stdout.on('data',data=>{
    if((size+=data.length)>2*1024*1024)child.kill('SIGKILL');
    else chunks.push(data);
  });
  child.stdin.on('error',()=>{}); // Invalid input may close the pipe early.
  const done=new Promise(resolve=>{
    child.once('error',()=>resolve('unavailable'));
    child.once('close',resolve);
  });
  child.stdin.end(bytes);
  const code=await done;
  if(code==='unavailable')fail('REVIEW_STORAGE_UNAVAILABLE','无法启动图片解码器',503);
  if(code!==0||!size||size>2*1024*1024)fail('REVIEW_INVALID_IMAGE','图像无法解码或像素超限',422);
  return Buffer.concat(chunks);
}
