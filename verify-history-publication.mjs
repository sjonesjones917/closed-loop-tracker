import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verificationCatalog} from './verification-evidence-catalog.mjs';
import {verifyHistoryPublicationPipeline,HISTORY_PUBLICATION_PIPELINE_STEP} from './test-history-publication-pipeline.mjs';
for(const key of ['APP_SOURCE','PROJECT_STORE_SOURCE','WORKFLOW_SCHEMA_SOURCE'])assert.equal(process.env[key],undefined,'HISTORY_PUBLICATION_UNPINNED_SOURCE '+key);
const inputs=[...verificationCatalog['verify-history-publication.mjs'].sourceInputs,'verification-evidence-catalog.mjs'];
const sha=b=>createHash('sha256').update(b).digest('hex'),fingerprint=()=>Object.fromEntries(inputs.map(file=>[file,sha(fs.readFileSync(file))])),inputSha256=fingerprint();
const scripts=['test-history-publication.mjs','test-history-publication-faults.mjs','test-history-publication-mutations.mjs','test-history-publication-oracles.mjs'];
const pending=['verify-history-publication.mjs',...scripts],visited=new Set();
while(pending.length){const file=pending.pop();if(visited.has(file))continue;visited.add(file);for(const match of fs.readFileSync(file,'utf8').matchAll(/(?:import|export)\s+(?:[^;\n]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)){const dependency=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));assert(inputs.includes(dependency),'HISTORY_PUBLICATION_STATIC_IMPORT_CUSTODY '+file+' -> '+dependency);pending.push(dependency);}}
const pipeline=verifyHistoryPublicationPipeline(),workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),controls=[];
for(const [name,overrides,oracle]of [
 ['removed-first-job',{workflow:workflow.replace(HISTORY_PUBLICATION_PIPELINE_STEP,'')},'HISTORY_PUBLICATION_FIRST_JOB_ORACLE'],
 ['removed-history-owner',{conformance:conformance.replace(" 'verify-history-publication.mjs',",'')},'HISTORY_PUBLICATION_HISTORY_OWNER_ORACLE'],
 ['omitted-source',{conformance:conformance.replaceAll("'test-history-publication-runtime.mjs'","'missing-publication-runtime.mjs'")},'HISTORY_PUBLICATION_SOURCE_INVENTORY_ORACLE'],
 ['removed-closure-guard',{closure:closure.replace('verifyHistoryPublicationPipeline();','')},'HISTORY_PUBLICATION_CLOSURE_INVOCATION_ORACLE']
]){assert.throws(()=>verifyHistoryPublicationPipeline(overrides),e=>e.message.includes(oracle));controls.push({name,oracle,detected:true});}
const children=[];
for(const script of scripts){
 // The request matrix runs each abort and retry against both publication backends.
 const timeout=script==='test-history-publication-faults.mjs'?300000:120000;
 const raw=execFileSync(process.execPath,['--max-old-space-size=512',script],{encoding:'utf8',timeout,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}),report=JSON.parse(raw);assert.equal(report.status,'PASS','HISTORY_PUBLICATION_CHILD_PASS '+script);assert.equal(report.candidateSha256,inputSha256['project-store.js'],'HISTORY_PUBLICATION_ACTUAL_SOURCE '+script);assert.deepEqual(report.sourceBefore,report.sourceAfter,'HISTORY_PUBLICATION_CHILD_SOURCE_CHANGED '+script);for(const [file,digest]of Object.entries(report.sourceBefore))assert.equal(inputSha256[file],digest,'HISTORY_PUBLICATION_CHILD_SOURCE_CUSTODY '+file);children.push(report);}
assert.deepEqual(fingerprint(),inputSha256,'HISTORY_PUBLICATION_SOURCE_CHANGED_DURING_OWNER');
const [publication,requestFaults,mutations,observationControls]=children;
const report={result:'PASS',synthetic:true,actualBrowser:false,actualWorker:false,boundedMemory:false,inputSha256,publication,requestFaults,mutations,observationControls,pipeline:{...pipeline,staticImportClosure:true,controls}};
const admits=verificationCatalog['verify-history-publication.mjs'].checks[0].condition;assert.equal(admits(report),true,'HISTORY_PUBLICATION_ACTUAL_REPORT_ADMISSION');
const changes=[
 ['missing-logical-row-equivalence',r=>delete r.publication.cases[0].actions.at(-1).logicalRowsSha256],['missing-split-layout',r=>{r.publication.cases[0].actions.at(-1).split=false;}],['missing-action',r=>r.publication.cases[0].actions.pop()],['duplicate-action',r=>{r.publication.cases[0].actions[1]=r.publication.cases[0].actions[0];}],['missing-clock-count',r=>delete r.publication.cases[0].actions[0].clockCalls],
 ['source-mismatch',r=>{r.requestFaults.candidateSha256='0'.repeat(64);}],['missing-request-position',r=>r.requestFaults.cases[0].positions.pop()],['wrong-guard-error',r=>{r.mutations.cases.find(x=>x.id==='existing-guard-root-byte').error.code='OTHER';}],
 ['wrong-mutant-oracle',r=>{r.mutations.cases.find(x=>x.id==='json-clone-native-history').oracle='OTHER';}],['native-overclaim',r=>{r.actualBrowser=true;}],['memory-overclaim',r=>{r.boundedMemory=true;}],['missing-pipeline-control',r=>r.pipeline.controls.pop()],
 ['unbound-test-adapter',r=>{r.publication.adapterDerivation.originalSha256='0'.repeat(64);}],['historical-counterfactual-claim',r=>{r.publication.counterfactualKind='HISTORICAL_SOURCE';}],['lost-sparse-value-control',r=>{r.publication.cases[1].trailingHoles=false;}]
];
for(const [name,change]of changes){const altered=structuredClone(report);change(altered);assert.equal(Boolean(admits(altered)),false,'HISTORY_PUBLICATION_CATALOG_REJECTION '+name);}
report.catalogMutationControls=changes.map(([name])=>name);console.log(JSON.stringify({historyPublication:report},null,2));
