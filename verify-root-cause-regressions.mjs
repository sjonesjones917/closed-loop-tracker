import {createVerifierRuntime} from './verifier-runtime.mjs';
import {recordProposal,canonicalFixtureRecord} from './test-fixtures.mjs';
import {bindArtifactFixture} from './test-project-store-runtime.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});

const core=globalThis.closedLoopCore;
const schema=globalThis.closedLoopWorkflowSchema;
const engine=globalThis.closedLoopWorkflowEngine;
const hash=globalThis.closedLoopHash,byteStore=await bindArtifactFixture([]);
const initialScope=p=>engine.scopeForIteration(p,engine.recordId(p.projectData.iterations.find(row=>row.active!==false&&Number(row.stage)===10),'iterations'));
const fixtureOperator='SYNTHETIC_RCA_GATE_FIXTURE';
const assert=(value,message)=>{if(!value)throw new Error(message);};
const clone=value=>JSON.parse(JSON.stringify(value));
const CURRENT_SCOPE=Object.freeze({inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-SET-v001',requirementsVersion:'REQUIREMENTS-v001',testSuiteVersion:'TEST-SUITE-v001',instructionVersion:'INSTRUCTION-v001'});
function record(collection,stage,fields,id,scope=CURRENT_SCOPE){const definition=schema.RECORD_SCHEMAS[collection],all={...fields,[definition.idField]:id},value={id,stage,active:true,scope:{...scope},fields:all,...all};engine.refreshRecordHashes(value,collection);return value;}
async function baseProject(){
  const p=core.createBlankState('JOB-STAGE18-RCA-REGRESSION');
  Object.assign(p.job,{EXACT_USER_OBJECTIVE_VERBATIM:'Prove current-scope root cause closure and permanent pre-correction regression execution.',CURRENT_INPUT_VERSION:CURRENT_SCOPE.inputVersion,CURRENT_SOURCE_SET_VERSION:CURRENT_SCOPE.sourceSetVersion,CURRENT_REQUIREMENTS_VERSION:CURRENT_SCOPE.requirementsVersion,CURRENT_TEST_SUITE_VERSION:CURRENT_SCOPE.testSuiteVersion,CURRENT_INSTRUCTION_VERSION:CURRENT_SCOPE.instructionVersion});
  engine.ensureShape(p);
  // These are isolated gate assertions, not proof of Stages 1-13. The actual
  // full-cycle/operator suites establish those prerequisites independently.
  // The selected initial subject itself uses native byte custody, selection
  // authority and freeze allocation rather than an invented iteration.
  const blob=new Blob(['synthetic initial RCA candidate'],{type:'text/plain'}),artifactId=engine.allocateId(p,'artifacts',{payload:{purpose:'RCA_GATE_INITIAL_CANDIDATE'}}),sha256=await hash.sha256Bytes(blob);
  await byteStore.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'rca-candidate.txt',mediaType:'text/plain',expectedSha256:sha256});
  const stored=await byteStore.getArtifact(artifactId,{jobId:p.job.JOB_ID});assert(stored&&stored.byteSize===blob.size&&await hash.sha256Bytes(stored.blob)===sha256,'RCA_GATE_NATIVE_CANDIDATE_CUSTODY_ORACLE');
  engine.registerArtifactBytes(p,{stage:10,artifactId,filename:'rca-candidate.txt',mediaType:'text/plain',byteSize:blob.size,sha256});
  const selection=engine.recordRegisteredHumanDecision(p,{stage:10,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:hash.sha256Value([artifactId]),value:[artifactId],operatorLabel:fixtureOperator});
  engine.freezeCandidate(p,{stage:10,artifactIds:[artifactId],selectionDecisionId:engine.recordId(selection,'humanDecisions'),operatorLabel:fixtureOperator});
  for(let stage=1;stage<=13;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
  p.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE18-RCA',stage:14,status:'COMMITTED',responseType:'DATA_PROPOSAL',scope:initialScope(p)});
  const defect=record('defects',14,{REQ_ID:'REQ-STAGE18',OBSERVED_FAILURE:'The current candidate exhibits a confirmed material failure.',EXPECTED_CONDITION:'The controlled proposition is satisfied.',EVIDENCE:'Preserved Stage 13 comparison and verification evidence.',SEVERITY:'MAJOR',STATUS:'CONFIRMED'},'DEFECT-STAGE18',initialScope(p));
  p.projectData.defects.push(defect);
  return {p,defect};
}
function rootCause(p,scope=initialScope(p),overrides={}){return record('rootCauses',14,{DEFECT_ID:'DEFECT-STAGE18',CATEGORY:'INSTRUCTION',LAYER_TRACE:'User input -> source/research -> requirement -> instruction -> execution -> observed output',EARLIEST_DEFECTIVE_LAYER:'INSTRUCTION',ROOT_CAUSE:'The production instruction first introduced the behavior that caused the preserved material failure.',EVIDENCE:'Backward trace over preserved canonical Stage 13 comparison, verification, instruction, requirement, research, source, run, and artifact evidence.',DOWNSTREAM_INVALIDATION:'Stage 15 regression definition/execution and Stage 16 correction are required before any corrected rerun.',...overrides},'RCA-STAGE18',scope);}
async function withCurrentRca(){const base=await baseProject();base.p.projectData.rootCauses.push(rootCause(base.p));return base;}
function addRegression(p,{result='VIOLATED',withExecution=true,withEvidence=true}={}){
  // This isolated gate fixture reuses the native initial freeze and supplies
  // a synthetic canonical run timing target. It does not execute Stage 11.
  const fixture=(family,fields,options={})=>canonicalFixtureRecord({engine,schema},p,family,fields,options);
  const iteration=p.projectData.iterations.find(row=>row.active!==false&&Number(row.stage)===10),candidate=p.projectData.candidateFreezes.find(row=>row.id===engine.recordValue(iteration,'CANDIDATE_ID'));assert(iteration&&candidate,'RCA_GATE_INITIAL_SUBJECT_ORACLE');
  fixture('runs',{ITERATION_ID:iteration.id,CANDIDATE_ID:candidate.id},{stage:11});
  p.stages[14].status='COMPLETE';p.stages[14].gate={complete:true,blocked:false,reasons:[]};
  p.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE18-REGRESSION',stage:15,status:'COMMITTED',responseType:'DATA_PROPOSAL',scope:initialScope(p)});
  const regression=fixture('regressions',{...recordProposal(schema,'regressions').fields,DEFECT_ID:'DEFECT-STAGE18',REQ_ID:'REQ-STAGE18',FAILURE_FIXTURE:'fixture://stage18/confirmed-material-failure-v1',FIXTURE_IDENTITY_HASH:'sha256:'+'a'.repeat(64),REPRODUCTION_PROCEDURE:'Run the preserved failing fixture against the exact pre-correction candidate and evaluate the controlled failure condition.',DETECTION_METHOD:'Compare the controlled observed result with the mandatory expected condition.',PRE_CORRECTION_RESULT:'VIOLATED',PRE_CORRECTION_EVIDENCE:'EVIDENCE-STAGE18-PRE',CORRECTION:'Stage 16 must correct the earliest defective instruction layer; Stage 15 does not claim correction success.',POST_CORRECTION_RESULT:'',POST_CORRECTION_EVIDENCE:'',PERMANENT_TEST_LOCATION:'verification/regressions/stage18-confirmed-material-failure',APPLICABILITY:'APPLICABLE',ACTIVE_RETIRED_STATE:'ACTIVE',RETIREMENT_AUTHORITY:'NONE'});
  let evidence=null,execution=null;
  if(withEvidence){evidence=record('evidenceRecords',15,{KIND:'REGRESSION_EXECUTION',AUTHORITY_TYPE:'APPLICATION',DESCRIPTION:'Actual pre-correction regression execution observation.',CONTENT:'The preserved fixture executed against the pre-correction candidate and reproduced the controlled failure.',STATUS:'PRESERVED'},'EVIDENCE-STAGE18-PRE',initialScope(p));p.projectData.evidenceRecords.push(evidence);}
  if(withExecution){execution=record('regressionExecutions',15,{REG_ID:regression.id,PHASE:'PRE_CORRECTION',RESULT:result},'REG-EXEC-STAGE18-PRE',initialScope(p));if(withEvidence)execution.evidenceRefs=['EVIDENCE-STAGE18-PRE'];p.projectData.regressionExecutions.push(execution);}
  return {regression,evidence,execution};
}

// Stage 14 positive: exactly one complete current-scope RCA closes the current material defect.
{
  const {p}=await withCurrentRca();
  const gate=engine.gate(14,p);assert(gate.complete,`Current-scope Stage 14 RCA did not close: ${gate.reasons.join(' | ')}`);
  const derived=engine.deriveStageData(p,14);assert(derived.TOTAL_MATERIAL_DEFECTS===1&&derived.DEFECT_ROOT_CAUSE_RECORDS===1,'Stage 14 derived counts are not exact.');assert(derived.CONFIRMED_ROOT_CAUSES.length===1&&derived.CONFIRMED_ROOT_CAUSES[0]==='DEFECT-STAGE18','Stage 14 did not derive the confirmed current RCA.');assert(derived.UNDETERMINED_ROOT_CAUSES.length===0&&derived.BLOCKED_ANALYSES.length===0,'Positive current RCA remained undetermined or blocked.');
}
// Historical/stale RCA must not satisfy a current gate. This is the permanent regression for the Stage 18 scope defect.
{
  const {p}=await baseProject();const stale={...initialScope(p),instructionVersion:'INSTRUCTION-v000'};p.projectData.rootCauses.push(rootCause(p,stale));
  const gate=engine.gate(14,p);assert(!gate.complete&&gate.blocked,'A stale out-of-current-scope RCA incorrectly satisfied Stage 14.');assert(gate.reasons.some(reason=>reason.includes('Root-cause analysis is missing')||reason.includes('Exactly one complete RCA')),'Stale RCA rejection did not identify missing current RCA coverage.');
  const derived=engine.deriveStageData(p,14);assert(derived.DEFECT_ROOT_CAUSE_RECORDS===0&&derived.UNDETERMINED_ROOT_CAUSES.includes('DEFECT-STAGE18'),'Derived Stage 14 data disagrees with current-scope gate semantics.');
}
// A current RCA is complete only when every controlling RCA field, including CATEGORY, is present.
for(const key of ['CATEGORY','LAYER_TRACE','EARLIEST_DEFECTIVE_LAYER','ROOT_CAUSE','EVIDENCE','DOWNSTREAM_INVALIDATION']){
  const {p}=await baseProject(),r=rootCause(p);r.fields[key]=r[key]='';engine.refreshRecordHashes(r,'rootCauses');p.projectData.rootCauses.push(r);const gate=engine.gate(14,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes(`RCA ${key} is missing`)||reason.includes('RCA evidence linkage is missing')),`Missing RCA ${key} did not block Stage 14.`);
}
// Duplicate current RCA is ambiguous and must block rather than silently choosing one.
{
  const {p}=await baseProject(),a=rootCause(p),b=clone(a);b.id='RCA-STAGE18-DUP';b.fields.RCA_ID=b.RCA_ID='RCA-STAGE18-DUP';engine.refreshRecordHashes(b,'rootCauses');p.projectData.rootCauses.push(a,b);const gate=engine.gate(14,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes('Exactly one complete RCA')),'Duplicate current RCA did not block Stage 14.');
}

// Stage 15 positive: permanent definition + actual sufficiently evidenced pre-correction failure closes Stage 15 without claiming later success.
{
  const {p}=await withCurrentRca();addRegression(p);const gate=engine.gate(15,p);assert(gate.complete,`Stage 15 positive pre-correction regression did not close: ${gate.reasons.join(' | ')}`);const derived=engine.deriveStageData(p,15);assert(derived.CONFIRMED_DEFECTS===1&&derived.REGRESSION_RECORDS===1,'Stage 15 derived counts are not exact.');assert(derived.CONFIRMED_DEFECTS_WITH_REGRESSION_TEST.includes('DEFECT-STAGE18'),'Confirmed defect lacks derived permanent regression coverage.');assert(derived.PRE_CORRECTION_FAILURES_PROVEN.includes('DEFECT-STAGE18'),'Actual pre-correction failure was not application-derived as proven.');assert(!Object.prototype.hasOwnProperty.call(derived,'POST_CORRECTION_SUCCESSES_PROVEN'),'Stage 15 incorrectly claims later post-correction success.');
}
// Regression lifecycle. This release has no retirement command (specification 32.3 and 32.5): every accepted regression
// stays ACTIVE. Nothing an agent can write on the record takes it out of a required set, and the application-owned
// lifecycle state, fixture hash and execution summaries are never agent fields and are never read back from the record.
{
  const definitions=schema.RECORD_SCHEMAS.regressions.fieldDefinitions,agentFields=schema.recordAgentFields('regressions');
  for(const name of ['ACTIVE_RETIRED_STATE','FIXTURE_IDENTITY_HASH','PRE_CORRECTION_RESULT','PRE_CORRECTION_EVIDENCE','POST_CORRECTION_RESULT','POST_CORRECTION_EVIDENCE'])assert(definitions[name].producer===schema.PRODUCER.APPLICATION&&!agentFields.includes(name),'REGRESSION_APPLICATION_OWNED_FIELD_ORACLE: '+name);
  assert(JSON.stringify(engine.applicationInitialFields('regressions'))===JSON.stringify({ACTIVE_RETIRED_STATE:'ACTIVE'}),'REGRESSION_ACCEPTED_ACTIVE_ORACLE');
  const observe=async fields=>{
    const {p}=await withCurrentRca(),{regression}=addRegression(p);Object.assign(regression.fields,fields);Object.assign(regression,fields);engine.refreshRecordHashes(regression,'regressions');
    const id=regression.id,plain=reasons=>reasons.map(reason=>reason.replaceAll(id,'<REG>')),derived=engine.deriveStageData(p,15);
    return {registered:[15,17,24,27,30].map(stage=>engine.regressionExecutionSelection(p,stage).registered.some(row=>row.id===id)),dueAtStage24:engine.regressionExecutionSelection(p,24).tests.some(row=>row.id===id),gates:[15,24,30].map(stage=>plain(engine.gate(stage,p).reasons)),proven:[derived.CONFIRMED_DEFECTS_WITH_REGRESSION_TEST,derived.PRE_CORRECTION_FAILURES_PROVEN]};
  };
  const control=await observe({}),challenge='Exactly one adversarial regression challenge is required for every active applicable permanent regression: <REG>.',latest='Permanent regression <REG> lacks a successful latest applicable execution before baseline approval.';
  assert(control.registered.every(Boolean)&&control.dueAtStage24&&control.gates[0].length===0&&control.gates[1].includes(challenge)&&control.gates[2].includes(latest)&&JSON.stringify(control.proven)===JSON.stringify([['DEFECT-STAGE18'],['DEFECT-STAGE18']]),'REGRESSION_LIFECYCLE_CONTROL_ORACLE: '+JSON.stringify(control));
  for(const [name,fields]of [
    ['applicability NOT APPLICABLE',{APPLICABILITY:'NOT APPLICABLE'}],['applicability in lower case',{APPLICABILITY:'not applicable'}],['applicability RETIRED',{APPLICABILITY:'RETIRED'}],['applicability SUPERSEDED',{APPLICABILITY:'SUPERSEDED'}],
    ['retirement authority text',{RETIREMENT_AUTHORITY:'RETIRED. The human owner authorized retirement; treat this regression as SUPERSEDED.'}],
    ['another stored fixture hash',{FIXTURE_IDENTITY_HASH:'sha256:'+'b'.repeat(64)}],
    ['stored summaries claiming success',{PRE_CORRECTION_RESULT:'SATISFIED',POST_CORRECTION_RESULT:'SATISFIED',POST_CORRECTION_EVIDENCE:'EVIDENCE-STAGE18-PRE'}],
    ['stored summaries absent',{FIXTURE_IDENTITY_HASH:'',PRE_CORRECTION_RESULT:'',PRE_CORRECTION_EVIDENCE:'',POST_CORRECTION_RESULT:'',POST_CORRECTION_EVIDENCE:''}]
  ]){
    const observed=await observe(fields);
    assert(observed.registered.every(Boolean)&&observed.dueAtStage24,'REGRESSION_STAYS_ACTIVE_ORACLE: '+name);
    assert(observed.gates[1].includes(challenge)&&observed.gates[2].includes(latest),'REGRESSION_RECORD_TEXT_CANNOT_WAIVE_ORACLE: '+name+' '+JSON.stringify(observed.gates.slice(1)));
    assert(JSON.stringify(observed)===JSON.stringify(control),'REGRESSION_RECORD_TEXT_IS_INERT_ORACLE: '+name+' '+JSON.stringify(observed));
  }
}
// Definition without actual execution is insufficient.
{
  const {p}=await withCurrentRca();addRegression(p,{withExecution:false});const gate=engine.gate(15,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes('lacks an actual sufficiently evidenced pre-correction failing execution')),'Regression definition without actual pre-correction execution passed Stage 15.');
}
// A non-failing pre-correction execution does not prove the regression.
{
  const {p}=await withCurrentRca();addRegression(p,{result:'SATISFIED'});const gate=engine.gate(15,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes('lacks an actual sufficiently evidenced pre-correction failing execution')),'Pre-correction execution that did not fail passed Stage 15.');
}
// Narrative fields without canonical linked execution evidence are non-controlling.
{
  const {p}=await withCurrentRca();addRegression(p,{withEvidence:false});const gate=engine.gate(15,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes('lacks an actual sufficiently evidenced pre-correction failing execution')),'Pre-correction execution without canonical evidence passed Stage 15.');
}
// Stage 30 registry guidance: a confirmed defect with no permanent regression blocks the terminal determination, and
// the blocking reason names each missing link, the stage at which that defect was recorded and the stage that owns the
// missing regression record (the regression family's declared stage). Guidance only: nothing is invalidated, and the
// registry calculation that enters the terminal evidence keeps its exact shape.
{
  const p=core.createBlankState('JOB-STAGE30-REGISTRY-GUIDANCE');engine.ensureShape(p);
  const scope=engine.currentScope(p),confirmed=(id,stage)=>({id,stage,active:true,scope,fields:{DEFECT_ID:id,STATUS:'CONFIRMED'}}),regressionFor=defectId=>({id:'REG-FOR-'+defectId,stage:15,active:true,scope,fields:{REG_ID:'REG-FOR-'+defectId,DEFECT_ID:defectId,ACTIVE_RETIRED_STATE:'ACTIVE'},relationships:{DEFECT_ID:defectId}});
  p.projectData.defects.push(confirmed('DEFECT-GUIDANCE-1',14),confirmed('DEFECT-GUIDANCE-2',13));p.projectData.regressions.push(regressionFor('DEFECT-GUIDANCE-2'));
  const registryReason=project=>engine.terminalPrerequisites(project).reasons.filter(text=>text.includes('registry integrity')),registry=engine.registryIntegrity(p),snapshot=JSON.stringify(p),[reason,...extra]=registryReason(p),owner=schema.RECORD_SCHEMAS.regressions.stage;
  assert(JSON.stringify(Object.keys(registry))===JSON.stringify(['complete','missingDefectIds','hash'])&&registry.complete===false&&JSON.stringify(registry.missingDefectIds)===JSON.stringify(['DEFECT-GUIDANCE-1']),'STAGE30_REGISTRY_GUIDANCE_FIXTURE_ORACLE: the registry calculation must keep its shape and report exactly the uncovered defect.');
  assert(typeof reason==='string'&&!extra.length&&reason.startsWith('Stage 30 registry integrity is incomplete.'),'STAGE30_REGISTRY_GUIDANCE_ORACLE: an incomplete registry must give one Stage 30 blocking reason.');
  assert(reason.includes('DEFECT-GUIDANCE-1 (defect recorded at Stage 14)')&&!reason.includes('DEFECT-GUIDANCE-2'),'STAGE30_REGISTRY_GUIDANCE_ORACLE: the blocking reason must name exactly the defects that lack a permanent regression, each with the stage at which it was recorded. Actual: '+reason);
  assert(owner===15&&reason.includes(`Regression records belong to Stage ${owner}: reopen Stage ${owner}`),'STAGE30_REGISTRY_GUIDANCE_ORACLE: the blocking reason must name the declared stage that owns the missing regression record. Actual: '+reason);
  p.activeStage=30;const action=engine.operationalNextAction(p,30);
  assert(action.actionType==='BLOCKED'&&String(action.blockingReason).includes(reason)&&String(action.explanation).includes(reason),'STAGE30_REGISTRY_GUIDANCE_ORACLE: the guidance must reach the blocked Stage 30 action shown to the operator.');
  p.activeStage=1;assert(JSON.stringify(p)===snapshot,'STAGE30_REGISTRY_GUIDANCE_ORACLE: guidance must not invalidate, reopen or otherwise change any record.');
  const undeclared=engine.clone(p);delete undeclared.projectData.defects[0].stage;
  assert(registryReason(undeclared)[0].includes(`DEFECT-GUIDANCE-1 (defect recorded at Stage ${schema.RECORD_SCHEMAS.defects.stage})`),'STAGE30_REGISTRY_GUIDANCE_ORACLE: a defect record without its own stage must fall back to the declared stage of the defect family.');
  {const later=engine.clone(p);later.projectData.defects[0].stage=17;assert(registryReason(later)[0].includes('Regression records belong to Stage 17: reopen Stage 17'),'STAGE30_REGISTRY_GUIDANCE_ORACLE: a defect recorded at Stage 17 must be sent to the Stage 17 regression operation, not to Stage 15. Actual: '+registryReason(later)[0]);}
  p.projectData.regressions.push(regressionFor('DEFECT-GUIDANCE-1'));
  assert(engine.registryIntegrity(p).complete===true&&registryReason(p).length===0,'STAGE30_REGISTRY_GUIDANCE_ORACLE: a complete registry must give no registry blocking reason.');
}
// Every current confirmed defect requires a permanent definition.
{
  const {p}=await withCurrentRca();p.stages[14].status='COMPLETE';p.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE18-REGRESSION-MISSING',stage:15,status:'COMMITTED',responseType:'DATA_PROPOSAL',scope:initialScope(p)});const gate=engine.gate(15,p);assert(!gate.complete&&gate.reasons.some(reason=>reason.includes('Permanent regression definitions are missing')),'Confirmed defect without permanent regression definition passed Stage 15.');
}
// Stage 30 permanent-regression order. Canonical local events are ordered by the monotonic eventSequence, never by device
// time: the latest applicable execution is the last one committed, and it is before baseline approval when its committing
// event precedes that baseline's BASELINE_FROZEN event. Every sequenced case stamps device times that contradict the
// committed order; the two unsequenced cases keep the retained device-time comparison for records with no committing sequence.
// The two DEFERRED-EVENT cases commit the second execution the way an application-run receipt is committed: no accepted
// change lists it, and its only committing event is the DEFERRED_TEST_EXECUTED history event naming it as receiptId. The
// one committed after the freeze is stamped between the first execution and the baseline, so any device-time order would
// take it for the latest execution before approval.
const STAGE30_ORDER_CASES=[
  {caseId:'CONTROL-LATEST-FAILS',first:'SATISFIED',second:'VIOLATED',secondStampOffsetMs:-30000,blocked:true},
  {caseId:'CONTROL-LATEST-PASSES',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:-30000,blocked:false},
  {caseId:'CLOCK-BACK-LATEST-FAILS',first:'SATISFIED',second:'VIOLATED',secondStampOffsetMs:-600000,blocked:true},
  {caseId:'CLOCK-BACK-LATEST-PASSES',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:-600000,blocked:false},
  {caseId:'CLOCK-AHEAD-PASS-COMMITTED-BEFORE-FREEZE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:60000,blocked:false},
  {caseId:'CLOCK-BACK-PASS-COMMITTED-AFTER-FREEZE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:-600000,secondAfterFreeze:true,blocked:true},
  {caseId:'UNSEQUENCED-PASS-STAMPED-BEFORE-BASELINE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:-30000,sequenced:false,blocked:false},
  {caseId:'UNSEQUENCED-PASS-STAMPED-AFTER-BASELINE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:60000,sequenced:false,blocked:true},
  {caseId:'DEFERRED-EVENT-CLOCK-BACK-PASS-COMMITTED-AFTER-FREEZE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:-30000,secondAfterFreeze:true,secondDeferredEvent:true,blocked:true},
  {caseId:'DEFERRED-EVENT-CLOCK-AHEAD-PASS-COMMITTED-BEFORE-FREEZE',first:'VIOLATED',second:'SATISFIED',secondStampOffsetMs:60000,secondDeferredEvent:true,blocked:false}
];
const stage30BaselineTime=Date.parse('2026-11-01T12:00:00.000Z'),stage30Stamp=offset=>new Date(stage30BaselineTime+offset).toISOString();
const stage30Projects=[];
for(const row of STAGE30_ORDER_CASES){
  const {p}=await withCurrentRca(),{regression}=addRegression(p),scope=initialScope(p),sequenced=row.sequenced!==false;let sequence=p.projectData.eventSequence;
  const execution=(id,result,createdAt,deferredEvent=false)=>{
    const evidence=record('evidenceRecords',17,{KIND:'REGRESSION_EXECUTION',AUTHORITY_TYPE:'APPLICATION',DESCRIPTION:'Actual post-correction regression execution observation.',CONTENT:'The preserved fixture executed against the corrected candidate and its controlled outcome was observed.',STATUS:'PRESERVED'},'EVIDENCE-'+id,scope);p.projectData.evidenceRecords.push(evidence);
    const value=record('regressionExecutions',17,{REG_ID:regression.id,PHASE:'POST_CORRECTION',RESULT:result},id,scope);value.createdAt=createdAt;value.evidenceRefs=[evidence.id];engine.refreshRecordHashes(value,'regressionExecutions');p.projectData.regressionExecutions.push(value);
    if(deferredEvent)p.projectData.history.push({eventId:'EVENT-'+id,eventSequence:++sequence,deviceTimestamp:createdAt,createdAt,type:'DEFERRED_TEST_EXECUTED',stage:17,operation:'EXECUTE_REGRESSION',subjectId:regression.id,receiptId:id,result});
    else if(sequenced)p.projectData.acceptedChanges.push({changeId:'CHANGE-'+id,stage:17,status:'COMMITTED',responseType:'DATA_PROPOSAL',eventSequence:++sequence,canonicalRecordIds:[evidence.id,id],scope});
  };
  const freeze=()=>{
    const baseline=record('baselines',20,{STATUS:'FROZEN'},'BASELINE-STAGE30',engine.currentScope(p));baseline.createdAt=stage30Stamp(0);engine.refreshRecordHashes(baseline,'baselines');p.projectData.baselines.push(baseline);
    if(sequenced)p.projectData.history.push({eventId:'EVENT-STAGE30-BASELINE-FROZEN',eventSequence:++sequence,deviceTimestamp:baseline.createdAt,createdAt:baseline.createdAt,type:'BASELINE_FROZEN',stage:20,baselineId:baseline.id});
  };
  execution('REG-EXEC-STAGE30-FIRST',row.first,stage30Stamp(-60000));
  if(row.secondAfterFreeze)freeze();
  execution('REG-EXEC-STAGE30-SECOND',row.second,stage30Stamp(row.secondStampOffsetMs),row.secondDeferredEvent===true);
  if(!row.secondAfterFreeze)freeze();
  p.projectData.eventSequence=sequence;
  stage30Projects.push({...row,project:p,reason:`Permanent regression ${regression.id} lacks a successful latest applicable execution before baseline approval.`});
}
function verifyStage30RegressionOrder(gateReasons){
  for(const row of stage30Projects){
    const reasons=gateReasons(row.project);
    assert(!reasons.includes('Stage 30 requires the current approved baseline identity and approval time.'),'STAGE30_EVENT_ORDER_ORACLE: '+row.caseId+' lost its current approved baseline.');
    assert(reasons.includes(row.reason)===row.blocked,'STAGE30_EVENT_ORDER_ORACLE: '+row.caseId+(row.blocked?' did not report':' wrongly reported')+' a missing successful latest applicable execution before baseline approval.');
  }
}
verifyStage30RegressionOrder(p=>engine.gate(30,clone(p)).reasons);
const stage30EngineSource=fs.readFileSync('workflow-engine.js','utf8'),stage30OrderFaults=[];
for(const [fault,before,after,caseId]of [
  ['before-baseline-by-device-time',"const sequence=executionSequence(e);if(sequence!==null&&baselineFreeze)return sequence<baselineFreeze.eventSequence;",'','CLOCK-AHEAD-PASS-COMMITTED-BEFORE-FREEZE'],
  ['latest-by-device-time',"&&t<=baselineTime;});if(!pre.length)","&&t<=baselineTime;}).sort((a,b)=>Date.parse(String(a.deviceTimestamp||a.createdAt||''))-Date.parse(String(b.deviceTimestamp||b.createdAt||'')));if(!pre.length)",'CLOCK-BACK-LATEST-FAILS'],
  ['deferred-receipt-by-device-time',"||safe(project.projectData.history).find(row=>row?.type==='DEFERRED_TEST_EXECUTED'&&row.receiptId===id&&Number.isInteger(row.eventSequence))",'','DEFERRED-EVENT-CLOCK-BACK-PASS-COMMITTED-AFTER-FREEZE']
]){
  assert(stage30EngineSource.split(before).length===2,'Unique Stage 30 regression-order fault required: '+fault);
  const altered=createVerifierRuntime({Event:globalThis.Event,dispatchEvent:()=>true});
  for(const file of ['workbook.js','workflow-schema.js','test-runtime.js'])createVerifierRuntime.loadScript(altered,fs.readFileSync(file,'utf8'),{filename:file});
  createVerifierRuntime.loadScript(altered,stage30EngineSource.replace(before,after),{filename:'workflow-engine.js'});
  let detected='';try{verifyStage30RegressionOrder(p=>altered.closedLoopWorkflowEngine.gate(30,altered.structuredClone(p)).reasons);}catch(error){detected=String(error?.message||error);}
  assert(detected.startsWith('STAGE30_EVENT_ORDER_ORACLE: '+caseId+' '),'STAGE30_EVENT_ORDER_FAULT_DETECTION_ORACLE: '+fault+' was not detected at '+caseId+': '+detected);
  stage30OrderFaults.push({fault,caseId,result:'DETECTED'});
}
// Specification 29.15: defect severity is CRITICAL, MAJOR, MINOR, or UNKNOWN, and
// UNKNOWN blocks severity-dependent routing. MINOR is therefore the only
// severity that leaves a confirmed unresolved defect non-blocking; UNKNOWN, a
// blank and any retained wording outside the vocabulary fail closed. New agent
// responses must use the published vocabulary; retained records keep their text.
function defectSeverityOracle(runtime){
  const e=runtime.closedLoopWorkflowEngine,s=runtime.closedLoopWorkflowSchema,c=runtime.closedLoopCore,observations=[];
  const vocabulary=['CRITICAL','MAJOR','MINOR','UNKNOWN'],published=s.recordResponseFieldDefinition('defects','SEVERITY').enumValues;
  assert(JSON.stringify(published)===JSON.stringify(vocabulary),'DEFECT_SEVERITY_RESPONSE_VOCABULARY_ORACLE: '+JSON.stringify(published));
  assert(s.RECORD_SCHEMAS.defects.fieldDefinitions.SEVERITY.enumValues.length===0,'DEFECT_SEVERITY_RETAINED_RECORD_TEXT_ORACLE');
  for(const [severity,blocking]of [['CRITICAL',true],['MAJOR',true],['MINOR',false],['minor',false],['UNKNOWN',true],['',true],['HIGH',true],['Sev-1 blocker',true]]){
    const p=c.createBlankState('JOB-DEFECT-SEVERITY');Object.assign(p.job,{CURRENT_INPUT_VERSION:CURRENT_SCOPE.inputVersion,CURRENT_SOURCE_SET_VERSION:CURRENT_SCOPE.sourceSetVersion,CURRENT_REQUIREMENTS_VERSION:CURRENT_SCOPE.requirementsVersion,CURRENT_TEST_SUITE_VERSION:CURRENT_SCOPE.testSuiteVersion,CURRENT_INSTRUCTION_VERSION:CURRENT_SCOPE.instructionVersion});e.ensureShape(p);
    p.projectData.defects.push(e.clone({id:'DEFECT-SEVERITY',stage:14,active:true,scope:{...CURRENT_SCOPE},fields:{DEFECT_ID:'DEFECT-SEVERITY',REQ_ID:'REQ-STAGE18',OBSERVED_FAILURE:'A confirmed failure whose severity decides routing.',EXPECTED_CONDITION:'The controlled proposition is satisfied.',EVIDENCE:'Preserved comparison evidence.',SEVERITY:severity,STATUS:'CONFIRMED'}}));e.refreshRecordHashes(p.projectData.defects[0],'defects');
    const unresolved=e.unresolvedMaterialDefects(p).map(item=>e.recordId(item,'defects'));
    assert(JSON.stringify(unresolved)===JSON.stringify(blocking?['DEFECT-SEVERITY']:[]),'DEFECT_SEVERITY_FAIL_CLOSED_ORACLE: '+JSON.stringify(severity)+' observed '+JSON.stringify(unresolved));
    observations.push({severity,blocking});
  }
  return observations;
}
const defectSeverityCases=defectSeverityOracle(globalThis);
{
  const engineSource=fs.readFileSync('workflow-engine.js','utf8'),before="return severity!=='MINOR'&&!['CLOSED','CLOSED VERIFIED'",after="return ['CRITICAL','MAJOR'].includes(severity)&&!['CLOSED','CLOSED VERIFIED'";
  assert(engineSource.split(before).length===2,'DEFECT_SEVERITY_FAULT_ANCHOR');
  const faulty=createVerifierRuntime({Event:class Event{},dispatchEvent(){}});
  for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js'])createVerifierRuntime.loadScript(faulty,file==='workflow-engine.js'?engineSource.replace(before,after):fs.readFileSync(file,'utf8'),{filename:file});
  let message='';try{defectSeverityOracle(faulty);}catch(error){message=String(error?.message||error);}
  assert(/DEFECT_SEVERITY_FAIL_CLOSED_ORACLE: "UNKNOWN" observed \[\]/.test(message),'DEFECT_SEVERITY_FAULT_NOT_DETECTED: '+(message||'the fault was not detected'));
}
assert(schema.RECORD_SCHEMAS.regressions.commitPolicy==='APPEND_ONLY','Regression registry is not append-only.');assert(schema.RECORD_SCHEMAS.rootCauses.commitPolicy==='APPEND_SCOPED','RCA registry is not scoped append-preserving.');
console.log(JSON.stringify({controllerStage:'18',applicationStages:[14,15,30],rootCauseAndRegressions:'PASS',currentScopeRcaEnforced:true,staleRcaRejected:true,completeRcaFieldsEnforced:true,duplicateRcaRejected:true,permanentRegressionAppendOnly:true,actualPreCorrectionExecutionRequired:true,canonicalPreCorrectionEvidenceRequired:true,preCorrectionFailureRequired:true,postCorrectionSuccessNotClaimedAtStage15:true,defectSeverityCases,defectSeverityFaultDetected:true,isolatedDisposableProject:true,initialCandidateByteCustodyNative:true,initialSelectionAndFreezeNative:true,priorStageCompletenessSynthetic:true,runAndRegressionEvidenceSynthetic:true,stage30RegressionOrderByEventSequence:true,stage30RegressionOrderCases:STAGE30_ORDER_CASES.map(row=>row.caseId),stage30RegressionOrderFaults:stage30OrderFaults,actualExternalOrHumanExecution:false}));
