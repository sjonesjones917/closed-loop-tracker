// Standalone Cloudflare Worker. Never mount this module on the static app.
// No storage of file contents, provider credentials, prompts or responses.
import {readStagePackage} from './archive.mjs';

const APP='https://closed-loop-tracker.sjones-jones917.workers.dev';
const LIMIT=8*1024*1024;
const encoder=new TextEncoder();
const hex=/^[a-f0-9]{64}$/;
async function digest(bytes){
 const value=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
}
function response(status,code=200,extra={}){
 return new Response(status===null?null:JSON.stringify({status}),{status:code,headers:{
  'Access-Control-Allow-Origin':APP,'Vary':'Origin','Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Content-Type':'application/json',...extra
 }});
}
async function readiness(request,env){
 if(env.CLRT_GPT_ENABLED!=='yes')return 'paused';
 if(!env.OPENAI_API_KEY)return 'key_required';
 const bearer=request.headers.get('Authorization')||'';
 if(!/^Bearer [a-f0-9]{64}$/.test(bearer)||!hex.test(env.CLRT_DEVICE_SHA256||'')||
    await digest(encoder.encode(bearer.slice(7)))!==env.CLRT_DEVICE_SHA256)return 'pair_required';
 if(!env.SENDS||!/^([1-9]|[1-9][0-9])$/.test(env.CLRT_DAILY_LIMIT||''))return 'paused';
 return 'ready';
}
async function boundedBody(message,limit){
 if(!message.body||Number(message.headers.get('Content-Length'))>limit)throw Error();
 const reader=message.body.getReader(),parts=[];let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>limit){await reader.cancel();throw Error();}
   parts.push(value);
  }
 }finally{reader.releaseLock();}
 const data=new Uint8Array(total);let at=0;
 for(const part of parts){data.set(part,at);at+=part.length;}
 return data;
}
// Per-deployment single-writer ledger. One attempt per reservation, even if
// the provider disconnects. Only an opaque digest and a UTC date are stored.
export class SendLedger{
 constructor(state,env){
  this.db=state.storage.sql;this.env=env;
  this.db.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, day TEXT NOT NULL)');
 }
 async fetch(request){
  const id=new URL(request.url).pathname.slice(1);
  if(request.method!=='POST'||!hex.test(id)||this.env.CLRT_GPT_ENABLED!=='yes')return new Response(null,{status:403});
  const day=new Date().toISOString().slice(0,10);
  if(this.db.exec('SELECT 1 FROM attempts WHERE id=?',id).toArray().length)return new Response(null,{status:409});
  const limit=Number(this.env.CLRT_DAILY_LIMIT);
  if(!Number.isInteger(limit)||limit<1||limit>99||this.db.exec('SELECT count(*) AS n FROM attempts WHERE day=?',day).toArray()[0].n>=limit)return new Response(null,{status:429});
  this.db.exec('INSERT INTO attempts (id, day) VALUES (?, ?)',id,day);
  return new Response(null,{status:201});
 }
}
async function format({manifest,files}){
 if(manifest.attachmentSlots.some(s=>s.required&&s.role!=='STRUCTURED_RESPONSE'))throw Error();
 const launcher=manifest.externalChatLauncher.text;
 if(await digest(encoder.encode(launcher))!=='5047b507906944a263ba9724922742e5de4512f465f7fccaff2d85bd8aeff526')throw Error();
 const content=[{type:'input_text',text:launcher}];
 // Preserve UTF-8 file text verbatim. Each separate part names the canonical
 // path so files with the same basename in different folders remain distinct.
 const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
 for(const file of files){
  if(!/^(text\/[^;]+|application\/(json|[^;]+\+json|xml|javascript|x-ndjson|octet-stream))(?:;|$)/i.test(file.mediaType))throw Error();
  const text=decoder.decode(file.bytes);
  if(/[\x00-\x08\x0e-\x1f]/.test(text))throw Error();
  content.push({type:'input_text',text:'CLRT file '+JSON.stringify(file.path)+' ('+file.bytes.length+' bytes)\n'+text});
 }
 return JSON.stringify({model:'gpt-5.4-mini',store:false,max_output_tokens:16384,
  instructions:'Respond with the exact JSON object for response.json only. Files follow as separate labeled text parts. No web access, tools or external action permissions are provided. Never claim an action or observation that did not occur.',
  text:{format:{type:'json_object'}},input:[{role:'user',content}]});
}
async function processRequest(request,env){
 const url=new URL(request.url);
 if(request.headers.get('Origin')!==APP)return new Response(null,{status:403});
 if(url.search||!['/v1/status','/v1/stage'].includes(url.pathname))return response('missing',404);
 if(request.method==='OPTIONS')return response(null,204,{
  'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Authorization, Content-Type, X-CLRT-Package-SHA256',
  'Access-Control-Max-Age':'600'});
 if(request.method!=='POST')return response('method',405);
 const status=await readiness(request,env);
 if(url.pathname==='/v1/status')return response(status);
 if(status!=='ready')return response(status,status==='pair_required'?403:423);
 if(request.headers.get('Content-Type')!=='application/zip')return response('zip_required',415);
 const sha=request.headers.get('X-CLRT-Package-SHA256');
 if(!hex.test(sha||''))return response('digest_required',400);
 let data,pkg,body;
 try{data=await boundedBody(request,LIMIT);}catch{return response('size',413);}
 if(await digest(data)!==sha)return response('digest_mismatch',400);
 try{pkg=await readStagePackage(data);body=await format(pkg);}catch{return response('unsupported_package',422);}
 const key=await digest(encoder.encode(JSON.stringify([pkg.manifest.jobId,pkg.manifest.operationReservationId])));
 const ledger=env.SENDS.get(env.SENDS.idFromName('clrt-gpt-v1'));
 const admitted=await ledger.fetch('https://ledger/'+key,{method:'POST'});
 if(admitted.status!==201)return response('blocked',admitted.status===409?409:admitted.status===429?429:423);
 const upstream=await fetch('https://api.openai.com/v1/responses',{
  method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},
  body,signal:AbortSignal.timeout(210000)});
 if(!upstream.ok)return response('provider_failed',502);
 const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await boundedBody(upstream,LIMIT)));
 const messages=result.output?.filter(x=>x.type==='message');
 const message=messages?.[0],part=message?.content?.[0];
 if(result.status!=='completed'||result.error||messages?.length!==1||message?.role!=='assistant'||
    message.status!=='completed'||message.content?.length!==1||part?.type!=='output_text'||
    typeof part.text!=='string'||!part.text.trim()||!part.text.isWellFormed())return response('incomplete',502);
 // No parse/re-stringify of response.json. CLRT preserves and validates those bytes locally.
 return new Response(encoder.encode(part.text),{headers:{
  'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Access-Control-Allow-Origin':APP,'Vary':'Origin','Access-Control-Expose-Headers':'X-CLRT-Package-SHA256',
  'X-CLRT-Package-SHA256':sha}});
}
export default {async fetch(request,env){
 try{return await processRequest(request,env);}catch{return response('unconfirmed',502);}
}};
