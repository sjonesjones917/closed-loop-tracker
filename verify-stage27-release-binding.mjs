import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {reservedReleasePrerequisiteFixture,acceptReservedSemanticFixture,reviewReleaseAuditsFixture,assertReleaseSemanticPrerequisites} from './test-release-semantic-fixture.mjs';
import {recordProposal,evidence} from './test-fixtures.mjs';

if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
if(!globalThis.Event)globalThis.Event=class Event{constructor(type){this.type=type;}};
if(!globalThis.dispatchEvent)globalThis.dispatchEvent=()=>true;
const runtimeFiles=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'];
for(const file of runtimeFiles)createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});

const core=globalThis.closedLoopCore;
const engine=globalThis.closedLoopWorkflowEngine;
const hash=globalThis.closedLoopHash;
const schema=globalThis.closedLoopWorkflowSchema,prompts=globalThis.closedLoopPromptEngine,ingestion=globalThis.closedLoopResponseIngestion;
const runtime={core,engine,schema,prompts,ingestion};

function fixture(jobId,{semanticPrerequisites=true}={}){
  const p=semanticPrerequisites?reservedReleasePrerequisiteFixture(runtime,jobId):core.createBlankState(jobId);
  engine.ensureShape(p);p.activeStage=27;p.job.CURRENT_STAGE='27';
  if(!semanticPrerequisites)for(let stage=1;stage<=26;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
  // The scope reference is intentionally not a completed product execution.
  for(const product of engine.recordsForCurrentScope(p,'products'))product.completionState='PENDING';
  p.projectData.acceptedChanges.push({changeId:`CHANGE-${jobId}`,stage:27,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'ADVISORY_REVIEW',scope:engine.currentScope(p)});
  return p;
}
const assertSemanticPrerequisites=p=>assertReleaseSemanticPrerequisites(runtime,p);
const reviewAudits=p=>reviewReleaseAuditsFixture(runtime,p);

// The former fixture cannot manufacture completed prerequisite authority by
// assigning stage status. This control fails at the actual shared gate reason.
{
  const p=fixture('JOB-STAGE27-MISSING-SEMANTIC-PREREQUISITES',{semanticPrerequisites:false});
  engine.recordReleaseDetermination(p);p.stages[26].status='COMPLETE';p.stages[26].gate={complete:true,blocked:false,reasons:[]};
  const gate=engine.gate(27,p);assert.equal(gate.complete,false,'RELEASE_SEMANTIC_PREREQUISITE_ORACLE: bare completed flags passed');
  assert.deepEqual(gate.reasons,['Current semantic author provenance and reviewed targets are required.']);
}

function injectRelease(p,{determination='ACCEPTED',releaseEvidenceSha256='fabricated'}={}){
  const binding=engine.releaseBinding(p),id='RELEASE-INJECTED';
  const fields={RELEASE_ID:id,DETERMINATION:determination,PRODUCT_ID:binding.productId,BASELINE_ID:binding.baselineId,CONTROLLING_EVIDENCE:releaseEvidenceSha256};
  const record={id,stage:27,active:true,scope:engine.currentScope(p),source:'APPLICATION_DERIVATION',derivationKey:'stage27.release',releaseEvidenceSha256,fields:{...fields},...fields};
  engine.refreshRecordHashes(record,'releaseRecords');
  p.projectData.releaseRecords.push(record);
  return record;
}

// Invalid fixture 1: a favorable release record that contradicts the current application
// calculation must not satisfy Stage 27 merely because its enum is valid.
{
  const p=fixture('JOB-STAGE27-FABRICATED');
  assertSemanticPrerequisites(p);
  const binding=engine.releaseBinding(p);
  assert.equal(binding.metrics.productOk,false,'Missing product evidence must normalize to boolean false.');
  assert.equal(binding.determination,'BLOCKED','The intentionally incomplete fixture must calculate BLOCKED.');
  // Section34.3 binds actual canonical inputs, not just aggregate counts and
  // record IDs. The previous ad-hoc digest oracle could not detect a changed
  // source whose aggregate disposition remained BLOCKED.
  assert.equal(binding.canonicalInput.calculation,'stage27.release/4');
  assert.equal(binding.canonicalInput.derivationId,'closed-loop-derivation/stage27-release/4');
  assert.equal(binding.canonicalInput.sourceBinding.projection,'REGISTERED_RELEASE_SOURCE/1');
  assert.equal(binding.evidenceDigest,hash.sha256Value(binding.canonicalInput),'Release evidence digest does not bind the retained canonical calculation input.');
  for(const family of ['processAudits','productAudits'])for(const audit of engine.recordsForCurrentScope(p,family)){
    const source=binding.canonicalInput.sourceBinding.records.find(row=>row.family===family&&row.id===engine.recordId(audit,family));
    assert(source,'Release source receipt omitted the actual current '+family+' record.');
    assert.equal(source.sha256,hash.recordSha256(audit),'Release source receipt used a label instead of the actual canonical '+family+' hash.');
  }
  injectRelease(p,{determination:'ACCEPTED',releaseEvidenceSha256:binding.evidenceDigest});
  assert.equal(engine.gate(27,p).complete,false,'Stage 27 accepted a release record that contradicts the current application calculation.');
  assert.deepEqual(engine.gate(27,p).reasons,['The current release determination is not bound to the exact application-calculated release evidence, disposition, product, and baseline identities.']);
  assertSemanticPrerequisites(p);
  p.projectData.releaseRecords.length=0;
  const calculated=engine.recordReleaseDetermination(p);
  assert.equal(calculated.DETERMINATION,'BLOCKED','CALCULATE_RELEASE must fail closed as BLOCKED instead of throwing on incomplete evidence.');
  assert.equal(calculated.source,'APPLICATION_DERIVATION');
  assert.equal(calculated.derivationKey,'stage27.release');
  assert.equal(calculated.releaseEvidenceSha256,engine.releaseBinding(p).evidenceDigest,'Calculated release record is not bound to current evidence.');
}

// Invalid fixture 2: a previously application-calculated release becomes stale after any
// release-evidence dependency changes and must remain rejected until the same mechanism recalculates it.
{
  const p=fixture('JOB-STAGE27-STALE');
  assertSemanticPrerequisites(p);
  const auditInputScope=engine.clone(engine.recordsForCurrentScope(p,'processAudits').at(-1).scope);
  const first=engine.recordReleaseDetermination(p);
  p.stages[26].status='COMPLETE';p.stages[26].gate={complete:true,blocked:false,reasons:[]};
  assert.equal(engine.gate(27,p).complete,true,'Current application-derived release binding failed Stage 27.');
  assert.equal(engine.recordReleaseDetermination(p).RELEASE_ID,first.RELEASE_ID,'Exact release recalculation retry is not idempotent.');
  const absentReceipt=engine.clone(first);delete absentReceipt.derivationReceipt;
  assert.equal(engine.releaseRecordMatchesBinding(absentReceipt,engine.releaseBinding(p)),false,'A missing application derivation receipt remained current.');
  const unrelatedHistory=engine.clone(p);unrelatedHistory.projectData.history.push({eventId:'SYNTHETIC-UNRELATED-HISTORY',type:'SYNTHETIC_REVIEW_NOTE'});unrelatedHistory.revision++;
  assert.equal(engine.releaseRecordMatchesBinding(first,engine.releaseBinding(unrelatedHistory)),true,'Unrelated History or project revision invalidated the current release calculation.');
  // This is an isolated canonical-source fault, not a reauthorized audit or a
  // full release bypass. Unknown extension data is part of CANONICAL_RECORD.
  const changedSource=engine.clone(p),audit=engine.recordsForCurrentScope(changedSource,'processAudits')[0],beforeSource=engine.releaseBinding(changedSource);
  audit.syntheticRetainedSourceNote='Changed canonical extension while the release metric values remain identical.';engine.refreshRecordHashes(audit,'processAudits');
  const afterSource=engine.releaseBinding(changedSource);
  assert.deepEqual(afterSource.metrics,beforeSource.metrics,'The changed-source control did not hold aggregate release metrics constant.');
  assert.notEqual(afterSource.evidenceDigest,beforeSource.evidenceDigest,'Changed actual source data was hidden by unchanged aggregate metrics and record IDs.');
  assert.equal(engine.releaseRecordMatchesBinding(first,afterSource),false,'Changed source data retained a current release receipt.');
  const beforeHash=first.releaseEvidenceSha256;
  // Reauthor/review the current audit through real custody. Reintroduce the
  // formerly calculated record as a controlled stale-input counterexample;
  // missing predecessor authority or automatic invalidation cannot mask it.
  p.stages[25].status='COMPLETE';p.stages[25].gate={complete:true,blocked:false,reasons:[]};
  for(const[key,field]of Object.entries({baselineId:'CURRENT_BASELINE_ID',productId:'CURRENT_PRODUCT_ID',productVersion:'CURRENT_PRODUCT_VERSION',deliveryCandidateSetId:'CURRENT_DELIVERY_CANDIDATE_SET_ID'}))p.job[field]=auditInputScope[key];
  for(const product of engine.recordsForCurrentScope(p,'products'))product.completionState='COMPLETED';
  acceptReservedSemanticFixture(runtime,p,26,'COMPLETE',null,Object.fromEntries(['baselineId','productId','productVersion','deliveryCandidateSetId'].map(key=>[key,auditInputScope[key]])));
  reviewAudits(p);assertSemanticPrerequisites(p);
  for(const product of engine.recordsForCurrentScope(p,'products'))product.completionState='PENDING';
  const mutated=engine.releaseBinding(p);
  assert.notEqual(mutated.evidenceDigest,beforeHash,'The dependency mutation did not change release evidence.');
  const stale=engine.clone(first);stale.active=true;stale.validity='CURRENT';delete stale.invalidatedBy;delete stale.supersededBy;
  stale.scope={...engine.currentScope(p),releaseId:first.RELEASE_ID,productId:mutated.productId,baselineId:mutated.baselineId};engine.refreshRecordHashes(stale,'releaseRecords');
  p.projectData.releaseRecords=p.projectData.releaseRecords.filter(record=>record.id!==stale.id);p.projectData.releaseRecords.push(stale);p.job.CURRENT_RELEASE_ID=stale.id;
  const staleGate=engine.gate(27,p);assert.equal(staleGate.complete,false,'Stale release evidence passed Stage 27 after dependency mutation.');
  assert.deepEqual(staleGate.reasons,['The current release determination is not bound to the exact application-calculated release evidence, disposition, product, and baseline identities.']);
  p.stages[26].status='COMPLETE';p.stages[26].gate={complete:true,blocked:false,reasons:[]};
  const repaired=engine.recordReleaseDetermination(p);
  p.stages[26].status='COMPLETE';p.stages[26].gate={complete:true,blocked:false,reasons:[]};
  assert.notEqual(repaired.RELEASE_ID,first.RELEASE_ID,'Changed release evidence reused the stale release identity.');
  assert.equal(repaired.releaseEvidenceSha256,engine.releaseBinding(p).evidenceDigest,'Recalculated release record is not current-bound.');
  assert.equal(engine.gate(27,p).complete,true,'The same Stage 27 mechanism did not progress after exact recalculation.');
}

// ADVISORY_REVIEW is optional and non-gating. Stage 27 must route to application-owned release
// calculation when no advisory response exists. Pass the exact stage to the real structured-action API.
{
  const p=fixture('JOB-STAGE27-NO-ADVISORY');
  p.projectData.acceptedChanges=p.projectData.acceptedChanges.filter(change=>Number(change.stage)!==27);
  assertSemanticPrerequisites(p);
  const next=engine.operationalNextAction(p,27);
  const explanation=String(next.explanation||'');
  assert.equal(next.actionType,'CALCULATE_RELEASE','Optional Stage 27 advisory review incorrectly gates application release calculation.');
  assert.doesNotMatch(explanation,/advisory[^.]*accepted/i,'Stage 27 operator text falsely claims the optional advisory review was accepted when none exists.');
  assert.match(explanation,/application-owned/i,'Stage 27 operator text must identify application ownership of release calculation.');
  assert.match(explanation,/optional[^.]*not required[^.]*non-gating/i,'Stage 27 operator text must explicitly preserve optional, not-required, non-gating advisory semantics.');
  const calculated=engine.recordReleaseDetermination(p);
  assert.equal(calculated.DETERMINATION,'BLOCKED');
  assert.equal(calculated.releaseEvidenceSha256,engine.releaseBinding(p).evidenceDigest);
}

// The structured next-action path is derived UI state. Passing a later stage through the shared
// wrapper must not mutate canonical proof obligations merely to construct a label.
{
  const p=fixture('JOB-STAGE27-NEXT-ACTION-PURITY');
  p.projectData.proofObligations.push({
    id:'PROOF-ACTION-PURITY',stage:6,active:true,validity:'CURRENT',scope:engine.currentScope(p),
    fields:{PROOF_OBLIGATION_ID:'PROOF-ACTION-PURITY'}
  });
  const before=hash.stableStringify(p.projectData.proofObligations);
  engine.operationalNextAction(p,30);
  assert.equal(hash.stableStringify(p.projectData.proofObligations),before,'Structured next-action derivation mutated canonical proof obligations.');
}

// Release precedence is exact: sufficient mandatory refutation controls over simultaneous blockers.
assert.equal(engine.selectReleaseDisposition({refutedMandatoryCount:1,blockingConditionCount:9}),'REJECTED');
assert.equal(engine.selectReleaseDisposition({refutedMandatoryCount:0,blockingConditionCount:1}),'BLOCKED');
assert.equal(engine.selectReleaseDisposition({refutedMandatoryCount:0,blockingConditionCount:0}),'ACCEPTED');

// Isolated declaration-shape controls do not manufacture affirmative evidence.
// The full-cycle owner separately exercises real accepted release proof inputs.
const releaseProofShapeCases=[];
for(const normativeClass of ['MANDATORY','CONDITIONAL','UNKNOWN']){
 const p=core.createBlankState('JOB-RELEASE-PROOF-SHAPE-'+normativeClass);engine.ensureShape(p);
 const fields={REQ_ID:'REQ-DECLARATION-CONTROL',MANDATORY_OPTIONAL_STATUS:normativeClass},requirement=engine.clone({id:fields.REQ_ID,fields,...fields});
 const proof=engine.releaseRequirementProof(p,requirement,27);
 assert.equal(proof.classification,'UNDETERMINED','RELEASE_MISSING_PRIMARY_SHAPE_ORACLE');
 assert.equal(proof.reasons.some(reason=>reason.includes('normative class')),normativeClass==='UNKNOWN','RELEASE_ACTIVATED_CONDITIONAL_CLASS_ORACLE');
 assert(proof.reasons.includes('Exactly one current primary proposition is required.'));
 releaseProofShapeCases.push({caseId:'RELEASE-PROOF-DECLARATION-'+normativeClass,result:'PASS',affirmativeEvidence:false});
}

// Stage 27 ADVISORY_REVIEW is optional and non-gating, so it accepts only a
// DATA_PROPOSAL. A BLOCKED, HUMAN_INPUT_REQUIRED or EXECUTION_FAILED reply is
// refused before the operator can accept it and creates no blocker, question
// or execution failure; every other external operation keeps all four types.
const ADVISORY_RESPONSE_TYPE_MESSAGE=type=>`Response type ${type} is not permitted for Stage 27 ADVISORY_REVIEW; it is optional and non-gating and accepts only DATA_PROPOSAL. Record concerns in releaseGateReviews.`;
function advisoryEnvelope(rt,p,responseType){
  const {prompt}=rt.prompts.reserveAndBuildPromptRecord(p,27,{operation:'ADVISORY_REVIEW'});
  const envelope={schema:rt.schema.RESPONSE_SCHEMA,contractProfileId:rt.schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:27,operation:'ADVISORY_REVIEW',promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,scope:prompt.scope,responseType,humanInputRequests:[],stageData:{},records:{},evidence:[evidence('stage27-advisory-review')],unresolved:[],warnings:[],attachments:[]};
  if(responseType==='DATA_PROPOSAL')envelope.records={releaseGateReviews:[recordProposal(rt.schema,'releaseGateReviews',{tempKey:'advisory'})]};
  if(responseType==='BLOCKED')envelope.unresolved=[{temporaryKey:'blocked',kind:'MISSING_EVIDENCE',description:'Release evidence looks incomplete.',whyBlocking:'The advisory reviewer saw missing evidence.',affectedStageFields:[],affectedRecords:[],blocking:true}];
  if(responseType==='EXECUTION_FAILED')envelope.unresolved=[{temporaryKey:'failed',kind:'TOOL_FAILURE',description:'The review tool failed.',whyBlocking:'No review could run.',affectedStageFields:[],affectedRecords:[],blocking:true}];
  if(responseType==='HUMAN_INPUT_REQUIRED')envelope.humanInputRequests=[{temporaryKey:'q',question:'Should the release wait?',whyRequired:'The advisory reviewer wants an owner decision.',answerType:'TEXT',affectedStageFields:[],affectedRecords:[],allowedValues:[],blocking:true}];
  return {prompt,prepared:rt.ingestion.prepare(p,{stage:27,text:JSON.stringify(envelope),promptRecord:prompt,transport:{packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}})};
}
const releaseState=p=>{const q=engine.clone(p),{checkedAt:_checkedAt,...gate}=engine.gate(27,q),metrics=engine.releaseMetrics(q);return hash.stableStringify({gate,determination:metrics.determination,blockerIds:metrics.blockerIds,openBlockers:engine.openBlockers(q,27).map(row=>engine.recordId(row,'blockers'))});};
const advisoryResponseTypeCases=[];
{
  const op=schema.STAGE_OPERATION_REGISTRY['27:ADVISORY_REVIEW'];
  assert.deepEqual([...op.responseTypes],['DATA_PROPOSAL'],'ADVISORY_RESPONSE_TYPE_REGISTRY_ORACLE');
  assert.deepEqual([...schema.operationContract(27,'ADVISORY_REVIEW').responseTypes],['DATA_PROPOSAL'],'ADVISORY_RESPONSE_TYPE_CONTRACT_ORACLE');
  const others=Object.entries(schema.STAGE_OPERATION_REGISTRY).filter(([key,item])=>item.acceptsExternalResponse&&key!=='27:ADVISORY_REVIEW');
  assert(others.length>0,'ADVISORY_RESPONSE_TYPE_POPULATION_ORACLE');
  for(const [key,item]of others){
    assert.deepEqual([...item.responseTypes],[...schema.RESPONSE_TYPES],`External operation ${key} lost a permitted response type.`);
    const [stage,operation]=key.split(':');assert.deepEqual([...prompts.responseContractDescriptor(Number(stage),operation).responseTypes],[...schema.RESPONSE_TYPES],`Published contract for ${key} lost a permitted response type.`);
  }
  assert.deepEqual([...prompts.responseContractDescriptor(27,'ADVISORY_REVIEW').responseTypes],['DATA_PROPOSAL'],'ADVISORY_PUBLISHED_RESPONSE_TYPE_ORACLE');
  const base=reservedReleasePrerequisiteFixture(runtime,'JOB-STAGE27-ADVISORY-RESPONSE-TYPES');
  const {prompt:advisoryPrompt}=advisoryEnvelope(runtime,engine.clone(base),'DATA_PROPOSAL');
  assert(advisoryPrompt.prompt.includes('Return DATA_PROPOSAL only; record concerns, missing evidence or blockers in releaseGateReviews'),'ADVISORY_INSTRUCTION_RESPONSE_TYPE_ORACLE');
  assert.equal(advisoryPrompt.promptEngineVersion,'closed-loop-prompt-engine/instruction-wording-20261116','The Stage 27 advisory instruction changed without a new prompt generation step.');
  // Control: the same reply refused by the existing response-type check.
  const control=advisoryEnvelope(runtime,engine.clone(base),'NOT_A_RESPONSE_TYPE').prepared;
  assert.deepEqual(control.validation.issues.map(item=>item.code),['INVALID_RESPONSE_TYPE'],'ADVISORY_REFUSAL_CONTROL_ORACLE');
  const before=releaseState(control.project);
  for(const responseType of ['BLOCKED','HUMAN_INPUT_REQUIRED','EXECUTION_FAILED']){
    const p=engine.clone(base),counts=q=>['blockers','questions','executionFailures','acceptedChanges','responseProposals'].map(name=>(q.projectData[name]||[]).length).join(',');
    const prior=counts(p),{prepared}=advisoryEnvelope(runtime,p,responseType);
    assert.equal(prepared.validation.valid,false,`Stage 27 advisory ${responseType} was admitted.`);
    assert.deepEqual(prepared.validation.issues.map(item=>[item.code,item.path,item.message]),[['INVALID_RESPONSE_TYPE','/responseType',ADVISORY_RESPONSE_TYPE_MESSAGE(responseType)]],`Stage 27 advisory ${responseType} refusal changed.`);
    assert.equal(prepared.proposal?.status==='PENDING_OPERATOR_REVIEW',false,`Stage 27 advisory ${responseType} became acceptable.`);
    const after=prepared.project||p;
    assert.equal(engine.openBlockers(after,27).length,engine.openBlockers(base,27).length,`Stage 27 advisory ${responseType} created a blocker.`);
    assert.equal(counts(after).split(',').slice(0,4).join(','),prior.split(',').slice(0,4).join(','),`Stage 27 advisory ${responseType} created a blocker, question, failure or accepted change.`);
    assert.equal(releaseState(after),before,`Stage 27 advisory ${responseType} changed the gate or release determination.`);
    advisoryResponseTypeCases.push({caseId:'ADVISORY-REFUSED-'+responseType,result:'PASS'});
  }
  {
    const p=engine.clone(base),{prepared}=advisoryEnvelope(runtime,p,'DATA_PROPOSAL');
    assert.equal(prepared.validation.valid,true,'ADVISORY_DATA_PROPOSAL_ORACLE: '+JSON.stringify(prepared.validation.issues));
    const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{replacementConfirmation:ingestion.acceptanceImpact(prepared.project,prepared.proposal.proposalId)});
    assert.equal(committed.acceptedChange.responseType,'DATA_PROPOSAL');
    assert.equal(engine.releaseBinding(engine.clone(committed.project)).evidenceDigest,engine.releaseBinding(engine.clone(prepared.project)).evidenceDigest,'An accepted advisory review changed the release binding.');
    assert.deepEqual(JSON.parse(releaseState(committed.project)).blockerIds,JSON.parse(before).blockerIds,'An accepted advisory review changed release blockers.');
    advisoryResponseTypeCases.push({caseId:'ADVISORY-DATA-PROPOSAL-ACCEPTED',result:'PASS'});
  }
  {
    // A BLOCKED advisory proposal stored by a build without this refusal is
    // revalidated at acceptance and fails as a stale proposal.
    const removed="  else if(stageNumber===27&&expectedOperation==='ADVISORY_REVIEW'&&!safe(operationContract?.responseTypes).includes(envelope.responseType))";
    const source=fs.readFileSync('response-ingestion.js','utf8');assert.equal(source.split(removed).length,2,'ADVISORY_PRIOR_BUILD_FIXTURE_ORACLE');
    const prior=createVerifierRuntime.withNativeGlobal({crypto:globalThis.crypto,Event:globalThis.Event,dispatchEvent:()=>true,console,setTimeout,clearTimeout,queueMicrotask,TextEncoder,TextDecoder});
    for(const file of runtimeFiles)createVerifierRuntime.loadScript(prior,file==='response-ingestion.js'?source.replace(removed,'  else if(false)'):fs.readFileSync(file,'utf8'),{filename:file});
    const priorRuntime={core:prior.closedLoopCore,engine:prior.closedLoopWorkflowEngine,schema:prior.closedLoopWorkflowSchema,prompts:prior.closedLoopPromptEngine,ingestion:prior.closedLoopResponseIngestion};
    const p=priorRuntime.engine.clone(base),{prepared}=advisoryEnvelope(priorRuntime,p,'BLOCKED');
    assert.equal(prepared.validation.valid,true,'ADVISORY_PRIOR_BUILD_PENDING_ORACLE: '+JSON.stringify(prepared.validation.issues));
    const stored=JSON.parse(JSON.stringify(prepared.project)),storedBefore=releaseState(stored);
    assert.throws(()=>ingestion.commit(stored,prepared.proposal.proposalId,{replacementConfirmation:ingestion.acceptanceImpact(stored,prepared.proposal.proposalId)}),error=>error.code==='STALE_PROPOSAL'&&safe(error.issues).some(item=>item.code==='INVALID_RESPONSE_TYPE'),'A stored advisory BLOCKED proposal was accepted.');
    assert.equal(engine.openBlockers(stored,27).length,engine.openBlockers(base,27).length,'A refused stored advisory proposal created a blocker.');
    assert.equal(releaseState(stored),storedBefore,'A refused stored advisory proposal changed the release state.');
    advisoryResponseTypeCases.push({caseId:'ADVISORY-STORED-BLOCKED-STALE',result:'PASS'});
  }
  {
    // The generated advisory prompt and its published contract name no reply
    // type the ingestion refuses: every rule follows the operation's own list.
    // Only the release-state sentence may use the word BLOCKED, as a state.
    const refusedNames=rt=>{
      const p=rt.engine.clone(base),{prompt}=rt.prompts.reserveAndBuildPromptRecord(p,27,{operation:'ADVISORY_REVIEW'}),descriptor=rt.prompts.responseContractDescriptor(27,'ADVISORY_REVIEW'),permitted=[...rt.schema.operationContract(27,'ADVISORY_REVIEW').responseTypes];
      const text=(JSON.stringify(prompt)+JSON.stringify(descriptor)).split('ACCEPTED, REJECTED, or BLOCKED release result').join(''),refused=value=>rt.schema.RESPONSE_TYPES.filter(type=>!permitted.includes(type)&&new RegExp('\\b'+type+'\\b').test(value));
      // The download package's action contracts come from the shared handoff policy.
      const policy=rt.engine.handoffActionPolicy(p,prompt),actionText=JSON.stringify(policy.actionContracts)+JSON.stringify(policy.instruction);
      return {permitted:[...permitted],ruleTypes:[...Object.keys(descriptor.envelope?.responseTypeRules||{})],named:[...refused(text)],actionContracts:policy.actionContracts.length,actionNamed:[...refused(actionText)]};
    };
    const current=refusedNames(runtime);
    assert.deepEqual(current.permitted,['DATA_PROPOSAL'],'ADVISORY_PROMPT_PERMITTED_TYPES_ORACLE');
    assert.deepEqual(current.ruleTypes,['DATA_PROPOSAL'],'ADVISORY_PROMPT_RESPONSE_TYPE_RULES_ORACLE');
    assert.deepEqual(current.named,[],'ADVISORY_PROMPT_NAMES_REFUSED_TYPE_ORACLE: '+current.named.join(', '));
    assert.equal(current.actionContracts,1,'ADVISORY_PACKAGE_ACTION_CONTRACT_PRESENT_ORACLE');
    assert.deepEqual(current.actionNamed,[],'ADVISORY_PACKAGE_ACTION_NAMES_REFUSED_TYPE_ORACLE: '+current.actionNamed.join(', '));
    // Built-in fault: restoring the shared reply-type, stop and recovery text
    // for this operation must be caught.
    const guard="  if(types.length!==1||types[0]!=='DATA_PROPOSAL')return null;";
    const source=fs.readFileSync('prompt-engine.js','utf8');assert.equal(source.split(guard).length,2,'ADVISORY_PROMPT_FAULT_FIXTURE_ORACLE');
    const policyGuard="replyTypes.length===1&&replyTypes[0]==='DATA_PROPOSAL'?",engineSource=fs.readFileSync('workflow-engine.js','utf8');assert.equal(engineSource.split(policyGuard).length,2,'ADVISORY_PACKAGE_FAULT_FIXTURE_ORACLE');
    const faulty=createVerifierRuntime.withNativeGlobal({crypto:globalThis.crypto,Event:globalThis.Event,dispatchEvent:()=>true,console,setTimeout,clearTimeout,queueMicrotask,TextEncoder,TextDecoder});
    for(const file of runtimeFiles)createVerifierRuntime.loadScript(faulty,file==='prompt-engine.js'?source.replace(guard,'  return null;'):file==='workflow-engine.js'?engineSource.replace(policyGuard,'false?'):fs.readFileSync(file,'utf8'),{filename:file});
    const faultResult=refusedNames({core:faulty.closedLoopCore,engine:faulty.closedLoopWorkflowEngine,schema:faulty.closedLoopWorkflowSchema,prompts:faulty.closedLoopPromptEngine,ingestion:faulty.closedLoopResponseIngestion}),caught=faultResult.named;
    assert.deepEqual([...faultResult.actionNamed],['BLOCKED'],'ADVISORY_PACKAGE_FAULT_NOT_CAUGHT: '+faultResult.actionNamed.join(', '));
    assert.deepEqual([...caught],['HUMAN_INPUT_REQUIRED','BLOCKED','EXECUTION_FAILED'],'ADVISORY_PROMPT_FAULT_NOT_CAUGHT: '+caught.join(', '));
    advisoryResponseTypeCases.push({caseId:'ADVISORY-PROMPT-NAMES-ONLY-PERMITTED-TYPES',result:'PASS',faultCaught:true});
  }
}
function safe(value){return Array.isArray(value)?value:[];}

console.log(JSON.stringify({stage27ReleaseBinding:'PASS',advisoryResponseTypeCases,releaseProofShapeCases,invalidFixtures:2,repairedFixtures:2,releasePrecedence:'PASS',idempotency:'PASS',optionalAdvisoryNonGating:'PASS',truthfulOperatorText:'PASS',applicationOwnedActionText:'PASS',structuredActionPurity:'PASS',registeredDerivationReceipt:'PASS',selectedCanonicalSourceIdentity:'PASS',missingReceiptRejected:'PASS',historyOnlyChangeCurrent:'PASS',sameAggregateSourceChangeStale:'PASS',derivationCases:['registered-contract-and-selected-audits','missing-receipt','history-only-stability','same-aggregate-source-change'],digest:hash.sha256Value('stage27-release-binding-v6')}));
