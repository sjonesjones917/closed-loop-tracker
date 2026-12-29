import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {runVerifier} from './verify-conformance-regressions.mjs';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {verifyBytePagePipeline,BYTE_PAGE_PIPELINE_STEP} from './test-byte-page-pipeline.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const inputs=[...verificationCatalog['verify-byte-page-readers.mjs'].sourceInputs,'verification-evidence-catalog.mjs'];
const fingerprints=()=>Object.fromEntries(inputs.map(file=>[file,sha(fs.readFileSync(file))])),inputSha256=fingerprints();
const pipeline=verifyBytePagePipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),html=fs.readFileSync('index.html','utf8');
assert.throws(()=>verifyBytePagePipeline({workflow:workflow.replace(BYTE_PAGE_PIPELINE_STEP,'')}),/BYTE_PAGE_FIRST_JOB_ORACLE/);
assert.throws(()=>verifyBytePagePipeline({conformance:conformance.replace(" 'verify-byte-page-readers.mjs',",'')}),/BYTE_PAGE_HISTORY_GROUP_ORACLE/);
assert.throws(()=>verifyBytePagePipeline({conformance:conformance.replaceAll("'test-byte-page-store.mjs'","'omitted-page-reader.mjs'")}),/BYTE_PAGE_SOURCE_INVENTORY_ORACLE/);
assert.throws(()=>verifyBytePagePipeline({html:html.replace(/<script defer src="byte-page-codec\.js[^\n]+\n/,'')}),/BYTE_PAGE_WINDOW_RUNTIME_ORACLE/);
async function child(file,args=[]){const result=await runVerifier(process.execPath,[file,...args],{encoding:'utf8',timeout:60000});let report;try{report=JSON.parse(result.stdout);}catch{assert.fail('BYTE_PAGE_CHILD_REPORT '+file+' '+result.stderr);}return {result,report};}
const codec=await child('test-byte-page-codec.mjs'),store=await child('test-byte-page-store.mjs');
for(const [name,run,count]of [['codec',codec,12],['store',store,9]]){
 assert.equal(run.result.status,0,'BYTE_PAGE_'+name.toUpperCase()+'_CHILD_EXIT '+run.result.stderr);assert.equal(run.report.status,'PASS');assert.equal(run.report.cases.length,count);assert.ok(run.report.cases.every(row=>row.status==='PASS'));assert.equal(run.report.actualBrowser,false);assert.equal(run.report.nativeIndexedDB,false);assert.equal(run.report.productionWriterEnabled,false);
}
assert.equal(codec.report.sourceSha256,inputSha256['byte-page-codec.js']);assert.equal(store.report.codecSha256,inputSha256['byte-page-codec.js']);assert.equal(store.report.sourceSha256,inputSha256['project-store.js']);assert.equal(store.report.executedStoreSha256,inputSha256['project-store.js']);
const broken=await child('test-byte-page-store.mjs',['--fault=mixed-write']);assert.equal(broken.result.status,1,'MIXED_WRITE_FAULT_EXIT');assert.equal(broken.report.status,'FAIL');
assert.ok(broken.report.cases.some(row=>row.id==='ordinary-write-and-delete-refuse-paged-binding-atomically'&&row.status==='FAIL'&&row.error.message.includes('NO_MIXED_CARRIER_AFTER_WRITE')),'MIXED_WRITE_INTENDED_DURABLE_STATE_ORACLE');
assert.deepEqual(fingerprints(),inputSha256,'BYTE_PAGE_INPUT_CHANGED_DURING_OWNER');
const report={result:'PASS',synthetic:true,actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,inputSha256,codec:codec.report,store:store.report,pipeline:{...pipeline,removedInvocationDetected:true,removedOwnerDetected:true,omittedSourceDetected:true,removedRuntimeDetected:true},fault:{name:'mixed-write',exitCode:1,intendedDurableStateOracle:true}};
const admitted=verificationCatalog['verify-byte-page-readers.mjs'].checks[0].condition;assert.equal(admitted(report),true,'BYTE_PAGE_ACTUAL_REPORT_ADMITTED');
const catalogMutations=[['unhandled-cancellation',value=>{value.codec.cases.find(row=>row.id==='cancellation-ignores-late-read-and-never-emits-root').unhandledRejections=1;}],['missing-sync-abort-boundary',value=>{value.codec.cases.find(row=>row.id==='cancellation-ignores-late-read-and-never-emits-root').observations.pop();}],['missing-fault',value=>value.codec.faults.pop()],['relabelled-fault',value=>{value.codec.faults[0].name='other';}],['wrong-fault-oracle',value=>{value.codec.faults[0].oracle='other';}],['duplicate-fault',value=>{value.codec.faults[1]=value.codec.faults[0];}],['backup-bytes',value=>{value.store.cases.find(row=>row.id==='ordinary-export-exact-legacy-bytes-and-required-bookkeeping').exactBackupBytes=false;}],['required-receipt',value=>{value.store.cases.find(row=>row.id==='ordinary-export-exact-legacy-bytes-and-required-bookkeeping').requiredExportBookkeeping=false;}],['optional-conversion',value=>{value.store.cases.find(row=>row.id==='ordinary-export-exact-legacy-bytes-and-required-bookkeeping').optionalConversionWrites=1;}],['page-role',value=>{value.store.cases.find(row=>row.id==='raw-data-can-equal-directory-bytes-without-type-collision').dataAndDirectoryRolesBothRead=false;}],['partial-hash-overclaim',value=>{value.codec.cases.find(row=>row.id==='logical-digest-separate-from-private-tree-digest').partialRangeDoesNotClaimFullDigest=false;}],['changed-hash-source',value=>{value.codec.hashSourceSha256='0'.repeat(64);}]];
for(const [name,mutate]of catalogMutations){const changed=structuredClone(report);mutate(changed);assert.equal(admitted(changed),false,'BYTE_PAGE_CATALOG_REJECTION:'+name);}
report.catalogMutationControls=catalogMutations.map(([name])=>name);console.log(JSON.stringify({bytePageReaders:report},null,2));
