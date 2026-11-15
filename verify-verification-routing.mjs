import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {projectStoreRuntime,bindAcceptanceUi,bindHandoffReviewUiState} from './test-project-store-runtime.mjs';
import {routingFixture,completedReport} from './test-verification-routing-fixtures.mjs';
import {testIrManifestedEnvironment} from './test-test-ir-native-identity.mjs';
import {testIrAuthorPrerequisite} from './test-test-ir-author-prerequisite.mjs';
import {isolatedVerifierWorkerClass} from './verifier-runtime.mjs';
import {scalarFor,recordProposal,canonicalFixtureRecord,reviewApplicabilityFixture,reviewProofFixture,evidence,acceptPrerequisite,stage01AcceptanceFixture,boundedSearchProposal,registerFixtureSourceSearchCapability,stage04AcceptanceFixture} from './test-fixtures.mjs';

// Isolated projects, real production routing/runtime/commands and storage owners.
// The shared transaction and DOM adapters do not claim a live-browser replay.
const r=projectStoreRuntime({environment:testIrManifestedEnvironment(),storageWorker:false}),t=r.runtime,e=r.engine,h=t.closedLoopHash,rt=t.closedLoopTestRuntime;
Object.assign(t,{engine:e,core:r.core,schema:t.closedLoopWorkflowSchema});
vm.runInContext([routingFixture,completedReport].map(fn=>fn.toString()).join('\n'),t);
const checks=[];
const verificationObservations=[];
const nativeProductControlsOnly=process.argv.includes('--native-product-controls-only');
const check=async(name,fn)=>{if(nativeProductControlsOnly&&!/^Stage (22|24) UI /.test(name))return;await fn();checks.push(name);};
const copy=r.copy;
const plan=(p,test)=>e.testExecutionPlan(p).items.find(row=>row.testId===test.id);
// Section23.1: a supported native input is insufficient when its operation is
// unregistered. All route/action/readiness expectations are source literals.
function verifyUnsupportedNativePlanner(){
 const f=t.routingFixture(),original=copy(f.test.fields.EXECUTABLE_SPEC),before=e.testExecutionPlan(f.p),positive=plan(f.p,f.test);
 assert.deepEqual([positive.executionRoute,positive.operatorAction,positive.executableNow,positive.applicationExecutorSupported],['APPLICATION','RUN_IN_APP',true,true],'UNSUPPORTED_NATIVE_PLANNER_VALID_CONTROL_ORACLE');
 const spec=copy(original);spec.steps[1].op='UNREGISTERED_OPERATION';
 f.test.fields.EXECUTABLE_SPEC=f.test.EXECUTABLE_SPEC=spec;
 // Unknown operations have no valid normalized DAG. Bind the explicit fixture bytes
 // without asking the rejecting normalizer to manufacture an accepted spec.
 const digest=h.sha256Value(spec);f.test.fields.EXECUTABLE_SPEC_SHA256=f.test.EXECUTABLE_SPEC_SHA256=digest;e.refreshRecordHashes(f.test,'tests');
 const blocked=plan(f.p,f.test);
 assert.deepEqual([blocked.executionRoute,blocked.operatorAction,blocked.executableNow,blocked.applicationExecutorSupported],['BLOCKED','BLOCKED',false,false],'UNSUPPORTED_NATIVE_PLANNER_BLOCKED_ORACLE');
 assert.match(blocked.blockingReason,/No application-native executor is registered/,'UNSUPPORTED_NATIVE_PLANNER_REASON_ORACLE');
 assert.deepEqual(Array.from(e.testExecutionPlan(f.p).unsupportedApplicationTestIds),[f.test.id],'UNSUPPORTED_NATIVE_PLANNER_POPULATION_ORACLE');
 f.test.fields.EXECUTABLE_SPEC=f.test.EXECUTABLE_SPEC=original;const restoredDigest=h.sha256Value(rt.normalizeSpec(original));f.test.fields.EXECUTABLE_SPEC_SHA256=f.test.EXECUTABLE_SPEC_SHA256=restoredDigest;e.refreshRecordHashes(f.test,'tests');
 const restored=plan(f.p,f.test);assert.deepEqual([restored.executionRoute,restored.operatorAction,restored.executableNow,restored.applicationExecutorSupported],['APPLICATION','RUN_IN_APP',true,true],'UNSUPPORTED_NATIVE_PLANNER_RESTORED_CONTROL_ORACLE');
 assert.equal(e.testExecutionPlan(f.p).items.length,before.items.length);
 return {unsupportedOperationBlocked:true,conformingControls:2,unsupportedPopulationExact:true,synthetic:true,executedNativeTest:false,boundary:'Actual sole production planner over a complete synthetic canonical-value native test; no worker execution, admission journey or physical browser.'};
}
const unsupportedNativePlanner=verifyUnsupportedNativePlanner();
// Section 23.1 "missing required bytes → BLOCKED" applies from a native test's own
// REQUIRED_BY_STAGE, the deadline at which section 16.1 lets an unavailable target block.
// Before that deadline the test stays scheduled, also after its earliest executable stage,
// and an input that does not exist yet, such as the product, is not a missing input.
// Every expected row is a source literal, never read back from the planner.
function nativeInputReadinessFixture(activeStage){
 const engine=globalThis.closedLoopWorkflowEngine,core=globalThis.closedLoopCore,schema=globalThis.closedLoopWorkflowSchema;
 const p=core.createBlankState('JOB-ROUTING-INPUTS-'+activeStage);engine.ensureShape(p);p.activeStage=activeStage;
 const add=(family,fields,stage)=>{const id=engine.allocateId(p,family),full={...fields,[schema.RECORD_SCHEMAS[family].idField]:id},row={id,active:true,stage,scope:engine.currentScope(p),fields:full,...full,source:'SYNTHETIC_ROUTING_FIXTURE'};engine.refreshRecordHashes(row,family);p.projectData[family].push(row);return row;};
 const requirement=add('requirements',{MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE',APPLICABILITY:'APPLICABLE'},5),reference=add('artifacts',{FILENAME:'reference.txt',ROLE:'REFERENCE',MEDIA_TYPE:'text/plain',BYTE_SIZE:3,SHA256:'a'.repeat(64),AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'},3);
 const spec=()=>({version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'LEFT'},{op:'READ_BYTES'},{op:'BYTE_COMPARE',binding:'RIGHT'},{op:'ASSERT_EQ',value:true}]}),digest=globalThis.closedLoopHash.sha256Value(globalThis.closedLoopTestRuntime.normalizeSpec(spec()));
 const early={VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false},final={VERIFICATION_PHASE:'FINAL_PRODUCT_DETERMINISTIC',EARLIEST_EXECUTABLE_STAGE:22,REQUIRED_BY_STAGE:22,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false},window={...early,EARLIEST_EXECUTABLE_STAGE:8,REQUIRED_BY_STAGE:30},deadline={...early,EARLIEST_EXECUTABLE_STAGE:8,REQUIRED_BY_STAGE:17};
 const native=(right,artifactRequirements,timing)=>add('tests',{REQ_ID:requirement.id,TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_SPEC:spec(),EXECUTABLE_SPEC_SHA256:digest,EXECUTABLE_INPUT_BINDINGS:{LEFT:{kind:'ARTIFACT',artifactId:reference.id},RIGHT:right},ARTIFACT_REQUIREMENTS:artifactRequirements,TEST_PROPOSITION_TEXT:'Two exact inputs are byte-identical.',EVIDENCE_TO_PRESERVE:'The application comparison observation.',STATUS:'ACTIVE',TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'},...timing},6).id;
 const absent=()=>({kind:'ARTIFACT',artifactId:'ARTIFACT-NOT-STORED'}),product=()=>({kind:'ARTIFACT',source:'CURRENT_PRODUCT',artifactRole:'PRODUCT'});
 return {p,testIds:{EARLY_ABSENT_FILES:native(absent(),'Exact files',early),EARLY_ABSENT_NONE:native(absent(),'NONE',early),EARLY_PRODUCT:native(product(),'Exact files',early),EARLY_RESOLVED:native({kind:'ARTIFACT',artifactId:reference.id},'Exact files',early),FINAL_PRODUCT:native(product(),'Exact files',final),FINAL_ROLE:native({kind:'ARTIFACT',artifactRole:'PRODUCT'},'Exact files',final),UNTIMED_ABSENT:native(absent(),'Exact files',{}),WINDOW_ABSENT:native(absent(),'Exact files',window),DEADLINE_ABSENT:native(absent(),'Exact files',deadline)}};
}
function nativeInputReadinessOracle(runtime,engine){
 if(typeof runtime.nativeInputReadinessFixture!=='function')vm.runInContext(nativeInputReadinessFixture.toString(),runtime);
 const early=['EARLY_ABSENT_FILES','EARLY_ABSENT_NONE','EARLY_PRODUCT'],due=[...early,'DEADLINE_ABSENT'],all=[...due,'FINAL_PRODUCT','FINAL_ROLE','UNTIMED_ABSENT','WINDOW_ABSENT'];
 const blockedByStage={6:[],11:[],12:early,17:due,21:due,22:all},productBindingIssues={6:[0,0],11:[0,0],12:[1,0],17:[1,0],21:[1,1],22:[1,1]},rows=[];
 for(const stage of [6,11,12,17,21,22]){
  const {p,testIds}=runtime.nativeInputReadinessFixture(stage),items=engine.testExecutionPlan(p).items;
  for(const [caseId,testId]of Object.entries(testIds)){
   const item=items.find(row=>row.testId===testId),blocked=blockedByStage[stage].includes(caseId),label='NATIVE_INPUT_READINESS_ORACLE: stage '+stage+' '+caseId;
   assert.deepEqual([item.executableNow,item.operatorAction,item.executionRoute,item.bindingReady],blocked?[false,'BLOCKED','BLOCKED',false]:[true,'RUN_IN_APP','APPLICATION',true],label);
   if(blocked)assert.match(item.blockingReason,/^Executable input binding is unresolved or ambiguous: Test \S+ binding RIGHT resolves to 0 current artifacts; exactly one is required\.\.$/,label+' reason');else assert.equal(item.blockingReason,null,label+' reason');
   rows.push({stage,caseId,executableNow:item.executableNow,operatorAction:item.operatorAction});
  }
  assert.deepEqual(['EARLY_PRODUCT','FINAL_PRODUCT'].map(caseId=>items.find(row=>row.testId===testIds[caseId]).bindingIssues.length),productBindingIssues[stage],'NATIVE_INPUT_READINESS_PRODUCT_SCHEDULE_ORACLE: stage '+stage);
 }
 return rows;
}
function verifyNativeInputReadinessPlanner(){
 const rows=nativeInputReadinessOracle(t,e),source=fs.readFileSync('workflow-engine.js','utf8'),faults=[];
 for(const [id,before,after,detectedAt]of [
  ['stage-number-bypass',"||inputsScheduled(test)||(!bindings.issues.length","||activeStage<22||(!bindings.issues.length",'stage 12 EARLY_ABSENT_FILES'],
  ['product-skip-after-own-deadline',"&&activeStage<21&&inputsScheduled(test))continue;","&&activeStage<21)continue;",'stage 12 EARLY_PRODUCT'],
  ['blocked-before-own-deadline',"inputsScheduled=test=>{const requiredBy=recordValue(test,'REQUIRED_BY_STAGE');","inputsScheduled=test=>{const requiredBy=recordValue(test,'EARLIEST_EXECUTABLE_STAGE');",'stage 11 WINDOW_ABSENT']
 ]){
  assert.equal(source.split(before).length,2,'NATIVE_INPUT_READINESS_FAULT_ANCHOR: '+id);
  const faulty=projectStoreRuntime({fault:{id:'native-input-readiness-'+id,file:'workflow-engine.js',before,after},environment:testIrManifestedEnvironment(),storageWorker:false});
  assert.throws(()=>nativeInputReadinessOracle(faulty.runtime,faulty.engine),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith('NATIVE_INPUT_READINESS_ORACLE: '+detectedAt),'NATIVE_INPUT_READINESS_FAULT_NOT_DETECTED: '+id);
  faults.push(id);
 }
 return {cases:rows.length,stages:[6,11,12,17,21,22],blockedFromOwnDeadline:true,scheduledBeforeOwnDeadline:true,futureProductStaysScheduled:true,faultsDetected:faults,synthetic:true,executedNativeTest:false,boundary:'Actual sole production planner over synthetic native tests with one stored and one unresolved input; no worker execution, stage journey or physical browser.'};
}
const nativeInputReadinessPlanner=verifyNativeInputReadinessPlanner();
// Sections 14.6 and 23.1: the application has a native operation only for the registered final-product pairs. A test
// already held with a native per-run route is never offered an application run that cannot execute, nor a file attachment
// that cannot make it executable: the Stage 12 plan, which the screen, the hand-off readiness check and the next action
// all read, shows it blocked and the operator is told to correct the definition at Stage 06. The routing planner itself
// and a later iteration's external VERIFY plan are unchanged. Expected actions and text are source literals.
function legacyNativePerRunFixture(mode,absentInput=false){
 const engine=globalThis.closedLoopWorkflowEngine,core=globalThis.closedLoopCore,schema=globalThis.closedLoopWorkflowSchema;
 const p=core.createBlankState('JOB-ROUTING-LEGACY-PER-RUN-'+mode);engine.ensureShape(p);p.activeStage=12;
 const add=(family,fields,stage)=>{const id=engine.allocateId(p,family),full={...fields,[schema.RECORD_SCHEMAS[family].idField]:id},row={id,active:true,stage,scope:engine.currentScope(p),fields:full,...full,source:'SYNTHETIC_ROUTING_FIXTURE'};engine.refreshRecordHashes(row,family);p.projectData[family].push(row);return row;};
 const requirement=add('requirements',{MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE',APPLICABILITY:'APPLICABLE'},5),native=mode==='APPLICATION_DETERMINISTIC',canonical=engine.canonicalTestBindingCatalog(p)['JOB.JOB_ID'],spec={version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'JOB'},{op:'ASSERT_EQ',value:p.job.JOB_ID}]};
 const test=add('tests',{REQ_ID:requirement.id,TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:mode,REQUIRED_CAPABILITY:native?'CLOSED_LOOP_TEST_IR':'independent review',EXECUTABLE_KIND:native?'TEST_IR':'NONE',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_SPEC:native?spec:{},EXECUTABLE_INPUT_BINDINGS:native?{JOB:{kind:'CANONICAL_VALUE',canonicalKey:'JOB.JOB_ID',valueSha256:canonical.valueSha256},...(absentInput?{MISSING:{kind:'ARTIFACT',artifactId:'ARTIFACT-NOT-STORED'}}:{})}:{},ARTIFACT_REQUIREMENTS:'NONE',TEST_PROPOSITION_TEXT:'The exact current project identity is preserved.',EVIDENCE_TO_PRESERVE:'A report of the exact observed project identity.',STATUS:'ACTIVE',VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}},6);
 if(native){test.fields.EXECUTABLE_SPEC_SHA256=test.EXECUTABLE_SPEC_SHA256=globalThis.closedLoopHash.sha256Value(globalThis.closedLoopTestRuntime.normalizeSpec(spec));engine.refreshRecordHashes(test,'tests');}
 return {p,test};
}
function legacyNativePerRunOracle(runtime,engine){
 if(typeof runtime.legacyNativePerRunFixture!=='function')vm.runInContext(legacyNativePerRunFixture.toString(),runtime);
 const legacy=runtime.legacyNativePerRunFixture('APPLICATION_DETERMINISTIC'),action=engine.operationalNextAction(legacy.p,12);
 const tail=': The application has no native operation for a per-run test. It runs APPLICATION_DETERMINISTIC only for DETERMINISTIC tests in FINAL_PRODUCT_DETERMINISTIC and ADVERSARIAL tests in FINAL_PRODUCT_ADVERSARIAL, or as the execution test of a scheduled failure or regression definition. Declare the exact non-native execution route for this test. Correct this test definition at Stage 06.',reason=legacy.test.id+tail,row=items=>items.find(item=>item.testId===legacy.test.id),staged=row(engine.stageTestExecutionPlan(legacy.p,{stage:12,operation:'VERIFY'}).items),planned=row(engine.testExecutionPlan(legacy.p).items),later=row(engine.stageTestExecutionPlan(legacy.p,{stage:17,operation:'VERIFY'}).items);
 assert.deepEqual([staged.executableNow,staged.operatorAction,staged.executionRoute,staged.userAction,staged.applicationExecutorSupported,staged.blockingReason],[false,'BLOCKED','BLOCKED','BLOCKED',false,tail.slice(2)],'LEGACY_NATIVE_PER_RUN_STAGE_PLAN_ORACLE');
 assert.deepEqual([planned.executableNow,planned.operatorAction,planned.applicationExecutorSupported,planned.blockingReason],[true,'RUN_IN_APP',true,null],'LEGACY_NATIVE_PER_RUN_ROUTING_PLANNER_ORACLE');
 assert.deepEqual([later.executableNow,later.operatorAction,later.blockingReason],[true,'RUN_IN_APP',null],'LEGACY_NATIVE_PER_RUN_LATER_VERIFY_PLAN_ORACLE');
 assert.deepEqual([action.actionType,action.heading,action.explanation,action.blockingReason,action.primaryButton??null],['BLOCKED','Verification is blocked',reason,reason,null],'LEGACY_NATIVE_PER_RUN_ACTION_ORACLE');
 const unresolved=runtime.legacyNativePerRunFixture('APPLICATION_DETERMINISTIC',true),unresolvedItem=engine.testExecutionPlan(unresolved.p).items.find(row=>row.testId===unresolved.test.id),unresolvedAction=engine.operationalNextAction(unresolved.p,12),unresolvedReason=unresolved.test.id+tail;
 assert.deepEqual([unresolvedItem.executableNow,unresolvedItem.operatorAction],[false,'BLOCKED'],'LEGACY_NATIVE_PER_RUN_UNRESOLVED_INPUT_FIXTURE_ORACLE');
 assert.deepEqual([unresolvedAction.actionType,unresolvedAction.heading,unresolvedAction.explanation,unresolvedAction.blockingReason,unresolvedAction.primaryButton??null],['BLOCKED','Verification is blocked',unresolvedReason,unresolvedReason,null],'LEGACY_NATIVE_PER_RUN_UNRESOLVED_INPUT_ACTION_ORACLE');
 const reviewer=runtime.legacyNativePerRunFixture('INDEPENDENT_AGENT_REVIEW'),ordinary=engine.operationalNextAction(reviewer.p,12);
 assert.deepEqual([ordinary.actionType,ordinary.primaryButton],['AI_REVIEW','Prepare verification package'],'LEGACY_NATIVE_PER_RUN_EXTERNAL_CONTROL_ORACLE');
 return {stagePlanAction:staged.operatorAction,legacyAction:action.actionType,unresolvedInputAction:unresolvedAction.actionType,externalControlAction:ordinary.actionType};
}
function verifyLegacyNativePerRunAction(){
 const observed=legacyNativePerRunOracle(t,e),source=fs.readFileSync('workflow-engine.js','utf8'),faults=[];
 for(const [id,before,after,oracle]of [
  ['legacy-native-per-run-runnable-in-stage-plan',".map(item=>unroutable(item)?blockedRoute(item):item)","",'LEGACY_NATIVE_PER_RUN_STAGE_PLAN_ORACLE'],
  ['legacy-native-per-run-action-does-not-name-test',"const unroutable=relevant.find(item=>item.nativeRouteIssue);","const unroutable=null;",'LEGACY_NATIVE_PER_RUN_ACTION_ORACLE'],
  ['legacy-native-per-run-offered-file-attachment',"const unroutable=relevant.find(item=>item.nativeRouteIssue);","const unroutable=relevant.find(item=>item.nativeRouteIssue&&item.artifactReady);",'LEGACY_NATIVE_PER_RUN_UNRESOLVED_INPUT_ACTION_ORACLE']
 ]){
  assert.equal(source.split(before).length,2,'LEGACY_NATIVE_PER_RUN_FAULT_ANCHOR: '+id);
  const faulty=projectStoreRuntime({fault:{id,file:'workflow-engine.js',before,after},environment:testIrManifestedEnvironment(),storageWorker:false});
  assert.throws(()=>legacyNativePerRunOracle(faulty.runtime,faulty.engine),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith(oracle),'LEGACY_NATIVE_PER_RUN_FAULT_NOT_DETECTED: '+id);
  faults.push(id);
 }
 return {...observed,unusableApplicationRunFaultDetected:true,unusableFileAttachmentFaultDetected:true,faultsDetected:faults,synthetic:true,executedNativeTest:false,boundary:'Actual production stage plan and next-action reducer over a synthetic Stage 12 project holding one per-run test; no stage journey, export or physical browser.'};
}
const legacyNativePerRunAction=verifyLegacyNativePerRunAction();
if(process.argv.includes('--unsupported-native-planner-only')){console.log(JSON.stringify({unsupportedNativePlanner,nativeInputReadinessPlanner,legacyNativePerRunAction,focused:true,passed:true}));process.exit(0);}

// Real isolated worker identity over explicitly synthetic accepted test/product setup.
const execute=async({test,canonical})=>copy(await rt.executeTest(test,{}, {JOB:canonical},{Worker:isolatedVerifierWorkerClass()}));
const native=t.routingFixture();
await check('Canonical-only test validates, plans, executes, and records without a file',async()=>{
 assert.equal(rt.validateSpec(e.recordValue(native.test,'EXECUTABLE_SPEC'),e.recordValue(native.test,'EXECUTABLE_INPUT_BINDINGS')).valid,true);
 assert.equal(rt.supports(native.test),true);assert.equal(plan(native.p,native.test).executableNow,true);
 const result=await execute(native);assert.equal(result.determination,'SATISFIED');
 const saved=e.recordApplicationDeterministicResult(native.p,copy({testId:native.test.id,productId:native.product.id,runtimeResult:result,inputArtifacts:[]}));
 assert.equal(e.recordValue(saved,'APPLICATION_DETERMINATION'),'SATISFIED');
 assert.equal(JSON.parse(e.recordValue(native.p.projectData.evidenceRecords.at(-1),'APPLICATION_EVIDENCE_CONTENT')).inputCanonicalIdentities[0].valueSha256,native.canonical.valueSha256);
 assert.equal(native.p.projectData.observationRecords.at(-1).source,'APPLICATION_TEST_RUNTIME');
});
async function registerBytes(p,text,filename='evidence.json',lineage={}){
 const artifactId=e.allocateId(p,'artifacts'),blob=new Blob([text],{type:'application/json'}),sha256=await h.sha256Bytes(blob);
 const stored=await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename,mediaType:blob.type,expectedSha256:sha256});
 e.registerArtifactBytes(p,copy({artifactId,filename,mediaType:blob.type,byteSize:blob.size,sha256,lineage}));return stored;
}
await check('Unrelated artifacts never change canonical-value resolution',async()=>{
 const f=t.routingFixture();await registerBytes(f.p,'a','unrelated-a.txt');await registerBytes(f.p,'b','unrelated-b.txt');
 assert.equal(plan(f.p,f.test).executableNow,true);assert.equal(plan(f.p,f.test).artifactIds.length,0);
});
for(const kind of ['missing-key','inherited-key','changed-value','wrong-hash'])await check(`Planner and execution both reject ${kind}`,()=>{
 const f=t.routingFixture(),binding=f.test.fields.EXECUTABLE_INPUT_BINDINGS.JOB;
 if(kind==='missing-key')binding.canonicalKey='JOB.UNKNOWN';else if(kind==='inherited-key')binding.canonicalKey='__proto__';else if(kind==='changed-value')f.p.job.JOB_ID+='-CHANGED';else binding.valueSha256='0'.repeat(64);
 assert.equal(plan(f.p,f.test).executableNow,false);assert.throws(()=>e.resolveTestInputBinding(f.p,f.test,'JOB',binding),/unavailable|stale/);
});
await check('Runtime rejects a changed value even when its wrapper repeats the old hash',async()=>{
 const f=t.routingFixture();f.canonical.value+='-CHANGED';await assert.rejects(()=>rt.execute(copy({spec:e.recordValue(f.test,'EXECUTABLE_SPEC'),canonicalBindings:{JOB:f.canonical},metadata:{testId:f.test.id,bindings:e.recordValue(f.test,'EXECUTABLE_INPUT_BINDINGS')}})),error=>error.code==='CANONICAL_HASH_MISMATCH');
});
for(const kind of ['missing-receipt','wrong-key','wrong-hash','changed-project'])await check(`Result commit rejects ${kind} atomically`,async()=>{
 const f=t.routingFixture(),result=await execute(f);
 if(kind==='missing-receipt')delete result.inputCanonicalIdentities;else if(kind==='wrong-key')result.inputCanonicalIdentities[0].canonicalKey='JOB.CURRENT_PRODUCT_ID';else if(kind==='wrong-hash')result.inputCanonicalIdentities[0].valueSha256='0'.repeat(64);else f.p.job.JOB_ID+='-CHANGED';
 const before=h.sha256Value(f.p);assert.throws(()=>e.recordApplicationDeterministicResult(f.p,copy({testId:f.test.id,productId:f.product.id,runtimeResult:result,inputArtifacts:[]})),/canonical|stale/);assert.equal(h.sha256Value(f.p),before);
});
await check('Artifact inputs retain exact custody, ambiguity, and expected-hash checks',async()=>{
 const f=t.routingFixture(),file=await registerBytes(f.p,'one','input.json'),binding=copy({kind:'ARTIFACT',filename:file.filename,expectedSha256:file.sha256});
 assert.equal(e.resolveTestInputBinding(f.p,f.test,'FILE',binding).artifact.id,file.artifactId);
 binding.expectedSha256='0'.repeat(64);assert.throws(()=>e.resolveTestInputBinding(f.p,f.test,'FILE',binding),/stale/);delete binding.expectedSha256;
 await registerBytes(f.p,'two','input.json');assert.throws(()=>e.resolveTestInputBinding(f.p,f.test,'FILE',binding),/2 current artifacts/);
 binding.artifactId=file.artifactId;f.p.projectData.artifacts.find(row=>row.id===file.artifactId).fields.AVAILABILITY='MISSING';assert.throws(()=>e.resolveTestInputBinding(f.p,f.test,'FILE',binding),/verified/);
});
await check('Mixed canonical and file inputs run with the same resolver',async()=>{
 const f=t.routingFixture(),file=await registerBytes(f.p,'same','input.json');f.test.fields.EXECUTABLE_INPUT_BINDINGS.FILE=copy({kind:'ARTIFACT',artifactId:file.artifactId,expectedSha256:file.sha256});
 assert.equal(plan(f.p,f.test).executableNow,true);
 const payload=copy({spec:f.test.fields.EXECUTABLE_SPEC,artifacts:{FILE:{artifactId:file.artifactId,filename:file.filename,sha256:file.sha256}},canonicalBindings:{JOB:f.canonical},metadata:{testId:f.test.id,bindings:f.test.fields.EXECUTABLE_INPUT_BINDINGS}});payload.artifacts.FILE.bytes=new Uint8Array(await file.blob.arrayBuffer());const result=copy(await rt.executeTest(f.test,payload.artifacts,payload.canonicalBindings,{Worker:isolatedVerifierWorkerClass()}));
 const saved=e.recordApplicationDeterministicResult(f.p,copy({testId:f.test.id,productId:f.product.id,runtimeResult:result,inputArtifacts:[{artifactId:file.artifactId,filename:file.filename,byteSize:file.blob.size,sha256:file.sha256}]}));assert.equal(saved.source,'APPLICATION_TEST_RUNTIME');
});
const external=t.routingFixture('EXTERNAL_AGENT_TOOL');
const report=t.completedReport(external.p,external.test);
async function registerReport(f,report,options={}){
 const reportText=JSON.stringify(report),file=await registerBytes(f.p,reportText);
 return e.registerExternalCapabilityEvidence(f.p,copy({reportText,artifactId:file.artifactId,operatorConfirmed:true,operatorLabel:'FIXTURE_OPERATOR',...options}));
}
await check('Section23 execution-route vocabulary and readiness',async()=>{
 // These distinct vocabularies are literal Section23 contracts. In particular,
 // EXTERNAL_AGENT is an operation executor, not an executionRoute value.
 const tuples=[
  ['APPLICATION_DETERMINISTIC','APPLICATION','APPLICATION','RUN_IN_APP',true],
  ['EXTERNAL_AGENT_TOOL','EXTERNAL_AGENT_TOOL','EXTERNAL_AGENT_TOOL','SEND_TO_TOOL_AGENT',true],
  ['INDEPENDENT_AGENT_REVIEW','INDEPENDENT_AI','INDEPENDENT_REVIEWER','SEND_TO_INDEPENDENT_REVIEWER',true],
  ['HUMAN_INSPECTION','HUMAN','HUMAN','HUMAN_INSPECTION',true],
  ['EXTERNAL_SYSTEM','EXTERNAL_SYSTEM','EXTERNAL_SYSTEM','USE_EXTERNAL_SYSTEM',true],
  ['UNAVAILABLE','BLOCKED','UNAVAILABLE','BLOCKED',false]
 ],observations=[];let capabilityBlockedControls=0;
 for(const [mode,route,executor,action,ready]of tuples){
  const f=t.routingFixture(mode);
  if(['EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM'].includes(mode)){
   const missing=plan(f.p,f.test);
   assert.equal(missing.operatorAction,'BLOCKED','EXECUTION_ROUTE_CONTROL_ORACLE: missing capability must already block the operator.');
   assert.equal(missing.executionRoute,'BLOCKED','EXECUTION_ROUTE_READINESS_ORACLE: missing capability cannot publish an executable route.');
   capabilityBlockedControls++;
   await registerReport(f,t.completedReport(f.p,f.test));
  }
  const item=plan(f.p,f.test);
  assert.equal(item.executableNow,ready,'EXECUTION_ROUTE_READINESS_ORACLE: '+mode);
  assert.equal(item.executionRoute,route,'EXECUTION_ROUTE_VOCABULARY_ORACLE: '+mode);
  assert.equal(item.executorClass,executor,'EXECUTION_ROUTE_EXECUTOR_ORACLE: '+mode);
  assert.equal(item.operatorAction,action,'EXECUTION_ROUTE_ACTION_ORACLE: '+mode);
  observations.push({mode,executionRoute:item.executionRoute,executorClass:item.executorClass,operatorAction:item.operatorAction,executableNow:item.executableNow});
 }
 const unbound=t.routingFixture();unbound.test.fields.EXECUTABLE_INPUT_BINDINGS.JOB.canonicalKey='JOB.UNAVAILABLE_BOUND_VALUE';
 const blocked=plan(unbound.p,unbound.test);assert.equal(blocked.operatorAction,'BLOCKED');assert.equal(blocked.executionRoute,'BLOCKED','EXECUTION_ROUTE_READINESS_ORACLE: unavailable native input must have a blocked route.');
 verificationObservations.push({checkId:'routing.specification-route-vocabulary',boundary:'Production routing plans for six execution modes, missing external capability and unavailable native input; isolated storage/runtime adapters, no external execution or browser claim',expected:{modes:6,capabilityBlockedControls:2,nativeBindingBlockedControls:1},observed:{modes:observations.length,capabilityBlockedControls,nativeBindingBlockedControls:Number(blocked.executionRoute==='BLOCKED')},cases:observations,passed:true,synthetic:true,actualExternalCapability:false,actualBrowser:false});
});
// A human inspection can be recorded only while it is the current action, so a
// pending one must be reachable wherever its test sits in the plan. Nothing is
// added for a suite without a HUMAN_INSPECTION test, and a recorded observation
// returns the action to the ordinary first route.
function pendingHumanInspectionOrderOracle(runtime){
 const engine=runtime.engine,observations=[];
 const build=order=>{const p=runtime.core.createBlankState('JOB-ROUTING-HUMAN-ORDER');Object.assign(p.job,{CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001',CURRENT_INSTRUCTION_VERSION:'INSTRUCTION-v001'});engine.ensureShape(p);p.activeStage=12;for(const [id,mode]of order)p.projectData.tests.push(runtime.copy({id,stage:6,active:true,scope:engine.currentScope(p),fields:{TEST_ID:id,REQ_ID:'REQ-1',TEST_TYPE:'MEANING',EXECUTION_MODE:mode,REQUIRED_CAPABILITY:'review',ARTIFACT_REQUIREMENTS:'NONE',PROCEDURE:'Inspect the representation.',EXPECTED_RESULT:'acceptable',FAILURE_CONDITION:'unacceptable',EVIDENCE_TO_PRESERVE:'observation',STATUS:'READY'},relationships:{REQ_ID:'REQ-1'}}));return p;};
 const R='INDEPENDENT_AGENT_REVIEW',H='HUMAN_INSPECTION';
 for(const [caseId,order,expected]of [
  ['reviewer-only-adds-no-human-step',[['TEST-R',R]],['AI_REVIEW:']],
  ['human-first-unchanged',[['TEST-H',H],['TEST-R',R]],['HUMAN_INSPECTION:TEST-H','SELECT_RESPONSE_JSON_FILE:']],
  ['human-after-reviewer-is-reachable',[['TEST-R',R],['TEST-H',H]],['HUMAN_INSPECTION:TEST-H','AI_REVIEW:']],
  ['every-pending-human-inspection-then-reviewer',[['TEST-R',R],['TEST-H1',H],['TEST-H2',H]],['HUMAN_INSPECTION:TEST-H1','HUMAN_INSPECTION:TEST-H2','AI_REVIEW:']]
 ]){
  const p=build(order),observed=[];
  for(let step=0;step<=order.length;step++){const action=engine.operationalNextAction(p,12);observed.push(action.actionType+':'+(action.testId||''));if(action.actionType!=='HUMAN_INSPECTION')break;engine.recordHumanInspectionEvidence(p,{testId:action.testId,observation:'The operator inspected the representation.',operatorLabel:'FIXTURE_OPERATOR'});}
  assert.deepEqual(observed,expected,'PENDING_HUMAN_INSPECTION_ORDER_ORACLE: '+caseId);
  observations.push({caseId,actions:observed});
 }
 return observations;
}
await check('Pending human inspection is offered before other external routes',async()=>{
 const cases=pendingHumanInspectionOrderOracle({engine:e,core:r.core,copy});
 const before="const item=relevant.find(item=>item.operatorAction==='HUMAN_INSPECTION'&&!recordsForCurrentScope(project,'evidenceRecords').some(e=>e?.source==='HUMAN_OBSERVATION'&&String(e?.humanInspectionTestId||'')===item.testId))||relevant.find(",after="const item=relevant.find(";
 assert.equal(fs.readFileSync('workflow-engine.js','utf8').split(before).length,2,'PENDING_HUMAN_INSPECTION_ORDER_FAULT_ANCHOR');
 const faulty=projectStoreRuntime({fault:{id:'pending-human-inspection-unreachable-after-other-route',file:'workflow-engine.js',before,after},environment:testIrManifestedEnvironment(),storageWorker:false});
 assert.throws(()=>pendingHumanInspectionOrderOracle({engine:faulty.engine,core:faulty.core,copy:faulty.copy}),/PENDING_HUMAN_INSPECTION_ORDER_ORACLE: human-after-reviewer-is-reachable/,'PENDING_HUMAN_INSPECTION_ORDER_FAULT_NOT_DETECTED');
 verificationObservations.push({checkId:'routing.pending-human-inspection-reachable',boundary:'Production next-action reducer and human-observation command over minimal synthetic Stage 12 suites; no browser, external reviewer or physical human claim',expected:{cases:4,unreachableFaultDetected:true},observed:{cases:cases.length,unreachableFaultDetected:true},cases,passed:true,synthetic:true,actualBrowser:false});
});
// Controlled upstream canonical data isolates Stage06 readiness; proof and
// applicability approvals still pass through the production ingestion owner.
function stage06DesignFixture(mode){
 const schema=t.closedLoopWorkflowSchema,p=r.core.createBlankState('JOB-STAGE06-'+mode),runtime={engine:e,schema,prompts:r.prompts,ingestion:r.ingestion};
 Object.assign(p.job,{JOB_TITLE:'Future product test design',EXACT_USER_OBJECTIVE_VERBATIM:'Produce the required deliverable.',CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_RESEARCH_VERSION:'RESEARCH-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});e.ensureShape(p);p.activeStage=6;
 for(let stage=1;stage<=5;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
 const scope={...e.currentScope(p),instructionVersion:null},req=canonicalFixtureRecord(runtime,p,'requirements',{...recordProposal(schema,'requirements').fields,MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE',OBLIGATION:'The delivered product contains required content.'},{scope});
 const prop=canonicalFixtureRecord(runtime,p,'propositions',{...recordProposal(schema,'propositions').fields,REQUIREMENT_ID:req.id,PROPOSITION_TEXT:'The delivered product contains required content.',STATUS:'CURRENT'},{scope,relationships:{REQUIREMENT_ID:req.id}});
 canonicalFixtureRecord(runtime,p,'applicabilityRecords',{...recordProposal(schema,'applicabilityRecords').fields,SUBJECT_ID:prop.id,PROPOSED_APPLICABILITY:'APPLICABLE'},{scope,relationships:{SUBJECT_ID:prop.id}});reviewApplicabilityFixture(runtime,p);
 Object.assign(p.job,{CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});
 const native=mode==='APPLICATION_DETERMINISTIC',test=canonicalFixtureRecord(runtime,p,'tests',{...recordProposal(schema,'tests').fields,REQ_ID:req.id,TARGET_PROPOSITION_IDS:[prop.id],EXECUTION_MODE:mode,REQUIRED_CAPABILITY:native?'CLOSED_LOOP_TEST_IR':'CAD_TOOL',EXECUTABLE_KIND:native?'TEST_IR':'NONE',EXECUTABLE_SPEC_VERSION:native?'closed-loop-test-spec/1':'NONE',EXECUTABLE_SPEC:native?{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'FILE'},{op:'ASSERT_EQ',value:'Required content'}]}:{},EXECUTABLE_INPUT_BINDINGS:native?{FILE:{kind:'ARTIFACT',filename:'future.txt'}}:{},ARTIFACT_REQUIREMENTS:native?'Final product future.txt':'NONE',VERIFICATION_PHASE:'FINAL_PRODUCT_DETERMINISTIC',EARLIEST_EXECUTABLE_STAGE:22,REQUIRED_BY_STAGE:22,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}},{scope,relationships:{REQ_ID:req.id}});
 // Synthetic accepted setup, not an admission assertion; later stale controls retain this identity.
 if(native){test.fields.EXECUTABLE_SPEC_SHA256=test.EXECUTABLE_SPEC_SHA256=h.sha256Value(rt.normalizeSpec(test.fields.EXECUTABLE_SPEC));e.refreshRecordHashes(test,'tests');}
 const node={type:'LEAF',testId:test.id,requiredDisposition:'SATISFIED',truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT'};
 canonicalFixtureRecord(runtime,p,'proofExpressions',{TARGET_PROPOSITION_ID:prop.id,PROPOSED_EXPRESSION:node,NORMALIZED_EXPRESSION:node,SEMANTIC_RATIONALE:'Execution awaits the completed final product; the route and evidence remain required.'},{scope,relationships:{TARGET_PROPOSITION_ID:prop.id}});reviewProofFixture(runtime,p);
 return {p,test};
}
for(const mode of ['EXTERNAL_SYSTEM','EXTERNAL_AGENT_TOOL'])await check('Stage06 requires current scoped readiness for '+mode,async()=>{
 const f=stage06DesignFixture(mode);f.p.job.AVAILABLE_TOOLS='CAD_TOOL';
 const unavailable=e.gate(6,f.p);assert.equal(plan(f.p,f.test).capabilityReady,false);
 assert.equal(unavailable.complete,false,'STAGE06_CAPABILITY_COMPLETION_ORACLE: '+mode+' completed without current capability authority.');
 assert(unavailable.reasons.some(reason=>reason.includes('capability readiness')),'Stage06 does not explain its missing capability-readiness prerequisite.');
 verificationObservations.push({checkId:'stage06.capability.'+mode+'.unknown',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:2189','specification/closed-loop-reliability-controlling-implementation-specification.txt:2193'],boundary:'Stage06 required external route completion gate',expected:{complete:false,capabilityReady:false},observed:{complete:unavailable.complete,capabilityReady:plan(f.p,f.test).capabilityReady},passed:true,violation:'STAGE06_REQUIRED_EXTERNAL_CAPABILITY_UNKNOWN',accepted:false});
 await registerReport(f,t.completedReport(f.p,f.test));
 // Registration recalculates the controlled project; retain this fixture's
 // disclosed upstream prerequisites while evaluating the real Stage06 gate.
 for(let stage=1;stage<=5;stage++){f.p.stages[stage].status='COMPLETE';f.p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
 const ready=e.gate(6,f.p);assert.equal(plan(f.p,f.test).capabilityReady,true);assert.equal(ready.complete,true,JSON.stringify(ready));
 assert.equal(e.testDueState(f.p,f.test,6).executableNow,false,'Future product execution became due at Stage06.');
 verificationObservations.push({checkId:'stage06.capability.'+mode+'.ready',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:2176'],boundary:'Stage06 retained scoped external readiness with deferred future target',expected:{complete:true,capabilityReady:true,executionDue:false},observed:{complete:ready.complete,capabilityReady:plan(f.p,f.test).capabilityReady,executionDue:e.testDueState(f.p,f.test,6).executableNow},passed:true});
});
for(const mode of ['INDEPENDENT_AGENT_REVIEW','APPLICATION_DETERMINISTIC'])await check('Stage06 design preserves future-target timing for '+mode,()=>{
 const f=stage06DesignFixture(mode),actual=e.gate(6,f.p),route=plan(f.p,f.test),due=e.testDueState(f.p,f.test,6);
 assert.equal(actual.complete,true,'STAGE06_FUTURE_TARGET_DESIGN_ORACLE: '+mode+' '+JSON.stringify(actual));assert.equal(route.capabilityReady,true);assert.equal(due.executableNow,false);assert.equal(Boolean(f.p.job.CURRENT_PRODUCT_ID),false);
 if(mode==='APPLICATION_DETERMINISTIC')assert.equal(route.artifactReady,false,'Native future-artifact fixture unexpectedly acquired product bytes.');
 verificationObservations.push({checkId:'stage06.future-target.'+mode,requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:2176'],boundary:'Stage06 design gate before final product and artifact existence',expected:{complete:true,capabilityReady:true,executionDue:false},observed:{complete:actual.complete,capabilityReady:route.capabilityReady,executionDue:due.executableNow},passed:true});
});
await check('External tool names and uncompleted templates cannot establish readiness',()=>{
 external.p.job.AVAILABLE_TOOLS='CAD_TOOL';assert.equal(plan(external.p,external.test).capabilityReady,false);
 const template=e.externalCapabilityEvidenceTemplate(external.p,external.test.id);assert(Object.values(template.checks).every(check=>check.status==='UNKNOWN'));
 assert.throws(()=>e.validateExternalCapabilityEvidence(external.p,template),/required/);
});
await check('Retained evidence and genuine operator confirmation establish scoped readiness',async()=>{
 const record=await registerReport(external,report);assert.equal(e.recordValue(record,'CAPABILITY_READY'),true);assert.equal(plan(external.p,external.test).capabilityReady,true);
 assert.equal(external.p.projectData.humanDecisions.at(-1).source,'HUMAN_DECISION_COMMAND');
 assert.equal(e.recordValue(external.p.projectData.environmentManifests.at(-1),'EVIDENCE_BASES').epistemicBasis,'OPERATOR_CONFIRMED_EXTERNAL_CLAIM');
});
for(const key of ['authorization','permissions','inputs','route','evidence'])for(const value of ['FALSE','UNKNOWN'])await check(`${key}=${value} cannot unblock external verification`,async()=>{
 const f=t.routingFixture('EXTERNAL_SYSTEM'),report=t.completedReport(f.p,f.test);report.checks[key].status=value;
 await registerReport(f,report);assert.equal(plan(f.p,f.test).capabilityReady,false);
});
for(const kind of ['cross-project','changed-test','expired','future-observation','unknown-risk','empty-evidence','application-field'])await check(`Registration rejects ${kind} without committing authority`,async()=>{
 const f=t.routingFixture('EXTERNAL_AGENT_TOOL'),report=t.completedReport(f.p,f.test);
 if(kind==='cross-project')report.request.jobId='OTHER';else if(kind==='changed-test')f.test.fields.TEST_PROPOSITION_TEXT='Different target';else if(kind==='expired')report.validUntil=new Date(Date.now()-1000).toISOString();else if(kind==='future-observation')report.observedAt=new Date(Date.now()+60000).toISOString();else if(kind==='unknown-risk')report.action.riskClasses=copy(['UNKNOWN']);else if(kind==='empty-evidence')report.checks.route.evidence='';else report.CAPABILITY_READY=true;
 assert.throws(()=>e.validateExternalCapabilityEvidence(f.p,report),/stale|required|expiry|observation|risk|unrecognized/);assert.equal(f.p.projectData.externalCapabilities.length,0);
});
for(const kind of ['not-confirmed','missing-bytes','altered-bytes'])await check(`Registration rejects ${kind}`,async()=>{
 const f=t.routingFixture('EXTERNAL_SYSTEM'),report=t.completedReport(f.p,f.test),reportText=JSON.stringify(report),file=kind==='missing-bytes'?{artifactId:'MISSING'}:await registerBytes(f.p,reportText);
 const before=h.sha256Value(f.p);assert.throws(()=>e.registerExternalCapabilityEvidence(f.p,copy({reportText:reportText+(kind==='altered-bytes'?' ':''),artifactId:file.artifactId,operatorConfirmed:kind!=='not-confirmed',operatorLabel:'FIXTURE_OPERATOR'})),/authorize|verified/);assert.equal(h.sha256Value(f.p),before);
});
for(const kind of ['test-changed','scope-changed','bytes-unavailable','authorization-withdrawn','report-tampered'])await check(`Saved readiness is revoked when ${kind}`,()=>{
 const f={p:copy(external.p),test:external.test};
 if(kind==='test-changed')f.p.projectData.tests[0].fields.TEST_PROPOSITION_TEXT='Changed';else if(kind==='scope-changed')f.p.job.CURRENT_INPUT_VERSION='NEXT';else if(kind==='bytes-unavailable')f.p.projectData.artifacts[0].fields.AVAILABILITY='MISSING';else if(kind==='authorization-withdrawn')f.p.projectData.humanDecisions[0].active=false;else f.p.projectData.environmentManifests[0].fields.EXTERNAL_CLAIMS.environment='Other environment';
 assert.equal(e.evaluateCapabilityReadiness(f.p,'CAD_TOOL','EXTERNAL_AGENT_TOOL',f.p.projectData.tests[0]).ready,false);
});
await check('A newer failed observation supersedes the old successful observation',async()=>{
 const f={p:copy(external.p),test:external.test},report=t.completedReport(f.p,f.test);report.checks.permissions.status='FALSE';await registerReport(f,report);assert.equal(plan(f.p,f.test).capabilityReady,false);
});

// Actual UI handlers, including retained report bytes, the operator confirmation,
// canonical result recording and the production project compare-and-swap write.
const f=t.routingFixture('EXTERNAL_SYSTEM');
const initial=await r.store.writeProject(f.p,copy({expectedProjectRevision:0,createOnly:true,incrementRevision:false}));
bindAcceptanceUi(r,initial,null);
const controls=new Map();Object.assign(t,{$:selector=>controls.get(selector)||null,recordValue:e.recordValue,downloads:[],downloadBlob:(blob,filename)=>t.downloads.push({blob,filename}),esc:value=>String(value).replace(/[<>&"]/g,'_'),details:(_label,value)=>JSON.stringify(value),stagePlanItems:(stage,operation)=>e.stageTestExecutionPlan(t.current,{stage,operation}).items,reportActionFailure:error=>{throw error;}});
const source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),extract=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert(start>=0&&end>start);return source.slice(start,end);};
bindHandoffReviewUiState(t,{source});Object.assign(t,{runSelection:{},selectedOperation:()=> 'COMPLETE'});
async function authorizeCapabilityDisclosure(targetId){
 const review=await r.store.prepareCapabilityRequestReview({project:t.current,targetId});assert.equal(review.authorization.blocked,false);
 await assert.rejects(()=>r.store.readAuthorizedCapabilityRequest({project:t.current,targetId}),error=>error.code==='HANDOFF_AUTHORIZATION_REQUIRED','CAPABILITY_REQUEST_DISCLOSURE_REQUIRED_ORACLE');
 const next=copy(t.current);e.recordHandoffAuthorization(next,{capabilityRequest:copy(review.capabilityRequest),members:copy(review.members),scan:copy(review.scan),purpose:'DISCLOSURE_AUTHORIZATION',recipient:'Synthetic readiness respondent',provider:'Isolated verification fixture',suitabilityBasis:'Only the controlled synthetic readiness inquiry is disclosed.',operatorLabel:'SYNTHETIC_FIXTURE_OPERATOR',confirmed:true});
 await t.persistReplacement(next,{expectedProjectRevision:t.current.revision});
}
vm.runInContext('let detailSequence=0;const detailViews=new Map();'+extract('function details(','function noticeText(')+extract('function logicalFilePath(','async function registerStageFiles(')+extract('let capabilityEvidenceDraft=','function testExecutionGuidanceMarkup(')+extract('function nativeStage22Tests(','async function runNativeDeferredTest('),t);
await check('Readiness selection keeps internal identities in bindings and advanced details',()=>{
 const html=t.externalCapabilityMarkup(e.testExecutionPlan(t.current).items),options=[...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)];
 assert.equal(options.length,1);assert.equal(options[0][1],f.test.id,'The selected request must retain its exact canonical test binding.');
 assert.ok(!options[0][2].includes(f.test.id)&&!options[0][2].includes(e.recordValue(f.test,'REQUIRED_CAPABILITY')),'CAPABILITY_GUIDANCE_ORACLE: primary selection must hide internal test and capability identifiers.');
 assert.match(options[0][2],/Evidence needed/,'The operator must still see the readiness state.');
});
await check('Operator report upload, confirmation, and save survive a production storage reload',async()=>{
 controls.set('#capability-test',{value:f.test.id});await authorizeCapabilityDisclosure(f.test.id);await t.downloadCapabilityRequest();const request=JSON.parse(await t.downloads[0].blob.text()),template=request.reportTemplate;assert.equal(template.request.testId,f.test.id);assert(Object.values(template.checks).every(check=>check.status==='UNKNOWN'));
 const report=t.completedReport(t.current,f.test),file=new Blob([JSON.stringify(report)],{type:'application/json'});Object.defineProperty(file,'name',{value:'readiness.json'});
 await t.selectCapabilityEvidence(file);const html=t.externalCapabilityMarkup(e.testExecutionPlan(t.current).items);assert.match(html,/capability-confirm/);
 const review=html.match(/<strong>(Review[^<]*)<\/strong>/)?.[1];assert.ok(review&&!review.includes(f.test.id),'CAPABILITY_REVIEW_ORACLE: the authorization heading must identify the external test without exposing its internal ID.');
 assert.ok(!/<details\b[^>]*\bopen\b/.test(html),'CAPABILITY_DISCLOSURE_ORACLE: raw report and capability identifiers must start behind closed details.');
 for(const value of [report.environment,report.action.target,report.request.purpose,report.action.expectedEffect,report.action.maximumCost,report.validUntil])assert.ok(html.includes(t.esc(value)),'Required authorization context must remain visible.');
 assert.equal(vm.runInContext("[...detailViews.values()].find(row=>row.title==='Readiness evidence and action boundaries').value.request.testId",t),f.test.id,'Advanced evidence must retain the exact request identity.');
 await assert.rejects(()=>t.registerCapabilityEvidence(),/confirm/);
 controls.set('#capability-operator',{value:'UI_FIXTURE_OPERATOR'});controls.set('#capability-confirm',{checked:true});await t.registerCapabilityEvidence();
 const persisted=await r.store.readProject(t.current.job.JOB_ID);assert.equal(plan(persisted,f.test).capabilityReady,true);
 const record=persisted.projectData.externalCapabilities.at(-1),basis=JSON.parse(e.recordValue(record,'VERIFICATION_BASIS')),bytes=await r.store.getArtifact(basis.artifactId);assert.equal(await bytes.blob.text(),JSON.stringify(report));
});
await check('A blocked capability is announced after actual report selection and confirmation',async()=>{
 const announcement=controls.get('#app-live-status')||{textContent:''};controls.set('#app-live-status',announcement);
 const priorAnnounce=t.announce,announceStart=source.indexOf('function announce('),announceEnd=source.indexOf('\nconst recordValue=',announceStart+1);
 assert(announceStart>=0&&announceEnd>announceStart);t.actionFailureNotice=null;t.operatorActionInFlight=null;vm.runInContext(source.slice(announceStart,announceEnd),t);
 try{
  const report=t.completedReport(t.current,f.test);report.checks.permissions.status='FALSE';
  const text=JSON.stringify(report),file=new Blob([text],{type:'application/json'});Object.defineProperty(file,'name',{value:'blocked-readiness.json'});
  await t.selectCapabilityEvidence(file);controls.set('#capability-operator',{value:'UI_FIXTURE_OPERATOR'});controls.set('#capability-confirm',{checked:true});
  await assert.rejects(()=>t.registerCapabilityEvidence(),error=>error.code==='MUTATION_REVIEW_SHOWN','CAPABILITY_REVOCATION_REVIEW_REQUIRED_ORACLE');assert(t.replacementReview?.next);await t.confirm();
  const persisted=await r.store.readProject(t.current.job.JOB_ID);assert.equal(plan(persisted,f.test).capabilityReady,false,'CAPABILITY_BLOCKED_LIVE_REGION_STATE_ORACLE');
  const record=persisted.projectData.externalCapabilities.at(-1),basis=JSON.parse(e.recordValue(record,'VERIFICATION_BASIS'));assert.equal(await (await r.store.getArtifact(basis.artifactId)).blob.text(),text);
  assert.match(announcement.textContent,/unresolved readiness checks still block execution/,'CAPABILITY_BLOCKED_LIVE_REGION_ORACLE');
 }finally{t.announce=priorAnnounce;}
});
await check('Stage02 file-first capability registration retains the actual report before independent adequacy review',async()=>{
 const searchRuntime={core:r.core,schema:t.closedLoopWorkflowSchema,engine:e,prompts:t.closedLoopPromptEngine,ingestion:t.closedLoopResponseIngestion},project=acceptPrerequisite(searchRuntime,stage01AcceptanceFixture(searchRuntime,'JOB-UI-SOURCE-SEARCH'),2,{stageData:{AUTHORITY_HIERARCHY:'No external authority applies to the controlled fixture.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'The bounded closed fixture search found no applicable external source.'},records:{sourceSearchContracts:[boundedSearchProposal(searchRuntime.schema)]}}).project;project.activeStage=2;
 const initial=await r.store.writeProject(project,copy({expectedProjectRevision:0,createOnly:true,incrementRevision:false}));bindAcceptanceUi(r,initial,null);t.$=selector=>controls.get(selector)||null;
 const contract=e.recordsForCurrentScope(t.current,'sourceSearchContracts').at(-1),id=e.recordId(contract,'sourceSearchContracts');controls.set('#capability-test',{value:id});
 await authorizeCapabilityDisclosure(id);await t.downloadCapabilityRequest();const request=JSON.parse(await t.downloads.at(-1).blob.text()).reportTemplate;assert.equal(request.request.targetFamily,'sourceSearchContracts');assert.equal(request.request.sourceSearchContractId,id);assert.equal(Object.hasOwn(request.request,'testId'),false,'SOURCE_SEARCH_TYPED_TARGET_ORACLE: search must never invent a test.');
 const report=copy(registerFixtureSourceSearchCapability(searchRuntime,t.current,{register:false}));report.request=request.request;
 const text=JSON.stringify(report),file=new Blob([text],{type:'application/json'});Object.defineProperty(file,'name',{value:'search-readiness.json'});
 await t.selectCapabilityEvidence(file);controls.set('#capability-operator',{value:'UI_SEARCH_OPERATOR'});controls.set('#capability-confirm',{checked:true});await t.registerCapabilityEvidence();
 const saved=await r.store.readProject(t.current.job.JOB_ID),current=e.recordsForCurrentScope(saved,'sourceSearchContracts').at(-1),capability=e.recordsForCurrentScope(saved,'externalCapabilities').find(row=>e.recordId(row,'externalCapabilities')===e.recordValue(current,'SEARCH_PERFORMER_CAPABILITY_ID')),basis=JSON.parse(e.recordValue(capability,'VERIFICATION_BASIS')),bytes=await r.store.getArtifact(basis.artifactId);
 assert.equal(await bytes.blob.text(),text,'SOURCE_SEARCH_FILE_CUSTODY_ORACLE: retained report bytes must be exact');assert.equal(basis.retention,'VERIFIED_REPORT_ARTIFACT');assert.equal(e.sourceSearchCapabilityState(saved,current).complete,true);
 assert.equal(e.gate(2,saved).complete,false,'SOURCE_SEARCH_INDEPENDENT_REVIEW_ORACLE: capability registration must not waive the required adequacy review.');assert.equal(e.operationalNextAction(saved,2).operation,'SEARCH_ADEQUACY_REVIEW');
 const env=e.recordsForCurrentScope(saved,'environmentManifests').find(row=>e.recordId(row,'environmentManifests')===e.recordValue(capability,'ENVIRONMENT_MANIFEST_ID'));assert.equal(e.recordValue(env,'EVIDENCE_BASES').epistemicBasis,'OPERATOR_CONFIRMED_EXTERNAL_CLAIM');
 verificationObservations.push({checkId:'stage02.search-capability.file-first',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Actual Stage02 request/file selection/store readback/operator authorization and current adequacy gate',expected:{targetFamily:'sourceSearchContracts',inventedTest:false,exactReportBytes:true,capabilityReady:true,oldReviewComplete:false,basis:'OPERATOR_CONFIRMED_EXTERNAL_CLAIM'},observed:{targetFamily:report.request.targetFamily,inventedTest:Object.hasOwn(report.request,'testId'),exactReportBytes:await bytes.blob.text()===text,capabilityReady:e.sourceSearchCapabilityState(saved,current).complete,oldReviewComplete:e.gate(2,saved).complete,basis:e.recordValue(env,'EVIDENCE_BASES').epistemicBasis},passed:true});
});
await check('Stage 22 UI discovers, executes, and persists the canonical-only test',async()=>{
 const f=t.routingFixture();await registerBytes(f.p,'Completed product bytes','product.json',{productId:f.product.id});const initial=await r.store.writeProject(f.p,copy({expectedProjectRevision:0,createOnly:true,incrementRevision:false}));t.current=initial;t.projects=copy([initial]);
 assert.equal(t.nativeStage22Tests().length,1,JSON.stringify({activeStage:t.current.activeStage,productId:t.current.job.CURRENT_PRODUCT_ID,plan:e.testExecutionPlan(t.current),selection:e.finalProductTestSelection(t.current,22)}));const inputs=await t.nativeTestInputs(f.test,t.current);assert.equal(Object.keys(inputs.artifactPayload).length,0);assert.equal(inputs.canonicalPayload.JOB.value,t.current.job.JOB_ID);
 // executeTest runs via the existing isolated verifier worker in its own suite;
 // use actual runtime execution here, preserving the production UI call boundary.
 const worker=t.Worker;const {isolatedVerifierWorkerClass}=await import('./verifier-runtime.mjs');const NativeWorker=isolatedVerifierWorkerClass();t.Worker=class extends NativeWorker{set onmessage(handler){this.receive=handler;}get onmessage(){return event=>this.receive?.({data:copy(event.data)});}};
 try{await t.runNativeStage22Tests();}finally{t.Worker=worker;}
 const persisted=await r.store.readProject(t.current.job.JOB_ID);assert.equal(e.recordValue(persisted.projectData.deterministicResults.at(-1),'APPLICATION_DETERMINATION'),'SATISFIED');
});
const nativeProductObservations=[];
await check('Stage 22 UI executes every ready native test once and excludes future or external work',async()=>{
 const runner=extract('async function runNativeProductTests(','async function runNativeDeferredTest('),firstOnly=runner.replace('const items=nativeProductTests(stage);','const items=nativeProductTests(stage).slice(0,1);');
 assert.notEqual(firstOnly,runner,'NATIVE_STAGE22_BATCH_FAULT_ANCHOR_ORACLE');
 const observations=[];
 for(const fault of [true,false]){
  const f=t.routingFixture(),definition=copy(f.test);
  const add=(label,changes)=>{const row=copy(definition),id=e.allocateId(f.p,'tests');row.id=row.recordId=id;row.fields.TEST_ID=row.TEST_ID=id;row.source='SYNTHETIC_NATIVE_BATCH_ROUTING_FIXTURE';for(const [key,value]of Object.entries(changes)){row.fields[key]=copy(value);row[key]=copy(value);}if(row.fields.EXECUTION_MODE==='APPLICATION_DETERMINISTIC')row.fields.EXECUTABLE_SPEC_SHA256=row.EXECUTABLE_SPEC_SHA256=h.sha256Value(rt.normalizeSpec(row.fields.EXECUTABLE_SPEC));e.refreshRecordHashes(row,'tests');f.p.projectData.tests.push(row);return row;};
  const refuted=add('refuted',{EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'JOB'},{op:'ASSERT_EQ',value:'CONTROLLED_DIFFERENT_PROJECT_ID'}]}});
  const future=add('future',{TEST_TYPE:'ADVERSARIAL',VERIFICATION_PHASE:'FINAL_PRODUCT_ADVERSARIAL',EARLIEST_EXECUTABLE_STAGE:24,REQUIRED_BY_STAGE:24});
  const external=add('external',{EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'SYNTHETIC_UNAVAILABLE_EXTERNAL_TOOL',EXECUTABLE_KIND:'NONE',EXECUTABLE_SPEC_VERSION:'NONE',EXECUTABLE_SPEC:{},EXECUTABLE_INPUT_BINDINGS:{}});
  const expected=[{testId:f.test.id,determination:'SATISFIED'},{testId:refuted.id,determination:'VIOLATED'}].sort((a,b)=>a.testId.localeCompare(b.testId));
  await registerBytes(f.p,'Actual product bytes for the bounded multi-test routing fixture','product.json',{productId:f.product.id});
  const initial=await r.store.writeProject(f.p,copy({expectedProjectRevision:0,createOnly:true,incrementRevision:false}));t.current=initial;t.projects=copy([initial]);
  const selected=t.nativeStage22Tests().map(row=>row.testId).sort();assert.deepEqual(copy(selected),copy(expected.map(row=>row.testId).sort()),'NATIVE_STAGE22_READY_SET_ORACLE');
  assert(!selected.includes(future.id)&&!selected.includes(external.id),'NATIVE_STAGE22_NON_NATIVE_OR_FUTURE_ORACLE');
  const worker=t.Worker;const {isolatedVerifierWorkerClass}=await import('./verifier-runtime.mjs');const NativeWorker=isolatedVerifierWorkerClass();t.Worker=class extends NativeWorker{set onmessage(handler){this.receive=handler;}get onmessage(){return event=>this.receive?.({data:copy(event.data)});}};
  try{vm.runInContext(fault?firstOnly:runner,t);await t.runNativeProductTests(22);}finally{t.Worker=worker;vm.runInContext(runner,t);}
  const saved=await r.store.readProject(t.current.job.JOB_ID),observed=saved.projectData.deterministicResults.map(row=>({testId:String(e.recordValue(row,'TEST_ID')),determination:e.recordValue(row,'APPLICATION_DETERMINATION')})).sort((a,b)=>a.testId.localeCompare(b.testId));
  if(fault){assert.equal(observed.length,1,'NATIVE_STAGE22_BATCH_FAULT_SETUP_ORACLE');assert.throws(()=>assert.deepEqual(copy(observed),copy(expected),'NATIVE_STAGE22_ALL_READY_RESULTS_ORACLE'),/NATIVE_STAGE22_ALL_READY_RESULTS_ORACLE/);observations.push({caseId:'first-ready-only-controlled-fault',caughtAt:'NATIVE_STAGE22_ALL_READY_RESULTS_ORACLE',persistedResults:observed.length});continue;}
  assert.deepEqual(copy(observed),copy(expected),'NATIVE_STAGE22_ALL_READY_RESULTS_ORACLE');
  assert.equal(saved.projectData.adversarialResults.length,0,'NATIVE_STAGE22_FUTURE_RESULT_ORACLE');
  for(const row of saved.projectData.deterministicResults){assert.equal(row.stage,22);assert.equal(row.source,'APPLICATION_TEST_RUNTIME');}
  assert.equal(t.nativeStage22Tests().length,0,'NATIVE_STAGE22_ALREADY_EXECUTED_ORACLE');const before=h.sha256Value(saved);await t.runNativeProductTests(22);const repeated=await r.store.readProject(saved.job.JOB_ID);assert.equal(h.sha256Value(repeated),before,'NATIVE_STAGE22_RETRY_DUPLICATION_ORACLE');
  observations.push({caseId:'all-ready-native-results',expected,observed,futureTestId:future.id,externalTestId:external.id,noDuplicateRetry:true});
 }
 nativeProductObservations.push({checkId:'native-stage22-all-ready-batch',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:3586'],boundary:'Actual extracted UI runner -> isolated Test IR Worker -> application result recorder -> production transaction adapter store/read -> exact retry',expected:{readyNativeCount:2,outcomes:['SATISFIED','VIOLATED'],futureResults:0,externalResults:0,duplicateRetry:false,firstOnlyFaultDetected:true},observed:{readyNativeCount:2,outcomes:['SATISFIED','VIOLATED'],futureResults:0,externalResults:0,duplicateRetry:false,firstOnlyFaultDetected:true},cases:observations,passed:true,scopeLimit:'Explicit canonical routing fixture; no forced completed gates, prior-stage journey, actual browser, external tool or physical observation claimed.'});
});
await check('Stage 24 UI executes actual adversarial Test IR and owns only Stage 24 results and observations',async()=>{
 for(const outcome of ['SATISFIED','VIOLATED']){
  let f=t.routingFixture();
  let proofSubject=null,restoreClock=null;
  if(outcome==='VIOLATED'){
   // Use the maintained accepted Stage1–5 source, not forced completed gates.
   // Its exact proposition concerns the delivered VERIFIED file, so the proof
   // control executes that proposition's native file assertion.
   restoreClock=t.Date;const retained=await testIrAuthorPrerequisite(r),p=retained.p,schema=t.closedLoopWorkflowSchema,runtime={engine:e,schema,prompts:r.prompts,ingestion:r.ingestion};
   proofSubject=e.recordsForCurrentScope(p,'propositions')[0];assert(proofSubject,'NATIVE_STAGE24_CANONICAL_PROPOSITION_ORACLE');
   for(const family of ['tests','proofExpressions'])for(const row of e.recordsForCurrentScope(p,family)){row.active=false;e.refreshRecordHashes(row,family);}
   const fields={...f.test.fields,REQ_ID:e.recordValue(proofSubject,'REQUIREMENT_ID'),EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'FILE'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'ASSERT_EQ',value:'VERIFIED\n'}]},EXECUTABLE_INPUT_BINDINGS:{FILE:{kind:'ARTIFACT',filename:'result.txt'}},TARGET_PROPOSITION_IDS:[proofSubject.id],TEST_ROLE:'REQUIRED_PROOF',TEST_PROPOSITION_TEXT:e.recordValue(proofSubject,'PROPOSITION_TEXT'),SEMANTIC_COVERAGE_DISPOSITION:'EQUIVALENT'};
   const test=canonicalFixtureRecord(runtime,p,'tests',fields,{stage:6,scope:{instructionVersion:null,productId:null,productVersion:null},relationships:{REQ_ID:fields.REQ_ID}});f={p,test,product:null};
  }
  f.p.activeStage=24;
  for(const [key,value]of Object.entries({TEST_TYPE:'ADVERSARIAL',VERIFICATION_PHASE:'FINAL_PRODUCT_ADVERSARIAL',EARLIEST_EXECUTABLE_STAGE:24,REQUIRED_BY_STAGE:24})) {f.test.fields[key]=value;f.test[key]=value;}
  f.test.fields.EXECUTABLE_SPEC_SHA256=f.test.EXECUTABLE_SPEC_SHA256=h.sha256Value(rt.normalizeSpec(f.test.fields.EXECUTABLE_SPEC));
  e.refreshRecordHashes(f.test,'tests');
  // Import an actual independent review of the exact current test/expression.
  if(proofSubject){
   const schema=t.closedLoopWorkflowSchema,runtime={engine:e,schema,prompts:r.prompts,ingestion:r.ingestion},scope={...e.currentScope(f.p),instructionVersion:null,productId:null,productVersion:null},node={type:'LEAF',testId:f.test.id,requiredDisposition:'SATISFIED',truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT'};
   canonicalFixtureRecord(runtime,f.p,'proofExpressions',{TARGET_PROPOSITION_ID:proofSubject.id,PROPOSED_EXPRESSION:node,NORMALIZED_EXPRESSION:node,SEMANTIC_RATIONALE:'The exact delivered-file bytes are the controlling proposition.'},{scope,relationships:{TARGET_PROPOSITION_ID:proofSubject.id}});
   reviewProofFixture(runtime,f.p);
   f.product=canonicalFixtureRecord(runtime,f.p,'products',{PRODUCT_VERSION:'PRODUCT-V1',STATUS:'COMPLETED'},{stage:21});f.product.completionState='COMPLETED';e.refreshRecordHashes(f.product,'products');
   f.p.job.CURRENT_PRODUCT_ID=f.product.id;f.p.job.CURRENT_PRODUCT_VERSION='PRODUCT-V1';
  }
  await registerBytes(f.p,'Actual final product bytes',proofSubject?'result.txt':'product.json',{productId:f.product.id});
  const initial=await r.store.writeProject(f.p,copy({expectedProjectRevision:0,createOnly:true,incrementRevision:false}));t.current=initial;t.projects=copy([initial]);
  assert.equal(t.nativeProductTests(24).length,1,'NATIVE_STAGE24_ROUTE_ORACLE: the declared native adversarial operation must have one runnable test.');
  const worker=t.Worker;const {isolatedVerifierWorkerClass}=await import('./verifier-runtime.mjs');const NativeWorker=isolatedVerifierWorkerClass();t.Worker=class extends NativeWorker{set onmessage(handler){this.receive=handler;}get onmessage(){return event=>this.receive?.({data:copy(event.data)});}};
  try{
   if(outcome==='SATISFIED'){
    const runner=extract('async function runNativeProductTests(','async function runNativeDeferredTest('),fault=runner.replace("  if(!schema.NATIVE_PRODUCT_RESULT_CONTRACTS[stage]","  if(stage!==22)return;\n  if(!schema.NATIVE_PRODUCT_RESULT_CONTRACTS[stage]");assert.notEqual(fault,runner,'The controlled original Stage22-only UI dispatch must bind to its execution owner.');
    vm.runInContext(fault,t);await t.runNativeProductTests(24);const rejected=await r.store.readProject(t.current.job.JOB_ID);assert.throws(()=>assert(rejected.projectData.adversarialResults.length,'NATIVE_STAGE24_RESULT_ORACLE: missing persisted adversarial result'),/NATIVE_STAGE24_RESULT_ORACLE/,'Original Stage22-only dispatch must fail the final result oracle for its intended reason.');vm.runInContext(runner,t);
   }
   await t.runNativeProductTests(24);
  }finally{t.Worker=worker;}
  const saved=await r.store.readProject(t.current.job.JOB_ID),result=saved.projectData.adversarialResults.at(-1),observation=saved.projectData.observationRecords.at(-1),binding=JSON.parse(e.recordValue(observation,'RAW_OR_NATIVE_PROVENANCE'));
  assert(result,'NATIVE_STAGE24_RESULT_ORACLE: the UI must persist an actual adversarial result.');assert.equal(result.stage,24);assert.equal(e.recordValue(result,'APPLICATION_DETERMINATION'),outcome);assert.equal(e.effectiveDetermination('adversarialResults',result,f.test,saved),outcome);const gate=e.gate(24,saved);assert.equal(gate.reasons.some(reason=>/Adversarial reviewer independence is not established|accepted response is required|Adversarial verification found/.test(reason)),outcome==='VIOLATED','NATIVE_STAGE24_GATE_ORACLE: native results must use their actual outcome and current application provenance.');
  assert.equal(saved.projectData.deterministicResults.length,0);assert.equal(observation.stage,24);assert.equal(binding.stage,24);assert.equal(binding.resultCollection,'adversarialResults');assert.equal(binding.resultId,result.id);
  let currentProofStatus=null,changedTestProofStatus=null;if(outcome==='VIOLATED'){assert(saved.projectData.entailmentReviews.some(row=>row.source==='APPLICATION_TEST_RUNTIME'&&e.recordValue(row,'TARGET_PROPOSITION_ID')===proofSubject.id&&e.recordValue(row,'OBSERVATION_ID')===observation.id),'NATIVE_STAGE24_PROOF_AUTHORITY_ORACLE: actual native execution must derive its reviewed entailment.');currentProofStatus=e.propositionState(saved,proofSubject).status;assert.equal(currentProofStatus,'VIOLATED');const altered=copy(saved);const changedTest=altered.projectData.tests.find(row=>row.id===f.test.id);changedTest.fields.EXECUTABLE_SPEC.steps.find(step=>step.op==='ASSERT_EQ').value='A_CHANGED_TEST';changedTest.EXECUTABLE_SPEC=changedTest.fields.EXECUTABLE_SPEC;e.refreshRecordHashes(changedTest,'tests');changedTestProofStatus=e.propositionState(altered,proofSubject).status;assert.equal(changedTestProofStatus,'UNDETERMINED','NATIVE_STAGE24_CURRENTNESS_ORACLE: changed executable semantics must revoke proof consumer authority.');}
  nativeProductObservations.push({checkId:'native-stage24-'+outcome.toLowerCase(),requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:3603'],boundary:'actual UI runner → isolated Test IR worker → application result/proof observation → project storage reload',expected:{stage:24,resultCollection:'adversarialResults',determination:outcome,deterministicResultCount:0,currentProofStatus:outcome==='VIOLATED'?'VIOLATED':null,changedTestProofStatus:outcome==='VIOLATED'?'UNDETERMINED':null},observed:{stage:result.stage,resultCollection:binding.resultCollection,determination:e.recordValue(result,'APPLICATION_DETERMINATION'),deterministicResultCount:saved.projectData.deterministicResults.length,currentProofStatus,changedTestProofStatus},passed:true,...(outcome==='VIOLATED'?{violation:'exact delivered-file assertion',accepted:false}:{})});
  if(restoreClock)t.Date=restoreClock;
 }
});
// Reuse the maintained accepted prerequisite and current ingestion owners.
// Keep this canonical-input import fixture independent of unrelated verifier
// module bodies and their evolving imports.
await check('Canonical-value bindings survive response validation and commit',async()=>{
 const priorClock=t.Date,{p}=await testIrAuthorPrerequisite(r),schema=t.closedLoopWorkflowSchema;
 try{
  const pr=r.prompts.reserveAndBuildPromptRecord(p,6,{operation:'COMPLETE'}).prompt,entry=e.canonicalTestBindingCatalog(p)['JOB.JOB_ID'];
  const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:6,operation:'COMPLETE',promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,responseType:'DATA_PROPOSAL',humanInputRequests:[],humanAuthorityCandidates:[],stageData:{},records:{tests:[recordProposal(schema,'tests',{tempKey:'canonical',overrides:{EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_INPUT_BINDINGS:{JOB:{kind:'CANONICAL_VALUE',canonicalKey:'JOB.JOB_ID',valueSha256:entry.valueSha256}},EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'JOB'},{op:'ASSERT_EQ',value:p.job.JOB_ID}]},ARTIFACT_REQUIREMENTS:'NONE',VERIFICATION_PHASE:'FINAL_PRODUCT_DETERMINISTIC',EARLIEST_EXECUTABLE_STAGE:22,REQUIRED_BY_STAGE:22,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true}})]},evidence:[evidence('canonical-input-fixture')],unresolved:[],warnings:[],attachments:[]};
  const options={stage:6,promptRecord:pr,transport:copy({authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce})},prepared=r.ingestion.prepare(p,{...options,text:JSON.stringify(envelope)});
  assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));
  // Sections 14.6 and 23.1: Stage 06 refuses a native route the application has no operation for, where the test is
  // admitted. Codes, paths and messages are literals; the registered pairs and a scheduled execution test stay admissible.
  const nativeRoute=changes=>{const candidate=structuredClone(envelope);Object.assign(candidate.records.tests[0].fields,changes);return r.ingestion.prepare(p,{...options,text:JSON.stringify(candidate)}).validation;};
  for(const [caseId,changes,subject]of [
   ['per-run',{VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false},'a per-run test'],
   ['final-product-meaning',{TEST_TYPE:'MEANING',VERIFICATION_PHASE:'FINAL_PRODUCT_MEANING',EARLIEST_EXECUTABLE_STAGE:23,REQUIRED_BY_STAGE:23},'a MEANING test in FINAL_PRODUCT_MEANING']
  ]){const refused=nativeRoute(changes);assert.equal(refused.valid,false,'NATIVE_ROUTE_ADMISSION_ORACLE: '+caseId+' was admitted.');assert.deepEqual(JSON.parse(JSON.stringify(refused.issues)).map(issue=>[issue.code,issue.path,issue.message]),[['UNSUPPORTED_NATIVE_TEST_ROUTE','/records/tests/0/fields/EXECUTION_MODE','The application has no native operation for '+subject+'. It runs APPLICATION_DETERMINISTIC only for DETERMINISTIC tests in FINAL_PRODUCT_DETERMINISTIC and ADVERSARIAL tests in FINAL_PRODUCT_ADVERSARIAL, or as the execution test of a scheduled failure or regression definition. Declare the exact non-native execution route for this test.']],'NATIVE_ROUTE_ADMISSION_REASON_ORACLE: '+caseId);}
  for(const [caseId,changes]of [['final-product-adversarial',{TEST_TYPE:'ADVERSARIAL',VERIFICATION_PHASE:'FINAL_PRODUCT_ADVERSARIAL',EARLIEST_EXECUTABLE_STAGE:24,REQUIRED_BY_STAGE:24}],['scheduled-execution-test',{VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:false}]])assert.deepEqual(JSON.parse(JSON.stringify(nativeRoute(changes).issues)),[],'NATIVE_ROUTE_ADMISSION_CONTROL_ORACLE: '+caseId);
  const committed=r.ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'SYNTHETIC_IMPORT_OPERATOR',replacementConfirmation:r.ingestion.acceptanceImpact(prepared.project,prepared.proposal.proposalId)}),test=committed.project.projectData.tests.at(-1),binding=e.recordValue(test,'EXECUTABLE_INPUT_BINDINGS').JOB;
  envelope.records.externalCapabilities=[{tempKey:'forged',fields:{CAPABILITY_CLAIM:'CAD_TOOL',AUTHORIZED:true,PERMISSIONS_READY:true,INPUTS_TRANSFERABLE:true,ROUTE_USABLE:true,EVIDENCE_OBTAINABLE:true},relationships:{},evidenceRefs:[]}];
  const forged=r.ingestion.prepare(p,{...options,text:JSON.stringify(envelope)});
  assert.equal(binding.kind,'CANONICAL_VALUE');assert.equal(binding.valueSha256,entry.valueSha256);assert.equal(forged.validation.valid,false);assert(forged.validation.issues.some(issue=>issue.path.includes('externalCapabilities')));
 }finally{t.Date=priorClock;}
});
console.log(JSON.stringify({verificationRouting:'PASS',unsupportedNativePlanner,focusedNativeProductControls:nativeProductControlsOnly,verificationObservations:[...verificationObservations,...nativeProductObservations],checks:checks.length,results:checks,actualStorageAdapter:true,actualStorageWorker:false,basis:'ISOLATED_PRODUCTION_ROUTING_RUNTIME_UI_COMMANDS_AND_STORAGE_ADAPTER'}));
