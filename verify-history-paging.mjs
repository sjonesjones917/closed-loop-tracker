import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {verifyHistoryPagingPipeline,HISTORY_PAGING_PIPELINE_STEP} from './test-history-paging-pipeline.mjs';
assert.equal(process.env.APP_SOURCE,undefined,'HISTORY_PAGING_UNPINNED_APP_SOURCE');
const inputs=[...verificationCatalog['verify-history-paging.mjs'].sourceInputs,'verification-evidence-catalog.mjs'];
const fingerprint=()=>Object.fromEntries(inputs.map(file=>[file,createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),inputSha256=fingerprint();
// Static imports are executable source even when an imported helper's exported
// function is not called by this owner. Runtime VM input names are explicit above.
const pendingImports=['verify-history-paging.mjs','test-history-paging.mjs','test-history-entry-pages.mjs','test-history-indexed-saves.mjs','test-history-bounded-metadata.mjs'],visitedImports=new Set();
while(pendingImports.length){const file=pendingImports.pop();if(visitedImports.has(file))continue;visitedImports.add(file);
 const source=fs.readFileSync(file,'utf8');for(const match of source.matchAll(/(?:import|export)\s+(?:[^;\n]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)){
  const imported=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));assert(inputs.includes(imported),'HISTORY_PAGING_STATIC_IMPORT_CUSTODY '+file+' -> '+imported);pendingImports.push(imported);
 }
}
const pipeline=verifyHistoryPagingPipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),controls=[];
for(const [name,overrides,oracle]of [
 ['removed-first-job',{workflow:workflow.replace(HISTORY_PAGING_PIPELINE_STEP,'')},'HISTORY_PAGING_FIRST_JOB_ORACLE'],
 ['removed-history-owner',{conformance:conformance.replace(" 'verify-history-paging.mjs',",'')},'HISTORY_PAGING_HISTORY_OWNER_ORACLE'],
 ['omitted-source',{conformance:conformance.replaceAll("'test-history-paging.mjs'","'missing-history-owner.mjs'")},'HISTORY_PAGING_SOURCE_INVENTORY_ORACLE'],
 ['removed-closure-guard',{closure:closure.replace('verifyHistoryPagingPipeline();','')},'HISTORY_PAGING_CLOSURE_INVOCATION_ORACLE']
]){assert.throws(()=>verifyHistoryPagingPipeline(overrides),error=>error.message.includes(oracle));controls.push({name,oracle,detected:true});}
const raw=execFileSync(process.execPath,['--max-old-space-size=256','test-history-paging.mjs'],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024}),pages=JSON.parse(raw);
const retainedPages=JSON.parse(execFileSync(process.execPath,['test-history-entry-pages.mjs'],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024}));
const indexedSaves=JSON.parse(execFileSync(process.execPath,['test-history-indexed-saves.mjs'],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024}));
const boundedMetadata=JSON.parse(execFileSync(process.execPath,['test-history-bounded-metadata.mjs'],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024}));
assert.deepEqual(fingerprint(),inputSha256,'HISTORY_PAGING_SOURCE_CHANGED_DURING_OWNER');
const report={result:'PASS',synthetic:true,actualBrowser:false,boundedLegacyIO:false,inputSha256,pages,retainedPages,indexedSaves,boundedMetadata,pipeline:{...pipeline,staticImportClosure:true,controls}};
const admits=verificationCatalog['verify-history-paging.mjs'].checks[0].condition;assert.equal(admits(report),true,'HISTORY_PAGING_ACTUAL_REPORT_ADMISSION');
const mutations=[['missing-bounded-metadata',r=>{delete r.boundedMetadata;}],['unbounded-metadata-edit',r=>{r.boundedMetadata.large.editCosts.writtenBytes=16*1024*1024;}],['unbounded-ordinary-save',r=>{r.indexedSaves.cases[1].entryReads=2000;}],['unverified-paged-write',r=>{r.retainedPages.sameGenerationTailTamperRejected=false;}],['missing-case',r=>r.pages.cases.pop()],['duplicate-case',r=>{r.pages.cases[1]=r.pages.cases[0];}],['wrong-fault',r=>{r.pages.faults[0].name='other';}],['wrong-oracle',r=>{r.pages.faults[0].oracle='other';}],['source-mismatch',r=>{r.pages.sourceSha256['app-core.js']='0'.repeat(64);}],['native-overclaim',r=>{r.actualBrowser=true;}],['legacy-memory-overclaim',r=>{r.boundedLegacyIO=true;}],['missing-pipeline-control',r=>r.pipeline.controls.pop()]];
for(const [name,change]of mutations){const altered=structuredClone(report);change(altered);assert.equal(Boolean(admits(altered)),false,'HISTORY_PAGING_CATALOG_REJECTION '+name);}
report.catalogMutationControls=mutations.map(([name])=>name);console.log(JSON.stringify({historyPaging:report},null,2));
