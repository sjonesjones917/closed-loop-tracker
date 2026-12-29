import {runVerifier,assertDetectedFault} from './verify-conformance-regressions.mjs';
import assert from 'node:assert/strict';
const cases=[];
const rows=[...['blockers','action','intake','confirmation'].map(fault=>['verify-job-confirmation-contract.mjs',fault,'JOB_CONTRACT_ORACLE']),['verify-file-first-operator.mjs','selected-operation','SELECTED_OPERATION_HANDOFF_ORACLE'],['verify-reconciliation-confirmation.mjs','skip-verifier-confirmation','VERIFIER_RECONCILIATION_CONFIRMATION_ORACLE'],['verify-package-response-identity.mjs','wrong-manifest-field','EXPORTED_RESPONSE_IDENTITY_ORACLE'],['verify-acceptance-active-work.mjs','audit-is-work','ACTIVE_WORK_IMPACT_ORACLE'],['verify-acceptance-active-work.mjs','blank-draft-is-work','ACTIVE_WORK_IMPACT_ORACLE'],['verify-acceptance-active-work.mjs','omit-pending-work','PENDING_WORK_IMPACT_ORACLE'],['verify-acceptance-active-work.mjs','post-commit-failure-misreported','ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE'],['verify-context-provenance.mjs','global-prompt-input','PROMPT_PREREQUISITE_SCOPE_ORACLE'],['verify-context-provenance.mjs','limited-provenance','PROVENANCE_CONTEXT_ORACLE'],['verify-context-provenance.mjs','global-version','GOVERNING_VERSION_CONTEXT_ORACLE'],['verify-ui-acceptance-impact.mjs','skip-complete-confirmation','COMPLETE_ACCEPTANCE_IMPACT_ORACLE'],['verify-mutation-impact-projections.mjs','stale-projection','DERIVED_IMPACT_CONFIRMATION_ORACLE'],['verify-semantic-review-acceptance.mjs','review-request-invalidates','REVIEW_REQUEST_PROGRESS_ORACLE'],['verify-stage26-independent-review.mjs','audit-outcome-publication','AUDIT_OUTCOME_PUBLICATION_ORACLE'],['verify-semantic-review-acceptance.mjs','source-search-completeness','SOURCE_SEARCH_MISSING_COMPONENT_ORACLE'],['verify-semantic-review-acceptance.mjs','source-conflict-gate-current','SOURCE_CONFLICT_CLOSURE_GATE_ORACLE'],['verify-semantic-review-acceptance.mjs','source-conflict-derived-current','SOURCE_CONFLICT_CLOSURE_DERIVED_ORACLE'],['verify-semantic-review-acceptance.mjs','source-conflict-omission-retires','SOURCE_CONFLICT_OMISSION_ORACLE'],['verify-semantic-review-acceptance.mjs','source-conflict-proposition-only-key','SOURCE_CONFLICT_COLLISION_ORACLE'],['verify-semantic-review-acceptance.mjs','review-independence-basis','SEMANTIC_REVIEW_INDEPENDENCE_BASIS_ORACLE'],['verify-semantic-review-acceptance.mjs','resolution-resolved-at-commit','REQUIREMENT_RESOLUTION_PROPOSED_ORACLE'],['verify-semantic-review-acceptance.mjs','resolution-status-not-reviewed','REQUIREMENT_RESOLUTION_REVIEWED_ORACLE'],['verify-semantic-review-acceptance.mjs','resolution-application-status-kept','REQUIREMENT_RESOLUTION_REREVIEW_ORACLE'],['verify-clarification-continuation.mjs','global-input-gate','CLARIFICATION_UPSTREAM_ORACLE'],['verify-clarification-continuation.mjs','global-input-selector','CLARIFICATION_SELECTOR_ORACLE'],['verify-clarification-continuation.mjs','global-source-author','CLARIFICATION_SELECTOR_ORACLE']];
// Only this matrix's two composite calls opt into serial scheduling. Keep
// runVerifier's original 20-minute owner budget, not the I/O caller's cap.
const optionsFor=(suite,fault)=>suite==='verify-clarification-continuation.mjs'?['--skip-matrix']:fault.startsWith('source-conflict-')?['--source-conflict-closure-only']:suite==='verify-file-first-operator.mjs'?['--file-first-policy=acceptance-fault-matrix']:[];
// Faults are injected in memory, so the unmodified implementation is the same for every
// row that names the same verifier and options. Run each distinct restored command once
// and record that one complete run as the control of every row that shares it.
const restoredKeys=rows.map(([suite,fault])=>JSON.stringify([suite,...optionsFor(suite,fault)]));
const restoredRuns=new Map();
// Every row is an independent child process with its own deadline, evidence path and
// process-group owner. Pure-Node rows run three at a time; the composite verifiers,
// which schedule their own children and carry their own component deadlines, run
// one at a time afterwards with nothing else running. Results are kept by row index
// and checked in the matrix's own order, so the report and the first reported
// failure are the same as when every row ran in turn.
const MATRIX_CONCURRENCY=3,serialSuites=new Set(['verify-file-first-operator.mjs','verify-clarification-continuation.mjs']);
// Each row's fault run and each distinct restored run is its own task.
const brokenRuns=new Array(rows.length);
const tasksFor=indexes=>indexes.flatMap(index=>{
 const [suite,fault]=rows[index],options=optionsFor(suite,fault),key=restoredKeys[index];
 const tasks=[async()=>{process.stderr.write(`Checking ${suite}: ${fault}\n`);brokenRuns[index]=await runVerifier(process.execPath,[suite,'--fault='+fault,...options],{encoding:'utf8',maxBuffer:8*1024*1024});}];
 if(restoredKeys.indexOf(key)===index)tasks.push(async()=>{restoredRuns.set(key,await runVerifier(process.execPath,[suite,...options],{encoding:'utf8',maxBuffer:8*1024*1024}));});
 return tasks;
});
const indexes=rows.map((_,index)=>index),parallelTasks=tasksFor(indexes.filter(index=>!serialSuites.has(rows[index][0])));
let next=0;
await Promise.all(Array.from({length:MATRIX_CONCURRENCY},async()=>{while(next<parallelTasks.length)await parallelTasks[next++]();}));
for(const task of tasksFor(indexes.filter(index=>serialSuites.has(rows[index][0]))))await task();
for(const [index,[suite,fault,oracle]] of rows.entries()){
 const options=optionsFor(suite,fault),broken=brokenRuns[index],restored=restoredRuns.get(restoredKeys[index]),restoredRunReused=restoredKeys.indexOf(restoredKeys[index])<index;
 assertDetectedFault(broken,oracle,'Undetected implementation fault: '+fault);assert.match(broken.stderr,new RegExp(oracle),'The implementation fault failed for an unrelated reason.');
 assert.equal(restored.status,0,restored.stderr);assert.ok(restored.outcome==='PASS'&&!restored.error&&!restored.signal&&!restored.reason&&!restored.reportError,'ACCEPTANCE_RESTORED_EXECUTION_ORACLE: '+JSON.stringify({outcome:restored.outcome,error:restored.error,signal:restored.signal,reason:restored.reason,reportError:restored.reportError}));cases.push({suite,fault,result:'DETECTED',restoredImplementation:'PASS',restoredRunReused,rawRuns:[{command:[process.execPath,suite,'--fault='+fault,...options],exitCode:broken.status,stdout:broken.stdout,stderr:broken.stderr},{command:[process.execPath,suite,...options],exitCode:restored.status,stdout:restored.stdout,stderr:restored.stderr}]});
}
console.log(JSON.stringify({synthetic:true,actualBrowser:false,method:'Targeted in-memory production faults; source files remain unchanged',cases},null,2));
