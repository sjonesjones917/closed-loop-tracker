import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,webcrypto} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {projectStoreRuntime,publicationAdapterDerivation} from './test-history-publication-runtime.mjs';
import {historyPublicationCounterfactual} from './test-history-publication-inverse.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
export const PUBLICATION_INPUTS=["workbook.js", "hash.js", "byte-page-codec.js", "byte-page-codec-v2.js", "logical-node-reader.js", "history-catalog-reader.js", "logical-node-writer.js", "json-source-preparation.js", "source-scratch-store.js", "workflow-schema.js", "test-runtime.js", "test-worker.js", "workflow-engine.js", "prompt-engine.js", "response-ingestion.js", "project-store.js", "app-core.js", "test-project-store-runtime.mjs", "verifier-runtime.mjs", "test-history-publication.mjs", "test-history-publication-faults.mjs", "test-history-publication-mutations.mjs", "test-history-publication-oracles.mjs", "test-history-publication-runtime.mjs", "test-history-publication-inverse.mjs"];
const inputHashes=()=>Object.fromEntries(PUBLICATION_INPUTS.map(n=>[n,sha(fs.readFileSync(n))]));
const candidate=fs.readFileSync('project-store.js','utf8'),original=historyPublicationCounterfactual(candidate);
const pins={files:inputHashes()},here=process.cwd();
const report={schema:'clrt-history-publication-differential/1',synthetic:true,actualIndexedDB:false,actualWorker:false,counterfactualKind:'CANDIDATE_LOCAL_LEGACY_PUBLICATION',adapterDerivation:publicationAdapterDerivation,sourceBefore:inputHashes(),baselineSha256:sha(original),candidateSha256:sha(candidate),cases:[],failures:[],limitations:['The real application store runs in its existing Map transaction adapter; native event lifetime and transaction serialization are separate.','The initial publication backend retains complete legacy History values and does not establish a memory or capacity improvement.','Controlled clocks and IDs are test inputs, not application entropy or time changes.']};
const hits=[
 ['ordinary','async function commitHistory(tx,prepared){'],
 ['root','async function commitRootCheckpoint(jobId,project,verifiedRead,prepared,operationId,checkpointId,checkpointProgress=null){'],
 ['restore',/^async function restoreCheckpoint\([^\n]*\)\{$/gm],
 ['operational-call','await commitHistory(tx,prepared);assertOperationalCommit();'],
 ['checkpoint-call','await commitHistory(tx,prepared);recordWorkerCommit(tx,operationId,checkpointProject,checkpointDigest,checkpointId);'],
 ['clone-source-call','await commitHistory(tx,creation.sourceHistory);'],
 ['unchanged-call','if(preparedHistory)await commitHistory(tx,preparedHistory);assertPreparedClone();'],
 ['canonical-call',"await commitHistory(tx,preparedHistory);fault('during-project-write');"],
 ['remove-call',"await commitHistory(tx,prepared);\n    if(expected!==undefined"],
 ['import-call','await commitHistory(tx,prepared);\n    for(const existing of existingArtifacts)']
];
function observed(source){
 for(const [name,anchor] of hits){
  assert.equal(source.split(anchor).length,2,'ACTUAL_OWNER_SINGLE_ANCHOR '+name);
  const insertion=`globalThis.__publicationHit(${JSON.stringify(name)});`;
  source=source.replace(anchor,match=>match.startsWith('async function')?match+insertion:insertion+match);
 }
 return source;
}
async function graph(value){
 const seen=new Map();let next=0;
 async function visit(v){
  if(v===null)return['null'];const type=typeof v;
  if(type!=='object')return[type,type==='number'?(Object.is(v,-0)?'-0':Number.isNaN(v)?'NaN':String(v)):type==='undefined'?null:v];
  if(seen.has(v))return['ref',seen.get(v)];const id=next++;seen.set(v,id);
  if(v instanceof Blob)return['blob',id,v.type,v.size,Buffer.from(await v.arrayBuffer()).toString('base64')];
  if(Object.prototype.toString.call(v)==='[object ArrayBuffer]')return['buffer',id,Buffer.from(new Uint8Array(v)).toString('base64')];
  if(ArrayBuffer.isView(v))return['view',id,Object.prototype.toString.call(v),v.byteOffset,v.byteLength,await visit(v.buffer)];
  const pairs=[];for(const key of Object.keys(v))pairs.push([key,await visit(v[key])]);return Array.isArray(v)?['array',id,v.length,...pairs]:['object',id,...pairs];
 }
 return visit(value);
}
async function fingerprint(r){const result=[];for(const [name,rows]of r.rows)for(const [key,row]of rows)result.push([name,key,await graph(row)]);return sha(JSON.stringify(result));}
function setup(source,{seed=1}={}){
 let serial=0,ticks=0,clockObserver=()=>{};const fixed=Date.parse('2026-11-30T22:00:00.000Z');
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:[fixed]));ticks++;clockObserver(['clock','construct',args.length]);}static now(){ticks++;clockObserver(['clock','now']);return fixed;}}
 const crypto={subtle:webcrypto.subtle,randomUUID:()=>`${seed.toString(16).padStart(8,'0')}-0000-4000-8000-${(++serial).toString(16).padStart(12,'0')}`,getRandomValues:v=>{for(let i=0;i<v.byteLength;i++)v[i]=(seed+serial+i)%256;serial++;return v;}};
 const witnesses=[];
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':observed(source)},storageWorker:false,environment:{Date:FixedDate,crypto,__publicationHit:name=>witnesses.push(name),BroadcastChannel:class{postMessage(){}close(){}}}});
 const open=r.runtime.openStorageTransaction;let trace=[],requestOrdinal=0,faultAt=null,transactionOrdinal=0;
 clockObserver=event=>trace.push(event);
 r.runtime.openStorageTransaction=async(names,mode)=>{
  const tx=await open(names,mode),txId=++transactionOrdinal;trace.push(['open',txId,Array.isArray(names)?Array.from(names):names,mode]);const getStore=tx.objectStore;
  tx.objectStore=name=>{
   const object=getStore(name),wrapped={};
   for(const [method,value]of Object.entries(object)){
    if(typeof value!=='function'){wrapped[method]=value;continue;}
    wrapped[method]=(...args)=>{
     if(method==='index'){
      const index=value(...args),out={};for(const [operation,fn]of Object.entries(index))out[operation]=(...rest)=>perform(name,'index:'+args[0]+':'+operation,rest,()=>fn(...rest));return out;
     }
     return perform(name,method,args,()=>value(...args));
    };
   }
   function perform(store,method,args,run){
    const rawKey=method==='put'?(store==='projects'?args[0].jobId:store==='artifacts'?args[0].artifactId:args[0].key):args[0]??null;
    const key=rawKey&&typeof rawKey==='object'?JSON.parse(JSON.stringify(rawKey)):rawKey;
    const counted=mode==='readwrite';if(counted)requestOrdinal++;
    trace.push(['request',txId,mode,store,method,key,counted?requestOrdinal:null]);assert.ok(trace.length<=20000,'BOUNDED_TEST_TRACE');
    if(counted&&requestOrdinal===faultAt){const error=Object.assign(new Error('Injected publication native-request failure.'),{code:'PUBLICATION_REQUEST_FAULT'});throw error;}
    return run();
   }
   return wrapped;
  };
  const commit=tx.commit.bind(tx),abort=tx.abort.bind(tx);tx.commit=()=>{trace.push(['commit',txId]);return commit();};tx.abort=()=>{trace.push(['abort',txId]);return abort();};return tx;
 };
 return Object.assign(r,{witnesses,clock:()=>ticks,resetTrace(){trace=[];requestOrdinal=0;transactionOrdinal=0;witnesses.length=0;},trace:()=>trace,faultAt:n=>{faultAt=n;requestOrdinal=0;},clearFault:()=>{faultAt=null;},requestCount:()=>requestOrdinal});
}
async function blank(r,id){let p=r.core.createBlankState(id);r.engine.ensureShape(p);r.engine.recalculate(p);return r.store.writeProject(p,{expectedProjectRevision:0});}
const view=(r,text)=>r.copy({activeView:'Workflow',activeStage:1,scrollX:0,scrollY:0,drafts:{'#stage-output':{value:text}}});
const splitActions=new Set(['cold-import','repeat-import-existing-activation','reexport']);
const internalHistoryRequest=event=>event[0]==='request'&&event[3]==='meta'&&typeof event[5]==='string'&&/^(?:historyIndex|historyEntries):v1:/.test(event[5]);
function logicalTrace(trace){
 const requests=new Map(),privateReads=new Set(),ids=new Map();let ordinal=0;
 for(const e of trace)if(e[0]==='request'){
  const grouped=requests.get(e[1])||[];grouped.push(e);requests.set(e[1],grouped);
 }
 for(const [id,events]of requests)if(events[0][2]==='readonly'&&events.every(internalHistoryRequest))privateReads.add(id);
 const result=[];
 for(const event of trace){
  if(event[0]==='clock'){result.push(event);continue;}
  const [kind,tx]=event;if(privateReads.has(tx)||internalHistoryRequest(event))continue;
  if(kind==='open')ids.set(tx,ids.size+1);
  assert(ids.has(tx),'PUBLICATION_PHASE_HAS_OPEN');
  const copy=event.slice();copy[1]=ids.get(tx);
  if(kind==='request'&&copy[2]==='readwrite')copy[6]=++ordinal;
  result.push(copy);
 }
 return result;
}
async function logicalRows(r){
 const rows=[];
 for(const [store,data]of r.rows)for(const [key,row]of data){
  if(store==='meta'&&/^(?:historyIndex|historyEntries):v1:/.test(key))continue;
  const value=store==='meta'&&row?.historyPages?{key,value:await r.store.metaGet(key),updatedAt:row.updatedAt}:row;
  rows.push([store,key,await graph(value)]);
 }
 return sha(JSON.stringify(rows));
}
async function step(r,name,operation,observations){
 r.resetTrace();const beforeClock=r.clock(),result=await operation(),clockCalls=r.clock()-beforeClock;
 const trace=r.trace().slice(),witnesses=[...r.witnesses],rowsSha256=await fingerprint(r);
 const split=[...r.rows.get('meta').values()].some(row=>row?.historyPages?.schema==='closed-loop-history-entries/4');
 const logicalRowsSha256=split?await logicalRows(r):rowsSha256;
 observations.push({name,clockCalls,trace,witnesses,rowsSha256,logicalRowsSha256,split,result:await graph(result)});
 return result;
}
async function lifecycle(source){
 const r=setup(source),observations=[];let p,q,copy;
 p=await step(r,'canonical-first',()=>blank(r,'PUBLICATION-A'),observations);
 const start=(await r.store.historyList(p.job.JOB_ID)).activeId,originalProject=r.copy(p);
 await step(r,'warm-root-checkpoint',()=>r.store.saveCheckpoint(p.job.JOB_ID,{view:view(r,'root view'),expectedProjectRevision:p.revision,operationId:'root-op'}),observations);
 p=await step(r,'unchanged-project',()=>r.store.writeProject(p,{expectedProjectRevision:p.revision,operationId:'unchanged-op'}),observations);
 p=await step(r,'operational-view',()=>{const next=r.copy(p);next.activeView='Records';return r.store.writeProject(next,{operational:true,expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operationId:'operational-op'});},observations);
 p=await step(r,'canonical-title',()=>{const next=r.copy(p);next.job.JOB_TITLE='Changed';return r.store.writeProject(next,{expectedProjectRevision:p.revision,operationId:'canonical-op'});},observations);
 await step(r,'stale-view-preserved',()=>r.store.saveCheckpoint(p.job.JOB_ID,{view:view(r,'old tab text'),expectedProjectRevision:originalProject.revision,expectedStateSha256:originalProject.projectSha256}),observations);
 q=await step(r,'second-project',()=>blank(r,'PUBLICATION-B'),observations);
 [p,q]=await step(r,'multi-project-write',()=>{const a=r.copy(p),b=r.copy(q);a.job.JOB_TITLE='Batch A';b.job.JOB_TITLE='Batch B';return r.store.writeAll([a,b]);},observations);
 await step(r,'session',()=>r.store.beginHistorySession('PUBLICATION-SESSION'),observations);
 const beforeRestore=(await r.store.historyList(p.job.JOB_ID)).activeId;
 p=(await step(r,'restore-undo',()=>r.store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:p.revision,mode:'UNDO',operationId:'restore-op'}),observations)).project;
 p=(await step(r,'restore-redo',()=>r.store.restoreCheckpoint(p.job.JOB_ID,beforeRestore,{expectedProjectRevision:p.revision,mode:'REDO'}),observations)).project;
 copy=await step(r,'clone-source-and-destination',()=>r.store.createProject({commandId:'PUBLICATION-CLONE',sourceJobId:p.job.JOB_ID,expectedSourceSha256:p.projectSha256}),observations);
 const remove={expectedProjectRevision:copy.revision,idempotencyKey:'PUBLICATION-REMOVE'};
 await step(r,'remove',()=>r.store.removeProject(copy.job.JOB_ID,remove),observations);
 await step(r,'remove-retry',()=>r.store.removeProject(copy.job.JOB_ID,remove),observations);
 const next=r.copy(p);next.job.JOB_TITLE='Still unconfirmed candidate';const pending=r.copy({activeView:'Workflow',activeStage:1,drafts:{},pendingMutation:{baseProjectSha256:p.projectSha256,next,impact:r.store.mutationImpact(p,next),expectedProjectRevision:p.revision}});
 await step(r,'pending-candidate-view',()=>r.store.saveCheckpoint(p.job.JOB_ID,{expectedProjectRevision:p.revision,view:pending}),observations);
 const backup=await step(r,'export',()=>r.store.exportPackage(p.job.JOB_ID),observations);
 const fresh=setup(source,{seed:2});let imported;
 imported=await step(fresh,'cold-import',()=>fresh.store.importPackage(backup,{operationId:'import-op'}),observations);
 assert.equal((await fresh.store.readHistoryView(imported.job.JOB_ID)).pendingMutation.next.job.JOB_TITLE,'Still unconfirmed candidate','EXACT_PENDING_CANDIDATE');
 await step(fresh,'repeat-import-existing-activation',()=>fresh.store.importPackage(backup),observations);
 const exported=await step(fresh,'reexport',()=>fresh.store.exportPackage(imported.job.JOB_ID),observations);
 return {observations,backupSha256:sha(new Uint8Array(await backup.arrayBuffer())),reexportSha256:sha(new Uint8Array(await exported.arrayBuffer())),allWitnesses:[...new Set(observations.flatMap(v=>v.witnesses))].sort()};
}
async function nativeValues(source){
 const r=setup(source),p=await blank(r,'NATIVE-VALUES'),key='recovery:'+p.job.JOB_ID,state=await r.store.metaGet(key);
 vm.runInContext('globalThis.__nativeUnknown=(()=>{const shared={text:"\\ud800",missing:undefined,nan:NaN,positive:Infinity,negative:-Infinity,minusZero:-0};return {one:shared,two:shared,blob:new Blob([new Uint8Array([0,255,17])],{type:"application/x-preserved"}),buffer:new Uint8Array([4,5,6]),sparse:new Array(3),trailing:Object.assign(new Array(5),{1:"one"})};})();',r.runtime);
 assert.notDeepEqual(await graph([]),await graph(new Array(3)),'ARRAY_LENGTH_FINGERPRINT_ORACLE');const nativeCopy=structuredClone(r.runtime.__nativeUnknown);assert.deepEqual(await graph(r.copy(r.runtime.__nativeUnknown)),await graph(nativeCopy),'TEST_ADAPTER_NATIVE_ARRAY_COPY_ORACLE');
 state.unknown=r.runtime.__nativeUnknown;await r.store.metaPut(key,state);r.resetTrace();
 const next=r.copy(p);next.job.JOB_TITLE='Retain native unknown';await r.store.writeProject(next,{expectedProjectRevision:p.revision});
 const retained=await r.store.metaGet(key);assert.equal(retained.unknown.sparse.length,3,'SPARSE_LENGTH_PRESERVED');assert.equal(Object.keys(retained.unknown.sparse).length,0,'SPARSE_HOLES_PRESERVED');assert.equal(retained.unknown.trailing.length,5,'TRAILING_HOLES_PRESERVED');assert.deepEqual(Object.keys(retained.unknown.trailing),['1']);assert.equal(retained.unknown.one,retained.unknown.two,'LEGACY_ALIAS_PRESERVED');assert.ok(Object.hasOwn(retained.unknown.one,'missing'));assert.ok(Number.isNaN(retained.unknown.one.nan));assert.ok(Object.is(retained.unknown.one.minusZero,-0));assert.equal(retained.unknown.one.text,'\ud800');
 return{trace:r.trace(),rowsSha256:await fingerprint(r),unknown:await graph(retained.unknown)};
}
async function check(name,fn){const began=performance.now();try{const facts=await fn();report.cases.push({id:name,status:'PASS',elapsedMs:performance.now()-began,...facts});process.stderr.write(name+' PASS\n');}catch(error){report.cases.push({id:name,status:'FAIL',elapsedMs:performance.now()-began,error:{name:error?.name,code:error?.code,message:error?.message,stack:error?.stack}});throw error;}}
export {setup,graph,fingerprint,blank,view,observed,lifecycle,nativeValues,original,candidate,pins,here,sha,inputHashes};
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
const began=performance.now();
try{
 await check('actual-lifecycle-exact-before-after',async()=>{
  const a=await lifecycle(original),b=await lifecycle(candidate);
  assert.deepEqual([b.backupSha256,b.reexportSha256,b.allWitnesses],[a.backupSha256,a.reexportSha256,a.allWitnesses],'EXACT_PUBLICATION_BACKUP_ORACLE');
  assert.equal(b.observations.length,a.observations.length);
  for(let i=0;i<b.observations.length;i++){
   const before=a.observations[i],after=b.observations[i],split=splitActions.has(before.name);
   assert.equal(before.split,false);assert.equal(after.split,split,'ACTUAL_HISTORY_LAYOUT '+before.name);
   if(!split){assert.deepEqual(after,before,'EXACT_PUBLICATION_LIFECYCLE_ORACLE '+before.name);continue;}
   // The new representation must preserve every application row, clock, return
   // value, and public request. Its internal nodes have their own fault owner.
   for(const key of ['name','clockCalls','witnesses','logicalRowsSha256','result'])assert.deepEqual(after[key],before[key],'EXACT_PUBLICATION_LOGICAL_ORACLE '+before.name+' '+key);
   assert.deepEqual(logicalTrace(after.trace),logicalTrace(before.trace),'EXACT_PUBLICATION_LOGICAL_REQUEST_ORACLE '+before.name);
   assert.notEqual(after.rowsSha256,before.rowsSha256,'SPLIT_LAYOUT_ACTUALLY_OBSERVED');
  }
  for(const name of hits.map(x=>x[0]))assert.ok(b.allWitnesses.includes(name),'ACTUAL_OWNER_COVERAGE '+name);
  return {actions:b.observations.map(v=>({name:v.name,clockCalls:v.clockCalls,rowsSha256:v.rowsSha256,traceSha256:sha(JSON.stringify(v.trace)),logicalRowsSha256:v.logicalRowsSha256,logicalTraceSha256:sha(JSON.stringify(logicalTrace(v.trace))),split:v.split,witnesses:v.witnesses})),backupSha256:b.backupSha256,reexportSha256:b.reexportSha256,allWitnesses:b.allWitnesses};
 });
 await check('unknown-native-values-and-aliases',async()=>{const a=await nativeValues(original),b=await nativeValues(candidate);assert.deepEqual(b,a,'EXACT_NATIVE_HISTORY_VALUES_ORACLE');return{rowsSha256:b.rowsSha256,traceSha256:sha(JSON.stringify(b.trace)),unknownSha256:sha(JSON.stringify(b.unknown)),nativeAliases:true,undefined:true,loneSurrogate:true,nonfinite:true,negativeZero:true,actualBlobBytes:true,sparseLength:true,trailingHoles:true,sequentialAliasVisit:true};});
}catch(error){report.failures.push({name:error?.name,code:error?.code,message:error?.message});process.exitCode=1;}
report.elapsedMs=performance.now()-began;report.maxRSSBytes=process.resourceUsage().maxRSS*1024;report.sourceAfter=inputHashes();report.sourcesStable=JSON.stringify(report.sourceBefore)===JSON.stringify(report.sourceAfter);report.status=!report.failures.length&&report.sourcesStable?'PASS':'FAIL';
console.log(JSON.stringify(report,null,2));
}
