import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

// Actual production decoder/cache, with a private fixture-only observation
// handle. This is the explicit transaction adapter, not native IDB or a browser.
const source=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
// Candidate-local unbounded-cache counterfactual, not a historical source.
// Exact frozen-12e comparisons are retained separately in the planning evidence.
let reference=source;
for(const [before,after]of [['verifiedHistoryParts=decodedHistoryPartCache();','verifiedHistoryParts=new Map();'],['verifiedParts=decodedHistoryPartCache(2),validatedProjections','verifiedParts=new Map(),validatedProjections']]){assert.equal(reference.split(before).length,2);reference=reference.replace(before,after);}
const fault=process.argv.includes('--fault=unbounded-cache');
const subject=fault?source.replace('function decodedHistoryPartCache(copies=1){','function decodedHistoryPartCache(copies=1){return new Map();'):source;
const anchor='globalThis.closedLoopProjectStore=Object.freeze({STORAGE_IO_TIMEOUT_MS';
const probe="globalThis.__decodedCacheFixture={cache:typeof decodedHistoryPartCache==='function'?decodedHistoryPartCache:null,restore:restoreHistoryProject,holders:importDigestHolders,scopes:importProjectDigestScopes};\n";
function runtime(text){
 assert.equal(text.split(anchor).length,2,'UNIQUE_PRIVATE_FIXTURE_ANCHOR');
 const instrumented=text.replace(anchor,probe+anchor);assert.equal(instrumented.replace(probe,''),text,'EXACT_PRIVATE_FIXTURE_REVERSE');
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':instrumented}}),api=r.runtime.__decodedCacheFixture;
 delete r.runtime.__decodedCacheFixture;assert.equal(Object.hasOwn(r.runtime,'__decodedCacheFixture'),false);
 return {...r,api};
}
const r=runtime(subject),old=runtime(reference),cases=[],differentials=[],start=performance.now();
const canonical=value=>JSON.stringify(value); // These fixture objects have fixed ASCII keys in canonical order.
function part(value,jobId='CACHE-JOB'){
 const text=canonical(value),blob=new Blob([text]),sha256=sha(text);
 return {value,blob,sha256,byteSize:blob.size,jobId};
}
function body(file,key='value'){
 return {jobId:'CACHE-JOB',project:{[key]:null},projectParts:{schema:'closed-loop-recovery-project-parts/1',entries:[{path:[key],sha256:file.sha256,byteSize:file.byteSize}]}};
}
async function restore(target,file,cache,files=new Map([[file.sha256,file]]),digests=null){
 return target.api.restore(target.copy(body(file)),async key=>files.get(key),cache,digests);
}
async function check(id,run){
 try{const evidence=await run();cases.push({id,status:'PASS',...evidence});}
 catch(error){cases.push({id,status:'FAIL',error:{name:error.name,message:error.message,code:error.code}});}
}
function bounded(cache){assert.ok(Number.isSafeInteger(cache.byteSize)&&cache.byteSize<=8*1024*1024,'DECODED_CACHE_BOUND_ORACLE');assert.ok(cache.size<=128,'DECODED_CACHE_ENTRY_BOUND_ORACLE');}
await check('actual-budget-lru-entry-and-weight-accounting',async()=>{
 const cache=r.api.cache(),a={contents:'a',byteSize:4*1024*1024},b={contents:'b',byteSize:4*1024*1024},c={contents:'c',byteSize:4*1024*1024};
 cache.set('a',a).set('b',b);assert.equal(cache.get('a'),a);cache.set('c',c);
 assert.equal(cache.get('b'),undefined,'LRU_EVICTS_LEAST_RECENT');assert.equal(cache.get('a'),a);bounded(cache);
 cache.set('a',{contents:'replacement',byteSize:1});assert.equal(cache.byteSize,4*1024*1024+1,'REPLACEMENT_RELEASES_PRIOR_CHARGE');
 const tiny=r.api.cache();for(let i=0;i<300;i++){tiny.set(i,{contents:null,byteSize:0});bounded(tiny);}assert.equal(tiny.size,128);
 const imported=r.api.cache(2);imported.set('a',a).set('b',b);assert.equal(imported.size,1);assert.equal(imported.byteSize,8*1024*1024);assert.equal(imported.get('a'),undefined);
 return {budgetEncodedBytes:8*1024*1024,maxEntries:128,importSnapshotCharge:2};
});
await check('oversized-values-bypass-admission-without-rejection',async()=>{
 const file=part('x'.repeat(4*1024*1024)),cache=r.api.cache(2),digests=new WeakMap();
 const output=await restore(r,file,cache,undefined,digests);assert.equal(output.value,file.value);assert.equal(cache.size,0);assert.equal(cache.byteSize,0);
 return {actualEncodedBytes:file.byteSize,chargeCopies:2,admitted:false,decodedExactly:true};
});
await check('unique-root-parts-release-cache-retention-and-redecode',async()=>{
 const cache=r.api.cache(),reference=new Map(),files=Array.from({length:4},(_,i)=>part(String(i).repeat(3*1024*1024))),db=new Map(files.map(f=>[f.sha256,f]));
 let reads=0,maxCharge=0;const read=async key=>{reads++;return db.get(key);};
 for(const file of files){const actual=await r.api.restore(r.copy(body(file)),read,cache),expected=await restore(old,file,reference,db);assert.equal(actual.value,expected.value);bounded(cache);maxCharge=Math.max(maxCharge,cache.byteSize);}
 assert.equal(cache.get(files[0].sha256),undefined,'OLDEST_ROOT_PART_RELEASED');assert.equal(reference.size,4);
 const before=reads;assert.equal((await r.api.restore(r.copy(body(files[0])),read,cache)).value,files[0].value);assert.equal(reads,before+1,'EVICTION_REENTERS_EXISTING_READER');
 return {uniqueParts:4,uniqueEncodedBytes:files.reduce((n,f)=>n+f.byteSize,0),unboundedRetainedParts:reference.size,cacheRetainedParts:cache.size,maxEncodedCharge:maxCharge,reads};
});
await check('import-cached-value-mutation-redecodes-original-bytes',async()=>{
 const file=part({items:[{value:'original'}]}),cache=r.api.cache(2),digests=new WeakMap(),files=new Map([[file.sha256,file]]);
 const first=await restore(r,file,cache,files,digests);cache.get(file.sha256).contents.items[0].value='mutated';
 const second=await restore(r,file,cache,files,digests);assert.equal(second.value.items[0].value,'original');assert.equal(first.value.items[0].value,'original');
 second.value.items[0].value='caller-change';assert.equal(cache.get(file.sha256).contents.items[0].value,'original');
 return {privateSnapshotDetectsMutation:true,returnedValuesDoNotAlias:true};
});
await check('import-same-label-same-size-blob-replacement-refused',async()=>{
 const file=part({value:'alpha'}),cache=r.api.cache(2),digests=new WeakMap(),files=new Map([[file.sha256,file]]);
 await restore(r,file,cache,files,digests);const changed={...file,blob:new Blob([canonical({value:'omega'})])};assert.equal(changed.blob.size,file.blob.size);files.set(file.sha256,changed);
 await assert.rejects(()=>restore(r,file,cache,files,digests),error=>error.code==='HISTORY_FILE_INTEGRITY_FAILED');
 return {sameLabel:true,sameSize:true,actualBytesChanged:true,code:'HISTORY_FILE_INTEGRITY_FAILED'};
});
await check('size-and-job-mismatches-retain-original-refusals',async()=>{
 const file=part({value:'alpha'});
 for(const target of [old,r]){
  const cache=target===r?target.api.cache(2):new Map();
  await assert.rejects(()=>restore(target,file,cache,new Map([[file.sha256,{...file,jobId:'WRONG'}]]),new WeakMap()),error=>error.code==='HISTORY_VERSION_MISMATCH');
  await assert.rejects(()=>restore(target,file,cache,new Map([[file.sha256,{...file,blob:new Blob(['x'])}]]),new WeakMap()),error=>error.code==='HISTORY_FILE_INTEGRITY_FAILED');
 }
 return {counterfactualAndCandidateCodesEqual:true};
});
await check('holder-identity-survives-eviction-and-returned-scopes-bind',async()=>{
 const cache=r.api.cache(2),holder={scope:null,attempted:false};r.api.holders.set(cache,holder);
 for(let i=0;i<130;i++)cache.set(String(i),{contents:null,byteSize:1});assert.equal(r.api.holders.get(cache),holder);
 const output=await restore(r,part({value:'bound'}),cache,undefined,new WeakMap());assert.ok(holder.scope);assert.equal(r.api.scopes.get(output),holder.scope);
 r.runtime.closedLoopHash.disposeCanonicalDigestScope(holder.scope);r.api.holders.delete(cache);
 return {holderObjectPreserved:true,scopeBoundToReturnedProject:true};
});
await check('segmented-values-remain-exact-and-destination-independent',async()=>{
 const a=part([{value:'first'}]),b=part([{value:'second'}]),whole=[...a.value,...b.value,...a.value],text=canonical(whole),entry={path:['items'],sha256:sha(text),byteSize:Buffer.byteLength(text),segments:[a,b,a].map(f=>({sha256:f.sha256,byteSize:f.byteSize,count:1}))};
 const skeleton={jobId:'CACHE-JOB',project:{items:null},projectParts:{schema:'closed-loop-recovery-project-parts/2',entries:[entry]}},files=new Map([a,b].map(f=>[f.sha256,f]));
 const actual=await r.api.restore(r.copy(skeleton),async key=>files.get(key),r.api.cache(2),new WeakMap()),expected=await old.api.restore(old.copy(skeleton),async key=>files.get(key),new Map(),new WeakMap());
 assert.equal(canonical(actual),canonical(expected));actual.items[0].value='changed';assert.equal(actual.items[2].value,'first');
 return {exactCounterfactualOutput:true,repeatedSegmentsDoNotAlias:true,localSegmentsStillOutsideCacheBound:true};
});
await check('eviction-concurrent-corruption-differential-is-retained',async()=>{
 const file=part({value:'alpha'}),changed={...file,blob:new Blob([canonical({value:'omega'})])};
 for(const [name,target]of [['unbounded-counterfactual',old],['candidate',r]]){
  const cache=target===r?target.api.cache():new Map(),files=new Map([[file.sha256,file]]);await restore(target,file,cache,files);
  for(let i=0;i<129;i++)cache.set('pressure-'+i,{contents:null,byteSize:1});files.set(file.sha256,changed);
  try{const value=await restore(target,file,cache,files);differentials.push({name,outcome:'RETURNED_EARLIER_VERIFIED_VALUE',value:canonical(value)});}
  catch(error){differentials.push({name,outcome:'REFUSED',code:error.code,message:error.message});}
 }
 assert.equal(differentials[0].outcome,'RETURNED_EARLIER_VERIFIED_VALUE');assert.equal(differentials[1].code,'HISTORY_FILE_INTEGRITY_FAILED');
  return {reviewedDiagnosticOrderChange:true,scope:'Private part reader; complete export final verification is tested separately',observed:differentials};
});
const report={schema:'clrt-decoded-history-cache-focused/1',sourceSha256:sha(source),executedSourceSha256:sha(subject),unboundedCounterfactualSha256:sha(reference),testSha256:sha(fs.readFileSync(new URL(import.meta.url))),fault,synthetic:true,actualBrowser:false,actualWorker:false,sourceObservation:'Exact guarded private fixture handle; removed before tests. Production checks/hash/decoder unmodified.',elapsedMs:performance.now()-start,status:cases.every(row=>row.status==='PASS')?'PASS':'FAIL',cases,limitations:['Bound applies to admitted encoded-byte charge and count, not actual JS heap or total restoration memory.','Current segmented-array locals, parsed project, artifacts and metadata maps remain outside cache bound.','Reference is candidate-local unbounded-cache counterfactual, not historical application source.']};
const reportArg=process.argv.indexOf('--report');if(reportArg>=0)fs.writeFileSync(process.argv[reportArg+1],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
