import {COUNTERPART_FAULT_CASES} from './operator-journey-fixtures.mjs';
import {groupHasRunningProcesses} from './browser-extra-aggregate.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
// Direct invariant checks precede composed matrices and full lifecycle fixtures.
// This changes failure discovery order; every existing suite still executes.
const suites=[
 "verify-executed-evidence.mjs",
 "verify-project-activation.mjs",
 "verify-stage19-discovery-challenge.mjs",
 "verify-stage26-independent-review.mjs",
 "verify-job-confirmation-contract.mjs",
 "verify-reconciliation-confirmation.mjs",
 "verify-verifier-runtime.mjs",
 "verify-file-intake-allocation.mjs",
 "verify-returned-file-allocation.mjs",
 "verify-file-allocation-boundaries.mjs",
 "verify-copy-creation-authority.mjs",
 "verify-archive-creation-authority.mjs",
 "verify-copy-transaction.mjs",
 "verify-primary-information.mjs",
 "verify-primary-error-information.mjs",
 "verify-post-acceptance-lane-selection.mjs",
 "verify-storage-deadlines.mjs",
 "verify-byte-deadlines.mjs",
 "verify-action-finalization.mjs",
 "verify-startup-deadlines.mjs",
 "verify-canonical-boundaries.mjs",
 "verify-canonical-boundary-faults.mjs",
 "verify-workflow-focus.mjs",
 "verify-removal-feedback.mjs",
 "verify-proposal-plan-integrity.mjs",
 "verify-required-operation-scope.mjs",
 "verify-exact-progress.mjs",
 "verify-exact-progress-fault.mjs",
 "verify-recovery-control-fault.mjs",
 "verify-history-selection-capture.mjs",
 "verify-history-selection-fault.mjs",
 "verify-context-provenance.mjs",
 "verify-ui-acceptance-impact.mjs",
 "verify-acceptance-active-work.mjs",
 "verify-package-response-identity.mjs",
 "verify-clarification-continuation.mjs",
 "verify-mutation-impact-projections.mjs",
 "verify-response-selection-status.mjs",
 "verify-file-selection-drafts.mjs",
 "verify-file-correction-recovery.mjs",
 "verify-file-correction-faults.mjs",
 "verify-history-view-cost.mjs",
 "verify-history-decoded-cache.mjs",
 "verify-byte-page-readers.mjs",
 "verify-backup-buffers.mjs",
 "verify-history-paging.mjs",
 "verify-checkpoint-progress.mjs",
 "verify-history-publication.mjs",
 "verify-private-history-readers.mjs",
 "verify-history-project-references.mjs",
 "verify-history-proof-reuse.mjs",
 "verify-history-proof-import.mjs",
 "verify-history-proof-restore.mjs",
 "verify-quarantine-recovery.mjs",
 "verify-integrity-recovery-faults.mjs",
 "verify-ui-persistence-preconditions.mjs",
 "verify-filename-transports.mjs",
 "verify-unicode-filenames.mjs",
 "verify-unicode-faults.mjs",
 "verify-encrypted-backups.mjs",
 "verify-encrypted-backup-faults.mjs",
 "verify-canonical-allocation.mjs",
 "verify-canonical-allocation-faults.mjs",
 "verify-operational-persistence.mjs",
 "verify-operational-faults.mjs",
 "verify-recoverable-history.mjs",
 "verify-finished-project-expiry.mjs",
 "verify-history-contracts.mjs",
 "verify-history-sequences.mjs",
 "verify-history-navigation.mjs",
 "verify-history-project-lifecycle.mjs",
 "verify-history-retention.mjs",
 "verify-operator-action-lifecycle.mjs",
 "verify-operator-feedback.mjs",
 "verify-shared-contract-faults.mjs",
 "verify-operation-sequences.mjs",
 "verify-mobile-operation-observations.mjs",
 "verify-mobile-receipt-boundary.mjs",
 "verify-execution-identity-allocation.mjs",
 "verify-project-identity-allocation.mjs",
 "verify-response-retry-persistence.mjs",
 "verify-response-retry-fault.mjs",
 "verify-operator-control-state-fault.mjs",
 "verify-reservation-scope-sequences.mjs",
 "verify-product-reservation-persistence.mjs",
 "verify-primary-guidance.mjs",
 "verify-creation-presentation-faults.mjs",
 "verify-io-boundary-faults.mjs",
 "verify-acceptance-boundary-faults.mjs",
 "verify-history-project-sharing.mjs",
 "verify-history-canonical-sharing.mjs",
 "verify-history-project-sharing-faults.mjs",
 "verify-recovery-faults.mjs",
 "verify-delivery-transfer-boundary.mjs",
 "verify-checkpoint-boundary.mjs",
 "verify-native-proof-journey.mjs",
 "verify-native-proof-fault.mjs",
 "verify-operator-counterpart.mjs",
 "verify-counterpart-faults.mjs"];
Object.freeze(suites);
const creationSuites=Object.freeze(['verify-product-reservation-persistence.mjs','verify-creation-presentation-faults.mjs']);
const counterpartSuites=Object.freeze(['verify-operator-counterpart.mjs','verify-counterpart-faults.mjs']);
// History, backup, recovery and storage owners run as their own group, so the
// core group keeps headroom inside the unchanged aggregate budget. Population
// order is kept. verify-recovery-faults also restores the core owner
// verify-copy-transaction.mjs, as the creation group already does; that equal
// current receipt is read by no group run.
const historySuites=Object.freeze([
 'verify-history-selection-capture.mjs',
 'verify-history-selection-fault.mjs',
 'verify-history-view-cost.mjs',
 'verify-history-decoded-cache.mjs',
 'verify-byte-page-readers.mjs',
 'verify-backup-buffers.mjs',
 'verify-history-paging.mjs',
 'verify-checkpoint-progress.mjs',
 'verify-history-publication.mjs',
 'verify-private-history-readers.mjs',
 'verify-history-project-references.mjs',
 'verify-history-proof-reuse.mjs',
 'verify-history-proof-import.mjs',
 'verify-history-proof-restore.mjs',
 'verify-quarantine-recovery.mjs',
 'verify-integrity-recovery-faults.mjs',
 'verify-encrypted-backups.mjs',
 'verify-encrypted-backup-faults.mjs',
 'verify-operational-persistence.mjs',
 'verify-operational-faults.mjs',
 'verify-recoverable-history.mjs',
 'verify-finished-project-expiry.mjs',
 'verify-history-contracts.mjs',
 'verify-history-sequences.mjs',
 'verify-history-navigation.mjs',
 'verify-history-project-lifecycle.mjs',
 'verify-history-retention.mjs',
 'verify-io-boundary-faults.mjs',
 'verify-history-project-sharing.mjs',
 'verify-history-canonical-sharing.mjs',
 'verify-history-project-sharing-faults.mjs',
 'verify-recovery-faults.mjs'
]);
// [catalogued positive owner, dependent owner]: the dependent reads the owner's
// current receipt or re-executes it, so both run in one group, owner first.
const conformanceColocations=Object.freeze([
 ['verify-quarantine-recovery.mjs','verify-integrity-recovery-faults.mjs'],
 ['verify-encrypted-backups.mjs','verify-encrypted-backup-faults.mjs'],
 ['verify-operational-persistence.mjs','verify-operational-faults.mjs'],
 ['verify-recoverable-history.mjs','verify-io-boundary-faults.mjs'],
 ['verify-recoverable-history.mjs','verify-recovery-faults.mjs'],
 ['verify-history-project-lifecycle.mjs','verify-recovery-faults.mjs']
].map(Object.freeze));
export const conformanceGroups=Object.freeze({
 core:Object.freeze(suites.filter(suite=>!historySuites.includes(suite)&&!creationSuites.includes(suite)&&!counterpartSuites.includes(suite))),
 history:historySuites,
 creation:creationSuites,
 counterpart:counterpartSuites
});
export function selectConformanceGroup(args=[]){
 if(args.length===0)return {group:'all',suites};
 assert.ok(args.length===1&&/^--group=(core|history|creation|counterpart)$/.test(args[0]),'CONFORMANCE_GROUP_ARGUMENT_ORACLE: expected one --group=core|history|creation|counterpart option');
 const group=args[0].slice('--group='.length);
 return {group,suites:conformanceGroups[group]};
}
export function conformanceSources(){
 const verifierRuntimeConsumers=['test-checkpoint-progress-native-adapter.mjs','test-retained-root-native.mjs','test-retained-root-native.html','test-checkpoint-deadline-owners.mjs','test-checkpoint-progress-store.mjs','test-checkpoint-progress-inputs.mjs','test-checkpoint-progress-pipeline.mjs','test-history-publication.mjs','test-history-publication-faults.mjs','test-history-publication-mutations.mjs','test-history-publication-oracles.mjs','test-history-publication-runtime.mjs','test-history-publication-inverse.mjs','test-history-publication-pipeline.mjs','test-logical-node-cleanup.mjs','test-metadata-prefix-inventory.mjs','test-private-history-readers-pipeline.mjs','test-byte-page-codec-v2.mjs','test-logical-node-reader.mjs','test-logical-node-faults.mjs','test-logical-node-fixture.mjs','test-history-catalog-reader.mjs','test-private-history-fixture.mjs','test-private-history-reader.mjs','test-private-history-refusals.mjs','test-history-paging.mjs','test-history-entry-pages.mjs','test-history-indexed-saves.mjs','test-history-bounded-metadata.mjs','test-incremental-protected-backup.mjs','test-protected-export-quota.mjs','test-history-paging-pipeline.mjs','byte-page-codec.js','byte-page-codec-v2.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','test-byte-page-codec.mjs','test-byte-page-store.mjs','test-byte-page-pipeline.mjs','test-base64-blob-stream.mjs','test-blob-accumulator.mjs','test-package-parser-buffers.mjs','test-package-json-numbers.mjs','test-original-source-preparation.mjs','test-source-preparation-core.mjs','test-source-preparation-faults.mjs','test-source-preparation-scratch.mjs','test-source-scratch-first-read.mjs','test-source-scratch-events.mjs','test-source-scratch-first-read-inverse.mjs','test-small-original-source.mjs','test-source-key-spans.mjs','test-source-key-spans-fixture.mjs','test-source-preparation-derivation.mjs','source-preparation-derivation-inputs.json','test-logical-writer-cleanup.mjs','test-backup-buffer-pipeline.mjs','test-backup-extension-byte-retention.mjs','browser-execution-evidence.mjs','human-combined-ui-evidence-contract.mjs','native-human-combined-evidence-contract.mjs','test-app-markup.mjs','test-canonical-prefix-supplier.mjs','test-complete-record-carrier-shapes.mjs','test-fixtures.mjs','test-handoff-authorization.mjs','test-stage07-deferral-instructions.mjs','test-specification-field-registry.mjs','test-test-ir-primitive-support.mjs','test-zip.mjs','test-history-decoded-cache.mjs','test-history-cache-workflow.mjs','test-history-cache-pipeline.mjs',...fs.readdirSync('.').filter(path=>/\.mjs$/.test(path)&&fs.readFileSync(path,'utf8').includes("from './verifier-runtime.mjs'"))];
 return [...new Set(['.github/workflows/pages.yml','verify-conformance-handoff.mjs','verify-conformance-regressions.mjs','verification-evidence.mjs','browser-extra-aggregate.mjs','browser-extra-mixed-recovery.mjs','test-browser-extra-mixed-recovery.mjs','verify-browser-extra-aggregate.mjs','test-conformance-process-groups.mjs','browser-execution-evidence.mjs','test-browser-observer-lifecycle.mjs','verify-browser-execution-evidence.mjs','reviewed-project-handoff.mjs','verify-reviewed-project-handoff.mjs','build-static-site.mjs','deployment-contract-identities.mjs','verified-site.mjs','TEST_PROJECT.json','.nojekyll','verification-evidence-catalog.mjs','verification-evidence-preload.mjs','collect-verification-evidence.mjs','verification-assertion-bindings.json','verification-negative-populations.json','operator-browser-driver.mjs','verify-browser.mjs','verify-browser-extra.mjs','verify-mobile-stage-action.mjs','verify-complete-operator-journey.mjs','verify-acceptance-viewport.mjs','verify-mobile-acceptance-procedure.mjs','verifier-runtime.mjs','workbook.js','hash.js','app-core.js','index.html','workflow-schema.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','test-runtime.js','test-worker.js','test-project-store-runtime.mjs','test-checkpoint-observed-custody.mjs','test-operational-journal-copy.mjs','test-checkpoint-state-snapshot.mjs','test-write-walk-counts.mjs','test-captured-project-integrity.mjs','test-primary-guidance-current-run.mjs','test-history-static-read.mjs','test-history-small-part-allocation.mjs','test-app-markup.mjs','test-artifact-fixtures.mjs','operator-journey-fixtures.mjs','stage19-fixture.mjs','verify-mobile-acceptance-evidence.mjs','test-retained-history-browser.mjs','verify-retained-history-oracles.mjs','test-human-job-authority.mjs','test-human-job-controls.mjs','test-ingestion-syntax-transport.mjs','test-response-retry-browser.mjs','test-semantic-response-retries.mjs','test-returned-attachment-boundaries.mjs','test-lifecycle-control-worker.mjs','test-recoverable-history-expiry.mjs','test-file-first-components.mjs','test-file-first-component-results.mjs','test-backup-import-staging.mjs','test-backup-staging-store.mjs','test-response-staging-recovery-ui.mjs','test-response-staging-recovery.mjs','test-returned-slot-atomic-staging.mjs','test-startup-storage-boundaries.mjs','test-mobile-preparation-ui.mjs','test-mobile-session-storage.mjs','test-verifier-context-relations.mjs','test-verifier-context-ui.mjs','test-prompt-context-storage.mjs','test-job-pointer-integrity.mjs','test-staging-safe-cleanup.mjs','test-operator-safety-feedback.mjs','test-inbound-response-archive.mjs','test-inbound-archive-parser.mjs','test-inbound-archive-browser.mjs','test-artifact-byte-sharing.mjs','test-staging-body-write.mjs','test-staging-body-write-inverse.mjs','test-staging-body-write-pipeline.mjs',...verifierRuntimeConsumers,...suites])];
}

const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const CHILD_TIMEOUT_MS=20*60*1000,KILL_GRACE_MS=5000;
export const AGGREGATE_TIMEOUT_MS=300*60*1000;
const MAX_OUTPUT_BYTES=64*1024*1024;
export const CREATION_MATRIX_TIMEOUT_MS=180*60*1000;
export const COUNTERPART_MATRIX_TIMEOUT_MS=280*60*1000;
export const FULL_JOURNEY_TIMEOUT_MS=40*60*1000;
export const EXECUTED_EVIDENCE_TIMEOUT_MS=60*60*1000;
// verify-operational-faults re-executes the complete operational persistence
// owner after each of its three deliberate faults (about 7 minutes per hosted
// run), so it receives the composite allocation of the other full owners.
export const OPERATIONAL_FAULTS_TIMEOUT_MS=40*60*1000;
export function suiteTimeoutMs(suite){
 if(['verify-product-attachment-journey.mjs','verify-checkpoint-boundary.mjs','verify-delivery-transfer-boundary.mjs','verify-native-proof-journey.mjs','verify-native-proof-fault.mjs'].includes(suite))return 90*60*1000;
 if(suite==='verify-executed-evidence.mjs')return EXECUTED_EVIDENCE_TIMEOUT_MS;
 if(suite==='verify-creation-presentation-faults.mjs')return CREATION_MATRIX_TIMEOUT_MS;
 if(suite==='verify-counterpart-faults.mjs')return COUNTERPART_MATRIX_TIMEOUT_MS;
 if(suite==='verify-operational-faults.mjs')return OPERATIONAL_FAULTS_TIMEOUT_MS;
 if(['verify-product-reservation-persistence.mjs','verify-operator-counterpart.mjs','verify-stage28-artifact-delivery-intent.mjs'].includes(suite))return FULL_JOURNEY_TIMEOUT_MS;
 return CHILD_TIMEOUT_MS;
}
export const verifierTimeoutMs=suiteTimeoutMs;
// Execution logs are not source inputs. Keep default evidence outside the checkout.
const conformanceEvidenceDirectory=()=>path.resolve(process.env.CONFORMANCE_EVIDENCE_DIRECTORY||path.join(os.tmpdir(),'clrt-conformance-'+crypto.createHash('sha256').update(process.cwd()).digest('hex').slice(0,16)));
let childGateNumber=0;
// All child calls use the same process-group owner, including direct verifier
// entry points. Await cleanup before a caller can restore a fault or start work.
export async function runVerifier(command,args,options={}){
 const timeout=options.timeout??CHILD_TIMEOUT_MS;
 assert.ok(Number.isFinite(timeout)&&timeout>0,'VERIFIER_CHILD_DEADLINE_ORACLE');
 const directory=path.resolve(options.evidenceDirectory||process.env.VERIFIER_CHILD_EVIDENCE_DIRECTORY||path.join(conformanceEvidenceDirectory(),'child-processes'));
 const name=process.pid+'-'+String(++childGateNumber).padStart(4,'0')+'-'+crypto.randomUUID();
 const controller=new AbortController(),onTerm=()=>controller.abort('SIGTERM'),onInt=()=>controller.abort('SIGINT'),relay=()=>controller.abort(options.signal.reason||'INTERRUPTED');
 process.on('SIGTERM',onTerm);process.on('SIGINT',onInt);
 options.signal?.addEventListener('abort',relay,{once:true});if(options.signal?.aborted)relay();
 let result;
 try{result=await executeGate({name,command,args,input:options.input},{directory,signal:controller.signal,timeoutMs:timeout,killGraceMs:options.killGraceMs??KILL_GRACE_MS,env:options.env||{},cwd:options.cwd,maxOutputBytes:options.maxBuffer??MAX_OUTPUT_BYTES,forwardOutput:options.stdio==='inherit',requireJson:false});}
 finally{process.removeListener('SIGTERM',onTerm);process.removeListener('SIGINT',onInt);options.signal?.removeEventListener('abort',relay);}
 const error=result.outcome==='TIMEOUT'?{code:'ETIMEDOUT',message:'Verifier child exceeded its deadline.'}:result.reason?{code:result.reason,message:'Verifier child did not complete: '+result.reason}:result.error;
 const receipt={...result,error};const evidencePath=path.join(directory,name+'.json');saveReport(evidencePath,receipt);
 return {...receipt,status:result.exitCode,evidencePath};
}
export async function checkedVerifier(command,args,options={}){
 const result=await runVerifier(command,args,options);
 if(result.outcome!=='PASS'||result.status!==0||result.error||result.signal||result.reason){
  const nested=/^(?:Error: )?Verifier child did not pass: (\{[^\n]*\})/m.exec(result.stderr);
  let cause=null;try{cause=nested?JSON.parse(nested[1]):null;}catch{/* The raw child stderr remains in its owned file. */}
  const diagnostic=cause?.diagnostic||failureDiagnostic(result.stderr).message||result.error?.message||result.reason||result.reportError||`Exit status ${result.status??'UNKNOWN'}`;
  const summary={command:[command,...args],outcome:result.outcome,status:result.status,signal:result.signal,reason:result.reason,diagnostic,evidencePath:result.evidencePath,stdoutPath:result.stdoutPath,stderrPath:result.stderrPath,...(cause?.evidencePath?{causeEvidencePath:cause.evidencePath}:{})};
  throw Object.assign(new Error('Verifier child did not pass: '+JSON.stringify(summary)),{code:result.error?.code||'VERIFIER_CHILD_FAILED',result});
 }
 return result.stdout;
}
function failureDiagnostic(text){
 const errors=[...String(text||'').matchAll(/^([A-Za-z_$][\w$.]*Error|Error)(?: \[[^\]\n]+\])?: ([^\n]*)/gm)],terminal=errors.at(-1);
 if(terminal)return {hasError:true,aggregate:terminal[1]==='AggregateError',message:['Error','AssertionError'].includes(terminal[1])?terminal[2]:''};
 return {hasError:false,message:(String(text||'').trim().split('\n').at(-1)||'').match(/^[A-Z][A-Z0-9_]*_ORACLE(?::.*)?$/)?.[0]||''};
}
export function detectedFault(result,oracle,{caseId=null}={}){
 const exitCode=Object.hasOwn(result,'exitCode')?result.exitCode:result.status;
 // Node may print source lines containing an oracle before an unrelated
 // ReferenceError. Match the actual terminal diagnostic, never source excerpts,
 // success output, or earlier progress messages.
 const terminal=failureDiagnostic(result.stderr),diagnostics=caseId?[]:[terminal.message];
 if(terminal.hasError&&!terminal.message&&!terminal.aggregate)return false;
 if(caseId||terminal.aggregate||!terminal.hasError&&!terminal.message){
  try{
   const report=JSON.parse(String(result.stdout||''));
   for(const row of [...(Array.isArray(report.cases)?report.cases:[]),...(Array.isArray(report.results)?report.results:[])]){
    if((row.status||row.result)!=='FAIL')continue;
    const diagnostic=failureDiagnostic(row.actual?.error||row.error||row.failure);
    if(terminal.aggregate&&!diagnostic.message)return false;
    if(!caseId||row.caseId===caseId)diagnostics.push(diagnostic.message);
   }
  }catch{/* A missing or malformed report supplies no fault evidence. */}
 }
 const matches=diagnostic=>oracle instanceof RegExp?new RegExp(oracle.source,oracle.flags.replace(/[gy]/g,'')).test(diagnostic):typeof oracle==='string'&&oracle.length>0&&diagnostic.includes(oracle);
 if(caseId&&terminal.message&&!matches(terminal.message))return false;
 const matched=diagnostics.some(matches);
 return exitCode===1&&!result.signal&&!result.error&&!result.reason&&(!result.outcome||result.outcome==='FAIL')&&matched;
}
export function assertDetectedFault(result,oracle,label='injected fault',options={}){
 assert.ok(detectedFault(result,oracle,options),'FAULT_RESULT_CLASSIFICATION_ORACLE: '+label+' must finish with exit 1 and its specific oracle, without timeout, signal, or execution error. '+JSON.stringify({exitCode:result.exitCode??result.status,signal:result.signal,error:result.error?.code,reason:result.reason,outcome:result.outcome,oracle:String(oracle),evidencePath:result.evidencePath})+'\n'+String(result.stderr||''));
}
function saveReport(file,report){
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const temporary=file+'.partial';fs.writeFileSync(temporary,JSON.stringify(report,null,2)+'\n');fs.renameSync(temporary,file);
}
// This producer already emits an ordered sequence also consumed by the receipt
// preload. Keep its raw reports and catalog assertions rather than dropping a
// report, flattening colliding fields, or relaxing other gates' JSON contract.
const OPERATIONAL_REPORT_OWNER='verify-operational-persistence.mjs';
const OPERATIONAL_REPORT_MARKERS=Object.freeze(["operationalJournalCopy","validationRecordBackupRoundtrip","retainedEvidenceCustody","responseStagingRecovery","returnedSlotAtomicStaging","inboundArchiveParser","stagingBodyWrite","artifactByteSharing","artifactByteSharingFaults","promptContextStorage","operationalReadProof","operationalWarmProof","canonicalReadProof","retainedRootContinuation","checkpointObservedCustody","checkpointCanonicalProof","workerMessageCodec","storageWorkerStartup","canonicalCommitWarmProof","startupSelectedReadReuse","verifiedGraphSemantics"]);
export async function parseGateReport(gate,stdout){
 const operational=gate.name===OPERATIONAL_REPORT_OWNER&&(gate.command||process.execPath)===process.execPath&&gate.args?.length===1&&gate.args[0]===OPERATIONAL_REPORT_OWNER;
 if(operational){
  const {executionReports,observationsFromReports}=await import('./verification-evidence.mjs');
  const reports=executionReports(stdout);
  assert.equal(reports.length,OPERATIONAL_REPORT_MARKERS.length,'CONFORMANCE_OPERATIONAL_REPORT_POPULATION_ORACLE');
  for(const [index,marker]of OPERATIONAL_REPORT_MARKERS.entries()){
   assert.ok(Object.hasOwn(reports[index],marker),'CONFORMANCE_OPERATIONAL_REPORT_ORDER_ORACLE: '+marker);
   assert.equal(reports.filter(report=>Object.hasOwn(report,marker)).length,1,'CONFORMANCE_OPERATIONAL_REPORT_UNIQUENESS_ORACLE: '+marker);
  }
  const observations=observationsFromReports(OPERATIONAL_REPORT_OWNER,reports);
  assert.ok(observations.length>0&&observations.every(row=>row.passed),'CONFORMANCE_OPERATIONAL_REPORT_ASSERTIONS_ORACLE');
  return {schema:'closed-loop-conformance-report-sequence/1',suite:OPERATIONAL_REPORT_OWNER,reports,observations};
 }
 const report=JSON.parse(stdout);
 if(!report||typeof report!=='object'||Array.isArray(report))throw new Error('Expected one JSON object.');
 return report;
}

export function executeGate(gate,{directory,signal,timeoutMs=CHILD_TIMEOUT_MS,killGraceMs=KILL_GRACE_MS,env={},cwd,maxOutputBytes=MAX_OUTPUT_BYTES,forwardOutput=false,requireJson=true}={}){
 return new Promise(resolve=>{
  fs.mkdirSync(directory,{recursive:true});
  const stdoutPath=path.join(directory,gate.name+'.stdout.log'),stderrPath=path.join(directory,gate.name+'.stderr.log');
  const out=fs.openSync(stdoutPath,'w'),err=fs.openSync(stderrPath,'w'),startedAt=new Date().toISOString();
  let reason=null,error=null,deadline,killDeadline,stdoutBytes=0,stderrBytes=0,ownerBuffer='',rootExited=false;
  const command=gate.command||process.execPath,ownerVariable='CLOSED_LOOP_VERIFIER_OWNER_FD';
  const inheritedOwner=process.env[ownerVariable]==='3',token=crypto.randomUUID(),groups=new Map(),stopping=new Map();
  // Every nested supervisor writes directly to the first supervisor's inherited
  // control pipe. A blocked or killed intermediate JS process cannot prevent
  // that owner from stopping the process groups it registered.
  const child=spawn(command,gate.args,{cwd,env:{...process.env,...env,[ownerVariable]:'3'},detached:process.platform!=='win32',stdio:[gate.input===undefined?'ignore':'pipe','pipe','pipe',inheritedOwner?3:'pipe']});
  const killGroup=(pid,kind)=>{try{process.kill(process.platform==='win32'?pid:-pid,kind);}catch(e){
   if(e.code==='ESRCH')return;
   // Darwin can deny signals to a zombie-only group. Accept that race only
   // after the shared fresh native inspection proves no live exact-PGID member.
   if(process.platform==='darwin'&&e.code==='EPERM'){
    try{if(!groupHasRunningProcesses(pid))return;}catch(inspectionError){e.cause??=inspectionError;}
   }
   error={code:e.code,message:e.message,...(e.cause!==undefined?{cause:{code:e.cause?.code??null,message:e.cause?.message??String(e.cause)}}:{})};
  }};
  const descendantOf=(row,pid)=>{const seen=new Set();while(row&&!seen.has(row.pid)){if(row.pid===pid)return true;seen.add(row.pid);row=groups.get(row.parent);}return false;};
  // Give the immediate owner its grace interval to record and relay the cause.
  // The hard stop still reaches every registered descendant if that owner blocks.
  const killTree=(pid,kind)=>{stopping.set(pid,kind);if(kind==='SIGTERM'){killGroup(pid,kind);return;}for(const row of groups.values())if(row.active&&descendantOf(row,pid))killGroup(row.pid,kind);};
  const receiveOwner=message=>{
   if(!message||!Number.isSafeInteger(message.pid)||message.pid<=0||typeof message.token!=='string')throw new Error('Invalid verifier process-owner message.');
   if(message.type==='register'){
    if(!Number.isSafeInteger(message.parent)||message.parent<=0)throw new Error('Invalid verifier process parent.');
    groups.set(message.pid,{pid:message.pid,parent:message.parent,token:message.token,active:true});
    for(const [pid,kind]of stopping)killTree(pid,kind);
    if(rootExited)killGroup(message.pid,'SIGKILL');
   }else{
    const row=groups.get(message.pid);if(!row||row.token!==message.token)throw new Error('Unregistered verifier process-owner message.');
    if(message.type==='kill'&&['SIGTERM','SIGKILL'].includes(message.signal))killTree(message.pid,message.signal);
    else if(message.type==='closed'){killTree(message.pid,'SIGKILL');row.active=false;}
    else throw new Error('Unknown verifier process-owner message.');
   }
  };
  const sendOwner=message=>{if(inheritedOwner){try{fs.writeSync(3,JSON.stringify(message)+'\n');}catch(e){error={code:e.code||'OWNER_PROTOCOL_ERROR',message:e.message};if(child.pid)killGroup(child.pid,'SIGKILL');}}else receiveOwner(message);};
  if(child.pid)sendOwner({type:'register',pid:child.pid,parent:process.pid,token});
  const kill=kind=>{if(child.pid)sendOwner({type:'kill',pid:child.pid,token,signal:kind});};
  const stop=why=>{if(reason)return;reason=why;kill('SIGTERM');killDeadline=setTimeout(()=>kill('SIGKILL'),killGraceMs);};
  if(!inheritedOwner)child.stdio[3]?.on('data',bytes=>{
   ownerBuffer+=bytes.toString('utf8');
   try{
    if(Buffer.byteLength(ownerBuffer)>maxOutputBytes)throw new Error('Verifier process-owner output exceeded its bound.');
    let end;while((end=ownerBuffer.indexOf('\n'))!==-1){const line=ownerBuffer.slice(0,end);ownerBuffer=ownerBuffer.slice(end+1);receiveOwner(JSON.parse(line));}
   }catch(e){error={code:'OWNER_PROTOCOL_ERROR',message:e.message};stop('OWNER_PROTOCOL_ERROR');}
  });
  const abort=()=>stop(signal.reason||'INTERRUPTED');
  if(signal){signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();}
  deadline=setTimeout(()=>stop('TIMEOUT'),timeoutMs);
  child.stdout.on('data',bytes=>{fs.writeSync(out,bytes);if(forwardOutput)process.stdout.write(bytes);stdoutBytes+=bytes.length;if(stdoutBytes>maxOutputBytes)stop('OUTPUT_LIMIT');});
  child.stderr.on('data',bytes=>{fs.writeSync(err,bytes);if(forwardOutput)process.stderr.write(bytes);stderrBytes+=bytes.length;if(stderrBytes>maxOutputBytes)stop('OUTPUT_LIMIT');});
  child.on('error',e=>{error={code:e.code,message:e.message};});
  if(gate.input!==undefined){child.stdin.on('error',e=>{error={code:e.code,message:e.message};stop('STDIN_ERROR');});child.stdin.end(gate.input);}
  // Do not wait for close: a remaining descendant can still hold the pipe open.
  child.on('exit',()=>{rootExited=true;kill('SIGKILL');});
  child.on('close',async (exitCode,terminationSignal)=>{
   clearTimeout(deadline);clearTimeout(killDeadline);signal?.removeEventListener('abort',abort);fs.closeSync(out);fs.closeSync(err);
   kill('SIGKILL');
   if(child.pid)sendOwner({type:'closed',pid:child.pid,token});
   if(ownerBuffer&&!error)error={code:'OWNER_PROTOCOL_ERROR',message:'Incomplete verifier process-owner message.'};
   const stdout=fs.readFileSync(stdoutPath,'utf8'),stderr=fs.readFileSync(stderrPath,'utf8');
   let report=null,reportError=null;try{if(requireJson)report=await parseGateReport(gate,stdout);}catch(e){reportError=e.message;}
   const outcome=reason==='TIMEOUT'||reason==='AGGREGATE_TIMEOUT'?'TIMEOUT':exitCode===0&&!error&&!reason&&!reportError?'PASS':'FAIL';
   resolve({suite:gate.name,command:[command,...gate.args],startedAt,finishedAt:new Date().toISOString(),timeoutMs,exitCode,signal:terminationSignal,outcome,reason,error,reportError,stdout,stderr,stdoutSha256:sha(stdout),stderrSha256:sha(stderr),stdoutPath,stderrPath,report,ownedProcessGroups:Array.from(groups.values())});
  });
 });
}

async function runSequence(gates,{directory,reportFile,report={},timeoutMs=AGGREGATE_TIMEOUT_MS,childTimeoutMs=CHILD_TIMEOUT_MS,signal,killGraceMs=KILL_GRACE_MS}={}){
 const controller=new AbortController(),relay=()=>controller.abort(signal.reason||'INTERRUPTED');
 signal?.addEventListener('abort',relay,{once:true});if(signal?.aborted)relay();
 const deadline=setTimeout(()=>controller.abort('AGGREGATE_TIMEOUT'),timeoutMs);
 report.results=[];report.pending=gates.map(gate=>gate.name);report.running=null;report.complete=false;report.outcome='RUNNING';report.aggregateTimeoutMs=timeoutMs;
 const persist=()=>saveReport(reportFile,report);persist();
 try{
  for(const gate of gates){
   if(controller.signal.aborted)break;
   report.running={suite:gate.name,startedAt:new Date().toISOString()};persist();
   process.stderr.write(`Running ${gate.name}\n`);
   const result=await executeGate(gate,{directory,signal:controller.signal,timeoutMs:gate.timeoutMs??childTimeoutMs,killGraceMs});
   report.results.push(result);report.pending.shift();report.running=null;persist();
   process.stderr.write(`${result.outcome} ${gate.name} (${result.exitCode??result.signal??result.reason})\n`);
   if(result.outcome!=='PASS'){process.stderr.write(`${result.stdout}\n${result.stderr}\n${result.reportError||result.reason||''}\n`);break;}
  }
  report.complete=report.pending.length===0;
  report.outcome=controller.signal.reason==='AGGREGATE_TIMEOUT'||report.results.some(r=>r.outcome==='TIMEOUT')?'TIMEOUT':report.complete&&report.results.every(r=>r.outcome==='PASS')?'PASS':'FAIL';
  report.interruption=controller.signal.reason||null;persist();return report;
 }finally{clearTimeout(deadline);signal?.removeEventListener('abort',relay);}
}
export async function verifyLifecycleFaultDispatch(directory){
 const {healthyFullCyclePrerequisiteSource}=await import('./full-cycle-prerequisite.mjs');
 const source=fs.readFileSync('verify-full-cycle.mjs','utf8');
 const start=source.indexOf('const ownerCaptureState='),end=source.indexOf('globalThis.Event=',start);
 assert.ok(start>=0&&end>start,'FAULT_EXECUTION_OWNER_FIXTURE_ORACLE');
 const prelude=source.slice(start,end),results=[],prerequisiteResults=[],prerequisiteSource=healthyFullCyclePrerequisiteSource(source);
 const expectedFaultIds=['premature-failure-execution','unreviewed-expression-identity','retained-version-alias','future-leaf-truth','dropped-timing-leaf','unreviewed-leaf-schedule','prerequisite-path-loss','activation-review-bypass'];
 const prerequisitePrelude=prerequisiteSource.slice(prerequisiteSource.indexOf('const ownerCaptureState='),prerequisiteSource.indexOf('globalThis.Event='));
 const dispatchAnchors=["if(!timingFault&&(!process.argv.includes('--timing-only')||process.argv.includes('--timing-fault-matrix'))){",'if([3,12,19,26,27,29,30].includes(stage))verifyRecoveryCompatibility(stage);','if([13,17,19].includes(stage))verifyIterationComparisonGate(stage);'];
 const refinementDispatchAnchor='assertIndependentRefinement(p,stage,changes,changes[0].rawResponseId);';
 dispatchAnchors.push(...[13,17,19].map(stage=>`verifyComparisonReplacement(${stage});`),refinementDispatchAnchor);
 const continuationGuard=String.raw`if(!p.stages[stage].gate.complete&&Number(String(p.job.CURRENT_STAGE).match(/\d+/)?.[0])===stage&&['EXTERNAL_AGENT_TOOL','AI_REVIEW','SELECT_RESPONSE_JSON_FILE'].includes(p.job.NEXT_REQUIRED_ACTION.actionType)){`,continuationReplacement='if(false){ /* The full-cycle owner verifies the discarded continuation clone. */';
 dispatchAnchors.push(continuationGuard);
 for(const anchor of dispatchAnchors){
  assert.equal(source.split(anchor).length-1,1,'FULL_CYCLE_DEFAULT_DISPATCH_ANCHOR_ORACLE');
  assert.throws(()=>healthyFullCyclePrerequisiteSource(source.replace(anchor,'')),/HEALTHY_LIFECYCLE_PREREQUISITE_ANCHOR_ORACLE/);
  assert.throws(()=>healthyFullCyclePrerequisiteSource(source+anchor),/HEALTHY_LIFECYCLE_PREREQUISITE_ANCHOR_ORACLE/);
 }
 function completionDispatch(text){const begin=text.indexOf('function complete(stage){'),finish=text.indexOf('\nfunction rid(c)',begin);assert.ok(begin>=0&&finish>begin,'FULL_CYCLE_COMPLETION_DISPATCH_ANCHOR_ORACLE');return text.slice(begin,finish);}
 const defaultCompletion=completionDispatch(source),prerequisiteCompletion=completionDispatch(prerequisiteSource),expectedRecoveryStages=[3,12,19,26,27,29,30],expectedComparisonStages=[13,17,19];
 assert.equal(prerequisiteCompletion,defaultCompletion.replace(dispatchAnchors[1],'/* The full-cycle owner executes every recovery fault. */').replace(dispatchAnchors[2],'/* The full-cycle owner executes every comparison fault. */'),'HEALTHY_LIFECYCLE_POSITIVE_COMPLETION_SOURCE_ORACLE');
 const expectedRefinementStages=[12,17,19],expectedReplacementStages=[13,17,19];
 assert.deepEqual([...source.matchAll(/verifyBatch\((\d+),'VERIFY',\w+\);/g)].map(match=>Number(match[1])),expectedRefinementStages,'FULL_CYCLE_REFINEMENT_CALLER_POPULATION_ORACLE');
 function auxiliaryDispatch(text){
  const replacements=[...text.matchAll(/verifyComparisonReplacement\((\d+)\);/g)].map(match=>match[0]).join('\n');
  const refinements=text.includes(refinementDispatchAnchor)?expectedRefinementStages.map(stage=>`{const stage=${stage},changes=[{rawResponseId:'selected'}];${refinementDispatchAnchor}}`).join('\n'):'';
  const begin=text.indexOf(text.includes(continuationGuard)?continuationGuard:continuationReplacement),end=text.indexOf('const integrity=',begin);
  assert.ok(begin>=0&&end>begin,'FULL_CYCLE_CONTINUATION_CONTROL_ANCHOR_ORACLE');
  const continuation=text.slice(begin,end);
  return replacements+'\n'+refinements+`\nfor(const stage of [11,12,17,19]){const pr={operation:'VERIFY'},p={stages:{[stage]:{gate:{complete:false}}},job:{CURRENT_STAGE:'Stage '+stage,NEXT_REQUIRED_ACTION:{actionType:'EXTERNAL_AGENT_TOOL'}}};const engine={acceptedChanges:()=>[]};const ingestion={prepareStageContinuation(project,{stage}){assert.notEqual(project,p,'Continuation control must use its disposable clone.');continuationStages.push(stage);return {prompt:{stage,operation:'EXECUTE_RUN',scope:{runId:'NEXT'}}};}};${continuation}}`;
 }
 const defaultAuxiliary=auxiliaryDispatch(source),prerequisiteAuxiliary=auxiliaryDispatch(prerequisiteSource);
 const expectedPrerequisite=source.replace(dispatchAnchors[0],'if(false){ // Healthy prerequisite only; the full-cycle owner executes every timing fault.').replace(dispatchAnchors[1],'/* The full-cycle owner executes every recovery fault. */').replace(dispatchAnchors[2],'/* The full-cycle owner executes every comparison fault. */');
 assert.equal(prerequisiteSource,expectedReplacementStages.reduce((text,stage)=>text.replace(`verifyComparisonReplacement(${stage});`,'/* The full-cycle owner verifies comparison replacement and retry. */'),expectedPrerequisite).replace(refinementDispatchAnchor,'/* The full-cycle owner verifies independent refinement isolation. */').replace(continuationGuard,continuationReplacement),'HEALTHY_LIFECYCLE_ONLY_AUXILIARY_DISPATCH_SOURCE_ORACLE');
 const expectedPositiveTrace=[];
 for(let stage=1;stage<=30;stage++){expectedPositiveTrace.push('recalculate','gate:'+stage);if(stage>1)expectedPositiveTrace.push('gate:'+(stage-1));expectedPositiveTrace.push('projection:'+stage);}
 const workflow=fs.readFileSync('.github/workflows/pages.yml','utf8');
 assert.match(workflow,/\n\s+node verify-stage28-artifact-delivery-intent\.mjs\s*\n/,'STAGE28_PREREQUISITE_WORKFLOW_ORACLE');
 assert.match(workflow,/\n\s+node verify-full-cycle\.mjs \| tee \/tmp\/full-cycle-proof\.json\s*\n/,'FULL_CYCLE_DEFAULT_MATRIX_WORKFLOW_ORACLE');
 async function execute(label,body,imported,completion=defaultCompletion,auxiliary=defaultAuxiliary){
  const folder=path.join(directory,label);fs.mkdirSync(folder,{recursive:true});
  const owner=path.join(folder,'renamed-lifecycle.mjs'),launcher=path.join(folder,'importing-verifier.mjs'),trace=path.join(folder,'caller-entries.log');
  fs.writeFileSync(owner,`import fs from 'node:fs';\nimport assert from 'node:assert/strict';\nimport {runVerifier,detectedFault} from ${JSON.stringify(import.meta.url)};\nimport {createReservedScopeRejectionProof} from ${JSON.stringify(new URL('./test-scope-rejection-preservation.mjs',import.meta.url).href)};\n`+body.replace("'conformance-regression-evidence/timing-faults'",JSON.stringify(path.join(folder,'faults')))+`\nif(timingFault)throw new Error(timingFault.oracle);
const positiveTrace=[],recoveryStages=[],comparisonStages=[],replacementStages=[],refinementStages=[],continuationStages=[],stageProjectionCases=[],schema={};
const p={stages:Object.fromEntries(Array.from({length:30},(_,i)=>[i+1,{status:'COMPLETE'}]))};
const engine={recalculate:()=>positiveTrace.push('recalculate'),gate:stage=>{positiveTrace.push('gate:'+stage);return {complete:true,reasons:[]};}};
function verifyCompletedStageProjection(_project,stage,_schema){positiveTrace.push('projection:'+stage);return stage;}
function verifyRecoveryCompatibility(stage){recoveryStages.push(stage);}
function verifyIterationComparisonGate(stage){comparisonStages.push(stage);}
function verifyComparisonReplacement(stage){replacementStages.push(stage);}
function assertIndependentRefinement(_project,stage){refinementStages.push(stage);}
${completion}
for(let stage=1;stage<=30;stage++)complete(stage);
${auxiliary}
console.log(JSON.stringify({faults:timingInjectedFaults,positiveTrace,recoveryStages,comparisonStages,replacementStages,refinementStages,continuationStages,stageProjectionCases}));\n`);
  fs.writeFileSync(launcher,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(trace)},'entered\\n');await import(${JSON.stringify(new URL('file://'+owner).href)});\n`);
  const child=(await runVerifier(process.execPath,[imported?launcher:owner],{timeout:15000,evidenceDirectory:folder}));
  assert.equal(child.status,0,'FAULT_EXECUTION_OWNER_CONTROL_ORACLE: '+child.stderr);
  const callerEntries=fs.existsSync(trace)?fs.readFileSync(trace,'utf8').trim().split('\n').length:0;
  return {label,imported,callerEntries,expectedCallerEntries:imported?1:0,child,report:JSON.parse(child.stdout)};
 }
 function check(observation){assert.equal(observation.callerEntries,observation.expectedCallerEntries,'FAULT_EXECUTION_OWNER_ORACLE: a shared verifier fault must execute its owner without rerunning the importing caller');}
 function checkLifecycle(observation,prerequisite=false){
  assert.deepEqual(observation.report.positiveTrace,expectedPositiveTrace,'HEALTHY_LIFECYCLE_POSITIVE_COMPLETION_TRACE_ORACLE');
  assert.deepEqual(observation.report.stageProjectionCases,Array.from({length:30},(_,i)=>i+1),'HEALTHY_LIFECYCLE_STAGE_PROJECTION_POPULATION_ORACLE');
  assert.deepEqual(observation.report.recoveryStages,prerequisite?[]:expectedRecoveryStages,'FULL_CYCLE_RECOVERY_MATRIX_POPULATION_ORACLE');
  assert.deepEqual(observation.report.comparisonStages,prerequisite?[]:expectedComparisonStages,'FULL_CYCLE_COMPARISON_MATRIX_POPULATION_ORACLE');
  assert.deepEqual(observation.report.replacementStages,prerequisite?[]:expectedReplacementStages,'FULL_CYCLE_COMPARISON_REPLACEMENT_POPULATION_ORACLE');
  assert.deepEqual(observation.report.refinementStages,prerequisite?[]:expectedRefinementStages,'FULL_CYCLE_INDEPENDENT_REFINEMENT_POPULATION_ORACLE');
  assert.deepEqual(observation.report.continuationStages,prerequisite?[]:[11,12,17,19],'FULL_CYCLE_DISCARDED_CONTINUATION_CONTROL_ORACLE');
 }
 for(const imported of [false,true]){
  const result=(await execute(imported?'imported':'direct',prelude,imported));check(result);checkLifecycle(result);assert.deepEqual(result.report.faults.map(row=>row.id),expectedFaultIds,'FULL_CYCLE_DEFAULT_FAULT_POPULATION_ORACLE');results.push(result);
  const prerequisite=(await execute(imported?'prerequisite-imported':'prerequisite-direct',prerequisitePrelude,imported,prerequisiteCompletion,prerequisiteAuxiliary));check(prerequisite);checkLifecycle(prerequisite,true);assert.deepEqual(prerequisite.report.faults,[],'HEALTHY_LIFECYCLE_PREREQUISITE_DISPATCH_ORACLE');prerequisiteResults.push(prerequisite);
 }
 const before="runVerifier(process.execPath,[import.meta.filename,'--timing-only'",after="runVerifier(process.execPath,[process.argv[1],'--timing-only'";
 assert.equal(prelude.split(before).length,2,'FAULT_EXECUTION_OWNER_MUTATION_ANCHOR_ORACLE');
 const mutant=(await execute('wrong-caller',prelude.replace(before,after),true));
 assert.throws(()=>check(mutant),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith('FAULT_EXECUTION_OWNER_ORACLE'),'FAULT_EXECUTION_OWNER_MUTATION_DETECTED_ORACLE');
 const restored=(await execute('restored',prelude,true));check(restored);checkLifecycle(restored);assert.deepEqual(restored.report.faults.map(row=>row.id),expectedFaultIds,'FULL_CYCLE_RESTORED_FAULT_POPULATION_ORACLE');
 assert.equal(fs.readFileSync('verify-full-cycle.mjs','utf8'),source,'FULL_CYCLE_PREREQUISITE_SOURCE_RESTORED_ORACLE');
 return {basis:'Actual lifecycle dispatch prelude, complete function and auxiliary call expressions with recording controls; disposable child failures. Production timing, recovery, comparison, replacement and refinement invariants execute separately in the unchanged full-cycle owner.',results,prerequisiteResults,expectedFaultIds,expectedRecoveryStages,expectedComparisonStages,expectedReplacementStages,expectedRefinementStages,mutant,restored};
}
export async function verifyNestedChildCleanup(directory){
 const cases=[];
 for(const [name,depth,blocked,earlyExit,timeout]of [
  ['timeout',1,false,false,true],['cancel',1,false,false,false],
  ['blocked-cancel',1,true,false,false],['blocked-chain-cancel',3,true,false,false],
  ['early-exit',1,false,true,false]
 ]){
  const folder=path.join(directory,'nested-'+name);fs.mkdirSync(folder,{recursive:true});
  const marker=path.join(folder,'marker'),identity=path.join(folder,'leaf.pid'),ready=Array.from({length:depth},(_,i)=>path.join(folder,'ready-'+i));
  const leaf=`const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(identity)},String(process.pid));process.on('SIGTERM',()=>{});fs.appendFileSync(${JSON.stringify(marker)},'x');setInterval(()=>fs.appendFileSync(${JSON.stringify(marker)},'x'),10);`;
  let args=['-e',leaf];
  for(let level=depth-1;level>=0;level--){
   const prerequisite=level===depth-1?marker:ready[level+1];
   const program=`import fs from 'node:fs';import {runVerifier} from ${JSON.stringify(import.meta.url)};const active=runVerifier(process.execPath,${JSON.stringify(args)},{timeout:10000,killGraceMs:200,evidenceDirectory:${JSON.stringify(folder)}});const by=Date.now()+4000;while(!fs.existsSync(${JSON.stringify(prerequisite)})&&Date.now()<by)await new Promise(r=>setTimeout(r,5));if(!fs.existsSync(${JSON.stringify(prerequisite)}))throw new Error('NESTED_CHILD_FIXTURE_READY_ORACLE');fs.writeFileSync(${JSON.stringify(ready[level])},String(process.pid));${earlyExit&&level===0?'process.exit(0);':blocked?'while(true){}':'await active;'}`;
   args=['--input-type=module','-e',program];
  }
  const controller=new AbortController();
  const running=runVerifier(process.execPath,args,{timeout:timeout?1500:6000,killGraceMs:50,signal:controller.signal,evidenceDirectory:folder});
  let observed,before,after;
  try{
   const by=Date.now()+4000;
   while(!ready.every(file=>fs.existsSync(file))&&Date.now()<by)await new Promise(r=>setTimeout(r,5));
   assert.ok(ready.every(file=>fs.existsSync(file)),'NESTED_CHILD_READY_ORACLE: '+name);
   if(!timeout&&!earlyExit)controller.abort('NESTED_CONTRACT_CANCELLATION');
   let settlementDeadline;
   try{observed=await Promise.race([running,new Promise(resolve=>{settlementDeadline=setTimeout(()=>resolve(null),2500);})]);}
   finally{clearTimeout(settlementDeadline);}
   assert.ok(observed,'NESTED_CHILD_SETTLED_ORACLE: the stopped gate must return within its bounded cleanup interval: '+name);
   before=fs.existsSync(marker)?fs.statSync(marker).size:0;
   await new Promise(r=>setTimeout(r,100));
   after=fs.existsSync(marker)?fs.statSync(marker).size:0;
   assert.ok(before>0,'NESTED_CHILD_EXECUTION_ORACLE: '+name);
   assert.equal(after,before,'NESTED_CHILD_STOPPED_ORACLE: no descendant may keep working after '+name+' returns');
   assert.equal(observed.outcome,timeout?'TIMEOUT':earlyExit?'PASS':'FAIL','NESTED_CHILD_OUTCOME_ORACLE: '+name);
   if(!timeout&&!earlyExit)assert.equal(observed.reason,'NESTED_CONTRACT_CANCELLATION','NESTED_CHILD_CANCELLATION_ORACLE');
   cases.push({case:name,depth,blocked,observed,bytesBefore:before,bytesAfter:after});
  }finally{
   controller.abort('CONTRACT_CLEANUP');
   for(const file of [identity,...ready])if(fs.existsSync(file)){const pid=Number(fs.readFileSync(file,'utf8'));if(Number.isSafeInteger(pid)&&pid>0)try{process.kill(pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}}
   await running;
   saveReport(path.join(folder,'observation.json'),{case:name,depth,blocked,observed,bytesBefore:before,bytesAfter:after});
  }
 }
 return {case:'nested-descendants-stop-before-return',cases};
}

async function verifyCounterpartRestoredBudget(directory){
 const folder=path.join(directory,'counterpart-restored-budget');fs.mkdirSync(folder);
 const ready=path.join(folder,'full-journey-ready'),release=path.join(folder,'full-journey-complete');
 const source=fs.readFileSync('verify-counterpart-faults.mjs','utf8').replace("from './verify-conformance-regressions.mjs'","from "+JSON.stringify(import.meta.url)).replace("from './operator-journey-fixtures.mjs'","from "+JSON.stringify(new URL('./operator-journey-fixtures.mjs',import.meta.url).href));
 const matrix=path.join(folder,'matrix.mjs'),clock=path.join(folder,'clock.mjs');
 fs.writeFileSync(matrix,source);fs.writeFileSync(path.join(folder,'workflow-engine.js'),'Controlled unchanged source for the supervision contract.\n');
 // Each actual matrix child must survive a controlled twenty-minute checkpoint.
 // Real fault identities, stages and oracles remain unchanged; only work is synthetic.
 fs.writeFileSync(clock,`import fs from 'node:fs';const later=setTimeout,repeat=setInterval;globalThis.setTimeout=(callback,ms,...args)=>{if(ms<300000||ms>=${COUNTERPART_MATRIX_TIMEOUT_MS})return later(callback,ms,...args);const previous=fs.existsSync(${JSON.stringify(ready)})?fs.readFileSync(${JSON.stringify(ready)},'utf8'):null;const timer=repeat(()=>{if(!fs.existsSync(${JSON.stringify(ready)})||fs.readFileSync(${JSON.stringify(ready)},'utf8')===previous)return;clearInterval(timer);if(ms<=1200001)callback(...args);else fs.writeFileSync(${JSON.stringify(release)},'complete');},10);return timer;};\n`);
 const oracles=Object.fromEntries(COUNTERPART_FAULT_CASES.map(([fault,,oracle])=>[fault,oracle]));
 fs.writeFileSync(path.join(folder,'verify-operator-counterpart.mjs'),`import fs from 'node:fs';import assert from 'node:assert/strict';const fault=process.env.CLRT_COUNTERPART_FAULT;if(!fault)assert.equal(process.env.CLRT_COUNTERPART_STAGE_LIMIT,'30');fs.rmSync(${JSON.stringify(release)},{force:true});fs.writeFileSync(${JSON.stringify(ready)},String(process.pid));await new Promise(resolve=>{const timer=setInterval(()=>{if(fs.existsSync(${JSON.stringify(release)})){clearInterval(timer);resolve();}},10);});if(fault)assert.fail(${JSON.stringify(oracles)}[fault]);console.log(JSON.stringify({counterpartContracts:'PASS',stages:30,controlledElapsedMs:1200001}));\n`);
 const observed=await executeGate({name:'counterpart-restored-budget',args:['--import',clock,matrix]},{directory:folder,cwd:folder,timeoutMs:15000,env:{VERIFIER_CHILD_EVIDENCE_DIRECTORY:path.join(folder,'children')}});
 if(observed.outcome!=='PASS')process.stderr.write(observed.stderr);
 assert.equal(observed.outcome,'PASS','COUNTERPART_RESTORED_BUDGET_ORACLE: every real journey fault and full healthy journey must retain its full-suite supervision budget.');
 assert.deepEqual(observed.report.cases.map(row=>[row.fault,row.throughStage,row.detectedBy]),COUNTERPART_FAULT_CASES.map(row=>Array.from(row)),'COUNTERPART_RESTORED_BUDGET_ORACLE: every current declared fault must execute once with its exact stage and oracle.');
 assert.ok(observed.report.cases.every(row=>row.timeoutMs===FULL_JOURNEY_TIMEOUT_MS),'COUNTERPART_CHILD_BUDGET_ORACLE');
 assert.equal(observed.report.aggregateTimeoutMs,COUNTERPART_MATRIX_TIMEOUT_MS,'COUNTERPART_AGGREGATE_BUDGET_ORACLE');
 assert.equal(observed.report.restoredRun.timeoutMs,FULL_JOURNEY_TIMEOUT_MS,'COUNTERPART_RESTORED_BUDGET_ORACLE');
 assert.equal(JSON.parse(observed.report.restoredRun.stdout).controlledElapsedMs,1200001,'COUNTERPART_RESTORED_BUDGET_ORACLE: the healthy child must complete beyond the former default deadline');
 return {case:'counterpart-full-journeys-keep-full-suite-budget',controlledClock:true,actualCounterpartJourney:false,observed};
}
function verifyConformanceGroups(){
 const groups=Object.values(conformanceGroups),population=groups.flat();
 assert.equal(suites.length,99,'CONFORMANCE_FULL_POPULATION_ORACLE');
 assert.deepEqual(Object.keys(conformanceGroups),['core','history','creation','counterpart'],'CONFORMANCE_GROUP_POPULATION_ORACLE');
 assert.deepEqual(groups.map(group=>group.length),[63,32,2,2],'CONFORMANCE_GROUP_POPULATION_ORACLE');
 assert.equal(new Set(population).size,population.length,'CONFORMANCE_GROUP_DISJOINT_ORACLE');
 assert.deepEqual([...population].sort(),[...suites].sort(),'CONFORMANCE_GROUP_UNION_ORACLE');
 assert.ok(Object.isFrozen(suites)&&Object.isFrozen(conformanceGroups)&&groups.every(Object.isFrozen),'CONFORMANCE_GROUP_IMMUTABLE_ORACLE');
 for(const [owner,dependent]of conformanceColocations){const group=groups.find(group=>group.includes(dependent));assert.ok(group?.includes(owner)&&group.indexOf(owner)<group.indexOf(dependent),'CONFORMANCE_GROUP_COLOCATION_ORACLE: '+dependent);}
 for(const group of groups)assert.deepEqual(group,suites.filter(suite=>group.includes(suite)),'CONFORMANCE_GROUP_ORDER_ORACLE');
 assert.equal(selectConformanceGroup().suites,suites,'CONFORMANCE_DEFAULT_POPULATION_ORACLE');
 for(const group of Object.keys(conformanceGroups))assert.equal(selectConformanceGroup(['--group='+group]).suites,conformanceGroups[group],'CONFORMANCE_GROUP_SELECTION_ORACLE');
 for(const args of [['--group=unknown'],['--group=all'],['--group=core','--group=creation'],['--group','core'],['--skip']])assert.throws(()=>selectConformanceGroup(args),/CONFORMANCE_GROUP_ARGUMENT_ORACLE/);
 for(const suite of suites){
  const expected=['verify-product-attachment-journey.mjs','verify-checkpoint-boundary.mjs','verify-delivery-transfer-boundary.mjs','verify-native-proof-journey.mjs','verify-native-proof-fault.mjs'].includes(suite)?90:suite==='verify-executed-evidence.mjs'?60:suite==='verify-creation-presentation-faults.mjs'?180:suite==='verify-counterpart-faults.mjs'?280:['verify-product-reservation-persistence.mjs','verify-operator-counterpart.mjs','verify-operational-faults.mjs'].includes(suite)?40:20;
  assert.equal(suiteTimeoutMs(suite),expected*60*1000,'CONFORMANCE_SUITE_BUDGET_ORACLE: '+suite);
 }
 assert.equal(suiteTimeoutMs('verify-stage28-artifact-delivery-intent.mjs'),40*60*1000,'CONFORMANCE_STAGE28_BUDGET_ORACLE');
 for(const producer of ['verify-ingestion.mjs','verify-contract-closure.mjs','verify-stage03-agent-protocol.mjs','verify-response-authority-integrity.mjs','verify-returned-slot-authority.mjs'])assert.equal(suiteTimeoutMs(producer),20*60*1000,'HISTORICAL_PRODUCER_BUDGET_ORACLE: '+producer);
 assert.equal(AGGREGATE_TIMEOUT_MS,300*60*1000,'CONFORMANCE_AGGREGATE_BUDGET_ORACLE');
 return {case:'closed-conformance-groups-and-finite-budgets',groups:conformanceGroups,fullSuitePopulation:suites,aggregateTimeoutMs:AGGREGATE_TIMEOUT_MS};
}

async function verifyRunnerContract({counterpartBudgetOnly=false}={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-runner-contract-')),cases=[];
 const gate=(name,code)=>({name,args:['--input-type=module','-e',code]});
 try{
  // Budget mutations need the actual synthetic matrix, not every unrelated
  // runner control first. Keep the same finite probe and matrix deadlines.
  if(counterpartBudgetOnly)return {counterpartBudgetContract:'PASS',cases:[await verifyCounterpartRestoredBudget(directory)]};
  cases.push(verifyConformanceGroups());
  for(const [name,code,expected]of [
   ['valid',"console.log(JSON.stringify({case:'valid',result:'PASS'}))",'PASS'],
   ['nonzero',"console.log(JSON.stringify({declared:'PASS'}));process.exitCode=7",'FAIL'],
   ['malformed',"console.log('{broken')",'FAIL'],
   ['multiple-documents',"console.log('{}');console.log('{}')",'FAIL'],
   ['null-report',"console.log('null')",'FAIL'],
   ['stalled',"console.log('last-phase');process.on('SIGTERM',()=>{});setInterval(()=>{},1000)",'TIMEOUT']
  ]){
   const result=await executeGate(gate(name,code),{directory,timeoutMs:name==='stalled'?250:3000,killGraceMs:50});
   assert.equal(result.outcome,expected,'RUNNER_OUTCOME_ORACLE: '+name);
   assert.equal(fs.readFileSync(result.stdoutPath,'utf8'),result.stdout,'RUNNER_RAW_OUTPUT_ORACLE');
   assert.equal(sha(result.stdout),result.stdoutSha256,'RUNNER_RAW_HASH_ORACLE');
   cases.push(result);
  }
  const importProbe=(await runVerifier(process.execPath,['--input-type=module','-e',`import fs from 'node:fs';const original=fs.readFileSync,reads=[];fs.readFileSync=function(file,...args){if(typeof file==='string'&&file.endsWith('.mjs'))reads.push(file);return original.call(this,file,...args);};await import(${JSON.stringify(import.meta.url)});fs.readFileSync=original;console.log(JSON.stringify({reads}));`],{timeout:5000,evidenceDirectory:directory}));
  assert.equal(importProbe.status,0,'HELPER_IMPORT_EXECUTION_ORACLE: '+importProbe.stderr);
  assert.deepEqual(JSON.parse(importProbe.stdout).reads,[],'HELPER_IMPORT_IO_ORACLE: importing child supervision must not scan unrelated verifier files');
  cases.push({case:'helper-import-does-not-enumerate-project-sources',importProbe});
  const expected='CONTROLLED_ASSERTION_ORACLE';
  const rejection={status:1,signal:null,stderr:'AssertionError: '+expected,stdout:''};
  const faultOutcomes=[];
  for(const [name,changes,wanted] of [
   ['specific-rejection',{},true],['success',{status:0},false],['other-exit',{status:7},false],
   ['signal',{status:null,signal:'SIGKILL'},false],['timeout',{status:null,error:{code:'ETIMEDOUT'}},false],
   ['execution-error',{error:{code:'EIO'}},false],['interruption',{reason:'SIGTERM'},false],
   ['declared-timeout',{outcome:'TIMEOUT'},false],['different-oracle',{stderr:'AssertionError: OTHER_ORACLE'},false],
   ['oracle-only-in-source',{stderr:"assert.equal(undefinedValue,1,'"+expected+"');\nReferenceError: undefinedValue is not defined"},false],
   ['oracle-only-in-success-output',{stdout:expected,stderr:'Error: unrelated failure'},false],
   ['earlier-oracle-before-crash',{stderr:'Error: '+expected+'\nReferenceError: unrelated crash'},false],
   ['explicit-failure-marker',{stderr:expected+': controlled failed case'},true],
   ['structured-assertion',{stderr:'',stdout:JSON.stringify({cases:[{caseId:'case',status:'FAIL',actual:{error:'AssertionError: '+expected}}]})},true],
   ['structured-unrelated-crash',{stderr:'',stdout:JSON.stringify({cases:[{caseId:'case',status:'FAIL',actual:{error:"assert(value,'"+expected+"');\nReferenceError: value is not defined"}}]})},false],
   ['structured-passing-case',{stderr:'',stdout:JSON.stringify({cases:[{caseId:'case',status:'PASS',actual:{error:'AssertionError: '+expected}}]})},false]
  ]){const observed={...rejection,...changes};assert.equal(detectedFault(observed,expected),wanted,'FAULT_RESULT_CLASSIFICATION_ORACLE: '+name);faultOutcomes.push({name,wanted,observed});}
  cases.push({case:'fault-detection-requires-completed-specific-rejection',results:faultOutcomes});
  const distinctCases={status:1,stderr:'',stdout:JSON.stringify({cases:[{caseId:'intended',status:'FAIL',actual:{error:'ReferenceError: fixture crashed'}},{caseId:'other',status:'FAIL',actual:{error:'AssertionError: '+expected}}]})};
  assert.equal(detectedFault(distinctCases,expected,{caseId:'intended'}),false,'FAULT_NAMED_CASE_ORACLE: another failed case cannot supply the intended rejection');
  assert.equal(detectedFault(distinctCases,expected,{caseId:'other'}),true,'FAULT_NAMED_CASE_CONTROL_ORACLE');
  assert.equal(detectedFault({...distinctCases,stderr:'AssertionError: unrelated fixture finalization failure'},expected,{caseId:'other'}),false,'FAULT_TERMINAL_DIAGNOSTIC_ORACLE: a matching report cannot mask a different terminal assertion');
  cases.push({case:'fault-diagnostic-is-bound-to-the-requested-case',input:distinctCases});
  const aggregate={status:1,stderr:'AggregateError: reported cases failed',stdout:JSON.stringify({cases:[{caseId:'intended',status:'FAIL',error:'AssertionError: '+expected}]})};
  assert.equal(detectedFault(aggregate,expected,{caseId:'intended'}),true,'FAULT_AGGREGATE_ASSERTION_ORACLE');
  assert.equal(detectedFault({...aggregate,stdout:distinctCases.stdout},expected,{caseId:'other'}),false,'FAULT_AGGREGATE_CRASH_ORACLE: a mixed crash/assertion aggregate is not isolated fault detection');
  assert.equal(detectedFault({...aggregate,stdout:'{}'},expected),false,'FAULT_AGGREGATE_REPORT_ORACLE');
  cases.push({case:'aggregate-errors-require-actual-failed-case-diagnostics',input:aggregate});
  const stalledFault=(await runVerifier(process.execPath,['--input-type=module','-e',`console.error(${JSON.stringify(expected)});setInterval(()=>{},1000)`],{timeout:250,evidenceDirectory:directory}));
  assert.equal(stalledFault.outcome,'TIMEOUT','FAULT_CHILD_TIMEOUT_ORACLE');
  assert.ok(stalledFault.stderr.includes(expected),'FAULT_CHILD_LAST_PHASE_ORACLE');
  assert.equal(detectedFault(stalledFault,expected),false,'FAULT_CHILD_TIMEOUT_NOT_DETECTION_ORACLE');
  const healthyChild=(await runVerifier(process.execPath,['--input-type=module','-e',"console.log('healthy control')"],{timeout:3000,evidenceDirectory:directory}));
  assert.equal(healthyChild.status,0,'FAULT_CHILD_HEALTHY_CONTROL_ORACLE');
  for(const child of [stalledFault,healthyChild]){const saved=JSON.parse(fs.readFileSync(child.evidencePath,'utf8'));assert.equal(saved.stdout,child.stdout,'FAULT_CHILD_RAW_OUTPUT_ORACLE');assert.equal(saved.stderr,child.stderr,'FAULT_CHILD_RAW_OUTPUT_ORACLE');assert.equal(saved.exitCode,child.status,'FAULT_CHILD_EXIT_STATUS_ORACLE');}
  cases.push({case:'bounded-child-evidence',stalledFault,healthyChild});
  const syncDescendantMarker=path.join(directory,'synchronous-descendant.marker');
  const syncGrandchildCode=`const fs=require('node:fs');process.on('SIGTERM',()=>{});const timer=setInterval(()=>fs.appendFileSync(${JSON.stringify(syncDescendantMarker)},'x'),20);setTimeout(()=>{clearInterval(timer);process.exit(0)},3000);`;
  const syncOwnerCode=`const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e',${JSON.stringify(syncGrandchildCode)}],{stdio:'ignore'});console.log(JSON.stringify({child:child.pid}));setInterval(()=>{},1000);`;
  // The cleanup control needs an actually executing descendant. Bound startup
  // separately; the unchanged stalled-child controls prove automatic deadlines.
  const syncController=new AbortController();
  const syncRunning=runVerifier(process.execPath,['-e',syncOwnerCode],{timeout:5000,signal:syncController.signal,evidenceDirectory:directory});
  let syncDescendant,syncDescendantBefore,syncDescendantAfter,syncExecutionDeadline,syncReadyAt;
  try{
   const readyBy=Date.now()+3000;
   while((!fs.existsSync(syncDescendantMarker)||fs.statSync(syncDescendantMarker).size===0)&&Date.now()<readyBy)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(fs.existsSync(syncDescendantMarker)&&fs.statSync(syncDescendantMarker).size>0,'CHILD_DESCENDANT_CONTROL_ORACLE: the child must have executed before the timeout');
   syncReadyAt=new Date().toISOString();
   // Exercise the real TIMEOUT stop/cleanup path after its execution premise.
   // This explicit fixture trigger is not an automatic-deadline observation.
   syncExecutionDeadline=setTimeout(()=>syncController.abort('TIMEOUT'),350);
   syncDescendant=await syncRunning;
   syncDescendantBefore=fs.existsSync(syncDescendantMarker)?fs.statSync(syncDescendantMarker).size:0;
   await new Promise(resolve=>setTimeout(resolve,100));
   syncDescendantAfter=fs.existsSync(syncDescendantMarker)?fs.statSync(syncDescendantMarker).size:0;
  }finally{
   clearTimeout(syncExecutionDeadline);syncController.abort('CONTRACT_CLEANUP');
   const finished=syncDescendant||await syncRunning;
   // A setup failure may have no stdout. Never let a cleanup JSON parse hide
   // the actual readiness failure; only a literal valid PID is a fallback.
   let pid;try{pid=JSON.parse(finished.stdout).child;}catch{}
   if(Number.isSafeInteger(pid)&&pid>0)try{process.kill(pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}
  }
  assert.ok(syncDescendantBefore>0,'CHILD_DESCENDANT_CONTROL_ORACLE: the child must have executed before the timeout');
  assert.equal(syncDescendant.outcome,'TIMEOUT','CHILD_DESCENDANT_TIMEOUT_ORACLE');
  assert.equal(syncDescendantAfter,syncDescendantBefore,'CHILD_DESCENDANT_CLEANUP_ORACLE: no descendant may continue work after its gate returns');
  cases.push({case:'timed-out-child-descendants-stop-before-return',syncDescendant,bytesBefore:syncDescendantBefore,bytesAfter:syncDescendantAfter,executionReadyAt:syncReadyAt,setupDeadlineMs:3000,controlledExecutionTimeoutMs:350,enclosingHardTimeoutMs:5000,timeoutTrigger:'CONTROLLED_SIGNAL_AFTER_ACTUAL_DESCENDANT_EXECUTION'});
  const cancelledController=new AbortController(),cancelReady=path.join(directory,'cancellation-ready');
  const cancellationRun=runVerifier(process.execPath,['-e',`const fs=require('node:fs');process.stdout.write('entered-child'+String.fromCharCode(10),()=>fs.writeFileSync(${JSON.stringify(cancelReady)},'ready'));setInterval(()=>{},1000);`],{timeout:5000,killGraceMs:50,signal:cancelledController.signal,evidenceDirectory:directory});
  let cancelledChild;
  try{
   const readyBy=Date.now()+3000;
   while(!fs.existsSync(cancelReady)&&Date.now()<readyBy)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(fs.existsSync(cancelReady),'CHILD_CANCELLATION_READY_ORACLE');
   cancelledController.abort('CONTROLLED_PARENT_INTERRUPTION');cancelledChild=await cancellationRun;
  }finally{cancelledController.abort('CONTRACT_CLEANUP');await cancellationRun;}
  assert.equal(cancelledChild.reason,'CONTROLLED_PARENT_INTERRUPTION','CHILD_CANCELLATION_ORACLE');
  assert.equal(cancelledChild.outcome,'FAIL','CHILD_CANCELLATION_OUTCOME_ORACLE');
  assert.ok(cancelledChild.stdout.includes('entered-child'),'CHILD_CANCELLATION_PHASE_ORACLE');
  const checkedText=await checkedVerifier(process.execPath,['-e',"console.log('checked healthy')"],{timeout:3000,evidenceDirectory:directory});
  assert.equal(checkedText,'checked healthy\n','CHECKED_CHILD_SUCCESS_ORACLE');
  const stdinText='é🙂\n';
  const stdinChild=await runVerifier(process.execPath,['-e',"process.stdin.pipe(process.stdout)"],{input:stdinText,timeout:3000,evidenceDirectory:directory});
  assert.equal(stdinChild.outcome,'PASS','CHILD_STDIN_SUCCESS_ORACLE');assert.equal(stdinChild.stdout,stdinText,'CHILD_STDIN_BYTES_ORACLE');
  await assert.rejects(()=>checkedVerifier(process.execPath,['-e',"console.log('before-failure');console.error('controlled child failure');process.exitCode=3"],{timeout:3000,evidenceDirectory:directory}),error=>error.code==='VERIFIER_CHILD_FAILED'&&error.result.status===3&&error.result.stdout==='before-failure\n'&&error.result.stderr==='controlled child failure\n','CHECKED_CHILD_FAILURE_ORACLE');
  const rawOnlyMarker='CHECKED_CHILD_RAW_ONLY_5541';
  let childFailure;
  await assert.rejects(()=>checkedVerifier(process.execPath,['-e',"console.error(process.env.CHECKED_CHILD_FAILURE_MARKER);process.exitCode=3"],{timeout:3000,evidenceDirectory:directory,env:{CHECKED_CHILD_FAILURE_MARKER:rawOnlyMarker}}),error=>{childFailure=error;return error.code==='VERIFIER_CHILD_FAILED'&&error.result.status===3;},'CHECKED_CHILD_FAILURE_ORACLE');
  assert.equal(childFailure.result.stderr,rawOnlyMarker+'\n','CHECKED_CHILD_RAW_RESULT_ORACLE');
  assert.equal(fs.readFileSync(childFailure.result.stderrPath,'utf8'),rawOnlyMarker+'\n','CHECKED_CHILD_RAW_FILE_ORACLE');
  assert.equal(childFailure.message.includes(rawOnlyMarker),false,'CHECKED_CHILD_LOG_DEDUP_ORACLE');
  assert.ok(childFailure.message.includes(childFailure.result.evidencePath)&&childFailure.message.includes(childFailure.result.stderrPath),'CHECKED_CHILD_FAILURE_REFERENCE_ORACLE');
  const nestedSource=`import {checkedVerifier} from ${JSON.stringify(import.meta.url)};try{await checkedVerifier(process.execPath,['-e',"console.error(process.env.CHECKED_CHILD_FAILURE_MARKER);process.exitCode=3"],{timeout:3000,evidenceDirectory:process.env.CHECKED_CHILD_EVIDENCE_DIRECTORY});}catch(error){process.stderr.write(error.message+'\\n');process.exitCode=4;}`;
  let nestedFailure;
  await assert.rejects(()=>checkedVerifier(process.execPath,['--input-type=module','-e',nestedSource],{timeout:6000,evidenceDirectory:directory,env:{CHECKED_CHILD_FAILURE_MARKER:rawOnlyMarker,CHECKED_CHILD_EVIDENCE_DIRECTORY:directory}}),error=>{nestedFailure=error;return error.code==='VERIFIER_CHILD_FAILED'&&error.result.status===4;},'NESTED_CHILD_FAILURE_ORACLE');
  const nestedMessage=nestedFailure.result.stderr.trim();
  assert.ok(nestedMessage.startsWith('Verifier child did not pass: '),'NESTED_CHILD_FAILURE_REFERENCE_ORACLE');
  const nestedSummary=JSON.parse(nestedMessage.slice('Verifier child did not pass: '.length));
  assert.equal(fs.readFileSync(nestedSummary.stderrPath,'utf8'),rawOnlyMarker+'\n','NESTED_CHILD_RAW_FILE_ORACLE');
  assert.equal(nestedFailure.message.includes(rawOnlyMarker),false,'NESTED_CHILD_LOG_DEDUP_ORACLE');
  assert.ok(nestedFailure.message.includes(nestedSummary.evidencePath),'NESTED_CHILD_FAILURE_REFERENCE_ORACLE');
  cases.push({case:'child-cancellation-and-checked-result-contract',cancelledChild,checkedText});
  cases.push(await verifyNestedChildCleanup(directory));
  const unrelatedCrash=(await runVerifier(process.execPath,['--input-type=module','-e',`import assert from 'node:assert/strict';assert.equal(undefinedValue,1,${JSON.stringify(expected)});`],{timeout:3000,evidenceDirectory:directory}));
  assert.equal(unrelatedCrash.status,1);assert.ok(unrelatedCrash.stderr.includes(expected));
  assert.equal(detectedFault(unrelatedCrash,expected),false,'FAULT_DIAGNOSTIC_ORACLE: a source excerpt is not the failing assertion');
  cases.push({case:'unrelated-crash-with-oracle-in-source',result:unrelatedCrash});
  const composite=await runSequence([{...gate('composite-budget',"setTimeout(()=>console.log('{}'),150)"),timeoutMs:800}],{directory,reportFile:path.join(directory,'composite.json'),timeoutMs:2000,childTimeoutMs:50,killGraceMs:50});
  assert.equal(composite.outcome,'PASS','RUNNER_COMPOSITE_BUDGET_ORACLE: a composed gate must use its declared finite budget within the aggregate deadline.');
  cases.push({case:'composite-retains-declared-bounded-budget',result:composite});
  const descendantMarker=path.join(directory,'descendant.txt');
  const descendant=await executeGate(gate('stalled-descendant',`import {spawn} from 'node:child_process';const child=spawn(process.execPath,['-e',${JSON.stringify("const fs=require('node:fs');process.on('SIGTERM',()=>{});setInterval(()=>fs.appendFileSync("+JSON.stringify(descendantMarker)+",'x'),10);")}],{stdio:'ignore'});console.log(JSON.stringify({child:child.pid}));setInterval(()=>{},1000);`),{directory,timeoutMs:500,killGraceMs:50});
  assert.equal(descendant.outcome,'TIMEOUT','RUNNER_DESCENDANT_TIMEOUT_ORACLE');
  assert.ok(fs.existsSync(descendantMarker),'RUNNER_DESCENDANT_STARTED_ORACLE');
  const stoppedBytes=fs.readFileSync(descendantMarker,'utf8');await new Promise(resolve=>setTimeout(resolve,80));
  assert.equal(fs.readFileSync(descendantMarker,'utf8'),stoppedBytes,'RUNNER_DESCENDANT_STOPPED_ORACLE');cases.push(descendant);
  const controller=new AbortController(),reportFile=path.join(directory,'interruption.json');
  const running=runSequence([gate('completed',"console.log('{\"done\":true}')"),gate('interrupted',"console.log('entered-wait');setInterval(()=>{},1000)"),gate('unexecuted',"console.log('{}')")],{directory,reportFile,signal:controller.signal,timeoutMs:5000,childTimeoutMs:4000,killGraceMs:50});
  const interruption=setTimeout(()=>controller.abort('CONTRACT_DEADLINE'),4000);
  try{
   const observedBy=Date.now()+3000;
   while(Date.now()<observedBy&&(!fs.existsSync(reportFile)||JSON.parse(fs.readFileSync(reportFile,'utf8')).results.length<1))await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(fs.existsSync(reportFile),'RUNNER_INCREMENTAL_EVIDENCE_ORACLE');
   const saved=JSON.parse(fs.readFileSync(reportFile,'utf8'));
   assert.equal(saved.results[0]?.outcome,'PASS','RUNNER_INCREMENTAL_EVIDENCE_ORACLE');
   controller.abort('CONTRACT_INTERRUPTION');
   const result=await running;
   assert.equal(result.outcome,'FAIL','RUNNER_INTERRUPTION_ORACLE');
   assert.equal(result.results[1].reason,'CONTRACT_INTERRUPTION','RUNNER_INTERRUPTION_ORACLE');
   assert.deepEqual(result.pending,['unexecuted'],'RUNNER_UNEXECUTED_ORACLE');
   assert.equal(JSON.parse(fs.readFileSync(reportFile,'utf8')).results[0].stdout,result.results[0].stdout,'RUNNER_RETAIN_COMPLETED_ORACLE');
   cases.push({case:'interruption-retains-completed-and-pending',result});
  }finally{clearTimeout(interruption);controller.abort('CONTRACT_CLEANUP');await running;}
  const stopped=await runSequence([gate('failed',"console.log('{}');process.exitCode=1"),gate('must-not-run',"throw new Error('Must remain pending')")],{directory,reportFile:path.join(directory,'failure.json'),timeoutMs:2000});
  assert.equal(stopped.outcome,'FAIL','RUNNER_FAILURE_ORACLE');assert.equal(stopped.results.length,1,'RUNNER_FAIL_FAST_ORACLE');assert.deepEqual(stopped.pending,['must-not-run'],'RUNNER_FAIL_FAST_ORACLE');
  cases.push({case:'failure-stops-without-claiming-pending-proof',result:stopped});
  cases.push({case:'shared-lifecycle-faults-execute-their-owner',...(await verifyLifecycleFaultDispatch(directory))});
  cases.push(await verifyCounterpartRestoredBudget(directory));
  return {runnerContract:'PASS',cases};
 }catch(error){
  const evidenceDirectory=path.join(conformanceEvidenceDirectory(),'runner-contract-failures',path.basename(directory));
  fs.mkdirSync(path.dirname(evidenceDirectory),{recursive:true});fs.cpSync(directory,evidenceDirectory,{recursive:true});
  process.stderr.write(JSON.stringify({runnerContract:'FAIL',evidenceDirectory,error:String(error)})+'\n');throw error;
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
}
async function verifyCreationMatrixContract(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-creation-contract-')),results=[];
 const original=fs.readFileSync(process.env.CREATION_MATRIX_SOURCE||'verify-creation-presentation-faults.mjs','utf8').replace("from './verify-conformance-regressions.mjs'","from "+JSON.stringify(new URL('./verify-conformance-regressions.mjs',import.meta.url).href));
 const start=original.indexOf('const cases=['),end=original.indexOf('const directory=',start);
 assert.ok(start>=0&&end>start,'CREATION_MATRIX_FIXTURE_ORACLE: existing fault definitions must be replaceable by disposable controls.');
 const fixture=path.join(directory,'fixture.mjs'),sourceFile=path.join(directory,'source.js');
 fs.writeFileSync(sourceFile,'const retained = true;\n');
 try{
  for(const mode of ['specific-rejection','stalled-after-oracle','unrelated-rejection','source-excerpt-rejection','interrupted-after-completed-child','standard-child-budget','product-child-budget']){
   const budgetControl=mode.endsWith('-child-budget'),suite=budgetControl?(mode==='product-child-budget'?'verify-product-reservation-persistence.mjs':'controlled-standard.mjs'):fixture;
   fs.writeFileSync(fixture,`if(${JSON.stringify(mode)}==='interrupted-after-completed-child'&&String(process.env.MATRIX_FAULT_SOURCE).includes('interrupted-')){console.error('last-phase: interrupted-child');setInterval(()=>{},1000);setTimeout(()=>process.exit(99),6000);}else if(process.env.MATRIX_FAULT_SOURCE){console.error('last-phase: injected-child');if(${JSON.stringify(mode)}==='source-excerpt-rejection'){console.error("assert(missingValue,'CONTROLLED_MATRIX_REJECTION');");throw new ReferenceError('missingValue is not defined');}console.error(${JSON.stringify('Error: '+(mode==='unrelated-rejection'?'OTHER_REJECTION':'CONTROLLED_MATRIX_REJECTION'))});${mode==='stalled-after-oracle'?"setInterval(()=>{},1000);setTimeout(()=>process.exit(99),6000);":"process.exitCode=1;"}}else{if(${JSON.stringify(mode)}==='specific-rejection')await new Promise(resolve=>setTimeout(resolve,250));console.log(JSON.stringify({healthy:true}));}\n`);
   if(budgetControl)fs.copyFileSync(fixture,path.join(directory,suite));
   const cases=[{id:'controlled-'+mode,file:sourceFile,env:'MATRIX_FAULT_SOURCE',suite,oracle:'CONTROLLED_MATRIX_REJECTION',before:'true',after:'false'}];
   if(mode==='interrupted-after-completed-child'){cases[0].id='completed-child';cases.push({...cases[0],id:'interrupted-child'});}
   const matrix=path.join(directory,mode+'.mjs');
   fs.writeFileSync(matrix,"process.env.CREATION_FAULT_CHILD_TIMEOUT_MS="+JSON.stringify(budgetControl?'':mode==='interrupted-after-completed-child'?'5000':mode==='stalled-after-oracle'?'750':'3000')+";process.env.CREATION_FAULT_EVIDENCE_DIRECTORY="+JSON.stringify(path.join(directory,'evidence-'+mode))+";\n"+original.slice(0,start)+'const cases='+JSON.stringify(cases)+';\n'+original.slice(end));
   const observed=await executeGate({name:'creation-'+mode,args:[matrix]},{directory,cwd:directory,timeoutMs:mode==='interrupted-after-completed-child'?800:5000,killGraceMs:50});
   results.push({mode,observed});
   if(budgetControl){
    assert.equal(observed.outcome,'PASS','CREATION_MATRIX_DECLARED_BUDGET_ORACLE');
    assert.equal(observed.report.aggregateTimeoutMs,180*60*1000,'CREATION_MATRIX_AGGREGATE_BUDGET_ORACLE');
    assert.ok(observed.report.results.every(row=>row.timeoutMs===(mode==='product-child-budget'?40:10)*60*1000),'CREATION_MATRIX_DECLARED_BUDGET_ORACLE');
    assert.equal(observed.report.results[0].detected,true,'CREATION_MATRIX_SPECIFIC_REJECTION_ORACLE');
    assert.equal(observed.report.results.at(-1).exitCode,0,'CREATION_MATRIX_RESTORED_CONTROL_ORACLE');
   }else if(mode==='specific-rejection'){
    assert.equal(observed.outcome,'PASS','CREATION_MATRIX_SPECIFIC_REJECTION_ORACLE');
    assert.equal(observed.report.results[0].detected,true,'CREATION_MATRIX_SPECIFIC_REJECTION_ORACLE');
    assert.equal(observed.report.results.at(-1).exitCode,0,'CREATION_MATRIX_RESTORED_CONTROL_ORACLE');
   }else if(mode==='stalled-after-oracle'){
    assert.equal(observed.outcome,'FAIL','CREATION_MATRIX_TIMEOUT_ORACLE: the matrix must report its child timeout before its own supervisor expires.');
    const child=observed.report?.results[0];
    assert.equal(child?.outcome,'TIMEOUT','CREATION_MATRIX_TIMEOUT_ORACLE');
    assert.equal(child.detected,false,'CREATION_MATRIX_TIMEOUT_NOT_DETECTION_ORACLE');
    assert.ok(child.stderr.includes('last-phase: injected-child'),'CREATION_MATRIX_RAW_OUTPUT_ORACLE');
    assert.ok(observed.stderr.includes('controlled-'+mode),'CREATION_MATRIX_LAST_PHASE_ORACLE');
   }else if(mode==='interrupted-after-completed-child'){
    assert.equal(observed.outcome,'TIMEOUT','CREATION_MATRIX_INTERRUPTION_ORACLE');
    const savedFile=path.join(directory,'evidence-'+mode,'report.json');
    assert.ok(fs.existsSync(savedFile),'CREATION_MATRIX_INCREMENTAL_EVIDENCE_ORACLE');
    const saved=JSON.parse(fs.readFileSync(savedFile,'utf8'));
    assert.equal(saved.results[0]?.detected,true,'CREATION_MATRIX_INCREMENTAL_EVIDENCE_ORACLE');
    assert.equal(saved.results.at(-1)?.id,'interrupted-child','CREATION_MATRIX_LAST_PHASE_ORACLE');
    assert.equal(saved.results.at(-1)?.reason,'SIGTERM','CREATION_MATRIX_INTERRUPTED_CHILD_ORACLE');
    assert.equal(saved.results.at(-1)?.detected,false,'CREATION_MATRIX_INTERRUPTION_NOT_DETECTION_ORACLE');
    assert.equal(saved.complete,false,'CREATION_MATRIX_UNFINISHED_ORACLE');
    assert.ok(fs.readFileSync(path.join(directory,'evidence-'+mode,'interrupted-child.stderr.log'),'utf8').includes('last-phase: interrupted-child'),'CREATION_MATRIX_RAW_OUTPUT_ORACLE');
    results.at(-1).retained=saved;
   }else{
    assert.equal(observed.outcome,'FAIL','CREATION_MATRIX_REJECTION_REASON_ORACLE');
    assert.equal(observed.report?.results[0]?.detected,false,'CREATION_MATRIX_REJECTION_REASON_ORACLE');
   }
  }
  return {caseId:'CREATION_MATRIX_BOUNDED_FAULT_EVIDENCE',result:'PASS',synthetic:true,actualBrowser:false,results};
 }finally{process.stderr.write(JSON.stringify({caseId:'CREATION_MATRIX_BOUNDED_FAULT_EVIDENCE',results})+'\n');fs.rmSync(directory,{recursive:true,force:true});}
}
async function verifyCreationMatrixFaults(){
 const original=fs.readFileSync('verify-creation-presentation-faults.mjs','utf8'),directory=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-creation-faults-')),results=[];
 try{
  for(const [name,before,after,oracle] of [
   ['missing-child-deadline','timeoutMs:childTimeoutMs,','', 'CREATION_MATRIX_TIMEOUT_ORACLE'],
   ['timeout-counted-as-rejection','detectedFault(observed,item.oracle)','observed.stderr.includes(item.oracle)', 'CREATION_MATRIX_TIMEOUT_ORACLE'],
   ['lost-incremental-evidence','const persist=()=>{','const persist=()=>{return;', 'CREATION_MATRIX_INCREMENTAL_EVIDENCE_ORACLE'],
   ['lost-parent-interruption','signal:controller.signal,','', 'CREATION_MATRIX_LAST_PHASE_ORACLE'],
   ['unrelated-rejection-accepted','detectedFault(observed,item.oracle)','observed.exitCode===1', 'CREATION_MATRIX_REJECTION_REASON_ORACLE']
  ]){
   assert.equal(original.split(before).length,2,'Unique matrix fault anchor required: '+name);
   const file=path.join(directory,name+'.mjs');fs.writeFileSync(file,original.replace(before,after));
   const observed=await executeGate({name,args:[fileURLToPath(import.meta.url),'--creation-matrix-contract-only']},{directory,env:{CREATION_MATRIX_SOURCE:file},timeoutMs:12000,killGraceMs:50});
   assert.equal(observed.outcome,'FAIL','CREATION_MATRIX_FAULT_DETECTION_ORACLE: '+name);
   assertDetectedFault(observed,oracle,'CREATION_MATRIX_FAULT_SPECIFICITY_ORACLE: '+name);
   results.push({name,oracle,result:'DETECTED',observed});
  }
  assert.equal(fs.readFileSync('verify-creation-presentation-faults.mjs','utf8'),original,'CREATION_MATRIX_SOURCE_RESTORED_ORACLE');
  return {results,sourceRestored:true};
 }finally{process.stderr.write(JSON.stringify({caseId:'CREATION_MATRIX_SUPERVISOR_FAULTS',results})+'\n');fs.rmSync(directory,{recursive:true,force:true});}
}
// Node resolves a module URL to its physical file, while argv can retain a
// symlink such as macOS /var or a linked checkout. Imported helpers stay idle.
function isRunnerEntryPoint(){
 const entry=process.argv[1],moduleFile=fileURLToPath(import.meta.url);
 if(!entry)return false;
 if(path.resolve(entry)===moduleFile)return true;
 try{return fs.realpathSync(entry)===fs.realpathSync(moduleFile);}catch{return false;}
}
async function verifyConformanceProcessGroups(){
 const {verifyConformanceProcessGroupControls}=await import('./test-conformance-process-groups.mjs');
 return verifyConformanceProcessGroupControls();
}
async function verifyRunnerFaults(){
 const original=fs.readFileSync(fileURLToPath(import.meta.url),'utf8'),directory=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-runner-fault-')),faults=[];
 const mutations=[
  ['accept-any-fault-exit','return exitCode===1&&!result.signal','return exitCode!==0&&!result.signal','FAULT_RESULT_CLASSIFICATION_ORACLE: other-exit'],
  ['accept-fault-execution-error','&&!result.error&&!result.reason','&&!result.reason','FAULT_RESULT_CLASSIFICATION_ORACLE: execution-error'],
  ['accept-fault-interruption','&&!result.reason&&(!result.outcome','&&(!result.outcome','FAULT_RESULT_CLASSIFICATION_ORACLE: interruption'],
  ['ignore-fault-oracle',"||result.outcome==='FAIL')&&matched;","||result.outcome==='FAIL');",'FAULT_RESULT_CLASSIFICATION_ORACLE: different-oracle'],
  ['accept-source-text-as-oracle','diagnostic.includes(oracle)','String(result.stdout+result.stderr).includes(oracle)','FAULT_RESULT_CLASSIFICATION_ORACLE: oracle-only-in-success-output'],
  ['ignore-terminal-diagnostic'," if(caseId&&terminal.message&&!matches(terminal.message))return false;",'', 'FAULT_TERMINAL_DIAGNOSTIC_ORACLE'],
  ['source-scan-on-helper-import','let childGateNumber=0;','conformanceSources();\nlet childGateNumber=0;', 'HELPER_IMPORT_IO_ORACLE'],
  ['leave-descendants-after-child-exit',"const killGroup=(pid,kind)=>{try{process.kill(process.platform==='win32'?pid:-pid,kind);}","const killGroup=(pid,kind)=>{try{process.kill(pid,kind);}", 'CHILD_DESCENDANT_CLEANUP_ORACLE'],
  ['lose-nested-process-registration',"fs.writeSync(3,JSON.stringify(message)+'\\n');",'', 'NESTED_CHILD_SETTLED_ORACLE'],
  ['skip-nested-group-cleanup','row.active&&descendantOf(row,pid)','row.active&&row.pid===pid','NESTED_CHILD_SETTLED_ORACLE'],
  ['wait-for-pipe-close-before-cleanup',"  child.on('exit',()=>{rootExited=true;kill('SIGKILL');});",'', 'NESTED_CHILD_SETTLED_ORACLE'],
  ['ignore-child-cancellation','signal:controller.signal,timeoutMs:timeout,','timeoutMs:timeout,','CHILD_CANCELLATION_ORACLE'],
  ['ignore-composite-budget','timeoutMs:gate.timeoutMs??childTimeoutMs','timeoutMs:childTimeoutMs','RUNNER_COMPOSITE_BUDGET_ORACLE'],
  ['omit-current-counterpart-oracle','const oracles=Object.fromEntries(COUNTERPART_FAULT_CASES.map(','const oracles=Object.fromEntries(COUNTERPART_FAULT_CASES.slice(1).map(','COUNTERPART_RESTORED_BUDGET_ORACLE'],
  ['shorten-restored-counterpart-budget','fs.writeFileSync(matrix,source);',"fs.writeFileSync(matrix,source.replace(\"const restored=(await runVerifier(process.execPath,['verify-operator-counterpart.mjs'],{encoding:'utf8',timeout:FULL_JOURNEY_TIMEOUT_MS\",\"const restored=(await runVerifier(process.execPath,['verify-operator-counterpart.mjs'],{encoding:'utf8',timeout:300000\"));",'COUNTERPART_RESTORED_BUDGET_ORACLE'],
  ['drop-conformance-group-suite','creation:creationSuites,','creation:Object.freeze(creationSuites.slice(1)),','CONFORMANCE_GROUP_POPULATION_ORACLE'],
  ['drop-history-group-suite','history:historySuites,','history:Object.freeze(historySuites.slice(1)),','CONFORMANCE_GROUP_POPULATION_ORACLE'],
  ['split-history-fault-owner'," 'verify-operational-faults.mjs',\n"," 'verify-recovery-control-fault.mjs',\n",'CONFORMANCE_GROUP_COLOCATION_ORACLE'],
  ['shorten-historical-owner-budget',"if(suite==='verify-executed-evidence.mjs')return EXECUTED_EVIDENCE_TIMEOUT_MS;","if(suite==='verify-executed-evidence.mjs')return CHILD_TIMEOUT_MS;",'CONFORMANCE_SUITE_BUDGET_ORACLE'],
  ['extend-historical-producer-budget',"if(suite==='verify-executed-evidence.mjs')return EXECUTED_EVIDENCE_TIMEOUT_MS;","if(suite==='verify-ingestion.mjs')return EXECUTED_EVIDENCE_TIMEOUT_MS; if(suite==='verify-executed-evidence.mjs')return EXECUTED_EVIDENCE_TIMEOUT_MS;",'HISTORICAL_PRODUCER_BUDGET_ORACLE'],
  ['shorten-product-suite-budget',"'verify-product-reservation-persistence.mjs','verify-operator-counterpart.mjs','verify-stage28-artifact-delivery-intent.mjs'","'verify-operator-counterpart.mjs','verify-stage28-artifact-delivery-intent.mjs'",'CONFORMANCE_SUITE_BUDGET_ORACLE'],
  ['ignore-child-exit','exitCode===0&&!error','!error','RUNNER_OUTCOME_ORACLE: nonzero'],
  ['accept-malformed-report',"&&!reportError?'PASS'","?'PASS'",'RUNNER_OUTCOME_ORACLE: malformed'],
  ['misclassify-timeout',"reason==='TIMEOUT'||reason==='AGGREGATE_TIMEOUT'","false",'RUNNER_OUTCOME_ORACLE: stalled'],
  ['lose-incremental-evidence','const persist=()=>saveReport(reportFile,report);persist();','const persist=()=>{};persist();','RUNNER_INCREMENTAL_EVIDENCE_ORACLE'],
  ['continue-after-failure',"if(result.outcome!=='PASS'){","if(false){",'RUNNER_FAIL_FAST_ORACLE'],
  ['erase-pending-cases','report.pending.shift();','report.pending=[];','RUNNER_UNEXECUTED_ORACLE']
 ];
 // Limit replacement to the implementation before the fault definitions.
 const implementation=original.slice(0,original.indexOf('async function verifyRunnerFaults('));
 // Preserve the shared fixture authority when the supervisor owner is copied
 // into a disposable module outside the repository for fault injection.
 const fixtureUrl=new URL('./operator-journey-fixtures.mjs',import.meta.url).href;
 const serializedImplementation=implementation.replace("from './operator-journey-fixtures.mjs'","from "+JSON.stringify(fixtureUrl)).replace("from './browser-extra-aggregate.mjs'","from "+JSON.stringify(new URL('./browser-extra-aggregate.mjs',import.meta.url).href)).replace("import('./test-conformance-process-groups.mjs')","import("+JSON.stringify(new URL('./test-conformance-process-groups.mjs',import.meta.url).href)+")").replace("import('./full-cycle-prerequisite.mjs')","import("+JSON.stringify(new URL('./full-cycle-prerequisite.mjs',import.meta.url).href)+")").replace("new URL('./operator-journey-fixtures.mjs',import.meta.url).href",JSON.stringify(fixtureUrl)).replace("new URL('./test-scope-rejection-preservation.mjs',import.meta.url).href",JSON.stringify(new URL('./test-scope-rejection-preservation.mjs',import.meta.url).href));
 try{
  for(const [name,before,after,oracle]of mutations){
   assert.equal(implementation.split(before).length,2,'Unique runner fault anchor required: '+name);
   // Exercise the mutated owner itself. An enclosing healthy owner's cleanup
   // must not mask this disposable supervisor fault.
   const mutant=path.join(directory,name+'.mjs');fs.writeFileSync(mutant,"if(isRunnerEntryPoint())delete process.env.CLOSED_LOOP_VERIFIER_OWNER_FD;\n"+serializedImplementation.replace(before,after)+original.slice(implementation.length));
   const counterpartBudgetFault=['omit-current-counterpart-oracle','shorten-restored-counterpart-budget'].includes(name);
   const args=counterpartBudgetFault?['--counterpart-budget-contract-only']:['--runner-contract-only','--fault-probe'];
   // One negative control invokes the real mutant through an alias on every
   // runner. It must still execute and reach its specific rejection oracle.
   let entry=mutant;
   if(name==='accept-any-fault-exit'){
    entry=path.join(directory,'linked-'+name+'.mjs');fs.symlinkSync(path.basename(mutant),entry);
   }
   const result=await executeGate({name,args:[entry,...args]},{directory,timeoutMs:20000,killGraceMs:50});
   assert.equal(result.outcome,'FAIL','RUNNER_FAULT_DETECTION_ORACLE: '+name);
   assertDetectedFault(result,oracle,'RUNNER_FAULT_SPECIFICITY_ORACLE: '+name);
   faults.push({fault:name,oracle,result:'DETECTED',execution:result});
  }
  assert.equal(fs.readFileSync(fileURLToPath(import.meta.url),'utf8'),original,'RUNNER_SOURCE_RESTORED_ORACLE');
  return {faults,sourceRestored:true};
 }catch(error){
  const evidenceDirectory=path.join(conformanceEvidenceDirectory(),'runner-contract-failures',path.basename(directory));
  fs.mkdirSync(path.dirname(evidenceDirectory),{recursive:true});fs.cpSync(directory,evidenceDirectory,{recursive:true});
  process.stderr.write(JSON.stringify({runnerFaults:'FAIL',evidenceDirectory,error:String(error)})+'\n');throw error;
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
}
if(isRunnerEntryPoint()){
if(process.argv.includes('--counterpart-budget-contract-only')){
 console.log(JSON.stringify(await verifyRunnerContract({counterpartBudgetOnly:true}),null,2));
}else if(process.argv.includes('--creation-matrix-contract-only')){
 console.log(JSON.stringify(await verifyCreationMatrixContract(),null,2));
}else if(process.argv.includes('--runner-contract-only')){
 const contract=await verifyRunnerContract();
 if(!process.argv.includes('--fault-probe')){contract.platformProcessGroupCleanup=await verifyConformanceProcessGroups();contract.creationMatrix=await verifyCreationMatrixContract();contract.creationMatrixFaults=await verifyCreationMatrixFaults();Object.assign(contract,await verifyRunnerFaults());contract.restored=await verifyRunnerContract();}
 console.log(JSON.stringify(contract,null,2));
}else{
 const selected=selectConformanceGroup(process.argv.slice(2));
 const directory=conformanceEvidenceDirectory(),reportFile=path.join(directory,'report.json');
 const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{timeout:30000,killSignal:'SIGKILL',encoding:'utf8'}).trim();
 const sources=conformanceSources();
 const sourceFiles=sources.map(path=>({path,sha256:sha(fs.readFileSync(path))})),workingTreeChanges=execFileSync('git',['status','--porcelain','--',...sources],{timeout:30000,killSignal:'SIGKILL',encoding:'utf8'}).trim();
 const controller=new AbortController(),onTerm=()=>controller.abort('SIGTERM'),onInt=()=>controller.abort('SIGINT');
 process.on('SIGTERM',onTerm);process.on('SIGINT',onInt);
 const report={schema:'closed-loop-conformance-regressions/1',group:selected.group,selectedSuites:selected.suites,fullSuitePopulation:suites,sourceCommit,workingTreeChanges:workingTreeChanges||null,sourceFiles,controllingSpecification:{path:'specification/closed-loop-reliability-controlling-implementation-specification.txt',sha256:sha(fs.readFileSync('specification/closed-loop-reliability-controlling-implementation-specification.txt'))},synthetic:true,completeOperatorJourney:false,physicalDeviceAcceptance:false};
 try{
  // Every selected original suite runs under a finite workload-specific deadline.
  // Each group includes the unchanged runner controls; default invocation runs all suites.
  await runSequence([{name:'runner-contract',args:[fileURLToPath(import.meta.url),'--runner-contract-only']},...selected.suites.map(suite=>({name:suite,args:[suite],timeoutMs:suiteTimeoutMs(suite)}))],{directory,reportFile,report,signal:controller.signal});
 }finally{
  process.removeListener('SIGTERM',onTerm);process.removeListener('SIGINT',onInt);
  report.sourceFilesAtFinish=sources.map(path=>({path,sha256:sha(fs.readFileSync(path))}));
  report.sourceChangedDuringRun=JSON.stringify(sourceFiles)!==JSON.stringify(report.sourceFilesAtFinish);
  if(report.sourceChangedDuringRun){report.outcome='FAIL';process.stderr.write('Verification sources changed during this run.\n');}
  saveReport(reportFile,report);console.log(JSON.stringify(report,null,2));
  if(report.outcome!=='PASS')process.exitCode=report.outcome==='TIMEOUT'?124:1;
  // Hosted logs and uploaded reports can be unreadable to a reviewer, while check-run annotations are
  // not. In the workflow-invoked group run only, name the first non-passing suite once, with its outcome
  // and a bounded diagnostic tail. This observes the finished report; it never changes a result,
  // an exit code or a saved byte, and nested runner contract fixtures never reach this branch.
  if(report.outcome!=='PASS'&&process.env.GITHUB_ACTIONS==='true'){
   try{
    const failed=report.results.find(row=>row.outcome!=='PASS'),escape=value=>String(value).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A');
    const tail=failed?String(failed.stderr||'').slice(-900):'',detail=failed?`${failed.outcome} exit=${failed.exitCode??failed.signal??failed.reason} reason=${failed.reason||failed.reportError||failed.error?.code||'none'}`:`${report.outcome} ${report.interruption||report.running?.suite||'no suite result'}`;
    process.stderr.write('\n::error title='+escape(`Conformance ${selected.group} group failed: ${failed?.suite||report.running?.suite||'runner'}`)+'::'+escape(`${detail} | stderr tail: ${tail}`)+'\n');
   }catch{}
  }
 }
}

}
