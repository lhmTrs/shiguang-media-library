// Interactive Mac/Linux fixture. Run from the combined checkout after building its frontend.
// Ctrl-C or SIGTERM stops the owned server and removes the disposable fixture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {fixture,imported} from './helpers/project-video-desktop-fixture.mjs';
import {ensureReviewSchema} from '../server/director-review/schema.mjs';

assert.notEqual(process.platform,'win32','This interactive fixture uses the Mac/Linux shutdown path');
const cleanups=[];
let child,exited,closed=false,logs='',stop;
const stopped=new Promise(resolve=>{stop=resolve;});
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
try {
  const f=await fixture({after:cleanup=>cleanups.push(cleanup)});
  const source=await imported(f,'synthetic-review.mp4');
  ensureReviewSchema(f.lib.db);
  const socket=net.createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  assert.ok(port>10000&&port<65506);
  await new Promise(resolve=>socket.close(resolve));
  const home=path.join(f.dir,'profile'),data=path.join(f.dir,'data'),origin='http://127.0.0.1:'+port;
  await fs.mkdir(home);
  const projectRoot=fileURLToPath(new URL('..',import.meta.url));
  child=spawn(process.execPath,['server/index.mjs'],{cwd:projectRoot,env:{
    PATH:process.env.PATH,HOME:home,USERPROFILE:home,LOCALAPPDATA:home,
    MEDIA_DATA_DIR:data,MEDIA_PERSONAL_ITEM_DIR:path.join(f.dir,'owned'),
    MEDIA_UPDREAM_QUEUE_DIR:path.join(f.dir,'absent-queue'),SHIGUANG_CLOUD_RELEASE_CONFIG:path.join(f.dir,'absent-config'),
    MEDIA_SKIP_IMPORT:'1',MEDIA_SKIP_RECONCILE:'1',MEDIA_NO_WATCH:'1',MEDIA_CODEX_AUTOCONNECT:'0',
    MEDIA_DISABLE_DESKTOP_NATIVE:'1',SHIGUANG_AUDIO_ANALYSIS:'0',CONTAINER:'1',PORT:String(port)
  },stdio:['ignore','pipe','pipe']});
  for(const stream of [child.stdout,child.stderr]) stream.on('data',bytes=>{logs=(logs+bytes).slice(-16000);});
  exited=once(child,'exit');
  child.on('exit',()=>{closed=true;});
  let state;
  for(let i=0;i<250&&!state;i++){
    if(closed) throw Error('Isolated candidate stopped before startup');
    try{state=JSON.parse(await fs.readFile(path.join(data,'server.json'),'utf8'));}
    catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
    if(!state) await pause(40);
  }
  assert.equal(state?.pid,child.pid);
  assert.equal(state.url,origin);
  assert.equal(state.port,port);
  const sessionResponse=await fetch(origin+'/api/session',{signal:AbortSignal.timeout(5000)});
  assert.equal(sessionResponse.status,200);
  const session=await sessionResponse.json(),cookie=sessionResponse.headers.get('set-cookie').split(';')[0];
  const p=f.project.id,s=source.id,api='/api/director-review/projects/'+p+'/videos/'+s;
  const request=async(suffix,body)=>{
    const response=await fetch(origin+api+suffix,{method:body?'POST':'GET',signal:AbortSignal.timeout(5000),
      headers:{cookie,origin,'x-local-token':session.token,'x-shiguang-library-id':session.instanceId,
        ...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    assert.ok(response.ok,'Fixture request failed: '+suffix+' HTTP '+response.status);
    return response.json();
  };
  const {sourceRevision}=await request('/entry');
  const first=await request('/preparations',{requestId:randomUUID(),expectedSourceRevision:sourceRevision,
    expectedContentVersionId:null,includeFrameIndex:false});
  let prepared;
  for(let i=0;i<120;i++){
    prepared=await request('/preparations/'+first.operationId);
    if(!['queued','running'].includes(prepared.status)) break;
    await pause(35);
  }
  assert.equal(prepared.status,'succeeded');
  const v=prepared.contentVersionId,shotId=randomUUID(),nextShotId=randomUUID();
  await request('/versions/'+v+'/snapshots',{requestId:randomUUID(),expectedContentVersionId:v,expectedRevision:0,
    actor:{kind:'user'},snapshot:{schemaVersion:1,recordMode:'manual_backfill',sourceRecord:{sourceType:'manual_document'},
      designShots:[
        {id:shotId,shotNumber:'1',original:{text:'合成开场'},plannedInClip:{start:'0',end:'2',timeBase:{num:'1',den:'1'}}},
        {id:nextShotId,shotNumber:'2',original:{text:'合成后半'},plannedInClip:{start:'2',end:'4',timeBase:{num:'1',den:'1'}}}
      ],storyboardDocument:{text:'合成分镜'},submission:{fullText:'合成生成提示词'},
      evidence:{origin:'manual_backfill',verifier:{kind:'user',actorId:'local-user',displayName:'本机用户'},verifiedAt:null,claims:[]}}});
  console.log(JSON.stringify({origin,projectName:f.project.name,videoName:'synthetic-review.mp4',
    projectId:p,sourceId:s,contentVersionId:v,backendPid:child.pid}));
  await Promise.race([stopped,exited]);
} finally {
  process.off('SIGINT',stop);
  process.off('SIGTERM',stop);
  if(child&&!closed) child.kill('SIGTERM');
  if(exited) {
    const timer=new AbortController();
    try{
      assert.deepEqual(await Promise.race([exited,pause(12000,null,{signal:timer.signal})]),[0,null]);
      assert.match(logs,/APPLICATION_CLOSED_KNOWN/);
      console.log('APPLICATION_CLOSED_KNOWN');
    }finally{timer.abort();}
  }
  for(const cleanup of cleanups) await cleanup();
}
