import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {CHECKPOINT_PROGRESS_RUNTIME_INPUTS} from './test-checkpoint-progress-inputs.mjs';
import {verifyCheckpointNativeAdapter} from './test-checkpoint-progress-native-adapter.mjs';
import {verifyCheckpointProgressPipeline,CHECKPOINT_PROGRESS_PIPELINE_STEP} from './test-checkpoint-progress-pipeline.mjs';
for(const key of ['STORE_SOURCE','HASH_SOURCE','APP_SOURCE','PROJECT_STORE_SOURCE','WORKFLOW_SCHEMA_SOURCE'])assert.equal(process.env[key],undefined,'CHECKPOINT_PROGRESS_UNPINNED_SOURCE '+key);
const inputs=[...verificationCatalog['verify-checkpoint-progress.mjs'].sourceInputs,'verification-evidence-catalog.mjs'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),fingerprint=()=>Object.fromEntries(inputs.map(file=>[file,sha(fs.readFileSync(file))])),inputSha256=fingerprint();
const scripts=['test-checkpoint-deadline-owners.mjs','test-checkpoint-progress-store.mjs','verify-storage-deadlines.mjs'];
const pending=['verify-checkpoint-progress.mjs',...scripts],visited=new Set();
while(pending.length){const file=pending.pop();if(visited.has(file))continue;visited.add(file);for(const match of fs.readFileSync(file,'utf8').matchAll(/(?:import|export)\s+(?:[^;\n]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)){const dependency=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));assert(inputs.includes(dependency),'CHECKPOINT_PROGRESS_STATIC_IMPORT_CUSTODY '+file+' -> '+dependency);pending.push(dependency);}}
const pipeline=verifyCheckpointProgressPipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),controls=[];
for(const [id,overrides,oracle]of [
 ['removed-first-job',{workflow:workflow.replace(CHECKPOINT_PROGRESS_PIPELINE_STEP,'')},'CHECKPOINT_PROGRESS_FIRST_JOB_ORACLE'],
 ['removed-history-owner',{conformance:conformance.replace(" 'verify-checkpoint-progress.mjs',",'')},'CHECKPOINT_PROGRESS_HISTORY_OWNER_ORACLE'],
 ['omitted-source',{conformance:conformance.replaceAll("'test-checkpoint-progress-inputs.mjs'","'missing-checkpoint-inputs.mjs'")},'CHECKPOINT_PROGRESS_SOURCE_INVENTORY_ORACLE'],
 ['removed-closure-guard',{closure:closure.replace('verifyCheckpointProgressPipeline();','')},'CHECKPOINT_PROGRESS_CLOSURE_INVOCATION_ORACLE']
]){let failure;try{verifyCheckpointProgressPipeline(overrides);}catch(error){failure=error;}assert(failure?.code==='ERR_ASSERTION'&&failure.message.includes(oracle));controls.push({id,oracle,detected:true,failure:{code:failure.code,message:failure.message}});}
const nativeAdapter=verifyCheckpointNativeAdapter(),children=[];
for(const script of scripts){const raw=execFileSync(process.execPath,['--max-old-space-size=256',script],{encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}),report=JSON.parse(raw);assert.equal(report.sourceOverrides??false,false,'CHECKPOINT_PROGRESS_CHILD_OVERRIDE '+script);assert.deepEqual(Object.keys(report.inputSha256).sort(),[...CHECKPOINT_PROGRESS_RUNTIME_INPUTS].sort(),'CHECKPOINT_PROGRESS_CHILD_INPUT_POPULATION '+script);assert.deepEqual(report.inputSha256After,report.inputSha256,'CHECKPOINT_PROGRESS_CHILD_INPUT_CHANGED '+script);for(const file of CHECKPOINT_PROGRESS_RUNTIME_INPUTS)assert.equal(report.inputSha256[file],inputSha256[file],'CHECKPOINT_PROGRESS_CHILD_SOURCE_CUSTODY '+file);children.push(report);}
const inputSha256After=fingerprint();assert.deepEqual(inputSha256After,inputSha256,'CHECKPOINT_PROGRESS_SOURCE_CHANGED_DURING_OWNER');
const [components,store,deadlines]=children;
const report={result:'PASS',synthetic:true,actualBrowser:false,actualWorker:false,boundedMemory:false,sourceOverrides:false,inputSha256,inputSha256After,components,store,deadlines,nativeAdapter,pipeline:{...pipeline,staticImportClosure:true,controls}};
const admits=verificationCatalog['verify-checkpoint-progress.mjs'].checks[0].condition;assert.equal(admits(report),true,'CHECKPOINT_PROGRESS_ACTUAL_REPORT_ADMISSION');
const changes=[
 ['missing-progress-case',r=>r.components.cases.pop()],['missing-progress-mutant',r=>r.components.faults.pop()],['wrong-progress-oracle',r=>{r.components.faults[0].oracle='OTHER';}],['wrong-callback-order-oracle',r=>{r.components.faults.find(x=>x.id==='callback-before-digest-update').failure.message='OTHER';}],
 ['missing-runtime-input',r=>{delete r.components.inputSha256['workflow-engine.js'];}],['unbound-actual-hash',r=>{r.components.inputSha256['hash.js']='0'.repeat(64);}],['source-changed-after',r=>{r.inputSha256After['project-store.js']='0'.repeat(64);}],
 ['late-write-allowed',r=>{r.components.cases.find(x=>x.id==='count-pump-stall-no-late-write-or-proof').writes=1;}],['late-proof-allowed',r=>{r.components.cases.find(x=>x.id==='count-pump-stall-no-late-write-or-proof').proofs=1;}],['uncertainty-lost',r=>{r.components.cases.find(x=>x.id==='missing-native-terminal-remains-owned-uncertainty').existingProjectsUnchanged=true;}],['progress-acknowledged',r=>{r.components.cases.find(x=>x.id==='actual-page-progress-rearms-only-head-without-settlement').progressNeverAcknowledged=false;}],
 ['missing-root-case',r=>r.store.positive.cases.pop()],['root-proof-published',r=>{r.store.positive.cases.find(x=>x.mode==='root-mutation-during-preparation').noProofPublished=false;}],['wrong-root-mutant-oracle',r=>{r.store.faults[0].oracle='OTHER';}],['missing-deadline-case',r=>r.deadlines.cases.pop()],['deadline-failed',r=>{r.deadlines.cases[1].status='FAIL';}],['nested-progress-fault-lost',r=>{r.deadlines.cases.find(x=>x.caseId==='IO-CHECKPOINT-PROGRESS-DEADLINE').actual.faults.pop();}],
 ['native-overclaim',r=>{r.actualBrowser=true;}],['memory-overclaim',r=>{r.boundedMemory=true;}],['map-bridge-undisclosed',r=>{r.store.mapCompletionBridge=false;}],['missing-pipeline-control',r=>r.pipeline.controls.pop()],['missing-native-adapter-anchor',r=>r.nativeAdapter.observerAnchors.pop()],['native-adapter-execution-overclaim',r=>{r.nativeAdapter.executedRuntime=true;}],['missing-native-adapter-source',r=>{delete r.nativeAdapter.inputSha256['test-retained-root-native.html'];}],['missing-native-adapter-control',r=>r.nativeAdapter.controls.pop()]
];
for(const [name,change]of changes){const altered=structuredClone(report);change(altered);assert.equal(Boolean(admits(altered)),false,'CHECKPOINT_PROGRESS_CATALOG_REJECTION '+name);}
report.catalogMutationControls=changes.map(([name])=>name);console.log(JSON.stringify({checkpointProgress:report},null,2));
