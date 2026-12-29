import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {runVerifier} from './verify-conformance-regressions.mjs';
import {verifyHistoryCachePipeline,HISTORY_CACHE_PIPELINE_STEP} from './test-history-cache-pipeline.mjs';
import {verificationCatalog} from './verification-evidence-catalog.mjs';

const inputFiles=[...verificationCatalog['verify-history-decoded-cache.mjs'].sourceInputs,'verification-evidence-catalog.mjs'],inputFingerprint=()=>Object.fromEntries(inputFiles.map(file=>[file,createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),inputSha256=inputFingerprint();
const pipeline=verifyHistoryCachePipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8');
const sourceSha256=createHash('sha256').update(fs.readFileSync('project-store.js')).digest('hex');
assert.throws(()=>verifyHistoryCachePipeline({workflow:workflow.replace(HISTORY_CACHE_PIPELINE_STEP,''),conformance}),/HISTORY_CACHE_FIRST_JOB_ORACLE/,'REMOVED_FIRST_JOB_INVOCATION_ORACLE');
assert.throws(()=>verifyHistoryCachePipeline({workflow,conformance:conformance.replace(" 'verify-history-decoded-cache.mjs',",'')}),/HISTORY_CACHE_HISTORY_GROUP_ORACLE/,'REMOVED_HISTORY_OWNER_ORACLE');
assert.throws(()=>verifyHistoryCachePipeline({workflow,conformance:conformance.replace("'test-history-cache-workflow.mjs'", "'omitted-cache-fixture.mjs'")}),/HISTORY_CACHE_SOURCE_INVENTORY_ORACLE/,'REMOVED_CACHE_SOURCE_INPUT_ORACLE');
async function child(file,args=[]){const result=await runVerifier(process.execPath,[file,...args],{encoding:'utf8',timeout:60000});let report;try{report=JSON.parse(result.stdout);}catch{assert.fail('CACHE_CHILD_REPORT_ORACLE '+file+' '+result.stderr);}return {result,report};}
const focused=await child('test-history-decoded-cache.mjs'),work=await child('test-history-cache-workflow.mjs');
for(const [name,{result,report},count]of [['focused',focused,9],['workflow',work,4]]){assert.equal(result.status,0,'CACHE_'+name.toUpperCase()+'_CHILD_ORACLE '+result.stderr);assert.equal(report.sourceSha256,sourceSha256,'CACHE_CHILD_SOURCE_IDENTITY_ORACLE');assert.equal(report.status,'PASS');assert.equal(report.cases.length,count);assert.ok(report.cases.every(row=>row.status==='PASS'));}
const broken=await child('test-history-decoded-cache.mjs',['--fault=unbounded-cache']);assert.equal(broken.result.status,1,'UNBOUNDED_CACHE_FAULT_EXIT_ORACLE');assert.equal(broken.report.status,'FAIL');
assert.ok(broken.report.cases.some(row=>row.id==='actual-budget-lru-entry-and-weight-accounting'&&row.status==='FAIL'&&row.error?.message.includes('LRU_EVICTS_LEAST_RECENT')),'UNBOUNDED_CACHE_LRU_FAULT_ORACLE');
assert.ok(broken.report.cases.some(row=>row.id==='unique-root-parts-release-cache-retention-and-redecode'&&row.status==='FAIL'&&row.error?.message==='DECODED_CACHE_BOUND_ORACLE'),'UNBOUNDED_CACHE_BOUND_FAULT_ORACLE');
assert.equal(broken.report.sourceSha256,sourceSha256,'CACHE_FAULT_SOURCE_IDENTITY_ORACLE');assert.equal(createHash('sha256').update(fs.readFileSync('project-store.js')).digest('hex'),sourceSha256,'CACHE_SOURCE_CHANGED_DURING_OWNER_ORACLE');
assert.deepEqual(inputFingerprint(),inputSha256,'CACHE_SOURCE_INPUT_CHANGED_DURING_OWNER_ORACLE');
const report={result:'PASS',synthetic:true,actualBrowser:false,actualWorker:false,sourceSha256,inputSha256,focused:focused.report,workflow:work.report,pipeline:{...pipeline,removedInvocationDetected:true,removedHistoryOwnerDetected:true,omittedSourceDetected:true},fault:{name:'unbounded-cache',exitCode:broken.result.status,intendedLruOracle:true,intendedBoundOracle:true}};
console.log(JSON.stringify({historyDecodedPartCache:report},null,2));
