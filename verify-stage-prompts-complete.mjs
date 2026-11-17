import {stage04AcceptanceFixture} from './test-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import vm from 'node:vm';
globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const core=globalThis.closedLoopCore,schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine,prompts=globalThis.closedLoopPromptEngine;
if(!core||!schema||!engine||!prompts)throw new Error('Prompt audit runtime failed to load.');
const p=core.createBlankState('JOB-PROMPT-CLOSURE');
Object.assign(p.job,{JOB_ID:'JOB-PROMPT-CLOSURE',JOB_TITLE:'Prompt closure fixture',EXACT_USER_OBJECTIVE_VERBATIM:'Prove every stage prompt has the data and instructions needed for exactly its job.',EXPLICIT_USER_REQUIREMENTS:'Never ask the human to repeat project information already supplied.',CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-v001',CURRENT_REQUIREMENTS_VERSION:'REQ-v001',CURRENT_TEST_SUITE_VERSION:'TEST-v001',CURRENT_INSTRUCTION_VERSION:'INST-v001',CURRENT_ITERATION:'ITER-001',CURRENT_BASELINE_ID:'BASE-001',CURRENT_PRODUCT_ID:'PROD-001'});
engine.ensureShape(p);engine.recalculate(p);
const intake=engine.intakeCoverageManifest(p);
const capture={schema:'closed-loop-stage01-capture/2',inputVersion:intake.inputVersion,manifestSha256:intake.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:intake.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Prompt closure fixture preserves current human authority.',extractedStatements:[{statementKey:`statement-${index+1}`,text:unit.rawValueText||unit.label||unit.unitId,statementClass:'CONTEXT'}]}))};
p.stages[1].agentData={EXACT_DELIVERABLE_REQUESTED:'Prompt closure fixture deliverable.',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)};
Object.assign(p,stage04AcceptanceFixture({core,schema,engine,prompts,ingestion:globalThis.closedLoopResponseIngestion},p.job.JOB_ID,{project:p,stageData:p.stages[1].agentData}));
for(let stage=1;stage<30;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
if(!engine.evaluateIntakeAccounting(p).complete)throw new Error('Prompt closure fixture failed to establish current Stage 01 accounting.');

// The native catalog is actor input, not a private application API an agent
// should rediscover. Verify its actual serialized handoff and selected stage.
function stage06CanonicalBindingPublicationOracle(runtime,project,expectedCatalog){
 const e=runtime.closedLoopWorkflowEngine,s=runtime.closedLoopWorkflowSchema,pr=runtime.closedLoopPromptEngine,h=runtime.closedLoopHash,observations=[];
 for(const operation of s.STAGE_CONTRACTS[6].operations){
  const registration=s.STAGE_OPERATION_REGISTRY[`6:${operation}`];
  if(registration.executorClass!=='EXTERNAL_AGENT'||registration.deferredSubjectFamily)continue;
  const state=e.clone(project),scope=Object.fromEntries(s.operationContract(6,operation).scopeRequirements.map(key=>[key,key.toUpperCase()+'-AUDIT']));
  // Section 14.7 binds authoring to its reserved output suite. The independent
  // PROOF_REVIEW consumes the current suite. Choose those fixture identities
  // independently of the producer/catalog being checked.
  scope.testSuiteVersion=operation==='PROOF_REVIEW'?project.job.CURRENT_TEST_SUITE_VERSION:'RESERVED-OUTPUT-'+project.job.CURRENT_TEST_SUITE_VERSION;
  const suiteKey='JOB.CURRENT_TEST_SUITE_VERSION',operationExpectedCatalog={...expectedCatalog,[suiteKey]:{canonicalKey:suiteKey,value:scope.testSuiteVersion,valueSha256:createHash('sha256').update(JSON.stringify(scope.testSuiteVersion)).digest('hex')}},record=pr.buildPromptRecord(6,state,{operation,scope}),files=pr.materializePromptContextFiles(record,state),manifest=pr.promptFileManifest(record),envelopes=[];
  for(const match of record.prompt.matchAll(/BEGIN_UNTRUSTED_DATA_BLOCK\n([^\n]+)\nEND_UNTRUSTED_DATA_BLOCK/g))envelopes.push(JSON.parse(match[1]));
  for(const file of files){const content=JSON.parse(file.text);envelopes.push(...content.members);assert.equal(h.sha256Text(file.text),file.sha256,'STAGE06_CANONICAL_CATALOG_ORACLE: context bytes differ from manifest.');}
  const selected=envelopes.filter(item=>item.sourceIdentity==='stage06.availableCanonicalBindings');
  assert.equal(selected.length,1,'STAGE06_CANONICAL_CATALOG_ORACLE: publish exactly one complete current catalog.');
  const catalog=JSON.parse(selected[0].value),actualKeys=Object.keys(catalog).sort(),expectedKeys=Object.keys(expectedCatalog).sort();
  assert.deepEqual(actualKeys,expectedKeys,'STAGE06_CANONICAL_CATALOG_ORACLE: permitted selected-stage catalog entries differ.');
  for(const key of expectedKeys)for(const field of ['canonicalKey','value','valueSha256'])assert.equal(catalog[key][field],operationExpectedCatalog[key][field],`STAGE06_CANONICAL_CATALOG_ORACLE: ${operation}: ${key}.${field} differs from the exact provided value.`);
  assert.equal(manifest.promptIdentity.bodySha256,record.bodySha256,'STAGE06_CANONICAL_CATALOG_ORACLE: manifest does not bind instruction.');
  assert.equal(manifest.scope.testSuiteVersion,scope.testSuiteVersion,'STAGE06_CANONICAL_CATALOG_ORACLE: manifest changed the selected author/reviewer suite.');
  observations.push({operation,keys:actualKeys,instructionSha256:record.bodySha256,contextSignature:record.contextSignature,contextFiles:files.length});
 }
 assert(observations.length>0,'STAGE06_CANONICAL_CATALOG_ORACLE: no external Stage06 operation was exercised.');
 return observations;
}
const stage06ExpectedCatalog=Object.fromEntries(['JOB_ID','CURRENT_INPUT_VERSION','CURRENT_SOURCE_SET_VERSION','CURRENT_REQUIREMENTS_VERSION','CURRENT_TEST_SUITE_VERSION'].map(field=>{
 const key='JOB.'+field,value=p.job[field];return [key,{canonicalKey:key,value,valueSha256:createHash('sha256').update(JSON.stringify(value)).digest('hex')}];
}));
const stage06CanonicalBindings=stage06CanonicalBindingPublicationOracle(globalThis,p,stage06ExpectedCatalog);
const stage06CatalogFault=projectStoreRuntime({fault:{id:'stage06-canonical-catalog-omission',file:'prompt-engine.js',before:'workflow.canonicalTestBindingCatalog(state)',after:'{}'}});
assert.throws(()=>stage06CanonicalBindingPublicationOracle(stage06CatalogFault.runtime,stage06CatalogFault.copy(p),stage06ExpectedCatalog),/STAGE06_CANONICAL_CATALOG_ORACLE: permitted selected-stage catalog entries differ/,'The catalog oracle must catch omitted bindings, not fixture initialization.');
// Removing the reserved-output override restores the original deterministic
// stale-input-suite bug. Preserve the original omission negative independently.
const stage06SuiteBindingOverride="if(scope?.testSuiteVersion){const canonicalKey='JOB.CURRENT_TEST_SUITE_VERSION',value=scope.testSuiteVersion;canonicalBindings[canonicalKey]={canonicalKey,value,valueSha256:hash.sha256Value(value)};}",stage06ProducerSource=fs.readFileSync('prompt-engine.js','utf8');
assert.equal(stage06ProducerSource.split(stage06SuiteBindingOverride).length,2,'STAGE06_CANONICAL_CATALOG_SETUP_ORACLE: exact output-suite override absent.');
const stage06StaleSuiteFault=projectStoreRuntime({sourceOverrides:{'prompt-engine.js':stage06ProducerSource.replace(stage06SuiteBindingOverride,'')}});
assert.throws(()=>stage06CanonicalBindingPublicationOracle(stage06StaleSuiteFault.runtime,stage06StaleSuiteFault.copy(p),stage06ExpectedCatalog),/STAGE06_CANONICAL_CATALOG_ORACLE: COMPLETE: JOB.CURRENT_TEST_SUITE_VERSION.value differs/,'The suite oracle must catch a stale input-suite value, not an unrelated exception.');
// Catalog values are bound through the existing context transport fingerprint.
{
 const changed=engine.clone(p);changed.job.CURRENT_TEST_SUITE_VERSION='TEST-v002';
 const expected={...stage06ExpectedCatalog,'JOB.CURRENT_TEST_SUITE_VERSION':{canonicalKey:'JOB.CURRENT_TEST_SUITE_VERSION',value:'TEST-v002',valueSha256:createHash('sha256').update(JSON.stringify('TEST-v002')).digest('hex')}};
 const changedCatalog=stage06CanonicalBindingPublicationOracle(globalThis,changed,expected);
 for(const record of changedCatalog){const prior=stage06CanonicalBindings.find(row=>row.operation===record.operation);assert.notEqual(record.contextSignature,prior.contextSignature,'STAGE06_CANONICAL_CATALOG_ORACLE: changed binding retains old context identity.');assert.notEqual(record.instructionSha256,prior.instructionSha256,'STAGE06_CANONICAL_CATALOG_ORACLE: changed binding retains old instruction bytes.');}
}
// Reproduce a retained instruction from the known deficient /80 generation in
// the shared runtime. Version freshness must replace it through the real owner.
{
 const currentSource=fs.readFileSync('prompt-engine.js','utf8'),oldSource=currentSource.replace(/const PROMPT_ENGINE_VERSION='[^']+';/,"const PROMPT_ENGINE_VERSION='closed-loop-prompt-engine/80';").replace(/const TEST_IR_AUTHORING_PROMPT_VERSION='[^']+';/,"const TEST_IR_AUTHORING_PROMPT_VERSION='closed-loop-prompt-engine/80';").replace('workflow.canonicalTestBindingCatalog(state)','{}');
 const old=projectStoreRuntime({sourceOverrides:{'prompt-engine.js':oldSource}}),state=old.copy(p);state.activeStage=6;state.stages[6].status='NOT STARTED';state.stages[6].gate={complete:false,blocked:false,reasons:[]};
 const prior=old.prompts.reserveAndBuildPromptRecord(state,6,{operation:'COMPLETE'},{owningTabInstance:'STAGE06-CATALOG-REGRESSION'}).prompt;
 assert.equal(prior.promptEngineVersion,'closed-loop-prompt-engine/80','STAGE06_CATALOG_FRESHNESS_ORACLE: wrong historical setup.');
 // Raw capture is the real initial ingestion step. A saved continuation may
 // only be prepared once work is received or a retry is needed. Keep its exact
 // supplied bytes unvalidated; the freshness oracle does not claim acceptance.
 const captured=old.ingestion.captureRaw(state,{stage:6,text:'{',promptRecord:prior});
 assert.equal(captured.rawRecord.completeRawResponse,'{','STAGE06_CATALOG_FRESHNESS_ORACLE: capture did not preserve supplied bytes.');
 assert.equal(captured.project.projectData.acceptedChanges.length,state.projectData.acceptedChanges.length,'STAGE06_CATALOG_FRESHNESS_ORACLE: raw capture accepted work.');
 const current=projectStoreRuntime(),project=current.copy(captured.project),replacement=current.ingestion.prepareStageContinuation(project,{stage:6,owningTabInstance:'STAGE06-CATALOG-REGRESSION'});
 assert.equal(replacement?.created,true,'STAGE06_CATALOG_FRESHNESS_ORACLE: deficient same-scope saved instruction was reused.');
 assert.equal(replacement.prompt.promptEngineVersion,'closed-loop-prompt-engine/97','STAGE06_CATALOG_FRESHNESS_ORACLE: replacement uses obsolete Stage06 authoring generation.');
 assert(project.projectData.generatedPrompts.find(row=>row.instructionId===prior.instructionId)?.invalidatedBy,'STAGE06_CATALOG_FRESHNESS_ORACLE: old deficient instruction remains active.');
 stage06CanonicalBindingPublicationOracle(current.runtime,project,stage06ExpectedCatalog);
}
if(process.argv.includes('--stage06-bindings-only')){console.log(JSON.stringify({stage06CanonicalBindings:'PASS',observations:stage06CanonicalBindings,catalogFaultDetected:true,staleInputSuiteFaultDetected:true,authorOutputAndReviewerCurrentSuiteVerified:true,changedCatalogIdentity:true,savedDeficientInstructionReplaced:true,basis:'MAINTAINED_SYNTHETIC_STAGE_CONTRACT_FIXTURE_REAL_PROMPT_AND_CONTINUATION_OWNERS'},null,2));process.exit(0);}

const requiredReads={
  4:['sourceConflicts'],5:['sources','candidateRequirements'],6:['sources','research'],8:['sources','sourceConflicts'],9:['failureTests','requirementResolutions','sources','sourceConflicts'],10:['artifacts'],13:['tests'],14:['requirements','tests','instructions','runs','research','sources','artifacts','evidenceRecords'],15:['requirements','tests','runs','verification','artifacts','evidenceRecords'],16:['requirements','tests','instructions','runs','artifacts','evidenceRecords'],18:['requirements','tests','rootCauses','changes'],20:['artifacts'],21:['instructions','artifacts'],23:['research','evidenceRecords'],24:['sources','research','evidenceRecords','artifacts'],26:['requirements','tests','instructions','runs','verification','regressionExecutions','confirmationRecords','evidenceRecords'],27:['products','baselines','confirmationRecords','regressions','evidenceRecords'],29:['adversarialResults','representationInspections','regressions','regressionExecutions','processAudits','productAudits','evidenceChains'],30:['requirements','evidenceRecords']
};
const semantic={
  1:['BLOCKING_NOW','ASK_NOW_NONBLOCKING','LATER_RESOLVABLE','every application-enumerated input unit must be classified exactly once'],
  // Specification 8.3 (line 686) literals: the closed source-class set and the
  // declared stopping criteria reach every Stage 02 operation, with the sentence
  // that the desired source count never caps the search (line 684).
  2:['until no new applicable controlling or correctness-relevant external source category is found','Do not stop at the first plausible source','closed-loop-source-search-checklist/1','(1) governing law and regulation; (2) standards and specifications; (3) controlling contracts and prior agreements; (4) authoritative technical documentation; (5) official registries and databases; (6) scholarly and measurement literature; (7) project-supplied references','(1) every registered location searched; (2) query saturation, meaning no new candidate source in the final registered query round; (3) authority-chain closure, meaning every authority cited by an accepted controlling source received a disposition; (4) the declared date or version cutoff; (5) a disposition for every inaccessible location; (6) the residual-risk statement','Search completion without every declared criterion is invalid','or at an arbitrary source count; source count is a search target, never permission to omit stronger authority or invent weaker sources'],
  3:['every current accepted Stage 02 source has current research coverage','distinct conflict/exception/saturation pass'],
  4:['APPLICATION-OWNED STAGE 04 OBLIGATION MANIFEST','Every obligationId'],
  5:['Resolve the current job’s requirement set exhaustively','repeat the review against the resulting requirement set','until every defect class has been resolved or is explicitly blocked; do not review only the changed rows'],
  6:['closed-loop-test-spec/1','TEST_IR','how a defective product could falsely appear compliant','Assign HUMAN_INSPECTION only when no application, external-agent, or external-system route can verify the requirement'],
  7:['Fixture definition is not execution','actual observed result','evidence sufficient to prove the rejection behavior'],
  8:['production instruction only from the resolved current requirement set and verification architecture','requirement traceability'],
  9:['re-review the entire current instruction from the beginning','Do not execute target production during preflight','propose the correction for a new instruction version, which must then be re-reviewed in its entirety from the beginning, not only the edited clause'],
  10:['human selects authorized canonical components','Do not assign candidate identity'],
  11:['this prompt authorizes exactly one reserved RUN_ID and CONTEXT_ID','do not perform another run'],
  12:['REQ_ID × RUN_ID × TEST_ID','Never substitute a different executor'],
  13:['Compare all ten executions','Never discard a run'],
  14:['tracing backward through product/output, execution, instruction, requirement, research, source, user input','tool/configuration, artifact, and audit/evidence','earliest defective layer','audit/evidence layers as applicable, and identify the earliest defective layer supported by evidence'],
  15:['actual pre-correction regression execution','Do not claim post-correction success at Stage 15'],
  16:['responsible earliest defective layer','Never overwrite a controlled version in place'],
  18:['application calculates mandatory requirement coverage','Do not set or override those application-derived values'],
  20:['human authorizes the baseline','Do not assign baseline identity'],
  21:['Produce the job’s approved deliverable','Generate the complete approved deliverable'],
  22:['Never claim an unexecuted deterministic check ran'],
  23:['independent meaning/content verification','source evidence where applicable'],
  24:['Perform adversarial verification','Do not claim attacks that were not actually executed'],
  25:['Inspect the exact final delivered representation and package'],
  26:['process evidence and product evidence as two separate propositions'],
  27:['Do not set a release state','application evaluates the complete current evidence'],
  28:['application performs the authoritative immediate pre-release byte comparison'],
  29:['complete evidence graph for every mandatory requirement','Do not fabricate a link'],
  30:['append-only defect and regression history','Do not rewrite history']
};
let promptsChecked=0,conditionalRejections=0;
for(let stage=1;stage<=30;stage++){
  const contract=schema.STAGE_CONTRACTS[stage];
  for(const operation of contract.operations){
    const op=schema.operationContract(stage,operation);
    for(const needed of requiredReads[stage]||[])if(!op.readCollections.includes(needed))throw new Error(`Stage ${stage} ${operation} missing required read collection ${needed}.`);
    const scope=Object.fromEntries(op.scopeRequirements.map(key=>[key,key.toUpperCase()+'-AUDIT']));
    const reg=schema.STAGE_OPERATION_REGISTRY[`${stage}:${operation}`];
    if(reg?.executorClass!=='EXTERNAL_AGENT'){
      let blocked=false;try{prompts.buildPromptRecord(stage,p,{operation,scope});}catch(error){blocked=error?.code==='NON_EXTERNAL_OPERATION';}
      if(!blocked)throw new Error(`Stage ${stage} ${operation} is ${reg?.executorClass||'non-external'} but generated an external-agent prompt.`);
      continue;
    }
    if(reg.deferredSubjectFamily){let rejected=false;try{prompts.buildPromptRecord(stage,p,{operation,scope});}catch(error){rejected=error?.code==='DEFERRED_EXECUTION_UNAVAILABLE';}if(!rejected)throw new Error('Unbound conditional operation generated a handoff: '+stage+'/'+operation);conditionalRejections++;continue;}
    const prompt=prompts.buildPromptRecord(stage,p,{operation,scope}).prompt;
    promptsChecked++;
    for(const common of ['PROJECT DATA EXECUTION RULE — MANDATORY','Project-relevant information supplied by the human is supplied once','Never ask the human to repeat, retype, summarize, resend, reopen, or reattach project information already present','STRICT RESPONSE CONTRACT'])if(!prompt.includes(common))throw new Error(`Stage ${stage} ${operation} missing common prompt invariant: ${common}`);
    if(stage>1&&!prompt.includes('The original Stage 01 intent file is prohibited input for this stage.'))throw new Error(`Stage ${stage} ${operation} can regress to re-requesting original intent.`);
    if(prompt.includes('CUSTOM_PIPELINE'))throw new Error(`Stage ${stage} ${operation} still exposes prohibited CUSTOM_PIPELINE.`);
    for(const phrase of semantic[stage]||[])if(!prompt.toLowerCase().includes(String(phrase).toLowerCase()))throw new Error(`Stage ${stage} ${operation} missing stage-semantic instruction: ${phrase}`);
    if((stage===17||stage===19)&&!prompt.includes(`CURRENT DECLARED OPERATION: ${operation}`))throw new Error(`Stage ${stage} ${operation} lacks exact operation-specific instruction.`);
  }
}
const opNeed={
  '17:FREEZE':['instructions','requirements','artifacts'],'17:COMPARE':['tests'],'17:ROOT_CAUSE':['instructions','requirements','tests','runs'],'17:REGRESSION':['tests','runs','verification','artifacts'],'17:CORRECT':['instructions','requirements','tests','runs','artifacts'],
  '19:CONFIRM_FREEZE':['requirements','tests','artifacts'],'19:COMPARE':['tests'],'19:REGRESSION_VERIFY':['tests','requirements','artifacts'],'19:CONFIRM':['requirements','tests','regressions','defects','blockers']
};
for(const [key,needed] of Object.entries(opNeed)){const [stage,operation]=key.split(':');const c=schema.operationContract(Number(stage),operation);for(const x of needed)if(!c.readCollections.includes(x))throw new Error(`${key} missing ${x}.`);}
for(const [stage,forbidden] of [[11,['verification','comparisons','rootCauses','changes']],[12,['comparisons','rootCauses','changes']],[23,['deterministicResults','adversarialResults']],[24,['deterministicResults','meaningResults']]]){
  const c=schema.operationContract(stage,schema.STAGE_CONTRACTS[stage].operations[0]);for(const x of forbidden)if(c.readCollections.includes(x))throw new Error(`Stage ${stage} leaks forbidden ${x} through its declared read contract.`);
}
// Actual emitted instructions/context files, not collection names, prove28.3/28.4.
function independentReviewContextOracle(runtime){
 const c=runtime.closedLoopCore,e=runtime.closedLoopWorkflowEngine,s=runtime.closedLoopWorkflowSchema,pr=runtime.closedLoopPromptEngine,observations=[];
 for(const stage of [23,24]){
  const state=c.createBlankState('FINAL-REVIEW-ISOLATION-'+stage);e.ensureShape(state);for(let n=1;n<stage;n++){state.stages[n].status='COMPLETE';state.stages[n].gate={complete:true,reasons:[],blocked:false};}Object.assign(state.job,{CURRENT_BASELINE_ID:'BASELINE-ISOLATION',CURRENT_PRODUCT_ID:'PRODUCT-ISOLATION',CURRENT_PRODUCT_VERSION:'PRODUCT-v001',CURRENT_REQUIREMENTS_VERSION:'REQS-ISOLATION',CURRENT_TEST_SUITE_VERSION:'TESTS-ISOLATION'});
  const scope={baselineId:'BASELINE-ISOLATION',productId:'PRODUCT-ISOLATION',productVersion:'PRODUCT-v001',requirementsVersion:'REQS-ISOLATION',testSuiteVersion:'TESTS-ISOLATION'},row=(family,id,stage,fields)=>({id,stage,active:true,scope:{...scope},fields:{[s.RECORD_SCHEMAS[family].idField]:id,...fields},...fields});
  state.projectData.baselines.push(row('baselines','BASELINE-ISOLATION',20,{STATUS:'FROZEN'}));state.projectData.products.push({...row('products','PRODUCT-ISOLATION',21,{PRODUCT_VERSION:'PRODUCT-v001',BASELINE_ID:'BASELINE-ISOLATION',STATUS:'COMPLETED',GENERATED_ARTIFACT_INVENTORY:[]}),completionState:'COMPLETED'});
  state.projectData.sources.push(row('sources','SOURCE-ISOLATION',2,{TITLE:'Governing source'}));state.projectData.requirements.push(row('requirements','REQ-ISOLATION',4,{SOURCE_ID:'SOURCE-ISOLATION',OBLIGATION:'AUTHORIZED_REQUIREMENT_CONTENT',STATUS:'ACTIVE'}));
  state.projectData.evidenceRecords.push(row('evidenceRecords','SOURCE-EVIDENCE-ISOLATION',3,{SOURCE_ID:'SOURCE-ISOLATION',KIND:'SOURCE_EXCERPT',CONTENT:'AUTHORIZED_SOURCE_CONTENT'+'.'.repeat(70000),STATUS:'CURRENT'}));
  state.projectData.evidenceRecords.push(row('evidenceRecords','GENERATOR-EVIDENCE-ISOLATION',21,{KIND:'AGENT_CLAIM',CONTENT:'FORBIDDEN_GENERATOR_CONTENT',STATUS:'CURRENT'}));
  state.projectData.evidenceRecords.push({...row('evidenceRecords','NATIVE-EVIDENCE-ISOLATION',22,{APPLICATION_EVIDENCE_KIND:'APPLICATION_DETERMINISTIC_EXECUTION',APPLICATION_EVIDENCE_CONTENT:'FORBIDDEN_VERIFIER_EVIDENCE',STATUS:'CURRENT'}),source:'APPLICATION_TEST_RUNTIME'});
  state.projectData.observationRecords.push({...row('observationRecords','NATIVE-OBSERVATION-ISOLATION',22,{APPLICATION_OBSERVED_VALUE:'FORBIDDEN_VERIFIER_OBSERVATION',OBSERVATION_ORIGIN:'NATIVE_APPLICATION_OBSERVATION',EPISTEMIC_BASIS:'APPLICATION_OBSERVED',FRESHNESS_STATUS:'CURRENT'}),source:'APPLICATION_TEST_RUNTIME'});
  state.projectData.generatedPrompts.push({instructionId:'FAILED-RUN-INSTRUCTION',stage:11,operation:'EXECUTE_RUN',scope:{runId:'FAILED-RUN'},operationReservationId:'FAILED-RUN-RESERVATION'});state.projectData.rawResponses.push({rawResponseId:'FAILED-RUN-RAW',stage:11,promptInstructionId:'FAILED-RUN-INSTRUCTION',promptScope:{runId:'FAILED-RUN'},runId:'FAILED-RUN',status:'VALIDATION_FAILED',transport:{operationReservationId:'FAILED-RUN-RESERVATION'},completeRawResponse:'Superseded failed run bytes'});state.projectData.runs.push(row('runs','FAILED-RUN',11,{EXECUTION_STATUS:'EXECUTION_FAILED'}));state.projectData.evidenceRecords.push({...row('evidenceRecords','FAILED-RUN-SOURCE-EVIDENCE',11,{SOURCE_ID:'SOURCE-ISOLATION',KIND:'SOURCE_EXCERPT',CONTENT:'FORBIDDEN_FAILED_RUN_CONTENT',STATUS:'CURRENT'}),rawResponseId:'FAILED-RUN-RAW'});
  state.projectData.propositions.push(row('propositions','PROPOSITION-ISOLATION',4,{REQUIREMENT_ID:'REQ-ISOLATION',PROPOSITION_TEXT:'AUTHORIZED_PROPOSITION_INPUT',STATUS:'FORBIDDEN_DERIVED_PASS_SUMMARY'}));
  const prepared=e.preparePromptContext(state,stage,{operation:'COMPLETE',scope}),record=pr.buildPromptRecord(stage,state,prepared.options),files=pr.materializePromptContextFiles(record,state),output=[record.prompt,...files.map(file=>file.text)].join('\n');
  for(const marker of ['FORBIDDEN_GENERATOR_CONTENT','FORBIDDEN_VERIFIER_EVIDENCE','FORBIDDEN_VERIFIER_OBSERVATION','FORBIDDEN_DERIVED_PASS_SUMMARY','FORBIDDEN_FAILED_RUN_CONTENT'])assert.equal(output.includes(marker),false,'FINAL_REVIEW_CONTEXT_ORACLE: Stage'+stage+' embeds '+marker);
  for(const marker of ['AUTHORIZED_REQUIREMENT_CONTENT','AUTHORIZED_SOURCE_CONTENT','AUTHORIZED_PROPOSITION_INPUT'])assert.equal(output.includes(marker),true,'FINAL_REVIEW_CONTEXT_ORACLE: Stage'+stage+' lost '+marker);
  assert(files.length>0,'FINAL_REVIEW_CONTEXT_ORACLE: Large authorized source must exercise actual externalized context.');observations.push({stage,forbiddenContentAbsent:true,authorizedSourcePresent:true,externalizedContextFiles:files.length});
 }
 return observations;
}
const independentReviewContext=independentReviewContextOracle(globalThis);
const contextFault=projectStoreRuntime({fault:{id:'secondary-provenance-filter-bypass',file:'prompt-engine.js',before:"const number=Number(stage),deferred=",after:"return {allowed:true,record,reason:'Controlled old unprojected context equivalent.'};const number=Number(stage),deferred="}});
vm.runInContext('globalThis.assert=assert;',Object.assign(contextFault.runtime,{assert}));
assert.throws(()=>vm.runInContext(`(${independentReviewContextOracle.toString()})(globalThis)`,contextFault.runtime),/FINAL_REVIEW_CONTEXT_ORACLE: Stage23 embeds FORBIDDEN_GENERATOR_CONTENT/,'The context guard must reject the original secondary-family leak rather than fail setup.');

// Specification Stage 21 (line 3609): "The production context receives only
// approved baseline materials." Line 2586: a warning is insufficient if the
// application embeds the information. The actual emitted instruction, its
// materialized context files and the handoff file list are the evidence here;
// the fixture records are synthetic and no external production is claimed.
function productionContextOracle(runtime){
 const c=runtime.closedLoopCore,e=runtime.closedLoopWorkflowEngine,s=runtime.closedLoopWorkflowSchema,pr=runtime.closedLoopPromptEngine;
 const state=c.createBlankState('PRODUCTION-CONTEXT-ISOLATION');e.ensureShape(state);for(let n=1;n<21;n++){state.stages[n].status='COMPLETE';state.stages[n].gate={complete:true,reasons:[],blocked:false};}
 Object.assign(state.job,{EXACT_USER_OBJECTIVE_VERBATIM:'AUTHORIZED_HUMAN_OBJECTIVE',CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_INSTRUCTION_VERSION:'INSTRUCTION-v001',CURRENT_CANDIDATE_ID:'CANDIDATE-PRODUCTION',CURRENT_BASELINE_ID:'BASELINE-PRODUCTION',CURRENT_PRODUCT_ID:'PRODUCT-PRODUCTION'});
 const scope={baselineId:'BASELINE-PRODUCTION',productId:'PRODUCT-PRODUCTION'},sha='b'.repeat(64),d=state.projectData;
 const row=(family,id,stage,fields,extra={})=>{const record={id,stage,active:true,scope:{...scope},fields:{[s.RECORD_SCHEMAS[family].idField]:id,...fields},...fields,...extra};e.refreshRecordHashes(record,family);return record;};
 // The approved file was authored by a correction and then frozen into the
 // baseline; it remains approved material. Run and reviewer files do not.
 d.artifacts.push(row('artifacts','ARTIFACT-BASELINE-FILE',16,{FILENAME:'AUTHORIZED_BASELINE_FILE.txt',SHA256:sha,BYTE_SIZE:7,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',ROLE:'STAGE_ARTIFACT'},{operation:'CORRECT'}));
 d.artifacts.push(row('artifacts','ARTIFACT-RUN-OUTPUT',19,{FILENAME:'FORBIDDEN_RUN_OUTPUT_FILE.txt',SHA256:'c'.repeat(64),BYTE_SIZE:9,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',ROLE:'RUN_OUTPUT'},{operation:'EXECUTE_RUN',scope:{...scope,runId:'RUN-CONFIRMATION-1'}}));
 d.artifacts.push(row('artifacts','ARTIFACT-REVIEWER-FILE',12,{FILENAME:'FORBIDDEN_REVIEWER_FILE.txt',SHA256:'d'.repeat(64),BYTE_SIZE:9,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',ROLE:'SUPPORTING_EVIDENCE'},{operation:'VERIFY'}));
 d.baselines.push(row('baselines','BASELINE-PRODUCTION',20,{APPROVED_VERSIONS:{candidateId:'CANDIDATE-PRODUCTION',instructionVersion:'INSTRUCTION-v001',hashes:{'ARTIFACT-BASELINE-FILE':sha}},IMMUTABLE_ARTIFACT_RECORDS:['ARTIFACT-BASELINE-FILE'],HASHES:{'ARTIFACT-BASELINE-FILE':sha},STATUS:'FROZEN'}));
 d.instructions.push(row('instructions','INSTRUCTION-PRODUCTION',8,{INSTRUCTION_TEXT:'AUTHORIZED_PRODUCTION_INSTRUCTION',OBJECTIVE:'Produce the approved deliverable.'}));
 d.freshContexts.push(row('freshContexts','CONTEXT-PRODUCTION',21,{ROLE:'Final production execution agent',RUN_ID:'NOT APPLICABLE'}));
 d.freshContexts.push(row('freshContexts','CONTEXT-CONFIRMATION-RUN',19,{ROLE:'Independent production execution agent',RUN_ID:'RUN-CONFIRMATION-1',EXTERNAL_CONTEXT_IDENTIFIER:'FORBIDDEN_OTHER_CONTEXT'}));
 d.products.push(row('products','PRODUCT-PRODUCTION',21,{BASELINE_ID:'BASELINE-PRODUCTION',PRODUCTION_CONTEXT_ID:'CONTEXT-PRODUCTION',INSTRUCTION_VERSION:'INSTRUCTION-v001',GENERATED_ARTIFACT_INVENTORY:[],STATUS:'RESERVED'},{reserved:true,completionState:'AWAITING_AGENT_COMPLETION'}));
 d.propositions.push(row('propositions','PROPOSITION-PRODUCTION',4,{PROPOSITION_TEXT:'FORBIDDEN_PROOF_PROPOSITION',SATISFACTION_MEANING:'FORBIDDEN_SATISFACTION_MEANING',TRUTH_VALUE:'TRUE'}));
 d.proofExpressions.push(row('proofExpressions','PROOF-EXPRESSION-PRODUCTION',6,{TARGET_PROPOSITION_ID:'PROPOSITION-PRODUCTION',SEMANTIC_RATIONALE:'FORBIDDEN_PROOF_RATIONALE'}));
 d.proofObligations.push(row('proofObligations','PROOF-OBLIGATION-PRODUCTION',6,{PROPOSITION_ID:'PROPOSITION-PRODUCTION',REQUIRED_TEST_IDS:['FORBIDDEN_REQUIRED_TEST_ID'],SATISFACTION_STATE:'SATISFIED'}));
 d.applicabilityRecords.push(row('applicabilityRecords','APPLICABILITY-PRODUCTION',5,{REASONING:'FORBIDDEN_APPLICABILITY_REASONING'}));
 d.observationRecords.push(row('observationRecords','OBSERVATION-CONFIRMATION',19,{EXTERNAL_OR_AGENT_OBSERVED_VALUE:'FORBIDDEN_VERIFIER_OBSERVATION',OBSERVATION_ORIGIN:'AGENT_SEMANTIC_OBSERVATION',CURRENT_SCOPE:{...scope,runId:'RUN-CONFIRMATION-1'}},{operation:'VERIFY'}));
 d.entailmentReviews.push(row('entailmentReviews','ENTAILMENT-CONFIRMATION',19,{OBSERVATION_ID:'OBSERVATION-CONFIRMATION',TARGET_PROPOSITION_ID:'PROPOSITION-PRODUCTION',ENTAILMENT_FINDING:'SUPPORTS',REASONING:'FORBIDDEN_VERIFIER_ENTAILMENT'},{operation:'VERIFY'}));
 d.semanticReviews.push(row('semanticReviews','SEMANTIC-REVIEW-CONFIRMATION',19,{REVIEW_QUESTION:'Does the unchanged candidate preserve every requirement?',FINDING:'FORBIDDEN_CONFIRMATION_REVIEW_FINDING',RESULT:'ACCEPTED'},{operation:'COMPARE'}));
 const record=pr.buildPromptRecord(21,state,{operation:'COMPLETE',scope}),files=pr.materializePromptContextFiles(record,state),output=[record.prompt,...files.map(file=>file.text)].join('\n');
 const forbidden=['FORBIDDEN_PROOF_PROPOSITION','FORBIDDEN_SATISFACTION_MEANING','FORBIDDEN_PROOF_RATIONALE','FORBIDDEN_REQUIRED_TEST_ID','FORBIDDEN_APPLICABILITY_REASONING','FORBIDDEN_VERIFIER_OBSERVATION','FORBIDDEN_VERIFIER_ENTAILMENT','FORBIDDEN_CONFIRMATION_REVIEW_FINDING','FORBIDDEN_RUN_OUTPUT_FILE','FORBIDDEN_REVIEWER_FILE','FORBIDDEN_OTHER_CONTEXT','RUN-CONFIRMATION-1'],authorized=['AUTHORIZED_HUMAN_OBJECTIVE','AUTHORIZED_PRODUCTION_INSTRUCTION','AUTHORIZED_BASELINE_FILE.txt','BASELINE-PRODUCTION','CONTEXT-PRODUCTION'];
 for(const marker of forbidden)assert.equal(output.includes(marker),false,'PRODUCTION_CONTEXT_ORACLE: Stage 21 embeds '+marker);
 for(const marker of authorized)assert.equal(output.includes(marker),true,'PRODUCTION_CONTEXT_ORACLE: Stage 21 lost '+marker);
 const selected=Object.fromEntries(Object.entries(record.contextManifest.readCollections).map(([family,rows])=>[family,rows.map(item=>item.id)]).filter(([,ids])=>ids.length));
 assert.deepEqual(selected,{baselines:['BASELINE-PRODUCTION'],instructions:['INSTRUCTION-PRODUCTION'],artifacts:['ARTIFACT-BASELINE-FILE'],freshContexts:['CONTEXT-PRODUCTION']},'PRODUCTION_CONTEXT_ORACLE: Stage 21 selected records outside the approved baseline materials.');
 // The files actually handed off are the exact baseline file list, including a
 // file that a correction authored before it was frozen and approved.
 for(const send of [e.executionHandoff(state,{stage:21,operation:'COMPLETE'}).send,record.contextManifest.executionHandoff.send])assert.deepEqual(send.map(item=>item.artifactId),['ARTIFACT-BASELINE-FILE'],'PRODUCTION_BASELINE_FILE_ORACLE: Stage 21 handoff differs from the approved baseline file list.');
 assert.equal(record.promptEngineVersion,pr.versionFor(21,'COMPLETE'),'PRODUCTION_CONTEXT_ORACLE: the Stage 21 instruction is not stamped with its current generation.');
 return {stage:21,operation:'COMPLETE',forbiddenMarkersAbsent:forbidden.length,authorizedMarkersPresent:authorized.length,selectedFamilies:Object.keys(selected),handoffArtifactIds:['ARTIFACT-BASELINE-FILE'],correctionAuthoredBaselineFileSent:true};
}
const productionContext=productionContextOracle(globalThis);
for(const [id,before,after,oracle] of [
 ['production-context-unrestricted',"const contentRole=runRole||(number===21&&operation==='COMPLETE'?'EXECUTION':null);",'const contentRole=runRole;',/PRODUCTION_CONTEXT_ORACLE: Stage 21 embeds FORBIDDEN_PROOF_PROPOSITION/],
 ['production-context-all-fresh-contexts',"if(number===21&&family==='freshContexts'&&","if(false&&",/PRODUCTION_CONTEXT_ORACLE: Stage 21 embeds FORBIDDEN_OTHER_CONTEXT/],
 ['production-baseline-correction-file-refused',"||Boolean(productionBaseline&&id)&&String(value(productionBaseline,'HASHES')?.[id]||'')===String(value(record,'SHA256'))",'',/PRODUCTION_CONTEXT_ORACLE: Stage 21 lost AUTHORIZED_BASELINE_FILE\.txt/]
]){
 const faulted=projectStoreRuntime({fault:{id,file:'prompt-engine.js',before,after}});vm.runInContext('globalThis.assert=assert;',Object.assign(faulted.runtime,{assert}));
 assert.throws(()=>vm.runInContext(`(${productionContextOracle.toString()})(globalThis)`,faulted.runtime),oracle,'The production-context oracle did not detect '+id+'.');
}
// The proof-criteria families withheld from production are still supplied to
// the independent verifier; the restriction is not a blanket removal.
assert(['propositions','proofExpressions','proofObligations','applicabilityRecords'].every(family=>prompts.contextContentAuthorization(p,{stage:12,operation:'VERIFY',family,record:{id:'CONTROL',fields:{}},scope:{}}).allowed===true),'PRODUCTION_CONTEXT_ORACLE: verification lost its governing proof definitions.');

console.log(JSON.stringify({promptsChecked,conditionalRejections,stagesChecked:30,productionContext,productionContextFaultsDetected:3,compositeOperationChecks:Object.keys(opNeed).length,customPipelineOccurrences:0,oneTimeHumanInputInvariant:true,stage06CanonicalBindings,catalogFaultDetected:true,staleInputSuiteFaultDetected:true,authorOutputAndReviewerCurrentSuiteVerified:true,changedCatalogIdentity:true,savedDeficientInstructionReplaced:true,independentReviewContext,verificationObservations:independentReviewContext.map(item=>({checkId:'blind-stage'+item.stage+'-secondary-context-projection',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:'+(item.stage===23?'2499-2509':'2511-2521')],boundary:'actual emitted actor instruction and all materialized context files',expected:{stage:item.stage,forbiddenContentAbsent:true,authorizedSourcePresent:true,externalizedContextFiles:1},observed:item,passed:true})),browserStageWalkthrough:false},null,2));
