// Submit an entire review over the existing local session or an authorized Unix socket.
// stdin only. No discovery, no reading notes or workspace, no persistence of credentials.
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function submitBlind({invite,stage,requestId,items,noIssues,reason},
  {port=4317,socketPath}={}){
  const {path,name,key,libraryId}=invite||{};
  if(!Number.isInteger(port)||port<1||port>65535||socketPath&&!isAbsolute(socketPath)||
    !['first','follow'].includes(stage)||typeof path!=='string'||
    !/^\/api\/director-review\/projects\/[\da-f-]{36}\/videos\/[\da-f-]{36}\/versions\/[\da-f-]{36}$/.test(path)||
    !/^[a-f0-9]{64}$/.test(key)||!libraryId||typeof name!=='string'||!requestId||!Array.isArray(items))
    throw Error('请核对专属邀请、提交编号、阶段和批注列表。');
  const host='127.0.0.1:'+port, origin='http://'+host;
  function request(url,body,headers={}){
    return new Promise((resolve,reject)=>{
      const req=http.request({hostname:'127.0.0.1',port,socketPath,path:url,method:body?'POST':'GET',
        headers:{host,origin,...headers},signal:AbortSignal.timeout(15000)},res=>{
        let raw='';res.setEncoding('utf8');res.on('data',part=>raw+=part);
        res.on('error',reject);
        res.on('end',()=>{
          try{
            const data=JSON.parse(raw);
            if(res.statusCode!==200)return reject(Error(data.message||'导演台拒绝提交'));
            resolve({data,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]});
          }catch{reject(Error('导演台回执不可读，请勿更换编号重试。'));}
        });
      });
      req.on('error',reject);req.end(body);
    });
  }
  const {data:session,cookie}=await request('/api/session');
  if(!cookie||!session.token||session.instanceId!==libraryId)throw Error('邀请与目标库不一致，未提交。');
  const headers={cookie,'x-local-token':session.token,'x-shiguang-library-id':libraryId,'content-type':'application/json'};
  const expectedContentVersionId=path.split('/').at(-1);
  const send=async(step,fields)=>(await request(path+'/blind/'+step,JSON.stringify({expectedContentVersionId,key,...fields}),headers)).data;
  await send('verify',{name});
  const result=await send(stage,{requestId,items,...(stage==='first'?{noIssues}:{reason})});
  const r=result.receipt;
  if(r?.stage!==stage||r?.name!==name||r?.ids?.length!==items.length)throw Error('未能核准回执，请用原提交编号核对。');
  return {state:result.state,requestId,...r};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const input=JSON.parse(readFileSync(0,'utf8'));
    console.log(JSON.stringify(await submitBlind(input,{socketPath:process.env.SHIGUANG_BLIND_SOCKET})));
  }catch(e){console.error(e instanceof SyntaxError?'请通过标准输入传入 JSON。':e.message);process.exitCode=1;}
}
