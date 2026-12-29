import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {verifyPrivateHistoryReadersPipeline,PRIVATE_HISTORY_READERS_PIPELINE_STEP} from './test-private-history-readers-pipeline.mjs';
assert.equal(process.env.APP_SOURCE,undefined,'PRIVATE_HISTORY_READERS_UNPINNED_APP_SOURCE');
const inputs=[...verificationCatalog['verify-private-history-readers.mjs'].sourceInputs,'verification-evidence-catalog.mjs'];
const fingerprint=()=>Object.fromEntries(inputs.map(file=>[file,createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),inputSha256=fingerprint();
const children={byteV2:'test-byte-page-codec-v2.mjs',logical:'test-logical-node-reader.mjs',logicalFaults:'test-logical-node-faults.mjs',logicalCleanup:'test-logical-node-cleanup.mjs',catalog:'test-history-catalog-reader.mjs',store:'test-private-history-reader.mjs',refusals:'test-private-history-refusals.mjs'};
const pending=['verify-private-history-readers.mjs',...Object.values(children)],visited=new Set();
while(pending.length){const file=pending.pop();if(visited.has(file))continue;visited.add(file);for(const match of fs.readFileSync(file,'utf8').matchAll(/(?:import|export)\s+(?:[^;\n]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)){const imported=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));assert(inputs.includes(imported),'PRIVATE_HISTORY_READERS_STATIC_IMPORT_CUSTODY '+file+' -> '+imported);pending.push(imported);}}
const pipeline=verifyPrivateHistoryReadersPipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),controls=[];
for(const [name,overrides,oracle]of [
 ['removed-cleanup-owner',{owner:fs.readFileSync('verify-private-history-readers.mjs','utf8').replace("logicalCleanup:'test-logical-node-cleanup.mjs'",'')},'PRIVATE_HISTORY_READERS_CLEANUP_OWNER_ORACLE'],
 ['removed-first-job',{workflow:workflow.replace(PRIVATE_HISTORY_READERS_PIPELINE_STEP,'')},'PRIVATE_HISTORY_READERS_FIRST_JOB_ORACLE'],
 ['removed-history-owner',{conformance:conformance.replace(" 'verify-private-history-readers.mjs',",'')},'PRIVATE_HISTORY_READERS_HISTORY_OWNER_ORACLE'],
 ['omitted-source',{conformance:conformance.replaceAll("'test-private-history-reader.mjs'","'missing-private-reader.mjs'")},'PRIVATE_HISTORY_READERS_SOURCE_INVENTORY_ORACLE'],
 ['removed-closure-guard',{closure:closure.replace('verifyPrivateHistoryReadersPipeline();','')},'PRIVATE_HISTORY_READERS_CLOSURE_INVOCATION_ORACLE']
]){assert.throws(()=>verifyPrivateHistoryReadersPipeline(overrides),error=>error.message.includes(oracle));controls.push({name,oracle,detected:true});}
function run(file,args=[],expected=0){const child=spawnSync(process.execPath,['--max-old-space-size=256',file,...args],{encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});assert.equal(child.error,undefined,'PRIVATE_READER_CHILD_PROCESS '+child.error);assert.equal(child.status,expected,'PRIVATE_READER_CHILD_EXIT '+file+' '+child.stderr+' '+child.stdout);try{return JSON.parse(child.stdout);}catch(error){throw new Error(file+' '+args.join(' ')+' did not produce its report. '+child.stderr.slice(-2000),{cause:error});}}
const reports=Object.fromEntries(Object.entries(children).map(([name,file])=>[name,run(file)]));
const readerFaults=[];
for(const [name,caseId,oracle]of [
 ['late-entry-capture','entry-reference-capture-and-abort-during-open','ENTRY_REFERENCE_CAPTURE_BEFORE_AWAIT'],
 ['ignore-abort-after-open','entry-reference-capture-and-abort-during-open','ABORT_AFTER_OPEN_BEFORE_GET'],
 ['all-visible','actual-store-every-ordinal-bounded-page-and-zero-writes','PRIVATE_HISTORY_VISIBLE_BOUND'],
 ['skip-final-binding','binding-change-cursor-scope-and-current-activation-refuse','FINAL_BINDING_STALENESS'],
 ['hide-truncation','bounded-preview-full-disclosure-and-actual-ui-segments','LONG_PREVIEW_EXPLICIT'],
 ['opaque-as-checkpoint','actual-ui-opaque-selection-paging-and-no-restore-export-binding','OPAQUE_SELECTION_NOT_CHECKPOINT_ID']
]){const raw=run(children.store,['--fault='+name],1),failure=raw.cases.find(row=>row.id===caseId);assert.equal(raw.status,'FAIL');assert.equal(failure?.error?.code,'ERR_ASSERTION');assert(failure.error.message.includes(oracle),'PRIVATE_READER_INTENDED_FAULT '+name);readerFaults.push({name,caseId,oracle,detected:true,rawExit:1,report:raw});}
const refusalFaults=[];
for(const [name,caseId]of [
 ['namespace-body-only','nested-user-data-marker-and-private-body-prefix-boundary'],
 ['commit-history','late-carrier-insertion-refuses-final-canonical-checkpoint-restore-import'],
 ['export-receipt','late-carrier-insertion-blocks-export-receipt'],
 ['generic-read','generic-read-write-own-marker-refusals-including-malformed-future'],
 ['body-delete','old-public-mutation-and-backup-owners-refuse-exactly'],
 ['marker-truthiness','generic-read-write-own-marker-refusals-including-malformed-future']
]){const raw=run(children.refusals,['--fault='+name],1),failure=raw.cases.find(row=>row.id===caseId),oracle='EXPLICIT_REFUSAL_REQUIRED';assert.equal(raw.status,'FAIL');assert.equal(failure?.error?.code,'ERR_ASSERTION');assert(failure.error.message.includes(oracle),'PRIVATE_HISTORY_GUARD_INTENDED_FAULT '+name);refusalFaults.push({name,caseId,oracle,detected:true,rawExit:1,report:raw});}
assert.deepEqual(fingerprint(),inputSha256,'PRIVATE_READER_SOURCE_CHANGED_DURING_OWNER');
const report={result:'PASS',actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,pinAcquired:false,boundedLegacyIO:false,inputSha256,...reports,readerFaults,refusalFaults,pipeline:{...pipeline,staticImportClosure:true,controls}};
const admits=verificationCatalog['verify-private-history-readers.mjs'].checks[0].condition;assert.equal(admits(report),true,'PRIVATE_READER_ACTUAL_REPORT_ADMISSION');
const mutations=[['cleanup-relabelled-case',r=>{const first=r.logicalCleanup.cases[0].id;r.logicalCleanup.cases[0].id=r.logicalCleanup.cases[1].id;r.logicalCleanup.cases[1].id=first;}],['cleanup-missing-case',r=>r.logicalCleanup.cases.pop()],['cleanup-falsey-primary-lost',r=>r.logicalCleanup.cases[0].observed[0].preserved=false],['cleanup-wrong-oracle',r=>r.logicalCleanup.faults[0].oracle='other'],['cleanup-missing-fault',r=>r.logicalCleanup.faults.pop()],['cleanup-source-mismatch',r=>r.logicalCleanup.sourceSha256['logical-node-reader.js']='0'.repeat(64)],['cleanup-deadline-overclaim',r=>r.logicalCleanup.cleanupDeadlineAdded=true],['namespace-collision-loss',r=>r.refusals.cases.find(c=>c.id==='nested-user-data-marker-and-private-body-prefix-boundary').existingCollisionsPreserved=false],['missing-logical-case',r=>r.logical.cases.pop()],['duplicate-store-case',r=>r.store.cases[1]=r.store.cases[0]],['wrong-reader-oracle',r=>r.readerFaults[0].oracle='other'],['wrong-codec-fault',r=>r.byteV2.faults[0].name='other'],['omitted-final-guard',r=>r.refusalFaults.pop()],['wrong-logical-oracle',r=>r.logicalFaults.cases[0].oracle='other'],['source-mismatch',r=>r.store.sourceSha256['app-core.js']='0'.repeat(64)],['pin-overclaim',r=>r.pinAcquired=true],['native-overclaim',r=>r.nativeIndexedDB=true],['writer-overclaim',r=>r.productionWriterEnabled=true],['missing-pipeline',r=>r.pipeline.controls.pop()],['false-full-disclosure',r=>r.store.cases.find(c=>c.id==='bounded-preview-full-disclosure-and-actual-ui-segments').zeroOptionalConversion=false]];
for(const [name,change]of mutations){const changed=structuredClone(report);change(changed);assert.equal(Boolean(admits(changed)),false,'PRIVATE_READER_CATALOG_REJECTION '+name);}
report.catalogMutationControls=mutations.map(([name])=>name);console.log(JSON.stringify({privateHistoryReaders:report},null,2));
