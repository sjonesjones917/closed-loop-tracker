import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {readStoreArchive} from './test-zip.mjs';
import {responseFixture} from './operator-journey-fixtures.mjs';
import {execFileSync,spawn} from 'node:child_process';
import {storedArtifactBody,projectStoreRuntime,captureArtifactFixture,restoreArtifactFixture,hydrateRetainedPromptContexts,bindAcceptanceUi,reverifyFixtureReturnedFiles} from './test-project-store-runtime.mjs';
import {appMarkup} from './test-app-markup.mjs';
import {createVerifierRuntime,isolatedVerifierWorkerClass} from './verifier-runtime.mjs';
import {testIrManifestedEnvironment} from './test-test-ir-native-identity.mjs';
import {authorizeFixtureHandoff,recordProposal,canonicalFixtureRecord,reviewProofFixture,deferredDefinitionResponseFixture,deferredCompatibilityFixtureValues,deferredDefinitionRestorationFixture,deferredDefinitionAdmissionFixture,deferredReviewedPrerequisiteFixture,deferredFailureExecutionResponseFixture,activateRetainedFixtureVariance} from './test-fixtures.mjs';
import {DEFERRED_LEGACY_FIXTURE_MAX_OUTPUT_BYTES,readDeferredDefinitionLegacyFixture,currentRetainedFixtureProject,readCurrentDeferredPrerequisiteFixture} from './test-fixtures.mjs';
import {verifyDeferredHandoffMaterialContract,verifyDeferredProducerContracts,verifyDeferredByteCarrierContracts,verifyDeferredIndependentRetryContracts} from './test-deferred-producer-contracts.mjs';

// Small synthetic canonical fixtures isolate timing logic. The full-cycle gate
// separately creates the required reviewed work through production operations.
const results=[];
const definitionVerifierSource=fs.readFileSync(import.meta.filename,'utf8'),definitionFixtureSource=fs.readFileSync(new URL('./test-fixtures.mjs',import.meta.url),'utf8');
// Archived prerequisite capabilities have an actual bounded validity interval.
// Replay their synthetic regression at a declared instant within that interval;
// preserve the original reports and exercise expiry separately in its owner.
const ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC='2026-10-05T10:59:30.000Z';
class ArchivedDeferredFixtureDate extends Date {constructor(...args){super(...(args.length?args:[ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC]));}static now(){return Date.parse(ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC);}}
function runtime(overrides={}){
 // Expose unchanged closure dependencies only to this verifier's explicit
 // consumer projection. Production source and the resolver body stay intact;
 // source overrides (including maintained mutants) remain the selected owner.
 const file='workflow-engine.js',source=overrides[file]??fs.readFileSync(file,'utf8'),anchor='function validatedEvidenceChainSet(project,{stage=29}={}){';assert.equal(source.split(anchor).length-1,1,'EVIDENCE_CHAIN_PROJECTION_SOURCE_ANCHOR_ORACLE');
 const expose='globalThis.__verifierRecordedMetrics=recordedTestExecutionMetrics;\n'+'globalThis.__verifierFailureTestTimingState=failureTestTimingState;\nglobalThis.__verifierEvidenceChainResolverDependencies=Object.freeze({requirementId,applicableTests,recordsForCurrentScope,resultRequirementId,testForResult,recordId,testDueState,recordValue,effectiveDetermination,evaluateEvidenceContract,evaluateEvidenceSufficiency,safe,EVIDENCE_CHAIN_RESULT_FAMILIES});\n';
 const sourceOverrides={...overrides,[file]:source.replace(anchor,expose+anchor)};
 return projectStoreRuntime({sourceOverrides,environment:testIrManifestedEnvironment(sourceOverrides),storageWorker:false});
}
function replayArchivedDeferredFixtureAtRecordedTime(r,prefix=null){const instant=prefix?.archivedFixtureClockUtc||ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC;assert.equal(new Date(instant).toISOString(),instant);r.runtime.Date=class extends Date {constructor(...args){super(...(args.length?args:[instant]));}static now(){return Date.parse(instant);}};}
function derivedDiagnosticPrefixInstant(seed){
 assert.equal(seed?.synthetic,true,'DERIVED_PREFIX_SYNTHETIC_CLOCK_ORACLE');
 const recorded=seed.project?.projectData?.history?.at(-1)?.createdAt;
 assert.equal(typeof recorded,'string','DERIVED_PREFIX_RECORDED_HISTORY_CLOCK_ORACLE');
 const millis=Date.parse(recorded);
 assert(Number.isFinite(millis)&&new Date(millis).toISOString()===recorded,'DERIVED_PREFIX_RECORDED_HISTORY_CLOCK_ORACLE');
 // Re-evaluate a saved synthetic snapshot immediately after its last recorded
 // transition. Wall-clock expiry still applies to an actual current project.
 return new Date(millis+1).toISOString();
}
// The tiny fixture below tests only retained-event attribution. It supplies an
// explicit already-qualified accepted-response dependency; the existing real
// deferred admission/worker journeys below independently exercise that input.
function recordedDeferredMetricControls(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,cases=[];
 const build=(native,result='SATISFIED')=>{
  const p=r.core.createBlankState('JOB-RECORDED-DEFERRED-'+(native?'NATIVE':'EXTERNAL'));e.ensureShape(p);
  const test=canonical(r,p,'tests',{TEST_TYPE:'DETERMINISTIC',STATUS:'ACTIVE'}),subject=canonical(r,p,'failureTests',{FIXTURE:'VERIFIED',STATUS:'ACTIVE'});
  const target={family:'tests',recordId:test.id,recordSha256:test.recordSha256},isolation={kind:native?'ISOLATED_WORKER_INPUT':'TEST_PROJECT_CLONE',identity:'SYNTHETIC-RECORDED-ISOLATION'},binding={family:'failureTests',subjectId:subject.id,subjectSha256:'1'.repeat(64),testId:test.id,operation:'EXECUTE_FAILURE_TEST',phase:'FAILURE_VALIDATION',stage:22,scope:{jobId:p.job.JOB_ID},targetIdentities:[target]};
  const report={schema:'closed-loop-deferred-execution-evidence/1',binding,phase:'FAILURE_VALIDATION',result,isolation,performer:'Synthetic retained report',observedResult:'Explicit controlled observation',evidenceLocation:'isolated.json',isolationEvidence:'Synthetic retained isolated report, no real external actor claim.'},text=JSON.stringify(report);
  const artifact=canonical(r,p,'artifacts',{FILENAME:'isolated.json',NOTES:JSON.stringify({rawResponseId:'RAW-EXECUTION'}),BYTE_SIZE:4,SHA256:'2'.repeat(64)});artifact.source='APPLICATION_BYTES_VERIFIED';e.refreshRecordHashes(artifact,'artifacts');
  const evidence=canonical(r,p,'evidenceRecords',native?{APPLICATION_EVIDENCE_KIND:'DEFERRED_NATIVE_EXECUTION',APPLICATION_EVIDENCE_CONTENT:text,SHA256:h.sha256Value(r.copy(report))}:{CONTENT:text,SHA256:h.sha256Text(text),ATTACHMENT_ID:artifact.id});
  evidence.source=native?'APPLICATION_TEST_RUNTIME':'AGENT';if(!native)Object.assign(evidence,{rawResponseId:'RAW-EXECUTION',sourceProposalId:'PROPOSAL-EXECUTION'});e.refreshRecordHashes(evidence,'evidenceRecords');
  const receipt=canonicalFixtureRecord({engine:e,schema:s},p,'regressionExecutions',r.copy({MUTATION_ID:subject.id,REG_ID:null,SUBJECT_SHA256:binding.subjectSha256,PHASE:'FAILURE_VALIDATION',RESULT:result,TARGET_IDENTITIES:[target],ISOLATION:isolation,EVIDENCE_ID:evidence.id}),{stage:22,relationships:{MUTATION_ID:subject.id,EVIDENCE_ID:evidence.id}});
  receipt.source=native?'APPLICATION_TEST_RUNTIME':'AGENT';receipt.evidenceRefs=[evidence.id];if(!native)Object.assign(receipt,{rawResponseId:'RAW-EXECUTION',sourceProposalId:'PROPOSAL-EXECUTION'});e.refreshRecordHashes(receipt,'regressionExecutions');
  if(native)e.addHistory(p,'DEFERRED_TEST_EXECUTED',{stage:22,operation:'EXECUTE_FAILURE_TEST',subjectId:subject.id,receiptId:receipt.id,result});
  else{p.projectData.acceptedChanges.push(r.copy({changeId:'CHANGE-EXECUTION',status:'COMMITTED',responseType:'DATA_PROPOSAL',jobId:p.job.JOB_ID,rawResponseId:'RAW-EXECUTION',proposalId:'PROPOSAL-EXECUTION',stage:22,operation:'EXECUTE_FAILURE_TEST',canonicalRecordIds:[receipt.id]}));p.projectData.responseProposals.push(r.copy({proposalId:'PROPOSAL-EXECUTION',canonicalRecords:{regressionExecutions:[r.copy(receipt)]},evidence:[r.copy(evidence)]}));}
  return {p,receipt,evidence,artifact,subject,test,accepted:{acceptedIds:native?[]:['RAW-EXECUTION'],scopeHash:'3'.repeat(64)}};
 };
 const project=(f,native)=>r.runtime.__verifierRecordedMetrics(f.p,r.copy(f.accepted))[native?'nativeTestExecutionsMetric':'externalTestExecutionsMetric'];
 const check=(name,f,native,expected)=>{let u;assert.doesNotThrow(()=>{u=name.endsWith('-missing-report-target-identities')?e.operationalMetrics(f.p)[native?'nativeTestExecutionsMetric':'externalTestExecutionsMetric']:project(f,native);},'RECORDED_DEFERRED_NO_THROW_ORACLE:'+name);assert.equal(u.disposition,'UNKNOWN','RECORDED_DEFERRED_TOTAL_ORACLE:'+name);assert.equal(u.value,null,'RECORDED_DEFERRED_TOTAL_VALUE_ORACLE:'+name);assert.equal(u.denominator,null);assert.equal(u.recordedValue,expected,'RECORDED_DEFERRED_SUBSET_ORACLE:'+name);assert.equal(u.numerator,expected);assert.equal(u.includedIds.length,expected);assert.equal(new Set(u.includedIds).size,expected);assert(u.unknownIds.every(row=>!u.includedIds.includes(row.id)));assert.equal(u.recordedUnit,'UNIQUE_APPLICATION_RESULT_OR_RECEIPT_ID');assert(/^[a-f0-9]{64}$/.test(u.scopeHash));cases.push({caseId:name,recordedValue:expected,totalValue:null,disposition:'UNKNOWN',passed:true});return u;};
 for(const native of [true,false]){
  const label=native?'native':'external',f=build(native),control=check(label+'-retained-bound-receipt',f,native,1),snapshot=JSON.stringify(f.p);
  check(label+'-repeat-read-same-identity',f,native,1);assert.equal(JSON.stringify(f.p),snapshot,'RECORDED_DEFERRED_READ_ONLY_ORACLE');
  check(label+'-observed-violation-is-execution',build(native,'VIOLATED'),native,1);
  if(!native)check('external-observed-undetermined-is-reported-execution',build(false,'UNDETERMINED'),false,1);
  const edits=[['missing-evidence',x=>x.p.projectData.evidenceRecords=[]],['duplicate-evidence',x=>x.p.projectData.evidenceRecords.push(r.copy(x.evidence))],['missing-test',x=>x.p.projectData.tests=[]],['missing-subject',x=>x.p.projectData.failureTests=[]],['duplicate-receipt',x=>x.p.projectData.regressionExecutions.push(r.copy(x.receipt))],['changed-record-hash',x=>x.receipt.fields.RESULT='VIOLATED'],['wrong-report-target',x=>{const field=native?'APPLICATION_EVIDENCE_CONTENT':'CONTENT',q=JSON.parse(x.evidence.fields[field]);q.binding.subjectId='MISSING';x.evidence.fields[field]=x.evidence[field]=JSON.stringify(q);x.evidence.fields.SHA256=x.evidence.SHA256=native?h.sha256Value(r.copy(q)):h.sha256Text(JSON.stringify(q));e.refreshRecordHashes(x.evidence,'evidenceRecords');}],['missing-report-target-identities',x=>{const field=native?'APPLICATION_EVIDENCE_CONTENT':'CONTENT',q=JSON.parse(x.evidence.fields[field]);delete q.binding.targetIdentities;x.evidence.fields[field]=x.evidence[field]=JSON.stringify(q);x.evidence.fields.SHA256=x.evidence.SHA256=native?h.sha256Value(r.copy(q)):h.sha256Text(JSON.stringify(q));e.refreshRecordHashes(x.evidence,'evidenceRecords');}],['wrong-evidence-owner',x=>{x.evidence.source=native?'AGENT':'APPLICATION_TEST_RUNTIME';e.refreshRecordHashes(x.evidence,'evidenceRecords');}],['malformed-isolation',x=>{x.receipt.fields.ISOLATION.extra=true;e.refreshRecordHashes(x.receipt,'regressionExecutions');}]];
  if(native)edits.push(['wrong-evidence-kind',x=>{x.evidence.fields.APPLICATION_EVIDENCE_KIND=x.evidence.APPLICATION_EVIDENCE_KIND='UNSUPPORTED';e.refreshRecordHashes(x.evidence,'evidenceRecords');}],['missing-execution-event',x=>x.p.projectData.history=[]],['duplicate-execution-event',x=>x.p.projectData.history.push(r.copy(x.p.projectData.history.at(-1)))],['wrong-execution-subject',x=>x.p.projectData.history.at(-1).subjectId='OTHER']);
  else edits.push(['unaccepted-source',x=>x.accepted.acceptedIds=[]],['missing-accepted-change',x=>x.p.projectData.acceptedChanges=[]],['wrong-accepted-operation',x=>x.p.projectData.acceptedChanges[0].operation='COMPLETE'],['missing-accepted-record-member',x=>x.p.projectData.acceptedChanges[0].canonicalRecordIds=[]],['missing-proposal',x=>x.p.projectData.responseProposals=[]],['changed-accepted-snapshot',x=>x.p.projectData.responseProposals[0].canonicalRecords.regressionExecutions[0].fields.RESULT='VIOLATED'],['missing-attachment',x=>x.p.projectData.artifacts=[]],['changed-attachment-hash',x=>x.artifact.fields.BYTE_SIZE=5],['wrong-attachment-source',x=>{x.artifact.source='AGENT';e.refreshRecordHashes(x.artifact,'artifacts');}],['wrong-attachment-raw',x=>{x.artifact.fields.NOTES=x.artifact.NOTES=JSON.stringify({rawResponseId:'OTHER'});e.refreshRecordHashes(x.artifact,'artifacts');}]);
  for(const [name,edit]of edits){const x=build(native);edit(x);check(label+'-'+name,x,native,0);}
  const changed=build(native);changed.test.fields.TEST_PROCEDURE='Changed current definition';e.refreshRecordHashes(changed.test,'tests');check(label+'-historical-report-not-current-validity',changed,native,1);
  for(const [kind,change]of (native?[['event-subject',(x,v)=>{x.p.projectData.history.at(-1).subjectId=v;}]]:[['canonical-snapshot',(x,v)=>{x.p.projectData.responseProposals[0].canonicalRecords.regressionExecutions[0].fields.RESULT=v;}],['attachment-source',(x,v)=>{x.artifact.fields.NOTES=x.artifact.NOTES=JSON.stringify({rawResponseId:v});e.refreshRecordHashes(x.artifact,'artifacts');}]])){
   const first=build(native),second=build(native);second.p=r.copy(first.p);second.receipt=second.p.projectData.regressionExecutions[0];second.evidence=second.p.projectData.evidenceRecords[0];second.artifact=second.p.projectData.artifacts[0];change(first,'WRONG-A');change(second,'WRONG-B');const a=project(first,native),b=project(second,native);assert.equal(a.recordedValue,0);assert.equal(b.recordedValue,0);assert.notEqual(a.scopeHash,b.scopeHash,'RECORDED_DEFERRED_SCOPE_INPUT_ORACLE:'+kind);cases.push({caseId:label+'-unknown-'+kind+'-scope-sensitive',recordedValue:0,totalValue:null,disposition:'UNKNOWN',passed:true});
  }
  check(label+'-restored-control',f,native,1);assert.equal(project(f,native).scopeHash,control.scopeHash);
 }
 return {case:'RECORDED_DEFERRED_EXECUTION_METRICS',cases,synthetic:true,actualExternalActor:false,actualBrowser:false,fullClauseProof:false,boundary:'Retained-event reducer with explicit already-qualified accepted-response dependency; no native dispatch, admission, byte-custody or complete attempt history claim.'};
}
function recordedDeferredMetricFaultControls(){
 const original=fs.readFileSync('workflow-engine.js','utf8'),faults=[];
 for(const [caseId,before,after,oracle]of [
  ['wrong-native-event-subject-accepted',"event.subjectId!==checked.subjectId||",'', 'RECORDED_DEFERRED_SUBSET_ORACLE:native-wrong-execution-subject'],
  ['unaccepted-external-source-included',"if(!accepted.has(record.rawResponseId)||claims.length!==1||claims[0].stage!==record.stage||claims[0].operation!==checked.operation)","if(claims.length!==1||claims[0].stage!==record.stage||claims[0].operation!==checked.operation)",'RECORDED_DEFERRED_SUBSET_ORACLE:external-unaccepted-source'],
  ['changed-canonical-snapshot-included',"!same(snapshot[0].fields,record.fields)||",'', 'RECORDED_DEFERRED_SUBSET_ORACLE:external-changed-accepted-snapshot'],
  ['malformed-retained-report-crashes',"!Array.isArray(report.binding.targetIdentities)||",'', 'RECORDED_DEFERRED_NO_THROW_ORACLE:native-missing-report-target-identities'],
  ['unknown-total-became-number',"value:null,disposition:'UNKNOWN',recordedValue:includedIds.length","value:includedIds.length,disposition:'UNKNOWN',recordedValue:includedIds.length",'RECORDED_DEFERRED_TOTAL_VALUE_ORACLE:native-retained-bound-receipt']
 ]){
  assert.equal(original.split(before).length-1,1,'RECORDED_DEFERRED_MUTATION_ANCHOR_ORACLE:'+caseId);let caught;
  try{recordedDeferredMetricControls(runtime({'workflow-engine.js':original.replace(before,after)}));}catch(error){caught=error;}
  assert.equal(caught?.code,'ERR_ASSERTION','RECORDED_DEFERRED_MUTATION_MUST_BE_ASSERTION:'+caseId);assert(caught.message.includes(oracle),'RECORDED_DEFERRED_MUTATION_INTENDED_FAILURE:'+caseId+':'+caught?.message);faults.push({caseId,oracle,detected:true});
 }
 assert.equal(fs.readFileSync('workflow-engine.js','utf8'),original);return {case:'RECORDED_DEFERRED_EXECUTION_METRIC_FAULTS',faults,sourceRestored:true};
}
function assertActualDeferredMetric(project,e,receipt,native){
 const u=e.operationalMetrics(project)[native?'nativeTestExecutionsMetric':'externalTestExecutionsMetric'],id='regressionExecutions:'+receipt.id;
 assert.equal(u.value,null,'ACTUAL_DEFERRED_METRIC_UNKNOWN_TOTAL_ORACLE');assert.equal(u.disposition,'UNKNOWN');assert.equal(u.includedIds.filter(value=>value===id).length,1,'ACTUAL_DEFERRED_METRIC_RECORDED_RECEIPT_ORACLE');
 return {receiptId:receipt.id,recordedIdentityOnce:true,totalValue:null,disposition:'UNKNOWN',currentValidity:'NOT_REEVALUATED'};
}

function scalarCases(r){
 const s=r.runtime.closedLoopWorkflowSchema,e=r.engine,p=r.core.createBlankState('JOB-TIMING-SCALARS');e.ensureShape(p);
 const fields=recordProposal(s,'tests').fields,cases=[];
 const check=(name,changes,expectedValid)=>{const declaration={...fields,...changes},actual=e.testDueState(p,{fields:declaration},s.STAGE_COUNT);cases.push({name,expectedValid,actualValid:actual.valid,dueNow:actual.dueNow,reasons:[...actual.reasons]});assert.equal(actual.valid,expectedValid,'TIMING_SCALAR_ORACLE: '+name);if(!expectedValid)assert.equal(actual.dueNow,false,'TIMING_SCALAR_ORACLE: malformed timing authorized execution.');};
 check('valid integer declaration',{},true);
 for(const field of ['EARLIEST_EXECUTABLE_STAGE','REQUIRED_BY_STAGE'])for(const [label,value] of [['numeric string','12'],['boolean',true],['array',[12]],['null',null],['missing',undefined],['fraction',12.5],['zero',0],['negative',-1],['beyond final stage',s.STAGE_COUNT+1]])check(field+': '+label,{[field]:value},false);
 for(const field of ['PER_RUN_REQUIRED','FINAL_PRODUCT_REQUIRED','DELIVERY_REQUIRED'])for(const [label,value] of [['string','true'],['number',1],['array',[]],['null',null],['missing',undefined]])check(field+': '+label,{[field]:value},false);
 check('deadline precedes earliest',{EARLIEST_EXECUTABLE_STAGE:13,REQUIRED_BY_STAGE:12},false);
 check('first stage non-run boundary',{EARLIEST_EXECUTABLE_STAGE:1,REQUIRED_BY_STAGE:1,PER_RUN_REQUIRED:false},true);
 check('per-run before run creation',{EARLIEST_EXECUTABLE_STAGE:1,REQUIRED_BY_STAGE:1},false);
 check('final stage boundary',{EARLIEST_EXECUTABLE_STAGE:s.STAGE_COUNT,REQUIRED_BY_STAGE:s.STAGE_COUNT},true);
 for(const phase of s.VERIFICATION_PHASE_VALUES){const perRun=phase==='PREPRODUCT_ITERATION',finalProduct=phase.startsWith('FINAL_');check('declared phase '+phase,{VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:s.STAGE_COUNT,REQUIRED_BY_STAGE:s.STAGE_COUNT,PER_RUN_REQUIRED:perRun,FINAL_PRODUCT_REQUIRED:finalProduct,DELIVERY_REQUIRED:!perRun&&!finalProduct},true);}
 results.push({case:'TIMING_SCALAR_CONTRACT',cases});
}
function conditions(r){
 const s=r.runtime.closedLoopWorkflowSchema,valid=[{type:'PHASE_TARGET'},{type:'CURRENT_RECORD',family:'requirements',recordId:'REQ-CANONICAL'},{type:'VERIFIED_ARTIFACT_BYTES',artifactId:'ART-CANONICAL'}];
 for(const type of ['ALL_OF','ANY_OF','AT_LEAST_K'])valid.push({type,...(type==='AT_LEAST_K'?{k:1}:{}),children:[{type:'PHASE_TARGET'}]});
 for(const condition of valid)assert.equal(s.validateTargetAvailabilityCondition(r.copy(condition)).valid,true,'CONDITION_GRAMMAR_ORACLE: declared form rejected.');
 const invalid=[{__UNREGISTERED_TARGET_CONDITION__:true},{phaseTarget:true},{currentCandidate:true},{type:'PHASE_TARGET',extra:true},{type:'phase_target'},{type:'CURRENT_RECORD',family:'unregistered',recordId:'X'},{type:'CURRENT_RECORD',family:'requirements',recordId:1},{type:'VERIFIED_ARTIFACT_BYTES',artifactId:{recordId:'X'}},{type:'ALL_OF',children:[]},{type:'ANY_OF',children:['PHASE_TARGET']},{type:'AT_LEAST_K',k:'1',children:[{type:'PHASE_TARGET'}]},{type:'AT_LEAST_K',k:2,children:[{type:'PHASE_TARGET'}]}];
 for(const condition of invalid)assert.equal(s.validateTargetAvailabilityCondition(r.copy(condition)).valid,false,'CONDITION_GRAMMAR_ORACLE: unregistered or coerced condition accepted: '+JSON.stringify(condition));
 const cycle={type:'ALL_OF',children:[]};cycle.children.push(cycle);assert.equal(s.validateTargetAvailabilityCondition(cycle).valid,false);
 results.push({case:'CLOSED_TARGET_CONDITION',accepted:valid,rejected:invalid,cycleRejected:true});
}
function canonical(r,p,family,fields,scope={}){return canonicalFixtureRecord({engine:r.engine,schema:r.runtime.closedLoopWorkflowSchema},p,family,fields,{scope});}
async function availability(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,p=r.core.createBlankState('JOB-TIMING-TARGETS');e.ensureShape(p);const timing={...recordProposal(s,'tests').fields,PER_RUN_REQUIRED:false};
 const req=canonical(r,p,'requirements',{STATUS:'ACTIVE'}),id=e.recordId(req,'requirements'),present={type:'CURRENT_RECORD',family:'requirements',recordId:id},absent={type:'CURRENT_RECORD',family:'requirements',recordId:'REQ-UNRESOLVED'};
 assert.equal(e.evaluateTargetAvailabilityCondition(p,r.copy(present),timing),'TRUE');assert.equal(e.evaluateTargetAvailabilityCondition(p,r.copy(absent),timing),'UNKNOWN');
 req.active=false;e.refreshRecordHashes(req,'requirements');assert.equal(e.evaluateTargetAvailabilityCondition(p,r.copy(present),timing),'FALSE');req.active=true;e.refreshRecordHashes(req,'requirements');
 const wrong=r.engine.clone(p),wrongReq=wrong.projectData.requirements[0];wrongReq.scope.inputVersion='FOREIGN';e.refreshRecordHashes(wrongReq,'requirements');assert.equal(e.evaluateTargetAvailabilityCondition(wrong,r.copy(present),timing),'FALSE');
 const falseRecord=canonical(r,p,'requirements',{STATUS:'RETIRED'}),no={type:'CURRENT_RECORD',family:'requirements',recordId:falseRecord.id};
 const truthCases=[['ALL_OF',[present,absent],'UNKNOWN'],['ALL_OF',[no,absent],'FALSE'],['ANY_OF',[present,absent],'TRUE'],['ANY_OF',[no,absent],'UNKNOWN'],['AT_LEAST_K',[present,no,absent],'UNKNOWN',2],['AT_LEAST_K',[present,no,no],'FALSE',2],['AT_LEAST_K',[present,present,absent],'TRUE',2]];
 for(const [type,children,expected,k] of truthCases)assert.equal(e.evaluateTargetAvailabilityCondition(p,r.copy({type,children,...(k?{k}:{})}),timing),expected,'THREE_VALUED_CONDITION_ORACLE');
 const raw=new Blob(['bounded exact bytes']),digest=await h.sha256Bytes(raw),artifactId=e.allocateId(p,'artifacts',r.copy({payload:{purpose:'TIMING_BYTES'}}));
 e.registerArtifactBytes(p,r.copy({stage:1,artifactId,filename:'timing.txt',mediaType:'text/plain',byteSize:raw.size,sha256:digest}));
 const byteCondition=r.copy({type:'VERIFIED_ARTIFACT_BYTES',artifactId});assert.equal(e.evaluateTargetAvailabilityCondition(p,byteCondition,timing),'UNKNOWN','CUSTODY_ORACLE: metadata alone proved bytes.');
 await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob:raw,filename:'timing.txt',mediaType:'text/plain'});
 assert.equal(e.evaluateTargetAvailabilityCondition(p,byteCondition,timing),'TRUE','CUSTODY_ORACLE: actual persisted verified bytes were unavailable.');
 const captured=await captureArtifactFixture(r.store,p.job.JOB_ID),isolated=runtime();
 assert.equal(isolated.engine.evaluateTargetAvailabilityCondition(isolated.copy(p),isolated.copy(byteCondition),timing),'UNKNOWN','FIXTURE_CUSTODY_ORACLE: metadata crossed a runtime boundary as byte proof.');
 await restoreArtifactFixture(isolated.store,captured);
 assert.equal(isolated.engine.evaluateTargetAvailabilityCondition(isolated.copy(p),isolated.copy(byteCondition),timing),'TRUE','FIXTURE_CUSTODY_ORACLE: exact captured bytes did not restore availability.');
 await assert.rejects(()=>restoreArtifactFixture(runtime().store,captured.map(row=>({...row,bytesBase64:Buffer.from('wrong bytes').toString('base64')}))),/captured byte identity/,'FIXTURE_CUSTODY_ORACLE: corrupted fixture bytes were accepted.');
 const stored=storedArtifactBody(r,artifactId);stored.blob=new Blob(['corrupted']);await r.store.getArtifact(artifactId);assert.equal(e.evaluateTargetAvailabilityCondition(p,byteCondition,timing),'UNKNOWN','CUSTODY_ORACLE: corrupted bytes retained readiness.');
 stored.blob=raw;await r.store.getArtifact(artifactId);assert.equal(e.evaluateTargetAvailabilityCondition(p,byteCondition,timing),'TRUE');await r.store.deleteArtifact(artifactId,p.job.JOB_ID);assert.equal(e.evaluateTargetAvailabilityCondition(p,byteCondition,timing),'UNKNOWN');
 const pointers=r.engine.clone(p);Object.assign(pointers.job,{CURRENT_ITERATION:'GHOST-ITERATION',CURRENT_CANDIDATE_ID:'GHOST-CANDIDATE',CURRENT_PRODUCT_ID:'GHOST-PRODUCT',CURRENT_PRODUCT_VERSION:'GHOST-VERSION',CURRENT_DELIVERY_CANDIDATE_SET_ID:'GHOST-SET',CURRENT_RELEASE_ID:'GHOST-RELEASE',CURRENT_HASH_REVIEW_ID:'GHOST-REVIEW',CURRENT_EVIDENCE_CHAIN_VERSION:'GHOST-CHAIN'});
 for(const phase of s.VERIFICATION_PHASE_VALUES)assert.notEqual(e.verificationPhaseTargetAvailability(pointers,phase,{PER_RUN_REQUIRED:true}),'TRUE','PHASE_TARGET_ORACLE: bare pointers authorized '+phase);
 const declaration={...timing,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}};
 assert.equal(e.testDueState(p,{fields:r.copy(declaration)},12,{subjectFamily:'requirements',subjectId:id}).dueNow,true,'NON_RUN_TIMING_ORACLE: an earlier canonical subject required a future run.');
 const blocked=e.testDueState(p,{fields:r.copy({...declaration,TARGET_AVAILABILITY_CONDITION:absent})},12,{subjectFamily:'requirements',subjectId:id});assert.equal(blocked.dueNow,false);assert.equal(blocked.blocking,true,'DUE_BLOCKER_ORACLE: unknown required condition was silently skipped.');
 results.push({case:'TARGET_AVAILABILITY_BEHAVIOR',threeValuedCases:truthCases,phasesRejectBarePointers:[...s.VERIFICATION_PHASE_VALUES],byteStates:['UNKNOWN','TRUE','UNKNOWN','TRUE','UNKNOWN'],deadlineBlocker:blocked});
}
async function completedPhaseTargets(r,path){
 const saved=JSON.parse(fs.readFileSync(path,'utf8')),p=r.copy(saved.project),e=r.engine,s=r.runtime.closedLoopWorkflowSchema;
 await restoreArtifactFixture(r.store,saved.artifacts);
 const phases=s.VERIFICATION_PHASE_VALUES.map(phase=>({phase,expected:'TRUE',actual:e.verificationPhaseTargetAvailability(p,phase,r.copy({PER_RUN_REQUIRED:phase==='PREPRODUCT_ITERATION'}))}));
 results.push({case:'COMPLETE_CANONICAL_PHASE_TARGETS',fixtureSourceHashes:saved.sourceHashes,phases});
 assert(phases.every(row=>row.actual===row.expected),'PHASE_TARGET_IDENTITY_ORACLE: '+JSON.stringify(phases));
}
function regressionIterationBoundary(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,p=r.core.createBlankState('JOB-RETAINED-REGRESSION-TARGET');e.ensureShape(p);
 const create=(family,fields,options={})=>canonicalFixtureRecord({engine:e,schema:s},p,family,fields,options);
 const first=s.RECORD_SCHEMAS.iterations.stage,definitionStage=s.RECORD_SCHEMAS.regressions.stage;
 const candidate=create('candidateFreezes',{STATUS:'FROZEN'}),iteration=create('iterations',{CANDIDATE_ID:candidate.id,STATUS:'FROZEN',PURPOSE:'INITIAL'},{scope:{candidateId:candidate.id}});
 Object.assign(p.job,{CURRENT_CANDIDATE_ID:candidate.id,CURRENT_ITERATION:iteration.id});
 create('runs',{ITERATION_ID:iteration.id,CANDIDATE_ID:candidate.id,EXECUTION_STATUS:'COMPLETED'},{stage:first+1,scope:{iterationId:iteration.id,candidateId:candidate.id}});
 const regression=create('regressions',{...recordProposal(s,'regressions').fields,ACTIVE_RETIRED_STATE:'ACTIVE'});
 const required=()=>e.regressionExecutionSelection(p,definitionStage,{executableOnly:true});
 assert.equal(required().blockers.length,0,'RETAINED_REGRESSION_SCOPE_ORACLE: original target unavailable.');
 assert(required().tests.some(row=>row.id===regression.id),'RETAINED_REGRESSION_SCOPE_ORACLE: required regression disappeared.');
 const before=JSON.stringify(iteration),boundaryCases=[];
 // Corrected and unchanged confirmation iterations are distinct registered
 // EXECUTE_RUN stages after the regression-definition owner.
 const laterStages=Object.values(s.STAGE_OPERATION_REGISTRY).filter(row=>row.operation==='EXECUTE_RUN'&&row.stage>definitionStage).map(row=>row.stage);
 assert(laterStages.length,'The workflow must expose later iteration boundaries.');
 for(const stage of laterStages){
  const later=create('iterations',{CANDIDATE_ID:candidate.id,STATUS:'FROZEN',PURPOSE:'UNCHANGED_CONFIRMATION',PREVIOUS_ITERATION_ID:iteration.id},{stage,scope:{iterationId:null,candidateId:candidate.id}});p.job.CURRENT_ITERATION=later.id;
  assert.equal(required().blockers.length,0,'RETAINED_REGRESSION_SCOPE_ORACLE: starting a later empty iteration invalidated earlier required proof.');
  assert(required().tests.some(row=>row.id===regression.id),'RETAINED_REGRESSION_SCOPE_ORACLE: later iteration hid the earlier requirement.');
  assert.equal(e.regressionExecutionSelection(p,stage,{iterationId:later.id,perRunOnly:true}).blockers.length,1,'NEW_ITERATION_PROOF_ORACLE: prior runs satisfied an empty new iteration.');
  boundaryCases.push({stage,earlierDefinitionStage:definitionStage,priorRequirementPreserved:true,newIterationStillRequiresProof:true});
 }
 assert.equal(JSON.stringify(iteration),before,'RETAINED_REGRESSION_SCOPE_ORACLE: selection mutated retained state.');
 iteration.active=false;e.refreshRecordHashes(iteration,'iterations');const invalidatedSelection=required();assert(!invalidatedSelection.tests.some(row=>row.id===regression.id),'RETAINED_REGRESSION_SCOPE_ORACLE: invalidated original target remained executable.');assert(!e.records(p,'iterations').some(row=>Number(row.stage)===first),'INITIAL_ANALYSIS_AUTHORITY_ORACLE: an inactive original iteration retained initial-analysis authority.');
 results.push({case:'RETAINED_REGRESSION_ITERATION_BOUNDARIES',boundaryCases,invalidatedTargetRejected:true,invalidatedTargetDisposition:invalidatedSelection.blockers.some(row=>row.id===regression.id)?'EXPLICIT_BLOCKER':'NO_ACTIVE_INITIAL_ANALYSIS_SUBJECT',stageCompletionNotClaimed:true});
}
function regressionTimingConsumers(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,p=r.core.createBlankState('JOB-DEFERRED-REGRESSION');e.ensureShape(p);p.activeStage=18;
 const reg=canonical(r,p,'regressions',{...recordProposal(s,'regressions').fields,VERIFICATION_PHASE:'FINAL_PRODUCT_ADVERSARIAL',EARLIEST_EXECUTABLE_STAGE:24,REQUIRED_BY_STAGE:24,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false,ACTIVE_RETIRED_STATE:'ACTIVE'});
 const before=JSON.stringify(reg),metrics=e.coverageMetrics(p);
 assert.equal(metrics.regressionSuccess,1,'DEFERRED_REGRESSION_TIMING_ORACLE: future product regression blocked preproduct convergence.');
 assert.equal(JSON.stringify(p.projectData.regressions[0]),before,'DEFERRED_REGRESSION_TIMING_ORACLE: scheduling changed the retained future definition.');
 const cases=[];
 for(const phase of s.VERIFICATION_PHASE_VALUES){
  const q=r.core.createBlankState('JOB-FUTURE-'+phase);e.ensureShape(q);q.activeStage=18;
  const fields={...recordProposal(s,'regressions').fields,VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:s.STAGE_COUNT,REQUIRED_BY_STAGE:s.STAGE_COUNT,PER_RUN_REQUIRED:phase==='PREPRODUCT_ITERATION',FINAL_PRODUCT_REQUIRED:phase.startsWith('FINAL_'),DELIVERY_REQUIRED:phase!=='PREPRODUCT_ITERATION'&&!phase.startsWith('FINAL_'),ACTIVE_RETIRED_STATE:'ACTIVE'};
  const subject=canonical(r,q,'regressions',fields),digest=JSON.stringify(subject);
  for(const stage of [1,18,19]){q.activeStage=stage;assert.equal(e.coverageMetrics(q).regressionSuccess,1,'DEFERRED_REGRESSION_TIMING_ORACLE: '+phase+' blocked earlier stage '+stage);}
  assert.equal(JSON.stringify(q.projectData.regressions[0]),digest,'DEFERRED_REGRESSION_TIMING_ORACLE: scheduling erased or altered a future definition.');
  const due=e.regressionExecutionSelection(q,s.STAGE_COUNT);
  assert.equal(due.blockers.length,1,'REGRESSION_DEADLINE_ORACLE: unknown target was skipped at '+phase+' deadline.');
  assert.equal(due.tests.length,0,'REGRESSION_DEADLINE_ORACLE: unavailable target was executable.');
  cases.push({phase,earlierStages:[1,18,19],deadline:s.STAGE_COUNT,targetUnknownBlocks:true,registryPreserved:true});
 }
 const invalid=r.copy(p);invalid.projectData.regressions[0].fields.REQUIRED_BY_STAGE='24';
 assert.equal(e.coverageMetrics(invalid).regressionSuccess,0,'REGRESSION_DEADLINE_ORACLE: invalid schedule was silently excluded.');
 results.push({case:'REGRESSION_PHASE_BOUNDARIES',cases});
 results.push({case:'DEFERRED_REGRESSION_CONVERGENCE',stage:18,requiredBy:24,registryPreserved:true,regressionSuccess:metrics.regressionSuccess});
}
function failureTimingConsumers(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,p=r.core.createBlankState('JOB-FAILURE-TIMING-BOUNDARIES');e.ensureShape(p);
 Object.assign(p.job,{CURRENT_REQUIREMENTS_VERSION:'REQ-v1',CURRENT_TEST_SUITE_VERSION:'TEST-v1'});
 const req=canonical(r,p,'requirements',{...recordProposal(s,'requirements').fields,STATUS:'ACTIVE'}),reqId=e.recordId(req,'requirements');
 canonical(r,p,'failureTests',{...recordProposal(s,'failureTests').fields,REQ_ID:reqId,VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:8,REQUIRED_BY_STAGE:10,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}});
 // Sections16.1/32.4 distinguish executable readiness, deadline due state,
 // and unavailable targets. These literal outcomes cover the unchanged private
 // failure-test timing owner through the verifier-only source projection.
 const timingCases=[
  ['before-earliest',7,8,10,'TRUE',true,false,false,false],
  ['ready-before-deadline',8,8,10,'TRUE',true,true,false,false],
  ['ready-at-deadline',10,8,10,'TRUE',true,true,true,false],
  ['unknown-future',8,8,10,'UNKNOWN',true,false,false,false],
  ['unknown-at-deadline',10,8,10,'UNKNOWN',true,false,false,true],
  ['unavailable-future',8,8,10,'FALSE',true,false,false,false],
  ['unavailable-at-deadline',10,8,10,'FALSE',true,false,false,true],
  ['deadline-before-earliest',8,8,7,'UNKNOWN',false,false,false,false]
 ],timingObservations=[];
 for(const [name,selectedStage,earliest,requiredBy,targetAvailability,valid,executableNow,dueNow,blocking]of timingCases){
  const q=r.copy(p),row=q.projectData.failureTests[0],requirement=q.projectData.requirements[0];
  const condition={type:'CURRENT_RECORD',family:'requirements',recordId:targetAvailability==='UNKNOWN'&&valid?'REQ-TIMING-UNRESOLVED':reqId};
  if(targetAvailability==='FALSE'){requirement.active=false;e.refreshRecordHashes(requirement,'requirements');}
  const values={EARLIEST_EXECUTABLE_STAGE:earliest,REQUIRED_BY_STAGE:requiredBy,TARGET_AVAILABILITY_CONDITION:condition};Object.assign(row.fields,r.copy(values));Object.assign(row,r.copy(values));e.refreshRecordHashes(row,'failureTests');
  const beforeTiming=JSON.stringify(q),actual=r.runtime.__verifierFailureTestTimingState(q,row,selectedStage);
  const observed={valid:actual.valid,executableNow:actual.executableNow,dueNow:actual.dueNow,blocking:actual.blocking,targetAvailability:actual.targetAvailability};
  assert.deepEqual(observed,{valid,executableNow,dueNow,blocking,targetAvailability},'FAILURE_TEST_TIMING_BOUNDARY_ORACLE: '+name);
  assert.equal(actual.deferred,true,'FAILURE_TEST_TIMING_BOUNDARY_ORACLE: declared timing lost its deferred contract.');
  assert.equal(JSON.stringify(q),beforeTiming,'FAILURE_TEST_TIMING_BOUNDARY_ORACLE: timing inspection changed retained state.');
  timingObservations.push({name,selectedStage,earliest,requiredBy,observed,definitionAndProjectUnchanged:true});
 }
 results.push({case:'FAILURE_TEST_TIMING_BOUNDARIES',boundary:'Unchanged private timing calculation on isolated synthetic canonical copies; no execution, admission, persistence or visible-UI proof.',cases:timingObservations});

}
async function deferredExecutionRouting(r){
 // Reuse the existing actually admitted synthetic definition and all retained
 // support/bytes. A bare seeded EXECUTION_TEST_ID is not compatibility proof.
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,{p,subject,stage}=await deferredDefinitionRestorationFixture(r,{family:'failureTests'});
 const before=JSON.stringify(subject),action=e.operationalNextAction(p,stage);
 assert.equal(action.operation,'EXECUTE_FAILURE_TEST','DEFERRED_EXECUTION_ROUTE_ORACLE: the due failure fixture has no current-stage execution or correction action.');
 assert.equal(JSON.stringify(e.records(p,'failureTests').find(row=>row.id===subject.id)),before,'DEFERRED_EXECUTION_ROUTE_ORACLE: selecting execution altered the retained definition.');
 const contract=s.operationContract(stage,action.operation);assert(contract,'DEFERRED_EXECUTION_ROUTE_ORACLE: next action has no registered current-stage contract.');
 assert.deepEqual(Array.from(contract.agentWritableCollections),['regressionExecutions'],'DEFERRED_EXECUTION_ROUTE_ORACLE: a later execution can rewrite definitions or unrelated work.');
 results.push({case:'DEFERRED_EXECUTION_ROUTE',stage,operation:action.operation,definitionPreserved:true});
 const invalid=e.clone(p),missing=e.records(invalid,'failureTests').find(row=>row.id===subject.id);delete missing.fields.EXECUTION_COMPATIBILITY;delete missing.EXECUTION_COMPATIBILITY;e.refreshRecordHashes(missing,'failureTests');
 const missingBefore=JSON.stringify(missing),rejected=e.operationalNextAction(invalid,stage);
 assert.equal(rejected.actionType,'BLOCKED','DEFERRED_EXECUTION_COMPATIBILITY_ORACLE: missing compatibility did not block execution.');
 assert.equal(rejected.operation,null,'DEFERRED_EXECUTION_COMPATIBILITY_ORACLE: missing compatibility authorized execution.');
 assert.equal(rejected.correctionTarget?.family,'failureTests');assert.equal(rejected.correctionTarget?.recordId,subject.id);assert.equal(rejected.correctionTarget?.stage,7);
 const compatibilityIssues=e.deferredDefinitionCompatibilityState(invalid,missing,'failureTests').issues;
 assert(compatibilityIssues.some(row=>row.code==='INVALID_DEFERRED_DEFINITION_COMPATIBILITY'&&row.path==='/'),'DEFERRED_EXECUTION_COMPATIBILITY_ORACLE: intended missing-object failure not observed.');
 assert.equal(JSON.stringify(missing),missingBefore,'DEFERRED_EXECUTION_COMPATIBILITY_ORACLE: blocked route changed retained work.');
 results.push({case:'DEFERRED_EXECUTION_COMPATIBILITY_MISSING',issueCode:'INVALID_DEFERRED_DEFINITION_COMPATIBILITY',blocked:true,executionOffered:false,correctionStage:7,definitionPreserved:true,synthetic:true,priorAdmissionReused:true,admissionExecutedByThisCheck:false});
}

// Actual file/operator owners under the explicitly synthetic transaction
// adapter. Prior canonical records are bounded prerequisites, not a claim that
// an external actor or the preceding workflow stages completed.
function bindDefinitionCompatibilityCorrectionButton(r,p){
 bindAcceptanceUi(r,p,null);const source=fs.readFileSync('app-core.js','utf8'),marker="bindAction('#prepare-semantic-author-correction',async()=>{",start=source.indexOf(marker),end=source.indexOf("});bindAction('#refine-accepted-response'",start);assert(start>=0&&end>start,'DEFINITION_COMPATIBILITY_ACTUAL_CORRECTION_BUTTON_OWNER_ORACLE');vm.runInContext('globalThis.prepareBoundDefinitionCorrection=async()=>{'+source.slice(start+marker.length,end)+'};',r.runtime,{filename:'app-core.js:actual-bound-definition-correction-button'});
}
async function reserveDefinitionCompatibilityPacket(r,p,stage,operation,{correctionReviewStage=null}={}){
 const previous=await r.store.readProject(p.job.JOB_ID);
 let saved=await r.store.writeProject(p,{expectedProjectRevision:previous?.revision||0,...(previous?{expectedStateSha256:previous.projectSha256}:{createOnly:true}),incrementRevision:!previous});
 let reserved;
 if(correctionReviewStage!==null){assert.equal(saved.activeStage,correctionReviewStage,'DEFINITION_COMPATIBILITY_SELECTED_CORRECTION_STAGE_ORACLE');bindDefinitionCompatibilityCorrectionButton(r,saved);try{await r.runtime.prepareBoundDefinitionCorrection();}catch(error){if(error.code!=='MUTATION_REVIEW_SHOWN'||!r.runtime.replacementReview)throw error;await r.runtime.confirm();}saved=await r.store.readProject(p.job.JOB_ID);reserved=saved.projectData.generatedPrompts.at(-1);assert(reserved.contextManifest.deferredDefinitionCorrectionTarget,'DEFINITION_COMPATIBILITY_BOUND_CORRECTION_PROMPT_ORACLE');}
 else{const draft=r.copy(saved);draft.activeStage=stage;reserved=r.prompts.reserveAndBuildPromptRecord(draft,stage,{operation}).prompt;saved=await r.store.writeProject(draft,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});}
 let prompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId);
 if(correctionReviewStage!==null){const action=r.engine.operationalNextAction(saved,correctionReviewStage);assert.equal(action.actionType,'SELECT_RESPONSE_JSON_FILE','DEFINITION_COMPATIBILITY_SAVED_CORRECTION_EXPORT_ACTION_ORACLE');assert.equal(action.pendingOperation,true);assert.equal(action.correctionTarget,undefined);assert.equal(action.instructionId,prompt.instructionId);assert.equal(r.engine.gate(correctionReviewStage,saved).complete,false);}
 const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt});saved=authorized.project;prompt=authorized.prompt;
 const pkg=await r.store.createExecutionPackage(authorized.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer()));
 const manifest=JSON.parse(Buffer.from(members.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8')),instruction=Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes).toString('utf8');
 assert.equal(instruction,prompt.prompt,'DEFINITION_COMPATIBILITY_PACKAGE_ORACLE');assert.deepEqual(r.copy(manifest.promptIdentity),r.copy(r.prompts.promptFileManifest(prompt).promptIdentity));
 return {p:saved,prompt,manifest,members,packageBlob:pkg.blob,packageSha256:await r.runtime.closedLoopHash.sha256Bytes(pkg.blob)};
}
async function submitDefinitionCompatibilityFile(r,packet,envelope,{accept=false,exactText=null,returnedAttachments=[],beforePrepare=null,beforeAccept=null}={}){
 const {p,prompt,manifest}=packet,stage=Number(manifest.stage),text=exactText??JSON.stringify(envelope);assert.deepEqual(JSON.parse(text),JSON.parse(JSON.stringify(envelope)),'DEFINITION_COMPATIBILITY_EXACT_FILE_VALUE_ORACLE');
 const staged=await r.store.stageResponseFile({jobId:p.job.JOB_ID,stage,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce}),file=await r.store.readStagedResponseFile({jobId:p.job.JOB_ID,stagingId:staged.stagingId});
 assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(file.bytes),text,'DEFINITION_COMPATIBILITY_FILE_ORACLE');
 const captured=r.ingestion.captureRaw(p,{stage,text,promptRecord:prompt,transport:r.copy({authority:'AUTHORITATIVE_RESPONSE_FILE',stagingId:staged.stagingId,rawFilename:'response.json',mediaType:'application/json',status:file.status,sha256:file.sha256,byteSize:file.byteSize,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce})});
 if(returnedAttachments.length){const source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),start=source.indexOf('function logicalFilePath('),end=source.indexOf('async function registerStageFiles(',start);assert(start>=0&&end>start,'DEFINITION_COMPATIBILITY_ACTUAL_FILE_INTAKE_OWNER_ORACLE');Object.assign(r.runtime,{current:p,projectStore:r.store,engine:r.engine,core:r.core});vm.runInContext(source.slice(start,end),r.runtime,{filename:'app-core.js:actual-returned-fixture-intake'});const verifyStart=source.indexOf('async function reverifyReturnedFiles(raw){'),verifyEnd=source.indexOf('async function validateReturnedResponse(',verifyStart);assert(verifyStart>=0&&verifyEnd>verifyStart,'DEFINITION_COMPATIBILITY_ACTUAL_RETURNED_REVERIFY_OWNER_ORACLE');vm.runInContext(source.slice(verifyStart,verifyEnd),r.runtime,{filename:'app-core.js:actual-returned-fixture-reverify'});}
 for(const attachment of returnedAttachments){const declared=envelope.attachments.find(row=>row.temporaryKey===attachment.temporaryKey);assert(declared,'DEFINITION_COMPATIBILITY_RETURNED_FIXTURE_DECLARATION_ORACLE');const view=await r.runtime.storeArtifactFile(Object.assign(new Blob([attachment.bytes],{type:declared.mediaType}),{name:declared.filename}),stage,r.copy({rawResponseId:captured.rawRecord.rawResponseId,attachmentSlotId:declared.attachmentSlotId}),captured.project);captured.project=r.ingestion.bindAttachmentSlots(captured.project,{rawResponseId:captured.rawRecord.rawResponseId,files:r.copy([{...view.view,attachmentSlotId:declared.attachmentSlotId}])}).project;}
 const capturedSaved=await r.store.writeProject(captured.project,{operational:true,expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
 // Saving preserves the selected bytes but refreshes current custody. Replay
 // the actual UI reverify owner before admission; History reads confer no custody.
 if(returnedAttachments.length){r.runtime.current=capturedSaved;await r.runtime.reverifyReturnedFiles(r.ingestion.findRaw(capturedSaved,captured.rawRecord.rawResponseId));}
 // Deliberate byte-removal controls run after the healthy reverify so the
 // unchanged synchronous admission guard still observes the missing bytes.
 if(beforePrepare)await beforePrepare(captured);
 const prepared=r.ingestion.prepareCaptured(capturedSaved,{rawResponseId:captured.rawRecord.rawResponseId});
 assert.equal(prepared.rawRecord.completeRawResponse,text,'DEFINITION_COMPATIBILITY_RAW_ORACLE');
 let saved=await r.store.writeProject(prepared.project,{operational:true,expectedProjectRevision:capturedSaved.revision,expectedStateSha256:capturedSaved.projectSha256});
 if(accept){
  assert.equal(prepared.validation.valid,true,'DEFINITION_COMPATIBILITY_CONTROL_ORACLE: '+JSON.stringify(prepared.validation.issues));
  assert.equal(prepared.proposal.status,'PENDING_OPERATOR_REVIEW');
  if(beforeAccept)await beforeAccept(saved,prepared);
  const failures=bindAcceptanceUi(r,saved,prepared.proposal.proposalId);await r.runtime.accept();if(r.runtime.replacementReview)await r.runtime.confirm();
  assert.equal(failures.length,0,'DEFINITION_COMPATIBILITY_OPERATOR_ORACLE: '+failures.map(error=>error.message).join(' | '));
  saved=await r.store.readProject(p.job.JOB_ID);assert(r.engine.acceptedChanges(saved,stage).some(row=>row.proposalId===prepared.proposal.proposalId),'DEFINITION_COMPATIBILITY_COMMIT_ORACLE');
  assert.equal(r.store.validateProjectIntegrity(saved).valid,true,'DEFINITION_COMPATIBILITY_RELOAD_ORACLE');
 }
 return {p:saved,prepared,text,rawResponseId:captured.rawRecord.rawResponseId,responseSha256:file.sha256};
}
async function definitionCompatibilitySeed(r,{family='regressions',native=false,stage=family==='regressions'?15:7,operation='COMPLETE',fixtureValue='VERIFIED',prefixDirectory,testKey=null,compatibility=deferredCompatibilityFixtureValues(family),knownInvalidCase,oldContractEvidence=null,timingOverrides=null}={}){
 assert(prefixDirectory,'DEFINITION_COMPATIBILITY_DERIVED_PREFIX_REQUIRED: supply --definition-compatibility-prefix-dir with production-derived Stage06/14/17-author snapshots and captured bytes.');
 const filename=path.join(prefixDirectory,'prefix-stage'+String(stage).padStart(2,'0')+'.json'),text=fs.readFileSync(filename,'utf8'),seed=JSON.parse(text),e=r.engine,s=r.runtime.closedLoopWorkflowSchema;
 replayArchivedDeferredFixtureAtRecordedTime(r,seed.archivedFixtureClockUtc?seed:{archivedFixtureClockUtc:derivedDiagnosticPrefixInstant(seed)});
 assert.equal(seed.synthetic,true);assert.equal(seed.earlierCompleteFlagsForced,false,'DEFINITION_COMPATIBILITY_NO_FORCED_GATE_ORACLE');assert.equal(seed.entryStage,stage);
 let p=r.copy(seed.project);await restoreArtifactFixture(r.store,seed.artifacts);await hydrateRetainedPromptContexts(r,p,seed.contextFiles);
 for(let prior=1;prior<stage;prior++)assert.equal(e.gate(prior,p).complete,true,'DEFINITION_COMPATIBILITY_DERIVED_PREREQUISITE_ORACLE: '+prior+' -> '+stage);
 const test=e.recordsForCurrentScope(p,'tests').find(row=>row.temporaryKey===(testKey||'compat-'+(native?'native':'external')+'-'+family));assert(test,'DEFINITION_COMPATIBILITY_AUTHORED_TEST_ORACLE');
 assert.equal(e.recordValue(test,'EXECUTION_MODE'),native?'APPLICATION_DETERMINISTIC':'INDEPENDENT_AGENT_REVIEW');
 const req=e.recordsForCurrentScope(p,'requirements').find(row=>row.id===e.recordValue(test,'REQ_ID'));assert(req,'DEFINITION_COMPATIBILITY_CURRENT_REQUIREMENT_ORACLE');
 const timing=Object.fromEntries(['VERIFICATION_PHASE','EARLIEST_EXECUTABLE_STAGE','REQUIRED_BY_STAGE','PER_RUN_REQUIRED','FINAL_PRODUCT_REQUIRED','DELIVERY_REQUIRED','TARGET_AVAILABILITY_CONDITION'].map(name=>[name,r.copy(e.recordValue(test,name))]));
 if(timingOverrides)Object.assign(timing,r.copy(timingOverrides));else assert(timing.EARLIEST_EXECUTABLE_STAGE>stage,'DEFINITION_COMPATIBILITY_FUTURE_AUTHORED_TEST_ORACLE');
 const defect=family==='regressions'?e.recordsForCurrentScope(p,'defects').find(row=>e.recordValue(row,'REQ_ID')===req.id):null;if(family==='regressions')assert(defect,'DEFINITION_COMPATIBILITY_ACTUAL_DEFECT_ORACLE');
 const fields={...recordProposal(s,family).fields,...timing,...(family==='failureTests'?{VIOLATION_MODE:'MISSING_REQUIRED_TERMINAL_LF',FIXTURE:fixtureValue,EXPECTED_REJECTION:'REJECT',ACTUAL_RESULT:'NOT_RUN',EXECUTION_OUTCOME:'NOT_RUN'}:{FAILURE_FIXTURE:fixtureValue,REPRODUCTION_PROCEDURE:'Apply the reviewed complete-content predicate to the preserved eight-byte fixture and legitimately due current result.txt target.',DETECTION_METHOD:'Exact complete-content comparison including terminal LF.',CORRECTION:'Preserve terminal LF in a distinct corrected target.',PERMANENT_TEST_LOCATION:'Current typed regression registry',APPLICABILITY:'APPLICABLE'})},relationships={REQ_ID:{recordId:req.id},EXECUTION_TEST_ID:{recordId:test.id},...(defect?{DEFECT_ID:{recordId:defect.id}}:{})};
 const packet=await reserveDefinitionCompatibilityPacket(r,p,stage,operation),envelope=oldContractEvidence?{schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation,promptIdentity:packet.manifest.promptIdentity,packageId:packet.manifest.packageId,operationReservationId:packet.manifest.operationReservationId,challengeNonce:packet.manifest.challengeNonce,scope:packet.manifest.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{[family]:[{tempKey:'old-unknown-definition',fields,relationships,evidenceRefs:[oldContractEvidence.temporaryKey]}]},evidence:[oldContractEvidence],unresolved:[],warnings:[],attachments:[]}:deferredDefinitionResponseFixture({schema:s,engine:e,prompts:r.prompts},packet.p,packet.prompt,{family,fields,relationships,fixtureValue,defectId:defect?.id,defectEvidenceIds:defect?.evidenceRefs||[],compatibility,...(knownInvalidCase!==undefined?{knownInvalidCase}:{})});
 return {...packet,envelope,family,testId:test.id,reqId:req.id,defectId:defect?.id,executionCount:e.records(p,'regressionExecutions').length,earliest:timing.EARLIEST_EXECUTABLE_STAGE,stage,operation,prefixSha256:r.runtime.closedLoopHash.sha256Text(text),prefixSourceFingerprints:seed.sourceFingerprints,prerequisiteBoundary:'Explicit synthetic prior-stage setup derived through production operations, actual stored bytes and independent proof review; every predecessor gate is asserted complete, with no forced completion flags.'};
}
async function definitionCompatibilityWitness(sources,directory,{expectAccepted=false}={}){
 const r=runtime(sources),p=r.copy(JSON.parse(fs.readFileSync(path.join(directory,'ready-to-submit-project.json'),'utf8'))),manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8')),text=fs.readFileSync(path.join(directory,'response.json'),'utf8'),h=r.runtime.closedLoopHash;
 const artifact=p.projectData.artifacts[0],bytes=Buffer.from(p.projectData.instructions[0].fields.INSTRUCTION_TEXT);assert.equal(await h.sha256Bytes(new Blob([bytes])),artifact.SHA256);assert.equal(bytes.length,artifact.BYTE_SIZE);
 await r.store.putArtifact({artifactId:artifact.id,jobId:p.job.JOB_ID,blob:new Blob([bytes],{type:artifact.TYPE}),filename:artifact.FILENAME,mediaType:artifact.TYPE,expectedSha256:artifact.SHA256});await hydrateRetainedPromptContexts(r,p,JSON.parse(fs.readFileSync(path.join(directory,'context-members.json'),'utf8')));
 const saved=await r.store.writeProject(p,{expectedProjectRevision:0,incrementRevision:true,createOnly:true}),prompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===manifest.instructionId);assert(prompt);
 const envelope=JSON.parse(text);assert(envelope.records.regressions.every(row=>!Object.hasOwn(row.fields,'EXECUTION_COMPATIBILITY')),'DEFINITION_COMPATIBILITY_OLD_CONTRACT_OMISSION_ORACLE');assert(envelope.evidence.some(row=>row.content.includes('UNKNOWN')),'DEFINITION_COMPATIBILITY_ORIGINAL_UNKNOWN_SUPPORT_ORACLE');
 const packet={p:saved,prompt,manifest},out=await submitDefinitionCompatibilityFile(r,packet,envelope,{exactText:text,accept:expectAccepted});
 assert.equal(out.prepared.validation.valid,expectAccepted,'DEFINITION_COMPATIBILITY_PINNED_UNKNOWN_ORACLE');if(!expectAccepted)assert.equal(out.prepared.proposal,null);assert.equal(out.prepared.rawRecord.completeRawResponse,text,'DEFINITION_COMPATIBILITY_PINNED_RAW_ORACLE');
 return {case:'exact-pre-amendment-stage15-unknown-response',originalResponseSha256:h.sha256Text(text),originalPackageSha256:await h.sha256Bytes(new Blob([fs.readFileSync(path.join(directory,'execution-package.zip'))])),originalReadyStateSha256:h.sha256Text(fs.readFileSync(path.join(directory,'ready-to-submit-project.json'),'utf8')),admitted:expectAccepted,rejected:!expectAccepted,operatorAccepted:expectAccepted,issueCodes:out.prepared.validation.issues.map(row=>row.code),rawPreserved:true,boundary:expectAccepted?'Exact old-contract authoritative-file witness under pinned pre-fix local baseline; current Stage14 completion and future execution are not claimed.':'Exact retained pre-amendment authoritative-file witness replay; obsolete transport rejection is reported distinctly from current fresh-reservation compatibility cases.',futureExecutionClaimed:false};
}
function changeDefinitionSupport(envelope,mutate){const evidence=envelope.evidence.find(row=>row.temporaryKey==='definition-support'),report=JSON.parse(evidence.content);mutate(report);evidence.content=JSON.stringify(report);}
async function definitionCompatibilityReturnedFixture(r,f,envelope,{zeroByte=false}={}){
 const slot=f.manifest.attachmentSlots.find(row=>row.role!=='STRUCTURED_RESPONSE');assert(slot,'DEFINITION_COMPATIBILITY_RETURNED_BYTE_SLOT_ORACLE');const bytes=Buffer.from(zeroByte?'':'VERIFIED','utf8');if(zeroByte){envelope.evidence.find(row=>row.temporaryKey==='negative-fixture').content=JSON.stringify({fixtureLiteral:''});envelope.records[f.family][0].fields[f.family==='failureTests'?'FIXTURE':'FAILURE_FIXTURE']='Preserved zero-byte artifact fixture.';}
 envelope.attachments=[{temporaryKey:'negative-fixture-bytes',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'negative-fixture.txt',mediaType:'text/plain',byteSize:bytes.length,sha256:await r.runtime.closedLoopHash.sha256Bytes(new Blob([bytes]))}];
 envelope.evidence.find(row=>row.temporaryKey==='negative-fixture').attachmentRef={tempKey:'negative-fixture-bytes'};changeDefinitionSupport(envelope,report=>report.fixture={artifactRef:{tempKey:'negative-fixture-bytes'}});return [{temporaryKey:'negative-fixture-bytes',bytes}];
}
export async function verifyDefinitionCompatibilityWitnessReplay(directory){
 assert(directory,'DEFINITION_COMPATIBILITY_WITNESS_DIRECTORY_REQUIRED');const names=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'],sources=Object.fromEntries(names.map(name=>[name,fs.readFileSync(name,'utf8')])),h=runtime(sources).runtime.closedLoopHash,preFixCommit='e9eb7b23153c5f5925c00412b85ab1845ec103c3',oldSources=Object.fromEntries(names.map(name=>[name,execFileSync('git',['show',preFixCommit+':'+name],{encoding:'utf8',maxBuffer:4*1024*1024})]));
 const before={...await definitionCompatibilityWitness(oldSources,directory),preFixCommit,sourceHashes:Object.fromEntries(names.map(name=>[name,h.sha256Text(oldSources[name])]))},after={...await definitionCompatibilityWitness(sources,directory),sourceHashes:Object.fromEntries(names.map(name=>[name,h.sha256Text(sources[name])]))};return {schema:'closed-loop-deferred-definition-witness-replay/1',passed:true,observations:[before,after],synthetic:true,actualBrowser:false};
}
function readDefinitionLegacyFixture(filename,h){const carrier=JSON.parse(fs.readFileSync(filename,'utf8'));assert.equal(carrier.schema,'closed-loop-deferred-definition-legacy-carrier/1');assert.equal(carrier.encoding,'gzip-base64');const compressed=Buffer.from(carrier.gzipBase64,'base64');assert.equal(compressed.toString('base64'),carrier.gzipBase64);assert.equal(compressed.length,carrier.gzipByteSize);const bytes=gunzipSync(compressed,{maxOutputLength:DEFERRED_LEGACY_FIXTURE_MAX_OUTPUT_BYTES}),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);assert.equal(bytes.length,carrier.decodedByteSize);assert.equal(h.sha256Text(text),carrier.decodedSha256,'DEFINITION_COMPATIBILITY_LEGACY_DECODED_IDENTITY_ORACLE');const payload=JSON.parse(text);assert.equal(payload.schema,'closed-loop-deferred-definition-legacy-fixture/1');assert.equal(payload.earlierCompleteFlagsForced,false);return payload;}
function writeDefinitionLegacyFixture(filename,payload,h){const text=JSON.stringify(payload),bytes=Buffer.from(text,'utf8'),compressed=gzipSync(bytes,{level:9});fs.writeFileSync(filename,JSON.stringify({schema:'closed-loop-deferred-definition-legacy-carrier/1',encoding:'gzip-base64',decodedByteSize:bytes.length,decodedSha256:h.sha256Text(text),gzipByteSize:compressed.length,gzipBase64:compressed.toString('base64'),synthetic:true,actualBrowser:false},null,2)+'\n');}
function deferredFixtureDecoderBounds(){
 // Literal sizes are independent of the configured decoder bound. Exercise
 // both real readers with a valid JSON carrier at the limit and one byte over.
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-fixture-bounds-')),filename=path.join(directory,'carrier.json'),h={sha256Text:text=>createHash('sha256').update(text).digest('hex')},r={runtime:{closedLoopHash:h}},observations=[];
 try{for(const byteSize of [50_331_648,50_331_649]){
  const payload={schema:'closed-loop-deferred-definition-legacy-fixture/1',synthetic:true,actualBrowser:false,earlierCompleteFlagsForced:false,padding:''};payload.padding='x'.repeat(byteSize-Buffer.byteLength(JSON.stringify(payload)));assert.equal(Buffer.byteLength(JSON.stringify(payload)),byteSize);writeDefinitionLegacyFixture(filename,payload,h);
  for(const [name,read]of [['shared',()=>readDeferredDefinitionLegacyFixture(r,filename)],['compatibility',()=>readDefinitionLegacyFixture(filename,h)]]){
   if(byteSize===50_331_648){const decoded=read();assert.equal(decoded.padding.length,payload.padding.length,'DEFERRED_FIXTURE_LIMIT_VALID_CONTROL');assert.equal(decoded.earlierCompleteFlagsForced,false);}
   else assert.throws(read,error=>error.code==='ERR_BUFFER_TOO_LARGE','DEFERRED_FIXTURE_OVERSIZE_REJECTION');
   observations.push({reader:name,decodedByteSize:byteSize,accepted:byteSize===50_331_648});
  }
 }}finally{fs.rmSync(directory,{recursive:true,force:true});}
 return {case:'BOUNDED_DEFERRED_FIXTURE_DECODERS',observations,synthetic:true,actualBrowser:false};
}
function compatibilityWithoutGlobalClone(r,p,subject,family){const supplied=r.runtime.clone,had=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;try{return r.engine.deferredDefinitionCompatibilityState(p,subject,family);}finally{if(had)r.runtime.clone=supplied;}}
function correctionInputWithoutGlobalClone(r,packet,family,id){const supplied=r.runtime.clone,had=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;try{assert.equal(r.engine.deferredDefinitionCorrectionInputState(packet.p,packet.prompt,family,id).allowed,true,'DEFINITION_COMPATIBILITY_CURRENT_CORRECTION_INPUT_NO_GLOBAL_CLONE_ORACLE');}finally{if(had)r.runtime.clone=supplied;}}
function savedCorrectionActionWithoutGlobalClone(r,p,stage){
 const supplied=r.runtime.clone,had=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;
 try{
  assert.equal(vm.runInContext('typeof clone',r.runtime),'undefined');const candidate=r.copy(p),created=r.prompts.prepareSemanticAuthorCorrection(candidate,stage,{owningTabInstance:'SYNTHETIC-NO-GLOBAL-CLONE'}),prompt=created.prompt,action=r.engine.operationalNextAction(candidate,stage);
  assert.equal(action.actionType,'SELECT_RESPONSE_JSON_FILE','DEFINITION_COMPATIBILITY_SAVED_CORRECTION_ACTION_ORACLE');assert.equal(action.pendingOperation,true);assert.equal(action.correctionTarget,undefined);assert.equal(action.newPromptRequired,false);assert.equal(action.instructionId,prompt.instructionId);assert.equal(r.engine.gate(stage,candidate).complete,false);assert.equal(r.prompts.deferredDefinitionCorrectionPromptState(candidate,prompt,{requireCurrentTransport:true}).valid,true);
  for(const [name,alter]of [['obsolete-generation',(_p,s)=>s.promptEngineVersion='closed-loop-prompt-engine/obsolete'],['discharged-reservation',(_p,_s,lease)=>{lease.fields.STATUS=lease.STATUS='ACCEPTED';}],['transport-nonce',(_p,s)=>s.challengeNonce='0'.repeat(32)],['changed-target',(q,s)=>{const target=s.contextManifest.deferredDefinitionCorrectionTarget,row=r.engine.records(q,target.family).find(record=>record.id===target.recordId),field=target.family==='failureTests'?'FIXTURE':'FAILURE_FIXTURE';row.fields[field]=row[field]='Changed after correction was prepared';r.engine.refreshRecordHashes(row,target.family);}]]){
   const q=r.copy(candidate),saved=q.projectData.generatedPrompts.find(row=>row.instructionId===prompt.instructionId),lease=r.engine.records(q,'operationReservations').find(row=>row.id===saved.operationReservationId);alter(q,saved,lease);assert.equal(r.prompts.deferredDefinitionCorrectionPromptState(q,saved,{requireCurrentTransport:true}).valid,false,'DEFINITION_COMPATIBILITY_SAVED_CORRECTION_FRESHNESS_ORACLE: '+name);assert.notEqual(r.engine.operationalNextAction(q,stage).actionType,'SELECT_RESPONSE_JSON_FILE','DEFINITION_COMPATIBILITY_STALE_CORRECTION_EXPORT_ORACLE: '+name);
  }
  return {globalCloneAvailable:false,preparedAction:'SELECT_RESPONSE_JSON_FILE',pendingOperation:true,newPromptRequired:false,correctionTargetPresent:false,owningGateComplete:false,staleVariantRejections:4};
 }finally{if(had)r.runtime.clone=supplied;}
}
async function rejectedCorrectionContinuationPacket(r,packet,envelope){
 const rejectedEnvelope=r.copy(envelope),family=packet.manifest.deferredDefinitionCorrectionTarget.family,stage=packet.manifest.stage;rejectedEnvelope.records[family][0].fields.EXECUTION_COMPATIBILITY.actualTargetCompatibility='UNKNOWN';
 const rejected=await submitDefinitionCompatibilityFile(r,packet,rejectedEnvelope),p=rejected.p,e=r.engine,pr=r.prompts,target=packet.manifest.deferredDefinitionCorrectionTarget,raw=rejected.prepared.rawRecord;
 assert.equal(rejected.prepared.validation.valid,false,'DEFINITION_COMPATIBILITY_REJECTED_CORRECTION_ORACLE');assert(rejected.prepared.validation.issues.some(row=>row.code==='UNPROVEN_DEFERRED_DEFINITION_COMPATIBILITY'),'DEFINITION_COMPATIBILITY_REJECTED_OWNING_CAUSE_ORACLE: '+JSON.stringify(rejected.prepared.validation.issues));assert.equal(rejected.prepared.proposal,null);assert.equal(p.projectData.acceptedChanges.length,packet.p.projectData.acceptedChanges.length);assert.equal(e.recordValue(e.records(p,'operationReservations').find(row=>row.id===packet.prompt.operationReservationId),'STATUS'),'REJECTED');
 const supplied=r.runtime.clone,had=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;let continued;
 try{
  const state=pr.deferredDefinitionCorrectionContinuationState(p,stage,{operation:packet.prompt.operation}),action=e.operationalNextAction(p,stage);assert.equal(state.pending,true);assert.equal(state.blocked,false);assert.equal(action.actionType,'EXTERNAL_AGENT_TOOL','DEFINITION_COMPATIBILITY_REJECTED_CORRECTION_ACTION_ORACLE');assert.equal(action.newPromptRequired,true);assert.equal(action.correctionTarget,undefined);assert.equal(e.gate(stage,p).complete,false);
  for(const [name,change]of [['definition',(q)=>{const row=e.records(q,family).find(row=>row.id===target.recordId),field=family==='failureTests'?'FIXTURE':'FAILURE_FIXTURE';row.fields[field]=row[field]='Changed rejected correction target';}],['input-graph',(_q,s)=>s.contextManifest.deferredDefinitionCorrectionInputs.records[0].recordSha256='0'.repeat(64)],['saved-body',(_q,s)=>s.prompt+=' changed'],['reservation-payload',(_q,_s,lease)=>lease.fields.PAYLOAD_HASH=lease.PAYLOAD_HASH='0'.repeat(64)],['raw-binding',(q)=>q.projectData.rawResponses.at(-1).promptBodySha256='0'.repeat(64)],['raw-bytes',(q)=>q.projectData.rawResponses.at(-1).completeRawResponse+=' '],['scope',(q)=>q.job.CURRENT_INPUT_VERSION='CHANGED-INPUT']]){
   const q=r.copy(p),saved=q.projectData.generatedPrompts.find(row=>row.instructionId===packet.prompt.instructionId),lease=e.records(q,'operationReservations').find(row=>row.id===saved.operationReservationId);change(q,saved,lease);const invalid=pr.deferredDefinitionCorrectionContinuationState(q,stage,{operation:saved.operation});assert.equal(invalid.pending,true);assert.equal(invalid.blocked,true,'DEFINITION_COMPATIBILITY_REJECTED_LINEAGE_FRESHNESS_ORACLE: '+name);assert.throws(()=>pr.deferredDefinitionCorrectionPromptOptions(q,stage,{operation:saved.operation}),error=>error.code==='INVALID_DEFERRED_DEFINITION_CORRECTION_LINEAGE'&&error.message.includes('Select the current definition again'));assert.notEqual(e.operationalNextAction(q,stage).actionType,'EXTERNAL_AGENT_TOOL');
  }
  const draft=r.copy(p),preview=r.ingestion.prepareStageContinuation(r.copy(p),{stage,preview:true});assert.equal(preview.needed,true);continued=r.ingestion.prepareStageContinuation(draft,{stage,owningTabInstance:'SYNTHETIC-REJECTED-CORRECTION-RETRY'});assert.equal(continued.created,true,'DEFINITION_COMPATIBILITY_REJECTED_CONTINUATION_ISSUANCE_ORACLE');assert.notEqual(continued.prompt.instructionId,packet.prompt.instructionId);assert.deepEqual(r.copy(continued.prompt.contextManifest.deferredDefinitionCorrectionTarget),r.copy(target));assert.deepEqual(r.copy(continued.prompt.contextManifest.deferredDefinitionCorrectionInputs),r.copy(packet.prompt.contextManifest.deferredDefinitionCorrectionInputs));assert.equal(draft.projectData.rawResponses.find(row=>row.rawResponseId===raw.rawResponseId).completeRawResponse,raw.completeRawResponse);assert.equal(draft.projectData.acceptedChanges.length,p.projectData.acceptedChanges.length);assert.equal(e.gate(stage,draft).complete,false);
  let saved=await r.store.writeProject(draft,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt:saved.projectData.generatedPrompts.find(row=>row.instructionId===continued.prompt.instructionId)});saved=authorized.project;const prompt=authorized.prompt,pkg=await r.store.createExecutionPackage(authorized.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer())),manifest=JSON.parse(Buffer.from(members.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8'));assert.deepEqual(r.copy(manifest.deferredDefinitionCorrectionTarget),r.copy(target));assert.equal(Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes).toString('utf8'),prompt.prompt);assert(prompt.prompt.includes(target.recordId));return {p:saved,prompt,manifest,members,packageBlob:pkg.blob,packageSha256:await r.runtime.closedLoopHash.sha256Bytes(pkg.blob),rejectedLineageChecks:{actualReservedResponseRejected:true,rejectedRawRetained:true,noAcceptedChanges:true,gateBlocked:true,exactTargetAndInputGraphPreserved:true,newCurrentReservedZipIssued:true,staleLineageRejections:7,engineContinuationWithoutGlobalClone:true}};
 }finally{if(had)r.runtime.clone=supplied;}
}
async function definitionCompatibilityLegacyRecovery(sources,prefixDirectory,{family='failureTests',twoDefinitions=family==='failureTests',generateLegacyFixture=false,legacyFixtureFile='verification/deferred-definition-compatibility-legacy-fixture-20261005.json'}={}){
 const r=runtime(sources),e=r.engine,stage=family==='failureTests'?7:15;let legacy;
 if(!generateLegacyFixture)replayArchivedDeferredFixtureAtRecordedTime(r);
 if(generateLegacyFixture){
  const names=Object.keys(sources),preFixCommit='e9eb7b23153c5f5925c00412b85ab1845ec103c3',oldSources=Object.fromEntries(names.map(name=>[name,execFileSync('git',['show',preFixCommit+':'+name],{encoding:'utf8',maxBuffer:4*1024*1024})])),before=runtime(oldSources),evidence={temporaryKey:'original-negative-case',kind:'ORIGINAL_NEGATIVE_CASE',description:'Exact preserved eight-byte negative case; compatibility is explicitly unestablished.',authorityType:'AGENT_CLAIM',location:'response.json',content:JSON.stringify({fixtureLiteral:'VERIFIED',requiredLiteral:'VERIFIED\n',actualTargetCompatibility:'UNKNOWN',outcomeCompatibility:'UNKNOWN',futureExecutionPerformed:false})};
  const f=await definitionCompatibilitySeed(before,{family,prefixDirectory,oldContractEvidence:evidence,...(family==='regressions'?{testKey:'conditional-literal-rejection',timingOverrides:{EARLIEST_EXECUTABLE_STAGE:16,REQUIRED_BY_STAGE:30}}:{})}),oldEnvelope=before.copy(f.envelope);assert(!Object.hasOwn(oldEnvelope.records[family][0].fields,'EXECUTION_COMPATIBILITY'));if(family==='failureTests')oldEnvelope.records[family][0].fields.EXPECTED_REJECTION=before.engine.recordValue(before.engine.records(f.p,'tests').find(row=>row.id===f.testId),'EXPECTED_RESULT');
  if(twoDefinitions){const neighbor=before.copy(oldEnvelope.records[family][0]);neighbor.tempKey='unaffected-immediate-negative-definition';delete neighbor.relationships.EXECUTION_TEST_ID;Object.assign(neighbor.fields,{VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:stage,REQUIRED_BY_STAGE:stage,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false});oldEnvelope.records[family].push(neighbor);}
  const admitted=await submitDefinitionCompatibilityFile(before,f,oldEnvelope,{accept:true}),target=before.engine.records(admitted.p,family).find(row=>row.temporaryKey==='old-unknown-definition'),neighbor=twoDefinitions?before.engine.records(admitted.p,family).find(row=>row.temporaryKey==='unaffected-immediate-negative-definition'):null;assert(target);if(twoDefinitions)assert(neighbor);
  const prefix=JSON.parse(fs.readFileSync(path.join(prefixDirectory,'prefix-stage'+String(stage).padStart(2,'0')+'.json'),'utf8')),contextFiles=[...prefix.contextFiles,...f.manifest.contextFiles.map(row=>({...row,text:Buffer.from(f.members.find(member=>member.canonicalPath===row.path).bytes).toString('utf8')}))];
  assert.equal(await before.runtime.closedLoopHash.sha256Bytes(f.packageBlob),f.packageSha256);
  legacy={project:admitted.p,artifacts:await captureArtifactFixture(before.store,admitted.p.job.JOB_ID),contextFiles,targetId:target.id,neighborId:neighbor?.id||null,preFix:{preFixCommit,originalGeneration:before.prompts.version,preFixFreshReservedAuthorAdmitted:true,preFixPackageSha256:f.packageSha256,preFixResponseSha256:admitted.responseSha256,oldContractNewFieldOmitted:true,oldUnknownSupportPreserved:true,prefixSha256:f.prefixSha256,prefixSourceFingerprints:f.prefixSourceFingerprints,sourceHashes:Object.fromEntries(names.map(name=>[name,r.runtime.closedLoopHash.sha256Text(oldSources[name])]))},preFixValidation:admitted.prepared.validation,preFixRawResponseText:admitted.text,preFixExecutionPackageBase64:Buffer.from(await f.packageBlob.arrayBuffer()).toString('base64'),historicalPreFixOnly:true,authorPrefix:prefix};
 }else{legacy=readDefinitionLegacyFixture(legacyFixtureFile,r.runtime.closedLoopHash).cohorts[family];assert(legacy,'DEFINITION_COMPATIBILITY_RETAINED_LEGACY_COHORT_REQUIRED: '+family);assert.equal(legacy.preFix.preFixCommit,'e9eb7b23153c5f5925c00412b85ab1845ec103c3');assert.equal(legacy.preFixValidation.valid,true);assert.equal(r.runtime.closedLoopHash.sha256Text(legacy.preFixRawResponseText),legacy.preFix.preFixResponseSha256);assert.equal(await r.runtime.closedLoopHash.sha256Bytes(new Blob([Buffer.from(legacy.preFixExecutionPackageBase64,'base64')])),legacy.preFix.preFixPackageSha256);}
 const artifacts=legacy.artifacts,contextFiles=legacy.contextFiles;
 let p=r.copy(legacy.project);await restoreArtifactFixture(r.store,artifacts);await hydrateRetainedPromptContexts(r,p,contextFiles);p=await activateRetainedFixtureVariance(r,p);
 const target=e.records(p,family).find(row=>row.id===legacy.targetId),neighbor=legacy.neighborId?e.records(p,family).find(row=>row.id===legacy.neighborId):null,oldFields=JSON.stringify(target.fields),neighborBefore=neighbor?JSON.stringify(neighbor):null,oldRaw=p.projectData.rawResponses.find(row=>row.rawResponseId===target.rawResponseId),oldRawText=oldRaw.completeRawResponse,plan=e.deferredExecutionPlan(p,stage+1),action=e.operationalNextAction(p,stage);
 assert.equal(e.deferredDefinitionCompatibilityState(p,target,family).compatible,false);assert.equal(e.gate(stage,p).complete,false);assert.equal(plan.future.some(row=>row.subjectId===target.id),false,'DEFINITION_COMPATIBILITY_UNKNOWN_BEFORE_FUTURE_ORACLE');assert.equal(action.correctionTarget?.recordId,target.id,'DEFINITION_COMPATIBILITY_OWNING_CORRECTION_ACTION_ORACLE');if(neighbor)assert.equal(e.deferredDefinitionCompatibilityState(p,neighbor,family).required,false);
 const injectedClone=r.runtime.clone,hadInjectedClone=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;try{assert.doesNotThrow(()=>e.deferredDefinitionCorrectionInputs(p,action.correctionTarget),'DEFINITION_COMPATIBILITY_ENGINE_NO_GLOBAL_CLONE_ORACLE');}finally{if(hadInjectedClone)r.runtime.clone=injectedClone;}const savedCorrectionActionChecks=savedCorrectionActionWithoutGlobalClone(r,p,stage);let correction=await reserveDefinitionCompatibilityPacket(r,p,stage,'COMPLETE',{correctionReviewStage:stage});assert.equal(correction.manifest.deferredDefinitionCorrectionTarget.recordId,target.id);correctionInputWithoutGlobalClone(r,correction,'tests',e.recordValue(target,'EXECUTION_TEST_ID'));
 const fields=r.copy(target.fields);for(const name of Object.keys(fields))if(r.runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS[family].fieldDefinitions[name]?.producer!==r.runtime.closedLoopWorkflowSchema.PRODUCER.AGENT)delete fields[name];const relationships={REQ_ID:{recordId:e.recordValue(target,'REQ_ID')},EXECUTION_TEST_ID:{recordId:e.recordValue(target,'EXECUTION_TEST_ID')},...(family==='regressions'?{DEFECT_ID:{recordId:e.recordValue(target,'DEFECT_ID')}}:{})},defect=family==='regressions'?e.records(correction.p,'defects').find(row=>row.id===e.recordValue(target,'DEFECT_ID')):null,envelope=deferredDefinitionResponseFixture({schema:r.runtime.closedLoopWorkflowSchema,engine:e,prompts:r.prompts},correction.p,correction.prompt,{family,fields,relationships,tempKey:'corrected-supported-definition',fixtureValue:'VERIFIED',defectId:defect?.id,defectEvidenceIds:defect?.evidenceRefs||[]});if(family==='failureTests'){correction=await rejectedCorrectionContinuationPacket(r,correction,envelope);Object.assign(envelope,{promptIdentity:correction.manifest.promptIdentity,packageId:correction.manifest.packageId,operationReservationId:correction.manifest.operationReservationId,challengeNonce:correction.manifest.challengeNonce,scope:correction.manifest.scope});}const done=await submitDefinitionCompatibilityFile(r,correction,envelope,{accept:true,...(family==='failureTests'?{beforeAccept:(saved,prepared)=>{const changed=r.copy(saved),row=e.records(changed,family).find(row=>row.id===target.id);row.fields.FIXTURE=row.FIXTURE+=' changed after correction review';e.refreshRecordHashes(row,family);const before=JSON.stringify(changed);assert.throws(()=>r.ingestion.commit(changed,prepared.proposal.proposalId),error=>['STALE_PROPOSAL','INVALID_DEFERRED_DEFINITION_CORRECTION_TARGET'].includes(error.code),'DEFINITION_COMPATIBILITY_STALE_CORRECTION_TARGET_ORACLE');assert.equal(JSON.stringify(changed),before);}}:{})}),superseded=e.records(done.p,family,{active:false}).find(row=>row.id===target.id),replacement=e.records(done.p,family).find(row=>row.rawResponseId===done.rawResponseId);
 assert.equal(superseded.active,false,'DEFINITION_COMPATIBILITY_EXACT_SUPERSESSION_ORACLE');assert.equal(JSON.stringify(superseded.fields),oldFields,'DEFINITION_COMPATIBILITY_OLD_DEFINITION_RETENTION_ORACLE');assert.equal(compatibilityWithoutGlobalClone(r,done.p,replacement,family).compatible,true);assert.equal(done.p.projectData.rawResponses.find(row=>row.rawResponseId===oldRaw.rawResponseId).completeRawResponse,oldRawText);if(neighbor)assert.equal(JSON.stringify(e.records(done.p,family).find(row=>row.id===neighbor.id)),neighborBefore,'DEFINITION_COMPATIBILITY_UNAFFECTED_NEIGHBOR_ORACLE');
 if(correction.rejectedLineageChecks){assert.equal(r.prompts.deferredDefinitionCorrectionContinuationState(done.p,stage,{operation:'COMPLETE'}).pending,false,'DEFINITION_COMPATIBILITY_ACCEPTED_DATA_DISCHARGES_RETRY_ORACLE');const later=r.copy(done.p);later.projectData.generatedPrompts.push({...r.copy(correction.prompt),instructionId:'SYNTHETIC-LATER-ORDINARY-AUTHOR',contextManifest:{...r.copy(correction.prompt.contextManifest),deferredDefinitionCorrectionTarget:null}});assert.equal(r.prompts.deferredDefinitionCorrectionContinuationState(later,stage,{operation:'COMPLETE'}).pending,false,'DEFINITION_COMPATIBILITY_NO_HISTORICAL_TARGET_REVIVAL_ORACLE');correction.rejectedLineageChecks.acceptedDataDischargesRetry=true;correction.rejectedLineageChecks.laterOrdinaryLaneDoesNotReviveTarget=true;}if(generateLegacyFixture){legacy.currentSupportedRecovery={project:done.p,artifacts:await captureArtifactFixture(r.store,done.p.job.JOB_ID),contextFiles:[...legacy.contextFiles,...correction.manifest.contextFiles.map(row=>({...row,text:Buffer.from(correction.members.find(member=>member.canonicalPath===row.path).bytes).toString('utf8')}))],subjectId:replacement.id};const payload=fs.existsSync(legacyFixtureFile)?readDefinitionLegacyFixture(legacyFixtureFile,r.runtime.closedLoopHash):{schema:'closed-loop-deferred-definition-legacy-fixture/1',cohorts:{},synthetic:true,actualBrowser:false,realExternalActor:false,earlierCompleteFlagsForced:false};payload.cohorts[family]=legacy;if(family==='regressions'){const failurePrefix=JSON.parse(fs.readFileSync(path.join(prefixDirectory,'prefix-stage08.json'),'utf8'));assert.equal(failurePrefix.earlierCompleteFlagsForced,false);payload.admittedDueFixtures={...payload.admittedDueFixtures,failureTests:failurePrefix};}writeDefinitionLegacyFixture(legacyFixtureFile,payload,r.runtime.closedLoopHash);}
 return {case:'legacy-'+family+'-bound-supported-correction',...legacy.preFix,legacyFixtureFile,legacyDefinitionId:target.id,unknownBlocksOwningGateAndFuture:true,...(family==='failureTests'?{staleTargetConfirmationRejected:true}:{}),exactOldIdentitySuperseded:true,replacementId:replacement.id,replacementCompatible:true,unaffectedImmediateNeighborRetained:Boolean(neighbor),oldRawAndDefinitionRetained:true,engineCorrectionOwnerWithoutGlobalClone:true,savedCorrectionExportActionAndFreshness:true,savedCorrectionActionChecks,...(correction.rejectedLineageChecks?{rejectedLineageChecks:correction.rejectedLineageChecks}:{}),acceptedSupersessionOwnerWithoutGlobalClone:true,actualBoundCorrectionButtonAndReservedFile:true,operatorAccepted:true,reloadedIntegrity:true,synthetic:true,actualBrowser:false,futureExecutionClaimed:false};
}
async function definitionCompatibilityRetainedRegressionRecovery(sources){
 const r=runtime(sources),retained=readCurrentDeferredPrerequisiteFixture(r,'regressions');replayArchivedDeferredFixtureAtRecordedTime(r,retained);const e=r.engine,s=r.runtime.closedLoopWorkflowSchema;let p=currentRetainedFixtureProject(r,retained.project);await restoreArtifactFixture(r.store,retained.artifacts);await hydrateRetainedPromptContexts(r,p,retained.contextFiles);const neighbor=e.records(p,'regressions').find(row=>row.id===retained.subjectId),neighborBefore=JSON.stringify(neighbor);assert.equal(e.deferredDefinitionCompatibilityState(p,neighbor,'regressions').compatible,true);const priorRaw=p.projectData.rawResponses.map(row=>({rawResponseId:row.rawResponseId,text:row.completeRawResponse,sha256:row.sha256})),values=r.copy(e.recordFields(neighbor));values.EXECUTION_COMPATIBILITY.actualTargetCompatibility='UNKNOWN';values.EXECUTION_COMPATIBILITY.outcomeCompatibility='UNKNOWN';const target=canonicalFixtureRecord({engine:e,schema:s},p,'regressions',values,{stage:15,source:'RETAINED_UNPROVEN_SYNTHETIC_REGRESSION_STORAGE_EQUIVALENT'}),oldFields=JSON.stringify(target.fields);assert.equal(target.rawResponseId,undefined);assert.equal(e.deferredDefinitionCompatibilityRecordPolicy(p,target,'regressions').retainedUnproven,true);p=await r.store.writeProject(p,{createOnly:true,expectedProjectRevision:0,incrementRevision:false});assert.equal(e.deferredDefinitionCompatibilityState(p,target,'regressions').compatible,false);assert.equal(e.gate(15,p).complete,false);assert.equal(e.operationalNextAction(p,15).correctionTarget?.recordId,target.id,'DEFINITION_COMPATIBILITY_RETAINED_REGRESSION_CORRECTION_ACTION_ORACLE');const injectedClone=r.runtime.clone,hadInjectedClone=Object.hasOwn(r.runtime,'clone');delete r.runtime.clone;try{assert.doesNotThrow(()=>e.deferredDefinitionCorrectionInputs(p,e.operationalNextAction(p,15).correctionTarget),'DEFINITION_COMPATIBILITY_ENGINE_NO_GLOBAL_CLONE_ORACLE');}finally{if(hadInjectedClone)r.runtime.clone=injectedClone;}// The actual button reads the selected view, not an injected canonical-stage helper.
 assert.equal(p.activeStage,16,'DEFINITION_COMPATIBILITY_WRONG_VIEW_CONTROL_ORACLE');const wrongViewCurrent=r.copy(p),wrongViewStored=await r.store.readProject(p.job.JOB_ID),wrongViewCurrentBytes=JSON.stringify(wrongViewCurrent),wrongViewStoredBytes=JSON.stringify(wrongViewStored);bindDefinitionCompatibilityCorrectionButton(r,wrongViewCurrent);
 await assert.rejects(()=>r.runtime.prepareBoundDefinitionCorrection(),error=>error.message==='No current missing semantic author provenance requires a replacement.','DEFINITION_COMPATIBILITY_WRONG_VIEW_REFUSAL_ORACLE');
 assert.equal(JSON.stringify(r.runtime.current),wrongViewCurrentBytes,'DEFINITION_COMPATIBILITY_WRONG_VIEW_STATE_ORACLE');assert.equal(JSON.stringify(await r.store.readProject(p.job.JOB_ID)),wrongViewStoredBytes,'DEFINITION_COMPATIBILITY_WRONG_VIEW_STATE_ORACLE');
 // Select Stage15 for this correction; the packet helper persists the view
 // through the real store before binding and invoking the unchanged button.
 const canonicalBeforeSelection=r.runtime.closedLoopHash.sha256Value(r.copy({job:p.job,stages:p.stages,projectData:p.projectData}));p=r.copy(p);p.activeStage=15;assert.equal(r.runtime.closedLoopHash.sha256Value(r.copy({job:p.job,stages:p.stages,projectData:p.projectData})),canonicalBeforeSelection,'DEFINITION_COMPATIBILITY_SELECTION_ONLY_ORACLE');
 const savedCorrectionActionChecks=savedCorrectionActionWithoutGlobalClone(r,p,15);const correction=await reserveDefinitionCompatibilityPacket(r,p,15,'COMPLETE',{correctionReviewStage:15}),fields=r.copy(target.fields);for(const name of Object.keys(fields))if(s.RECORD_SCHEMAS.regressions.fieldDefinitions[name]?.producer!==s.PRODUCER.AGENT)delete fields[name];correctionInputWithoutGlobalClone(r,correction,'tests',e.recordValue(target,'EXECUTION_TEST_ID'));const defect=e.records(p,'defects').find(row=>row.id===e.recordValue(target,'DEFECT_ID')),relationships={REQ_ID:{recordId:e.recordValue(target,'REQ_ID')},EXECUTION_TEST_ID:{recordId:e.recordValue(target,'EXECUTION_TEST_ID')},DEFECT_ID:{recordId:defect.id}},envelope=deferredDefinitionResponseFixture({schema:s,engine:e,prompts:r.prompts},correction.p,correction.prompt,{family:'regressions',fields,relationships,tempKey:'current-supported-retained-regression',fixtureValue:'VERIFIED',defectId:defect.id,defectEvidenceIds:defect.evidenceRefs}),done=await submitDefinitionCompatibilityFile(r,correction,envelope,{accept:true}),superseded=e.records(done.p,'regressions',{active:false}).find(row=>row.id===target.id),replacement=e.records(done.p,'regressions').find(row=>row.rawResponseId===done.rawResponseId);assert.equal(superseded.active,false);assert.equal(JSON.stringify(superseded.fields),oldFields);assert.equal(JSON.stringify(e.records(done.p,'regressions').find(row=>row.id===neighbor.id)),neighborBefore,'DEFINITION_COMPATIBILITY_UNAFFECTED_REGRESSION_NEIGHBOR_ORACLE');assert.deepEqual(r.copy(done.p.projectData.rawResponses.filter(row=>priorRaw.some(prior=>prior.rawResponseId===row.rawResponseId)).map(row=>({rawResponseId:row.rawResponseId,text:row.completeRawResponse,sha256:row.sha256}))),r.copy(priorRaw));assert.equal(compatibilityWithoutGlobalClone(r,done.p,replacement,'regressions').compatible,true);return {case:'retained-unproven-regression-bound-supported-correction',historicalStage15Fresh83Admission:'NOT_RUN',syntheticRetainedCanonicalEquivalent:true,engineCorrectionOwnerWithoutGlobalClone:true,savedCorrectionExportActionAndFreshness:true,savedCorrectionActionChecks,acceptedSupersessionOwnerWithoutGlobalClone:true,wrongSelectedStageRefused:true,wrongSelectedStageStateUnchanged:true,owningSelectedStagePersisted:true,oldDefinitionAuthorProvenance:'ABSENT_RETAINED_UNPROVEN',oldCompatibility:'UNKNOWN',currentActualAuthorNeighborRetained:true,exactOldIdentitySuperseded:true,oldCanonicalFieldsAndAllPriorRawRetained:true,replacementCompatible:true,operatorAccepted:true,reloadedIntegrity:true,legacyDefinitionId:target.id,replacementId:replacement.id,synthetic:true,actualBrowser:false,boundary:'Documented retained-unproven canonical storage equivalent appended to an actually admitted Stage15 prerequisite. It has no invented old raw response or author provenance. Actual current normal bound correction and APPEND_ONLY supersession preserve the complete old UNKNOWN fields, every prior actual raw response and the valid accepted neighbor. Historical Stage15/83 admission remains unproven.'};
}
async function definitionCompatibilityFaultControls(sources,prefixDirectory){
 const observations=[],profileAnchor="if(h.stableStringify(report.test)!==h.stableStringify({recordId:profile.recordId,semanticSha256:profile.semanticSha256,inputContractSha256:profile.inputContractSha256}))",materialAnchor=sources['workflow-engine.js'].split('\n').find(row=>row.includes("add('NEGATIVE_CASE_ACCOUNT_IS_ONLY_FIXTURE'")),futureAnchor='if(compatibility.compatible&&timing.valid&&!timing.blocking&&!timing.executableNow)';assert(materialAnchor,'DEFINITION_COMPATIBILITY_MATERIAL_FAULT_ANCHOR_ORACLE');
 for(const [caseId,before,after,mutate,oracle]of [['current-reviewed-profile-check-omitted',profileAnchor,'if(false)',envelope=>changeDefinitionSupport(envelope,report=>report.test.semanticSha256='0'.repeat(64)),'DEFINITION_COMPATIBILITY_REVIEW_PROFILE_FAULT_ORACLE'],['complete-negative-account-check-omitted',materialAnchor,'if(false)void 0;',envelope=>changeDefinitionSupport(envelope,report=>report.knownInvalidCase={evidenceRef:{tempKey:'negative-fixture'}}),'DEFINITION_COMPATIBILITY_NEGATIVE_ACCOUNT_FAULT_ORACLE']]){assert(sources['workflow-engine.js'].includes(before),'DEFINITION_COMPATIBILITY_FAULT_ANCHOR_ORACLE: '+caseId);const r=runtime({...sources,'workflow-engine.js':sources['workflow-engine.js'].replace(before,after)}),f=await definitionCompatibilitySeed(r,{family:'failureTests',prefixDirectory}),envelope=r.copy(f.envelope);mutate(envelope);const done=await submitDefinitionCompatibilityFile(r,f,envelope);let caught;try{assert.equal(done.prepared.validation.valid,false,oracle);}catch(error){caught=error;}assert(caught?.code==='ERR_ASSERTION'&&caught.message.includes(oracle),'DEFINITION_COMPATIBILITY_INTENDED_MUTANT_ORACLE: '+caseId);assert.equal(done.prepared.validation.valid,true);observations.push({case:'fault-'+caseId,faultDetected:true,intendedOracle:oracle,invalidProducerAdmittedByMutant:true,mutationBoundary:'Exact runtime source override; no working-tree source mutation or operator acceptance.'});}
 assert(sources['workflow-engine.js'].includes(futureAnchor));const r=runtime({...sources,'workflow-engine.js':sources['workflow-engine.js'].replace(futureAnchor,'if(timing.valid&&!timing.blocking&&!timing.executableNow)')}),legacy=readDefinitionLegacyFixture('verification/deferred-definition-compatibility-legacy-fixture-20261005.json',r.runtime.closedLoopHash).cohorts.failureTests,p=r.copy(legacy.project);await restoreArtifactFixture(r.store,legacy.artifacts);await hydrateRetainedPromptContexts(r,p,legacy.contextFiles);const future=r.engine.deferredExecutionPlan(p,8).future;let caught;try{assert.equal(future.some(row=>row.subjectId===legacy.targetId),false,'DEFINITION_COMPATIBILITY_UNKNOWN_BEFORE_FUTURE_FAULT_ORACLE');}catch(error){caught=error;}assert(caught?.code==='ERR_ASSERTION'&&caught.message.includes('DEFINITION_COMPATIBILITY_UNKNOWN_BEFORE_FUTURE_FAULT_ORACLE'));observations.push({case:'fault-unproven-definition-treated-as-future',faultDetected:true,intendedOracle:'DEFINITION_COMPATIBILITY_UNKNOWN_BEFORE_FUTURE_FAULT_ORACLE',unprovenDefinitionInFutureByMutant:true,mutationBoundary:'Exact runtime shared planner override on retained actual fresh83 legacy failure fixture; no admission or execution claim.'});return observations;
}
// Integrate on an already accepted external-future-failure control.
// Independent disposable canonical counterfactuals test the shared predicate;
// no actual external review or full Stage13 completion is asserted.
function negativeRequirementCompatibilityControls(r,f,done,subject){
 const h=r.runtime.closedLoopHash;
const p=r.copy(done.p),test=r.engine.records(p,'tests').find(row=>row.id===f.testId),propositions=r.engine.records(p,'propositions').filter(row=>r.engine.recordValue(test,'TARGET_PROPOSITION_IDS').includes(row.id));assert(propositions.length);
for(const row of propositions){row.fields.CONTRADICTION_STATUS=row.CONTRADICTION_STATUS='CONTRADICTED';r.engine.refreshRecordHashes(row,'propositions');}
const state=r.engine.deferredDefinitionCompatibilityState(p,r.engine.records(p,'failureTests').find(row=>row.id===subject.id),'failureTests');
const result={schema:'closed-loop-negative-execution-compatibility-counterexample/1',conformingControl:true,observed:state.compatible,expected:true,issues:state.issues,boundary:'Documented equivalent isolates the exact application-derived governing proposition CONTRADICTION_STATUS observed by the actual operator 7→10→12 journey. Actual reserved ZIP/file/operator/store/reload establishes definition first; only derived proposition status is injected in a disposable clone. This is a shared compatibility calculation counterexample, not a completed Stage13 or real actor journey.',basis:'A failing/variable actual governing requirement outcome is separate from whether a preserved negative-fixture definition maps to its reviewed actual input and expected result. Approved Step2 and PRE/POST separation; material support contradictions remain owning controls.'};
{
 assert.equal(state.compatible,true,'NEGATIVE_REQUIREMENT_COMPATIBILITY_ORACLE');
 const q=r.copy(p),currentSubject=r.engine.records(q,'failureTests').find(row=>row.id===subject.id),create=(family,fields)=>canonicalFixtureRecord({engine:r.engine,schema:r.runtime.closedLoopWorkflowSchema},q,family,r.copy(fields),{stage:12}),accountId=state.binding.knownInvalidCase.evidenceId;
 const observation=create('observationRecords',{SUBJECT_ID:f.testId,SOURCE_EVIDENCE_IDS:[accountId],FRESHNESS_STATUS:'CURRENT',EPISTEMIC_BASIS:'EXTERNALLY_SUPPORTED',EXTERNAL_OR_AGENT_OBSERVED_VALUE:'{"determination":"VIOLATED"}',INPUT_IDENTITIES_AND_HASHES:[{valueSha256:h.sha256Text('VERIFIED')}]}),observationId=observation.id;
 const negative=r.engine.deferredDefinitionCompatibilityState(q,currentSubject,'failureTests');assert.equal(negative.compatible,true,'EXPECTED_NEGATIVE_SUPPORT_IS_NOT_CONTRADICTION_ORACLE');
 for(const relation of ['ESTABLISHES','REFUTES'])create('entailmentReviews',{OBSERVATION_ID:observationId,TARGET_PROPOSITION_ID:propositions[0].id,TARGET_LEAF_ID:'same-original-case',ACCEPTED_STATUS:'ACCEPTED',ACCEPTED_RELATION:relation});
 const contradiction=r.engine.deferredDefinitionCompatibilityState(q,currentSubject,'failureTests');assert.equal(contradiction.compatible,false,'SAME_INPUT_SUPPORT_CONTRADICTION_ORACLE');assert(contradiction.issues.some(row=>row.code==='CONTRADICTED_COMPATIBILITY_SUPPORT'));
 observation.fields.EXTERNAL_OR_AGENT_OBSERVED_VALUE=observation.EXTERNAL_OR_AGENT_OBSERVED_VALUE='{"determination":"UNKNOWN"}';r.engine.refreshRecordHashes(observation,'observationRecords');
 const unknown=r.engine.deferredDefinitionCompatibilityState(q,currentSubject,'failureTests');assert.equal(unknown.compatible,false,'UNKNOWN_MANDATORY_SUPPORT_ORACLE');assert(unknown.issues.some(row=>row.code==='UNRESOLVED_COMPATIBILITY_OBSERVATION'));
 result.supportControls={acceptedNegative:true,sameInputContradictionRejected:true,unknownMandatorySupportRejected:true,boundary:'Independently specified canonical observation/entailment counterfactual fixtures on the exact support account. These isolated state controls assert the production shared predicate; they do not assert an actual external review occurred.'};
}
 return result;
}
// Integrate with existing due-stage owner; sources are frozen by that verifier.
// Retained synthetic extension records have no claimed prior actor provenance.
async function retainedCompatibilityStorageControls(sourceOverrides,prefixDirectory,acceptedControl){
 const observations=[],plain=value=>JSON.parse(JSON.stringify(value));
for(const variant of ['missing','UNKNOWN','malformed']){
 const r=runtime(sourceOverrides),f=await definitionCompatibilitySeed(r,{family:'failureTests',prefixDirectory}),p=r.copy(f.p),proposal=f.envelope.records.failureTests[0],fields=r.copy(proposal.fields);
 if(variant==='missing')delete fields.EXECUTION_COMPATIBILITY;
 else if(variant==='UNKNOWN')fields.EXECUTION_COMPATIBILITY.actualTargetCompatibility='UNKNOWN';
 else fields.EXECUTION_COMPATIBILITY=['preserved prior extension'];
 const relations=Object.fromEntries(Object.entries(proposal.relationships).map(([key,ref])=>[key,ref.recordId]));
 const row=canonicalFixtureRecord({engine:r.engine,schema:r.runtime.closedLoopWorkflowSchema},p,'failureTests',fields,{relationships:relations,source:'RETAINED_UNPROVEN_SYNTHETIC_FIXTURE'}),id=row.id,exact=r.copy(row.fields.EXECUTION_COMPATIBILITY??null),hadCompatibility=Object.hasOwn(row.fields,'EXECUTION_COMPATIBILITY');
 row.fields.RETAINED_EXTENSION=row.RETAINED_EXTENSION=r.copy({ordered:['second','first','second'],exactString:'  retained \n spacing  ',nested:{z:'last key',a:'first key'}});r.engine.refreshRecordHashes(row,'failureTests');
 const extension=r.copy(row.fields.RETAINED_EXTENSION),priorRaw=p.projectData.rawResponses.map(raw=>({id:raw.rawResponseId,text:raw.completeRawResponse,sha256:raw.sha256}));
 const preserves=state=>{const retained=r.engine.records(state,'failureTests').find(item=>item.id===id);assert(retained);assert.equal(Object.hasOwn(retained.fields,'EXECUTION_COMPATIBILITY'),hadCompatibility);assert.deepEqual(plain(retained.fields.EXECUTION_COMPATIBILITY??null),plain(exact));assert.deepEqual(plain(retained.fields.RETAINED_EXTENSION),plain(extension));assert.equal(retained.id,id);assert.deepEqual(plain(state.projectData.rawResponses.map(raw=>({id:raw.rawResponseId,text:raw.completeRawResponse,sha256:raw.sha256}))),plain(priorRaw));return retained;};
 assert.equal(r.engine.deferredDefinitionCompatibilityRecordPolicy(p,row,'failureTests').retainedUnproven,true);
 let saved=await r.store.writeProject(p,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
 const checkpoint=(await r.store.historyList(p.job.JOB_ID)).activeId,reloaded=await r.store.readProject(p.job.JOB_ID),retained=r.engine.records(reloaded,'failureTests').find(item=>item.id===id);
 preserves(reloaded);assert.equal(r.store.validateProjectIntegrity(reloaded).valid,true);
 const state=r.engine.deferredDefinitionCompatibilityState(reloaded,retained,'failureTests');assert.equal(state.compatible,false);assert.equal(r.engine.deferredExecutionPlan(reloaded,7).future.some(item=>item.subjectId===id),false);assert(r.engine.deferredExecutionPlan(reloaded,7).blockers.some(item=>item.subjectId===id));assert.equal(r.engine.gate(7,reloaded).complete,false);
 const action=r.engine.operationalNextAction(reloaded,7);assert.equal(action.correctionTarget?.kind,'DEFERRED_DEFINITION_COMPATIBILITY');assert.equal(action.correctionTarget.recordId,id);
 const archive=await r.store.exportPackage(p.job.JOB_ID),fresh=runtime(sourceOverrides),imported=await fresh.store.importPackage(archive),importedRow=fresh.engine.records(imported,'failureTests').find(item=>item.id===id);
 preserves(imported);assert.equal(fresh.engine.deferredDefinitionCompatibilityState(imported,importedRow,'failureTests').compatible,false);
 const restored=(await r.store.restoreCheckpoint(p.job.JOB_ID,checkpoint,{expectedProjectRevision:saved.revision})).project,restoredRow=r.engine.records(restored,'failureTests').find(item=>item.id===id);
 preserves(restored);assert.equal(r.engine.deferredDefinitionCompatibilityState(restored,restoredRow,'failureTests').compatible,false);assert.equal(restoredRow.rawResponseId,undefined);
 observations.push({case:'retained-'+variant,retainedUnproven:true,syntheticLegacyBoundary:'Prior field extension with absent author provenance; not a claim that a real pre-/84 actor created this fixture.',preservedCompatibility:exact,preservedUnknownExtension:extension,priorRawResponsesPreserved:priorRaw.length,canonicalObjectOrdering:'Object property order may sort under canonical export; exact STRINGs, array order, presence, values, IDs and existing raw response bytes remain asserted.',writeReloadImportRestore:true,currentCompatibility:'UNKNOWN',owningGateBlocked:true,normalCorrectionTarget:id,rawRetained:false,definitionIdentityPreserved:true});
}
{
 const {r,done}=acceptedControl;
 const id=r.engine.records(done.p,'failureTests').find(row=>row.rawResponseId===done.rawResponseId).id,checkpoint=(await r.store.historyList(done.p.job.JOB_ID)).activeId,raw=done.prepared.rawRecord.completeRawResponse;
 const archive=await r.store.exportPackage(done.p.job.JOB_ID),fresh=runtime(sourceOverrides),imported=await fresh.store.importPackage(archive),importedSubject=fresh.engine.records(imported,'failureTests').find(row=>row.id===id);
 const importState=fresh.engine.deferredDefinitionCompatibilityState(imported,importedSubject,'failureTests');assert.notEqual(imported.historyActivationId,done.p.historyActivationId);assert.equal(importState.compatible,false,'PACKAGE_IMPORT_CHANGED_ACTIVATION_ORACLE');assert(importState.issues.some(item=>item.code==='STALE_DEFINITION_COMPATIBILITY_AUTHORITY'));assert.equal(fresh.store.validateProjectIntegrity(imported,{verifyDerived:false}).valid,true);const displayed=fresh.copy(imported);fresh.engine.recalculate(displayed);assert.equal(displayed.stages[7].gate.complete,false);assert.equal(fresh.store.validateProjectIntegrity(displayed).valid,true);assert.equal(fresh.engine.operationalNextAction(imported,7).correctionTarget.recordId,id);assert.equal(imported.projectData.rawResponses.find(row=>row.rawResponseId===done.rawResponseId).completeRawResponse,raw);
 const restored=(await r.store.restoreCheckpoint(done.p.job.JOB_ID,checkpoint,{expectedProjectRevision:done.p.revision})).project,subject=r.engine.records(restored,'failureTests').find(row=>row.id===id),state=r.engine.deferredDefinitionCompatibilityState(restored,subject,'failureTests');
 assert.equal(state.compatible,false,'HISTORY_ACTIVATION_CURRENT_AUTHORITY_ORACLE');assert(state.issues.some(item=>item.code==='STALE_DEFINITION_COMPATIBILITY_AUTHORITY'));assert.equal(r.store.validateProjectIntegrity(restored,{verifyDerived:false}).valid,true);assert.equal(r.engine.operationalNextAction(restored,7).correctionTarget.recordId,id);assert.equal(restored.projectData.rawResponses.find(row=>row.rawResponseId===done.rawResponseId).completeRawResponse,raw);
 observations.push({case:'accepted-definition-history-activation',currentBeforeActivationCompatible:true,importCreatesNewActivation:true,importedPriorAuthorityBlocked:true,importedCorrectionDiscoverable:true,basicReadIntegrity:true,currentProjectionRecomputedBlocked:true,historicalCachedProjectionNotPromoted:true,restoredIntegrity:true,changedActivationInvalidatesPriorAuthority:true,rawPreserved:true,currentCorrectionDiscoverable:true});
}
 return observations;
}

async function definitionCompatibilityClockReplayControl(sources,prefixDirectory){
 assert(prefixDirectory,'DERIVED_PREFIX_CLOCK_DIRECTORY_ORACLE');
 const seed=JSON.parse(fs.readFileSync(path.join(prefixDirectory,'prefix-stage07.json'),'utf8'));
 const reports=seed.project.projectData.environmentManifests.map(row=>row.fields?.EXTERNAL_CLAIMS||row.EXTERNAL_CLAIMS).filter(report=>report?.request?.targetFamily==='sourceSearchContracts');
 assert.equal(reports.length,1,'DERIVED_PREFIX_SOURCE_CAPABILITY_ORACLE');
 const until=Date.parse(reports[0].validUntil);
 assert(Number.isFinite(until),'DERIVED_PREFIX_SOURCE_CAPABILITY_ORACLE');
 const expiredInstant=new Date(until+1).toISOString(),r=runtime(sources);
 const ExpiredDate=class extends Date {constructor(...args){super(...(args.length?args:[expiredInstant]));}static now(){return Date.parse(expiredInstant);}};
 r.runtime.Date=ExpiredDate;
 const expired=r.engine.gate(2,r.copy(seed.project));
 assert.equal(expired.complete,false,'DERIVED_PREFIX_ACTUAL_EXPIRY_ORACLE');
 assert(expired.reasons.some(reason=>reason.includes('Register current source-search performer')),'DERIVED_PREFIX_ACTUAL_EXPIRY_ORACLE');
 const f=await definitionCompatibilitySeed(r,{family:'failureTests',prefixDirectory});
 const replayInstant=derivedDiagnosticPrefixInstant(seed);
 assert.equal(r.runtime.Date.now(),Date.parse(replayInstant),'DERIVED_PREFIX_REPLAY_CLOCK_ORACLE');
 assert.equal(r.engine.gate(2,f.p).complete,true,'DERIVED_PREFIX_SNAPSHOT_PREREQUISITE_ORACLE');
 r.runtime.Date=ExpiredDate;
 assert.equal(r.engine.gate(2,f.p).complete,false,'DERIVED_PREFIX_EXPIRY_STILL_ENFORCED_ORACLE');
 return {case:'derived-prefix-recorded-clock-replay',expiredAtUtc:expiredInstant,replayedAtUtc:replayInstant,expiredCurrentGateBlocked:true,recordedSnapshotGateComplete:true,realExpiryGuardRetained:true,synthetic:true,actualBrowser:false};
}

// Each admission case builds a fresh runtime seeded from a 20-35 MB prefix project, and a finished case's runtimes stay
// reachable for seconds while their async chains unwind; run back to back on one process they exceeded the hosted 4 GB heap
// (run 41164082869). Collect garbage until the heap settles between cases; the cases and oracles are unchanged.
// A value created inside a case's isolated realm keeps that whole realm
// reachable through its prototype chain: its compiled sources, engine state and
// every stored project row. Retained observations therefore cross back into the
// host realm as the plain data the emitted report already represents.
const detachObservation=value=>JSON.parse(JSON.stringify(value));
function hostObservations(){const list=[];list.push=(...items)=>Array.prototype.push.apply(list,items.map(detachObservation));return list;}
export async function verifyDefinitionCompatibility({onlyCase=null,witnessDirectory=null,prefixDirectory=null,generateLegacyFixture=false}={}){
 const names=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'],sources=Object.fromEntries(names.map(name=>[name,fs.readFileSync(name,'utf8')])),hashRuntime=runtime(sources),sourceHashes=Object.fromEntries(names.map(name=>[name,hashRuntime.runtime.closedLoopHash.sha256Text(sources[name])])),observations=hostObservations();
 if(!onlyCase||onlyCase==='clock-replay')observations.push(await definitionCompatibilityClockReplayControl(sources,prefixDirectory));
 const controls=[['external-future-regression',{family:'regressions'}],['native-future-regression',{family:'regressions',native:true}],['external-future-failure',{family:'failureTests'}],['zero-byte-future-failure',{family:'failureTests',byteBackedFixture:true,zeroByte:true,knownInvalidCase:'The exact preserved attachment contains zero bytes, so it differs from the required complete nine-byte VERIFIED followed by LF. This attributable negative account binds the actual empty artifact to the reviewed complete-content comparison; no future execution is claimed.',compatibility:deferredCompatibilityFixtureValues('failureTests',{actualTarget:'The exact zero-byte preserved artifact and independently reviewed complete-content target comparison.',rationale:'Preserve the actual empty Blob and identity; zero bytes differ from the required nine-byte VERIFIED plus LF value and must be rejected when this complete-content test is legitimately due.'})}],['native-owning-failure-execution',{family:'failureTests',native:true,byteBackedFixture:true,operation:'EXECUTE_FAILURE_TEST'}],['owning-regression-execution',{family:'regressions',operation:'EXECUTE_REGRESSION'}],['corrected-iteration-regression-author',{family:'regressions',stage:17,operation:'REGRESSION'}],['lossless-capacity-and-normalizer',{family:'regressions',testKey:'compat-capacity-regressions',capacity:true,fixtureValue:'X'.repeat(199900),knownInvalidCase:'The exact preserved 199900-character ASCII X fixture differs from the governing nine-byte VERIFIED followed by LF. This complete original negative string and current reviewed complete-content comparison establish the attributable negative case; no future execution is claimed.'.padEnd(200000,' '),compatibility:Object.fromEntries(Object.entries({...deferredCompatibilityFixtureValues('regressions',{actualTarget:'The exact preserved199900-character ASCII X fixture and current published complete-content target contract.'.padEnd(100000,' '),rationale:'The full negative string differs from the required nine bytes; actual PRE must fail and a distinct exact corrected target must pass while preserving the original fixture.'.padEnd(110000,' ')}),preCorrectionFailureMeaning:'The original199900-character ASCII X target differs from the required nine-byte literal, so actual PRE_CORRECTION must be VIOLATED.',postCorrectionSuccessMeaning:'A distinct corrected target containing exactly VERIFIED followed by LF matches all nine bytes, so actual POST_CORRECTION must be SATISFIED with the original negative string preserved.'}).reverse())}]];
 for(const [caseId,options]of controls){if(onlyCase&&caseId!==onlyCase)continue;const r=runtime(sources),f=await definitionCompatibilitySeed(r,{...options,prefixDirectory});if(options.capacity){f.envelope.evidence=f.envelope.evidence.filter(row=>row.temporaryKey!=='negative-fixture');f.envelope.records.regressions[0].evidenceRefs=f.envelope.records.regressions[0].evidenceRefs.filter(key=>key!=='negative-fixture');changeDefinitionSupport(f.envelope,report=>{report.fixture={literal:{definitionField:'FAILURE_FIXTURE'}};report.supportingEvidenceRefs=report.supportingEvidenceRefs.filter(ref=>ref.tempKey!=='negative-fixture');});assert(Buffer.byteLength(JSON.stringify(f.envelope),'utf8')<=r.runtime.closedLoopWorkflowSchema.DEFAULT_RESOURCE_LIMITS.maxRawResponseBytes);assert(f.envelope.evidence.every(row=>row.content.length<=r.runtime.closedLoopWorkflowSchema.DEFAULT_RESOURCE_LIMITS.maxTextFieldLength));}const returnedAttachments=options.byteBackedFixture?await definitionCompatibilityReturnedFixture(r,f,f.envelope,options):[],done=await submitDefinitionCompatibilityFile(r,f,f.envelope,{accept:true,returnedAttachments}),subject=r.engine.records(done.p,f.family).find(row=>row.rawResponseId===done.rawResponseId),state=r.engine.deferredDefinitionCompatibilityState(done.p,subject,f.family),plan=r.engine.deferredExecutionPlan(done.p,Math.max(f.stage+1,r.runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS[f.family].stage+1));
  assert.equal(state.compatible,true,'DEFINITION_COMPATIBILITY_RESTORED_SUPPORT_ORACLE: '+JSON.stringify(state.issues));assert.equal(state.basis,'EXTERNALLY_SUPPORTED');if(options.byteBackedFixture){assert.equal(state.fixture.kind,'ARTIFACT');if(options.zeroByte)assert.equal(state.fixture.byteSize,0);if(options.native)assert.equal(state.mechanicalAssessment.fixtureInputCompatibility,'UNKNOWN','DEFINITION_COMPATIBILITY_QUALIFIED_NATIVE_FALLBACK_ORACLE');}assert(plan.future.some(row=>row.subjectId===subject.id),'DEFINITION_COMPATIBILITY_FUTURE_ORACLE');assert.equal(r.engine.records(done.p,'regressionExecutions').length,f.executionCount,'DEFINITION_COMPATIBILITY_NO_EARLY_EXECUTION_ORACLE');assert.equal(r.engine.recordValue(r.engine.records(done.p,'tests').find(row=>row.id===f.testId),'EXECUTION_MODE'),options.native?'APPLICATION_DETERMINISTIC':'INDEPENDENT_AGENT_REVIEW','DEFINITION_COMPATIBILITY_EXECUTOR_PRESERVATION_ORACLE');
  assert.deepEqual(r.copy(f.manifest.contextManifest.deferredDefinitionTestProfiles),r.copy(f.prompt.contextManifest.deferredDefinitionTestProfiles),'DEFINITION_COMPATIBILITY_PUBLISHED_PROFILE_ORACLE');if(options.capacity){const value=f.envelope.records.regressions[0].fields.EXECUTION_COMPATIBILITY,entry=done.p.projectData.extractionManifests.flatMap(row=>row.entries||[]).find(row=>row.canonicalRecordId===subject.id&&row.canonicalField==='EXECUTION_COMPATIBILITY');assert(entry);assert.equal(entry.normalizerUsed,r.runtime.closedLoopWorkflowSchema.DEFERRED_DEFINITION_COMPATIBILITY_CONTRACT.version);assert.equal(entry.rawValueHash,r.runtime.closedLoopHash.sha256Value(r.copy(value)));assert.equal(JSON.stringify(entry.normalizedValue),JSON.stringify(value));assert.equal(JSON.stringify(subject.fields.EXECUTION_COMPATIBILITY),JSON.stringify(value));assert.equal(r.engine.recordValue(subject,'FAILURE_FIXTURE'),options.fixtureValue);assert.equal(done.prepared.rawRecord.completeRawResponse,done.text);}observations.push({case:caseId,stage:f.stage,operation:f.operation,prefixSha256:f.prefixSha256,compatible:true,basis:state.basis,authorRawResponseId:done.rawResponseId,definitionId:subject.id,futureVisible:true,earlyExecutions:0,operatorAccepted:true,reloadedIntegrity:true,responseSha256:done.responseSha256,packageSha256:f.packageSha256,...(options.capacity?{compatibilityStringLengths:[100000,110000],fixtureLength:199900,accountLength:200000,rawByteSize:Buffer.byteLength(done.text,'utf8'),losslessRegisteredNormalizer:true}:{}),prerequisiteBoundary:f.prerequisiteBoundary});if(!onlyCase&&caseId==='external-future-failure'){observations.push({...negativeRequirementCompatibilityControls(r,f,done,subject),case:'negative-outcome-current-support-assessment',independentSharedPredicateControls:4});observations.push(...await retainedCompatibilityStorageControls(sources,prefixDirectory,{r,done}));}
 }
 if(!onlyCase||onlyCase==='fault-controls')observations.push(...await definitionCompatibilityFaultControls(sources,prefixDirectory));
 if(!onlyCase||onlyCase==='legacy-failure-recovery')observations.push(await definitionCompatibilityLegacyRecovery(sources,prefixDirectory,{generateLegacyFixture}));
 if(!onlyCase||onlyCase==='legacy-regression-recovery')observations.push(await definitionCompatibilityRetainedRegressionRecovery(sources));
 if(!onlyCase||onlyCase==='admission-negatives'||onlyCase.startsWith('negative:')){
  if(!onlyCase||onlyCase==='admission-negatives'){const r=runtime(sources),f=await definitionCompatibilitySeed(r,{prefixDirectory}),envelope=r.copy(f.envelope),row=envelope.records.regressions[0];delete row.relationships.EXECUTION_TEST_ID;delete row.fields.EXECUTION_COMPATIBILITY;Object.assign(row.fields,{VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:15,REQUIRED_BY_STAGE:15,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false});row.evidenceRefs=['negative-fixture'];envelope.evidence=envelope.evidence.slice(0,1);const immediate=await submitDefinitionCompatibilityFile(r,f,envelope,{accept:true});assert.equal(r.engine.deferredDefinitionCompatibilityState(immediate.p,r.engine.records(immediate.p,'regressions').find(item=>item.rawResponseId===immediate.rawResponseId),'regressions').required,false,'DEFINITION_COMPATIBILITY_IMMEDIATE_EXEMPTION_ORACLE');observations.push({case:'ordinary-immediate-owner-control',operatorAccepted:true,reloadedIntegrity:true,compatibilityRequired:false});}
  const changeReport=changeDefinitionSupport;
  const negativeCases=[
   ['missing-compatibility',e=>delete e.records.regressions[0].fields.EXECUTION_COMPATIBILITY],['declared-unknown',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY.actualTargetCompatibility='UNKNOWN'],['declared-false',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY.outcomeCompatibility='FALSE'],['null-compatibility',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY=null],['array-compatibility',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY=[]],['wrong-nested-type',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY.rationale=['claim']],['missing-outcome-meaning',e=>delete e.records.regressions[0].fields.EXECUTION_COMPATIBILITY.preCorrectionFailureMeaning],['extra-property',e=>e.records.regressions[0].fields.EXECUTION_COMPATIBILITY.unpublished=true],
   ['future-without-execution-test',e=>delete e.records.regressions[0].relationships.EXECUTION_TEST_ID],['primary-unknown-authority',e=>e.evidence.find(row=>row.temporaryKey==='definition-support').authorityType='UNKNOWN'],['support-unknown-authority',e=>e.evidence.find(row=>row.temporaryKey==='known-invalid-account').authorityType='UNKNOWN'],['raw-material-only-negative-account',e=>e.evidence.find(row=>row.temporaryKey==='known-invalid-account').content='VERIFIED'],['generic-successful-support',e=>{e.evidence[0].content='A generic ordinary observation succeeded.';changeReport(e,report=>report.supportingEvidenceRefs=[{tempKey:'negative-fixture'}]);}],['missing-support-report',e=>{e.evidence.pop();e.records.regressions[0].evidenceRefs=e.records.regressions[0].evidenceRefs.filter(key=>key!=='definition-support');}],['self-support-report',e=>changeReport(e,report=>report.supportingEvidenceRefs=[{tempKey:'definition-support'}])],['wrong-definition',e=>changeReport(e,report=>report.definition={tempKey:'unrelated-definition'})],['wrong-test-family',(e,f)=>changeReport(e,report=>report.test.recordId=f.reqId)],['stale-reviewed-test-hash',e=>changeReport(e,report=>report.test.semanticSha256='0'.repeat(64))],['stale-input-contract-hash',e=>changeReport(e,report=>report.test.inputContractSha256='0'.repeat(64))],['changed-literal-fixture',e=>changeReport(e,report=>report.fixture.literal.value='unrelated fixture')],['wrong-fixture-reference-family',(e,f)=>changeReport(e,report=>report.fixture={artifactRef:{recordId:f.reqId}})],['wrong-defect-reference-family',(e,f)=>changeReport(e,report=>report.defectRef={recordId:f.testId})],['wrong-support-reference-family',(e,f)=>changeReport(e,report=>report.supportingEvidenceRefs=[{recordId:f.testId}])],['null-optional-defect',e=>changeReport(e,report=>report.defectRef=null)],['unknown-support-key',e=>changeReport(e,report=>report.unpublished=true)],['artifact-material-only-negative-account',e=>changeReport(e,report=>report.knownInvalidCase={evidenceRef:{tempKey:'negative-fixture'}}),{native:true,byteBackedFixture:true}],['zero-byte-wrapper-only-negative-account',e=>changeReport(e,report=>report.knownInvalidCase={evidenceRef:{tempKey:'negative-fixture'}}),{family:'failureTests',byteBackedFixture:true,zeroByte:true}],['unverified-required-fixture-bytes',null,{native:true,byteBackedFixture:true}]
  ];
  // The published closed-object shape preflight rejects malformed compatibility
  // values before semantic admission; require its exact owning code and path.
  const compatibilityPath='/records/regressions/0/fields/EXECUTION_COMPATIBILITY',expectedShapePaths={
   'null-compatibility':compatibilityPath,'array-compatibility':compatibilityPath,'wrong-nested-type':compatibilityPath+'/rationale','missing-outcome-meaning':compatibilityPath+'/preCorrectionFailureMeaning','extra-property':compatibilityPath+'/unpublished'
  };
  const expectedNegativeCodes={
   'missing-compatibility':'MISSING_DEFERRED_DEFINITION_COMPATIBILITY','declared-unknown':'UNPROVEN_DEFERRED_DEFINITION_COMPATIBILITY','declared-false':'UNPROVEN_DEFERRED_DEFINITION_COMPATIBILITY','null-compatibility':'PROHIBITED_NULL','array-compatibility':'WRONG_VALUE_TYPE','wrong-nested-type':'WRONG_VALUE_TYPE','missing-outcome-meaning':'MISSING_REQUIRED_FIELD','extra-property':'UNKNOWN_PROPERTY','future-without-execution-test':'CURRENT_EXECUTION_TEST_REQUIRED','primary-unknown-authority':'INSUFFICIENT_COMPATIBILITY_AUTHOR_REPORT','support-unknown-authority':'INSUFFICIENT_COMPATIBILITY_SUPPORT','raw-material-only-negative-account':'NEGATIVE_CASE_ACCOUNT_IS_ONLY_FIXTURE','generic-successful-support':'ATTRIBUTABLE_NEGATIVE_CASE_REQUIRED','missing-support-report':'EXACT_COMPATIBILITY_SUPPORT_REQUIRED','self-support-report':'UNAVAILABLE_COMPATIBILITY_SUPPORT','wrong-definition':'EXACT_COMPATIBILITY_SUPPORT_REQUIRED','wrong-test-family':'STALE_COMPATIBILITY_TEST_PROFILE','stale-reviewed-test-hash':'STALE_COMPATIBILITY_TEST_PROFILE','stale-input-contract-hash':'STALE_COMPATIBILITY_TEST_PROFILE','changed-literal-fixture':'CHANGED_COMPATIBILITY_FIXTURE','wrong-fixture-reference-family':'UNAVAILABLE_COMPATIBILITY_FIXTURE','wrong-defect-reference-family':'UNAVAILABLE_COMPATIBILITY_DEFECT','wrong-support-reference-family':'UNAVAILABLE_COMPATIBILITY_SUPPORT','null-optional-defect':'INVALID_COMPATIBILITY_SUPPORT_TYPE','unknown-support-key':'UNKNOWN_COMPATIBILITY_SUPPORT_PROPERTY','artifact-material-only-negative-account':'NEGATIVE_CASE_ACCOUNT_IS_ONLY_FIXTURE','zero-byte-wrapper-only-negative-account':'NEGATIVE_CASE_ACCOUNT_IS_ONLY_FIXTURE','unverified-required-fixture-bytes':'RETURNED_ARTIFACT_BYTES_UNVERIFIED'
  };
  for(const [caseId,mutate,options={},beforeSubmit]of negativeCases){if(onlyCase?.startsWith('negative:')&&caseId!==onlyCase.slice('negative:'.length))continue;const r=runtime(sources),f=await definitionCompatibilitySeed(r,{...options,prefixDirectory}),envelope=r.copy(f.envelope);mutate?.(envelope,f);if(beforeSubmit)await beforeSubmit(r,f);const returnedAttachments=options.byteBackedFixture?await definitionCompatibilityReturnedFixture(r,f,envelope,options):[],count=r.engine.records(f.p,f.family).length,done=await submitDefinitionCompatibilityFile(r,f,envelope,{returnedAttachments,...(caseId==='unverified-required-fixture-bytes'?{beforePrepare:async captured=>{const raw=captured.project.projectData.rawResponses.find(row=>row.rawResponseId===captured.rawRecord.rawResponseId),file=raw.files.find(row=>row.attachmentSlotId===envelope.attachments[0].attachmentSlotId);assert(file);await r.store.deleteArtifact(file.artifactId||file.canonicalArtifactId,f.p.job.JOB_ID);}}:{})});
   assert.equal(done.prepared.validation.valid,false,'DEFINITION_COMPATIBILITY_ADMISSION_ORACLE: '+caseId);assert(expectedNegativeCodes[caseId],'DEFINITION_COMPATIBILITY_NEGATIVE_CODE_DECLARATION_ORACLE: '+caseId);assert(done.prepared.validation.issues.some(row=>row.code===expectedNegativeCodes[caseId]),'DEFINITION_COMPATIBILITY_OWNING_REJECTION_CODE_ORACLE: '+caseId+' '+JSON.stringify(done.prepared.validation.issues));if(expectedShapePaths[caseId])assert(done.prepared.validation.issues.some(row=>row.code===expectedNegativeCodes[caseId]&&row.path===expectedShapePaths[caseId]),'DEFINITION_COMPATIBILITY_TYPE_PATH_ORACLE: '+caseId);assert.equal(done.prepared.proposal,null);assert.equal(r.engine.records(done.p,f.family).length,count,'DEFINITION_COMPATIBILITY_NONCANONICAL_ORACLE');assert.equal(done.prepared.rawRecord.status,'VALIDATION_FAILED');observations.push({case:caseId,rejected:true,expectedIssueCode:expectedNegativeCodes[caseId],issueCodes:done.prepared.validation.issues.map(row=>row.code),rawPreserved:true,canonicalDefinitionAdded:false});
  }
  for(const material of (!onlyCase||onlyCase==='admission-negatives'?['test','scope','fixture']:[])){const r=runtime(sources),f=await definitionCompatibilitySeed(r,{native:true,prefixDirectory}),returnedAttachments=material==='fixture'?await definitionCompatibilityReturnedFixture(r,f,f.envelope):[],done=await submitDefinitionCompatibilityFile(r,f,f.envelope,{returnedAttachments}),changed=r.copy(done.p);assert.equal(done.prepared.validation.valid,true);if(material==='test'){const row=r.engine.records(changed,'tests').find(row=>row.id===f.testId);row.fields.PROCEDURE=row.PROCEDURE='Changed reviewed procedure';r.engine.refreshRecordHashes(row,'tests');}else if(material==='scope')changed.job.CURRENT_REQUIREMENTS_VERSION='CHANGED-REQUIREMENTS';else await r.store.deleteArtifact(done.prepared.proposal.tempToCanonical['negative-fixture-bytes'].id,changed.job.JOB_ID);const before=JSON.stringify(changed);assert.throws(()=>r.ingestion.commit(changed,done.prepared.proposal.proposalId),error=>['STALE_PROPOSAL','STALE_SCOPE','INVALID_DEFERRED_DEFINITION_COMPATIBILITY'].includes(error.code),'DEFINITION_COMPATIBILITY_PRECOMMIT_FRESHNESS_ORACLE: '+material);assert.equal(JSON.stringify(changed),before);observations.push({case:'precommit-'+material+'-changed',rejected:true,pendingWorkPreserved:true});}
  const s=runtime(sources).runtime.closedLoopWorkflowSchema;for(const [key,row]of Object.entries(s.STAGE_OPERATION_REGISTRY)){if(!row.deferredSubjectFamily)continue;assert.deepEqual(Array.from(s.operationContract(row.stage,row.operation).agentWritableCollections),['regressionExecutions'],'DEFINITION_COMPATIBILITY_RECEIPT_ONLY_ORACLE: '+key);}for(const operation of ['ROOT_CAUSE','CORRECT'])assert.equal(s.operationContract(17,operation).agentWritableCollections.includes('regressions'),false,'DEFINITION_COMPATIBILITY_WRITER_EXCLUSION_ORACLE');observations.push({case:'closed-writer-and-receipt-permissions',laterReceiptOnlyOperations:Object.values(s.STAGE_OPERATION_REGISTRY).filter(row=>row.deferredSubjectFamily).length,rootCauseAndCorrectExcluded:true});
  if(witnessDirectory){const preFixCommit='e9eb7b23153c5f5925c00412b85ab1845ec103c3',oldSources=Object.fromEntries(names.map(name=>[name,execFileSync('git',['show',preFixCommit+':'+name],{encoding:'utf8',maxBuffer:4*1024*1024})]));observations.push({...await definitionCompatibilityWitness(oldSources,witnessDirectory),preFixCommit,sourceHashes:Object.fromEntries(names.map(name=>[name,hashRuntime.runtime.closedLoopHash.sha256Text(oldSources[name])]))},await definitionCompatibilityWitness(sources,witnessDirectory));}
 }
 const result={schema:'closed-loop-deferred-definition-compatibility-verification/1',passed:true,sourceHashes,fixtureOwnerSha256:hashRuntime.runtime.closedLoopHash.sha256Text(definitionFixtureSource),verifierSha256:hashRuntime.runtime.closedLoopHash.sha256Text(definitionVerifierSource),observations,expected:{supportedFutureAuthorControls:onlyCase?(controls.some(([name])=>name===onlyCase)?1:0):8,immediateControls:onlyCase?(onlyCase==='admission-negatives'?1:0):1,legacyCorrectionControls:onlyCase?(onlyCase.startsWith('legacy-')?1:0):2,producerRejections:onlyCase?(onlyCase==='admission-negatives'?28:onlyCase.startsWith('negative:')?1:0):28,precommitFreshnessRejections:onlyCase?(onlyCase==='admission-negatives'?3:0):3,independentSharedSupportPredicateControls:onlyCase?0:4,retainedUnprovenStorageControls:onlyCase?0:3,supportedActivationStorageControls:onlyCase?0:1,narrowFaultControls:onlyCase?(onlyCase==='fault-controls'?3:0):3,staleTargetConfirmationRejections:onlyCase?(onlyCase==='legacy-failure-recovery'?1:0):1},synthetic:true,actualBrowser:false,realExternalActor:false,boundary:'Production reserved ZIP/issued manifest and context, actual authoritative response Blob staging/readback, capture/admission, actual operator acceptance callback, production transactional store and reload through the declared synthetic adapter. Production-derived synthetic predecessor gates are setup only; no real-human or external-actor journey is claimed.'};
 result.observed={supportedFutureAuthorControls:observations.filter(row=>row.futureVisible&&row.operatorAccepted).length,immediateControls:observations.filter(row=>row.case==='ordinary-immediate-owner-control'&&row.operatorAccepted).length,legacyCorrectionControls:observations.filter(row=>row.exactOldIdentitySuperseded&&row.replacementCompatible).length,producerRejections:observations.filter(row=>row.rejected&&row.canonicalDefinitionAdded===false).length,precommitFreshnessRejections:observations.filter(row=>row.case.startsWith('precommit-')&&row.rejected).length,independentSharedSupportPredicateControls:observations.filter(row=>row.supportControls).reduce((count,row)=>count+Number(row.conformingControl&&row.observed===true)+['acceptedNegative','sameInputContradictionRejected','unknownMandatorySupportRejected'].filter(key=>row.supportControls[key]===true).length,0),retainedUnprovenStorageControls:observations.filter(row=>row.retainedUnproven&&row.writeReloadImportRestore).length,supportedActivationStorageControls:observations.filter(row=>row.case==='accepted-definition-history-activation'&&row.importedPriorAuthorityBlocked&&row.changedActivationInvalidatesPriorAuthority).length,narrowFaultControls:observations.filter(row=>row.faultDetected).length,staleTargetConfirmationRejections:observations.filter(row=>row.staleTargetConfirmationRejected).length};assert.deepEqual(result.observed,result.expected,'DEFINITION_COMPATIBILITY_INDEPENDENT_POPULATION_ORACLE');
 if(onlyCase&&!['admission-negatives','fault-controls'].includes(onlyCase)&&!onlyCase.startsWith('negative:'))assert.equal(observations.length,1,'Unknown focused compatibility case: '+onlyCase);return result;
}
async function smallDeferredFixture(r,{native=false,family='failureTests',executionStage,testOverrides={}}={}){
 assert.equal(Object.keys(testOverrides).length,0,'ADMITTED_DEFERRED_FIXTURE_REVIEWED_CONTRACT_ORACLE: use an actually authored and reviewed cohort for changed predicates.');
 const e=r.engine,stage=executionStage??(family==='regressions'?16:8),prefix=deferredReviewedPrerequisiteFixture(r,family==='regressions'?'nativeStage15':'nativeStage7'),testKey=family==='regressions'?'compat-due-native-regressions':native?(stage===30?'compat-due30-native-failureTests':'compat-due-native-failureTests'):'compat-due-external-failureTests',seedTest=e.recordsForCurrentScope(prefix.project,'tests').find(row=>row.temporaryKey===testKey);assert(seedTest,'ADMITTED_DEFERRED_FIXTURE_REVIEWED_TEST_REQUIRED: '+testKey);
 replayArchivedDeferredFixtureAtRecordedTime(r,prefix);const fixtureArtifactId=native?e.recordValue(seedTest,'EXECUTABLE_INPUT_BINDINGS')?.FIXTURE?.artifactId||e.recordValue(e.recordsForCurrentScope(prefix.project,'tests').find(row=>row.temporaryKey==='compat-due-native-failureTests'),'EXECUTABLE_INPUT_BINDINGS')?.FIXTURE?.artifactId:null;if(native)assert(fixtureArtifactId,'ADMITTED_DEFERRED_FIXTURE_BYTE_BACKED_REVIEW_REQUIRED');
 const admitted=await deferredDefinitionAdmissionFixture(r,{prefix,family,testKey,fixtureArtifactId,tempKey:'owning-admitted-'+family+'-'+stage}),{p,subject,test}=admitted;assert.equal(e.recordValue(subject,'EARLIEST_EXECUTABLE_STAGE'),stage,'ADMITTED_DEFERRED_FIXTURE_UNCHANGED_TIMING_ORACLE');assert.equal(e.recordValue(subject,'REQUIRED_BY_STAGE'),stage);p.activeStage=stage;
 let fixtureBlob,sha,correctionTargetId,correctionTargetBlob,correctionTargetSha;if(native){const fixture=await r.store.getArtifact(fixtureArtifactId,{jobId:p.job.JOB_ID});assert(fixture);fixtureBlob=fixture.blob;sha=fixture.sha256;assert.equal(await fixtureBlob.text(),'VERIFIED');assert.equal(fixture.byteSize,8);}
 if(family==='regressions'){correctionTargetBlob=new Blob(['VERIFIED']);correctionTargetSha=await r.runtime.closedLoopHash.sha256Bytes(correctionTargetBlob);correctionTargetId=e.allocateId(p,'artifacts',r.copy({payload:{purpose:'SYNTHETIC_REGRESSION_PRE_TARGET'}}));e.registerArtifactBytes(p,r.copy({stage:15,artifactId:correctionTargetId,filename:'target.txt',mediaType:'text/plain',byteSize:correctionTargetBlob.size,sha256:correctionTargetSha}));await r.store.putArtifact({artifactId:correctionTargetId,jobId:p.job.JOB_ID,blob:correctionTargetBlob,filename:'target.txt',mediaType:'text/plain'});}
 return {...admitted,stage,fixtureArtifactId,fixtureBlob,sha,correctionTargetId,correctionTargetBlob,correctionTargetSha};
}
// Separate actual affirmative observation for isolated resolver controls. The
// canonical product subject is fixture setup, not finished-product acceptance.
async function smallNativePositiveControl(r,p,test,inputs,{productId=null,activateProduct=true}={}){
 const e=r.engine,product=productId?e.recordsForCurrentScope(p,'products').find(row=>row.id===productId):canonical(r,p,'products',{PRODUCT_VERSION:'SYNTHETIC-FRONTIER-CONTROL'});assert(product,'SYNTHETIC_CURRENT_AFFIRMATIVE_PRODUCT_ORACLE');if(activateProduct)Object.assign(p.job,{CURRENT_PRODUCT_ID:product.id,CURRENT_PRODUCT_VERSION:e.recordValue(product,'PRODUCT_VERSION')});if(!productId){product.scope=e.clone(e.currentScope(p));e.refreshRecordHashes(product,'products');}
 r.runtime.Worker=isolatedVerifierWorkerClass();const actual=await r.runtime.closedLoopTestRuntime.executeTest(e.clone(test),inputs,{}, {transferInputBuffers:true});assert.equal(actual.status,'COMPLETE');assert.equal(actual.determination,'SATISFIED');
 const metadata=Object.values(inputs).map(input=>{const artifact=e.records(p,'artifacts').find(row=>row.id===input.artifactId);assert(artifact);return {artifactId:artifact.id,filename:e.recordValue(artifact,'FILENAME'),byteSize:e.recordValue(artifact,'BYTE_SIZE'),sha256:input.sha256};});
 return e.recordApplicationDeterministicResult(p,r.copy({testId:test.id,productId:product.id,runtimeResult:actual,inputArtifacts:metadata}));
}
async function deferredReservationBoundaries(r){
 replayArchivedDeferredFixtureAtRecordedTime(r);const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,prompts=r.runtime.closedLoopPromptEngine;
 const bindingFields=['OPERATION_RESERVATION_ID','JOB_ID','STAGE','OPERATION','TARGET_SLOT','PACKAGE_ID','PROMPT_ID','SCOPE','EXPECTED_REVISION','RESERVATION_REVISION','CHALLENGE_NONCE','IDEMPOTENCY_KEY','PAYLOAD_HASH'];
 const binding=row=>JSON.stringify(Object.fromEntries(bindingFields.map(key=>[key,e.recordValue(row,key)])));
 const paths=[['EXPORTED','RESPONSE_STAGED','ACCEPTED'],['CANCELLED'],['SUPERSEDED'],['EXPIRED_BY_SCOPE'],['EXPORTED','ORPHANED','RESUMED','RESPONSE_STAGED','REJECTED']];
 const cases=[];
 for(const [family,operation]of [['failureTests','EXECUTE_FAILURE_TEST'],['regressions','EXECUTE_REGRESSION']]){
  const {p,subject,stage}=await deferredDefinitionRestorationFixture(r,{family});
  const definitionBefore=JSON.stringify(subject),prompt=prompts.reserveAndBuildPromptRecord(p,stage,{operation}).prompt;
  assert.equal(prompt.contextManifest.deferredExecutionBinding.subjectId,subject.id,'DEFERRED_RESERVATION_BINDING_ORACLE: the prompt reserved a different definition.');
  const reservation=e.records(p,'operationReservations').find(row=>row.id===prompt.operationReservationId);
  assert(reservation,'DEFERRED_RESERVATION_BINDING_ORACLE: a bound prompt has no reservation.');
  const originalBinding=binding(reservation),observations=[];
  for(const path of paths){
   const row=r.copy(reservation);
   for(const state of path){e.transitionOperationReservation(row,state);assert.equal(binding(row),originalBinding,'DEFERRED_RESERVATION_BINDING_ORACLE: a state transition changed the exact reserved work.');}
   const before=JSON.stringify(row);
   assert.throws(()=>e.transitionOperationReservation(row,'EXPORTED'),/Invalid operation-reservation transition/,'DEFERRED_RESERVATION_TERMINAL_ORACLE: terminal conditional work reopened.');
   assert.equal(JSON.stringify(row),before,'DEFERRED_RESERVATION_TERMINAL_ORACLE: rejected transition mutated terminal work.');
   observations.push({path,terminal:e.recordValue(row,'STATUS'),reopen:'REJECTED_WITHOUT_MUTATION'});
  }
  const row=r.copy(reservation),before=JSON.stringify(row);
  assert.throws(()=>e.transitionOperationReservation(row,'UNKNOWN_STATE'),/Invalid operation-reservation transition/,'DEFERRED_RESERVATION_TERMINAL_ORACLE: undeclared state accepted.');
  assert.equal(JSON.stringify(row),before);
  assert.equal(JSON.stringify(subject),definitionBefore,'DEFERRED_DEFINITION_IMMUTABILITY_ORACLE');
  cases.push({family,stage,operation,observations});
 }
 results.push({case:'DEFERRED_BOUND_RESERVATION_TRANSITIONS',synthetic:true,acceptedIsMetadataOnly:true,cases});
}
async function deferredReceiptJourney(r,path){
 const saved=path?JSON.parse(fs.readFileSync(path,'utf8')):null,small=saved?null:await smallDeferredFixture(r),p=saved?r.copy(saved.project):small.p,e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,prompts=r.runtime.closedLoopPromptEngine,ingestion=r.runtime.closedLoopResponseIngestion;
 if(saved)await restoreArtifactFixture(r.store,saved.artifacts);
 const test=small?.test||e.recordsForCurrentScope(p,'tests').find(row=>e.recordValue(row,'VERIFICATION_PHASE')==='FINAL_PRODUCT_ADVERSARIAL'),stage=Number(e.recordValue(test,'REQUIRED_BY_STAGE')),reqId=e.recordValue(test,'REQ_ID');
 p.activeStage=stage;
 const subject=small?.subject||e.recordsForCurrentScope(p,'failureTests').find(row=>e.recordValue(row,'EXECUTION_TEST_ID')===e.recordId(test,'tests'));assert(subject,'DEFERRED_RECEIPT_ACTUAL_AUTHOR_DEFINITION_REQUIRED');assert.equal(e.deferredDefinitionCompatibilityState(p,subject,'failureTests').compatible,true,'DEFERRED_RECEIPT_AUTHOR_SUPPORT_ORACLE');
 const subjectId=e.recordId(subject,'failureTests'),operation='EXECUTE_FAILURE_TEST',before=JSON.stringify(subject);
 const selected=e.currentDeferredExecution(p,stage,operation);assert.equal(selected.subjectId,subjectId,'DEFERRED_EXECUTION_SELECTION_ORACLE');
 assert(e.gate(stage,p).reasons.some(reason=>reason.includes(subjectId)&&reason.includes('requires FAILURE_VALIDATION')),'DEFERRED_RECEIPT_GATE_ORACLE: unexecuted fixture passed its due gate.');
 assert(e.releaseMetrics(p).finalSelectionReasons.some(reason=>reason.includes(subjectId)),'DEFERRED_RECEIPT_RELEASE_ORACLE: missing deferred proof allowed release.');
 assert(e.terminalPrerequisites(p).reasons.some(reason=>reason.includes(subjectId)),'DEFERRED_RECEIPT_TERMINAL_ORACLE: missing deferred proof allowed terminal delivery.');
 const pr=prompts.reserveAndBuildPromptRecord(p,stage,{operation}).prompt,binding=pr.contextManifest.deferredExecutionBinding;
 assert(pr.prompt.includes('DEFERRED EXECUTION RECEIPT')&&pr.prompt.includes(binding.fixtureSha256),'DEFERRED_HANDOFF_ORACLE');
 const disposable={content:saved?'required verified content':'VERIFIED\n'},original=JSON.stringify(disposable);if(saved){assert.equal(binding.fixture,'EMPTY_OUTPUT','DEFERRED_RECEIPT_REVIEWED_NEGATIVE_FIXTURE_ORACLE');disposable.content='';}else{assert.equal(binding.fixture,'VERIFIED','DEFERRED_RECEIPT_REVIEWED_NEGATIVE_FIXTURE_ORACLE');disposable.content=binding.fixture;}const rejected=saved?!disposable.content.includes('required verified content'):disposable.content!=='VERIFIED\n';assert(rejected);const observedRejection=saved?'Required content was removed from the actual disposable copy and the governing required-content predicate rejected it.':'The eight-byte fixture omits the required terminal LF; complete-content comparison rejected it';
 const raw=JSON.stringify({kind:'SYNTHETIC_DISPOSABLE_NEGATIVE_FIXTURE',fixtureSha256:binding.fixtureSha256,isolation:{kind:'TEST_PROJECT_CLONE',identity:'verifier-disposable-'+subjectId},before:original,after:disposable,observation:observedRejection,rejected});
 const blob=new Blob([raw],{type:'application/json'}),sha=await h.sha256Bytes(blob),slot=prompts.promptFileManifest(pr).attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert(slot,'DEFERRED_RETURNED_EVIDENCE_SLOT_ORACLE');
 const artifactId=e.allocateId(p,'artifacts',r.copy({targetSlot:slot.attachmentSlotId,payload:{stage,filename:'isolated-execution.json',mediaType:'application/json',byteSize:blob.size,sha256:sha}}));
 const stored=await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'isolated-execution.json',mediaType:'application/json',expectedSha256:sha});
 assert.equal(await (await r.store.getArtifact(artifactId,{jobId:p.job.JOB_ID})).blob.text(),raw,'DEFERRED_RETURNED_EVIDENCE_BYTES_ORACLE');
 const files=r.copy([{artifactId,name:stored.filename,type:stored.mediaType,size:stored.byteSize,sha256:stored.sha256,attachmentSlotId:slot.attachmentSlotId}]);
 const report={schema:s.DEFERRED_EXECUTION_EVIDENCE.schema,binding,phase:'FAILURE_VALIDATION',result:'SATISFIED',isolation:{kind:'TEST_PROJECT_CLONE',identity:'verifier-disposable-'+subjectId},observedResult:observedRejection,performer:'Synthetic verifier executed by Node.js',evidenceLocation:'isolated-execution.json',isolationEvidence:'Disposable object copy and its before/after values are retained in the attached raw observation.'};
 const envelope={schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{regressionExecutions:[{tempKey:'receipt',fields:{PHASE:'FAILURE_VALIDATION',RESULT:'SATISFIED'},relationships:{MUTATION_ID:{recordId:subjectId}},evidenceRefs:['execution'],notes:'Synthetic external-route transport acceptance, not real-project acceptance.'}]},evidence:[{temporaryKey:'execution',kind:'EXTERNAL_EXECUTION',description:'Raw isolated fixture observation',authorityType:'EXTERNAL_SYSTEM',location:'isolated-execution.json',content:JSON.stringify(report),attachmentRef:{tempKey:'returned-execution'},notes:'Synthetic external executor fixture'}],unresolved:[],warnings:[],attachments:[{temporaryKey:'returned-execution',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256,required:true}]};
 const transport={authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce};
 // Original failing fixture: a canonical artifact registered only after prompt
 // reservation was never a published input. Preserve that exact rejection; new
 // execution evidence must use the response-local returned-file contract.
 const unpublished=r.copy(p),unpublishedEnvelope=r.copy(envelope);e.registerArtifactBytes(unpublished,r.copy({stage,artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256}));unpublishedEnvelope.evidence[0].attachmentRef={recordId:artifactId};unpublishedEnvelope.attachments=[];
 const unpublishedResult=ingestion.prepare(unpublished,{stage,text:JSON.stringify(unpublishedEnvelope),promptRecord:pr,transport});
 assert.equal(unpublishedResult.validation.valid,false,'DEFERRED_UNPUBLISHED_CANONICAL_ATTACHMENT_ORACLE');assert(unpublishedResult.validation.issues.some(row=>row.code==='CONTEXT_REFERENCE_OUT_OF_SCOPE'&&row.path==='/evidence/0/attachmentRef'),'DEFERRED_UNPUBLISHED_CANONICAL_ATTACHMENT_ORACLE: '+JSON.stringify(unpublishedResult.validation.issues));
 const prepare=value=>ingestion.prepare(p,{stage,text:JSON.stringify(value),promptRecord:pr,files,transport});
 const reject=value=>{try{return !prepare(value).validation.valid;}catch(error){if(!/execution|receipt|isolation|fixture|target/i.test(error.message))throw error;return true;}};
 const missing=r.copy(envelope);delete missing.evidence[0].attachmentRef;assert(reject(missing),'DEFERRED_ISOLATION_ORACLE: an unsupported statement established actual isolation.');
 for(const key of ['subjectSha256','fixtureSha256']){const bad=r.copy(envelope),changed=JSON.parse(bad.evidence[0].content);changed.binding[key]='0'.repeat(64);bad.evidence[0].content=JSON.stringify(changed);assert(reject(bad),'DEFERRED_BINDING_ORACLE: changed '+key+' accepted.');}
 const wrongIsolation=r.copy(envelope),changed=JSON.parse(wrongIsolation.evidence[0].content);changed.isolation.extra=true;wrongIsolation.evidence[0].content=JSON.stringify(changed);assert(reject(wrongIsolation),'DEFERRED_ISOLATION_ORACLE: open isolation object accepted.');
 const good=prepare(envelope);assert(good.validation.valid,'DEFERRED_VALID_PROGRESSION_ORACLE: '+JSON.stringify(good.validation.issues));
 assert(!e.records(good.project,'artifacts').some(row=>row.id===artifactId),'DEFERRED_RETURNED_EVIDENCE_NOT_CANONICAL_BEFORE_ACCEPTANCE_ORACLE');
 assert.equal(JSON.stringify(p.projectData.failureTests.find(row=>row.id===subjectId)),before,'DEFERRED_DEFINITION_IMMUTABILITY_ORACLE');
 assert.equal(good.project.projectData.regressionExecutions.filter(row=>e.recordValue(row,'MUTATION_ID')===subjectId).length,0,'DEFERRED_CONFIRMATION_ORACLE');
 const committed=ingestion.commit(good.project,good.proposal.proposalId,{operator:'SYNTHETIC_VERIFIER',replacementConfirmation:ingestion.acceptanceImpact(good.project,good.proposal.proposalId)}).project;
 const receipt=e.records(committed,'regressionExecutions').find(row=>e.recordValue(row,'MUTATION_ID')===subjectId);assert(receipt,'DEFERRED_VALID_PROGRESSION_ORACLE: committed receipt missing.');
 assert(e.records(committed,'artifacts').some(row=>row.id===artifactId),'DEFERRED_RETURNED_EVIDENCE_PROMOTED_AT_ACCEPTANCE_ORACLE');if(saved)assert(e.gate(21,committed).complete,'DEFERRED_EVIDENCE_PRODUCT_ISOLATION_ORACLE: accepting test evidence changed the accepted finished-product inventory. '+e.gate(21,committed).reasons.join(' | '));
 const completed=e.deferredExecutionPlan(committed,stage,{operation}).items.find(row=>row.subjectId===subjectId);assert(completed.completed,'DEFERRED_VALID_PROGRESSION_ORACLE: '+JSON.stringify(completed));
 if(saved)assert(e.gate(stage,committed).complete,'DEFERRED_REVIEW_PROVENANCE_ORACLE: accepting a separate execution receipt displaced the provenance of accepted review results. '+e.gate(stage,committed).reasons.join(' | '));
 assert.equal(JSON.stringify(committed.projectData.failureTests.find(row=>row.id===subjectId)),before,'DEFERRED_DEFINITION_IMMUTABILITY_ORACLE');
 const integrity=r.store.validateProjectIntegrity(committed);assert(integrity.valid,'DEFERRED_DURABILITY_ORACLE: '+integrity.issues.join(' | '));
 const malformed=r.copy(committed),malformedReceipt=malformed.projectData.regressionExecutions.find(row=>row.id===receipt.id);malformedReceipt.fields.TARGET_IDENTITIES[0].unregistered=true;malformedReceipt.TARGET_IDENTITIES=malformedReceipt.fields.TARGET_IDENTITIES;e.refreshRecordHashes(malformedReceipt,'regressionExecutions');
 // Isolate row-shape persistence from the independent retained-projection guard;
 // the complete committed project still passes all default integrity checks above.
 const shapeReason='A target identity contains missing, unknown or invalid fields.',declaredShape=s.validateDeferredReceiptShape(malformedReceipt),malformedIntegrity=r.store.validateProjectIntegrity(malformed,{verifyDerived:false,verifyProjection:false});
 assert.equal(declaredShape.valid,false,'DEFERRED_PERSISTENCE_SHAPE_ORACLE: malformed target fixture did not reach its declared shape owner.');assert(declaredShape.reasons.includes(shapeReason),'DEFERRED_PERSISTENCE_SHAPE_ORACLE: malformed target fixture has the wrong rejection reason.');
 assert.equal(malformedIntegrity.valid,false,'DEFERRED_PERSISTENCE_SHAPE_ORACLE: recovery accepted undeclared target identity fields.');assert(malformedIntegrity.issues.includes('Deferred execution receipt '+receipt.id+': '+shapeReason),'DEFERRED_PERSISTENCE_SHAPE_ORACLE: recovery did not report the owning target identity rejection.');
 const restored=r.copy(committed);e.recalculate(restored);assert(e.deferredExecutionPlan(restored,stage,{operation}).items.find(row=>row.subjectId===subjectId).completed,'DEFERRED_RESTORE_ORACLE');
 const changedDefinition=r.copy(committed),changedSubject=changedDefinition.projectData.failureTests.find(row=>row.id===subjectId);changedSubject.fields.FIXTURE+=' Changed';e.refreshRecordHashes(changedSubject,'failureTests');assert(!e.deferredExecutionPlan(changedDefinition,stage,{operation}).items.find(row=>row.subjectId===subjectId).completed,'DEFERRED_STALE_ORACLE');
 results.push({case:'DEFERRED_EXTERNAL_RECEIPT_JOURNEY',executionMetric:assertActualDeferredMetric(committed,e,receipt,false),stage,source:saved?'SYNTHETIC_CANONICAL_FIXTURE_FROM_EXECUTED_FULL_CYCLE':'ACTUALLY_ADMITTED_REVIEWED_DEFINITION_FIXTURE',issuedReturnedSlot:true,actualReturnedBytes:true,responseLocalAttachmentReference:true,unpublishedCanonicalAttachmentRejected:'CONTEXT_REFERENCE_OUT_OF_SCOPE',receiptId:receipt.id,definitionPreserved:true,unsupportedIsolationRejected:true,staleBindingRejected:true,unacceptedBeforeCommit:true,durable:true,restoration:true});
}
function deferredReviewProvenance(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema;
 for(const [family,label,display]of [['preflightRecords','Preflight','PREFLIGHT_REVIEWER_ID'],['meaningResults','Meaning','EVALUATOR_ID'],['adversarialResults','Adversarial','REVIEWER_ID']]){
  const stage=s.RECORD_SCHEMAS[family].stage,p=r.core.createBlankState('JOB-REVIEW-PROVENANCE-'+family);e.ensureShape(p);
  const reviewer=e.registerFreshContext(p,{stage,externalContextIdentifier:'reviewer-'+family,operatorLabel:'SYNTHETIC_VERIFIER',purpose:'REVIEWER'}),reviewerId=e.recordId(reviewer,'freshContexts');
  const product=canonical(r,p,'products',{...recordProposal(s,'products').fields,PRODUCT_VERSION:'PRODUCT-v001',PRODUCTION_CONTEXT_ID:'distinct-production-context'});
  let prompt=null;
  if([23,24].includes(stage)){
   // Only this disposable instruction-building copy supplies synthetic prior
   // stage/scope prerequisites. No preceding execution or full gate is claimed.
   const projected=r.copy(p);projected.stages[stage-1].status='COMPLETE';projected.stages[stage-1].gate=r.copy({complete:true,blocked:false,reasons:[]});
   const prepared=e.preparePromptContext(projected,stage,{operation:'COMPLETE',scope:{contextId:reviewerId,productId:product.id,baselineId:'SYNTHETIC-BASELINE',requirementsVersion:'SYNTHETIC-REQUIREMENTS',testSuiteVersion:'SYNTHETIC-TESTS'}});
   prompt=r.prompts.buildPromptRecord(stage,projected,prepared.options);r.prompts.materializePromptContextFiles(prompt,projected);
   assert.equal(prompt.scope.contextId,reviewerId,'DEFERRED_REVIEW_PROVENANCE_CONTEXT_BINDING_ORACLE');p.projectData.generatedPrompts.push(prompt);
   assert.equal(r.prompts.independentPromptContextIsolation(p,prompt).determination,'CURRENT','DEFERRED_REVIEW_PROVENANCE_CURRENT_INSTRUCTION_ORACLE');
  }
  const review=canonical(r,p,family,recordProposal(s,family).fields),change={changeId:'FIXTURE-ACCEPTED-'+family,stage,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'COMPLETE',...(prompt?{promptId:prompt.instructionId}:{}),canonicalRecordIds:[review.id],scope:prompt?r.copy(prompt.scope):{contextId:reviewerId},source:'CONTROLLED_PROVENANCE_FIXTURE'};
  p.projectData.acceptedChanges.push(change);
  const reasons=()=>e.gate(stage,p).reasons.filter(reason=>reason.startsWith(label+' reviewer independence'));
  assert.equal(reasons().length,0,'DEFERRED_REVIEW_PROVENANCE_ORACLE: controlling review fixture lacks its accepted context.');
  p.projectData.acceptedChanges.push({changeId:'FIXTURE-SEPARATE-RECEIPT-'+family,stage,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'EXECUTE_FAILURE_TEST',canonicalRecordIds:[],scope:{},source:'CONTROLLED_SEPARATE_RECEIPT_FIXTURE'});
  assert.equal(reasons().length,0,'DEFERRED_REVIEW_PROVENANCE_ORACLE: unrelated receipt displaced '+family+' authority.');
  assert.equal(e.deriveStageData(p,stage)[display],reviewerId,'DEFERRED_REVIEW_DISPLAY_ORACLE: displayed reviewer differs from accepted review authority.');
  change.scope.contextId='';assert(reasons().length,'DEFERRED_REVIEW_PROVENANCE_ORACLE: missing actual reviewer authority was accepted.');
  change.scope.contextId=reviewerId;assert.equal(reasons().length,0,'DEFERRED_REVIEW_PROVENANCE_ORACLE: restored controlling authority did not recover.');
  results.push({case:'DEFERRED_REVIEW_PROVENANCE_CLASS',family,stage,scope:'reviewer independence and derived identity only',retainedCurrentInstruction:Boolean(prompt),syntheticPromptPrerequisite:prompt?stage-1:null,actualExternalActor:false,unrelatedReceiptPreservedReview:true,missingActualAuthorityRejected:true});
 }
}
async function deferredArtifactOwnership(r){
 const e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,p=r.core.createBlankState('JOB-DEFERRED-EVIDENCE-OWNERSHIP');e.ensureShape(p);
 const product=canonical(r,p,'products',{...recordProposal(s,'products').fields,PRODUCT_VERSION:'PRODUCT-v001',GENERATED_ARTIFACT_INVENTORY:[]});p.job.CURRENT_PRODUCT_ID=product.id;p.job.CURRENT_PRODUCT_VERSION='PRODUCT-v001';
 const register=async(name,lineage)=>{const blob=new Blob([name]),artifactId=e.allocateId(p,'artifacts',r.copy({payload:{purpose:name}}));e.registerArtifactBytes(p,r.copy({stage:s.RECORD_SCHEMAS.products.stage,artifactId,filename:name,mediaType:'text/plain',byteSize:blob.size,sha256:await h.sha256Bytes(blob),lineage}));await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:name,mediaType:'text/plain'});return e.records(p,'artifacts').find(row=>row.id===artifactId);};
 const authored=await register('product.txt',{productId:product.id}),inventory=JSON.stringify(e.recordValue(product,'GENERATED_ARTIFACT_INVENTORY'));
 assert.equal(authored.scope.productId,product.id,'DEFERRED_EVIDENCE_PRODUCT_ISOLATION_ORACLE: explicit product lineage lost.');
 const evidence=await register('isolated-execution.txt',{});
 assert.equal(evidence.scope.productId,null,'DEFERRED_EVIDENCE_PRODUCT_ISOLATION_ORACLE: unrelated evidence acquired product ownership.');
 assert.equal(JSON.stringify(e.recordValue(product,'GENERATED_ARTIFACT_INVENTORY')),inventory,'DEFERRED_EVIDENCE_PRODUCT_ISOLATION_ORACLE: later evidence changed product inventory.');
 results.push({case:'DEFERRED_EVIDENCE_PRODUCT_OWNERSHIP',explicitLineagePreserved:true,unrelatedEvidenceExcluded:true});
}
async function deferredNativeJourney(r,{appSource,executionStage}={}){
 const {p,subject,test,stage,fixtureArtifactId,fixtureBlob,sha}=await smallDeferredFixture(r,{native:true,executionStage}),e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash;
 const operation='EXECUTE_FAILURE_TEST',item=e.currentDeferredExecution(p,stage,operation),before=JSON.stringify(subject),payload={FIXTURE:{artifactId:fixtureArtifactId,sha256:sha,bytes:new Uint8Array(await fixtureBlob.arrayBuffer())}};
 assert(item.native,'DEFERRED_NATIVE_ROUTE_ORACLE');
 if(stage<s.STAGE_COUNT){const later=r.copy(p),future=later.projectData.artifacts.find(row=>row.id===fixtureArtifactId);future.stage=s.STAGE_COUNT;e.refreshRecordHashes(future,'artifacts');assert.throws(()=>e.currentDeferredExecution(later,stage,operation),/selected stage|permitted|unavailable/i,'DEFERRED_NATIVE_STAGE_ISOLATION_ORACLE: earlier-stage execution included subsequent-stage material.');}
 const Worker=isolatedVerifierWorkerClass();let executions=0;r.runtime.Worker=class extends Worker{constructor(...args){super(...args);executions++;}};
 const execute=()=>e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:item.bindingSha256,artifactPayload:payload});
 const runtimeOwner=r.runtime.closedLoopTestRuntime,unchanged=h.sha256Value(r.copy(p));
 await assert.rejects(()=>e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:item.bindingSha256,artifactPayload:{FIXTURE:{...payload.FIXTURE,bytes:new Uint8Array([1,2,3])}}}),/bytes do not match/,'DEFERRED_NATIVE_INPUT_IDENTITY_ORACLE');
 r.runtime.closedLoopTestRuntime={...runtimeOwner,executeTest:async(...args)=>({...await runtimeOwner.executeTest(...args),inputArtifactSha256Values:['0'.repeat(64)]})};
 await assert.rejects(execute,/runtime observation does not bind/,'DEFERRED_NATIVE_OBSERVATION_IDENTITY_ORACLE');
 // Specification 22.6: a deferred execution is a native execution result. A result whose build, worker, protocol, registry
 // or selected-output identity is not that of the loaded release-bearing runtime commits nothing.
 for(const [label,alter]of [['unmanifested build',result=>({...result,runtimeBuildIdentity:'UNMANIFESTED_LOCAL_RUNTIME'})],['absent worker digest',result=>({...result,testWorkerSha256:null})],['foreign worker protocol',result=>({...result,workerProtocolVersion:'closed-loop-test-worker-protocol/0'})],['absent operation registry digest',result=>{const {operationRegistrySha256,...rest}=result;return rest;}],['unselected result port',result=>({...result,selectedResultPort:'value'})]]){
  r.runtime.closedLoopTestRuntime={...runtimeOwner,executeTest:async(...args)=>alter(await runtimeOwner.executeTest(...args))};
  await assert.rejects(execute,error=>error.code==='INVALID_NATIVE_EXECUTION_IDENTITY'&&error.message==='Native execution identity does not establish an attributable execution of the exact current accepted definition.','DEFERRED_NATIVE_RUNTIME_IDENTITY_ORACLE: '+label);
 }
 const revision=p.revision;r.runtime.closedLoopTestRuntime={...runtimeOwner,executeTest:async(...args)=>{const result=await runtimeOwner.executeTest(...args);p.revision+=1;return result;}};
 await assert.rejects(execute,/changed while the isolated test was running/,'DEFERRED_NATIVE_ABANDONED_OPERATION_ORACLE');
 p.revision=revision;
 const activation=p.historyActivationId;r.runtime.closedLoopTestRuntime={...runtimeOwner,executeTest:async(...args)=>{const result=await runtimeOwner.executeTest(...args);p.historyActivationId='RESTORED-WHILE-WORKER-RAN';return result;}};
 await assert.rejects(execute,error=>error.code==='DEFERRED_EXECUTION_UNAVAILABLE'&&error.message.includes('History activation changed'),'DEFERRED_NATIVE_ACTIVATION_ABANDONMENT_ORACLE');
 if(activation===undefined)delete p.historyActivationId;else p.historyActivationId=activation;
 r.runtime.closedLoopTestRuntime=runtimeOwner;
 assert.equal(h.sha256Value(r.copy(p)),unchanged,'DEFERRED_NATIVE_REJECTION_ATOMICITY_ORACLE: rejected or abandoned execution changed accepted data.');
 executions=0;
 const simultaneous=await Promise.allSettled([execute(),execute()]),receipt=simultaneous[0].value;
 assert(simultaneous.every(row=>row.status==='fulfilled'&&row.value.id===receipt?.id),'DEFERRED_NATIVE_CONCURRENT_RETRY_ORACLE: simultaneous activation did not retain one committed receipt.');
 assert.equal(executions,1,'DEFERRED_NATIVE_CONCURRENT_RETRY_ORACLE: simultaneous activation duplicated isolated execution.');
 assert.equal(e.recordValue(receipt,'RESULT'),'SATISFIED','DEFERRED_NATIVE_OBSERVATION_ORACLE');
 assert.equal(e.recordValue(receipt,'ISOLATION').kind,'ISOLATED_WORKER_INPUT','DEFERRED_NATIVE_ISOLATION_ORACLE');
 const nativeEvidence=e.records(p,'evidenceRecords').find(row=>row.id===e.recordValue(receipt,'EVIDENCE_ID')),recordedIdentity=r.copy(JSON.parse(JSON.parse(e.recordValue(nativeEvidence,'APPLICATION_EVIDENCE_CONTENT')).observedResult).nativeExecutionIdentity),recordedIdentityCheck=runtimeOwner.nativeExecutionIdentityCurrent(e.records(p,'tests').find(row=>row.id===item.testId),recordedIdentity);
 assert(recordedIdentityCheck.valid&&recordedIdentityCheck.releaseBearing,'DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: the committed evidence does not record the attributable runtime identity: '+JSON.stringify(recordedIdentityCheck.issues));
 assert.deepEqual(Object.keys(recordedIdentity||{}),[...runtimeOwner.NATIVE_EXECUTION_IDENTITY_CONTRACT.fields],'DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: exactly the published identity fields');
 for(const key of ['testIrLanguageVersion','operationRegistryVersion','operationRegistrySha256','normalizedDagSha256','selectedResultStepId','workerProtocolVersion'])assert(typeof recordedIdentity[key]==='string'&&recordedIdentity[key].length>0,'DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: '+key);
 assert.match(String(recordedIdentity.runtimeBuildIdentity),/^build-sha256-[0-9a-f]{64}$/,'DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: runtimeBuildIdentity');assert.match(String(recordedIdentity.testWorkerSha256),/^[0-9a-f]{64}$/,'DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: testWorkerSha256');assert.equal(recordedIdentity.selectedResultPort,'assertion','DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE: selectedResultPort');
 assert.equal(JSON.stringify(p.projectData.failureTests.find(row=>row.id===subject.id)),before,'DEFERRED_NATIVE_DEFINITION_ORACLE');
 assert.equal(new TextDecoder().decode(payload.FIXTURE.bytes),'VERIFIED','DEFERRED_NATIVE_INPUT_COPY_ORACLE: original bytes were transferred or changed.');
 const count=e.records(p,'regressionExecutions').length,retry=await e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:item.bindingSha256,artifactPayload:payload});
 assert.equal(retry.id,receipt.id,'DEFERRED_NATIVE_RETRY_ORACLE');assert.equal(e.records(p,'regressionExecutions').length,count,'DEFERRED_NATIVE_RETRY_ORACLE');
 const integrity=r.store.validateProjectIntegrity(p);assert(integrity.valid,'DEFERRED_NATIVE_DURABILITY_ORACLE: '+integrity.issues.join(' | '));
 let rendered;
 try{rendered=appMarkup(r.runtime,p,{operations:{[stage]:operation},instructionEvidence:true,...(appSource?{source:appSource}:{})});}
 catch(error){
  const completed=e.deferredExecutionPlan(p,stage,{operation}).items.some(row=>row.subjectId===subject.id&&row.completed);
  if(appSource&&completed&&error?.code==='DEFERRED_EXECUTION_UNAVAILABLE'&&error.message==='No current deferred definition permits this execution operation.')assert.fail('DEFERRED_NEXT_ACTION_ORACLE: a completed execution made the Workflow view unavailable.');
  throw error;
 }
 assert.equal(typeof rendered.selectedOperation,'string','DEFERRED_NEXT_ACTION_ORACLE: selected-operation observation missing.');assert.notEqual(rendered.selectedOperation,operation,'DEFERRED_NEXT_ACTION_ORACLE: a completed execution leaves its obsolete operation selected.');
 results.push({case:'DEFERRED_NATIVE_ISOLATED_EXECUTION',executionMetric:assertActualDeferredMetric(p,e,receipt,true),stage,receiptId:receipt.id,actualWorker:'NODE_WORKER_WITH_PRODUCTION_TEST_WORKER_AND_TEST_IR',originalBytesPreserved:true,exactRetryPreserved:true,durable:true,unattributableRuntimeRefused:true,runtimeIdentityRecorded:true});
}
async function deferredRegressionJourney(r){
 const f=await smallDeferredFixture(r,{native:true,family:'regressions'}),{p,subject,test,stage}=f,e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,operation='EXECUTE_REGRESSION';
 r.runtime.Worker=isolatedVerifierWorkerClass();
 // The preserved negative is a literal in this reviewed Test IR. Only TARGET
 // is an executable binding; retaining fixture bytes does not add another input.
 assert.deepEqual(Object.keys(e.recordValue(test,'EXECUTABLE_INPUT_BINDINGS')),['TARGET'],'DEFERRED_REGRESSION_REVIEWED_INPUT_CONTRACT_ORACLE');
 const inputs={TARGET:{artifactId:f.correctionTargetId,sha256:f.correctionTargetSha,bytes:new Uint8Array(await f.correctionTargetBlob.arrayBuffer())}},pre=e.currentDeferredExecution(p,stage,operation),beforeReceipts=JSON.stringify(e.records(p,'regressionExecutions'));
 await assert.rejects(async()=>e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:pre.bindingSha256,artifactPayload:{...inputs,FIXTURE:{artifactId:f.fixtureArtifactId,sha256:f.sha,bytes:new Uint8Array(await f.fixtureBlob.arrayBuffer())}}}),error=>error.message==='Native inputs do not match the exact reviewed binding contract.','DEFERRED_REGRESSION_UNDECLARED_INPUT_ORACLE');
 assert.equal(JSON.stringify(e.records(p,'regressionExecutions')),beforeReceipts,'DEFERRED_REGRESSION_UNDECLARED_INPUT_ATOMICITY_ORACLE');
 const receipt=await e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:pre.bindingSha256,artifactPayload:inputs});
 assert.equal(e.recordValue(receipt,'PHASE'),'PRE_CORRECTION','DEFERRED_REGRESSION_PHASE_ORACLE');assert.equal(e.recordValue(receipt,'RESULT'),'VIOLATED','DEFERRED_REGRESSION_PHASE_ORACLE');
 const preservedPre=JSON.stringify(receipt);
 const retry=await e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:pre.bindingSha256,artifactPayload:inputs});assert.equal(retry.id,receipt.id,'DEFERRED_REGRESSION_RETRY_ORACLE');
 assert.throws(()=>e.currentDeferredExecution(p,stage,operation),/input identities are unchanged/,'DEFERRED_REGRESSION_DISTINCT_INPUT_ORACLE');
 const originalFixture=await r.store.getArtifact(f.fixtureArtifactId),corrected=new Blob(['VERIFIED\n']),correctedSha=await h.sha256Bytes(corrected),target=e.records(p,'artifacts').find(row=>row.id===f.correctionTargetId);
 // Controlled fault/correction fixture: mutate only the disposable target's
 // bytes and canonical identity, retaining the definition and negative fixture.
 target.active=false;target.validity='SUPERSEDED';e.refreshRecordHashes(target,'artifacts');const correctedId=e.allocateId(p,'artifacts',r.copy({payload:{purpose:'CORRECTED_TARGET'}}));e.registerArtifactBytes(p,r.copy({stage:6,artifactId:correctedId,filename:'target.txt',mediaType:'text/plain',byteSize:corrected.size,sha256:correctedSha}));await r.store.putArtifact({artifactId:correctedId,jobId:p.job.JOB_ID,blob:corrected,filename:'target.txt',mediaType:'text/plain'});
 inputs.TARGET={artifactId:correctedId,sha256:correctedSha,bytes:new Uint8Array(await corrected.arrayBuffer())};
 const post=e.currentDeferredExecution(p,stage,operation);assert.equal(post.phase,'POST_CORRECTION','DEFERRED_REGRESSION_PHASE_ORACLE');
 const result=await e.executeDeferredNative(p,{stage,operation,subjectId:subject.id,bindingSha256:post.bindingSha256,artifactPayload:inputs});assert.equal(e.recordValue(result,'RESULT'),'SATISFIED','DEFERRED_REGRESSION_COMPLETION_ORACLE');
 assert.notEqual(result.id,receipt.id,'DEFERRED_REGRESSION_DISTINCT_EXECUTION_ORACLE');assert.notDeepEqual(e.recordValue(receipt,'TARGET_IDENTITIES'),e.recordValue(result,'TARGET_IDENTITIES'),'DEFERRED_REGRESSION_DISTINCT_INPUT_ORACLE');
 assert(e.deferredExecutionPlan(p,stage,{operation}).items.find(row=>row.subjectId===subject.id).completed,'DEFERRED_REGRESSION_COMPLETION_ORACLE');
 // A separate affirmative observation cannot replace either typed execution.
 // The admitted 17-test suite is wider than this two-test resolver control.
 // Preserve its full-universe missing-result behavior before projecting only
 // the actual reviewed affirmative sibling and this actual regression subject.
 const originalJourneySha256=h.sha256Value(p),fullChain=e.clone(p),affirmative=e.recordsForCurrentScope(fullChain,'tests').find(row=>row.temporaryKey==='compat-frontier-native-affirmative');assert(affirmative,'EVIDENCE_CHAIN_ACTUAL_AFFIRMATIVE_SIBLING_ORACLE');
 assert.equal(e.recordValue(affirmative,'TEST_TYPE'),'DETERMINISTIC');assert.equal(e.recordValue(affirmative,'TEST_ROLE'),'REQUIRED_PROOF');assert.equal(e.recordValue(affirmative,'REQ_ID'),e.recordValue(test,'REQ_ID'));
 assert.deepEqual(r.copy(e.recordValue(affirmative,'EXECUTABLE_INPUT_BINDINGS')),r.copy({TARGET:{kind:'ARTIFACT',source:'CURRENT_SCOPE',filename:'affirmative-target.txt'}}),'EVIDENCE_CHAIN_ACTUAL_AFFIRMATIVE_BINDING_ORACLE');
 await assert.rejects(()=>smallNativePositiveControl(r,e.clone(p),test,{TARGET:{...inputs.TARGET,bytes:inputs.TARGET.bytes.slice()}}),error=>error.message===`Test ${test.id} is not a valid current application-native Test IR test.`,'EVIDENCE_CHAIN_NEGATIVE_TEST_IS_NOT_DETERMINISTIC_PROOF_ORACLE');
 const affirmativeId=e.allocateId(fullChain,'artifacts',r.copy({payload:{purpose:'SYNTHETIC_REGRESSION_CHAIN_AFFIRMATIVE_CONTROL'}}));await r.store.putArtifact({artifactId:affirmativeId,jobId:p.job.JOB_ID,blob:corrected,filename:'affirmative-target.txt',mediaType:'text/plain',expectedSha256:correctedSha});e.registerArtifactBytes(fullChain,r.copy({stage:16,artifactId:affirmativeId,filename:'affirmative-target.txt',mediaType:'text/plain',byteSize:9,sha256:correctedSha}));
 const ordinary=await smallNativePositiveControl(r,fullChain,affirmative,{TARGET:{artifactId:affirmativeId,sha256:correctedSha,bytes:new Uint8Array(await corrected.arrayBuffer())}},{activateProduct:false}),req=e.recordsForCurrentScope(fullChain,'requirements').find(row=>row.id===e.recordValue(test,'REQ_ID')),resultIds=[ordinary.id,receipt.id,result.id],perRun=e.recordsForCurrentScope(fullChain,'tests').find(row=>row.temporaryKey==='per-run');assert(perRun);
 const fullUniverse=e.evidenceChainResultState(fullChain,req,{stage:30,resultIds});assert.equal(fullUniverse.complete,false,'EVIDENCE_CHAIN_FULL_TEST_UNIVERSE_ORACLE');assert(fullUniverse.missing.includes('TEST_RESULT:'+perRun.id),'EVIDENCE_CHAIN_FULL_TEST_UNIVERSE_ORACLE: '+JSON.stringify(fullUniverse.missing));
 const chainControl=e.clone(fullChain),canonicalBeforeProjection=h.sha256Value(chainControl),dependencies=r.runtime.__verifierEvidenceChainResolverDependencies;
 const projectedTests=dependencies.applicableTests(chainControl,req).filter(row=>[test.id,affirmative.id].includes(row.id)),allTyped=e.deferredEvidenceChainResults(chainControl,req.id,30),typed={items:allTyped.items.filter(item=>item.subjectId===subject.id),results:allTyped.results.filter(item=>item.subjectId===subject.id)};
 assert.deepEqual(Array.from(projectedTests,row=>row.id).sort(),[test.id,affirmative.id].sort(),'EVIDENCE_CHAIN_DISPOSABLE_COHORT_ORACLE');assert.equal(typed.items.length,1,'EVIDENCE_CHAIN_DISPOSABLE_SUBJECT_ORACLE');
 const resolverSource=e.evidenceChainResultState.toString(),projectedResolver=createVerifierRuntime.loadScript(createVerifierRuntime({...dependencies,applicableTests:()=>projectedTests,closedLoopWorkflowEngine:{deferredEvidenceChainResults:()=>typed}}),'('+resolverSource+')'),selected=e.deferredExecutionPlan(chainControl,30,{operation}).items.find(row=>row.subjectId===subject.id);
 assert.deepEqual(Array.from(selected.priorReceipts),[receipt.id],'EVIDENCE_CHAIN_PRE_HISTORY_ORACLE');assert.deepEqual(Array.from(selected.receipts),[result.id],'EVIDENCE_CHAIN_POST_CURRENT_ORACLE');
 assert.equal(JSON.stringify(e.records(chainControl,'regressionExecutions').find(row=>row.id===receipt.id)),preservedPre,'EVIDENCE_CHAIN_PRE_PRESERVATION_ORACLE');
 for(const [id,phase]of[[receipt.id,'PRE_CORRECTION'],[result.id,'POST_CORRECTION']]){const entry=typed.results.find(item=>item.record.id===id);assert(entry&&entry.kind==='DEFERRED_OBLIGATION'&&entry.completed&&entry.phase===phase,'EVIDENCE_CHAIN_PRE_POST_TYPED_ORACLE: '+phase);}
 const both=projectedResolver(chainControl,req,{stage:30,resultIds:[ordinary.id,receipt.id,result.id]});assert.equal(both.complete,true,'EVIDENCE_CHAIN_PRE_POST_VALID_CONTROL_ORACLE: '+JSON.stringify(both.missing));
 for(const omitted of[receipt.id,result.id]){const state=projectedResolver(chainControl,req,{stage:30,resultIds:[ordinary.id,receipt.id,result.id].filter(id=>id!==omitted)});assert(state.missing.includes('DEFERRED_RESULT:'+omitted),'EVIDENCE_CHAIN_PRE_POST_MISSING_LINK_ORACLE: '+omitted);assert.equal(state.complete,false);}
 assert.equal(h.sha256Value(chainControl),canonicalBeforeProjection,'EVIDENCE_CHAIN_PROJECTION_CANONICAL_PRESERVATION_ORACLE');assert.equal(e.recordsForCurrentScope(chainControl,'tests').length,17,'EVIDENCE_CHAIN_FULL_TEST_SET_PRESERVATION_ORACLE');
 assert.equal(e.recordsForCurrentScope(chainControl,'releaseRecords').length,0,'EVIDENCE_CHAIN_UNPROJECTED_RELEASE_ABSENCE_ORACLE');
 const chain=e.constructEvidenceChains(chainControl).find(row=>e.recordValue(row,'REQ_ID')===req.id);assert.equal(e.recordValue(chain,'STATUS'),'INCOMPLETE','EVIDENCE_CHAIN_UNPROJECTED_CONSTRUCTOR_REMAINS_INCOMPLETE_ORACLE');assert(e.recordValue(chain,'MISSING_LINKS').includes('RELEASE_DECISION'),'EVIDENCE_CHAIN_UNPROJECTED_CONSTRUCTOR_REMAINS_INCOMPLETE_ORACLE');assert(e.recordValue(chain,'TEST_RESULT_ID').includes(receipt.id)&&e.recordValue(chain,'TEST_RESULT_ID').includes(result.id),'EVIDENCE_CHAIN_PRE_POST_BUILDER_LINK_ORACLE');
 const explanation=e.evidenceChainExplanation(chainControl,chain);for(const id of[receipt.id,result.id]){assert(explanation.support.some(text=>text.includes(id)&&text.includes('only the typed execution obligation')),'EVIDENCE_CHAIN_PRE_POST_EXPLANATION_ORACLE');assert(!explanation.support.some(text=>text.includes(id)&&text.includes('capable of proving the proposition')),'EVIDENCE_CHAIN_PRE_POST_AFFIRMATIVE_ORACLE');}

 assert.equal(h.sha256Value(p),originalJourneySha256,'EVIDENCE_CHAIN_PROJECTION_MUST_NOT_CHANGE_ACTUAL_JOURNEY_ORACLE');
 assert.equal(await (await r.store.getArtifact(f.fixtureArtifactId)).blob.text(),await originalFixture.blob.text(),'DEFERRED_REGRESSION_FIXTURE_PRESERVATION_ORACLE');
 const integrity=r.store.validateProjectIntegrity(p);assert(integrity.valid,'DEFERRED_REGRESSION_DURABILITY_ORACLE: '+integrity.issues.join(' | '));
 results.push({case:'DEFERRED_REGRESSION_PRE_POST_CORRECTION',stage,preReceipt:receipt.id,postReceipt:result.id,actualWorker:true,reviewedInputKeys:['TARGET'],undeclaredExtraInputRejected:true,unchangedInputRejected:true,fixturePreserved:true,durable:true,typedChainControl:{boundary:'Exact selected production evidenceChainResultState function body in isolated VM; only applicableTests and deferredEvidenceChainResults input selections project two actual reviewed tests and one actual subject. All other helpers are real production closures. Canonical17-test universe and accepted review/raw/typed receipts remain unchanged. Full unprojected resolver/constructor remain incomplete. No persistence, gate or release claim.',atStage:30,resolverSourceSha256:h.sha256Text(resolverSource),canonicalTestsRetained:17,overriddenInputDependencies:['applicableTests','deferredEvidenceChainResults'],fullUniverseThreeResultShortcutRejected:true,negativeTestAsDeterministicProofRejected:true,originalJourneyUnchanged:true,bothTypedReceiptsRetained:true,eitherMissingStoredLinkRejected:true,originalPreScopeAndTargetsUnchanged:true,typedPreAndPostNotAffirmativeRequirementProof:true,originalJourneyIntegrityAssertionPreserved:true}});
}
function evidenceChainNoopIdentity(r,project,requirementId,ordinaryResultId){
 const e=r.engine,h=r.runtime.closedLoopHash,originalDate=vm.runInContext('Date',r.runtime);let fixtureTime=Date.now()+1000;
 class ControlledFixtureDate extends Date {constructor(...args){super(...(args.length?args:[fixtureTime]));}static now(){return fixtureTime;}}
 r.runtime.Date=ControlledFixtureDate;
 try{
  const first=e.constructEvidenceChains(project).find(row=>e.recordValue(row,'REQ_ID')===requirementId),recordBefore=JSON.stringify(first),preimageBefore=h.stableStringify(h.registeredHashPreimage('EVIDENCE_CHAIN_CANONICAL_RECORD/1',first)),digestBefore=h.recordSha256(first);
  fixtureTime+=1000;
  const repeated=e.constructEvidenceChains(project).find(row=>e.recordValue(row,'REQ_ID')===requirementId);
  assert.equal(h.stableStringify(h.registeredHashPreimage('EVIDENCE_CHAIN_CANONICAL_RECORD/1',repeated)),preimageBefore,'EVIDENCE_CHAIN_NOOP_PREIMAGE_ORACLE: controlled unchanged input changed canonical preimage.');
  assert.equal(h.recordSha256(repeated),digestBefore,'EVIDENCE_CHAIN_NOOP_TARGET_IDENTITY_ORACLE: metadata-only recalculation changed the exact bound record identity.');
  assert.equal(JSON.stringify(repeated),recordBefore,'EVIDENCE_CHAIN_NOOP_FULL_RECORD_ORACLE');
  const withdrawn=e.clone(project);withdrawn.projectData.deterministicResults=withdrawn.projectData.deterministicResults.filter(row=>row.id!==ordinaryResultId);fixtureTime+=1000;
  const changed=e.constructEvidenceChains(withdrawn).find(row=>e.recordValue(row,'REQ_ID')===requirementId);
  assert.notEqual(h.stableStringify(h.registeredHashPreimage('EVIDENCE_CHAIN_CANONICAL_RECORD/1',changed)),preimageBefore,'EVIDENCE_CHAIN_MATERIAL_PREIMAGE_ORACLE: removing actual mandatory affirmative evidence retained its prior chain.');
  assert.notEqual(h.recordSha256(changed),digestBefore,'EVIDENCE_CHAIN_MATERIAL_TARGET_IDENTITY_ORACLE');
  assert(e.recordValue(changed,'MISSING_LINKS').includes('CANONICAL_EVIDENCE'),'EVIDENCE_CHAIN_MATERIAL_NEGATIVE_ORACLE');
  return {boundary:'Direct disposable canonical constructor, deterministic clock progression; not a full release-chain target execution.',identicalCanonicalPreimagePreservesFullRecordAndDigest:true,actualAffirmativeEvidenceWithdrawalChangesPreimageAndDigest:true,changedStateRemainsIncomplete:true};
 }finally{r.runtime.Date=originalDate;}
}
async function evidenceChainFrontierCases(r,{requiredBy=30}={}){
 assert([29,30].includes(requiredBy));replayArchivedDeferredFixtureAtRecordedTime(r);
 const prefix=deferredReviewedPrerequisiteFixture(r,'frontierStage7Deadline'+requiredBy),e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash,seed=e.clone(prefix.project);await restoreArtifactFixture(r.store,prefix.artifacts);await hydrateRetainedPromptContexts(r,seed,prefix.contextFiles||[]);
 const emptyBlob=new Blob([]),emptySha=await h.sha256Bytes(emptyBlob),emptyId=e.allocateId(seed,'artifacts',r.copy({payload:{purpose:'SYNTHETIC_FRONTIER_EMPTY_NEGATIVE_FIXTURE'}}));await r.store.putArtifact({artifactId:emptyId,jobId:seed.job.JOB_ID,blob:emptyBlob,filename:'empty-negative-fixture.txt',mediaType:'text/plain',expectedSha256:emptySha});e.registerArtifactBytes(seed,r.copy({stage:6,artifactId:emptyId,filename:'empty-negative-fixture.txt',mediaType:'text/plain',byteSize:0,sha256:emptySha}));
 const admitted=await deferredDefinitionAdmissionFixture(r,{prefix:{...prefix,project:seed,artifacts:await captureArtifactFixture(r.store,seed.job.JOB_ID)},family:'failureTests',testKey:'compat-frontier-external-failureTests-'+requiredBy,tempKey:'actual-frontier-negative-'+requiredBy,fixtureValue:'',fixtureArtifactId:emptyId,fields:{FIXTURE:'The preserved zero-byte disposable derivative of the exact nine-byte VERIFIED followed by LF control.',VIOLATION_MODE:'ALL_REQUIRED_CONTENT_REMOVED'},knownInvalidCase:'The actual preserved artifact contains exactly zero bytes. This disposable derivative has every byte removed from the original nine-byte VERIFIED followed by LF, which remains unchanged. Complete comparison rejects the empty derivative and accepts the preserved nine-byte control. This account binds the exact empty artifact, current reviewed predicate and negative-only outcome; no future observation is claimed.',compatibility:{...deferredCompatibilityFixtureValues('failureTests',{actualTarget:'The exact preserved zero-byte disposable artifact and untouched nine-byte VERIFIED followed by LF control.',rationale:'The complete reviewed predicate rejects the empty derivative because every required byte is missing while the original control remains preserved.'}),expectedRejectionMeaning:'SATISFIED means actual rejection of the complete empty disposable content, with the nine-byte original and conforming control preserved; it supplies no affirmative requirement proof.'}}),{p,subject}=admitted,negative=admitted.test,test=e.recordsForCurrentScope(p,'tests').find(row=>row.temporaryKey==='compat-frontier-native-affirmative');assert(test);assert.equal(e.recordsForCurrentScope(p,'tests').length,2);const requirement=e.recordsForCurrentScope(p,'requirements').find(row=>row.id===e.recordValue(test,'REQ_ID'));
 const affirmativeBlob=new Blob(['VERIFIED\n']),affirmativeSha=await h.sha256Bytes(affirmativeBlob),affirmativeId=e.allocateId(p,'artifacts',r.copy({payload:{purpose:'SYNTHETIC_FRONTIER_AFFIRMATIVE_INPUT'}}));await r.store.putArtifact({artifactId:affirmativeId,jobId:p.job.JOB_ID,blob:affirmativeBlob,filename:'result.txt',mediaType:'text/plain',expectedSha256:affirmativeSha});e.registerArtifactBytes(p,r.copy({stage:8,artifactId:affirmativeId,filename:'result.txt',mediaType:'text/plain',byteSize:9,sha256:affirmativeSha}));p.activeStage=8;
 // The synthetic canonical product isolates result resolution. Actual prior
 // gates are asserted below; this product supplies no later-stage completion.
 const positiveBytes=new Uint8Array(await affirmativeBlob.arrayBuffer());
 let positiveProductId=null;const positivePredicate=project=>smallNativePositiveControl(r,project,test,{TARGET:{artifactId:affirmativeId,sha256:affirmativeSha,bytes:positiveBytes.slice()}},{productId:positiveProductId,activateProduct:false});
 const ordinary=await positivePredicate(p);
 assert.equal(e.currentScope(p).productId,null,'EVIDENCE_CHAIN_SYNTHETIC_PRODUCT_DOES_NOT_ALTER_PREPRODUCT_BINDING_ORACLE');
 positiveProductId=e.recordValue(ordinary,'PRODUCT_ID');const receiptInput=e.clone(p);
 const nativeInputAuthorityControls=[];
 const nativeSufficiency=project=>{const currentTest=e.records(project,'tests').find(row=>row.id===test.id),currentResult=e.records(project,'deterministicResults').find(row=>row.id===ordinary.id);return e.evaluateEvidenceSufficiency(project,{requirement,test:currentTest,result:currentResult});};
 const positiveSufficiency=nativeSufficiency(p);assert.equal(positiveSufficiency.sufficient,true,'EVIDENCE_CHAIN_NATIVE_INPUT_POSITIVE_ORACLE');assert(positiveSufficiency.verifiedArtifactIds.includes(affirmativeId));
 const rejectNativeInput=(name,project)=>{const state=nativeSufficiency(project);assert.equal(state.sufficient,false,'EVIDENCE_CHAIN_NATIVE_INPUT_AUTHORITY_ORACLE: '+name);assert.equal(state.verifiedArtifactIds.length,0,'EVIDENCE_CHAIN_NATIVE_INPUT_AUTHORITY_ORACLE: '+name);assert(state.reasons.some(reason=>reason.includes('application-verified artifact bytes')));nativeInputAuthorityControls.push({name,rejected:true,verifiedArtifactIds:state.verifiedArtifactIds});};
 await r.store.deleteArtifact(affirmativeId,p.job.JOB_ID);rejectNativeInput('missing-actual-input-bytes',p);await r.store.putArtifact({artifactId:affirmativeId,jobId:p.job.JOB_ID,blob:affirmativeBlob,filename:'result.txt',mediaType:'text/plain'});
 // Corrupt only the isolated storage double, retaining canonical metadata. The
 // production reader must withdraw custody after hashing the actual bytes.
 const storedInput=storedArtifactBody(r,affirmativeId),originalInputBlob=storedInput.blob;storedInput.blob=new Blob(['CORRUPTED']);await r.store.getArtifact(affirmativeId);rejectNativeInput('wrong-actual-input-bytes',p);storedInput.blob=originalInputBlob;await r.store.getArtifact(affirmativeId);
 for(const [name,change] of [
  ['changed-current-test-binding',(project,row,currentTest)=>{currentTest.fields.EXECUTABLE_INPUT_BINDINGS.TARGET=r.copy({kind:'ARTIFACT',source:'EXPLICIT_ARTIFACT',artifactId:requirement.id});currentTest.EXECUTABLE_INPUT_BINDINGS=currentTest.fields.EXECUTABLE_INPUT_BINDINGS;e.refreshRecordHashes(currentTest,'tests');}],
  ['changed-current-test-spec',(project,row,currentTest)=>{currentTest.fields.EXECUTABLE_SPEC.steps.at(-1).value='CHANGED';currentTest.EXECUTABLE_SPEC=currentTest.fields.EXECUTABLE_SPEC;e.refreshRecordHashes(currentTest,'tests');}],
  ['forged-result-runtime-source',(project,row)=>{row.source='AGENT_CLAIM';e.refreshRecordHashes(row,'deterministicResults');}],
  ['forged-evidence-runtime-source',(project,row)=>{const item=e.records(project,'evidenceRecords').find(item=>row.evidenceRefs.includes(item.id));item.source='AGENT_CLAIM';e.refreshRecordHashes(item,'evidenceRecords');}],
  ['wrong-payload-input-family',(project,row)=>{const item=e.records(project,'evidenceRecords').find(item=>row.evidenceRefs.includes(item.id)),payload=JSON.parse(e.recordValue(item,'APPLICATION_EVIDENCE_CONTENT'));payload.inputArtifacts[0].artifactId=requirement.id;item.fields.APPLICATION_EVIDENCE_CONTENT=item.APPLICATION_EVIDENCE_CONTENT=JSON.stringify(payload);row.nativeExecutionIdentitySha256=h.sha256Value(r.copy(payload));e.refreshRecordHashes(item,'evidenceRecords');e.refreshRecordHashes(row,'deterministicResults');}],
  ['wrong-payload-input-filename',(project,row)=>{const item=e.records(project,'evidenceRecords').find(item=>row.evidenceRefs.includes(item.id)),payload=JSON.parse(e.recordValue(item,'APPLICATION_EVIDENCE_CONTENT'));payload.inputArtifacts[0].filename='other.txt';item.fields.APPLICATION_EVIDENCE_CONTENT=item.APPLICATION_EVIDENCE_CONTENT=JSON.stringify(payload);row.nativeExecutionIdentitySha256=h.sha256Value(r.copy(payload));e.refreshRecordHashes(item,'evidenceRecords');e.refreshRecordHashes(row,'deterministicResults');}],
  ['wrong-payload-input-size',(project,row)=>{const item=e.records(project,'evidenceRecords').find(item=>row.evidenceRefs.includes(item.id)),payload=JSON.parse(e.recordValue(item,'APPLICATION_EVIDENCE_CONTENT'));payload.inputArtifacts[0].byteSize=8;item.fields.APPLICATION_EVIDENCE_CONTENT=item.APPLICATION_EVIDENCE_CONTENT=JSON.stringify(payload);row.nativeExecutionIdentitySha256=h.sha256Value(r.copy(payload));e.refreshRecordHashes(item,'evidenceRecords');e.refreshRecordHashes(row,'deterministicResults');}]
 ]){const changed=e.clone(p),row=e.records(changed,'deterministicResults').find(row=>row.id===ordinary.id),currentTest=e.records(changed,'tests').find(row=>row.id===test.id);change(changed,row,currentTest);rejectNativeInput(name,changed);}
 assert.equal(nativeSufficiency(p).sufficient,true,'EVIDENCE_CHAIN_NATIVE_INPUT_RESTORED_CONTROL_ORACLE');
 const beforeReceipt=e.clone(p),beforeChain=e.constructEvidenceChains(beforeReceipt).find(row=>e.recordValue(row,'REQ_ID')===requirement.id),beforeMissing=e.recordValue(beforeChain,'MISSING_LINKS');
 assert(e.recordValue(beforeChain,'TEST_ID').includes(negative.id),'EVIDENCE_CHAIN_FUTURE_INVENTORY_ORACLE: future test was removed from the registered chain.');
 assert.equal(beforeMissing.includes('TEST_RESULT:'+negative.id),requiredBy===29,'EVIDENCE_CHAIN_DUE_FRONTIER_ORACLE: result requirements disagree with the independently declared Stage29 due frontier.');
 const future=e.evidenceChainResultState(p,requirement,{stage:29}),futureTiming=future.states.find(row=>row.testId===negative.id);
 assert.equal(futureTiming.valid,true);assert.equal(futureTiming.targetAvailability,'TRUE');assert.equal(futureTiming.executableNow,true);assert.equal(futureTiming.dueNow,requiredBy===29);assert.equal(future.complete,requiredBy===30,'EVIDENCE_CHAIN_ORDINARY_CONTROL_ORACLE: '+JSON.stringify({missing:future.missing,nativeCurrent:e.applicationNativeResultCurrent(p,'deterministicResults',ordinary,test),contract:e.evaluateEvidenceContract(test,ordinary,null,p),sufficiency:e.evaluateEvidenceSufficiency(p,{requirement,test,result:ordinary}),effective:e.evaluateResultConsistency('deterministicResults',ordinary,test,p),testRole:e.recordValue(test,'TEST_ROLE'),ordinary}));
 const due=e.evidenceChainResultState(p,requirement,{stage:30});assert.equal(due.complete,false);assert(due.missing.includes('TEST_RESULT:'+negative.id),'EVIDENCE_CHAIN_DUE_MISSING_ORACLE');
 const badTiming=e.clone(p),badTest=badTiming.projectData.tests.find(row=>row.id===negative.id);badTest.fields.REQUIRED_BY_STAGE='30';badTest.REQUIRED_BY_STAGE='30';e.refreshRecordHashes(badTest,'tests');
 assert(e.evidenceChainResultState(badTiming,requirement,{stage:29}).missing.includes('INVALID_TEST_TIMING:'+negative.id),'EVIDENCE_CHAIN_INVALID_TIMING_ORACLE');
 for(const phase of['REGISTRY_CLOSURE','TERMINAL_DELIVERY']){
  const late=e.clone(receiptInput),lateTest=late.projectData.tests.find(row=>row.id===negative.id);for(const[key,value]of Object.entries({VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:30,REQUIRED_BY_STAGE:30,DELIVERY_REQUIRED:true})){lateTest.fields[key]=value;lateTest[key]=value;}e.refreshRecordHashes(lateTest,'tests');
  const timing=e.testDueState(late,lateTest,30,{subjectFamily:'tests',subjectId:negative.id});assert.equal(timing.valid,true,'EVIDENCE_CHAIN_LATE_DECLARATION_ORACLE');assert.notEqual(timing.targetAvailability,'TRUE','EVIDENCE_CHAIN_LATE_TARGET_ORACLE: absent canonical release targets were fabricated.');assert.equal(timing.blocking,true);assert.equal(timing.executableNow,false);assert(e.evidenceChainResultState(late,requirement,{stage:30}).missing.includes('UNAVAILABLE_TEST_TARGET:'+negative.id),'EVIDENCE_CHAIN_LATE_MISSING_TARGET_ORACLE');
 }

 const noOrdinary=e.clone(p);noOrdinary.projectData.deterministicResults=noOrdinary.projectData.deterministicResults.filter(row=>row.id!==ordinary.id);
 assert(e.evidenceChainResultState(noOrdinary,requirement,{stage:29}).missing.includes('TEST_RESULT:'+test.id),'EVIDENCE_CHAIN_ORDINARY_MISSING_ORACLE');
 const wrongRole=e.clone(p),misbound=wrongRole.projectData.deterministicResults.find(row=>row.id===ordinary.id);misbound.fields.TEST_ID=negative.id;misbound.TEST_ID=negative.id;misbound.relationships.TEST_ID=negative.id;e.refreshRecordHashes(misbound,'deterministicResults');
 assert(e.evidenceChainResultState(wrongRole,requirement,{stage:30}).missing.includes('TEST_RESULT:'+negative.id),'EVIDENCE_CHAIN_NEGATIVE_ORDINARY_SUBSTITUTION_ORACLE');
 for(let n=1;n<8;n++)assert.equal(e.gate(n,receiptInput).complete,true,'EVIDENCE_CHAIN_ACTUAL_PREREQUISITE_GATE_ORACLE: '+n);receiptInput.activeStage=8;
 const packet=await reserveDefinitionCompatibilityPacket(r,receiptInput,8,'EXECUTE_FAILURE_TEST'),prompt=packet.prompt,binding=prompt.contextManifest.deferredExecutionBinding;
 assert.equal(binding.subjectId,subject.id);assert.equal(binding.testId,negative.id);assert.equal(binding.phase,'FAILURE_VALIDATION');
 const original={content:'VERIFIED\n'},disposable=structuredClone(original);disposable.content=await (await r.store.getArtifact(emptyId,{jobId:p.job.JOB_ID})).blob.text();const rejection=disposable.content!==original.content;assert.equal(rejection,true);assert.equal(disposable.content,'');assert.equal(original.content,'VERIFIED\n');
 const isolation={kind:'TEST_PROJECT_CLONE',identity:'synthetic-chain-fixture-'+subject.id},raw=JSON.stringify({synthetic:true,fixture:binding.fixture,fixtureSha256:binding.fixtureSha256,isolation,original,disposable,predicate:'complete content equals the exact nine-byte VERIFIED followed by LF',rejection});
 const blob=new Blob([raw],{type:'application/json'}),sha=await h.sha256Bytes(blob),slot=packet.manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert(slot,'EVIDENCE_CHAIN_ACTUAL_RETURNED_OBSERVATION_SLOT_ORACLE');
 const report={schema:s.DEFERRED_EXECUTION_EVIDENCE.schema,binding,phase:'FAILURE_VALIDATION',result:'SATISFIED',isolation,observedResult:'The declared required-content predicate rejected the disposable empty content.',performer:'Synthetic Node verifier; no real external-system execution is asserted.',evidenceLocation:'synthetic-chain-observation.json',isolationEvidence:'Original and disposable values plus the actual rejection are retained in native stored/read-back bytes.'};
 const envelope={schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:8,operation:'EXECUTE_FAILURE_TEST',promptIdentity:packet.manifest.promptIdentity,packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,scope:prompt.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{regressionExecutions:[{tempKey:'receipt',fields:{PHASE:'FAILURE_VALIDATION',RESULT:'SATISFIED'},relationships:{MUTATION_ID:{recordId:subject.id}},evidenceRefs:['execution'],notes:'Synthetic resolver fixture; no release acceptance claimed.'}]},evidence:[{temporaryKey:'execution',kind:'EXTERNAL_EXECUTION',description:'Actual synthetic disposable predicate observation',authorityType:'EXTERNAL_SYSTEM',location:'synthetic-chain-observation.json',content:JSON.stringify(report),attachmentRef:{tempKey:'returned-observation'},notes:'Synthetic external-route fixture, not a real external system.'}],unresolved:[],warnings:[],attachments:[{temporaryKey:'returned-observation',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'synthetic-chain-observation.json',mediaType:'application/json',byteSize:blob.size,sha256:sha}]};
 const admittedReceipt=await submitDefinitionCompatibilityFile(r,packet,envelope,{accept:true,returnedAttachments:[{temporaryKey:'returned-observation',bytes:Buffer.from(raw,'utf8')}]}),accepted=admittedReceipt.p,receipt=e.records(accepted,'regressionExecutions').find(row=>e.recordValue(row,'MUTATION_ID')===subject.id),receiptEvidence=e.records(accepted,'evidenceRecords').find(row=>receipt.evidenceRefs.includes(row.id)),artifactId=e.recordValue(receiptEvidence,'ATTACHMENT_ID');assert.equal(await (await r.store.getArtifact(artifactId,{jobId:p.job.JOB_ID})).blob.text(),raw);
 assert(receipt);const immediatelyAcceptedPlan=e.deferredExecutionPlan(accepted,30).items.find(row=>row.subjectId===subject.id);if(!immediatelyAcceptedPlan.completed){const contextFiles=[];for(const retainedPrompt of accepted.projectData.generatedPrompts)for(const identity of retainedPrompt.contextManifest?.promptContext?.attachments||[]){const member=await r.store.readPromptContextFile(retainedPrompt,accepted.job.JOB_ID,identity.path);contextFiles.push({...identity,text:await member.blob.text()});}fs.writeFileSync('/workspace/scratch/stage-contracts-frontier-immediate-accepted-checkpoint-'+requiredBy+'.json',JSON.stringify({project:accepted,artifacts:await captureArtifactFixture(r.store,accepted.job.JOB_ID),contextFiles,archivedFixtureClockUtc:ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC,synthetic:true,actualBrowser:false,earlierCompleteFlagsForced:false}));}assert.equal(immediatelyAcceptedPlan.completed,true,'EVIDENCE_CHAIN_IMMEDIATE_ACCEPTED_TYPED_RECEIPT_ORACLE: '+JSON.stringify({compatibility:immediatelyAcceptedPlan.compatibility.issues,reasons:immediatelyAcceptedPlan.reasons,attachment:e.deferredReceiptAttachmentState(accepted,receipt).allowed,originalScope:binding.compatibilityBinding.scope,currentScope:immediatelyAcceptedPlan.binding.compatibilityBinding.scope}));positiveProductId=null;const acceptedOrdinary=await positivePredicate(accepted),acceptedPlan=e.deferredExecutionPlan(accepted,30).items.find(row=>row.subjectId===subject.id);if(!acceptedPlan.completed){const contextFiles=[];for(const retainedPrompt of accepted.projectData.generatedPrompts)for(const identity of retainedPrompt.contextManifest?.promptContext?.attachments||[]){const member=await r.store.readPromptContextFile(retainedPrompt,accepted.job.JOB_ID,identity.path);contextFiles.push({...identity,text:await member.blob.text()});}fs.writeFileSync('/workspace/scratch/stage-contracts-frontier-accepted-receipt-checkpoint-'+requiredBy+'.json',JSON.stringify({project:accepted,artifacts:await captureArtifactFixture(r.store,accepted.job.JOB_ID),contextFiles,archivedFixtureClockUtc:ARCHIVED_DEFERRED_FIXTURE_CLOCK_UTC,synthetic:true,actualBrowser:false,earlierCompleteFlagsForced:false}));}assert.equal(acceptedPlan.completed,true,'EVIDENCE_CHAIN_CURRENT_TYPED_RECEIPT_ORACLE: '+JSON.stringify({compatibility:acceptedPlan.compatibility.issues,reasons:acceptedPlan.reasons,receipt:receipt.id,attachment:e.deferredReceiptAttachmentState(accepted,receipt),originalBinding:binding,currentBinding:acceptedPlan.binding}));
 const completed=e.evidenceChainResultState(accepted,requirement,{stage:30}),typed=completed.results.find(item=>item.record.id===receipt.id);assert.equal(completed.complete,true,'EVIDENCE_CHAIN_TYPED_RESULT_ORACLE: '+JSON.stringify(completed.missing));assert.equal(typed.kind,'DEFERRED_OBLIGATION');assert.equal(typed.completed,true);
 const receiptBeforeGraph=JSON.stringify(receipt),acceptedChain=e.constructEvidenceChains(accepted).find(row=>e.recordValue(row,'REQ_ID')===requirement.id);assert.equal(e.recordValue(acceptedChain,'TEST_RESULT_ID').includes(receipt.id),requiredBy===29,'EVIDENCE_CHAIN_TYPED_DUE_LINK_ORACLE');assert.equal(JSON.stringify(e.records(accepted,'regressionExecutions').find(row=>row.id===receipt.id)),receiptBeforeGraph,'EVIDENCE_CHAIN_FUTURE_HISTORY_PRESERVATION_ORACLE');
 // Validate a retained stored view that already references the future receipt;
 // new Stage29 derivations omit its result until due, but retain test inventory.
 const linkedView=e.clone(acceptedChain);linkedView.fields.TEST_RESULT_ID=[...new Set([...e.recordValue(linkedView,'TEST_RESULT_ID'),receipt.id])];linkedView.TEST_RESULT_ID=linkedView.fields.TEST_RESULT_ID;
 const explanation=e.evidenceChainExplanation(accepted,linkedView);assert(explanation.support.some(text=>text.includes(receipt.id)&&text.includes('only the typed execution obligation')),'EVIDENCE_CHAIN_NEGATIVE_EXPLANATION_ORACLE: '+JSON.stringify(explanation));assert(!explanation.support.some(text=>text.includes(receipt.id)&&text.includes('capable of proving the proposition')),'EVIDENCE_CHAIN_NEGATIVE_AFFIRMATIVE_ORACLE');
 const missingOrdinary=e.clone(accepted);missingOrdinary.projectData.deterministicResults=missingOrdinary.projectData.deterministicResults.filter(row=>row.id!==acceptedOrdinary.id);const missingChain=e.constructEvidenceChains(missingOrdinary).find(row=>e.recordValue(row,'REQ_ID')===requirement.id);assert(e.recordValue(missingChain,'MISSING_LINKS').includes('CANONICAL_EVIDENCE'),'EVIDENCE_CHAIN_NEGATIVE_AFFIRMATIVE_ORACLE: negative receipt supplied affirmative requirement evidence.');
 const stableChainIdentity=evidenceChainNoopIdentity(r,accepted,requirement.id,acceptedOrdinary.id);
 const removed=e.clone(accepted),removedReceipt=removed.projectData.regressionExecutions.find(row=>row.id===receipt.id);removedReceipt.active=false;e.refreshRecordHashes(removedReceipt,'regressionExecutions');
 assert(e.evidenceChainResultState(removed,requirement,{stage:29,resultIds:e.recordValue(linkedView,'TEST_RESULT_ID')}).missing.includes('CURRENT_RESULT:'+receipt.id),'EVIDENCE_CHAIN_FUTURE_STALE_LINK_ORACLE');
 for(const [name,alter]of [['subject-hash',row=>{row.fields.SUBJECT_SHA256='0'.repeat(64);row.SUBJECT_SHA256=row.fields.SUBJECT_SHA256;}],['target-shape',row=>{row.fields.TARGET_IDENTITIES[0].unregistered=true;row.TARGET_IDENTITIES=row.fields.TARGET_IDENTITIES;}],['isolation-shape',row=>{row.fields.ISOLATION.extra=true;row.ISOLATION=row.fields.ISOLATION;}],['wrong-phase',row=>{row.fields.PHASE='POST_CORRECTION';row.PHASE='POST_CORRECTION';}]]){
  const changed=e.clone(accepted),row=changed.projectData.regressionExecutions.find(item=>item.id===receipt.id);alter(row);e.refreshRecordHashes(row,'regressionExecutions');const state=e.evidenceChainResultState(changed,requirement,{stage:30});assert.equal(state.complete,false,'EVIDENCE_CHAIN_TYPED_GUARD_ORACLE: '+name);assert(state.missing.includes('TEST_RESULT:'+negative.id),'EVIDENCE_CHAIN_TYPED_GUARD_ORACLE: wrong rejection for '+name);
 }
 await r.store.deleteArtifact(artifactId,accepted.job.JOB_ID);const missingBytes=e.evidenceChainResultState(accepted,requirement,{stage:30});assert.equal(missingBytes.complete,false);assert(missingBytes.missing.includes('TEST_RESULT:'+negative.id),'EVIDENCE_CHAIN_TYPED_BYTES_ORACLE');
 results.push({case:'EVIDENCE_CHAIN_DUE_FRONTIER_AND_TYPED_RECEIPT',boundary:'Actually authored/reviewed two-test archived prerequisite and actual supported Stage7 definition admission; disposable resolver clone with a synthetic canonical product, actual positive native predicate and actual reserved ZIP, returned-slot responsefile, operator acceptance and reload of a synthetic external typed receipt. No Stage29 release journey.',future:{earliest:8,requiredBy,at29:{targetAvailability:futureTiming.targetAvailability,executableNow:futureTiming.executableNow,dueNow:futureTiming.dueNow,inventoryRetained:true,executedReceiptIncludedInStage29Graph:requiredBy===29,executedHistoryRetained:true},at30MissingRejected:true},ordinaryNativePredicate:true,nativeInputAuthorityControls,typedFailureValidationReceipt:true,negativeNotAffirmativeProof:true,staleStoredFutureLinkRejected:true,malformedTimingRejected:true,lateMissingTargetsRemainBlocked:true,wrongHashTargetIsolationAndPhaseRejected:true,missingBytesRejected:true,stableChainIdentity,synthetic:true,actualBrowser:false,completePrerequisiteStages:false});
}
async function evidenceChainFrontierFaults({only=null}={}){
 const file='workflow-engine.js',original=fs.readFileSync(file,'utf8'),faults=[];
 for(const[name,before,after,oracle,run]of[
  ['evidence-chain-future-treated-as-due',"if(!timing.dueNow)continue;\n    const negativeOnly=", "if(false&&!timing.dueNow)continue;\n    const negativeOnly=",'EVIDENCE_CHAIN_DUE_FRONTIER_ORACLE',evidenceChainFrontierCases],
  ['evidence-chain-stored-result-current-guard-omitted',"if(resultIds!==null){const currentIds=new Set(allResults.map(item=>recordId(item.record,item.collection)));", "if(false&&resultIds!==null){const currentIds=new Set(allResults.map(item=>recordId(item.record,item.collection)));",'EVIDENCE_CHAIN_FUTURE_STALE_LINK_ORACLE',evidenceChainFrontierCases],
  // Keep PRE history available to the native POST executor; remove it only
  // from the chain reader whose missing-link behavior this fault exercises.
  ['evidence-chain-historical-pre-receipt-omitted','for(const id of [...item.priorReceipts,...item.receipts]){','for(const id of item.receipts){','EVIDENCE_CHAIN_PRE_POST_TYPED_ORACLE',deferredRegressionJourney],
  ['evidence-chain-noop-record-reuse-omitted','const unchangedPrior=prior&&prior.recordSha256===hash.recordSha256(prior)', 'const unchangedPrior=false&&prior&&prior.recordSha256===hash.recordSha256(prior)','EVIDENCE_CHAIN_NOOP_TARGET_IDENTITY_ORACLE',evidenceChainFrontierCases],
  ['evidence-chain-negative-receipt-promoted-to-affirmative',"if(item.kind==='REQUIREMENT_PROOF'&&recordValue(item.test,'TEST_ROLE')!=='NEGATIVE_ONLY')affirmativeEvidenceIds.add(id);",'affirmativeEvidenceIds.add(id);','EVIDENCE_CHAIN_NEGATIVE_AFFIRMATIVE_ORACLE',r=>evidenceChainFrontierCases(r,{requiredBy:29})]
 ]){
  if(only&&name!==only)continue;
  assert.equal(original.split(before).length-1,1,'EVIDENCE_CHAIN_FAULT_ANCHOR_ORACLE: '+name);let caught;
  try{await run(runtime({[file]:original.replace(before,after)}));}catch(error){caught=error;}
  assert(caught?.message.includes(oracle),'Fault was not caught by its intended evidence-chain invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true,observedCode:caught.code,observedMessage:caught.message,boundary:'Direct isolated canonical chain result resolver; actual native predicate or typed synthetic receipt'});assert.equal(fs.readFileSync(file,'utf8'),original);
 }
 if(only)assert.equal(faults.length,1,'EVIDENCE_CHAIN_FAULT_SELECTION_ORACLE: '+only);
 return faults;
}
// These controls reuse an identity-checked, actually authored/reviewed synthetic
// prerequisite. Its recorded clock is deliberate: current external capability
// expiry and physical acceptance are different obligations.
async function stageSixNativeMembershipAuthority(sources={}) {
 const r=runtime(sources),e=r.engine,h=r.runtime.closedLoopHash,prefix=deferredReviewedPrerequisiteFixture(r,'nativeStage7');replayArchivedDeferredFixtureAtRecordedTime(r,prefix);
 const p=r.copy(prefix.project);await restoreArtifactFixture(r.store,prefix.artifacts);await hydrateRetainedPromptContexts(r,p,prefix.contextFiles);
 const test=e.recordsForCurrentScope(p,'tests').find(row=>row.temporaryKey==='compat-due-native-failureTests'),binding=e.recordValue(test,'EXECUTABLE_INPUT_BINDINGS').FIXTURE,artifactId=binding.artifactId,originalArtifact=e.records(p,'artifacts').find(row=>row.id===artifactId),originalScope=r.copy(originalArtifact.scope),original=r.copy(p);
 const prompt=r.prompts.reserveAndBuildPromptRecord(p,6,{operation:'COMPLETE'}).prompt;
 assert.notEqual(prompt.scope.testSuiteVersion,originalScope.testSuiteVersion);
 const snapshots=e.stageSixNativeInputMembership(p,{tests:[test],promptRecord:prompt});
 assert.equal(snapshots.length,1,'STAGE6_NATIVE_MEMBERSHIP_OWNER_ORACLE: current authorized input needs an exact reversible output-suite membership');assert.equal(snapshots[0].id,artifactId);assert.deepEqual(r.copy(snapshots[0].record),r.copy(originalArtifact));
 const applied=r.copy(p);e.stageSixNativeInputMembership(applied,{tests:[test],promptRecord:prompt,apply:true});applied.job.CURRENT_TEST_SUITE_VERSION=prompt.scope.testSuiteVersion;
 assert.equal(e.resolveNativeTestBinding(test,'FIXTURE',binding,applied).id,artifactId,'STAGE6_NATIVE_MEMBERSHIP_APPLY_ORACLE');assert.equal(e.recordValue(e.records(applied,'artifacts').find(row=>row.id===artifactId),'SHA256'),e.recordValue(originalArtifact,'SHA256'));assert.deepEqual(r.copy({...e.records(applied,'artifacts').find(row=>row.id===artifactId).scope,testSuiteVersion:originalScope.testSuiteVersion}),originalScope);
 const negatives=[],reject=(name,project,record,provided)=>{const before=JSON.stringify(project);assert.throws(()=>e.stageSixNativeInputMembership(project,{tests:[record],promptRecord:provided,apply:true}),error=>error.code==='INVALID_TEST_IR_BINDING','STAGE6_NATIVE_MEMBERSHIP_AUTHORITY_ORACLE: '+name);assert.equal(JSON.stringify(project),before,'STAGE6_NATIVE_MEMBERSHIP_REJECTION_ATOMICITY_ORACLE: '+name);negatives.push(name);};
 let changed=r.copy(prompt);changed.contextManifest.readCollections.artifacts=[];reject('not-published',r.copy(p),r.copy(test),changed);
 changed=r.copy(prompt);changed.contextManifest.readCollections.artifacts.find(row=>row.id===artifactId).contentSha256='0'.repeat(64);reject('changed-published-content',r.copy(p),r.copy(test),changed);
 changed=r.copy(prompt);changed.contextManifest.readCollections.artifacts.find(row=>row.id===artifactId).scope.testSuiteVersion='WRONG-SUITE';reject('changed-published-scope',r.copy(p),r.copy(test),changed);
 let project=r.copy(p);project.job.CURRENT_INPUT_VERSION='FOREIGN-INPUT';reject('foreign-current-input',project,r.copy(test),prompt);
 project=r.copy(p);const stale=e.records(project,'artifacts').find(row=>row.id===artifactId);stale.scope.testSuiteVersion='RETAINED-UNRELATED-SUITE';e.refreshRecordHashes(stale,'artifacts');reject('unrelated-retained-artifact',project,r.copy(test),prompt);
 let record=r.copy(test);record.fields.EXECUTABLE_INPUT_BINDINGS.FIXTURE.artifactId=e.recordValue(test,'REQ_ID');record.EXECUTABLE_INPUT_BINDINGS=record.fields.EXECUTABLE_INPUT_BINDINGS;reject('wrong-family',r.copy(p),record,prompt);
 record=r.copy(test);record.fields.EXECUTABLE_INPUT_BINDINGS.SUITE={kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_TEST_SUITE_VERSION',valueSha256:h.sha256Value(original.job.CURRENT_TEST_SUITE_VERSION)};record.EXECUTABLE_INPUT_BINDINGS=record.fields.EXECUTABLE_INPUT_BINDINGS;reject('old-input-suite-canonical-hash',r.copy(p),record,prompt);
 record.fields.EXECUTABLE_INPUT_BINDINGS.SUITE.valueSha256=h.sha256Value(prompt.scope.testSuiteVersion);assert.equal(e.stageSixNativeInputMembership(p,{tests:[record],promptRecord:prompt}).length,1,'STAGE6_NATIVE_CANONICAL_OUTPUT_CONTROL_ORACLE');
 await r.store.deleteArtifact(artifactId,p.job.JOB_ID);reject('missing-verified-byte-custody',r.copy(p),r.copy(test),prompt);
 assert.equal(negatives.length,8);
 return {case:'STAGE6_NATIVE_MEMBERSHIP_AUTHORITY',boundary:'Actual retained artifact-byte restoration and generated author context, followed by shared projected-membership owner on disposable canonical clones. Full file/operator/store integration is the separate restoration control.',snapshotsExact:true,currentInputAdoptedWithoutChangingBytes:true,otherScopeDimensionsRetained:true,reservedOutputCanonicalBindingAccepted:true,negativeCases:negatives,rejectionAtomic:true,synthetic:true,actualBrowser:false};
}
async function stageSixNativeBindingRestoration(sources={}) {
 const r=runtime(sources),e=r.engine,h=r.runtime.closedLoopHash,prefix=deferredReviewedPrerequisiteFixture(r,'nativeStage7');
 replayArchivedDeferredFixtureAtRecordedTime(r,prefix);
 let p=r.copy(prefix.project);await restoreArtifactFixture(r.store,prefix.artifacts);await hydrateRetainedPromptContexts(r,p,prefix.contextFiles);
 p=await activateRetainedFixtureVariance(r,p);
 for(let stage=1;stage<=6;stage++)assert.equal(e.gate(stage,p).complete,true,'STAGE6_NATIVE_REVIEWED_PREREQUISITE_ORACLE: '+stage);
 const selected=e.acceptedChanges(p,6).find(row=>row.operation==='COMPLETE'&&row.reservedTargetSnapshots?.some(item=>item.collection==='artifacts'));
 assert(selected,'STAGE6_NATIVE_ACTUAL_MEMBERSHIP_SNAPSHOT_ORACLE');
 const snapshot=selected.reservedTargetSnapshots.find(item=>item.collection==='artifacts'),artifactId=snapshot.id,raws=p.projectData.rawResponses.map(row=>({id:row.rawResponseId,text:row.completeRawResponse})),snapshotBefore=JSON.stringify(snapshot),oldArtifact=e.records(p,'artifacts').find(row=>row.id===artifactId),oldScope=r.copy(oldArtifact.scope);
 const typed=e.recordsForCurrentScope(p,'tests').find(row=>row.temporaryKey==='compat-due-native-failureTests');assert.equal(e.resolveNativeTestBinding(typed,'FIXTURE',e.recordValue(typed,'EXECUTABLE_INPUT_BINDINGS').FIXTURE,p).id,artifactId);
 const draft=r.copy(p);e.invalidateAcceptedResponse(draft,{stage:6,rawResponseId:selected.rawResponseId,reason:'Synthetic normal accepted-author refinement',operatorLabel:'SYNTHETIC_OPERATOR'});
 assert.equal(e.records(draft,'artifacts').find(row=>row.id===artifactId).scope.testSuiteVersion,null,'STAGE6_NATIVE_RESTORATION_ORACLE: invalidation must restore the legitimate input before storage admission');
 const impact=r.store.mutationImpact(p,draft);p=await r.store.writeProject(draft,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});p=await r.store.readProject(p.job.JOB_ID);
 const restored=e.records(p,'artifacts').find(row=>row.id===artifactId);
 assert.equal(restored.scope.testSuiteVersion,null,'STAGE6_NATIVE_RESTORATION_ORACLE: a retained input was restored into a retired suite');
 assert.deepEqual(r.copy({...restored.scope,testSuiteVersion:oldScope.testSuiteVersion}),oldScope,'STAGE6_NATIVE_OTHER_SCOPE_RETENTION_ORACLE');
 assert.equal(JSON.stringify(p.projectData.acceptedChanges.find(row=>row.changeId===selected.changeId).reservedTargetSnapshots.find(item=>item.id===artifactId)),snapshotBefore,'STAGE6_NATIVE_HISTORICAL_SNAPSHOT_ORACLE');
 assert.equal(e.recordsForCurrentScope(p,'artifacts').find(row=>row.id===artifactId)?.id,artifactId,'STAGE6_NATIVE_RESTORATION_ORACLE: legitimate input disappeared');
 const packet=await reserveDefinitionCompatibilityPacket(r,p,6,'COMPLETE');
 assert(packet.prompt.contextManifest.readCollections.artifacts.some(row=>row.id===artifactId),'STAGE6_NATIVE_RESTORATION_ORACLE: actual next ZIP omits restored input');
 const members=packet.members.filter(row=>row.canonicalPath==='instruction.txt'||packet.manifest.contextFiles.some(file=>file.path===row.canonicalPath)).map(row=>Buffer.from(row.bytes).toString('utf8')).join('\n');
 assert(members.includes(artifactId),'STAGE6_NATIVE_RESTORATION_ORACLE: no exported carrier supplies the restored identity');
 const publicMembers=[];for(const member of packet.members){if(packet.manifest.contextFiles.some(file=>file.path===member.canonicalPath)){const value=JSON.parse(Buffer.from(member.bytes).toString('utf8'));publicMembers.push(...(value.members||[]));}}for(const match of members.matchAll(/BEGIN_UNTRUSTED_DATA_BLOCK\s*([\s\S]*?)\s*END_UNTRUSTED_DATA_BLOCK/g)){try{publicMembers.push(JSON.parse(match[1]));}catch{}}
 assert(JSON.parse(publicMembers.find(row=>row.sourceIdentity==='stage06.availableArtifactBindings').value).some(row=>row.artifactId===artifactId),'STAGE6_NATIVE_PUBLIC_INPUT_ORACLE');
 const catalog=JSON.parse(publicMembers.find(row=>row.sourceIdentity==='stage06.availableCanonicalBindings').value),suiteEntry=catalog['JOB.CURRENT_TEST_SUITE_VERSION'];
 assert.equal(suiteEntry.value,packet.prompt.scope.testSuiteVersion,'STAGE6_RESERVED_CANONICAL_BINDING_ORACLE');assert.notEqual(suiteEntry.value,packet.p.job.CURRENT_TEST_SUITE_VERSION,'STAGE6_RESERVED_CANONICAL_BINDING_ORACLE');assert.equal(suiteEntry.valueSha256,h.sha256Value(packet.prompt.scope.testSuiteVersion));assert.equal(catalog['JOB.CURRENT_INPUT_VERSION'].value,packet.p.job.CURRENT_INPUT_VERSION);
 const beforeRaw=p.projectData.rawResponses.find(row=>row.rawResponseId===selected.rawResponseId),envelope=JSON.parse(beforeRaw.completeRawResponse);
 const boundTest=envelope.records.tests.find(row=>row.tempKey==='compat-due-native-failureTests');boundTest.fields.EXECUTABLE_INPUT_BINDINGS.SUITE={kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_TEST_SUITE_VERSION',valueSha256:suiteEntry.valueSha256};

 Object.assign(envelope,{promptIdentity:packet.manifest.promptIdentity,packageId:packet.manifest.packageId,operationReservationId:packet.manifest.operationReservationId,challengeNonce:packet.manifest.challengeNonce,scope:packet.manifest.scope});
 const staleAuthor=r.ingestion.validateEnvelope(r.copy(packet.p),r.copy(envelope),{stage:6,promptRecord:packet.prompt,rawSha256:h.rawResponseSha256(JSON.stringify(envelope))});
 assert.equal(staleAuthor.valid,false,'STAGE6_NATIVE_REAUTHOR_PRIOR_REGISTRY_REJECTION_ORACLE');assert(staleAuthor.issues.some(issue=>issue.code==='INVALID_TEST_IR'&&issue.message==='Operation registry digest does not match the current registered semantics.'),'STAGE6_NATIVE_REAUTHOR_PRIOR_REGISTRY_DIAGNOSTIC_ORACLE');
 // This is a new author submission under the current published contract. The
 // retained accepted definition and its complete original raw remain unchanged.
 const currentRegistry=r.runtime.closedLoopTestRuntime.OPERATION_REGISTRY_SHA256;
 assert(members.includes(currentRegistry),'STAGE6_NATIVE_REAUTHOR_PUBLISHED_REGISTRY_ORACLE');
 for(const row of envelope.records.tests||[])if(row.fields?.EXECUTABLE_SPEC?.languageVersion)row.fields.EXECUTABLE_SPEC.operationRegistrySha256=currentRegistry;
 const done=await submitDefinitionCompatibilityFile(r,packet,envelope,{accept:true});
 const freshTest=e.recordsForCurrentScope(done.p,'tests').find(row=>row.temporaryKey==='compat-due-native-failureTests');
 assert.equal(e.resolveNativeTestBinding(freshTest,'FIXTURE',e.recordValue(freshTest,'EXECUTABLE_INPUT_BINDINGS').FIXTURE,done.p).id,artifactId,'STAGE6_NATIVE_CURRENT_BINDING_ORACLE');
 assert.equal(e.resolveTestInputBinding(done.p,freshTest,'SUITE',e.recordValue(freshTest,'EXECUTABLE_INPUT_BINDINGS').SUITE).value,packet.prompt.scope.testSuiteVersion,'STAGE6_RESERVED_CANONICAL_BINDING_ORACLE');
 assert.equal((await r.store.getArtifact(artifactId,{jobId:p.job.JOB_ID})).sha256,e.recordValue(oldArtifact,'SHA256'));
 for(const raw of raws)assert.equal(done.p.projectData.rawResponses.find(row=>row.rawResponseId===raw.id).completeRawResponse,raw.text,'STAGE6_NATIVE_RAW_RETENTION_ORACLE');
 const review=await reserveDefinitionCompatibilityPacket(r,done.p,6,'PROOF_REVIEW'),response=responseFixture({schema:r.runtime.closedLoopWorkflowSchema,engine:e,prompt:review.prompt,manifest:review.manifest,contextFiles:review.members.filter(row=>review.manifest.contextFiles.some(file=>file.path===row.canonicalPath)).map(row=>({bytes:Buffer.from(row.bytes)})),instructionBytes:Buffer.from(review.members.find(row=>row.canonicalPath==='instruction.txt').bytes)}),reviewed=await submitDefinitionCompatibilityFile(r,review,response,{accept:true});
 assert.equal(e.gate(6,reviewed.p).complete,true,'STAGE6_NATIVE_FRESH_PROOF_ORACLE');
 return {case:'STAGE6_NATIVE_BINDING_RESTORATION',archivedFixtureClockUtc:prefix.archivedFixtureClockUtc,actualNextZipSuppliesInput:true,acceptedRefinement:true,freshIndependentReview:true,storedCurrentBindingResolves:true,publishedReservedCanonicalBindingAccepted:true,artifactId,unchangedArtifactSha256:e.recordValue(oldArtifact,'SHA256'),rawResponsesPreserved:raws.length,historicalSnapshotUnchanged:true,otherScopeDimensionsRetained:true,synthetic:true,actualBrowser:false};
}
async function stageEightConditionalVersionOwnership(sources={}) {
 const r=runtime(sources),e=r.engine,restored=await deferredDefinitionRestorationFixture(r,{family:'failureTests',executionStage:8,activateCurrentVariance:true});
 let p=restored.p;for(let stage=1;stage<=7;stage++)assert.equal(e.gate(stage,p).complete,true,'STAGE8_VERSION_PREREQUISITE_ORACLE: '+stage);
 const instructionVersion=p.job.CURRENT_INSTRUCTION_VERSION,versions=JSON.stringify(p.projectData.artifactVersions.filter(row=>row.stage===8)),instructionCount=e.records(p,'instructions').length;
 const packet=await reserveDefinitionCompatibilityPacket(r,p,8,'EXECUTE_FAILURE_TEST'),returned=await deferredFailureExecutionResponseFixture({schema:r.runtime.closedLoopWorkflowSchema,hash:r.runtime.closedLoopHash},packet.manifest,packet.prompt.contextManifest.deferredExecutionBinding),done=await submitDefinitionCompatibilityFile(r,packet,returned.envelope,{accept:true,returnedAttachments:returned.returnedAttachments});
 assert.equal(done.p.job.CURRENT_INSTRUCTION_VERSION,instructionVersion,'STAGE8_CONDITIONAL_VERSION_OWNERSHIP_ORACLE: accepting a conditional receipt authored an instruction version');
 assert.equal(JSON.stringify(done.p.projectData.artifactVersions.filter(row=>row.stage===8)),versions,'STAGE8_CONDITIONAL_VERSION_OWNERSHIP_ORACLE: conditional receipt added an instruction artifact-version record');
 assert.equal(e.records(done.p,'instructions').length,instructionCount);assert.equal(e.gate(8,done.p).complete,false,'STAGE8_CONDITIONAL_NOT_AUTHOR_ORACLE');
 const author=await reserveDefinitionCompatibilityPacket(r,done.p,8,'COMPLETE'),authorResponse=responseFixture({schema:r.runtime.closedLoopWorkflowSchema,engine:e,prompt:author.prompt,manifest:author.manifest,contextFiles:author.members.filter(row=>author.manifest.contextFiles.some(file=>file.path===row.canonicalPath)).map(row=>({bytes:Buffer.from(row.bytes)})),instructionBytes:Buffer.from(author.members.find(row=>row.canonicalPath==='instruction.txt').bytes)}),complete=(await submitDefinitionCompatibilityFile(r,author,authorResponse,{accept:true})).p;assert(complete.job.CURRENT_INSTRUCTION_VERSION);assert.notEqual(complete.job.CURRENT_INSTRUCTION_VERSION,instructionVersion,'STAGE8_ORDINARY_AUTHOR_VERSION_ORACLE');assert.equal(e.recordsForCurrentScope(complete,'instructions').length,1);assert.equal(e.gate(8,complete).complete,true);
 return {case:'STAGE8_CONDITIONAL_VERSION_OWNERSHIP',conditionalReceiptAcceptedAndReloaded:true,conditionalReceiptCreatedInstructionVersion:false,ordinaryAuthorCreatesVersion:true,ordinaryStageComplete:true,rawPreserved:true,synthetic:true,actualBrowser:false};
}
async function maintainedStageBindingRegressions({only=null}={}) {
 if(only!==null)assert(['stage6-membership','stage6','stage8'].includes(only),'Unknown stage-binding regression case: '+only);
 const files=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'],sources=Object.fromEntries(files.map(file=>[file,fs.readFileSync(file,'utf8')])),observations=[],faults=[];
 for(const [name,run,anchor,replacement,oracle] of [
  ['stage6-membership',stageSixNativeMembershipAuthority,'function stageSixNativeInputMembership(project,{tests=[],promptRecord,apply=false}={}){','function stageSixNativeInputMembership(project,{tests=[],promptRecord,apply=false}={}){return [];','STAGE6_NATIVE_MEMBERSHIP_OWNER_ORACLE'],
  ['stage6',stageSixNativeBindingRestoration,'if(number===6&&snapshot.collection===\'artifacts\'&&schema.SEMANTIC_STAGE_OPERATIONS[6]?.authorOperations.includes(change.operation)){','if(false&&number===6&&snapshot.collection===\'artifacts\'&&schema.SEMANTIC_STAGE_OPERATIONS[6]?.authorOperations.includes(change.operation)){','STAGE6_NATIVE_RESTORATION_ORACLE'],
  ['stage8',stageEightConditionalVersionOwnership,'if(change&&schema.deferredExecutionFamily(Number(stage),change.operation))return null;','if(false&&change&&schema.deferredExecutionFamily(Number(stage),change.operation))return null;','STAGE8_CONDITIONAL_VERSION_OWNERSHIP_ORACLE']
 ]){if(only&&only!==name)continue;assert.equal(sources['workflow-engine.js'].split(anchor).length-1,1,'STAGE_BINDING_FAULT_ANCHOR_ORACLE: '+name);let caught;try{await run({...sources,'workflow-engine.js':sources['workflow-engine.js'].replace(anchor,replacement)});}catch(error){caught=error;}assert(caught?.message.includes(oracle),'STAGE_BINDING_FAULT_OWNER_ORACLE: '+name+' '+caught?.stack);faults.push({name,preFixEquivalentDetected:true,oracle,observedMessage:caught.message});observations.push(await run(sources));}
 assert.equal(observations.length,only?1:3,'STAGE_BINDING_EXPECTED_POPULATION_ORACLE');assert.equal(faults.length,only?1:3,'STAGE_BINDING_EXPECTED_POPULATION_ORACLE');
 return {stageBindingRegressions:'PASS',observedAtUtc:new Date().toISOString(),nodeVersion:process.version,verifierSha256:runtime().runtime.closedLoopHash.sha256Text(definitionVerifierSource),fixtureSha256:runtime().runtime.closedLoopHash.sha256Text(fs.readFileSync('verification/deferred-definition-compatibility-legacy-fixture-20261005.json','utf8')),observations,faults,sourceHashes:Object.fromEntries(files.map(file=>[file,runtime().runtime.closedLoopHash.sha256Text(sources[file])])),boundary:'Each observation names its boundary. Stage6 restoration and Stage8 version controls use an authored/reviewed archived synthetic prerequisite, actual ZIP, response-file staging/capture/admission, operator callback and transaction-adapter reload. Stage6 membership controls exercise the shared helper on isolated clones and generated context. No real external actor, browser or current-clock authority claimed.',synthetic:true,actualBrowser:false};
}
if(process.argv.includes('--fixture-decoder-bounds')){console.log(JSON.stringify(deferredFixtureDecoderBounds()));process.exit(0);}
if(process.argv.includes('--stage17-correction-parent-controls')){console.log(JSON.stringify(stage17CorrectionParentControls()));process.exit(0);}
if(process.argv.includes('--stage17-receipt-parent-controls')){const controls=stage17DeferredReceiptParentControls(),prefixFile=process.argv.find(arg=>arg.startsWith('--stage17-receipt-prefix='))?.slice('--stage17-receipt-prefix='.length);if(prefixFile){requireStage17DeferredReceiptRegression(JSON.parse(fs.readFileSync(prefixFile,'utf8')));controls.productionPrefixMarkerAccepted=true;}console.log(JSON.stringify(controls));process.exit(0);}
if(process.argv.includes('--stage-binding-regressions')){console.log(JSON.stringify(await maintainedStageBindingRegressions({only:process.argv.find(arg=>arg.startsWith('--stage-binding-case='))?.slice('--stage-binding-case='.length)})));process.exit(0);}
if(process.argv.includes('--definition-compatibility-witness-only')){console.log(JSON.stringify(await verifyDefinitionCompatibilityWitnessReplay(process.argv.find(arg=>arg.startsWith('--definition-compatibility-witness='))?.slice('--definition-compatibility-witness='.length))));process.exit(0);}
if(process.argv.includes('--definition-compatibility')){console.log(JSON.stringify(await verifyDefinitionCompatibility({onlyCase:process.argv.find(arg=>arg.startsWith('--definition-compatibility-case='))?.slice('--definition-compatibility-case='.length),witnessDirectory:process.argv.find(arg=>arg.startsWith('--definition-compatibility-witness='))?.slice('--definition-compatibility-witness='.length),prefixDirectory:process.argv.find(arg=>arg.startsWith('--definition-compatibility-prefix-dir='))?.slice('--definition-compatibility-prefix-dir='.length),generateLegacyFixture:process.argv.includes('--definition-compatibility-generate-legacy-fixture')})));process.exit(0);}
if(process.argv.includes('--evidence-chain-frontier-only')){await evidenceChainFrontierCases(runtime());await evidenceChainFrontierCases(runtime(),{requiredBy:29});console.log(JSON.stringify({evidenceChainFrontier:'PASS',results}));process.exit(0);}
const evidenceChainFault=process.argv.find(arg=>arg.startsWith('--evidence-chain-fault='))?.slice('--evidence-chain-fault='.length);
if(evidenceChainFault){console.log(JSON.stringify({evidenceChainFault:'PASS',faults:await evidenceChainFrontierFaults({only:evidenceChainFault}),sourceRestored:true}));process.exit(0);}
if(process.argv.includes('--evidence-chain-faults-only')){console.log(JSON.stringify({evidenceChainFaults:'PASS',faults:await evidenceChainFrontierFaults(),sourceRestored:true}));process.exit(0);}
if(process.argv.includes('--deferred-reservations')){await deferredReservationBoundaries(runtime());console.log(JSON.stringify({deferredReservations:'PASS',results}));process.exit(0);}
if(process.argv.includes('--conditional-handoff-material')){console.log(JSON.stringify(await verifyDeferredHandoffMaterialContract()));process.exit(0);}
if(process.argv.includes('--conditional-independent-retry')){console.log(JSON.stringify(await verifyDeferredIndependentRetryContracts()));process.exit(0);}
if(process.argv.includes('--conditional-producer-contracts')){console.log(JSON.stringify(await verifyDeferredProducerContracts()));process.exit(0);}
if(process.argv.includes('--conditional-byte-carriers')){console.log(JSON.stringify(await verifyDeferredByteCarrierContracts()));process.exit(0);}
if(process.argv.includes('--deferred-regression')){await deferredRegressionJourney(runtime());console.log(JSON.stringify({deferredRegression:'PASS',results}));process.exit(0);}
if(process.argv.includes('--deferred-native')){
 // The same focused journey can replay the runtime sources of an earlier revision, to show a regression fails there.
 const ref=process.argv.find(arg=>arg.startsWith('--source-ref='))?.slice('--source-ref='.length),overrides={};
 if(ref)for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js'])overrides[file]=execFileSync('git',['show',ref+':'+file],{encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024});
 await deferredNativeJourney(runtime(overrides));console.log(JSON.stringify({deferredNative:'PASS',source:ref||'WORKING_TREE',results}));process.exit(0);
}
const deferredFixture=process.argv.find(arg=>arg.startsWith('--deferred-fixture='))?.slice('--deferred-fixture='.length);
if(deferredFixture||process.argv.includes('--deferred-small')){await deferredReceiptJourney(runtime(),deferredFixture);console.log(JSON.stringify({deferredExecution:'PASS',results}));process.exit(0);}
if(process.argv.includes('--deferred-only')){
 const ref=process.argv.find(arg=>arg.startsWith('--source-ref='))?.slice('--source-ref='.length),overrides={};
 if(ref)for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js'])overrides[file]=execFileSync('git',['show',ref+':'+file],{encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024});
 await deferredExecutionRouting(runtime(overrides));console.log(JSON.stringify({deferredExecution:'PASS',source:ref||'WORKING_TREE',results}));process.exit(0);
}
if(process.argv.includes('--regression-only')){
 const ref=process.argv.find(arg=>arg.startsWith('--source-ref='))?.slice('--source-ref='.length),overrides={};
 if(ref)for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js'])overrides[file]=execFileSync('git',['show',ref+':'+file],{encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024});
 regressionIterationBoundary(runtime(overrides));const timingRuntime=runtime(overrides);regressionTimingConsumers(timingRuntime);failureTimingConsumers(timingRuntime);console.log(JSON.stringify({regressionTiming:'PASS',source:ref||'WORKING_TREE',results}));process.exit(0);
}
// Specification17.6 Phase02: independently expected outcomes precede the
// complete record comparison; issued identities are supplied by the fixture.
function verifyDeferredContractDiagnostics(r){
 const diagnostic=r.engine.deferredExecutionContractDiagnostic;
 const expected=[
  ['STALE_DEFERRED_EXECUTION_BINDING','Deferred execution target changed; regenerate and reconfirm the exact operation.'],
  ...[
   'Deferred receipt must reference exactly its selected subject.',
   'Deferred receipt phase does not match the selected execution.',
   'Deferred execution requires its attributable execution report.',
   'The execution report does not match the exact current fixture, phase and target identities.',
   'Actual isolated execution, performer and observation are required.',
   'Application-native execution cannot be claimed by an external response.',
   'External isolation and execution require attributable supporting evidence with verified attachment bytes.'
  ].map(message=>['INVALID_DEFERRED_EXECUTION_RECEIPT',message])
 ];
 for(const [code,message]of expected){
  assert.equal(diagnostic({code,message}),message,'DEFERRED_SAFE_CONTRACT_DIAGNOSTIC_ORACLE');
  assert.equal(diagnostic({code:'UNKNOWN_PROTOCOL_CODE',message}),null,'DEFERRED_UNTRUSTED_DIAGNOSTIC_WITHHELD_ORACLE');
  assert.equal(diagnostic({code,message:message+' FORBIDDEN_PRIOR_REVIEW_CONCLUSION'}),null,'DEFERRED_UNTRUSTED_DIAGNOSTIC_WITHHELD_ORACLE');
 }
 assert.equal(diagnostic({code:'STALE_DEFERRED_EXECUTION_BINDING',message:expected[7][1]}),null,'DEFERRED_UNTRUSTED_DIAGNOSTIC_WITHHELD_ORACLE');
 assert.equal(diagnostic({code:'INVALID_DEFERRED_EXECUTION_RECEIPT',message:expected[0][1]}),null,'DEFERRED_UNTRUSTED_DIAGNOSTIC_WITHHELD_ORACLE');
 assert.equal(diagnostic({code:'INVALID_DEFERRED_EXECUTION_RECEIPT',message:{text:expected[7][1]}}),null,'DEFERRED_UNTRUSTED_DIAGNOSTIC_WITHHELD_ORACLE');
}

function assertPreservedValidationResult(r,project,{prior,prepared,prompt,rawResponseId,text,stage,caseId,valid,issues,status,receiptState}) {
 const oracle='VALIDATION_RESULT_PRESERVATION_ORACLE '+caseId,plain=value=>JSON.parse(JSON.stringify(value));
 const validationId=prepared.validation.validationId,receiptId=prepared.receipt.receiptId;
 assert.equal(typeof validationId,'string',oracle);assert.ok(validationId.length>0,oracle);
 assert.equal(typeof receiptId,'string',oracle);assert.ok(receiptId.length>0,oracle);
 assert.equal(new Date(prepared.validation.createdAt).toISOString(),prepared.validation.createdAt,oracle);
 assert.equal(prior.projectData.responseValidations.some(row=>row.validationId===validationId),false,oracle);
 assert.equal(project.projectData.responseValidations.length,prior.projectData.responseValidations.length+1,oracle);
 const one=(family,key,id)=>{const rows=project.projectData[family].filter(row=>row[key]===id);assert.equal(rows.length,1,oracle+' '+family);return rows[0];};
 const validation=one('responseValidations','validationId',validationId),raw=one('rawResponses','rawResponseId',rawResponseId),receipt=one('outputReceipts','receiptId',receiptId);
 const expected={validationId,rawResponseId,jobId:prior.job.JOB_ID,stage,promptId:prompt.instructionId||prompt.promptId,promptSha256:prompt.bodySha256||prompt.sha256,createdAt:prepared.validation.createdAt,valid,issues,errorCount:valid?0:1,warningCount:issues.filter(row=>row.severity==='WARNING').length,responseSchema:'closed-loop-stage-response/3',responseType:'DATA_PROPOSAL',status,attemptPromptId:prompt.instructionId||prompt.promptId,receiptId};
 assert.deepEqual(plain(validation),expected,oracle+' complete-record');
 assert.equal(raw.validationId,validationId,oracle);assert.equal(raw.receiptId,receiptId,oracle);assert.equal(raw.completeRawResponse,text,oracle);
 assert.equal(raw.jobId,prior.job.JOB_ID,oracle);assert.equal(raw.stage,stage,oracle);assert.equal(raw.promptInstructionId,expected.promptId,oracle);assert.equal(raw.promptBodySha256,expected.promptSha256,oracle);
 assert.equal(raw.sha256,r.runtime.closedLoopHash.sha256Text(text),oracle);assert.equal(raw.status,valid?(status==='VALID'?'VALIDATED_PENDING_REVIEW':'ACCEPTED_DATA_CHANGE'):'VALIDATION_FAILED',oracle);
 assert.equal(receipt.validationId,validationId,oracle);assert.equal(receipt.rawResponseId,rawResponseId,oracle);assert.equal(receipt.rawResponseSha256,raw.sha256,oracle);
 assert.equal(receipt.jobId,prior.job.JOB_ID,oracle);assert.equal(receipt.stage,stage,oracle);assert.equal(receipt.promptInstructionId,expected.promptId,oracle);assert.equal(receipt.promptSha256,prompt.sha256||prompt.bodySha256,oracle);
 assert.deepEqual(plain(receipt.deviations),issues,oracle);assert.equal(receipt.completionState,receiptState,oracle);
 if(valid){
  const proposal=one('responseProposals','proposalId',prepared.proposal.proposalId);
  assert.equal(proposal.validationId,validationId,oracle);assert.equal(proposal.rawResponseId,rawResponseId,oracle);assert.equal(proposal.receiptId,receiptId,oracle);assert.equal(proposal.promptId,expected.promptId,oracle);
  assert.equal(proposal.jobId,prior.job.JOB_ID,oracle);assert.equal(proposal.stage,stage,oracle);assert.equal(proposal.promptSha256,expected.promptSha256,oracle);
  assert.equal(raw.proposalId,proposal.proposalId,oracle);assert.equal(receipt.parsedProposalId,proposal.proposalId,oracle);assert.equal(proposal.status,status==='VALID'?'PENDING_OPERATOR_REVIEW':'ACCEPTED',oracle);
 }else{
  assert.equal(prepared.proposal,null,oracle);assert.equal(Object.hasOwn(raw,'proposalId'),false,oracle);assert.equal(receipt.parsedProposalId,'NONE',oracle);
  const disposition=one('responseDispositions','dispositionId',raw.dispositionId);
  assert.equal(disposition.type,'VALIDATION_FAILED_RESPONSE',oracle);assert.equal(disposition.validationId,validationId,oracle);assert.equal(disposition.rawResponseId,rawResponseId,oracle);assert.equal(disposition.receiptId,receiptId,oracle);assert.equal(disposition.promptId,expected.promptId,oracle);assert.equal(disposition.proposalId,null,oracle);
  assert.deepEqual(plain(disposition.issueCodes),issues.map(row=>row.code),oracle);assert.equal(receipt.rejectedResponseId,disposition.dispositionId,oracle);
 }
 return {caseId,passed:true,valid,status,errorCount:expected.errorCount,warningCount:expected.warningCount,issues:plain(issues),completeRecord:true,uniqueRecord:true,rawExact:true,rawValidationReceiptLinked:true,promptIdentityLinked:true,proposalOrDispositionLinked:true,actualSaveReload:true,synthetic:true,actualBrowser:false};
}

async function legitimateDeferredReturnedJourney(retained,{sourceOverrides={},caseIds=['SATISFIED','UNDETERMINED','UNDETERMINED_AT9','INVALID_REPORT'],recoveryDir=null,expectedInternalFailure=false}={}){
 assert.equal(retained.schema,'closed-loop-counterpart-diagnostic-prefix/1');assert.equal(retained.earlierCompleteFlagsForced,false);
 const results=[],proofRecovery=recoveryDir||fs.mkdtempSync(path.join(os.tmpdir(),'clrt-deferred-returned-proof-'));fs.mkdirSync(proofRecovery,{recursive:true});
async function verifyProducerFailureRetry({r,input,prepared,prompt,manifest,files,text}) {
 const e=r.engine,i=r.ingestion;
 verifyDeferredContractDiagnostics(r);
 assert.equal(prepared.validation.valid,false,'DEFERRED_TYPED_PRODUCER_FAILURE_ORACLE');assert.equal(prepared.proposal,null);
 const expected=prepared.validation.issues.find(row=>row.code==='INVALID_DEFERRED_EXECUTION_RECEIPT');assert(expected,'DEFERRED_TYPED_PRODUCER_FAILURE_ORACLE: '+JSON.stringify(prepared.validation.issues));
 assert.equal(prepared.rawRecord.status,'VALIDATION_FAILED');assert(prepared.disposition.issueCodes.includes(expected.code),'DEFERRED_TYPED_FAILURE_DISPOSITION_ORACLE');
 assert.equal(e.records(prepared.project,'regressionExecutions').filter(row=>e.recordValue(row,'MUTATION_ID')===retained.definitionId).length,0);
 assert.equal(JSON.stringify(prepared.project.projectData.artifacts),JSON.stringify(input.projectData.artifacts),'DEFERRED_TYPED_FAILURE_NONCANONICAL_ORACLE');
 const priorIds=new Set(input.projectData.allocationReceipts.map(row=>row.resultingId)),added=prepared.project.projectData.allocationReceipts.filter(row=>!priorIds.has(row.resultingId));
 assert(added.length>0);assert(added.every(row=>['responseValidations','outputReceipts','responseDispositions','history'].includes(row.collection)),'DEFERRED_FAILED_PLAN_IDENTITY_ROLLBACK_ORACLE: '+JSON.stringify(added.map(row=>row.collection)));
 let saved=await r.store.writeProject(prepared.project,{operational:true,expectedProjectRevision:input.revision,expectedStateSha256:input.projectSha256});
 const reloaded=await r.store.readProject(saved.job.JOB_ID);assert.equal(i.findValidation(reloaded,prepared.validation.validationId).issues.find(row=>row.code===expected.code).message,expected.message);assert.equal(i.findRaw(reloaded,prepared.rawRecord.rawResponseId).completeRawResponse,text);
 const validationResultPreservation=assertPreservedValidationResult(r,reloaded,{prior:input,prepared,prompt,rawResponseId:prepared.rawRecord.rawResponseId,text,stage:8,caseId:'planner-failure-complete-result',valid:false,issues:[{code:'INVALID_DEFERRED_EXECUTION_RECEIPT',path:'/records/regressionExecutions',message:'External isolation and execution require attributable supporting evidence with verified attachment bytes.',severity:'ERROR'}],status:'REJECTED',receiptState:'VALIDATION_FAILED_RESPONSE'});
 const draft=r.copy(reloaded),continuation=i.prepareStageContinuation(draft,{stage:8,owningTabInstance:'SYNTHETIC_DEFERRED_RETRY'});assert(continuation?.created,'DEFERRED_TYPED_FAILURE_CONTINUATION_ORACLE: '+JSON.stringify(continuation));
 saved=await r.store.writeProject(draft,{expectedProjectRevision:reloaded.revision,expectedStateSha256:reloaded.projectSha256});
 let next=saved.projectData.generatedPrompts.find(row=>row.instructionId===continuation.prompt.instructionId);assert.notEqual(next.instructionId,prompt.instructionId);assert.notEqual(next.operationReservationId,prompt.operationReservationId);
 const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt:next});saved=authorized.project;next=authorized.prompt;
 const pkg=await r.store.createExecutionPackage(authorized.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer()));
 const bytes=Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes);assert.equal(bytes.toString('utf8'),next.prompt);
 assert(bytes.toString('utf8').includes(expected.code)&&bytes.toString('utf8').includes(expected.message),'DEFERRED_TYPED_FAILURE_NEXT_EXPORTED_CARRIER_ORACLE');
 assert.equal(e.gate(8,saved).complete,false);assert.equal(e.currentDeferredExecution(saved,8,'EXECUTE_FAILURE_TEST').completed,false);
 fs.writeFileSync(proofRecovery+'/stage8-typed-producer-failure-and-retry.json',JSON.stringify({baseSourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',sourceFingerprints:Object.fromEntries(['workflow-schema.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'].map(name=>[name,r.runtime.closedLoopHash.sha256Text(fs.readFileSync(name,'utf8'))])),project:saved,artifacts:await captureArtifactFixture(r.store,saved.job.JOB_ID),invalidResponseText:text,validation:prepared.validation,disposition:prepared.disposition,nextInstructionUtf8:bytes.toString('utf8'),nextExecutionPackageBase64:Buffer.from(await pkg.blob.arrayBuffer()).toString('base64'),synthetic:true,actualBrowser:false}));
 const freshCorrection=await verifyUnresolvedThenSatisfiedRetry(r,saved,8,{existingPrompt:next,requireReplacement:false});
 return {validationResultPreservation,errorCode:expected.code,errorMessage:expected.message,rawPersisted:true,validationPersisted:true,canonicalArtifactsUnchanged:true,speculativeIdentityAllocationRolledBack:true,newReservation:true,exactNextExportCarriesFailure:true,stageComplete:false,selectedSubjectCompleteBeforeCorrection:false,freshCorrection};
}
async function acceptOrdinaryStage8(r,input) {
 const e=r.engine,i=r.ingestion;let saved=input;const draft=r.copy(saved),reserved=r.prompts.reserveAndBuildPromptRecord(draft,8,{operation:'COMPLETE'}).prompt;
 saved=await r.store.writeProject(draft,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt:saved.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId)});saved=authorized.project;const prompt=authorized.prompt,pkg=await r.store.createExecutionPackage(authorized.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer())),manifest=JSON.parse(Buffer.from(members.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8'));
 const envelope=responseFixture({schema:r.runtime.closedLoopWorkflowSchema,engine:e,prompt,manifest,instructionBytes:Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes)}),text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:saved.job.JOB_ID,stage:8,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce}),file=await r.store.readStagedResponseFile({jobId:saved.job.JOB_ID,stagingId:staged.stagingId});
 const captured=i.captureRaw(saved,{stage:8,text:new TextDecoder('utf-8',{fatal:true}).decode(file.bytes),promptRecord:prompt,files:[],transport:r.copy({authority:'AUTHORITATIVE_RESPONSE_FILE',stagingId:staged.stagingId,rawFilename:'response.json',mediaType:'application/json',status:file.status,sha256:file.sha256,byteSize:file.byteSize,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce})});
 saved=await r.store.writeProject(captured.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});const prepared=i.prepareCaptured(saved,{rawResponseId:captured.rawRecord.rawResponseId});assert.equal(prepared.validation.valid,true,'DEFERRED_CROSS_STAGE_ORDINARY8_ADMISSION_ORACLE: '+JSON.stringify(prepared.validation.issues));saved=await r.store.writeProject(prepared.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});
 const committed=i.commit(saved,prepared.proposal.proposalId,{operator:'SYNTHETIC_ORDINARY8_FOR_RETRY',replacementConfirmation:i.acceptanceImpact(saved,prepared.proposal.proposalId)}),impact=r.store.mutationImpact(saved,committed.project);saved=await r.store.writeProject(committed.project,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});saved=await r.store.readProject(saved.job.JOB_ID);assert.equal(e.gate(8,saved).complete,true,'DEFERRED_CROSS_STAGE_ORDINARY8_GATE_ORACLE: '+JSON.stringify(e.gate(8,saved)));return saved;
}
function verifyMaterialReceiptIdentity(r,project,prepared) {
 const e=r.engine,record=prepared.proposal.canonicalRecords.regressionExecutions[0],evidence=prepared.proposal.evidence,expected=e.scopedObservationIdentity('regressionExecutions',record,project,evidence);assert(expected,'DEFERRED_RECEIPT_TARGET_IDENTITY_ORACLE');
 const checks=[],alter=(name,change)=>{const row=r.copy(record),items=r.copy(evidence),item=items.find(item=>e.recordId(item,'evidenceRecords')===e.recordValue(row,'EVIDENCE_ID')),report=JSON.parse(e.recordValue(item,'CONTENT'));change(report,row);item.fields.CONTENT=item.CONTENT=JSON.stringify(report);const actual=e.scopedObservationIdentity('regressionExecutions',row,project,items);assert.notEqual(actual,expected,'DEFERRED_RECEIPT_MATERIAL_SCOPE_ORACLE: '+name);checks.push({name,distinct:true});};
 alter('subject definition digest',(report,row)=>{report.binding.subjectSha256='0'.repeat(64);row.fields.SUBJECT_SHA256=row.SUBJECT_SHA256=report.binding.subjectSha256;});
 alter('execution test digest',report=>{report.binding.testSha256='0'.repeat(64);});
 alter('fixture content and digest',report=>{report.binding.fixture='VERIFIED\n';report.binding.fixtureSha256=r.runtime.closedLoopHash.sha256Text(report.binding.fixture);});
 alter('canonical input values',report=>{report.binding.canonicalInputs={untrustedChangedInput:{canonicalKey:'CHANGED',valueSha256:'0'.repeat(64)}};});
 alter('ordered target digest',(report,row)=>{report.binding.targetIdentities[0].recordSha256='0'.repeat(64);row.fields.TARGET_IDENTITIES=row.TARGET_IDENTITIES=r.copy(report.binding.targetIdentities);});
 for(const name of ['inputVersion','sourceSetVersion','requirementsVersion','testSuiteVersion'])alter(name,report=>{report.binding.scope[name]='UNAUTHORIZED_CHANGED_TEST_VALUE';});
 const attempt=r.copy(record),attemptEvidence=r.copy(evidence),item=attemptEvidence.find(item=>e.recordId(item,'evidenceRecords')===e.recordValue(attempt,'EVIDENCE_ID')),report=JSON.parse(e.recordValue(item,'CONTENT'));report.binding.projectRevision+=1;report.binding.historyActivationId='UNAUTHORIZED_ATTEMPT_TEST_VALUE';report.isolation.identity+='-another-observation';attempt.fields.ISOLATION=attempt.ISOLATION=r.copy(report.isolation);item.fields.CONTENT=item.CONTENT=JSON.stringify(report);assert.equal(e.scopedObservationIdentity('regressionExecutions',attempt,project,attemptEvidence),expected,'DEFERRED_RECEIPT_ATTEMPT_IS_NOT_TARGET_ORACLE');
 return {basis:'Independently specified material binding separation at identity helper only; no altered object is admitted or asserted as execution evidence.',checks,attemptDimensionsExcluded:true};
}
async function verifyUnresolvedThenSatisfiedRetry(r,input,stage=8,{existingPrompt=null,requireReplacement=true}={}) {
 const e=r.engine,i=r.ingestion,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash;
 assert.equal(e.currentDeferredExecution(input,stage,'EXECUTE_FAILURE_TEST').completed,false);
 let saved=input,prompt=existingPrompt;
 if(!prompt){const draft=r.copy(saved),reserved=r.prompts.reserveAndBuildPromptRecord(draft,stage,{operation:'EXECUTE_FAILURE_TEST'}).prompt;saved=await r.store.writeProject(draft,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});prompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId);}
 const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt});saved=authorized.project;prompt=authorized.prompt;
 const pkg=await r.store.createExecutionPackage(authorized.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer()));
 const manifest=JSON.parse(Buffer.from(members.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8')),binding=prompt.contextManifest.deferredExecutionBinding,slot=manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');
 const expected=Buffer.from('VERIFIED\n'),invalid=Buffer.from(binding.fixture);assert.notDeepEqual(invalid,expected);assert.deepEqual(expected,Buffer.from('VERIFIED\n'));
 const isolation={kind:'TEST_PROJECT_CLONE',identity:'synthetic-node-unresolved-corrected'},raw=JSON.stringify({schema:'SYNTHETIC_DISPOSABLE_COMPARISON/1',synthetic:true,binding,isolation,actualInvalidRejected:!invalid.equals(expected),actualConformingAccepted:expected.equals(Buffer.from('VERIFIED\n')),externalActor:false,actualBrowser:false}),blob=new Blob([raw],{type:'application/json'}),sha=await h.sha256Bytes(blob);
 const report={schema:s.DEFERRED_EXECUTION_EVIDENCE.schema,binding,phase:binding.phase,result:'SATISFIED',isolation,observedResult:'Actual eight-byte invalid fixture rejected and nine-byte LF control accepted.',performer:'Synthetic Node executor in disposable comparison',evidenceLocation:'synthetic-retry-execution.json',isolationEvidence:'Exact isolated inputs and comparison retained as returned bytes; synthetic only.'};
 const envelope={schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:manifest.jobId,stage:manifest.stage,operation:manifest.operation,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce,scope:manifest.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{regressionExecutions:[{tempKey:'receipt',fields:{PHASE:binding.phase,RESULT:'SATISFIED'},relationships:{MUTATION_ID:{recordId:binding.subjectId}},evidenceRefs:['execution'],notes:'Synthetic corrected retry.'}]},evidence:[{temporaryKey:'execution',kind:'EXTERNAL_EXECUTION',description:'Actual synthetic corrected comparison',authorityType:'EXTERNAL_SYSTEM',location:'synthetic-retry-execution.json',content:JSON.stringify(report),attachmentRef:{tempKey:'returned'},notes:'Synthetic fixture, not real external acceptance.'}],unresolved:[],warnings:[],attachments:[{temporaryKey:'returned',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'synthetic-retry-execution.json',mediaType:'application/json',byteSize:blob.size,sha256:sha,required:true}]};
 const received=r.copy(saved),artifactId=e.allocateId(received,'artifacts',r.copy({targetSlot:slot.attachmentSlotId,payload:{stage,filename:'synthetic-retry-execution.json',mediaType:'application/json',byteSize:blob.size,sha256:sha}})),stored=await r.store.putArtifact({artifactId,jobId:saved.job.JOB_ID,blob,filename:'synthetic-retry-execution.json',mediaType:'application/json',expectedSha256:sha}),text=JSON.stringify(envelope);
 const staged=await r.store.stageResponseFile({jobId:saved.job.JOB_ID,stage,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce}),file=await r.store.readStagedResponseFile({jobId:saved.job.JOB_ID,stagingId:staged.stagingId});
 const captured=i.captureRaw(received,{stage,text:new TextDecoder('utf-8',{fatal:true}).decode(file.bytes),promptRecord:prompt,files:[{artifactId,name:stored.filename,type:stored.mediaType,size:stored.byteSize,sha256:stored.sha256,attachmentSlotId:slot.attachmentSlotId}],transport:r.copy({authority:'AUTHORITATIVE_RESPONSE_FILE',stagingId:staged.stagingId,rawFilename:'response.json',mediaType:'application/json',status:file.status,sha256:file.sha256,byteSize:file.byteSize,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce})});
 saved=await r.store.writeProject(captured.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});await reverifyFixtureReturnedFiles(r,saved,captured.rawRecord.rawResponseId);const prepared=i.prepareCaptured(saved,{rawResponseId:captured.rawRecord.rawResponseId});assert.equal(prepared.validation.valid,true,'DEFERRED_VALID_RETRY_ADMISSION_ORACLE: '+JSON.stringify(prepared.validation.issues));
 saved=await r.store.writeProject(prepared.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});await reverifyFixtureReturnedFiles(r,saved,captured.rawRecord.rawResponseId);const confirmation=i.acceptanceImpact(saved,prepared.proposal.proposalId);assert.equal(confirmation.replaces.some(row=>row.kind==='regressionExecutions'),requireReplacement,'DEFERRED_VALID_RETRY_REPLACEMENT_CONFIRMATION_ORACLE');if(requireReplacement)assert.throws(()=>i.commit(saved,prepared.proposal.proposalId,{operator:'SYNTHETIC_MISSING_REPLACEMENT_CONFIRMATION'}),error=>error.code==='REPLACEMENT_CONFIRMATION_REQUIRED','DEFERRED_REPLACEMENT_REQUIRES_HUMAN_CONFIRMATION_ORACLE');const committed=i.commit(saved,prepared.proposal.proposalId,{operator:'SYNTHETIC_VALID_RETRY',replacementConfirmation:confirmation}),impact=r.store.mutationImpact(saved,committed.project);
 saved=await r.store.writeProject(committed.project,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});saved=await r.store.readProject(saved.job.JOB_ID);
 const state=e.currentDeferredExecution(saved,stage,'EXECUTE_FAILURE_TEST',{subjectId:binding.subjectId,allowCompleted:true}),receipts=e.records(saved,'regressionExecutions').filter(row=>e.recordValue(row,'MUTATION_ID')===binding.subjectId);
 fs.writeFileSync(proofRecovery+'/stage'+stage+'-unresolved-then-satisfied.json',JSON.stringify({baseSourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',project:saved,artifacts:await captureArtifactFixture(r.store,saved.job.JOB_ID),state,receipts,manifest,instructionUtf8:Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes).toString('utf8'),executionPackageBase64:Buffer.from(await pkg.blob.arrayBuffer()).toString('base64'),responseText:text,rawAttachmentText:raw,synthetic:true,actualBrowser:false}));
 assert.equal(state.completed,true,'DEFERRED_VALID_RETRY_PROGRESS_ORACLE: '+JSON.stringify({state,receipts:receipts.map(row=>({id:e.recordId(row,'regressionExecutions'),result:e.recordValue(row,'RESULT'),active:row.active,invalidatedBy:row.invalidatedBy}))}));return {admitted:true,committed:true,reloaded:true,completed:true,receiptCount:receipts.length};
}
for(const caseId of caseIds) {
 const result=caseId==='INVALID_REPORT'?'SATISFIED':caseId==='UNDETERMINED_AT9'?'UNDETERMINED':caseId;
 const r=projectStoreRuntime({sourceOverrides});
 // Replay this saved synthetic prefix before its recorded capability expiry.
 // Wall time may advance for hours while the complete matrix exercises other cases.
 replayArchivedDeferredFixtureAtRecordedTime(r,{archivedFixtureClockUtc:derivedDiagnosticPrefixInstant(retained)});
 const e=r.engine,i=r.ingestion,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash;
 await restoreArtifactFixture(r.store,retained.artifacts);
 const p=r.copy(retained.project);p.activeStage=8;await hydrateRetainedPromptContexts(r,p,retained.contextFiles);
 assert.equal(e.gate(7,p).complete,true,'LEGITIMATE_CONDITIONAL_UPSTREAM_ORACLE');
 let saved=await r.store.writeProject(p,{expectedProjectRevision:0,incrementRevision:false,createOnly:true});
 const draft=r.copy(saved),reserved=r.prompts.reserveAndBuildPromptRecord(draft,8,{operation:'EXECUTE_FAILURE_TEST'}).prompt;
 saved=await r.store.writeProject(draft,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});
 const authorized=await authorizeFixtureHandoff(r,{project:saved,prompt:saved.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId)});saved=authorized.project;const prompt=authorized.prompt;
 const exported=await r.store.createExecutionPackage(authorized.request);
 const members=readStoreArchive(new Uint8Array(await exported.blob.arrayBuffer()));
 const member=path=>{const row=members.find(row=>row.canonicalPath===path);assert(row,'Missing exact exported member '+path);return Buffer.from(row.bytes);};
 const manifest=JSON.parse(member('manifest.json').toString('utf8')),instructionBytes=member('instruction.txt');
 assert.equal(instructionBytes.toString('utf8'),prompt.prompt);assert.equal(manifest.operation,'EXECUTE_FAILURE_TEST');assert.equal(manifest.stage,8);
 {
 assert(manifest.responseContract.deferredExecutionEvidenceContract,'DEFERRED_PUBLISHED_VOCABULARY_ORACLE');
 assert.deepEqual(JSON.parse(JSON.stringify(manifest.responseContract.deferredExecutionEvidenceContract.resultValues)),['SATISFIED','VIOLATED','UNDETERMINED']);
 assert.deepEqual(JSON.parse(JSON.stringify(manifest.responseContract.deferredExecutionEvidenceContract.isolationKinds)),['TEST_PROJECT_CLONE','TEST_STORAGE_NAMESPACE','IMMUTABLE_ARTIFACT_COPY','ISOLATED_WORKER_INPUT','AUTHORIZED_EXTERNAL_SANDBOX']);
 assert.deepEqual(JSON.parse(JSON.stringify(manifest.responseContract.deferredExecutionEvidenceContract.isolationFields)),['kind','identity']);
 assert(manifest.responseContract.deferredExecutionEvidenceContract.nonblankReportValueRule.includes('trimmed text'));
 assert(instructionBytes.toString('utf8').includes('TEST_PROJECT_CLONE')&&instructionBytes.toString('utf8').includes('UNDETERMINED'),'DEFERRED_PUBLISHED_VOCABULARY_ORACLE');
 }
 assert.equal(manifest.promptIdentity.instructionId,prompt.instructionId);assert.equal(manifest.operationReservationId,prompt.operationReservationId);
 for(const file of manifest.contextFiles){const bytes=member(file.path);assert.equal(bytes.length,file.byteSize);assert.equal(h.sha256Text(bytes.toString('utf8')),file.sha256);}
 const binding=prompt.contextManifest.deferredExecutionBinding;
 assert.equal(binding.subjectId,retained.definitionId);assert.equal(binding.testId,retained.testId);
 const selected=e.currentDeferredExecution(saved,8,'EXECUTE_FAILURE_TEST');assert.equal(selected.subjectId,retained.definitionId);assert.equal(selected.completed,false);
 const definition=e.records(saved,'failureTests').find(row=>e.recordId(row,'failureTests')===binding.subjectId),beforeDefinition=JSON.stringify(definition);
 const expected=Buffer.from('VERIFIED\n','utf8'),invalid=Buffer.from(e.recordValue(definition,'FIXTURE'),'utf8'),conforming=bytes=>Buffer.from(bytes).equals(expected);
 assert.equal(expected.length,9);assert.equal(invalid.length,8);assert.equal(conforming(expected),true);assert.equal(conforming(invalid),false);
 const isolation={kind:'TEST_PROJECT_CLONE',identity:'synthetic-node-disposable-'+result};
 const raw=JSON.stringify({schema:'SYNTHETIC_DISPOSABLE_COMPARISON/1',synthetic:true,sourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',operation:manifest.operation,stage:manifest.stage,binding,isolation,conformingControl:{utf8Base64:expected.toString('base64'),accepted:conforming(expected)},negativeFixture:{utf8Base64:invalid.toString('base64'),accepted:conforming(invalid)},observation:result==='SATISFIED'?'Executed comparison rejects the eight-byte invalid fixture and accepts the nine-byte conforming control.':'Deliberate unresolved control; result remains UNDETERMINED.',externalActor:false,humanAction:false,actualBrowser:false});
 const blob=new Blob([raw],{type:'application/json'}),rawSha=await h.sha256Bytes(blob),slot=manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert(slot);
 const report={schema:s.DEFERRED_EXECUTION_EVIDENCE.schema,binding,phase:'FAILURE_VALIDATION',result,isolation,observedResult:result==='SATISFIED'?'Eight-byte missing-LF fixture rejected; nine-byte conforming control accepted.':'Deliberate unresolved control; result remains UNDETERMINED.',performer:'Synthetic Node executor in isolated test adapter',evidenceLocation:'synthetic-isolated-execution.json',isolationEvidence:'Actual disposable comparison inputs and outputs retained in returned attachment; no real-project or human acceptance claimed.'};
 const envelope={schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:manifest.jobId,stage:manifest.stage,operation:manifest.operation,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce,scope:manifest.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{regressionExecutions:[{tempKey:'receipt',fields:{PHASE:'FAILURE_VALIDATION',RESULT:result},relationships:{MUTATION_ID:{recordId:binding.subjectId}},evidenceRefs:['execution'],notes:'Synthetic regression proof only; no real-project execution asserted.'}]},evidence:[{temporaryKey:'execution',kind:'EXTERNAL_EXECUTION',description:'Actual synthetic isolated comparison observation',authorityType:'EXTERNAL_SYSTEM',location:'synthetic-isolated-execution.json',content:JSON.stringify(report),attachmentRef:{tempKey:'raw-execution'},notes:'Synthetic Node executor; not real external-system acceptance.'}],unresolved:[],warnings:[],attachments:[{temporaryKey:'raw-execution',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'synthetic-isolated-execution.json',mediaType:'application/json',byteSize:blob.size,sha256:rawSha,required:true}]};
 assert.equal(i.attachmentSlotPlan(saved,r.copy(envelope),prompt)[0].attachmentSlotId,slot.attachmentSlotId);
 const received=r.copy(saved),artifactId=e.allocateId(received,'artifacts',r.copy({targetSlot:slot.attachmentSlotId,payload:{stage:8,filename:'synthetic-isolated-execution.json',mediaType:'application/json',byteSize:blob.size,sha256:rawSha}}));
 const stored=await r.store.putArtifact({artifactId,jobId:saved.job.JOB_ID,blob,filename:'synthetic-isolated-execution.json',mediaType:'application/json',expectedSha256:rawSha});
 assert.equal(stored.sha256,rawSha);assert.equal(await (await r.store.getArtifact(artifactId,{jobId:saved.job.JOB_ID})).blob.text(),raw);
 if(caseId==='INVALID_REPORT')delete envelope.evidence[0].attachmentRef;
 const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:saved.job.JOB_ID,stage:8,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce});
 const file=await r.store.readStagedResponseFile({jobId:saved.job.JOB_ID,stagingId:staged.stagingId});assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(file.bytes),text);
 const files=[{artifactId,name:stored.filename,type:stored.mediaType,size:stored.byteSize,sha256:stored.sha256,attachmentSlotId:slot.attachmentSlotId}];
 const transport={authority:'AUTHORITATIVE_RESPONSE_FILE',stagingId:staged.stagingId,rawFilename:'response.json',mediaType:'application/json',status:file.status,sha256:file.sha256,byteSize:file.byteSize,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce};
 const captured=i.captureRaw(received,{stage:8,text,promptRecord:prompt,files:r.copy(files),transport:r.copy(transport)});
 saved=await r.store.writeProject(captured.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});
 // Operational persistence invalidates pending byte observations. Omission
 // must still fail closed; corrupt stored bytes must fail the actual UI reader.
 const beforeOmission=JSON.stringify(saved),omission=i.validateEnvelope(saved,r.copy(envelope),{stage:8,promptRecord:prompt,rawSha256:file.sha256,rawResponseId:captured.rawRecord.rawResponseId,files:r.copy(files)});
 assert.equal(omission.valid,false,'DEFERRED_RETURNED_REVERIFY_OMISSION_ORACLE');assert(omission.issues.some(row=>row.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED'),'DEFERRED_RETURNED_REVERIFY_OMISSION_ORACLE');assert.equal(JSON.stringify(saved),beforeOmission,'DEFERRED_RETURNED_OMISSION_STATE_PRESERVATION_ORACLE');
 if(caseId==='SATISFIED'){
  const before=JSON.stringify(saved),body=storedArtifactBody(r,artifactId),original=body.blob;body.blob=new Blob([new Uint8Array(original.size)],{type:stored.mediaType});
  try{await assert.rejects(()=>reverifyFixtureReturnedFiles(r,saved,captured.rawRecord.rawResponseId),error=>error.message===`Returned file ${stored.filename} (${stored.byteSize} bytes, SHA-256 ${stored.sha256}) is missing or changed. Select the original bytes in its named slot. This is only a file action; nothing you entered has to be supplied again.`,'DEFERRED_RETURNED_CORRUPTION_REVERIFY_ORACLE');}finally{body.blob=original;}
  assert.equal(JSON.stringify(saved),before,'DEFERRED_RETURNED_CORRUPTION_STATE_PRESERVATION_ORACLE');
 }
 await reverifyFixtureReturnedFiles(r,saved,captured.rawRecord.rawResponseId);
 const admission=i.validateEnvelope(saved,r.copy(envelope),{stage:8,promptRecord:prompt,rawSha256:file.sha256,rawResponseId:captured.rawRecord.rawResponseId,files:r.copy(files)});
 assert.equal(admission.valid,true,'LEGITIMATE_CONDITIONAL_PUBLISHED_ADMISSION_ORACLE: '+JSON.stringify(admission.issues));
 fs.writeFileSync(proofRecovery+'/stage8-preplanning-'+caseId.toLowerCase()+'.json',JSON.stringify({baseSourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',sourceFingerprints:Object.fromEntries(['workflow-schema.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'].map(name=>[name,h.sha256Text(sourceOverrides[name]||fs.readFileSync(name,'utf8'))])),executionPackageBase64:Buffer.from(await exported.blob.arrayBuffer()).toString('base64'),project:saved,artifacts:await captureArtifactFixture(r.store,saved.job.JOB_ID),manifest,exportedInstructionUtf8:instructionBytes.toString('utf8'),responseText:text,rawAttachmentText:raw,files,admission,synthetic:true,actualBrowser:false}));
 console.error(JSON.stringify({phase:'valid-response-and-actual-returned-file-before-plan',result,admissionValid:admission.valid,artifactCanonicalBeforePlan:e.records(saved,'artifacts').some(row=>e.recordId(row,'artifacts')===artifactId),byteCustody:r.store.artifactCustodyState({jobId:saved.job.JOB_ID,artifactId,filename:stored.filename,byteSize:stored.byteSize,sha256:stored.sha256}),artifactId}));
 const beforePrepare=JSON.stringify(saved);let prepared;try{prepared=i.prepareCaptured(saved,{rawResponseId:captured.rawRecord.rawResponseId});}catch(error){if(expectedInternalFailure){assert.equal(error.code,'INJECTED_INTERNAL_NORMALIZATION_FAULT','DEFERRED_UNEXPECTED_INTERNAL_ERROR_ORACLE');assert.equal(JSON.stringify(saved),beforePrepare,'DEFERRED_UNEXPECTED_INTERNAL_ERROR_MUTATION_ORACLE');const actualStored=await r.store.readProject(saved.job.JOB_ID);assert.equal(i.findRaw(actualStored,captured.rawRecord.rawResponseId).completeRawResponse,text,'DEFERRED_UNEXPECTED_INTERNAL_ERROR_RECOVERY_ORACLE');assert.equal(JSON.stringify(actualStored.projectData.artifacts),JSON.stringify(saved.projectData.artifacts));results.push({case:'UNEXPECTED_INTERNAL_ERROR_PROPAGATES',code:error.code,rawPersisted:true,inputUnchanged:true,canonicalArtifactsUnchanged:true});continue;}if(caseId==='INVALID_REPORT'&&error.code==='INVALID_DEFERRED_EXECUTION_RECEIPT')assert.fail('DEFERRED_TYPED_PRODUCER_FAILURE_ORACLE: a known producer error escaped without a retained validation/retry record.');throw error;}
 assert.equal(expectedInternalFailure,false,'DEFERRED_UNEXPECTED_INTERNAL_ERROR_ORACLE: injected internal failure was hidden.');
 if(caseId==='INVALID_REPORT'){const retryProof=await verifyProducerFailureRetry({r,input:saved,prepared,prompt,manifest,files,text});results.push({caseId,retryProof,synthetic:true,actualBrowser:false});continue;}
 assert.equal(prepared.validation.valid,true,'LEGITIMATE_CONDITIONAL_ADMISSION_ORACLE: '+JSON.stringify(prepared.validation.issues));assert.equal(prepared.proposal.status,'PENDING_OPERATOR_REVIEW');
 const materialIdentity=verifyMaterialReceiptIdentity(r,saved,prepared);
 const priorAllocated=new Set(saved.projectData.allocationReceipts.map(row=>row.resultingId));const planAllocations=prepared.project.projectData.allocationReceipts.filter(row=>!priorAllocated.has(row.resultingId));assert(planAllocations.some(row=>row.collection==='responseProposals')&&planAllocations.some(row=>row.collection==='evidenceRecords')&&planAllocations.some(row=>row.collection==='regressionExecutions'),'DEFERRED_SUCCESSFUL_PLAN_IDENTITY_CONTROL_ORACLE');
 assert.equal(JSON.stringify(prepared.project.projectData.artifacts),JSON.stringify(saved.projectData.artifacts),'DEFERRED_PROJECTION_MUST_NOT_PROMOTE_CANONICAL_ARTIFACTS');
 assert.equal(e.records(prepared.project,'regressionExecutions').filter(row=>e.recordValue(row,'MUTATION_ID')===binding.subjectId).length,0,'LEGITIMATE_CONDITIONAL_ACCEPTANCE_BOUNDARY_ORACLE');
 const validationResultInput=saved;let validationResultPreservation=null;
 saved=await r.store.writeProject(prepared.project,{operational:true,expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256});
 if(caseId==='SATISFIED'){const pendingRead=await r.store.readProject(saved.job.JOB_ID);validationResultPreservation={pending:assertPreservedValidationResult(r,pendingRead,{prior:validationResultInput,prepared,prompt,rawResponseId:captured.rawRecord.rawResponseId,text,stage:8,caseId:'success-no-warning-complete-result',valid:true,issues:[],status:'VALID',receiptState:'PARSED_PENDING_REVIEW'})};
  // readProject reobserves canonical files; pending returned bytes require the
  // same real read/hash performed by the recovered operator acceptance owner.
  const pendingBefore=JSON.stringify(saved),identity={jobId:saved.job.JOB_ID,artifactId,filename:stored.filename,byteSize:stored.byteSize,sha256:stored.sha256};
  assert.equal(r.store.artifactCustodyState(identity),'UNKNOWN','VALIDATION_RESULT_PENDING_BYTE_REVERIFY_ORACLE');
  assert.throws(()=>i.commit(saved,prepared.proposal.proposalId,{operator:'SYNTHETIC_CONDITIONAL_OWNER_CONTROL',replacementConfirmation:i.acceptanceImpact(saved,prepared.proposal.proposalId)}),error=>error.code==='STALE_PROPOSAL'&&error.issues?.some(row=>row.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED'),'VALIDATION_RESULT_PENDING_BYTE_REVERIFY_ORACLE');
  assert.equal(JSON.stringify(saved),pendingBefore,'VALIDATION_RESULT_PENDING_BYTE_REVERIFY_ORACLE');
  bindAcceptanceUi(r,pendingRead,prepared.proposal.proposalId);await r.runtime.reverifyReturnedFiles(i.findRaw(pendingRead,captured.rawRecord.rawResponseId));
  assert.equal(r.store.artifactCustodyState(identity),'TRUE','VALIDATION_RESULT_PENDING_BYTE_REVERIFY_ORACLE');
  validationResultPreservation.recoveredPendingByteReverification={initiallyUnverified:true,strictCommitRefusal:true,noMutation:true,actualUiReverify:true,custodyTrue:true};
 }else await reverifyFixtureReturnedFiles(r,saved,captured.rawRecord.rawResponseId);
 const committed=i.commit(saved,prepared.proposal.proposalId,{operator:'SYNTHETIC_CONDITIONAL_OWNER_CONTROL',replacementConfirmation:i.acceptanceImpact(saved,prepared.proposal.proposalId)}),impact=r.store.mutationImpact(saved,committed.project);
 saved=await r.store.writeProject(committed.project,{expectedProjectRevision:saved.revision,expectedStateSha256:saved.projectSha256,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});
 const reloaded=await r.store.readProject(saved.job.JOB_ID),receipt=e.records(reloaded,'regressionExecutions').find(row=>e.recordValue(row,'MUTATION_ID')===binding.subjectId);assert(receipt);assert.equal(e.recordValue(receipt,'RESULT'),result);
 if(caseId==='SATISFIED')validationResultPreservation.accepted=assertPreservedValidationResult(r,reloaded,{prior:validationResultInput,prepared,prompt,rawResponseId:captured.rawRecord.rawResponseId,text,stage:8,caseId:'success-no-warning-complete-result',valid:true,issues:[],status:'ACCEPTED_DATA_CHANGE',receiptState:'ACCEPTED_DATA_CHANGE'});
 const state=e.deferredExecutionPlan(reloaded,8,{operation:'EXECUTE_FAILURE_TEST'}).items.find(row=>row.subjectId===binding.subjectId);
 assert.equal(state.completed,result==='SATISFIED','LEGITIMATE_CONDITIONAL_RESULT_GATE_ORACLE: '+JSON.stringify(state));assert.equal(e.gate(8,reloaded).complete,false,'A conditional receipt cannot replace the ordinary Stage8 instruction');
 assert.equal(JSON.stringify(e.records(reloaded,'failureTests').find(row=>e.recordId(row,'failureTests')===binding.subjectId)),beforeDefinition,'LEGITIMATE_CONDITIONAL_APPEND_ONLY_DEFINITION_ORACLE');
 assert.equal(i.findRaw(reloaded,captured.rawRecord.rawResponseId).completeRawResponse,text);assert.equal(await (await r.store.getArtifact(artifactId,{jobId:reloaded.job.JOB_ID})).blob.text(),raw);assert.equal(r.store.validateProjectIntegrity(reloaded).valid,true);
 assert.equal(i.commit(reloaded,prepared.proposal.proposalId,{operator:'SYNTHETIC_CONDITIONAL_OWNER_CONTROL'}).idempotent,true);
 const conflicting=e.clone(reloaded),conflictBefore=JSON.stringify(conflicting);assert.throws(()=>e.registerArtifactBytes(conflicting,r.copy({stage:8,artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:'0'.repeat(64),role:'RETURNED_ATTACHMENT',lineage:{rawResponseId:captured.rawRecord.rawResponseId,attachmentSlotId:slot.attachmentSlotId}})),error=>error.code==='ARTIFACT_IDENTITY_CONFLICT','DEFERRED_RETURNED_ARTIFACT_IDENTITY_CONFLICT_ORACLE');assert.equal(JSON.stringify(conflicting),conflictBefore);
 const rejected=(value,selectedFiles=files,input=received)=>{
   const before=JSON.stringify(input);
   try{const out=i.prepare(input,{stage:8,text:JSON.stringify(value),promptRecord:prompt,files:r.copy(selectedFiles),transport:r.copy({authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce})});assert.equal(JSON.stringify(input),before,'Rejected preparation changed the input');if(value===missing){fs.writeFileSync(proofRecovery+'/stage8-producer-error-recovery-'+result.toLowerCase()+'.json',JSON.stringify({sourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',project:out.project,artifacts:[],rawResponseId:out.rawRecord.rawResponseId,synthetic:true}));}
 return {kind:'RECORDED_VALIDATION',valid:out.validation.valid,issues:out.validation.issues,receiptCompletionState:out.receipt.completionState,disposition:out.disposition?.type||out.disposition?.status||null};}
   catch(error){assert.equal(JSON.stringify(input),before,'Thrown planning failure changed the input');if(!/execution|receipt|isolation|fixture|target|attachment/i.test(error.message))throw error;return {kind:'THROWN_NORMALIZATION_REJECTION',valid:false,errorCode:error.code||null,errorMessage:error.message};}
 };
 const missing=r.copy(envelope);delete missing.evidence[0].attachmentRef;const missingPrepared=rejected(missing);assert.equal(missingPrepared.valid,false,'LEGITIMATE_CONDITIONAL_MISSING_EVIDENCE_ORACLE');assert.equal(missingPrepared.kind,'RECORDED_VALIDATION');assert(missingPrepared.issues.some(row=>row.code==='INVALID_DEFERRED_EXECUTION_RECEIPT'));assert.equal(missingPrepared.receiptCompletionState,'VALIDATION_FAILED_RESPONSE');assert(/attributable supporting evidence/.test(missingPrepared.errorMessage||JSON.stringify(missingPrepared.issues)),'Wrong rejection: '+JSON.stringify(missingPrepared));
 const retryProof=null;
 const wrong=r.copy(envelope),wrongReport=JSON.parse(wrong.evidence[0].content);wrongReport.binding.fixtureSha256='0'.repeat(64);wrong.evidence[0].content=JSON.stringify(wrongReport);const wrongPrepared=rejected(wrong);assert.equal(wrongPrepared.valid,false,'LEGITIMATE_CONDITIONAL_STALE_BINDING_ORACLE');assert.equal(wrongPrepared.kind,'RECORDED_VALIDATION');assert(wrongPrepared.issues.some(row=>row.code==='INVALID_DEFERRED_EXECUTION_RECEIPT')); assert(/exact current fixture/.test(wrongPrepared.errorMessage||JSON.stringify(wrongPrepared.issues)),'Wrong rejection: '+JSON.stringify(wrongPrepared));
 const wrongSlot=r.copy(envelope);wrongSlot.attachments[0].attachmentSlotId='not-an-issued-slot';const wrongSlotPrepared=rejected(wrongSlot);assert.equal(wrongSlotPrepared.valid,false);assert(wrongSlotPrepared.issues.some(row=>row.code==='UNKNOWN_ATTACHMENT_SLOT'),'Wrong slot rejected for wrong reason');
 const wrongHash=r.copy(envelope);wrongHash.attachments[0].sha256='0'.repeat(64);const wrongHashPrepared=rejected(wrongHash);assert.equal(wrongHashPrepared.valid,false);assert(wrongHashPrepared.issues.some(row=>row.code==='ATTACHMENT_SHA256_MISMATCH'),'Wrong claimed hash rejected for wrong reason');
 const absentFilesPrepared=rejected(envelope,[]);assert.equal(absentFilesPrepared.valid,false);assert(absentFilesPrepared.issues.some(row=>row.code==='MISSING_REQUIRED_ATTACHMENT'),'Missing actual file rejected for wrong reason');
 const wrongFamilyFiles=r.copy(files);wrongFamilyFiles[0].artifactId=binding.subjectId;const wrongFamilyPrepared=rejected(envelope,wrongFamilyFiles);assert.equal(wrongFamilyPrepared.valid,false);assert(wrongFamilyPrepared.issues.some(row=>row.code==='ARTIFACT_ALLOCATION_REQUIRED'),'Wrong family rejected for wrong reason');
 // Loss of byte custody after validation cannot commit an otherwise valid proposal.
 await r.store.deleteArtifact(artifactId,saved.job.JOB_ID);
 const missingBytesPrepared=rejected(envelope);assert.equal(missingBytesPrepared.valid,false);assert(missingBytesPrepared.issues.some(row=>row.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED'),'Missing custody rejected for wrong reason');
 const pendingBefore=JSON.stringify(prepared.project);assert.throws(()=>i.commit(prepared.project,prepared.proposal.proposalId,{operator:'SYNTHETIC_INTERRUPTED_CUSTODY',replacementConfirmation:i.acceptanceImpact(prepared.project,prepared.proposal.proposalId)}),error=>error.code==='STALE_PROPOSAL'&&error.issues?.some(row=>row.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED'),'Lost byte custody must fail before acceptance');assert.equal(JSON.stringify(prepared.project),pendingBefore,'Failed commit changed recoverable proposal/raw state');
 await r.store.putArtifact({artifactId,jobId:saved.job.JOB_ID,blob,filename:stored.filename,mediaType:stored.mediaType,expectedSha256:rawSha});assert.equal(await (await r.store.getArtifact(artifactId,{jobId:saved.job.JOB_ID})).blob.text(),raw);
 const progressRetry=result==='UNDETERMINED'?await verifyUnresolvedThenSatisfiedRetry(r,caseId==='UNDETERMINED_AT9'?await acceptOrdinaryStage8(r,reloaded):reloaded,caseId==='UNDETERMINED_AT9'?9:8):null;
 results.push({operationId:'8:EXECUTE_FAILURE_TEST',result,progressRetry,materialIdentity,validationResultPreservation,admitted:true,explicitOperatorCommit:true,storedAndReadBack:true,selectedSubjectCompleted:state.completed,ordinaryStage8Complete:false,rawResponseSha256:file.sha256,rawAttachmentSha256:rawSha,rawAttachmentBytes:blob.size,receiptId:e.recordId(receipt,'regressionExecutions'),definitionId:binding.subjectId,testId:binding.testId,missingAttachmentRejected:missingPrepared,staleFixtureBindingRejected:wrongPrepared,wrongSlotRejected:wrongSlotPrepared,wrongHashRejected:wrongHashPrepared,absentFileRejected:absentFilesPrepared,wrongFamilyRejected:wrongFamilyPrepared,missingByteCustodyRejected:missingBytesPrepared,staleCustodyCommitRejected:true,retryProof,synthetic:true,actualBrowser:false,externalActor:false});
 fs.writeFileSync(proofRecovery+'/retained-stage8-'+result.toLowerCase()+'.json',JSON.stringify({sourceSha:'88220df8cee15ffed5b7d6bc948cb5ca80e6abc4',project:reloaded,artifacts:await captureArtifactFixture(r.store,reloaded.job.JOB_ID),results:results.at(-1),synthetic:true,actualBrowser:false}));
}
 // The injected internal-error control is a separate report population. It
 // must not duplicate the single successful returned-file validation owner.
 return {case:expectedInternalFailure?'LEGITIMATE_DEFERRED_UNEXPECTED_INTERNAL_ERROR_PROPAGATION':'LEGITIMATE_DEFERRED_RETURNED_BYTES_AND_RETRY',setupSourceFingerprints:retained.sourceFingerprints,proofBoundary:'Accepted production Stage1-7 -> exact issued ZIP instruction/manifest/context -> staged response + verified returned bytes -> noncanonical proposal -> explicit operator commit -> production transaction adapter/readback -> deferred gate and corrected retry',results,actualBrowser:false,synthetic:true};
}
function generateLegitimateDeferredPrefix(){
 const outputDir=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-accepted-deferred-prefix-')),hash=runtime().runtime.closedLoopHash;
 // The accepted Stage 1–7 producer path took 163 s on Node 22; a two-minute
 // test deadline aborted it after Stage 7 package creation, before its proof.
 const prefixTimeoutMs=10*60*1000;
 const stdout=execFileSync(process.execPath,['verify-operator-counterpart.mjs'],{env:{...process.env,CLRT_COUNTERPART_FAULT:'',CLRT_COUNTERPART_STAGE_LIMIT:'7',CLRT_COUNTERPART_DIAGNOSTIC_PREFIX_DIR:outputDir,CLRT_COUNTERPART_DIAGNOSTIC_PREFIX_INPUT:''},encoding:'utf8',timeout:prefixTimeoutMs,maxBuffer:16*1024*1024});
 const prefix=JSON.parse(fs.readFileSync(path.join(outputDir,'prefix-stage08.json'),'utf8'));assert.equal(prefix.entryStage,8);assert.equal(prefix.completedPriorStages,7);assert.equal(prefix.earlierCompleteFlagsForced,false);
 for(const [file,digest]of Object.entries(prefix.sourceFingerprints))assert.equal(hash.sha256Text(fs.readFileSync(file,'utf8')),digest,'DEFERRED_PREFIX_SOURCE_IDENTITY_ORACLE: '+file);
 return {prefix,outputDir,setup:{case:'LEGITIMATE_STAGE7_DIAGNOSTIC_PREFIX',childCommand:process.execPath+' verify-operator-counterpart.mjs',hardTimeoutMilliseconds:prefixTimeoutMs,childExitStatus:0,childStdoutSha256:hash.sha256Text(stdout),sourceFingerprints:prefix.sourceFingerprints,earlierCompleteFlagsForced:false,synthetic:true,actualBrowser:false}};
}
function stage17CorrectionParentControls(){
 // Specification 32.4B preserves the recorded defect and fixture support when
 // correcting a retained definition. These isolated graph controls establish
 // no prior stage, exported package, accepted proposal, or completed iteration.
 const files=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'];
 const sources=Object.fromEntries(files.map(file=>[file,fs.readFileSync(file,'utf8')]));
 const fixture=(overrides={})=>{
  const r=runtime({...sources,...overrides}),e=r.engine,s=r.runtime.closedLoopWorkflowSchema,h=r.runtime.closedLoopHash;
  const p=r.core.createBlankState('JOB-STAGE17-PRIOR-CORRECTION-PARENTS');
  Object.assign(p.job,{CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-v001',CURRENT_RESEARCH_VERSION:'RESEARCH-v001',CURRENT_REQUIREMENTS_VERSION:'REQ-v001',CURRENT_TEST_SUITE_VERSION:'TEST-v001',CURRENT_INSTRUCTION_VERSION:'INST-v001',CURRENT_ITERATION:'ITERATION-NEW'});
  e.ensureShape(p);
  const current={inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-v001',researchVersion:'RESEARCH-v001',requirementsVersion:'REQ-v001',testSuiteVersion:'TEST-v001',instructionVersion:'INST-v001'};
  const prior={...current,iterationId:'ITERATION-OLD',candidateId:'CANDIDATE-OLD'};
  const make=(family,fields,{stage=17,scope=prior}={})=>{
   const row=canonicalFixtureRecord({engine:e,schema:s},p,family,{...recordProposal(s,family).fields,...fields},{stage,source:'SYNTHETIC_CORRECTION_SCOPE_CONTROL'});
   row.scope=r.copy(scope);e.refreshRecordHashes(row,family);return row;
  };
  const requirement=make('requirements',{OBLIGATION:'Preserve the required terminal LF.',STATUS:'ACTIVE'},{stage:4,scope:current});
  const test=make('tests',{REQ_ID:requirement.id},{stage:6,scope:current});
  const evidence=make('evidenceRecords',{APPLICATION_EVIDENCE_KIND:'SYNTHETIC_PRIOR_FAILURE',APPLICATION_EVIDENCE_CONTENT:'The isolated prior fixture lacks its terminal LF; no real execution is claimed.',AUTHORITY_TYPE:'AGENT_CLAIM'});
  const defect=make('defects',{REQ_ID:requirement.id,OBSERVED_FAILURE:'Prior synthetic fixture omitted LF.',EXPECTED_CONDITION:'Preserve LF.',STATUS:'CONFIRMED',SEVERITY:'MAJOR'});
  defect.evidenceRefs=[evidence.id];e.refreshRecordHashes(defect,'defects');
  const subject=make('regressions',{REQ_ID:requirement.id,DEFECT_ID:defect.id,EXECUTION_TEST_ID:test.id,FAILURE_FIXTURE:'VERIFIED',EXECUTION_COMPATIBILITY:{}});
  subject.evidenceRefs=[evidence.id];e.refreshRecordHashes(subject,'regressions');
  const target=r.copy({kind:'DEFERRED_DEFINITION_COMPATIBILITY',family:'regressions',recordId:subject.id,recordSha256:h.recordSha256(subject),rawResponseId:null,rawResponseSha256:null,stage:17,operation:'REGRESSION',reason:'Retained definition needs supported current correction.'});
  return {r,e,h,p,requirement,test,evidence,defect,subject,target};
 };
 const f=fixture(),{r,e,p,defect,evidence,subject,target}=f;
 assert.equal(e.timingCurrentRecord(p,'defects',defect.id).truth,'FALSE','STAGE17_ORDINARY_SCOPE_EXCLUDES_PRIOR_PARENT_ORACLE');
 const graph=e.deferredDefinitionCorrectionInputs(p,target);
 assert.equal(graph.valid,true);
 const prompt=r.copy({contextManifest:{deferredDefinitionCorrectionTarget:target,deferredDefinitionCorrectionInputs:graph.binding}});
 const requireParents=(engine,project,record,parents)=>{
  for(const [family,row] of parents){
   assert(record.contextManifest.deferredDefinitionCorrectionInputs.records.some(entry=>entry.family===family&&entry.recordId===row.id&&entry.admissibleReference),'STAGE17_PRIOR_CORRECTION_PARENT_GRAPH_ORACLE');
   assert.equal(engine.deferredDefinitionCorrectionInputState(project,record,family,row.id).allowed,true,'STAGE17_PRIOR_CORRECTION_PARENT_REFERENCE_ORACLE');
  }
 };
 const parents=[['defects',defect],['evidenceRecords',evidence]];
 requireParents(e,p,prompt,parents);
 const negatives=[];
 for(const [name,mutate] of [
  ['changed-parent-hash',q=>{q.projectData.defects.find(row=>row.id===defect.id).fields.OBSERVED_FAILURE='Changed';}],
  ['inactive-parent',q=>{q.projectData.defects.find(row=>row.id===defect.id).active=false;}],
  ['foreign-parent',q=>{q.projectData.defects.find(row=>row.id===defect.id).jobId='JOB-FOREIGN';}],
  ['ambiguous-parent',q=>{q.projectData.defects.push(r.copy(q.projectData.defects.find(row=>row.id===defect.id)));}],
  ['changed-immutable-parent-scope',q=>{const row=q.projectData.defects.find(row=>row.id===defect.id);row.scope.iterationId='ITERATION-OTHER';e.refreshRecordHashes(row,'defects');}],
  ['wrong-family-identity',()=>{}]
 ]){
  const changed=r.copy(p);mutate(changed);
  assert.equal(e.deferredDefinitionCorrectionInputState(changed,prompt,'defects',name==='wrong-family-identity'?subject.id:defect.id).allowed,false,'STAGE17_PRIOR_CORRECTION_PARENT_NEGATIVE_ORACLE: '+name);
  negatives.push(name);
 }
 for(const [family,row] of [['requirements',f.requirement],['tests',f.test]]){
  const changed=r.copy(p),parent=changed.projectData[family].find(item=>item.id===row.id);
  parent.scope.requirementsVersion='REQ-STALE';e.refreshRecordHashes(parent,family);
  const changedGraph=e.deferredDefinitionCorrectionInputs(changed,target);
  assert.equal(changedGraph.binding.records.find(entry=>entry.family===family&&entry.recordId===row.id).admissibleReference,false,'STAGE17_CURRENT_GOVERNING_INPUT_REQUIRED_ORACLE');
  negatives.push('stale-current-'+family);
 }
 const forged=r.copy(prompt),unrelated=r.copy(graph.binding.records.find(row=>row.family==='defects'));
 unrelated.recordId=subject.id;forged.contextManifest.deferredDefinitionCorrectionInputs.records.push(unrelated);
 assert.equal(e.deferredDefinitionCorrectionInputState(p,forged,'defects',subject.id).allowed,false,'STAGE17_UNRELATED_GRAPH_ENTRY_REJECTED_ORACLE');negatives.push('forged-unrelated-graph-entry');
 const faults=[];
 for(const [name,before,after,oracle] of [
  ['original-scope-omitted-from-graph',"scopeRule=['requirements','tests'].includes(family)?null:originalScope",'scopeRule=null','STAGE17_PRIOR_CORRECTION_PARENT_GRAPH_ORACLE'],
  ['original-scope-omitted-from-consumer',"e0.timingCurrentRecord(p,family,id,['requirements','tests'].includes(family)?null:entry.scope)",'e0.timingCurrentRecord(p,family,id,null)','STAGE17_PRIOR_CORRECTION_PARENT_REFERENCE_ORACLE']
 ]){
  assert.equal(sources['workflow-engine.js'].split(before).length-1,1,'STAGE17_CORRECTION_PARENT_FAULT_ANCHOR_ORACLE');
  const m=fixture({'workflow-engine.js':sources['workflow-engine.js'].replace(before,after)}),binding=m.e.deferredDefinitionCorrectionInputs(m.p,m.target);
  const packet=m.r.copy({contextManifest:{deferredDefinitionCorrectionTarget:m.target,deferredDefinitionCorrectionInputs:binding.binding}});
  assert.throws(()=>requireParents(m.e,m.p,packet,[['defects',m.defect],['evidenceRecords',m.evidence]]),error=>error.code==='ERR_ASSERTION'&&error.message.includes(oracle),'STAGE17_CORRECTION_PARENT_OWNING_FAULT_ORACLE: '+name);
  faults.push({name,oracle,detected:true});
 }
 assert.equal(negatives.length,9);assert.equal(faults.length,2);
 requireParents(e,p,prompt,parents);
 return {case:'STAGE17_PRIOR_ITERATION_CORRECTION_PARENTS',result:'PASS',sourceHashes:Object.fromEntries(files.map(file=>[file,f.h.sha256Text(sources[file])])),verifierSha256:f.h.sha256Text(definitionVerifierSource),fixtureOwnerSha256:f.h.sha256Text(definitionFixtureSource),ordinaryCurrentScopeExcludesPriorDefect:true,exactOriginalDefectAndEvidenceAllowed:true,currentRequirementsAndTestsRequired:true,negativeCases:negatives,faults,conformingControlRestored:true,synthetic:true,actualBrowser:false,actualStage17Acceptance:false,boundary:'Isolated declared canonical graph -> production correction graph and typed reference consumers. No Stage16 establishment, prompt export, Stage17 commit, stored acceptance, or gate completion claimed.'};
}
function requireStage17DeferredReceiptRegression(prefix){
 const result=prefix?.deferredReceiptRegression,oracle='STAGE17_REQUIRED_RECEIPT_REGRESSION_ORACLE';
 assert(result&&typeof result==='object'&&!Array.isArray(result),oracle+': the default original8/30 diagnostic must execute its receipt/freeze/reservation control');
 assert.equal(result.caseId,'stage17-deferred-receipt-freeze-reservation',oracle);assert.equal(result.operation,'EXECUTE_FAILURE_TEST',oracle);
 for(const name of ['subjectId','receiptId'])assert.equal(typeof result[name]==='string'&&result[name].trim().length>0,true,oracle+': '+name);
 assert(Array.isArray(result.phases)&&result.phases.every(row=>row&&typeof row==='object'&&!Array.isArray(row)),oracle+': phase records must be an array of objects');
 assert.deepEqual(result.phases.map(row=>row.phase),['after-freeze','after-run-reservation'],oracle+': exact phase population');
 for(const phase of result.phases){assert.equal(phase.receiptId,result.receiptId,oracle+': exact retained receipt');for(const field of ['completed','rawPreserved','definitionPreserved','byteCustodyReobserved','oldComparatorWouldRepeat'])assert.equal(phase[field],true,oracle+': '+phase.phase+' '+field);}
 assert.deepEqual(result.materialBindingNegatives,['subject','fixture','test','input-version','requirements-version','activation'],oracle+': exact material counterexample population');
 for(const field of ['idempotentBatch','missingBytesBlocked','restoredBytesProgress','canonicalStateUnchangedByNegatives','synthetic'])assert.equal(result[field],true,oracle+': '+field);
 assert.equal(result.actualBrowser,false,oracle+': declared execution boundary');
 return result;
}
function stage17DeferredReceiptParentControls(){
 // This literal report tests only the parent consumer. It is not an execution
 // receipt and never enters project state or substitutes for the child journey.
 const literal={caseId:'stage17-deferred-receipt-freeze-reservation',operation:'EXECUTE_FAILURE_TEST',subjectId:'SYNTHETIC-CONSUMER-SUBJECT',receiptId:'SYNTHETIC-CONSUMER-RECEIPT',phases:['after-freeze','after-run-reservation'].map(phase=>({phase,receiptId:'SYNTHETIC-CONSUMER-RECEIPT',completed:true,rawPreserved:true,definitionPreserved:true,byteCustodyReobserved:true,oldComparatorWouldRepeat:true})),materialBindingNegatives:['subject','fixture','test','input-version','requirements-version','activation'],idempotentBatch:true,missingBytesBlocked:true,restoredBytesProgress:true,canonicalStateUnchangedByNegatives:true,synthetic:true,actualBrowser:false},copy=value=>JSON.parse(JSON.stringify(value)),cases=[];
 assert.equal(requireStage17DeferredReceiptRegression({deferredReceiptRegression:literal}),literal);
 const reject=(name,prefix)=>{assert.throws(()=>requireStage17DeferredReceiptRegression(prefix),error=>error.code==='ERR_ASSERTION'&&error.message.includes('STAGE17_REQUIRED_RECEIPT_REGRESSION_ORACLE'),'STAGE17_RECEIPT_PARENT_NEGATIVE_ORACLE: '+name);cases.push(name);};
 reject('missing-marker',{});reject('null-marker',{deferredReceiptRegression:null});reject('array-marker',{deferredReceiptRegression:[]});
 for(const key of ['caseId','operation','subjectId','receiptId','phases','materialBindingNegatives','idempotentBatch','missingBytesBlocked','restoredBytesProgress','canonicalStateUnchangedByNegatives','synthetic','actualBrowser']){const row=copy(literal);delete row[key];reject('missing-'+key,{deferredReceiptRegression:row});}
 for(const phaseIndex of [0,1])for(const key of ['completed','rawPreserved','definitionPreserved','byteCustodyReobserved','oldComparatorWouldRepeat']){const row=copy(literal);row.phases[phaseIndex][key]=false;reject('false-'+row.phases[phaseIndex].phase+'-'+key,{deferredReceiptRegression:row});}
 for(const name of ['wrong-phase-container','null-phase-record','string-phase-boolean','missing-phase','duplicate-phase','wrong-receipt','missing-material','duplicate-material','wrong-material','false-idempotency','missing-bytes-accepted','restoration-still-blocked','canonical-state-mutated']){const row=copy(literal);if(name==='wrong-phase-container')row.phases={};if(name==='null-phase-record')row.phases[0]=null;if(name==='string-phase-boolean')row.phases[0].completed='true';if(name==='missing-phase')row.phases.pop();if(name==='duplicate-phase')row.phases[1]=copy(row.phases[0]);if(name==='wrong-receipt')row.phases[1].receiptId='OTHER-RECEIPT';if(name==='missing-material')row.materialBindingNegatives.pop();if(name==='duplicate-material')row.materialBindingNegatives[5]=row.materialBindingNegatives[0];if(name==='wrong-material')row.materialBindingNegatives[5]='UNREGISTERED';if(name==='false-idempotency')row.idempotentBatch=false;if(name==='missing-bytes-accepted')row.missingBytesBlocked=false;if(name==='restoration-still-blocked')row.restoredBytesProgress=false;if(name==='canonical-state-mutated')row.canonicalStateUnchangedByNegatives=false;reject(name,{deferredReceiptRegression:row});}
 assert.equal(cases.length,38,'STAGE17_RECEIPT_PARENT_POPULATION_ORACLE');
 return {case:'STAGE17_REQUIRED_RECEIPT_PARENT_CONSUMER',validLiteralAccepted:true,malformedOrMissingMarkersRejected:cases.length,cases,actualStage17Executed:false,syntheticConsumerOnly:true};
}
// This producer resumes an already accepted synthetic snapshot for definition
// compatibility controls, whose consumers explicitly replay recorded time.
// Preserve its original capability report and real expiry guard unchanged.
function recordedDefinitionCompatibilityPrefix(seed){
 assert.equal(seed?.synthetic,true,'DEFINITION_PREFIX_REPLAY_SYNTHETIC_ORACLE');
 assert.equal(seed.actualBrowser,false,'DEFINITION_PREFIX_REPLAY_BROWSER_ORACLE');
 assert.equal(seed.earlierCompleteFlagsForced,false,'DEFINITION_PREFIX_REPLAY_GATES_ORACLE');
 const instant=derivedDiagnosticPrefixInstant(seed),millis=Date.parse(instant),reports=seed.project.projectData.environmentManifests.map(row=>row.fields?.EXTERNAL_CLAIMS||row.EXTERNAL_CLAIMS).filter(report=>report?.request?.targetFamily==='sourceSearchContracts');
 assert.equal(reports.length,1,'DEFINITION_PREFIX_REPLAY_CAPABILITY_ORACLE');
 const observed=Date.parse(reports[0].observedAt),until=Date.parse(reports[0].validUntil);
 assert(Number.isFinite(observed)&&Number.isFinite(until)&&observed<=millis&&millis<until,'DEFINITION_PREFIX_REPLAY_VALIDITY_ORACLE');
 if(Object.hasOwn(seed,'archivedFixtureClockUtc'))assert.equal(seed.archivedFixtureClockUtc,instant,'DEFINITION_PREFIX_REPLAY_RECORDED_CLOCK_ORACLE');
 return {...seed,archivedFixtureClockUtc:instant,clockBasis:'EXPLICIT_RECORDED_SYNTHETIC_FIXTURE_INSTANT; canonical reports and timestamps retained; not current browser or external evidence'};
}
function generateDefinitionCompatibilityPrefixes(generated){
 // The required continuation took 27 minutes to reach the fifth Stage 12
 // review. It also builds a failed Stage 17 iteration with ten runs and ten
 // reviews after Stage 16. Bound that complete path, not just the stage loop.
 const continuationTimeoutMs=120*60*1000;
 const startedAt=performance.now(),input=path.join(generated.outputDir,'prefix-stage08-recorded.json'),hash=runtime().runtime.closedLoopHash;
 const replay=recordedDefinitionCompatibilityPrefix(generated.prefix);fs.writeFileSync(input,JSON.stringify(replay),{flag:'wx'});
 const stdout=execFileSync(process.execPath,['verify-operator-counterpart.mjs'],{env:{...process.env,CLRT_COUNTERPART_FAULT:'',CLRT_COUNTERPART_STAGE_LIMIT:'16',CLRT_COUNTERPART_DIAGNOSTIC_PREFIX_DIR:generated.outputDir,CLRT_COUNTERPART_DIAGNOSTIC_PREFIX_INPUT:input},encoding:'utf8',timeout:continuationTimeoutMs,maxBuffer:16*1024*1024});
 let deferredReceiptRegression;for(const stage of [7,15,17]){const prefix=JSON.parse(fs.readFileSync(path.join(generated.outputDir,'prefix-stage'+String(stage).padStart(2,'0')+'.json'),'utf8'));assert.equal(prefix.entryStage,stage);assert.equal(prefix.earlierCompleteFlagsForced,false);for(const[file,digest]of Object.entries(prefix.sourceFingerprints))assert.equal(hash.sha256Text(fs.readFileSync(file,'utf8')),digest,'DEFINITION_COMPATIBILITY_DERIVED_PREFIX_SOURCE_ORACLE: '+file);if(stage===17)deferredReceiptRegression=requireStage17DeferredReceiptRegression(prefix);}
 return {directory:generated.outputDir,setup:{case:'LEGITIMATE_DEFERRED_DEFINITION_AUTHOR_PREFIXES',deferredReceiptRegression,resumedFromStage8:true,entryStages:[7,15,17],childExitStatus:0,childStdoutSha256:hash.sha256Text(stdout),earlierCompleteFlagsForced:false,elapsedSeconds:(performance.now()-startedAt)/1000,historicalPredecessorResumeSeconds:716.058,historicalPredecessorBoundary:'Retained 8→14 continuation that failed at Stage15 admission; excludes current invocation Stage17 failed-iteration/RCA work.',childBudgetMilliseconds:continuationTimeoutMs,synthetic:true,actualBrowser:false}};
}

function deferredCacheCapabilityExpiryControls(retained){
 const recordedInstant=derivedDiagnosticPrefixInstant(retained),r=projectStoreRuntime(),e=r.engine,p=r.copy(retained.project),before=JSON.stringify(p);
 const contracts=e.recordsForCurrentScope(p,'sourceSearchContracts');assert.equal(contracts.length,1,'DEFERRED_CACHE_EXPIRY_SUBJECT_ORACLE');
 const reports=e.recordsForCurrentScope(p,'environmentManifests').map(row=>e.recordValue(row,'EXTERNAL_CLAIMS')).filter(report=>report?.request?.targetFamily==='sourceSearchContracts');assert.equal(reports.length,1,'DEFERRED_CACHE_EXPIRY_REPORT_ORACLE');
 const until=Date.parse(reports[0].validUntil);assert(Number.isFinite(until)&&Date.parse(recordedInstant)<until,'DEFERRED_CACHE_RECORDED_CLOCK_WITHIN_VALIDITY_ORACLE');
 const boundaries=[];
 for(const [name,offset,expectedComplete]of [['just-before',-1,true],['at-expiry',0,false],['just-after',1,false]]){
  const instant=new Date(until+offset).toISOString();replayArchivedDeferredFixtureAtRecordedTime(r,{archivedFixtureClockUtc:instant});
  const capability=e.sourceSearchCapabilityState(p,contracts[0]),gate=e.gate(2,p);
  assert.equal(capability.complete,expectedComplete,'DEFERRED_CACHE_CAPABILITY_EXPIRY_BOUNDARY_ORACLE: '+name);assert.equal(gate.complete,expectedComplete,'DEFERRED_CACHE_PREREQUISITE_EXPIRY_BOUNDARY_ORACLE: '+name);
  if(!expectedComplete)assert(capability.reasons.some(reason=>reason.includes('Register current source-search performer')),'DEFERRED_CACHE_ACTUAL_EXPIRY_REFUSAL_ORACLE: '+name);
  assert.equal(JSON.stringify(p),before,'DEFERRED_CACHE_EXPIRY_CONTROL_PRESERVATION_ORACLE');boundaries.push({name,instantUtc:instant,capabilityComplete:capability.complete,stage2Complete:gate.complete});
 }
 return {recordedInstantUtc:recordedInstant,validUntilUtc:reports[0].validUntil,boundaries,productionExpiryGuardRetained:true,retainedReportAndProjectUnchanged:true,synthetic:true,actualBrowser:false};
}
async function verifyLegitimateDeferredCachedPackages(retained,{appSourceOverride}={}){
const promptSource=fs.readFileSync('prompt-engine.js','utf8'),appSource=fs.readFileSync('app-core.js','utf8');
const descriptor="...(op?.deferredSubjectFamily?{deferredExecutionEvidenceContract:schema.DEFERRED_EXECUTION_EVIDENCE}:{}),";
assert.equal(promptSource.split(descriptor).length-1,1,'DEFERRED_CACHE_LEGACY_CONTRACT_ANCHOR_ORACLE');
assert.equal(promptSource.split("const PROMPT_ENGINE_VERSION='").length-1,1,'DEFERRED_CACHE_LEGACY_VERSION_ANCHOR_ORACLE');
const legacyVersion='closed-loop-prompt-engine/81';
assert.equal(promptSource.split("const DEFERRED_FEEDBACK_PROMPT_VERSION='").length-1,1,'DEFERRED_CACHE_LEGACY_VERSION_ANCHOR_ORACLE');
const legacy=promptSource.replace(/const PROMPT_ENGINE_VERSION='[^']+';/,"const PROMPT_ENGINE_VERSION='"+legacyVersion+"';").replace(/const DEFERRED_FEEDBACK_PROMPT_VERSION='[^']+';/,"const DEFERRED_FEEDBACK_PROMPT_VERSION='"+legacyVersion+"';").replace(descriptor,'');
const uiSource=appSourceOverride??appSource;
function uiOwner(name){const start=uiSource.search(new RegExp('(?:async )?function '+name+'\\(')),a=uiSource.indexOf('\nfunction ',start+1),b=uiSource.indexOf('\nasync function ',start+1),end=Math.min(...[a,b].filter(value=>value>=0));assert(start>=0&&end>start);return uiSource.slice(start,end);}
const owners=['promptMatches','currentPromptEngineVersion','promptVersionCurrent','currentPromptRecord','savePromptRecord'].map(uiOwner).join('\n');
const expiryBoundaryControls=deferredCacheCapabilityExpiryControls(retained),results=[];
for(const status of ['RESERVED','EXPORTED']){
 const r=projectStoreRuntime(),currentProducer=r.prompts,h=r.runtime.closedLoopHash,e=r.engine;replayArchivedDeferredFixtureAtRecordedTime(r,{archivedFixtureClockUtc:derivedDiagnosticPrefixInstant(retained)});await restoreArtifactFixture(r.store,retained.artifacts);const original=r.copy(retained.project);original.activeStage=8;await hydrateRetainedPromptContexts(r,original,retained.contextFiles);assert.equal(e.gate(7,original).complete,true);let p=await r.store.writeProject(original,{expectedProjectRevision:0,incrementRevision:false,createOnly:true});assert.equal(e.gate(7,p).complete,true,'DEFERRED_CACHE_REPLAY_PREREQUISITE_ORACLE: '+JSON.stringify(e.gate(7,p).reasons));
 vm.runInContext(legacy,r.runtime,{filename:'prompt-engine.js:controlled-generation81-no-deferred-contract'});
 const oldProducer=r.runtime.closedLoopPromptEngine,draft=r.copy(p),currentVersion=currentProducer.versionFor(8,'EXECUTE_FAILURE_TEST');assert.notEqual(currentVersion,legacyVersion);assert.equal(oldProducer.versionFor(8,'EXECUTE_FAILURE_TEST'),legacyVersion,'DEFERRED_CACHE_LEGACY_VERSION_ORACLE');let old=oldProducer.reserveAndBuildPromptRecord(draft,8,{operation:'EXECUTE_FAILURE_TEST'}).prompt;assert.equal(old.promptEngineVersion,legacyVersion,'DEFERRED_CACHE_LEGACY_VERSION_ORACLE');
 if(status==='EXPORTED')e.transitionOperationReservation(draft.projectData.operationReservations.find(row=>e.recordId(row,'operationReservations')===old.operationReservationId),'EXPORTED');
 p=await r.store.writeProject(draft,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
 const oldAuthorization=await authorizeFixtureHandoff({...r,prompts:oldProducer},{project:p,prompt:old});p=oldAuthorization.project;old=oldAuthorization.prompt;if(status==='EXPORTED'){const exported=r.copy(p);e.transitionOperationReservation(exported.projectData.operationReservations.find(row=>e.recordId(row,'operationReservations')===old.operationReservationId),'EXPORTED');p=await r.store.writeProject(exported,{operational:true,expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});}
 const oldPkg=await r.store.createExecutionPackage({...oldAuthorization.request,project:p}),oldMembers=readStoreArchive(new Uint8Array(await oldPkg.blob.arrayBuffer())),oldManifest=JSON.parse(Buffer.from(oldMembers.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8'));
 assert.equal(oldManifest.responseContract.deferredExecutionEvidenceContract,undefined);const oldInstruction=Buffer.from(oldMembers.find(row=>row.canonicalPath==='instruction.txt').bytes).toString('utf8');assert.equal(oldInstruction,old.prompt);
 r.runtime.closedLoopPromptEngine=currentProducer;bindAcceptanceUi(r,p,null);Object.assign(r.runtime,{promptOptions:()=>r.copy({operation:'EXECUTE_FAILURE_TEST'}),externalAgentOperation:()=>true,selectedOperation:()=> 'EXECUTE_FAILURE_TEST',operationExecutorClass:()=> 'EXTERNAL_AGENT'});vm.runInContext(owners+'\nglobalThis.deferredCacheUi={save:()=>savePromptRecord(8),current:record=>promptVersionCurrent(record)};',r.runtime);
 assert.equal(r.runtime.deferredCacheUi.current(old),false,'DEFERRED_CACHE_EXACT_VERSION_ORACLE');
 const captured=r.ingestion.captureRaw(p,{stage:8,text:JSON.stringify({synthetic:'Original response preserved while awaiting validation.'}),promptRecord:old}),guarded=r.copy(captured.project),guardedRawHash=h.sha256Value(captured.rawRecord),guardedOwner=guarded.projectData.operationReservations.find(row=>e.recordId(row,'operationReservations')===old.operationReservationId);
 assert.throws(()=>currentProducer.reserveAndBuildPromptRecord(guarded,8,{operation:'EXECUTE_FAILURE_TEST'}),/An authoritative reservation already controls this target operation slot/,'DEFERRED_CACHE_CAPTURED_RESPONSE_GUARD_ORACLE');
 assert.equal(e.recordValue(guardedOwner,'STATUS'),status,'DEFERRED_CACHE_CAPTURED_RESPONSE_GUARD_ORACLE');assert.equal(h.sha256Value(guarded.projectData.rawResponses.find(row=>row.rawResponseId===captured.rawRecord.rawResponseId)),guardedRawHash);assert.equal(h.sha256Value(guarded.projectData.acceptedChanges),h.sha256Value(p.projectData.acceptedChanges));
 const before={accepted:h.sha256Value(p.projectData.acceptedChanges),definitions:h.sha256Value(p.projectData.failureTests),raw:h.sha256Value(p.projectData.rawResponses),proposals:h.sha256Value(p.projectData.responseProposals)};
 let fresh=await r.runtime.deferredCacheUi.save();assert(fresh);p=r.runtime.current;assert.notEqual(fresh.instructionId,old.instructionId);assert.equal(fresh.promptEngineVersion,currentVersion,'DEFERRED_CACHE_EXACT_VERSION_ORACLE');assert.equal(r.runtime.deferredCacheUi.current(fresh),true,'DEFERRED_CACHE_EXACT_VERSION_ORACLE');for(const version of [legacyVersion,...(currentProducer.version===currentVersion?[]:[currentProducer.version]),'closed-loop-prompt-engine/unrecognized'])assert.equal(r.runtime.deferredCacheUi.current({...fresh,promptEngineVersion:version}),false,'DEFERRED_CACHE_EXACT_VERSION_ORACLE');assert.notEqual(fresh.packageId,old.packageId);assert.notEqual(fresh.operationReservationId,old.operationReservationId);assert.notEqual(fresh.challengeNonce,old.challengeNonce);
 const prior=p.projectData.generatedPrompts.find(row=>row.instructionId===old.instructionId);assert.equal(prior.prompt,oldInstruction);assert.equal(e.recordValue(p.projectData.operationReservations.find(row=>e.recordId(row,'operationReservations')===old.operationReservationId),'STATUS'),'SUPERSEDED');
 for(const[key,collection]of[['accepted','acceptedChanges'],['definitions','failureTests'],['raw','rawResponses'],['proposals','responseProposals']])assert.equal(h.sha256Value(p.projectData[collection]),before[key]);
 const comparable=({projectRevision,...binding})=>binding;assert.deepEqual(r.copy(comparable(fresh.contextManifest.deferredExecutionBinding)),r.copy(comparable(old.contextManifest.deferredExecutionBinding)));assert.equal(fresh.contextManifest.deferredExecutionBinding.projectRevision,old.contextManifest.deferredExecutionBinding.projectRevision+1);
 const currentAuthorization=await authorizeFixtureHandoff(r,{project:p,prompt:fresh});p=currentAuthorization.project;fresh=currentAuthorization.prompt;r.runtime.current=p;
 const pkg=await r.store.createExecutionPackage(currentAuthorization.request),members=readStoreArchive(new Uint8Array(await pkg.blob.arrayBuffer())),manifest=JSON.parse(Buffer.from(members.find(row=>row.canonicalPath==='manifest.json').bytes).toString('utf8'));assert.equal(Buffer.from(members.find(row=>row.canonicalPath==='instruction.txt').bytes).toString('utf8'),fresh.prompt);assert.deepEqual(r.copy(manifest.responseContract.deferredExecutionEvidenceContract.resultValues),r.copy(['SATISFIED','VIOLATED','UNDETERMINED']));assert.equal(manifest.operationReservationId,fresh.operationReservationId);
 const revision=p.revision,promptCount=p.projectData.generatedPrompts.length,again=await r.runtime.deferredCacheUi.save();assert.equal(again.instructionId,fresh.instructionId);assert.equal(r.runtime.current.revision,revision);assert.equal(r.runtime.current.projectData.generatedPrompts.length,promptCount);
 results.push({status,oldGeneration:old.promptEngineVersion,currentGeneration:fresh.promptEngineVersion,oldPackageSha256:await h.sha256Bytes(oldPkg.blob),newPackageSha256:await h.sha256Bytes(pkg.blob),completeCurrentContractPublished:true,oldBytesRetained:true,acceptedWorkRawProposalsAndDefinitionUnchanged:true,exactSubjectBindingPreserved:true,newNativeTransportIdentities:true,unchangedSaveIdempotent:true,capturedResponsePreventsRefresh:true,exactCurrentVersionRequired:true,legacyAndArbitraryVersionsRejected:true,synthetic:true,actualBrowser:false});
}
 return {case:'LEGITIMATE_DEFERRED_CACHED_PACKAGE_REFRESH',results,expiryBoundaryControls,synthetic:true,actualBrowser:false};
}
// Focused replay remains a component report, never a full deferred-matrix receipt.
if(process.argv.includes('--returned-file-admission')){
 const prefixPath=process.argv.find(arg=>arg.startsWith('--returned-file-prefix='))?.slice('--returned-file-prefix='.length);
 const generated=prefixPath?{prefix:JSON.parse(fs.readFileSync(prefixPath,'utf8'))}:generateLegitimateDeferredPrefix();
 const expectedSources=['app-core.js','operator-journey-fixtures.mjs','project-store.js','prompt-engine.js','response-ingestion.js','test-fixtures.mjs','verify-operator-counterpart.mjs','workflow-engine.js','workflow-schema.js'];
 assert.deepEqual(Object.keys(generated.prefix.sourceFingerprints||{}).sort(),expectedSources,'DEFERRED_RETURNED_FOCUS_SOURCE_UNIVERSE_ORACLE');
 for(const[file,sha]of Object.entries(generated.prefix.sourceFingerprints))assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),sha,'DEFERRED_RETURNED_FOCUS_SOURCE_IDENTITY_ORACLE:'+file);
 console.log(JSON.stringify({returnedFileAdmissionFocus:'PASS',componentOnly:true,fullDeferredMatrixProven:false,result:await legitimateDeferredReturnedJourney(generated.prefix)}));process.exit(0);
}
if(process.argv.includes('--recorded-execution-metrics-only')){console.log(JSON.stringify({status:'PASS',recordedExecutionMetrics:recordedDeferredMetricControls(runtime()),faultControls:recordedDeferredMetricFaultControls()}));process.exit(0);}

if(process.argv.includes('--deferred-cache-only')){const generated=generateLegitimateDeferredPrefix();console.log(JSON.stringify({deferredCachedPackages:'PASS',setup:generated.setup,control:await verifyLegitimateDeferredCachedPackages(generated.prefix)}));process.exit(0);}

// Keep phase timing outside the assertion report and flush after each phase so
// a failed matrix still leaves useful diagnostics on its own runner.
const deferredTimingFile='conformance-regression-evidence/deferred-phase-timings.json',deferredPhaseTimings=[];
// Concurrent chains share one timing file: merge by phase name under a lock so
// each flush keeps every phase either chain has finished.
function flushDeferredPhaseTimings(){
 fs.mkdirSync('conformance-regression-evidence',{recursive:true});
 const lock=deferredTimingFile+'.lock',pause=new Int32Array(new SharedArrayBuffer(4));let handle=null;
 for(let attempt=0;handle===null;attempt++){try{handle=fs.openSync(lock,'wx');}catch(error){if(error.code!=='EEXIST'||attempt>=600)throw error;Atomics.wait(pause,0,0,50);}}
 try{
  let merged=[];try{const existing=JSON.parse(fs.readFileSync(deferredTimingFile,'utf8'));if(existing?.schema==='closed-loop-deferred-phase-timings/1'&&Array.isArray(existing.phases))merged=existing.phases;}catch{merged=[];}
  const names=new Set(deferredPhaseTimings.map(row=>row.name));merged=[...merged.filter(row=>!names.has(row.name)),...deferredPhaseTimings].sort((a,b)=>a.startedAt<b.startedAt?-1:a.startedAt>b.startedAt?1:0);
  const temporary=deferredTimingFile+'.'+process.pid+'.tmp';fs.writeFileSync(temporary,JSON.stringify({schema:'closed-loop-deferred-phase-timings/1',synthetic:true,phases:merged},null,2)+'\n');fs.renameSync(temporary,deferredTimingFile);
 }finally{fs.closeSync(handle);fs.rmSync(lock,{force:true});}
}
async function timedDeferredPhase(name,run){const start=process.hrtime.bigint(),startedAt=new Date().toISOString();try{return await run();}finally{deferredPhaseTimings.push({name,startedAt,finishedAt:new Date().toISOString(),durationMs:Number(process.hrtime.bigint()-start)/1e6});flushDeferredPhaseTimings();}}
const source=fs.readFileSync('workflow-schema.js','utf8'),r=runtime();
// The matrix has two independent phase chains. They run concurrently as two
// children of this owner so the complete matrix fits the unchanged step budget.
// Every phase, assertion, fixture, child deadline and fault population is
// unchanged; only the schedule changes. The parent merges the chain results in
// the original phase order and remains the single receipt-producing process.
const DEFERRED_CHAINS=Object.freeze({controls:Object.freeze(['bounded-contract-controls','receipt-and-native-journeys']),prefix:Object.freeze(['legitimate-deferred-prefix','cached-package-refresh','returned-file-admission','definition-compatibility-prefixes','definition-compatibility-admission','controlled-fault-populations'])});
const deferredChain=process.argv.find(arg=>arg.startsWith('--deferred-chain='))?.slice('--deferred-chain='.length)??null,deferredChainOutput=process.argv.find(arg=>arg.startsWith('--deferred-chain-output='))?.slice('--deferred-chain-output='.length)??null;
assert(deferredChain===null?deferredChainOutput===null:Object.hasOwn(DEFERRED_CHAINS,deferredChain)&&Boolean(deferredChainOutput),'DEFERRED_CHAIN_ARGUMENT_ORACLE');
// Chain children are focused populations for the receipt preload: they must never publish the complete producer receipt.
const preloadIsolatesChainChildren=()=>fs.readFileSync('verification-evidence-preload.mjs','utf8').includes("suite==='verify-due-stage-timing.mjs'&&process.argv.slice(2).some(argument=>focusedDueModes.has(argument)||argument.startsWith('--deferred-fixture=')||argument.startsWith('--deferred-chain'))");
if(process.argv.includes('--deferred-chain-plan')){console.log(JSON.stringify({deferredChainPlan:'PASS',chains:DEFERRED_CHAINS,receiptIsolation:preloadIsolatesChainChildren()}));process.exit(0);}
let faults=[],definitionCompatibilityCohort=null;
if(deferredChain===null){
 assert(preloadIsolatesChainChildren(),'DEFERRED_CHAIN_RECEIPT_ISOLATION_ORACLE');
 fs.rmSync(deferredTimingFile,{force:true});
 const forwarded=process.argv.slice(2),children=Object.keys(DEFERRED_CHAINS).map(chain=>{const output=path.join(os.tmpdir(),`clrt-deferred-chain-${chain}-${process.pid}.json`);const child=spawn(process.execPath,[process.argv[1],...forwarded,'--deferred-chain='+chain,'--deferred-chain-output='+output],{stdio:['ignore','pipe','inherit'],env:process.env});return {chain,output,child};});
 // Child stdout is diagnostic here; this parent's stdout is the single report.
 for(const {child}of children)child.stdout.on('data',chunk=>process.stderr.write(chunk));
 const settled=await Promise.all(children.map(({chain,child})=>new Promise(resolve=>{child.on('error',error=>resolve({chain,error:String(error?.message||error)}));child.on('exit',(code,signal)=>{if(code!==0||signal)for(const other of children)if(other.child!==child&&other.child.exitCode===null&&other.child.signalCode===null)other.child.kill('SIGTERM');resolve({chain,code,signal});});})));
 const failed=settled.filter(row=>row.error||row.code!==0||row.signal);
 assert(!failed.length,'DEFERRED_CHAIN_FAILED: '+JSON.stringify(failed));
 const chainReports=Object.fromEntries(children.map(({chain,output})=>{const report=JSON.parse(fs.readFileSync(output,'utf8'));fs.rmSync(output,{force:true});assert.equal(report.chain,chain,'DEFERRED_CHAIN_REPORT_IDENTITY_ORACLE');assert.deepEqual(report.phases,[...DEFERRED_CHAINS[chain]],'DEFERRED_CHAIN_PHASE_COVERAGE_ORACLE: '+chain);return [chain,report];}));
 results.push(...chainReports.controls.results,...chainReports.prefix.results);faults=chainReports.prefix.faults;definitionCompatibilityCohort=chainReports.prefix.definitionCompatibilityCohort;
 assert(Array.isArray(faults)&&faults.length&&definitionCompatibilityCohort&&typeof definitionCompatibilityCohort.passed==='boolean','DEFERRED_CHAIN_REPORT_ORACLE');
}
if(deferredChain==='controls'){
await timedDeferredPhase('bounded-contract-controls',async()=>{
results.push(recordedDeferredMetricControls(runtime()),recordedDeferredMetricFaultControls());
await deferredExecutionRouting(runtime());
results.push(deferredFixtureDecoderBounds());
results.push(stage17CorrectionParentControls());results.push(stage17DeferredReceiptParentControls());results.push(await maintainedStageBindingRegressions());results.push(await verifyDeferredProducerContracts());results.push(await verifyDeferredByteCarrierContracts());
});
await timedDeferredPhase('receipt-and-native-journeys',async()=>{
deferredReviewProvenance(runtime());await deferredArtifactOwnership(runtime());await deferredReservationBoundaries(runtime());await deferredReceiptJourney(runtime());await deferredNativeJourney(runtime());await deferredNativeJourney(runtime(),{executionStage:r.core.STAGES.at(-1).number});await deferredRegressionJourney(runtime());await evidenceChainFrontierCases(runtime());await evidenceChainFrontierCases(runtime(),{requiredBy:29});scalarCases(r);conditions(r);await availability(r);
regressionIterationBoundary(r);regressionTimingConsumers(r);failureTimingConsumers(r);
const completedFixture=process.argv.find(arg=>arg.startsWith('--completed-fixture='))?.slice('--completed-fixture='.length);if(completedFixture)await completedPhaseTargets(r,completedFixture);
});
fs.writeFileSync(deferredChainOutput,JSON.stringify({chain:'controls',phases:deferredPhaseTimings.map(row=>row.name),results}));process.exit(0);
}
if(deferredChain==='prefix'){
const generatedDeferredPrefix=await timedDeferredPhase('legitimate-deferred-prefix',()=>generateLegitimateDeferredPrefix());results.push(generatedDeferredPrefix.setup);
results.push(await timedDeferredPhase('cached-package-refresh',()=>verifyLegitimateDeferredCachedPackages(generatedDeferredPrefix.prefix)));
results.push(await timedDeferredPhase('returned-file-admission',()=>legitimateDeferredReturnedJourney(generatedDeferredPrefix.prefix)));
const generatedDefinitionPrefixes=await timedDeferredPhase('definition-compatibility-prefixes',()=>generateDefinitionCompatibilityPrefixes(generatedDeferredPrefix));results.push(generatedDefinitionPrefixes.setup);
definitionCompatibilityCohort=await timedDeferredPhase('definition-compatibility-admission',()=>verifyDefinitionCompatibility({prefixDirectory:generatedDefinitionPrefixes.directory}));results.push({case:'DEFERRED_DEFINITION_COMPATIBILITY_ADMISSION',...definitionCompatibilityCohort});
await timedDeferredPhase('controlled-fault-populations',async()=>{
for(const [name,before,after,oracle] of [
 ['stage-coercion',"!Number.isInteger(value[name])||!core.STAGES.some(stage=>stage.number===value[name])","!Number.isInteger(Number(value[name]))||!core.STAGES.some(stage=>stage.number===Number(value[name]))",'TIMING_SCALAR_ORACLE'],
 ['unknown-condition',"const visiting=new Set(),references=[];let count=0;", "if(value&&Object.hasOwn(value,'__UNREGISTERED_TARGET_CONDITION__'))return {valid:true,normalized:{type:'PHASE_TARGET'},references:[],reasons:[]};const visiting=new Set(),references=[];let count=0;",'CONDITION_GRAMMAR_ORACLE']
]){
 assert(source.includes(before),'Fault anchor missing: '+name);const mutation=source.replace(before,after),faulty=runtime({'workflow-schema.js':mutation});let caught;
 try{name==='stage-coercion'?scalarCases(faulty):conditions(faulty);}catch(error){caught=error;}
 assert(caught?.message.includes(oracle),'Fault was not caught by its intended invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true});
}
for(const [name,file,before,after,oracle]of [
 ['byte-custody-bypass','project-store.js','function artifactCustodyState(identity){',"function artifactCustodyState(identity){return 'TRUE';",'CUSTODY_ORACLE'],
 ['phase-target-pointer-bypass','workflow-engine.js','function verificationPhaseTargetAvailability(project,phase,timing={},options={}){',"function verificationPhaseTargetAvailability(project,phase,timing={},options={}){return 'TRUE';",'PHASE_TARGET_ORACLE'],
 ['future-regression-required','workflow-engine.js','if(timing.phaseEligible&&(executableOnly?timing.executableNow:timing.dueNow))tests.push(record);','if(timing.valid)tests.push(record);','DEFERRED_REGRESSION_TIMING_ORACLE'],
 ['unknown-regression-target-skipped','workflow-engine.js','blockers.push({id,...timing});continue;','continue;','REGRESSION_DEADLINE_ORACLE']
]){
 const original=fs.readFileSync(file,'utf8');assert(original.includes(before),'Fault anchor missing: '+name);const faulty=runtime({[file]:original.replace(before,after)});let caught;
 try{if(name.includes('regression'))regressionTimingConsumers(faulty);else await availability(faulty);}catch(error){caught=error;}
 assert(caught?.message.includes(oracle),'Fault was not caught by its intended invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true});assert.equal(fs.readFileSync(file,'utf8'),original);
}
for(const [name,before,after,oracle,run]of [
 ['deferred-isolation-evidence-bypass',"if(!String(report.evidenceLocation||'').trim()||!String(report.isolationEvidence||'').trim()||e0.timingArtifactAvailability(p,String(fv(match.evidence,'ATTACHMENT_ID')||''))!=='TRUE')","if(false)",'DEFERRED_ISOLATION_ORACLE',deferredReceiptJourney],
 ['deferred-binding-bypass',"if(h.stableStringify(report.binding)!==h.stableStringify(binding)||report.phase!==item.phase||report.result!==fv(record,'RESULT')||!schema.DEFERRED_EXECUTION_EVIDENCE.resultValues.includes(report.result))","if(false)",'DEFERRED_BINDING_ORACLE',deferredReceiptJourney],
 ['deferred-gate-bypass',"...deferred.map(item=>'Scheduled '","...[].map(item=>'Scheduled '",'DEFERRED_RECEIPT_GATE_ORACLE',deferredReceiptJourney],
 ['regression-unchanged-input-bypass',"if(phase==='POST_CORRECTION'&&previous.every", "if(false&&phase==='POST_CORRECTION'&&previous.every",'DEFERRED_REGRESSION_DISTINCT_INPUT_ORACLE',deferredRegressionJourney]
]){
 const original=fs.readFileSync('workflow-engine.js','utf8');assert(original.includes(before),'Fault anchor missing: '+name);let caught;
 try{await run(runtime({'workflow-engine.js':original.replace(before,after)}));}catch(error){caught=error;}
 assert(caught?.message.includes(oracle),'Fault was not caught by its intended invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true});assert.equal(fs.readFileSync('workflow-engine.js','utf8'),original);
}
for(const [name,file,before,after,oracle,run]of [
 ['regression-follows-later-iteration','workflow-engine.js',"const targetIterationId=iterationId||recordId(selectedStageIteration(project,stage),'iterations');","const targetIterationId=iterationId||recordId(latestIteration(project),'iterations');",'RETAINED_REGRESSION_SCOPE_ORACLE',regressionIterationBoundary],
 ['review-provenance-latest-response','workflow-engine.js',"const reviewerContextId=matches.length===1?String(matches[0].scope?.contextId||''):'';","const reviewerContextId=String(acceptedChanges(project,Number(record.stage)).at(-1)?.scope?.contextId||'');",'DEFERRED_REVIEW_PROVENANCE_ORACLE',deferredReviewProvenance],
 ['evidence-inherits-product-owner','workflow-engine.js',"productId:productId||null,productVersion:product?String(recordValue(product,'PRODUCT_VERSION')):null","...(product?{productId,productVersion:String(recordValue(product,'PRODUCT_VERSION'))}:{})",'DEFERRED_EVIDENCE_PRODUCT_ISOLATION_ORACLE',deferredArtifactOwnership],
 ['deferred-receipt-shape-bypass','project-store.js','schemaApi.validateDeferredReceiptShape(receipt)','({reasons:[]})','DEFERRED_PERSISTENCE_SHAPE_ORACLE',deferredReceiptJourney],
 ['completed-deferred-operation-selected','app-core.js','deferred.pending.some','deferred.items.some','DEFERRED_NEXT_ACTION_ORACLE',deferredNativeJourney],
 ['deferred-native-duplicate-execution','workflow-engine.js','if(pending)return pending.key===key?pending.promise:','if(false&&pending)return pending.key===key?pending.promise:','DEFERRED_NATIVE_CONCURRENT_RETRY_ORACLE',deferredNativeJourney],
 ['deferred-native-unbound-observation','workflow-engine.js',"throw new Error('The runtime observation does not bind the selected test and exact fixture inputs.');",'void 0;','DEFERRED_NATIVE_OBSERVATION_IDENTITY_ORACLE',deferredNativeJourney],
 ['deferred-native-abandoned-commit','workflow-engine.js',"throw new Error('Project or targets changed while the isolated test was running; no result was committed.');",'void 0;','DEFERRED_NATIVE_ABANDONED_OPERATION_ORACLE',deferredNativeJourney],
 ['deferred-native-unattributable-runtime','workflow-engine.js',"if(!nativeIdentity.valid||!nativeIdentity.releaseBearing)throw Object.assign(","if(false)throw Object.assign(",'DEFERRED_NATIVE_RUNTIME_IDENTITY_ORACLE',deferredNativeJourney],
 ['deferred-native-runtime-identity-unrecorded','workflow-engine.js',",nativeExecutionIdentity:nativeIdentity.identity})",'})','DEFERRED_NATIVE_RUNTIME_IDENTITY_RECORD_ORACLE',deferredNativeJourney],
 ['deferred-native-subsequent-stage-input','workflow-engine.js','function stageContext(project,stage){','function stageContext(project,stage){return project;','DEFERRED_NATIVE_STAGE_ISOLATION_ORACLE',deferredNativeJourney]
]){
 const original=fs.readFileSync(file,'utf8');assert(original.includes(before),'Fault anchor missing: '+name);let caught;
 try{const mutated=original.replace(before,after);await run(runtime(file==='app-core.js'?{}:{[file]:mutated}),file==='app-core.js'?{appSource:mutated}:undefined);}catch(error){caught=error;}
 assert(caught?.message.includes(oracle),'Fault was not caught by its intended invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true});assert.equal(fs.readFileSync(file,'utf8'),original);
}
// Faults exercise the real returned-file admission/acceptance boundary, not
// the older small fixture's pre-registered canonical artifact shortcut.
for(const [name,file,before,after,oracle,caseIds]of [
 ['deferred-returned-byte-projection-omitted','response-ingestion.js','workflow.normalizeDeferredReceipt(projected,Number(envelope.stage)', 'workflow.normalizeDeferredReceipt(project,Number(envelope.stage)','LEGITIMATE_CONDITIONAL_ADMISSION_ORACLE',['SATISFIED']],
 ['deferred-closed-producer-contract-omitted','prompt-engine.js',"...(op?.deferredSubjectFamily?{deferredExecutionEvidenceContract:schema.DEFERRED_EXECUTION_EVIDENCE}:{}),",'', 'DEFERRED_PUBLISHED_VOCABULARY_ORACLE',['SATISFIED']],
 ['deferred-producer-rejection-feedback-escapes','response-ingestion.js',"if(!['INVALID_DEFERRED_EXECUTION_RECEIPT','STALE_DEFERRED_EXECUTION_BINDING','INVALID_DEFERRED_DEFINITION_COMPATIBILITY','INVALID_TEST_IR_BINDING','INVALID_EXPECTED_VARIANCE_BINDING'].includes(error?.code))throw error;",'throw error;', 'DEFERRED_TYPED_PRODUCER_FAILURE_ORACLE',['INVALID_REPORT']],
 ['deferred-failed-plan-retains-allocations','response-ingestion.js','next.projectData.idCounters=planningIdentities.idCounters;next.projectData.allocationReceipts=planningIdentities.allocationReceipts;','void planningIdentities;', 'DEFERRED_FAILED_PLAN_IDENTITY_ROLLBACK_ORACLE',['INVALID_REPORT']],
 ['deferred-current-observation-identity-omitted','workflow-engine.js',"if(collection==='regressionExecutions')return project?globalThis.closedLoopWorkflowEngine.deferredReceiptObservationIdentity(project,record,evidence):null;","if(collection==='regressionExecutions')return null;", 'DEFERRED_RECEIPT_TARGET_IDENTITY_ORACLE',['SATISFIED']]
]){
 const original=fs.readFileSync(file,'utf8');assert.equal(original.split(before).length-1,1,'DEFERRED_RETURNED_FAULT_ANCHOR_ORACLE: '+name);let caught;
 try{await legitimateDeferredReturnedJourney(generatedDeferredPrefix.prefix,{sourceOverrides:{[file]:original.replace(before,after)},caseIds});}catch(error){caught=error;}
 assert(caught?.message.includes(oracle),'Fault was not caught by its intended observable invariant: '+name+' '+caught?.message);faults.push({name,oracle,detected:true,boundary:'actual issued package/staged response/returned bytes/production admission or acceptance'});assert.equal(fs.readFileSync(file,'utf8'),original);
}
{
 const file='workflow-engine.js',original=fs.readFileSync(file,'utf8'),anchor='function normalizeDeferredReceipt(p,stage,operation,record,evidence,{binding:expected,receivedAt}={}){';assert.equal(original.split(anchor).length-1,1);
 const mutation=original.replace(anchor,anchor+"throw Object.assign(new Error('Injected internal normalization bug.'),{code:'INJECTED_INTERNAL_NORMALIZATION_FAULT'});");
 const control=await legitimateDeferredReturnedJourney(generatedDeferredPrefix.prefix,{sourceOverrides:{[file]:mutation},caseIds:['SATISFIED'],expectedInternalFailure:true});assert.equal(control.case,'LEGITIMATE_DEFERRED_UNEXPECTED_INTERNAL_ERROR_PROPAGATION','DEFERRED_INTERNAL_ERROR_REPORT_IDENTITY_ORACLE');assert.equal(control.results.length,1);assert.equal(control.results[0].case,'UNEXPECTED_INTERNAL_ERROR_PROPAGATES');results.push(control);faults.push({name:'deferred-unexpected-internal-error-stays-an-error',oracle:'DEFERRED_UNEXPECTED_INTERNAL_ERROR_ORACLE',detected:true,rawRecoveryVerified:true});assert.equal(fs.readFileSync(file,'utf8'),original);
}

// A stale or arbitrary generation must not pass the actual UI freshness owner.
{
 const file='app-core.js',original=fs.readFileSync(file,'utf8'),anchor='record.promptEngineVersion===currentPromptEngineVersion(record.stage,record.operation)';assert.equal(original.split(anchor).length-1,1);let caught;
 try{await verifyLegitimateDeferredCachedPackages(generatedDeferredPrefix.prefix,{appSourceOverride:original.replace(anchor,'true')});}catch(error){caught=error;}
 assert(caught?.message.includes('DEFERRED_CACHE_EXACT_VERSION_ORACLE'),'Fault was not caught by its intended invariant: deferred-cache-arbitrary-version '+caught?.message);faults.push({name:'deferred-cache-arbitrary-version',oracle:'DEFERRED_CACHE_EXACT_VERSION_ORACLE',detected:true});assert.equal(fs.readFileSync(file,'utf8'),original);
}

faults.push(...await evidenceChainFrontierFaults());
});
fs.writeFileSync(deferredChainOutput,JSON.stringify({chain:'prefix',phases:deferredPhaseTimings.map(row=>row.name),results,faults,definitionCompatibilityCohort}));process.exit(0);
}
assert.equal(fs.readFileSync('workflow-schema.js','utf8'),source);scalarCases(r);conditions(r);
console.log(JSON.stringify({dueStageTiming:'PASS',results,faults,sourceRestored:true,deferredDefinitionCompatibilityAdmission:definitionCompatibilityCohort.passed,verificationObservations:[{checkId:'DEFERRED-DEFINITION-COMPATIBILITY-ADMISSION',passed:definitionCompatibilityCohort.passed,boundary:definitionCompatibilityCohort.boundary,expected:definitionCompatibilityCohort.expected,observed:definitionCompatibilityCohort.observed,detail:definitionCompatibilityCohort}]}));
