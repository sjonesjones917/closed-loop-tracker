import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

// Public export/import on unchanged production owners over the explicit Map
// transaction adapter. A 64 KiB cache-policy variant makes eviction observable
// with a small project. Actual 8 MiB accounting is covered by the focused owner.
const source=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8'),sha=value=>createHash('sha256').update(value).digest('hex');
// Candidate-local reference: only these two cache owners are unbounded.
// It is not a retained historical application or an alternative integrity path.
let unboundedCounterfactual=source;for(const [before,after]of [['verifiedHistoryParts=decodedHistoryPartCache();','verifiedHistoryParts=new Map();'],['verifiedParts=decodedHistoryPartCache(2),validatedProjections','verifiedParts=new Map(),validatedProjections']]){assert.equal(unboundedCounterfactual.split(before).length,2);unboundedCounterfactual=unboundedCounterfactual.replace(before,after);}
const policy='const HISTORY_DECODED_PART_CACHE_BYTES=8*1024*1024,HISTORY_DECODED_PART_CACHE_ENTRIES=128;';assert.equal(source.split(policy).length,2);
const small=source.replace(policy,'const HISTORY_DECODED_PART_CACHE_BYTES=64*1024,HISTORY_DECODED_PART_CACHE_ENTRIES=128;');
const at='verifiedParts.set(part.sha256,value);';
function observe(text){assert.equal(text.split(at).length,3);return text.replaceAll(at,at+'globalThis.__cacheObserved(verifiedParts,Boolean(verifiedByteDigests),part);');}
const instant=Date.parse('2026-11-30T18:00:00Z');
class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[instant]));}static now(){return instant;}}
function realm(text,rows=null,{namespace='11111111',onInsert=null}={}){
 let serial=0;const metrics={inserts:0,maxEntries:0,maxEncodedCharge:0};
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':observe(text)},environment:{Date:FixtureDate,crypto:{subtle:crypto.subtle,getRandomValues:crypto.getRandomValues.bind(crypto),randomUUID:()=>namespace+'-0000-4000-8000-'+String(++serial).padStart(12,'0')},__cacheObserved(cache,importing,part){metrics.inserts++;metrics.maxEntries=Math.max(metrics.maxEntries,cache.size);const charge=cache.byteSize??[...cache.values()].reduce((n,row)=>n+row.byteSize*(importing?2:1),0);metrics.maxEncodedCharge=Math.max(metrics.maxEncodedCharge,charge);onInsert?.(r,cache,part,metrics);}}});
 if(rows)for(const [name,values]of rows)r.rows.set(name,new Map([...values].map(([key,value])=>[key,r.copy(value)])));
 return {...r,metrics};
}
const copyRows=r=>new Map([...r.rows].map(([name,values])=>[name,new Map([...values].map(([key,value])=>[key,r.copy(value)]))]));
async function fingerprint(rows){
 async function value(item){if(item instanceof Blob)return {blobSha256:sha(Buffer.from(await item.arrayBuffer())),byteSize:item.size,type:item.type};if(!item||typeof item!=='object')return item;if(Array.isArray(item))return Promise.all(item.map(value));const result={};for(const key of Object.keys(item).sort())result[key]=await value(item[key]);return result;}
 const result=[];for(const [name,values]of rows)result.push([name,await Promise.all([...values].map(async([key,item])=>[key,await value(item)]))]);return sha(JSON.stringify(result));
}
const cases=[],start=performance.now();
async function check(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{name:error.name,code:error.code,message:error.message,stack:error.stack}});}}
const fixture=realm(unboundedCounterfactual,null,{namespace:'00000000'});let project=fixture.core.createBlankState('CACHE-WORKFLOW');fixture.engine.ensureShape(project);
for(let i=0;i<6;i++){
 project=fixture.copy(project);project.projectData.rawResponses.push(fixture.copy({rawResponseId:'CACHE-'+i,stage:1,status:'PRESERVED',rawText:'CACHE-'+i+':'+String(i).repeat(24*1024)}));
 fixture.engine.recalculate(project);project=await fixture.store.writeProject(project,{expectedProjectRevision:Number(project.revision||0)});
}
const seed=copyRows(fixture),jobId=project.job.JOB_ID;
const original=realm(unboundedCounterfactual,seed),normal=realm(source,seed),bounded=realm(small,seed);
let exportBytes;
await check('cold-public-export-exact-package-bytes-with-eviction',async()=>{
 const packages=[];for(const r of [original,normal,bounded])packages.push(Buffer.from(await (await r.store.exportPackage(jobId)).arrayBuffer()));
 assert.deepEqual(packages[1],packages[0],'PRODUCTION_POLICY_EXACT_EXPORT_BYTES');assert.deepEqual(packages[2],packages[0],'EVICTION_EXACT_EXPORT_BYTES');
 assert.ok(original.metrics.maxEncodedCharge>64*1024);assert.ok(bounded.metrics.maxEncodedCharge<=64*1024);assert.ok(bounded.metrics.inserts>original.metrics.inserts,'EVICTION_REDECODE_OBSERVED');
 exportBytes=packages[0];return {packageSha256:sha(exportBytes),packageBytes:exportBytes.length,unboundedCounterfactual:original.metrics,productionPolicy:normal.metrics,smallPolicy:bounded.metrics};
});
await check('cold-public-import-exact-project-and-durable-rows',async()=>{
 assert.ok(exportBytes,'Export prerequisite');const runs=[realm(unboundedCounterfactual),realm(source),realm(small)],outputs=[];
 for(const r of runs){const result=await r.store.importPackage(new Blob([exportBytes]));outputs.push({project:JSON.stringify(result),rows:await fingerprint(r.rows)});}
 assert.deepEqual(outputs[1],outputs[0],'PRODUCTION_POLICY_EXACT_IMPORT');assert.deepEqual(outputs[2],outputs[0],'EVICTION_EXACT_IMPORT');
 assert.ok(runs[0].metrics.maxEncodedCharge>64*1024);assert.ok(runs[2].metrics.maxEncodedCharge<=64*1024);
 return {exactProject:true,exactAllRowsIncludingBlobHashes:true,unboundedCounterfactual:runs[0].metrics,productionPolicy:runs[1].metrics,smallPolicy:runs[2].metrics};
});
await check('fresh-realm-export-keeps-cold-result',async()=>{
 assert.ok(exportBytes);const fresh=realm(small,seed),bytes=Buffer.from(await (await fresh.store.exportPackage(jobId)).arrayBuffer());assert.deepEqual(bytes,exportBytes);return {exactPackageBytes:true,metrics:fresh.metrics};
});
await check('concurrent-same-label-corruption-full-export-differential',async()=>{
 let target;
 for(const [key,row]of seed.get('meta'))if(row.value?.blob instanceof Blob){const text=await row.value.blob.text();if(text.startsWith('"CACHE-0:')){target={key,row,text};break;}}
 assert.ok(target,'Unique first raw-text part exists');const outcomes=[];
 for(const [name,text]of [['unboundedCounterfactual',unboundedCounterfactual],['small-policy',small]]){
  let tampered=false,expectedRows=null;
  const r=realm(text,seed,{onInsert(owner,cache,part,metrics){
   // After the first part has been verified, wait until a complete cache
   // worth of later distinct values has been decoded. The later root's first
   // part must then miss in the bounded cache and hit in the original Map.
   if(!tampered&&metrics.inserts>=4){const prior=owner.rows.get('meta').get(target.key),blob=new Blob([target.text.replace('CACHE-0:','XACHE-0:')],{type:prior.value.blob.type});assert.equal(blob.size,prior.value.blob.size);owner.rows.get('meta').set(target.key,{...prior,value:{...prior.value,blob}});tampered=true;expectedRows=copyRows(owner);}
  }});
  let outcome;try{await r.store.exportPackage(jobId);outcome={returnedPackage:true};}catch(error){outcome={returnedPackage:false,code:error.code,message:error.message};}
  assert.ok(tampered,'Fault reached after earlier verified part');assert.equal(outcome.returnedPackage,false,'NO_CORRUPT_PACKAGE_RETURNED');assert.equal(await fingerprint(r.rows),await fingerprint(expectedRows),'REFUSAL_ADDS_NO_ROWS_OR_RECEIPTS');
  const refusedMetrics={...r.metrics};r.rows.get('meta').set(target.key,r.copy(target.row));
  const retried=Buffer.from(await (await r.store.exportPackage(jobId)).arrayBuffer());assert.deepEqual(retried,exportBytes,'SUBSEQUENT_VALID_EXPORT_EXACT_BYTES');
  outcomes.push({name,...outcome,exactPostTamperStatePreserved:true,metrics:refusedMetrics,subsequentValidExport:true});
 }
 assert.equal(outcomes[0].code,'ARTIFACT_INTEGRITY_MISMATCH');assert.equal(outcomes[1].code,'HISTORY_FILE_INTEGRITY_FAILED');
 return {reviewedDiagnosticOrderChange:true,bothRefuseWithDifferentDiagnostic:true,outcomes};
});
const report={schema:'clrt-decoded-history-cache-workflow/1',sourceSha256:sha(source),unboundedCounterfactualSha256:sha(unboundedCounterfactual),smallPolicySourceSha256:sha(small),testSha256:sha(fs.readFileSync(new URL(import.meta.url))),synthetic:true,actualBrowser:false,actualWorker:false,policyInstrumentation:{productionBytes:8*1024*1024,smallFixtureBytes:64*1024,entryLimit:128,checksAndHashResultsUnchanged:true},elapsedMs:performance.now()-start,status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,limitations:['Local transaction adapter and cold page realms; not real Worker/native IDB.','Small policy is a disclosed test-only capacity reduction; production policy also compared for exact outputs.','Reference is candidate-local unbounded-cache counterfactual, not historical application source.','Reviewed concurrent-corruption diagnostic difference remains asserted, not relabeled or suppressed.']};
const reportArg=process.argv.indexOf('--report');if(reportArg>=0)fs.writeFileSync(process.argv[reportArg+1],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
