import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {routingFixture} from './test-verification-routing-fixtures.mjs';
import {recordProposal,evidence} from './test-fixtures.mjs';

// Stages 12/23/24 remove the exact external-claim completion guard. Stage 22
// instead injects a compound fault: restore a favorable observed-text fallback
// in its application-normalized reader AND remove that completion guard. This
// is an explicit counterfactual, not an unchanged historical reproduction. All
// faults run in isolated VMs; repository production source remains intact.
const source=fs.readFileSync('workflow-engine.js','utf8');
const guard="  const completionPolicy=schema.EXTERNAL_RESULT_COMPLETION_POLICY;\n  if(completionPolicy.collections.includes(collection)&&determination===completionPolicy.completionValue&&claimed!==completionPolicy.completionValue){\n    determination=completionPolicy.unresolvedDisposition;\n    reasons.push(completionPolicy.determinationField+' must explicitly be '+completionPolicy.completionValue+' for a favorable external result; use '+completionPolicy.normalizedOutcomes.join(', ')+' to report the supported outcome.');\n  }\n";
assert.equal(source.split(guard).length,2,'The old favorable-fallback fault anchor must be exact.');
const faultSource=source.replace(guard,'');
const normalizedReaderAnchor="determination=claimed;if(reasons.length&&determination==='SATISFIED')determination='UNDETERMINED';}";
assert.equal(source.split(normalizedReaderAnchor).length,2,'The application-normalized reader fault anchor must be exact.');
const normalizedReaderFaultSource=faultSource.replace(normalizedReaderAnchor,"determination=claimed==='UNDETERMINED'?(controlledOutcome(recordValue(record,'ACTUAL_RESULT'))||claimed):claimed;if(reasons.length&&determination==='SATISFIED')determination='UNDETERMINED';}");
const faultIds={12:'EXTERNAL_CLAIM_COMPLETION_GUARD_REMOVED',22:'APPLICATION_NORMALIZED_READER_TEXT_FALLBACK_AND_COMPLETION_GUARD_REMOVED',23:'EXTERNAL_CLAIM_COMPLETION_GUARD_REMOVED',24:'EXTERNAL_CLAIM_COMPLETION_GUARD_REMOVED'};
const families={12:'verification',22:'deterministicResults',23:'meaningResults',24:'adversarialResults'};
const operations={12:'VERIFY',22:'EXECUTE_EXTERNAL_TEST',23:'COMPLETE',24:'COMPLETE'};
const stages=[12,22,23,24];
const admittedValues=['SATISFIED','VIOLATED','UNKNOWN','UNDETERMINED','PARTIAL','SUCCESS'];
const plain=value=>JSON.parse(JSON.stringify(value));
// §38 keeps original actor observations distinct from canonical application values.
// These literal cases preserve the old independent negative-state obligations;
// none treats a favorable adjective as an accepted ESTABLISHES relation.
const stage22OutcomeCases=Object.freeze([
 {reported:'SATISFIED',relation:'ESTABLISHES',canonical:'SATISFIED'},
 {reported:'VIOLATED',relation:'REFUTES',canonical:'VIOLATED'},
 {reported:'UNKNOWN',relation:'UNKNOWN',canonical:'UNDETERMINED'},
 {reported:'UNDETERMINED',relation:'UNKNOWN',canonical:'UNDETERMINED'},
 {reported:'PARTIAL',relation:'SUPPORTS_ONLY',canonical:'UNDETERMINED'},
 {reported:'SUCCESS',relation:'UNKNOWN',canonical:'UNDETERMINED'}
]);
function stage22ResponseRecords(schema,{testId,propositionId,value}){
 const control=stage22OutcomeCases.find(row=>row.reported===value);
 assert(control,'STAGE22_LITERAL_OUTCOME_FIXTURE_ORACLE');
 return {
  observationRecords:[recordProposal(schema,'observationRecords',{tempKey:'external-observation',relationships:{SUBJECT_ID:{recordId:testId}},overrides:{EXTERNAL_OR_AGENT_OBSERVED_VALUE:'PASS'}})],
  entailmentReviews:[recordProposal(schema,'entailmentReviews',{tempKey:'external-entailment',relationships:{OBSERVATION_ID:{tempKey:'external-observation'},TARGET_PROPOSITION_ID:{recordId:propositionId}},overrides:{ENTAILMENT_FINDING:control.relation,REASONING:'Synthetic observed PASS; original reported outcome '+value+'. The closed relation controls what this observation establishes; the favorable text alone does not establish completion.'}})]
 };
}
function producerContractControls(){
 const r=runtime(false),s=r.runtime.closedLoopWorkflowSchema,cases=[];
 for(const stage of [12,22,23,24]){assertPublished(r,stage,operations[stage]);cases.push({caseId:'current-producer-descriptor-stage'+stage,status:'PASS'});}
 const literal=[['SATISFIED','ESTABLISHES','SATISFIED'],['VIOLATED','REFUTES','VIOLATED'],['UNKNOWN','UNKNOWN','UNDETERMINED'],['UNDETERMINED','UNKNOWN','UNDETERMINED'],['PARTIAL','SUPPORTS_ONLY','UNDETERMINED'],['SUCCESS','UNKNOWN','UNDETERMINED']];
 for(const [reported,relation,canonical]of literal){const rows=stage22ResponseRecords(s,{testId:'FIXTURE-TEST',propositionId:'FIXTURE-PROPOSITION',value:reported}),entry=stage22OutcomeCases.find(row=>row.reported===reported);assert.equal(Object.hasOwn(rows,'deterministicResults'),false);assert.equal(rows.observationRecords[0].fields.EXTERNAL_OR_AGENT_OBSERVED_VALUE,'PASS');assert.equal(rows.entailmentReviews[0].fields.ENTAILMENT_FINDING,relation);assert(rows.entailmentReviews[0].fields.REASONING.includes('original reported outcome '+reported+'.'));assert.equal(entry.canonical,canonical);const issues=[];r.ingestion.validateValue(s.RECORD_SCHEMAS.entailmentReviews.fieldDefinitions.ENTAILMENT_FINDING,relation,'/ENTAILMENT_FINDING',issues);assert.deepEqual(issues,[]);cases.push({caseId:'stage22-raw-outcome-'+reported,relation,expectedCanonical:canonical,status:'PASS'});}
 const omitted=stage22ResponseRecords(s,{testId:'FIXTURE-TEST',propositionId:'FIXTURE-PROPOSITION',value:'SATISFIED'});delete omitted.entailmentReviews[0].fields.ENTAILMENT_FINDING;assert.equal(Object.hasOwn(omitted.entailmentReviews[0].fields,'ENTAILMENT_FINDING'),false);assert.equal(s.recordResponseRequiredFields('entailmentReviews').includes('ENTAILMENT_FINDING'),false);cases.push({caseId:'stage22-optional-relation-omission-stimulus',status:'PASS'});
 const issues=[];r.ingestion.validateValue(s.RECORD_SCHEMAS.entailmentReviews.fieldDefinitions.ENTAILMENT_FINDING,{unsupported:'object'},'/ENTAILMENT_FINDING',issues);assert(issues.some(row=>row.code==='WRONG_VALUE_TYPE'));cases.push({caseId:'stage22-wrong-type-relation-stimulus',status:'PASS'});
 const guidance=s.EXTERNAL_PRODUCT_RESULT_CONTRACT.finding;assert(!guidance.includes('UNKNOWN/PARTIAL'));for(const value of ['SUPPORTS_ONLY','CONTEXT_ONLY','DOES_NOT_ADDRESS','UNKNOWN'])assert(guidance.includes(value));cases.push({caseId:'stage22-published-closed-relation-vocabulary',status:'PASS'});
 return {status:'PASS',cases,synthetic:true,actualAdmission:false,fullStageJourney:false,boundary:'Existing owner producer descriptor, literal actor mapping and scalar validator only; no reserved file, acceptance, gate or prior-stage completion is asserted.'};
}


function runtime(fault=false,stage=null){
  const r=projectStoreRuntime({sourceOverrides:fault?{'workflow-engine.js':stage===22?normalizedReaderFaultSource:faultSource}:{}});
  vm.runInContext(routingFixture.toString(),r.runtime);
  return r;
}
function add(r,p,family,fields,stage,scope=r.engine.currentScope(p)){
  const {engine:e}=r,s=r.runtime.closedLoopWorkflowSchema,id=e.allocateId(p,family),all={...fields,[s.RECORD_SCHEMAS[family].idField]:id};
  const row=r.copy({id,active:true,stage,scope,fields:all,...all,source:'SYNTHETIC_RESULT_POLICY_SETUP'});
  e.refreshRecordHashes(row,family);p.projectData[family].push(row);return row;
}
function assertPublished(r,stage,operation,prompt=null){
  const s=r.runtime.closedLoopWorkflowSchema,descriptor=r.prompts.responseContractDescriptor(stage,operation);
  if(stage===22){assert.deepEqual(plain(descriptor.externalProductResultContract),plain(s.EXTERNAL_PRODUCT_RESULT_CONTRACT));assert.equal(Object.hasOwn(descriptor.records,'deterministicResults'),false);assert.equal(Object.hasOwn(descriptor,'externalResultCompletionPolicy'),false);}else{assert.deepEqual(plain(descriptor.externalResultCompletionPolicy),plain(s.EXTERNAL_RESULT_COMPLETION_POLICY));assert.deepEqual(plain(descriptor.externalResultCompletionPolicy.normalizedOutcomes),['SATISFIED','VIOLATED','UNDETERMINED']);}
  // The scoped observation-support epoch applies to these four writers; Stage22
  // additionally changes the canonical-result producer and has its own epoch.
  const expectedVersion=stage===22?'closed-loop-prompt-engine/stage22-external-result-20261012':'closed-loop-prompt-engine/external-system-support-20261012';
  assert.equal(r.prompts.versionFor(stage,operation),expectedVersion);
  if(prompt){
    assert.equal(prompt.promptEngineVersion,expectedVersion);
    if(stage===22)assert(prompt.prompt.includes('"externalProductResultContract"')&&prompt.prompt.includes('Do not submit deterministicResults'));else assert(prompt.prompt.includes('"externalResultCompletionPolicy"')&&prompt.prompt.includes('PARTIAL')&&prompt.prompt.includes('cannot become effectively SATISFIED'));
    assert.equal(r.prompts.promptFileManifest(prompt).promptIdentity.contractSha256,prompt.contractSha256);
  }
}

// Stage 12 shares the production adjudication owner. This focused synthetic
// fixture establishes a distinct run/verifier and canonical sufficient evidence;
// its prior-stage freeze is not a real accepted ten-run journey.
function perRunCase(fault){
  const r=runtime(fault,12),e=r.engine,s=r.runtime.closedLoopWorkflowSchema,f=r.runtime.routingFixture('INDEPENDENT_AGENT_REVIEW'),p=f.p;
  Object.assign(f.test.fields,{TEST_TYPE:'DETERMINISTIC',VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,EXPECTED_RESULT:'SATISFIED',ARTIFACT_REQUIREMENTS:'NONE'});
  Object.assign(f.test,f.test.fields);e.refreshRecordHashes(f.test,'tests');
  const iteration=add(r,p,'iterations',{STATUS:'ACTIVE'},10),generator=e.registerFreshContext(p,{stage:11,externalContextIdentifier:'SYNTHETIC-RUN-GENERATOR',purpose:'GENERAL'});
  const run=add(r,p,'runs',{ITERATION_ID:iteration.id,CONTEXT_ID:generator.id,EXECUTION_STATUS:'COMPLETED',CONTAMINATION_CHECK:'NONE'},11);
  const verifier=e.registerFreshContext(p,{stage:12,externalContextIdentifier:'SYNTHETIC-INDEPENDENT-VERIFIER',purpose:'REVIEWER'});
  verifier.fields.RUN_ID=verifier.RUN_ID=run.id;e.refreshRecordHashes(verifier,'freshContexts');
  const proof=add(r,p,'evidenceRecords',{KIND:'REVIEW_NOTE',AUTHORITY_TYPE:'INDEPENDENT_REVIEWER',CONTENT:'Synthetic observed verification result',STATUS:'PRESERVED'},12);
  const result=add(r,p,'verification',{REQ_ID:p.projectData.requirements[0].id,RUN_ID:run.id,TEST_ID:f.test.id,VERIFIER_CONTEXT_ID:verifier.id,EXPECTED_RESULT:'SATISFIED',OBSERVED_RESULT:'SATISFIED',DETERMINATION:'SATISFIED',EXACT_EVIDENCE:'Synthetic independently observed result'},12);
  result.evidenceRefs=[proof.id];e.refreshRecordHashes(result,'verification');
  assertPublished(r,12,operations[12]);
  return {boundary:'ADJUDICATION_WITH_SYNTHETIC_CANONICAL_EVIDENCE',evaluate(value){
    result.fields.DETERMINATION=result.DETERMINATION=value;e.refreshRecordHashes(result,'verification');
    const decision=e.evaluateResultConsistency('verification',result,f.test,p);
    assert.equal(decision.evidence.sufficient,true,JSON.stringify(decision.reasons));
    return {actual:value,effective:decision.determination,reasons:decision.reasons,gateReasons:e.gate(12,p).reasons};
  }};
}

function assertFinalEvidenceBindings(r,project){
 const e=r.engine,h=r.runtime.closedLoopHash;
 for(const family of ['entailmentReviews','deterministicResults'])for(const record of e.recordsForCurrentScope(project,family)){
  const bindings=record.derivationInput?.sourceBinding?.records?.filter(row=>row.family==='evidenceRecords');
  assert(bindings?.length,'EXTERNAL_RESULT_FINAL_EVIDENCE_PREIMAGE_ORACLE: source-bound evidence must be present.');
  for(const binding of bindings){
   const evidenceRow=e.recordsForCurrentScope(project,'evidenceRecords').find(row=>row.id===binding.id);
   assert(evidenceRow,'EXTERNAL_RESULT_FINAL_EVIDENCE_PREIMAGE_ORACLE: exact source evidence must remain current.');
   assert.equal(evidenceRow.contentSha256,h.contentRecordSha256(evidenceRow,'EVIDENCE_ID'),'EXTERNAL_RESULT_FINAL_EVIDENCE_PREIMAGE_ORACLE: evidence content identity must already be finalized.');
   assert.equal(binding.sha256,h.recordSha256(evidenceRow),'EXTERNAL_RESULT_FINAL_EVIDENCE_PREIMAGE_ORACLE: receipt must bind the complete final canonical evidence record.');
  }
 }
}

function finalStageCase(stage,fault){
  const r=runtime(fault,stage),e=r.engine,s=r.runtime.closedLoopWorkflowSchema,f=r.runtime.routingFixture('INDEPENDENT_AGENT_REVIEW'),p=f.p,family=families[stage],operation=operations[stage],hash=r.runtime.closedLoopHash;
  p.activeStage=stage;
  const phase={22:'FINAL_PRODUCT_DETERMINISTIC',23:'FINAL_PRODUCT_MEANING',24:'FINAL_PRODUCT_ADVERSARIAL'}[stage];
  for(const [key,value] of Object.entries({TEST_TYPE:{22:'DETERMINISTIC',23:'MEANING',24:'ADVERSARIAL'}[stage],VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:stage,REQUIRED_BY_STAGE:stage,EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'independent test review',EXPECTED_RESULT:'PASS'})){f.test.fields[key]=f.test[key]=value;}
  e.refreshRecordHashes(f.test,'tests');
  p.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v001';p.job.CURRENT_TEST_SUITE_VERSION='TEST-SUITE-v001';
  for(const [row,kind] of [[p.projectData.requirements[0],'requirements'],[f.test,'tests'],[f.product,'products']]){row.scope.requirementsVersion='REQUIREMENTS-v001';row.scope.testSuiteVersion='TEST-SUITE-v001';e.refreshRecordHashes(row,kind);}
  const baseline=add(r,p,'baselines',{STATUS:'APPROVED'},20);p.job.CURRENT_BASELINE_ID=baseline.id;
  f.product.fields.BASELINE_ID=f.product.BASELINE_ID=baseline.id;f.product.relationships=r.copy({BASELINE_ID:baseline.id});e.refreshRecordHashes(f.product,'products');
  const producer=e.registerFreshContext(p,{stage:21,externalContextIdentifier:'SYNTHETIC-PRODUCT-PRODUCER',purpose:'GENERAL'});
  f.product.fields.PRODUCTION_CONTEXT_ID=f.product.PRODUCTION_CONTEXT_ID=producer.id;f.product.relationships=r.copy({BASELINE_ID:baseline.id,PRODUCTION_CONTEXT_ID:producer.id});e.refreshRecordHashes(f.product,'products');
  const blob=new Blob(['Synthetic exact finished product'],{type:'text/plain'}),artifactId=e.allocateId(p,'artifacts');
  return (async()=>{
    const sha=await hash.sha256Bytes(blob);
    await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'product.txt',mediaType:blob.type,expectedSha256:sha});
    e.registerArtifactBytes(p,{stage:21,artifactId,filename:'product.txt',mediaType:blob.type,byteSize:blob.size,sha256:sha,role:'FINISHED_PRODUCT',lineage:r.copy({productId:f.product.id})});
    f.product.fields.GENERATED_ARTIFACT_INVENTORY=f.product.GENERATED_ARTIFACT_INVENTORY=r.copy([artifactId]);e.refreshRecordHashes(f.product,'products');
    const resultProposition=add(r,p,'propositions',{REQUIREMENT_ID:p.projectData.requirements[0].id,PROPOSITION_TEXT:'Synthetic exact product content is present.',STATUS:'CURRENT'},4,{...e.currentScope(p),productId:null});
    if(stage===22){f.test.fields.TARGET_PROPOSITION_IDS=f.test.TARGET_PROPOSITION_IDS=r.copy([resultProposition.id]);e.refreshRecordHashes(f.test,'tests');}
    let reviewer=null;if(stage!==22)reviewer=e.registerFreshContext(p,{stage,externalContextIdentifier:`SYNTHETIC-STAGE${stage}-REVIEWER`,purpose:'REVIEWER'});
    // Settle application-owned test review/release fields before the first
    // source-bound proposal; replay must observe the same canonical preimage.
    e.recalculate(p);
    // Existing synthetic setup, not proof of prior stages. This late-stage
    // control still requires replacement by an actual prepared prefix before
    // claiming a legitimate complete operator journey. The private producer
    // selector does not execute this setup or the admission path.
    for(let n=1;n<stage;n++){p.stages[n].status='COMPLETE';p.stages[n].gate=r.copy({complete:true,blocked:false,reasons:[]});}
    assert(e.finalProductTestSelection(p,stage).tests.some(row=>row.id===f.test.id),'The test must be due at the target stage.');
    assert.equal(r.store.artifactCustodyState({jobId:p.job.JOB_ID,artifactId,filename:'product.txt',byteSize:blob.size,sha256:sha}),'TRUE');
    const prompt=r.prompts.reserveAndBuildPromptRecord(p,stage,{operation,scope:reviewer?{contextId:reviewer.id}:{}}).prompt;
    assertPublished(r,stage,operation,prompt);
    const response=value=>{
      const shared={PRODUCT_ID:{recordId:f.product.id},TEST_ID:{recordId:f.test.id}},required={
        23:{PRODUCT_LOCATION:'product.txt',EXTERNAL_SOURCE_EVIDENCE:'Current controlling test',REQUIRED_MEANING:'PASS',OBSERVED_MEANING:'PASS',EVIDENCE_BASED_COMPARISON:'SATISFIED',DETERMINATION:value},
        24:{ATTACK:'Synthetic adversarial check',METHOD:'Inspect exact product',EXPECTED_BEHAVIOR:'No material defect',ACTUAL_RESULT:'NO MATERIAL ADVERSARIAL DEFECT FOUND',DETERMINATION:value,SEVERITY:'MINOR',EVIDENCE:'Synthetic observed product pass'}
      }[stage],relationships=stage===23?{...shared,REQ_ID:{recordId:p.projectData.requirements[0].id}}:shared;
      const row=recordProposal(s,family,{tempKey:'result',relationships,overrides:required});
      return {schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation,promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,scope:prompt.scope,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{},records:stage===22?stage22ResponseRecords(s,{testId:f.test.id,propositionId:resultProposition.id,value}):{[family]:[row]},evidence:[evidence(`stage${stage}-negative-state-control`)],unresolved:[],warnings:[],attachments:[]};
    };
    return {boundary:'EXPORTED_PROMPT_PREPARE_COMMIT_GATE',stage,p,prompt,r,response,admissionControls(){
      const transport={authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce};
      const submissionFamily=stage===22?'entailmentReviews':family,submissionField=stage===22?'ENTAILMENT_FINDING':'DETERMINATION';
      const missing=response('SATISFIED');if(stage===22)missing.records={deterministicResults:[{tempKey:'legacy-missing-determination',fields:{TOOL_AND_VERSION:'Synthetic reviewer',PROCEDURE:'Observe the fixture',EXPECTED_RESULT:'PASS',ACTUAL_RESULT:'PASS',EVIDENCE:'Synthetic observation'},relationships:{PRODUCT_ID:{recordId:f.product.id},TEST_ID:{recordId:f.test.id}},evidenceRefs:['evidence-1']}]};else delete missing.records[submissionFamily][0].fields[submissionField];
      const wrong=response('SATISFIED');wrong.records[submissionFamily][0].fields[submissionField]={unsupported:'object'};
      for(const [name,envelope] of [['missing',missing],['wrong-type',wrong]]){
        const prepared=r.ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord:prompt,transport});
        assert.equal(prepared.validation.valid,false,`Stage ${stage}: ${name} ${submissionField} must be rejected before proposal.`);
        assert(prepared.validation.issues.some(issue=>String(issue.path||'').includes(stage===22&&name==='missing'?'deterministicResults':submissionField)),`Stage ${stage}: ${name} must fail at the intended field.`);
      }
      if(stage===22){
       // Omission is permitted in the observation protocol. Preserve the absent
       // original claim and record UNKNOWN without granting stage completion.
       const partial=response('SATISFIED');delete partial.records.entailmentReviews[0].fields.ENTAILMENT_FINDING;
       const pending=r.ingestion.prepare(p,{stage,text:JSON.stringify(partial),promptRecord:prompt,transport});assert.equal(pending.validation.valid,true,JSON.stringify(pending.validation.issues));
       const accepted=r.ingestion.commit(pending.project,pending.proposal.proposalId,{operator:'SYNTHETIC_OPERATOR'}).project,result=e.recordsForCurrentScope(accepted,'deterministicResults').at(-1),review=e.recordsForCurrentScope(accepted,'entailmentReviews').find(row=>row.temporaryKey==='external-entailment');
       assertFinalEvidenceBindings(r,accepted);
       assert.equal(Object.hasOwn(review.fields,'ENTAILMENT_FINDING'),false);assert.equal(e.recordValue(review,'ACCEPTED_RELATION'),'UNKNOWN');assert.equal(e.recordValue(result,'DETERMINATION'),'UNDETERMINED');assert.equal(e.gate(22,accepted).complete,false);
      }
      return ['missing','wrong-type'];
    },evaluate(value){
      const envelope=response(value),prepared=r.ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord:prompt,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});
      assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));
      const committed=r.ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'SYNTHETIC_OPERATOR'}).project,row=e.recordsForCurrentScope(committed,family).at(-1);
      assert(row,'Accepted external result must reach canonical records.');if(stage===22){assert.equal(e.recordValue(row,'DETERMINATION'),stage22OutcomeCases.find(item=>item.reported===value).canonical,'Application canonical determination must match the independent expected relation outcome.');const observed=e.recordsForCurrentScope(committed,'observationRecords').find(item=>item.temporaryKey==='external-observation'),review=e.recordsForCurrentScope(committed,'entailmentReviews').find(item=>item.temporaryKey==='external-entailment');assert.equal(e.recordValue(observed,'EXTERNAL_OR_AGENT_OBSERVED_VALUE'),'PASS');assert(e.recordValue(review,'REASONING').includes('original reported outcome '+value+'.'));}else assert.equal(e.recordValue(row,'DETERMINATION'),value,'Accepted raw determination must be preserved.');
      if(stage===22)assertFinalEvidenceBindings(r,committed);
      const currentTest=e.recordsForCurrentScope(committed,'tests').find(test=>test.id===f.test.id);
      assert(currentTest,'External result adjudication requires its actual current canonical test.');
      const decision=e.evaluateResultConsistency(family,row,currentTest,committed),gate=e.gate(stage,committed);
      if(stage===22&&value==='SATISFIED'){
       const changed=r.copy(committed),changedResult=e.recordsForCurrentScope(changed,family).find(item=>item.id===row.id),changedTest=e.recordsForCurrentScope(changed,'tests').find(item=>item.id===currentTest.id),sourceId=row.derivationInput.sourceBinding.records.find(item=>item.family==='evidenceRecords').id,changedEvidence=e.recordsForCurrentScope(changed,'evidenceRecords').find(item=>item.id===sourceId);
       changedEvidence.contentSha256='0'.repeat(64);
       assert.equal(e.externalProductResultCurrent(changed,changedResult,changedTest),false,'EXTERNAL_RESULT_CHANGED_EVIDENCE_CURRENTNESS_ORACLE: an altered canonical source preimage must revoke normalization authority.');
      }
      assert.equal(decision.evidence.sufficient,true,JSON.stringify(decision.reasons));
      return {actual:value,effective:decision.determination,reasons:decision.reasons,gateReasons:gate.reasons,gateComplete:gate.complete};
    }};
  })();
}


async function stalePackageControl(control){
  const {r,p,prompt,response,stage}=control,old=r.copy(prompt);old.promptEngineVersion='closed-loop-prompt-engine/90';
  const stale=r.copy(p),index=stale.projectData.generatedPrompts.findIndex(row=>row.instructionId===prompt.instructionId);
  assert(index>=0,'The exported prompt must be retained before testing freshness.');stale.projectData.generatedPrompts[index]=old;
  const envelope=response('SATISFIED'),attempt=r.ingestion.prepare(stale,{stage,text:JSON.stringify(envelope),promptRecord:old,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:old.packageId,operationReservationId:old.operationReservationId,challengeNonce:old.challengeNonce}});
  assert.equal(attempt.validation.valid,false,'A prior /90 instruction must not admit a new external result.');
  assert(attempt.validation.issues.some(issue=>issue.code==='STALE_PROMPT_ENGINE_VERSION'),'The old package must receive an explicit regenerate route.');
  const fresh=r.prompts.reserveAndBuildPromptRecord(stale,stage,{operation:operations[stage]}).prompt;
  assertPublished(r,stage,operations[stage],fresh);
  assert.notEqual(fresh.instructionId,old.instructionId,'Regeneration must produce a fresh instruction identity.');
  return {staleVersion:old.promptEngineVersion,staleCode:'STALE_PROMPT_ENGINE_VERSION',freshVersion:fresh.promptEngineVersion,freshInstructionId: fresh.instructionId};
}

const producerContracts=producerContractControls();
if(process.argv.includes('--producer-contracts-only')){console.log(JSON.stringify({externalResultProducerContracts:producerContracts}));process.exit(0);}
const observations=[];
for(const stage of stages){
  const current=stage===12?perRunCase(false):await finalStageCase(stage,false);
  const old=stage===12?perRunCase(true):await finalStageCase(stage,true);
  const admissionNegatives=stage===12?[]:current.admissionControls();
  const control=current.evaluate('SATISFIED'),priorControl=old.evaluate('SATISFIED');
  assert.equal(control.effective,'SATISFIED',`Stage ${stage}: conforming supported result must progress through adjudication: ${JSON.stringify(control)}`);
  assert.equal(priorControl.effective,'SATISFIED',`Stage ${stage}: old control must reach the target, not an unrelated failure: ${JSON.stringify(priorControl)}`);
  const negatives=[];
  for(const value of admittedValues.slice(1)){
    const result=current.evaluate(value),expected=value==='VIOLATED'?'VIOLATED':'UNDETERMINED';
    assert.equal(result.effective,expected,`Stage ${stage}: ${value} cannot become a favorable determination.`);
    if(stage===22){
      // The application owns this canonical determination. Its current reader
      // must not invent the old raw-actor completion-policy diagnostic.
      assert.deepEqual(plain(result.reasons),[],'Stage 22: normalized non-favorable results have no legacy actor-field diagnostic.');
      assert.equal(result.gateComplete,false,'Stage 22: every non-favorable normalized result must block progression.');
      for(const reason of ['A deterministic finished-product verification is violated or undetermined.','deterministicResults contains a non-satisfied effective result.'])assert(result.gateReasons.includes(reason),'Stage 22: current normalized outcome must reach the stage gate.');
      const contract=current.r.runtime.closedLoopWorkflowSchema.EXTERNAL_PRODUCT_RESULT_CONTRACT;
      assert(contract.finding.includes('ESTABLISHES supports SATISFIED')&&contract.finding.includes('REFUTES supports VIOLATED')&&contract.finding.includes('missing support remain UNDETERMINED'),'Stage 22: producer feedback must explain the actual relation outcomes.');
      assert(contract.partial.includes('Complete current evidence and the applicable accepted relation are required for progression.'),'Stage 22: producer feedback must explain how to resolve partial work.');
    }else{
      if(value!=='VIOLATED')assert(result.reasons.some(reason=>reason.includes('DETERMINATION must explicitly be SATISFIED')),`Stage ${stage}: ${value} needs actionable producer feedback.`);
      if(stage!==12&&value!=='VIOLATED')assert(result.gateReasons.some(reason=>reason.includes('DETERMINATION must explicitly be SATISFIED')),`Stage ${stage}: ${value} must reach the stage gate.`);
    }
    negatives.push({value,effective:result.effective});
  }
  const former=old.evaluate('UNKNOWN');
  assert.equal(former.effective,'SATISFIED',`Stage ${stage}: isolated fault must reproduce the intended false-positive target.`);
  observations.push({stage,family:families[stage],boundary:current.boundary,faultId:faultIds[stage],conforming:'SATISFIED',negative:negatives,admissionNegatives,formerUnknown:'SATISFIED',currentUnknown:'UNDETERMINED',evidenceSufficient:true,producerDescriptorPublished:true});
  if(stage===22)observations.push({stage,caseId:'stale-external-result-prompt-recovery',...(await stalePackageControl(current))});
}
console.log(JSON.stringify({schema:'closed-loop-external-result-determination-regression/1',observations,producerContracts}));
