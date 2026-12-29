import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {repeatedStagingBodySource} from './test-staging-body-write-inverse.mjs';
import {verifyStagingBodyPipeline,STAGING_BODY_OWNER_IMPORT,STAGING_BODY_OWNER_CALL} from './test-staging-body-write-pipeline.mjs';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {createHash,webcrypto} from 'node:crypto';
import {projectStoreRuntime,publicationAdapterDerivation} from './test-history-publication-runtime.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),source=here,sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const names=['workbook.js','hash.js','byte-page-codec.js','byte-page-codec-v2.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js','test-project-store-runtime.mjs','test-history-publication-runtime.mjs','verifier-runtime.mjs','test-staging-body-write.mjs','test-staging-body-write-inverse.mjs','test-staging-body-write-pipeline.mjs','verify-operational-persistence.mjs','verify-conformance-regressions.mjs','verification-evidence-catalog.mjs','human-combined-ui-evidence-contract.mjs','native-human-combined-evidence-contract.mjs','test-app-markup.mjs','test-canonical-prefix-supplier.mjs','test-complete-record-carrier-shapes.mjs','test-specification-field-registry.mjs','test-test-ir-primitive-support.mjs'];
const texts=Object.fromEntries(names.map(name=>[name,fs.readFileSync(path.join(source,name),'utf8')])),inputSha256=Object.fromEntries(names.map(name=>[name,sha(texts[name])]));
const imported=new Set();function checkImports(name){if(imported.has(name))return;assert(Object.hasOwn(texts,name),'STAGING_BODY_STATIC_INPUT_CLOSURE '+name);imported.add(name);for(const match of texts[name].matchAll(/^\s*(?:import|export)\s+(?:(?:[^;'\"\n]+?)\s+from\s+)?['\"](\.\/[^'\"]+)['\"]/gm))checkImports(match[1].slice(2));}checkImports('test-staging-body-write.mjs');
const candidate=texts['project-store.js'],original=repeatedStagingBodySource(candidate);
const bytes=Buffer.alloc(65536,0x61),bodySha=sha(bytes),jobId='SYNTHETIC-STAGING-BODY-PAIR',bodyKey='recovery:'+jobId+':bytes:'+bodySha;
const testInput={jobId,stage:1,blob:new Blob([bytes],{type:'text/plain'}),rawFilename:'response.json',mediaType:'application/json'};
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
async function state(r){const rows=[];for(const [store,values]of r.rows)for(const [key,value]of values)rows.push([store,key,await graph(value)]);return rows;}
function nativeUnknown(){const shared={tag:'unknown',absent:undefined,minusZero:-0,nan:NaN,infinity:Infinity},sparse=Array(5);sparse[1]=shared;const buffer=new ArrayBuffer(9);new Uint8Array(buffer).set([9,8,7,6,5,4,3,2,1]);const view=new Uint8Array(buffer,2,3),value={shared,alias:shared,sparse,buffer,view,viewAlias:view,other:new DataView(buffer,1,5),blob:new Blob(['unknown bytes'],{type:'text/unknown'})};value.cycle=value;return value;}
function setup(storeText,{seed='empty',failure=null,expectedPuts=1}={}){
 let ticks=0,serial=0,trace=[];const fixed=Date.parse('2026-11-30T23:00:00.000Z');
 class FixedDate extends Date{constructor(...args){const tick=ticks++;super(...(args.length?args:[fixed+tick]));trace.push(['clock','construct',args.length,tick]);}static now(){const tick=ticks++;trace.push(['clock','now',tick]);return fixed+tick;}}
 const crypto={subtle:webcrypto.subtle,randomUUID:()=>`00000000-0000-4000-8000-${(++serial).toString(16).padStart(12,'0')}`,getRandomValues:v=>webcrypto.getRandomValues(v)};
 const r=projectStoreRuntime({sourceOverrides:{...texts,'project-store.js':storeText},environment:{Date:FixedDate,crypto,BroadcastChannel:class{postMessage(){}close(){}}}});
 r.rows.get('meta').set('unrelated-preserved',r.copy({key:'unrelated-preserved',value:nativeUnknown(),updatedAt:'old-unknown'}));
 if(seed!=='empty'){
  const blob=new Blob([seed==='corrupt'?Buffer.alloc(bytes.length,0x62):bytes],{type:'text/old'}),row={key:bodyKey,value:{sha256:bodySha,blob,unknown:nativeUnknown()},unknownTop:undefined,updatedAt:'old-body'};
  if(seed==='private')row.byteStorage={retained:true};r.rows.get('meta').set(bodyKey,r.copy(row));
 }
 const open=r.runtime.openStorageTransaction;let bodyPuts=0,bodyBytes=0,transaction=0,activeFailure=failure;
 r.runtime.openStorageTransaction=async(names,mode)=>{
  const tx=await open(names,mode),id=++transaction,getStore=tx.objectStore;trace.push(['open',id,Array.isArray(names)?Array.from(names):names,mode]);
  tx.objectStore=name=>{
   const object=getStore(name),out={};for(const [method,fn]of Object.entries(object))out[method]=(...args)=>{
    const key=method==='put'?(name==='artifacts'?args[0].artifactId:args[0].key):args[0]??null;
    trace.push(['request',id,mode,name,method,key]);
    const body=method==='put'&&name==='meta'&&key===bodyKey,artifact=method==='put'&&name==='artifacts',staging=method==='put'&&name==='meta'&&String(key).startsWith('responseStaging:');
    if(body){bodyPuts++;bodyBytes+=args[0].value.blob.size;}
    if(activeFailure&&(activeFailure==='body-quota'&&body&&bodyPuts===expectedPuts||activeFailure==='artifact-abort'&&artifact||activeFailure==='staging-abort'&&staging))throw Object.assign(Error('Controlled synthetic request failure'),{name:activeFailure==='body-quota'?'QuotaExceededError':'AbortError',code:'SYNTHETIC_'+activeFailure});
    return fn(...args);
   };return out;
  };
  const commit=tx.commit.bind(tx),abort=tx.abort.bind(tx);tx.commit=()=>{trace.push(['commit',id]);if(activeFailure==='commit-abort'&&mode==='readwrite')throw Object.assign(Error('Controlled synthetic commit failure'),{name:'AbortError',code:'SYNTHETIC_commit-abort'});return commit();};tx.abort=()=>{trace.push(['abort',id]);return abort();};return tx;
 };
 if(failure==='phase')r.runtime.__closedLoopStorageFault='during-response-staging-write';
 return Object.assign(r,{trace:()=>trace,clock:()=>ticks,bodyPuts:()=>bodyPuts,bodyBytes:()=>bodyBytes,clearFailure(){activeFailure=null;delete r.runtime.__closedLoopStorageFault;},reset(){trace=[];ticks=0;serial=0;transaction=0;bodyPuts=0;bodyBytes=0;}});
}
async function caught(fn){try{return{ok:true,result:await fn()};}catch(error){return{ok:false,error};}}
function withoutFirstBodyPut(trace){let removed=false;return trace.filter(row=>{if(!removed&&row[0]==='request'&&row[3]==='meta'&&row[4]==='put'&&row[5]===bodyKey){removed=true;return false;}return true;});}
async function positive(storeText,expectedPuts,seed){
 const r=setup(storeText,{seed,expectedPuts}),unrelated=await graph(r.rows.get('meta').get('unrelated-preserved')),unknown=seed==='empty'?null:await graph(r.rows.get('meta').get(bodyKey).value.unknown);
 const outcome=await caught(()=>r.store.stageResponseFile(testInput));assert(outcome.ok,'STAGING_VERIFIED_BODY_REPLACEMENT_ORACLE '+outcome.error?.code);const result=outcome.result;
 assert.equal(r.bodyPuts(),expectedPuts,'STAGING_SINGLE_BODY_WRITE_ORACLE');assert.equal(r.bodyBytes(),expectedPuts*bytes.length,'STAGING_SUBMITTED_BODY_BYTES_ORACLE');
 const body=r.rows.get('meta').get(bodyKey);assert.deepEqual(Buffer.from(await body.value.blob.arrayBuffer()),bytes,'STAGING_EXACT_BODY_BYTES_ORACLE');assert.equal(body.value.blob.type,'application/json');
 assert.deepEqual(await graph(r.rows.get('meta').get('unrelated-preserved')),unrelated,'STAGING_UNKNOWN_UNRELATED_PRESERVED');if(unknown)assert.deepEqual(await graph(body.value.unknown),unknown,'STAGING_UNKNOWN_BODY_PRESERVED');
 const artifact=r.rows.get('artifacts').get('RAW-'+result.stagingId),staging=r.rows.get('meta').get(result.storageKey).value;
 assert(!Object.hasOwn(artifact,'blob')&&!Object.hasOwn(staging,'blob'),'STAGING_REFERENCES_ONLY');assert.equal(artifact.byteReference.sha256,bodySha);assert.deepEqual(await graph(artifact.byteReference),await graph(staging.byteReference));
 const custody=r.store.artifactCustodyState({jobId,artifactId:artifact.artifactId,filename:artifact.filename,byteSize:bytes.length,sha256:bodySha});assert.equal(custody,'TRUE','STAGING_REAL_READBACK_CUSTODY');
 return{rows:await state(r),result:await graph(result),trace:r.trace(),clock:r.clock(),bodyPuts:r.bodyPuts(),bodyBytes:r.bodyBytes(),custody};
}
export async function verifyStagingBodyWrite(){
assert.equal(process.env.APP_SOURCE,undefined,'STAGING_BODY_UNPINNED_RUNTIME_ORACLE');
const report={schema:'clrt-staging-body-write-owner/1',actualProductionFunctions:true,actualCandidateSource:true,sourceRootOverride:false,counterfactualKind:'CURRENT_SOURCE_REDUNDANT_FIRST_BODY_WRITE',actualBrowser:false,nativeIndexedDB:false,syntheticRequestFailures:true,nativeDiskOrMemorySavingsClaim:false,inputSha256,baselineSha256:sha(original),candidateSha256:sha(candidate),adapter:publicationAdapterDerivation,cases:[],faults:[]},started=performance.now();
async function check(id,fn){const begin=performance.now(),facts=await fn();report.cases.push({id,status:'PASS',elapsedMs:performance.now()-begin,...facts});}
for(const seed of ['empty','retained','corrupt'])await check('exact-stage-pair-'+seed,async()=>{
 const a=await positive(original,2,seed),b=await positive(candidate,1,seed);
 assert.deepEqual(b.rows,a.rows,'STAGING_ALL_DURABLE_ROWS_ORACLE');assert.deepEqual(b.result,a.result,'STAGING_EXACT_RESULT_ORACLE');assert.equal(b.clock,a.clock,'STAGING_EXACT_CLOCK_ORACLE');assert.deepEqual(b.trace,withoutFirstBodyPut(a.trace),'STAGING_ONLY_FIRST_BODY_REQUEST_REMOVED_ORACLE');
 return{beforeBodyPuts:a.bodyPuts,afterBodyPuts:b.bodyPuts,beforeSubmittedBytes:a.bodyBytes,afterSubmittedBytes:b.bodyBytes,rowsSha256:sha(JSON.stringify(b.rows)),traceSha256:sha(JSON.stringify(b.trace)),clockCalls:b.clock,custody:b.custody};
});
await check('private-carrier-refused-before-publication',async()=>{const facts=[];for(const text of [original,candidate]){const r=setup(text,{seed:'private'}),before=await state(r),outcome=await caught(()=>r.store.stageResponseFile(testInput));assert.equal(outcome.ok,false);assert.equal(outcome.error.code,'PRIVATE_BYTE_STORAGE_WRITE_DISABLED');assert.deepEqual(await state(r),before,'STAGING_PRIVATE_CARRIER_PRESERVED');assert.equal(r.bodyPuts(),0);facts.push({code:outcome.error.code,unchanged:true});}return{facts};});
for(const failure of ['phase','artifact-abort','body-quota','staging-abort','commit-abort'])await check('rollback-retry-'+failure,async()=>{
 const facts=[];for(const [text,expectedPuts]of [[original,2],[candidate,1]]){
  const r=setup(text,{seed:'corrupt',failure,expectedPuts}),before=await state(r),outcome=await caught(()=>r.store.stageResponseFile(testInput));assert.equal(outcome.ok,false,'STAGING_FAULT_REQUIRED');assert.equal(outcome.error.code,failure==='phase'?'INJECTED_STORAGE_FAILURE':'SYNTHETIC_'+failure);assert.deepEqual(await state(r),before,'STAGING_ATOMIC_ROLLBACK_ORACLE');
  const failureTrace=r.trace(),failureClock=r.clock();r.clearFailure();r.reset();const retry=await r.store.stageResponseFile(testInput);assert.equal(r.bodyPuts(),expectedPuts);assert.deepEqual(Buffer.from(await r.rows.get('meta').get(bodyKey).value.blob.arrayBuffer()),bytes);facts.push({rows:await state(r),result:await graph(retry),clock:r.clock(),code:outcome.error.code,failureTrace,failureClock});
 }
 assert.deepEqual(facts[1].failureTrace,withoutFirstBodyPut(facts[0].failureTrace),'STAGING_FAILURE_REQUEST_AND_CLOCK_DIFFERENTIAL');assert.equal(facts[1].failureClock,facts[0].failureClock);const withoutTrace=({failureTrace,...rest})=>rest;assert.deepEqual(withoutTrace(facts[1]),withoutTrace(facts[0]),'STAGING_RETRY_EXACT_DIFFERENTIAL');return{code:facts[0].code,unchangedOnFailure:true,retryRowsSha256:sha(JSON.stringify(facts[1].rows)),clockCalls:facts[1].clock,failureClockCalls:facts[1].failureClock,failureTraceSha256:sha(JSON.stringify(facts[1].failureTrace))};
});
await check('malformed-input-gates-before-any-write',async()=>{let refused=0;for(const text of [original,candidate])for(const input of [{...testInput,jobId:''},{...testInput,stage:31},{...testInput,blob:undefined}]){const r=setup(text),before=await state(r),outcome=await caught(()=>r.store.stageResponseFile(input));assert.equal(outcome.ok,false);assert.deepEqual(await state(r),before);assert.equal(r.bodyPuts(),0);refused++;}return{refused};});
for(const [fault,oracle,changed]of [
 ['restore-duplicate-body-write','STAGING_SINGLE_BODY_WRITE_ORACLE',candidate.replace('if(writeMode!==DEFER_RESPONSE_STAGING_BODY)meta.put(bodyRow);','meta.put(bodyRow);')],
 ['skip-final-body-write','STAGING_VERIFIED_BODY_REPLACEMENT_ORACLE',candidate.replace('if(writeMode!==DEFER_RESPONSE_STAGING_BODY)meta.put(bodyRow);','if(false)meta.put(bodyRow);')]
]){assert.notEqual(changed,candidate);const failure=await caught(()=>positive(changed,1,'corrupt'));assert.equal(failure.ok,false);assert.equal(failure.error.code,'ERR_ASSERTION');assert(failure.error.message.includes(oracle),'STAGING_INTENDED_MUTANT_ORACLE '+fault+' '+failure.error.message);report.faults.push({fault,oracle,detected:true,sourceSha256:sha(changed),actualFailure:{code:failure.error.code,message:failure.error.message}});}
report.inputSha256After=Object.fromEntries(names.map(name=>[name,sha(fs.readFileSync(path.join(source,name)))]));assert.deepEqual(report.inputSha256After,inputSha256,'STAGING_INPUTS_UNCHANGED');report.testSha256=sha(fs.readFileSync(fileURLToPath(import.meta.url)));report.status='PASS';report.elapsedMs=performance.now()-started;report.maxRSSBytes=process.resourceUsage().maxRSS*1024;
const pipeline=verifyStagingBodyPipeline(),owner=texts['verify-operational-persistence.mjs'],conformance=texts['verify-conformance-regressions.mjs'],controls=[];
for(const [fault,overrides,oracle]of [
 ['missing-owner-import',{owner:owner.replace(STAGING_BODY_OWNER_IMPORT,'')},'STAGING_BODY_OWNER_IMPORT_ORACLE'],['missing-owner-call',{owner:owner.replace(STAGING_BODY_OWNER_CALL,'')},'STAGING_BODY_OWNER_CALL_ORACLE'],
 ...[['omitted-test','test-staging-body-write.mjs'],['omitted-inverse','test-staging-body-write-inverse.mjs'],['omitted-pipeline','test-staging-body-write-pipeline.mjs']].map(([fault,name])=>[fault,{conformance:conformance.replaceAll("'"+name+"'","'omitted.mjs'")},'STAGING_BODY_SOURCE_INVENTORY_ORACLE'])
]){assert.throws(()=>verifyStagingBodyPipeline(overrides),e=>e.code==='ERR_ASSERTION'&&e.message.includes(oracle),'STAGING_BODY_INTENDED_PIPELINE_FAULT '+fault);controls.push({fault,oracle,detected:true});}
report.pipeline={...pipeline,controls};const admits=verificationCatalog['verify-operational-persistence.mjs'].checks.find(c=>c.id==='store.response-staging-single-body-write')?.condition;
assert.equal(typeof admits,'function','STAGING_BODY_CATALOG_OWNER_REQUIRED');assert.equal(admits(report),true,'STAGING_BODY_ACTUAL_REPORT_ADMITTED');
const mutations=[['missing-case',r=>r.cases.pop()],['missing-fault',r=>r.faults.pop()],['wrong-oracle',r=>r.faults[0].oracle='OTHER'],['wrong-current-source',r=>r.candidateSha256='0'.repeat(64)],['missing-source-pin',r=>delete r.inputSha256['project-store.js']],['native-overclaim',r=>r.nativeIndexedDB=true],['physical-saving-overclaim',r=>r.nativeDiskOrMemorySavingsClaim=true],['external-override',r=>r.sourceRootOverride=true],['wrong-counterfactual',r=>r.counterfactualKind='HISTORICAL'],['duplicate-write',r=>r.cases[0].afterBodyPuts=2],['lost-custody',r=>r.cases[0].custody='UNKNOWN'],['changed-timestamp-order',r=>r.cases[0].clockCalls++],['corrupt-repair-mismatch',r=>r.cases[2].rowsSha256='0'.repeat(64)],['rollback-lost',r=>r.cases[4].unchangedOnFailure=false],['missing-invocation-control',r=>r.pipeline.controls.pop()]];
for(const [name,mutate]of mutations){const changed=structuredClone(report);mutate(changed);assert.equal(Boolean(admits(changed)),false,'STAGING_BODY_CATALOG_REJECTION '+name);}report.catalogMutationControls=mutations.map(([name])=>name);
return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify({stagingBodyWrite:await verifyStagingBodyWrite()},null,2));
