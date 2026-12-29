// Offline only. Never open a connection or use a real credential.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import worker,{SendLedger} from './clrt-gpt.mjs';
import {zip,largePkg} from './archive.test.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const origin='https://closed-loop-tracker.sjones-jones917.workers.dev';
const device='a'.repeat(64);
const env={};
const endpoint='https://closed-loop-tracker-gpt.sjones-jones917.workers.dev/v1/';
const status=()=>worker.fetch(new Request(endpoint+'status',{method:'POST',headers:{origin,Authorization:'Bearer '+device}}),env).then(r=>r.json()).then(x=>x.status);
function stage(bytes=zip,override={},method='POST'){
 return worker.fetch(new Request(endpoint+'stage',{method,headers:{
  origin,Authorization:'Bearer '+device,'Content-Type':'application/zip','X-CLRT-Package-SHA256':sha(bytes),...override
 },body:method==='POST'?bytes:null}),env);
}
const db=new DatabaseSync(':memory:');
const ledger=new SendLedger({storage:{sql:{exec(q,...args){const rows=db.prepare(q).all(...args);return {toArray:()=>rows};}}}},env);
const calls=[];
const reply=' { "purpose": "synthetic transport test", "symbol": "é" }\n';
const original=globalThis.fetch;
globalThis.fetch=async (url,init)=>{
 calls.push({url,init});
 return Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:reply}]}]});
};
try{
 assert.equal(await status(),'paused');
 assert.equal((await stage()).status,423);
 assert.equal((await stage(zip,{origin:'https://example.com'})).status,403);
 const cors=await stage(zip,{},'OPTIONS');
 assert.equal(cors.status,204);assert.equal(cors.headers.get('Access-Control-Allow-Origin'),origin);
 env.CLRT_GPT_ENABLED='yes';assert.equal(await status(),'key_required');
 env.OPENAI_API_KEY='fixture';assert.equal(await status(),'pair_required');
 env.CLRT_DEVICE_SHA256=sha(device);assert.equal(await status(),'paused');
 env.SENDS={get:()=>({fetch:(...args)=>ledger.fetch(new Request(...args))}),idFromName:x=>x};
 env.CLRT_DAILY_LIMIT='1';assert.equal(await status(),'ready');
 assert.equal((await stage(zip,{Authorization:'Bearer '+'b'.repeat(64)})).status,403);
 assert.equal((await stage(zip,{'X-CLRT-Package-SHA256':'0'.repeat(64)})).status,400);
 assert.equal((await stage(zip,{'Content-Type':'text/plain'})).status,415);
 assert.equal((await stage(zip.slice(4))).status,422);
 assert.equal(calls.length,0);
 const accepted=await Promise.all([stage(),stage()]);
 assert.deepEqual(accepted.map(x=>x.status).sort(),[200,409]);
 const result=accepted.find(x=>x.ok);
 assert.equal(result.headers.get('X-CLRT-Package-SHA256'),sha(zip));
 assert.equal(await result.text(),reply);
 const second=new Uint8Array(await largePkg.blob.arrayBuffer());
 assert.equal((await stage(second)).status,429);
 assert.equal(calls.length,1);
 const {url,init}=calls[0];
 assert.equal(url,'https://api.openai.com/v1/responses');
 assert.equal(init.redirect,'error');assert.equal(init.method,'POST');
 assert.equal(init.headers.Authorization,'Bearer fixture');
 const body=JSON.parse(init.body);assert.equal(body.store,false);
 assert.equal(body.model,'gpt-5.4-mini');assert.equal(body.tools,undefined);
 assert.equal(body.input[0].content.length,4);
 assert(!init.body.includes(device));assert(!init.body.includes('Bearer fixture'));
 env.CLRT_DAILY_LIMIT='2';
 globalThis.fetch=async()=>Response.json({status:'incomplete',output:[],private:'test details'});
 const bad=await stage(second);assert.equal(bad.status,502);assert.doesNotMatch(await bad.text(),/test details/);
 assert.equal((await stage(second)).status,409);
 env.CLRT_GPT_ENABLED='no';assert.equal(await status(),'paused');
 assert.equal((await stage()).status,423);
 console.log('PASS: paused, origin, pairing, archive, concurrent duplicate, quota, request body, exact return and incomplete reply. No live API.');
}finally{globalThis.fetch=original;db.close();}
