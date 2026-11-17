import {verifyEnvelopeDigestAdmission} from './test-envelope-digest-admission.mjs';
import {verifyContractProfileContrasts} from './test-contract-profile-contrasts.mjs';
import {verifyExtractionManifestBackupPersistence} from './test-manifest-record-backup.mjs';
import {verifySchemaReferenceAdmission} from './test-schema-reference-admission.mjs';
import {verifyInboundResponseArchive} from './test-inbound-response-archive.mjs';
import {verifyReturnedAttachmentBoundaries} from './test-returned-attachment-boundaries.mjs';
import {verifyHumanJobAuthority} from './test-human-job-authority.mjs';
import {verifySyntaxTransportStage1} from './test-ingestion-syntax-transport.mjs';
import {verifySemanticResponseRetryPreservation,verifyNonfiniteResponseNumbers,verifyCanonicalRetryResponseTypePopulation} from './test-semantic-response-retries.mjs';
import {verifyResponsePendingAuthorityControls} from './test-response-pending-authority-controls.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {stage01AcceptanceFixture,stage02AcceptanceFixture,stage04AcceptanceFixture,stage04AcceptanceEnvelope,recordProposal,canonicalFixtureRecord,acceptPrerequisite,boundedSearchProposal} from './test-fixtures.mjs';
import {projectStoreRuntime,bindArtifactFixture} from './test-project-store-runtime.mjs';
import {verifyIngestionContextReferences,verifyHumanDecisionCandidateTargets,verifyExternalResponseIdentityShape,verifyCanonicalResponseRecovery,verifyResponseCanonicalValueBoundaries} from './test-ingestion-context-reference.mjs';
import {verifyExternalNativeReceiptAdmission,verifyNestedResponseTypeSafety,verifyResponseTypeBoundaries,verifyStage01CaptureCacheCompatibility,verifyResponseIdentityUiBoundary,verifyStage01LegacyCaptureTypes,verifyStage01LegacyNewResponses,verifyObligationDispositionTypes,verifyRepresentationObservationTypes} from './test-response-type-boundaries.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifySchemaPolicyRuntime,verifySchemaCurrentSourceSetPolicy} from './test-schema-policy-runtime.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
// These producers share this process and its CPU budget. Await each complete
// owner before starting the next; static sibling imports overlap after an
// async dependency yields and contend with its bounded component children.
await import('./verify-reservation-contract.mjs');
const {runIngestionFileFirstComponents}=await import('./test-file-first-components.mjs');
await runIngestionFileFirstComponents(process.argv.slice(2));
await import('./verify-response-contract-profile.mjs');

globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js']){
  createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
}
const core=globalThis.closedLoopCore;
const schema=globalThis.closedLoopWorkflowSchema;
const engine=globalThis.closedLoopWorkflowEngine;
const prompts=globalThis.closedLoopPromptEngine;
const ingestion=globalThis.closedLoopResponseIngestion;
if(!core||!schema||!engine||!prompts||!ingestion)throw new Error('Runtime modules failed to load.');
if(core.STAGES.length!==30)throw new Error(`Expected 30 stages; found ${core.STAGES.length}.`);
// Use the existing native Blob store for selected returned-file custody. The
// production converter still queries the exact application-verified identity.
const returnedByteStore=await bindArtifactFixture([]);
async function retainReturnedFixture(p,file,blob){
  assert.equal(blob.size,file.size,'RETURNED_FILE_NATIVE_FIXTURE_ORACLE: actual byte size must match the selected file');
  assert.equal(await globalThis.closedLoopHash.sha256Bytes(blob),file.sha256,'RETURNED_FILE_NATIVE_FIXTURE_ORACLE: actual bytes must match the selected digest');
  const stored=await returnedByteStore.putArtifact({artifactId:file.artifactId,jobId:p.job.JOB_ID,blob,filename:file.name,mediaType:file.type}),read=await returnedByteStore.getArtifact(file.artifactId);
  assert.equal(read.jobId,p.job.JOB_ID);assert.equal(read.filename,file.name);assert.equal(read.mediaType,file.type);assert.equal(read.byteSize,file.size);assert.equal(stored.sha256,file.sha256);assert.equal(await globalThis.closedLoopHash.sha256Bytes(read.blob),file.sha256);
  assert.equal(globalThis.closedLoopProjectStore.artifactCustodyState({jobId:p.job.JOB_ID,artifactId:file.artifactId,filename:file.name,byteSize:file.size,sha256:file.sha256}),'TRUE','RETURNED_FILE_NATIVE_FIXTURE_ORACLE: native readback must own current custody');
}

const acceptedFixtureBaselines=new WeakMap();
function recordAcceptedFixtureBaseline(p){if(!acceptedFixtureBaselines.has(p))acceptedFixtureBaselines.set(p,engine.clone(p.projectData.acceptedChanges));}
function acceptedFixtureBaseline(p){const baseline=acceptedFixtureBaselines.get(p);if(!baseline)throw new Error('The actual owning prerequisite baseline was not captured.');return baseline;}
function sourcePrerequisitesReady(p,stage){
  return engine.gate(1,p).complete&&engine.acceptedChanges(p,1).length>0&&(stage<3||engine.gate(2,p).complete&&engine.sourceApplicabilityState(p).determination!=='UNDETERMINED')&&(stage<4||engine.gate(3,p).complete&&engine.acceptedChanges(p,3).length>0);
}
function acceptSourcePrerequisites(p,stage){
  const runtime={core,schema,engine,prompts,ingestion},options={project:p,stageData:p.stages[1].agentData},helper=stage>=4?stage04AcceptanceFixture:stage===3?stage02AcceptanceFixture:stage01AcceptanceFixture;
  Object.assign(p,helper(runtime,p.job.JOB_ID,options));acceptedFixtureBaselines.set(p,engine.clone(p.projectData.acceptedChanges));return p;
}
function prepareStage4Upstream(p){return preparePromptPrerequisites(p,4);}
function project(jobId='JOB-INGESTION-TEST'){
  const p=core.createBlankState(jobId);
  p.job.JOB_ID=jobId;
  p.job.JOB_TITLE='Ingestion verification project';
  p.job.EXACT_USER_OBJECTIVE_VERBATIM='Verify the closed-loop response ingestion path.';
  p.job.CURRENT_INPUT_VERSION='INPUT-v001';
  engine.ensureShape(p);
  engine.recalculate(p);
  return p;
}
function preparePromptPrerequisites(p,stage){
  if(stage<=1){recordAcceptedFixtureBaseline(p);return p;}
  if(!sourcePrerequisitesReady(p,stage)){
  for(const key of ['CURRENT_SOURCE_SET_VERSION','CURRENT_RESEARCH_VERSION','CURRENT_REQUIREMENTS_VERSION','CURRENT_TEST_SUITE_VERSION','CURRENT_INSTRUCTION_VERSION','CURRENT_PRODUCT_VERSION','CURRENT_REVIEW_VERSION','CURRENT_RECONCILED_REVIEW_VERSION','CURRENT_EVIDENCE_CHAIN_VERSION','CURRENT_RELEASE_ID','CURRENT_HASH_REVIEW_ID'])if(!p.job[key]||['NOT APPLICABLE','NONE'].includes(p.job[key]))p.job[key]='SYNTHETIC-'+key;
  const intake=prompts.buildPromptRecord(1,p).contextManifest.intakeCoverageManifest;
  p.stages[1].agentData.INPUT_SET_CONTENTS=JSON.stringify({schema:'closed-loop-stage01-capture/2',inputVersion:intake.inputVersion,manifestSha256:intake.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:intake.units.map((u,i)=>({sourceUnitId:u.unitId,sourceRawValueSha256:u.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'',extractedStatements:[{statementKey:'S'+String(i+1),text:u.rawValueText||('Captured '+u.label),statementClass:'FACT'}]}))});
  acceptSourcePrerequisites(p,stage);
  }
  for(let prior=4;prior<stage;prior++){p.stages[prior].status='COMPLETE';p.stages[prior].gate={complete:true,blocked:false,reasons:[]};}
  recordAcceptedFixtureBaseline(p);return p;
}
function fixtureBuildPrompt(stage,p,options={operation:fixturePromptOperation(stage)}){
  preparePromptPrerequisites(p,stage);
  options={operation:fixturePromptOperation(stage),...options};
  const references={...(options.scope||{})};
  const contract=schema.operationContract(stage,options.operation);
  for(const key of contract.scopeRequirements){
    // Run verification and final review contexts are application-issued.
    // A generic synthetic context is not an authorized independent reviewer.
    if(key==='contextId'&&(options.operation==='VERIFY'||[23,24].includes(stage)&&options.operation==='COMPLETE')&&!references.contextId)continue;
    const family=schema.SCOPE_REFERENCE_FAMILIES[key];if(!family)continue;
    const existing=engine.records(p,family).find(row=>engine.isActiveRecord(row)&&!(family==='products'&&contract.scope.dimensions[key]==='TARGET_RESERVED'&&String(row.completionState||row.status||engine.recordValue(row,'STATUS')).toUpperCase()==='COMPLETED')&&(key!=='confirmationIterationId'||engine.recordValue(row,'PURPOSE')==='UNCHANGED_CONFIRMATION')&&(!references[key]||engine.recordId(row,family)===references[key]));
    if(existing){references[key]=engine.recordId(existing,family);continue;}
    const definition=schema.RECORD_SCHEMAS[family],id=engine.allocateId(p,family),fields={[definition.idField]:id};
    if(key==='confirmationIterationId'){fields.PURPOSE='UNCHANGED_CONFIRMATION';fields.PREVIOUS_ITERATION_ID=references.sourceConvergedIterationId||references.iterationId||id;}
    if(family==='products'){fields.BASELINE_ID=references.baselineId;fields.PRODUCT_VERSION=p.job.CURRENT_PRODUCT_VERSION;}
    const row={id,stage:Math.min(stage,definition.stage),active:true,fields,...fields,source:'SYNTHETIC_INGESTION_SCOPE'};
    if(family==='products'&&contract.scope.dimensions[key]==='INPUT_CURRENT')row.completionState='COMPLETED';
    if(contract.scope.dimensions[key]==='INPUT_CURRENT'){const jobKey='CURRENT_'+key.replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase();if(Object.hasOwn(p.job,jobKey))p.job[jobKey]=id;}
    engine.refreshRecordHashes(row,family);p.projectData[family].push(row);references[key]=id;
  }
  if(stage===12){
    const scope={...engine.currentScope(p),...references};
    for(const [family,fields] of [['requirements',{REQ_ID:'SYNTHETIC-REQ',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE',APPLICABILITY:'APPLICABLE'}],['tests',{TEST_ID:'SYNTHETIC-TEST',REQ_ID:'SYNTHETIC-REQ',TEST_TYPE:'DETERMINISTIC',VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}}]]){
      const id=fields[schema.RECORD_SCHEMAS[family].idField],row={id,stage:schema.RECORD_SCHEMAS[family].stage,active:true,scope,fields,...fields,relationships:family==='tests'?{REQ_ID:'SYNTHETIC-REQ'}:{}};engine.refreshRecordHashes(row,family);p.projectData[family].push(row);
    }
    const candidate=engine.records(p,'candidateFreezes').find(row=>engine.recordId(row,'candidateFreezes')===references.candidateId),iteration=engine.records(p,'iterations').find(row=>engine.recordId(row,'iterations')===references.iterationId);
    if(!candidate||!iteration)throw new Error('Controlled verification fixture requires canonical candidate and iteration.');
    candidate.scope={...scope,iterationId:null,runId:null};candidate.fields.STATUS=candidate.STATUS='FROZEN';engine.refreshRecordHashes(candidate,'candidateFreezes');
    iteration.scope={...scope,runId:null};iteration.fields.CANDIDATE_ID=iteration.CANDIDATE_ID=references.candidateId;engine.refreshRecordHashes(iteration,'iterations');
    const run=engine.records(p,'runs').find(row=>engine.recordId(row,'runs')===references.runId);run.scope=scope;run.fields.ITERATION_ID=references.iterationId;run.fields.EXECUTION_STATUS='COMPLETED';run.completionState='COMPLETED';engine.refreshRecordHashes(run,'runs');
  }
  return prompts.buildPromptRecord(stage,p,engine.preparePromptContext(p,stage,{...options,scope:references}).options);
}
function fixturePromptOperation(stage){
  if(stage===17||stage===19)return 'COMPARE';
  return schema.STAGE_CONTRACTS[stage].operations.find(operation=>{const contract=schema.operationContract(stage,operation);return contract.executorClass==='EXTERNAL_AGENT'&&!contract.deferredSubjectFamily;})||null;
}
function fixturePromptOptions(stage,operation=fixturePromptOperation(stage)){
  const required=schema.operationContract(stage,operation)?.scopeRequirements||[];
  const scope={};
  if(required.includes('runId'))scope.runId=`RUN-${stage}-${operation}-FIXTURE`;

  return {operation,...(Object.keys(scope).length?{scope}:{})};
}
function savePrompt(p,stage){
  preparePromptPrerequisites(p,stage);
  if(stage===4)prepareStage4Upstream(p);
  const operation=fixturePromptOperation(stage);
  const options=fixturePromptOptions(stage,operation);
  const record={...fixtureBuildPrompt(stage,p,options),generatedAt:new Date().toISOString(),iteration:p.job.CURRENT_ITERATION||'NOT APPLICABLE'};
  p.projectData.generatedPrompts.push(record);
  return record;
}
function saveAttachmentPrompt(p,stage){const preview=fixtureBuildPrompt(stage,p),scope={...preview.scope};delete scope.projectRevision;return prompts.reserveAndBuildPromptRecord(p,stage,{operation:preview.operation,scope}).prompt;}
function issuedDeclarations(prompt,envelope){const slots=prompts.promptFileManifest(prompt).attachmentSlots.filter(slot=>slot.role!=='STRUCTURED_RESPONSE');envelope.attachments.forEach((declaration,index)=>{if(!slots[index])throw new Error('Fixture has no issued file slot.');declaration.attachmentSlotId=slots[index].attachmentSlotId;declaration.role=slots[index].role;});}
function returnedTransport(prompt){return {transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}};}
function safeValue(name){
  if(name==='TEST_TYPE')return 'DETERMINISTIC';
  if(name==='EXECUTION_MODE')return 'EXTERNAL_AGENT_TOOL';
  if(/ARTIFACT_REQUIREMENTS/.test(name))return 'NONE';
  if(/URL_REFERENCE/.test(name))return 'https://www.w3.org/TR/WCAG22/';
  if(/SOURCE_TYPE/.test(name))return 'OFFICIAL_STANDARD';
  if(/TITLE/.test(name))return 'Web Content Accessibility Guidelines (WCAG) 2.2';
  if(/ISSUING_ORGANIZATION_OR_AUTHOR/.test(name))return 'World Wide Web Consortium';
  if(/PUBLICATION_ORIGIN/.test(name))return 'W3C Recommendation';
  if(/INSPECTION_STATUS/.test(name))return 'INSPECTED';
  if(/CURRENCY_STATUS/.test(name))return 'CURRENT';
  if(/SUPERSESSION_STATUS/.test(name))return 'NOT SUPERSEDED';
  if(/CONTROLLING_STATE/.test(name))return 'CONTROLLING WHERE APPLICABLE';
  if(/AUTHORITY_LEVEL|AUTHORITY_ROLE/.test(name))return 'PRIMARY TECHNICAL AUTHORITY';
  // Published response vocabulary (workflow-schema.js recordResponseFieldDefinition).
  if(name==='SEVERITY')return 'MINOR';
  if(/STATUS|STATE|DETERMINATION|RESULT/.test(name))return 'SATISFIED';
  if(/PASS_NUMBER/.test(name))return 1;
  return `verified-${name.toLowerCase()}`;
}
function valueForDefinition(def){if(def.enumValues?.length)return def.enumValues[0];if(def.valueType==='INTEGER')return 1;if(def.valueType==='NUMBER')return 1;if(def.valueType==='BOOLEAN')return true;if(def.valueType==='STRING_ARRAY'||def.valueType==='REFERENCE_ARRAY')return ['verified'];if(def.valueType==='OBJECT')return {};return 'verified';}
function validEnvelope(p,stage,promptRecord){
  const contract=schema.STAGE_CONTRACTS[stage],operationContract=schema.operationContract(stage,promptRecord.operation),stageFields=operationContract?.allowedStageData||contract.allowedStageData,writableCollections=operationContract?.agentWritableCollections||contract.allowedCollections;
  const stageData={};
  const agentStageFields=stageFields.filter(name=>schema.stageFieldDefinition(stage,name).producer===schema.PRODUCER.AGENT);
  if(agentStageFields.length)stageData[agentStageFields[0]]=safeValue(agentStageFields[0]);
  if(stage===1){const m=promptRecord.contextManifest.intakeCoverageManifest;stageData.EXACT_DELIVERABLE_REQUESTED='Verified deliverable';stageData.ASSUMPTIONS='NONE';stageData.UNKNOWN_INFORMATION='NONE';stageData.INPUT_SET_CONTENTS=JSON.stringify({schema:'closed-loop-stage01-capture/2',inputVersion:m.inputVersion,manifestSha256:m.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:m.units.map((u,i)=>({sourceUnitId:u.unitId,sourceRawValueSha256:u.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'',extractedStatements:[{statementKey:'S'+String(i+1),text:u.rawValueText||u.label,statementClass:'FACT'}]}))});}
  const records={};
  if(!Object.keys(stageData).length||stage===4){
    const collection=writableCollections.find(name=>name!=='blockers'&&schema.recordAgentFields(name).length)||writableCollections.find(name=>schema.recordAgentFields(name).length);
    if(!collection)return null;
    const def=schema.RECORD_SCHEMAS[collection];
    const fields=['tests','regressions','failureTests'].includes(collection)?Object.fromEntries(schema.TIMING_SCHEDULE_CONTRACT.scalarFields.map(key=>[key,recordProposal(schema,collection).fields[key]])):{};
    for(const name of def.required){if(def.fieldDefinitions[name]?.producer===schema.PRODUCER.AGENT)fields[name]=safeValue(name);}
    if(!Object.keys(fields).length){const agentField=schema.recordAgentFields(collection)[0];if(agentField)fields[agentField]=safeValue(agentField);}
    // A conforming verifier answers with the context the application issued for its run.
    if(collection==='verification'&&promptRecord.scope?.contextId)fields.VERIFIER_CONTEXT_ID=promptRecord.scope.contextId;
    records[collection]=[{tempKey:'record-1',fields,relationships:collection==='verification'?{REQ_ID:{recordId:'SYNTHETIC-REQ'},TEST_ID:{recordId:'SYNTHETIC-TEST'},RUN_ID:{recordId:promptRecord.scope.runId}}:{},evidenceRefs:['evidence-1']}];
    if(stage===4&&collection==='requirements'){const obligationManifest=promptRecord.contextManifest.obligationManifest;records.requirements=(obligationManifest.items||[]).map((item,index)=>{const requirementFields={};for(const name of def.required){if(def.fieldDefinitions[name]?.producer===schema.PRODUCER.AGENT)requirementFields[name]=safeValue(name);}requirementFields.USER_INPUT_RELATIONSHIP=item.obligationId;return {tempKey:'requirement-'+String(index+1),fields:requirementFields,relationships:{},evidenceRefs:['evidence-1']};});}
  }
  return {
    schema:schema.RESPONSE_SCHEMA,
    contractProfileId:schema.CONTRACT_PROFILE_ID,
    jobId:p.job.JOB_ID,
    stage,
    ...(promptRecord.transportBindingRequired?{packageId:promptRecord.packageId,operationReservationId:promptRecord.operationReservationId,challengeNonce:promptRecord.challengeNonce}:{}),
    operation:promptRecord.operation,promptIdentity:{instructionId:promptRecord.instructionId,bodySha256:promptRecord.bodySha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature},scope:promptRecord.scope,
    responseType:'DATA_PROPOSAL',
    humanInputRequests:[],stageData,records,
    evidence:[{temporaryKey:'evidence-1',kind:'WORKFLOW_EVIDENCE',description:'Controlled verification evidence',location:'verification fixture',content:`stage-${stage}-evidence`}],
    unresolved:[],warnings:[],attachments:[]
  };
}
// The optional Stage 27 advisory review accepts only DATA_PROPOSAL, so its
// scope-identity carrier is a data reply; every other operation uses BLOCKED.
function scopeCarrierEnvelope(p,stage,promptRecord){return Number(stage)===27&&promptRecord.operation==='ADVISORY_REVIEW'?proposalEnvelope(p,stage,promptRecord,{releaseGateReviews:[{...recordProposal(schema,'releaseGateReviews',{tempKey:'scope-carrier'}),evidenceRefs:['policy-evidence']}]}):blockedEnvelope(p,stage,promptRecord);}
function blockedEnvelope(p,stage,promptRecord){return {schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:promptRecord.operation,promptIdentity:{instructionId:promptRecord.instructionId,bodySha256:promptRecord.bodySha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature},scope:{...promptRecord.scope},responseType:'BLOCKED',humanInputRequests:[],stageData:{},records:{},evidence:[],unresolved:[{temporaryKey:'u-1',kind:'MISSING_CAPABILITY',description:'Controlled blocked fixture',whyBlocking:'Scope identity validation fixture.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};}
function sourceProposal(tempKey='source-1',overrides={}){return {tempKey,fields:{TITLE:'Web Content Accessibility Guidelines (WCAG) 2.2',ISSUING_ORGANIZATION_OR_AUTHOR:'World Wide Web Consortium',SOURCE_TYPE:'OFFICIAL_STANDARD',PUBLICATION_ORIGIN:'W3C Recommendation',URL_REFERENCE:'https://www.w3.org/TR/WCAG22/',PUBLICATION_UPDATE_DATE:'2024-12-12',RETRIEVAL_DATE:'2026-08-25',AUTHORITY_LEVEL:'PRIMARY TECHNICAL AUTHORITY',AUTHORITY_ROLE:'GOVERNING WHERE APPLICABLE',RELEVANCE:'Independent accessibility authority',APPLICABLE_PORTIONS:'Conformance requirements',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT SUPERSEDED',CONTROLLING_STATE:'CONTROLLING WHERE APPLICABLE',NOTES:'Controlled fixture',...overrides},relationships:{},evidenceRefs:['evidence-1']};}

const contractProfileContrasts=verifyContractProfileContrasts({project,savePrompt,blockedEnvelope,ingestion,acceptedFixtureBaseline});
console.log(JSON.stringify({contractProfileContrasts}));

// Source prerequisite fixtures must establish actual accepted authority once,
// retain it across repeated prompt/prepare calls, and fail closed if support is removed.
const sourcePrefixObservations=[];
{
 const prefix=project('JOB-SOURCE-INGESTION-PREFIX');preparePromptPrerequisites(prefix,4);
 assert.deepEqual(prefix.projectData.acceptedChanges.map(x=>[x.stage,x.operation]),[[1,'COMPLETE'],[2,'COMPLETE'],[2,'SEARCH_ADEQUACY_REVIEW'],[3,'COMPLETE']],'SOURCE_INGESTION_PREFIX_ORACLE');
 const accepted=engine.clone(prefix.projectData.acceptedChanges);preparePromptPrerequisites(prefix,4);prepareStage4Upstream(prefix);assert.deepEqual(prefix.projectData.acceptedChanges,accepted,'SOURCE_INGESTION_PREFIX_IDEMPOTENCE_ORACLE');
 for(const [name,family]of [['missing-search','sourceSearchContracts'],['missing-capability','externalCapabilities'],['missing-independent-review','semanticReviews']]){
  const control=engine.clone(prefix);control.projectData[family]=[];
  assert.equal(engine.sourceApplicabilityState(control).determination,'UNDETERMINED',name);assert.equal(engine.gate(2,control).complete,false,name);
  assert.throws(()=>prompts.buildPromptRecord(4,control),error=>error.code==='STAGE4_UPSTREAM_INCOMPLETE',name);
  assert.deepEqual(control.projectData.acceptedChanges,accepted,name+' changed acceptance history');sourcePrefixObservations.push({name,expected:'STAGE4_UPSTREAM_INCOMPLETE',acceptedPrefixChanges:accepted.length,acceptedAdditionalChanges:0});
 }
}

// Cross-field timing must fail in the same response-validation path that
// regenerates correction instructions, before any canonical test is accepted.
for(const operation of ['COMPLETE','RECONCILE_VERIFICATION_SUITE'])for(const [phase,due] of [['DELIVERY_IDENTITY',28],['EVIDENCE_CLOSURE',29],['REGISTRY_CLOSURE',30],['TERMINAL_DELIVERY',30]]){
  const p=project(`JOB-TIMING-${operation}-${phase}`);preparePromptPrerequisites(p,6);
  const pr=prompts.buildPromptRecord(6,p,engine.preparePromptContext(p,6,{operation}).options);p.projectData.generatedPrompts.push(pr);
  const e=validEnvelope(p,6,pr);e.stageData={};
  const fields={TEST_TYPE:'MEANING',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'Independent review',ARTIFACT_REQUIREMENTS:'NONE',INPUTS:'Future declared target',TOOLS:'Review',PROCEDURE:'Inspect the actual target',EXPECTED_RESULT:'Established',FAILURE_CONDITION:'Not established',EVIDENCE_TO_PRESERVE:'Review report',VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:due,REQUIRED_BY_STAGE:due,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:true,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}};
  e.records={tests:[{tempKey:'timing-test',fields,relationships:{},evidenceRefs:['evidence-1']}]};
  const raw=JSON.stringify(e),result=ingestion.prepare(p,{stage:6,text:raw,promptRecord:pr});
  if(result.validation.valid||!result.validation.issues.some(x=>x.code==='INVALID_TEST_TIMING'))throw new Error(`${operation} accepted contradictory ${phase} timing instead of regenerating a correction.`);
  assert.deepEqual(result.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),'Invalid test timing changed canonical accepted state.');if(result.project.projectData.tests.length)throw new Error('Invalid test timing changed canonical tests.');
  if(result.project.projectData.rawResponses.at(-1).completeRawResponse!==raw)throw new Error('Timing rejection lost the exact response.');
  preparePromptPrerequisites(result.project,6);
  const replacement=prompts.reserveAndBuildPromptRecord(result.project,6,{operation},{owningTabInstance:'TIMING-REGRESSION'}).prompt;
  if(replacement.instructionId===pr.instructionId||!replacement.prompt.includes('INVALID_TEST_TIMING'))throw new Error('Timing failure was omitted from the replacement instruction.');
}

// Common prerequisite writer uses real application-issued reservations. Text
// remains a controlled nonauthoritative fixture, not observed response-file bytes.
function verifyPrerequisiteReservationProvenance(){
  const issued=[],runtime={core,schema,engine,ingestion,prompts:{...prompts,reserveAndBuildPromptRecord(state,stage,options,metadata){
    const preRevision=Number(state.revision||0),result=prompts.reserveAndBuildPromptRecord(state,stage,options,metadata);
    assert.equal(Number(result.prompt.scope.projectRevision),preRevision+1,'PREREQUISITE_RESERVATION_REVISION_ORACLE');
    issued.push({preRevision,stage,operation:options.operation,promptId:result.prompt.instructionId,reservationId:result.prompt.operationReservationId});return result;
  }}};
  const prefix=stage04AcceptanceFixture(runtime,'JOB-INGESTION-PREREQUISITE-RESERVATION');
  assert.equal(issued.length,4,'PREREQUISITE_RESERVATION_COUNT_ORACLE');
  assert.deepEqual(issued.map(row=>[row.stage,row.operation]),[[1,'COMPLETE'],[2,'COMPLETE'],[2,'SEARCH_ADEQUACY_REVIEW'],[3,'COMPLETE']],'PREREQUISITE_RESERVATION_OPERATION_ORACLE');
  for(const expected of issued){
    const change=prefix.projectData.acceptedChanges.find(row=>row.promptId===expected.promptId),prompt=prefix.projectData.generatedPrompts.find(row=>row.instructionId===expected.promptId),reservation=prefix.projectData.operationReservations.find(row=>row.id===expected.reservationId);
    assert(change&&prompt&&reservation,'PREREQUISITE_RESERVATION_ADJACENCY_ORACLE');
    const raw=prefix.projectData.rawResponses.find(row=>row.rawResponseId===change.rawResponseId),validation=prefix.projectData.responseValidations.find(row=>row.rawResponseId===change.rawResponseId),proposal=prefix.projectData.responseProposals.find(row=>row.proposalId===change.proposalId),envelope=JSON.parse(raw.completeRawResponse);
    assert.equal(raw.sha256,createHash('sha256').update(raw.completeRawResponse,'utf8').digest('hex'),'PREREQUISITE_RAW_SHA_ORACLE');
    assert.equal(raw.transport.authority,'NONAUTHORITATIVE_TEXT_FALLBACK','PREREQUISITE_TEXT_AUTHORITY_ORACLE');
    assert.equal(raw.projectRevisionAtCapture,expected.preRevision+1,'PREREQUISITE_RAW_REVISION_ORACLE');
    assert.equal(engine.recordValue(reservation,'RESERVATION_REVISION'),expected.preRevision+1,'PREREQUISITE_RESERVATION_REVISION_ORACLE');
    assert.equal(engine.recordValue(reservation,'STATUS'),'ACCEPTED','PREREQUISITE_RESERVATION_ACCEPTED_ORACLE');
    for(const key of ['packageId','operationReservationId','challengeNonce'])assert.equal(envelope[key],prompt[key],'PREREQUISITE_ISSUED_ECHO_ORACLE: '+key);
    assert.equal(raw.transport.operationReservationId,prompt.operationReservationId,'PREREQUISITE_TRANSPORT_RESERVATION_ORACLE');
    assert.equal(change.contextSignature,prompt.contextSignature,'PREREQUISITE_ACCEPTED_CONTEXT_ORACLE');
    assert(validation&&proposal&&proposal.rawResponseId===raw.rawResponseId,'PREREQUISITE_VALIDATION_PROPOSAL_ORACLE');
    assert(prefix.projectData.extractionManifests.some(row=>row.rawResponseId===raw.rawResponseId&&row.acceptedChangeId===change.changeId),'PREREQUISITE_EXTRACTION_ORACLE');
    assert(prefix.projectData.outputReceipts.some(row=>row.rawResponseId===raw.rawResponseId&&row.acceptedCanonicalChangeId===change.changeId),'PREREQUISITE_OUTPUT_RECEIPT_ORACLE');
  }
  // Use the existing owning Stage19 setup for its required scope; the early
  // accepted prefix above does not independently create later execution identities.
  const reviewProject=project('JOB-INGESTION-PREREQUISITE-REVIEW'),reviewPrompt=savePrompt(reviewProject,19),binding=reviewPrompt.contextManifest.semanticReviewBinding;
  assert.equal(binding.bindingStatus,'BOUND','PREREQUISITE_STAGE19_BINDING_ORACLE');
  assert.equal(engine.semanticReviewIndependence(reviewProject,binding).determination,'APPLICATION_ESTABLISHED','PREREQUISITE_STAGE19_INDEPENDENCE_ORACLE');
  for(const author of binding.authorProvenance){assert(author.operationReservationId&&author.rawResponseId&&author.contextId,'PREREQUISITE_AUTHOR_PROVENANCE_ORACLE');assert.notEqual(author.contextId,binding.reviewerContextId,'PREREQUISITE_DISTINCT_CONTEXT_ORACLE');assert(engine.records(reviewProject,'freshContexts',{active:false}).some(row=>engine.recordId(row,'freshContexts')===author.contextId),'PREREQUISITE_CONTEXT_RECORD_ORACLE');}
  const missing=engine.clone(reviewProject),author=binding.authorProvenance[0],change=missing.projectData.acceptedChanges.find(row=>row.changeId===author.changeId),prompt=missing.projectData.generatedPrompts.find(row=>row.instructionId===change.promptId);delete prompt.operationReservationId;
  assert.throws(()=>savePrompt(missing,19),error=>error.code==='SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED','PREREQUISITE_MISSING_AUTHOR_RESERVATION_ORACLE');
  return {issuedReservations:issued.length,authorCount:binding.authorProvenance.length,synthetic:true,actualAuthoritativeFile:false,actualProviderIndependence:false};
}
const prerequisiteReservationProvenance=verifyPrerequisiteReservationProvenance();

const allStages=[];
for(let stage=1;stage<=30;stage++){
  let p=project(`JOB-E2E-${String(stage).padStart(2,'0')}`);
  p.activeStage=stage;
  const fixtureOperation=fixturePromptOperation(stage);
  if(!fixtureOperation){preparePromptPrerequisites(p,stage);let blocked=false;try{prompts.buildPromptRecord(stage,p,{operation:schema.STAGE_CONTRACTS[stage].operations[0]});}catch(error){blocked=error?.code==='NON_EXTERNAL_OPERATION';}if(!blocked)throw new Error(`Stage ${stage} application-only operation generated an external prompt.`);allStages.push({stage,applicationControlled:true});continue;}
  const promptRecord=savePrompt(p,stage);
  const envelope=validEnvelope(p,stage,promptRecord);
  if(!envelope){
    const prohibited={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:promptRecord.operation,promptIdentity:{instructionId:promptRecord.instructionId,bodySha256:promptRecord.bodySha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature},scope:promptRecord.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
    const rejected=ingestion.prepare(p,{stage,text:JSON.stringify(prohibited),promptRecord});
    if(rejected.validation.valid)throw new Error(`Stage ${stage} application-only contract accepted an empty agent DATA_PROPOSAL.`);
    allStages.push({stage,applicationControlled:true});
    continue;
  }
  const acceptedBefore=engine.clone(p.projectData.acceptedChanges);
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord});
  if(!prepared.validation.valid)throw new Error(`Stage ${stage} valid response rejected: ${JSON.stringify(prepared.validation.issues)}`);
  if(!prepared.proposal||prepared.proposal.status!=='PENDING_OPERATOR_REVIEW')throw new Error(`Stage ${stage} did not create a pending proposal.`);
  assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedBefore,`Stage ${stage} mutated canonical state before operator acceptance.`);
  // This loop isolates ingestion; re-establish its synthetic prerequisites after gate recalculation. Complete journeys are tested separately.
  preparePromptPrerequisites(prepared.project,stage);
  assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedBefore,`Stage ${stage} prerequisite repair changed accepted state while the target proposal was pending.`);
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFICATION_OPERATOR',reviewNote:'Controlled test acceptance.'});
  p=committed.project;
  if(p.projectData.acceptedChanges.length!==acceptedBefore.length+1||committed.acceptedChange?.proposalId!==prepared.proposal.proposalId)throw new Error(`Stage ${stage} did not create exactly its target accepted canonical change.`);
  if(!p.projectData.extractionManifests.length)throw new Error(`Stage ${stage} did not create an extraction manifest.`);
  const receipt=p.projectData.outputReceipts.at(-1);
  if(receipt.acceptedCanonicalChangeId==='NONE'||receipt.extractionManifestId==='NONE')throw new Error(`Stage ${stage} receipt was not linked through canonical acceptance.`);
  const serialized=JSON.stringify(p); const reloaded=JSON.parse(serialized); engine.ensureShape(reloaded);
  if(reloaded.projectData.rawResponses.at(-1)?.completeRawResponse!==JSON.stringify(envelope))throw new Error(`Stage ${stage} raw response did not survive reload.`);
  if(stage<30){const nextStage=stage+1;preparePromptPrerequisites(reloaded,nextStage);if(nextStage===4)prepareStage4Upstream(reloaded);const nextOperation=fixturePromptOperation(nextStage);if(nextOperation){const nextOptions=fixturePromptOptions(nextStage,nextOperation),nextPrompt=fixtureBuildPrompt(nextStage,reloaded,nextOptions).prompt,isolated=[11,12,23,24].includes(nextStage);if(!nextPrompt.includes(`JOB_ID: ${p.job.JOB_ID}`))throw new Error(`Stage ${nextStage} prompt lost JOB_ID isolation.`);if(isolated&&nextPrompt.includes('PRIOR STAGE DECISION AND ACCEPTED DATA'))throw new Error(`Stage ${nextStage} isolation prompt leaked generic prior-stage context.`);if(!isolated&&!nextPrompt.includes('PRIOR STAGE DECISION AND ACCEPTED DATA'))throw new Error(`Stage ${nextStage} prompt did not consume accepted prior-stage context.`);}else{let blocked=false;try{prompts.buildPromptRecord(nextStage,reloaded,{operation:schema.STAGE_CONTRACTS[nextStage].operations[0]});}catch(error){blocked=error?.code==='NON_EXTERNAL_OPERATION';}if(!blocked)throw new Error(`Stage ${nextStage} application-only control unexpectedly exposed an external prompt.`);}}
  allStages.push({stage,proposal:prepared.proposal.proposalId,accepted:p.projectData.acceptedChanges.at(-1).changeId});
}

// Independent final-review contexts must come from the owning application
// preparation path; a generic prior fixture context remains inadmissible.
for(const stage of [23,24]){
  const p=project('JOB-FINAL-REVIEW-CONTROL-'+stage),prompt=fixtureBuildPrompt(stage,p,{operation:'COMPLETE'}),context=engine.records(p,'freshContexts').find(row=>engine.recordId(row,'freshContexts')===prompt.scope.contextId);
  assert.equal(context.stage,stage);assert.equal(context.source,'APPLICATION_REVIEWER_CONTEXT');
  const bad=project('JOB-FINAL-REVIEW-INVALID-'+stage),id=engine.allocateId(bad,'freshContexts'),record={id,stage:0,active:true,source:'SYNTHETIC_INGESTION_SCOPE',fields:{CONTEXT_ID:id},CONTEXT_ID:id};
  engine.refreshRecordHashes(record,'freshContexts');bad.projectData.freshContexts.push(record);
  assert.throws(()=>fixtureBuildPrompt(stage,bad,{operation:'COMPLETE',scope:{contextId:id}}),error=>error.code==='INVALID_SCOPE_REFERENCE','FINAL_REVIEW_CONTEXT_ORACLE: generic fixture context must remain rejected');
}

let negativeCount=0;const scopeChecks=[],negativeObservations=[];
function negativeAt(name,stage,mutate,expectedCode){
  const p=project(`JOB-NEG-${name.replace(/[^A-Z0-9]/gi,'').toUpperCase()}`),promptRecord=savePrompt(p,stage);
  let envelope=validEnvelope(p,stage,promptRecord);if(!envelope)throw new Error(`${name}: Stage ${stage} has no agent envelope fixture.`);const mutated=mutate(envelope,p,promptRecord);if(mutated!==undefined)envelope=mutated;
  const text=typeof envelope==='string'?envelope:JSON.stringify(envelope);
  const prepared=ingestion.prepare(p,{stage,text,promptRecord});
  if(prepared.validation.valid)throw new Error(`${name}: invalid response was accepted.`);
  if(expectedCode&&!prepared.validation.issues.some(issue=>issue.code===expectedCode))throw new Error(`${name}: expected ${expectedCode}; got ${prepared.validation.issues.map(x=>x.code).join(', ')}.`);
  assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),`${name}: canonical state changed on validation failure.`);
  if(!prepared.project.projectData.rawResponses.length||!prepared.project.projectData.responseValidations.length)throw new Error(`${name}: failed raw response/validation was not preserved.`);
  negativeObservations.push({checkId:'ingestion.invalid.'+name.replaceAll(' ','-'),name,stage,expectedCode,observedCodes:prepared.validation.issues.map(issue=>issue.code),accepted:prepared.validation.valid,acceptedChanges:prepared.project.projectData.acceptedChanges.length-acceptedFixtureBaseline(p).length,acceptedPrefixChanges:acceptedFixtureBaseline(p).length});
  negativeCount++;
}
function scopeNegative(name,stage,key){const p=project(`JOB-SCOPE-${name.replace(/[^A-Z0-9]/gi,'').toUpperCase()}`),pr=savePrompt(p,stage),e=scopeCarrierEnvelope(p,stage,pr);const control=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});assert.equal(control.validation.valid,true,`SCOPE_CURRENT_CONTROL: ${name} `+JSON.stringify(control.validation.issues));e.scope[key]=key==='projectRevision'?e.scope[key]+1:`STALE-${key}`;const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});assert.equal(prepared.validation.issues.some(i=>i.code==='WRONG_VALUE_TYPE'&&i.path===`/scope/${key}`),false,`SCOPE_TYPED_STALE_CONTROL: ${name}`);if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='STALE_SCOPE'&&i.path===`/scope/${key}`))throw new Error(`${name}: stale ${key} was not rejected.`);assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),`${name}: stale scope mutated canonical state.`);scopeChecks.push({checkId:`scope.${stage}.${key}.${name.replaceAll(' ','-')}`,stage,key,expected:'STALE_SCOPE',code:prepared.validation.issues.find(i=>i.code==='STALE_SCOPE'&&i.path===`/scope/${key}`).code,currentControlAccepted:control.validation.valid,staleValueTypeConforming:!prepared.validation.issues.some(i=>i.code==='WRONG_VALUE_TYPE'&&i.path===`/scope/${key}`),accepted:prepared.validation.valid,acceptedChanges:prepared.project.projectData.acceptedChanges.length-acceptedFixtureBaseline(p).length,acceptedPrefixChanges:acceptedFixtureBaseline(p).length});negativeCount++;}
const negative=(name,mutate,expectedCode)=>negativeAt(name,2,mutate,expectedCode);

// The envelope must obey the same STRING and closed-reference contracts as
// its canonical records before a proposal is created (Sections10 and17.5).
// Each case begins with a conforming control and changes exactly one property.
const closedEnvelopeObservations=[];
{
  const failures=[];
  const check=async(name,work)=>{try{await work();closedEnvelopeObservations.push({name,result:'PASS'});}catch(error){closedEnvelopeObservations.push({name,result:'FAIL',message:error.message});failures.push(error);}};
  const setup=name=>{const p=project('JOB-ENVELOPE-'+name),pr=savePrompt(p,1),envelope=validEnvelope(p,1,pr),control=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(control.validation.valid,true,'CLOSED_ENVELOPE_SETUP_ORACLE: '+JSON.stringify(control.validation.issues));assert.ok(control.proposal);return {p,pr,envelope,control};};
  const rejected=(name,p,prepare,code,path)=>{const acceptedBefore=JSON.parse(JSON.stringify(p.projectData.acceptedChanges)),prepared=prepare();assert.equal(prepared.validation.valid,false,name+': the single contract violation was accepted');assert.ok(prepared.validation.issues.some(issue=>issue.code===code&&issue.path===path),name+': rejection did not identify the intended violation: '+JSON.stringify(prepared.validation.issues));assert.equal(prepared.proposal,null,name+': rejected work must not create a proposal');assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedBefore,name+': rejection must preserve accepted history');return prepared;};
  await check('RESERVED_TARGET_STRING_SHAPE_ORACLE',()=>{
    const p=project('JOB-RESERVED-TARGET-STRING-SHAPE'),first=fixtureBuildPrompt(11,p),run=engine.records(p,'runs').find(row=>engine.recordId(row,'runs')===first.scope.runId);
    run.scope={...first.scope};run.fields.CONTEXT_ID=run.CONTEXT_ID=first.scope.contextId;engine.refreshRecordHashes(run,'runs');
    const pr=fixtureBuildPrompt(11,p,{operation:first.operation,scope:first.scope});p.projectData.generatedPrompts.push(pr);
    const envelope=validEnvelope(p,11,pr),definition=schema.RECORD_SCHEMAS.runs,fields={};for(const key of definition.required)if(definition.fieldDefinitions[key].producer===schema.PRODUCER.AGENT)fields[key]=valueForDefinition(schema.recordResponseFieldDefinition('runs',key));
    envelope.stageData={};envelope.records={runs:[{targetId:pr.scope.runId,fields,relationships:{},evidenceRefs:['evidence-1']}]};
    const control=ingestion.prepare(p,{stage:11,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(control.validation.valid,true,'RESERVED_TARGET_SETUP_ORACLE: '+JSON.stringify(control.validation.issues));assert.equal(control.proposal.canonicalRecords.runs[0].id,pr.scope.runId);
    for(const malformed of [{targetId:[pr.scope.runId]},{targetId:{id:pr.scope.runId}},{targetId:pr.scope.runId,tempKey:null},{targetId:pr.scope.runId,tempKey:''}]){const changed=engine.clone(envelope);Object.assign(changed.records.runs[0],malformed);rejected('RESERVED_TARGET_STRING_SHAPE_ORACLE',p,()=>ingestion.prepare(p,{stage:11,text:JSON.stringify(changed),promptRecord:pr}),'INVALID_RECORD_IDENTITY','/records/runs/0');}
  });
  await check('EVIDENCE_OPTIONAL_AUTHORITY_TYPE_CONTROL',()=>{
    const {p,pr,envelope,control}=setup('AUTHORITY-CONTROL');
    assert.equal(control.proposal.evidence[0].fields.AUTHORITY_TYPE,'EXTERNAL_AGENT_RESPONSE','Omitted authorityType must retain its supported default');
    envelope.evidence[0].authorityType='AGENT_CLAIM';
    const explicit=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(explicit.validation.valid,true,JSON.stringify(explicit.validation.issues));assert.equal(explicit.proposal.evidence[0].fields.AUTHORITY_TYPE,'AGENT_CLAIM');
  });
  for(const field of ['kind','description','location','content','authorityType'])await check('EVIDENCE_STRING_TYPE_ORACLE:'+field,()=>{
    const {p,pr,envelope}=setup('TYPE-'+field.toUpperCase());envelope.evidence[0][field]={claimed:'An object cannot satisfy this evidence STRING field.'};
    rejected('EVIDENCE_STRING_TYPE_ORACLE:'+field,p,()=>ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr}),'WRONG_VALUE_TYPE','/evidence/0/'+field);
  });
  await check('TEMPORARY_KEY_BOUNDARY_ORACLE',()=>{
    const {p,pr,envelope}=setup('KEY-BOUNDARY');envelope.evidence[0].temporaryKey='E'+'x'.repeat(119);
    const maximum=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(maximum.validation.valid,true,'The supported 120-character key was rejected: '+JSON.stringify(maximum.validation.issues));
    envelope.evidence[0].temporaryKey+='x';const oversized=rejected('TEMPORARY_KEY_BOUNDARY_ORACLE',p,()=>ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr}),'INVALID_TEMPORARY_KEY','/evidence/0/temporaryKey');
    assert.ok(oversized.validation.issues.find(issue=>issue.code==='INVALID_TEMPORARY_KEY').message.includes('120'),'TEMPORARY_KEY_BOUNDARY_ORACLE: length failure must explain the actual maximum');
  });
  await check('TEMPORARY_KEY_STRING_TYPE_ORACLE',()=>{const {p,pr,envelope}=setup('KEY-TYPE');envelope.evidence[0].temporaryKey=true;rejected('TEMPORARY_KEY_STRING_TYPE_ORACLE',p,()=>ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr}),'WRONG_VALUE_TYPE','/evidence/0/temporaryKey');});
  await check('TEMPORARY_KEY_EXACT_IDENTITY_ORACLE',()=>{
    const p=project('JOB-KEY-EXACT-IDENTITY'),pr=savePrompt(p,2),envelope=validEnvelope(p,2,pr);envelope.records={sources:[sourceProposal('source-key-control')]};
    const control=ingestion.prepare(p,{stage:2,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(control.validation.valid,true,'KEY_IDENTITY_SETUP_ORACLE: '+JSON.stringify(control.validation.issues));assert.equal(control.proposal.canonicalRecords.sources[0].evidenceRefs.length,1,'KEY_IDENTITY_SETUP_ORACLE: conforming source must retain its evidence relationship');
    envelope.evidence[0].temporaryKey=' '+envelope.evidence[0].temporaryKey+' ';
    rejected('TEMPORARY_KEY_EXACT_IDENTITY_ORACLE',p,()=>ingestion.prepare(p,{stage:2,text:JSON.stringify(envelope),promptRecord:pr}),'INVALID_TEMPORARY_KEY','/evidence/0/temporaryKey');
  });
  await check('TEMPORARY_KEY_SHARED_NAMESPACE_ORACLE',()=>{
    const {p,pr,envelope}=setup('KEY-NAMESPACE');envelope.humanAuthorityCandidates=[{temporaryKey:envelope.evidence[0].temporaryKey,label:'Synthetic ordinary human-answer claim',value:false,authorityClass:'HUMAN',claimedConversationBasis:'Synthetic fixture only; no actual human action is asserted.',externalResponsePointer:'synthetic-message',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[]}];
    rejected('TEMPORARY_KEY_SHARED_NAMESPACE_ORACLE',p,()=>ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr}),'DUPLICATE_TEMPORARY_KEY','/humanAuthorityCandidates/0/temporaryKey');
  });
  await check('REJECTED_ACCEPTED_HISTORY_SIDE_EFFECT_ORACLE',()=>{
    let p=project('JOB-REJECTED-HISTORY-SIDE-EFFECT'),pr=savePrompt(p,2),envelope=validEnvelope(p,2,pr);
    const valid=ingestion.prepare(p,{stage:2,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(valid.validation.valid,true,'REJECTED_HISTORY_VALID_SETUP_ORACLE');
    const priorAccepted=JSON.parse(JSON.stringify(p.projectData.acceptedChanges));p=ingestion.commit(valid.project,valid.proposal.proposalId,{operator:'VERIFICATION_OPERATOR'}).project;
    assert.equal(p.projectData.acceptedChanges.length,priorAccepted.length+1,'REJECTED_HISTORY_VALID_COMMIT_ORACLE');
    pr=savePrompt(p,2);envelope=validEnvelope(p,2,pr);envelope.evidence[0].temporaryKey=true;
    const text=JSON.stringify(envelope),acceptedBefore=JSON.parse(JSON.stringify(p.projectData.acceptedChanges));
    rejected('REJECTED_HISTORY_RETAINED_VALID_CONTROL',p,()=>ingestion.prepare(p,{stage:2,text,promptRecord:pr}),'WRONG_VALUE_TYPE','/evidence/0/temporaryKey');
    assert.throws(()=>rejected('REJECTED_HISTORY_INTENDED_SIDE_EFFECT',p,()=>{const out=ingestion.prepare(p,{stage:2,text,promptRecord:pr});out.project.projectData.acceptedChanges.push(JSON.parse(JSON.stringify(acceptedBefore[0])));return out;},'WRONG_VALUE_TYPE','/evidence/0/temporaryKey'),error=>error.code==='ERR_ASSERTION'&&error.message.includes('rejection must preserve accepted history'),'REJECTED_ACCEPTED_HISTORY_SIDE_EFFECT_ORACLE');
    assert.deepEqual(p.projectData.acceptedChanges,acceptedBefore,'REJECTED_HISTORY_INPUT_PRESERVED_ORACLE');
  });
  await check('ATTACHMENT_REF_CLOSED_KEYS_ORACLE',async()=>{
    const r=projectStoreRuntime(),{core,engine,prompts,store,ingestion,copy,runtime}=r,p=core.createBlankState('JOB-CLOSED-ATTACHMENT-REF');engine.ensureShape(p);engine.recalculate(p);
    const artifactId=artifactFixtureId(engine,p,'CLOSED-REFERENCE-CONTROL'),blob=new Blob(['Actual bounded synthetic attachment bytes.'],{type:'text/plain'}),stored=await store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'reference.txt',mediaType:'text/plain'});
    engine.registerArtifactBytes(p,{stage:1,artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256});
    const pr=prompts.reserveAndBuildPromptRecord(p,1,{operation:'COMPLETE'},{owningTabInstance:'SYNTHETIC-CLOSED-REFERENCE'}).prompt,manifest=prompts.promptFileManifest(pr),envelope={schema:runtime.closedLoopWorkflowSchema.RESPONSE_SCHEMA,contractProfileId:runtime.closedLoopWorkflowSchema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:pr.operation,promptIdentity:manifest.promptIdentity,packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:manifest.scope,responseType:'BLOCKED',humanInputRequests:[],humanAuthorityCandidates:[],stageData:{},records:{},evidence:[{temporaryKey:'reference-evidence',kind:'SYNTHETIC_REFERENCE_CONTROL',description:'A typed reference to actually stored fixture bytes.',location:'verification fixture',content:'Synthetic reference validation; no completed external stage is claimed.',attachmentRef:{recordId:artifactId}}],unresolved:[{temporaryKey:'missing-context',kind:'MISSING_APPLICATION_CONTEXT',description:'Stored file is not included in this synthetic agent handoff.',whyBlocking:'Completion cannot be claimed before receiving the required bytes.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};
    const validate=value=>ingestion.validateEnvelope(copy(p),copy(value),{stage:1,promptRecord:pr,rawSha256:runtime.closedLoopHash.rawResponseSha256(JSON.stringify(value))});
    assert.equal(validate(envelope).valid,true,'ATTACHMENT_REF_SETUP_ORACLE: conforming actual artifact reference was rejected');
    envelope.evidence[0].attachmentRef.targetId='UNAUTHORIZED-EXTRA-MEMBER';const invalid=validate(envelope);
    assert.equal(invalid.valid,false,'ATTACHMENT_REF_CLOSED_KEYS_ORACLE: unknown reference member was accepted');assert.ok(invalid.issues.some(issue=>issue.code==='UNKNOWN_PROPERTY'&&issue.path==='/evidence/0/attachmentRef/targetId'),'ATTACHMENT_REF_CLOSED_KEYS_ORACLE: rejection must cite the extra targetId property');
  });
  console.log(JSON.stringify({closedEnvelopeObservations,synthetic:true,actualBrowser:false}));
  if(failures.length)throw new AggregateError(failures,'CLOSED_ENVELOPE_INGESTION_ORACLE: invalid typed/key/reference work reached proposal validation');
}

// Authoritative JSON with smart/curly delimiters is preserved exactly and rejected fail-closed.
{
  const p=project('JOB-SMART-QUOTE-JSON'),stage=2,promptRecord=savePrompt(p,stage),envelope=validEnvelope(p,stage,promptRecord);
  envelope.evidence[0].content='He said "keep the exact words".';
  const canonical=JSON.stringify(envelope);
  let smart='',inString=false;
  for(let i=0;i<canonical.length;i++){
    const c=canonical[i];
    if(!inString&&c==='"'){smart+='“';inString=true;continue;}
    if(inString){
      if(c==='\\'&&canonical[i+1]==='"'){smart+='"';i++;continue;}
      if(c==='"'){smart+='”';inString=false;continue;}
    }
    smart+=c;
  }
  const acceptedBefore=JSON.parse(JSON.stringify(p.projectData.acceptedChanges)),prepared=ingestion.prepare(p,{stage,text:smart,promptRecord});
  if(prepared.validation.valid)throw new Error('Smart-quoted authoritative JSON was accepted.');
  if(!prepared.validation.issues.some(issue=>issue.code==='UNSAFE_SMART_QUOTES'&&issue.severity==='ERROR'))throw new Error(`Smart-quote rejection code missing: ${JSON.stringify(prepared.validation.issues)}`);
  if(prepared.rawRecord.completeRawResponse!==smart)throw new Error('Exact smart-quoted raw response was not preserved unchanged.');
  assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedBefore,'Smart-quoted response changed canonical state despite rejection.');
}
negative('empty response',()=>'', 'EMPTY_RESPONSE');
negative('malformed JSON',()=>'{"schema":}','MALFORMED_JSON');
negative('truncated JSON',()=>'{"schema":"closed-loop-stage-response/2"','TRUNCATED_RESPONSE');
negative('markdown wrapped',(e)=>'```json\n'+JSON.stringify(e)+'\n```','NON_JSON_WRAPPER');
negative('duplicate JSON member',(e)=>JSON.stringify(e).replace('"stage":2','"stage":2,"stage":3'),'DUPLICATE_JSON_MEMBER');
negative('wrong root type',()=> '[]','INVALID_ROOT');
negative('unknown top-level property',(e)=>{e.unexpected='forbidden';},'UNKNOWN_PROPERTY');
negative('response acceptance-mode override',(e)=>{e.acceptanceMode='VALIDATED_AUTO_COMMIT';},'UNKNOWN_PROPERTY');
// Stage2 COMPLETE replaces the complete governing-source set (Section36);
// independently exercise its declared 64 MiB response bound, not the ordinary
// operation budget. The separate Stage1 owner covers actual staged-file custody.
negative('oversized response',()=> 'x'.repeat(67108865),'OVERSIZED_RESPONSE');
// Exercise depth through a permitted OBJECT field in a valid root envelope.
// A top-level array is already rejected by the separate root-type control.
negativeAt('excessive nesting',6,e=>{let nested={};for(let n=0;n<=schema.DEFAULT_RESOURCE_LIMITS.maxJsonDepth;n++)nested={nested};e.records.tests[0].fields.EXECUTABLE_INPUT_BINDINGS=nested;},'EXCESSIVE_JSON_DEPTH');
{
  const p=project('JOB-DEPTH-CONFORMING'),promptRecord=savePrompt(p,6),e=validEnvelope(p,6,promptRecord);
  e.records.tests[0].fields.EXECUTABLE_INPUT_BINDINGS={};
  const text=JSON.stringify(e),prepared=ingestion.prepare(p,{stage:6,text,promptRecord});
  assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));assert.ok(prepared.proposal);
  assert.equal(prepared.rawRecord.completeRawResponse,text);assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p));
}
negative('wrong schema',(e)=>{e.schema='closed-loop-stage-response/999';},'WRONG_SCHEMA');
negative('wrong job',(e)=>{e.jobId='JOB-OTHER';},'WRONG_JOB_ID');
negative('wrong stage',(e)=>{e.stage=3;},'WRONG_STAGE');
negative('wrong operation',(e)=>{e.operation='NOT_THE_OPERATION';},'WRONG_OPERATION');
negative('stale prompt id',(e)=>{e.promptIdentity.instructionId='INSTRUCTION-STALE';},'STALE_PROMPT_IDENTITY');
negative('stale prompt hash',(e)=>{e.promptIdentity.bodySha256='0'.repeat(64);},'STALE_PROMPT_HASH');
negative('stale contract hash',(e)=>{e.promptIdentity.contractSha256='0'.repeat(64);},'STALE_CONTRACT_HASH');
negative('stale context signature',(e)=>{e.promptIdentity.contextSignature='0'.repeat(64);},'STALE_CONTEXT_SIGNATURE');
for(const [name,stage,key] of [['project revision',2,'projectRevision'],['input version',2,'inputVersion'],['source set version',3,'sourceSetVersion'],['requirements version',5,'requirementsVersion'],['test suite version',7,'testSuiteVersion'],['instruction version',9,'instructionVersion'],['iteration',11,'iterationId'],['candidate',11,'candidateId'],['run',11,'runId'],['context',11,'contextId'],['baseline',21,'baselineId'],['product',21,'productId']])scopeNegative(name,stage,key);
scopeNegative('non-required populated scope identity',2,'baselineId');
// Literal remaining transport dimensions from Sections14.6/17.5 and the
// unchanged-confirmation/product/delivery scope contracts. evidenceChainVersion
// belongs to application/operator stages, so it is tested as a prohibited extra.
for(const [name,stage,key] of [['research version',3,'researchVersion'],['source converged iteration',19,'sourceConvergedIterationId'],['confirmation iteration',19,'confirmationIterationId'],['product version',23,'productVersion'],['delivery candidate set',25,'deliveryCandidateSetId'],['review version',26,'reviewVersion'],['reconciled review version',27,'reconciledReviewVersion'],['release identity',29,'releaseId'],['hash review identity',29,'hashReviewId'],['prohibited evidence-chain version',2,'evidenceChainVersion']])scopeNegative(name,stage,key);
assert.deepEqual([...new Set(scopeChecks.map(row=>row.key))].sort(),['projectRevision',...new Set(Object.values(schema.STAGE_OPERATION_SCOPE_MATRIX).flatMap(contract=>contract.requiredDimensions))].sort(),'SCOPE_DIMENSION_POPULATION_ORACLE');

negative('blocked human input uses wrong recovery lane',(e)=>{e.responseType='BLOCKED';e.stageData={};e.records={};e.evidence=[];e.unresolved=[{temporaryKey:'human-needed',kind:'MISSING_HUMAN_INPUT',description:'Human decision required',whyBlocking:'Only the human can supply this authority.',affectedStageFields:[],affectedRecords:[],blocking:true}];},'WRONG_RECOVERY_CHANNEL');
negative('execution failed without an attempted failure',(e)=>{e.responseType='EXECUTION_FAILED';e.stageData={};e.records={};e.evidence=[];e.unresolved=[{temporaryKey:'capability-missing',kind:'MISSING_CAPABILITY',description:'Required capability is unavailable',whyBlocking:'The operation cannot begin without the capability.',affectedStageFields:[],affectedRecords:[],blocking:true}];},'MISSING_EXECUTION_FAILURE_DETAIL');
negative('cross-project response',(e)=>{e.jobId='JOB-CROSS-PROJECT';},'WRONG_JOB_ID');
negative('unknown collection',(e)=>{e.records.unknownCollection=[];},'UNKNOWN_COLLECTION');
negative('unknown stage field',(e)=>{e.stageData.UNKNOWN_STAGE_FIELD='x';},'UNKNOWN_STAGE_FIELD');
negative('agent application field',(e)=>{e.stageData.SOURCE_SET_VERSION='SOURCE-SET-v999';},'FIELD_OWNERSHIP_VIOLATION');
negative('agent human field',(e)=>{e.records.blockers=[{tempKey:'blocker-1',fields:{OWNER:'agent-overwrite'},relationships:{},evidenceRefs:['evidence-1']}];},'FIELD_OWNERSHIP_VIOLATION');
{
  const candidate=Object.entries(schema.STAGE_FIELDS).flatMap(([stage,defs])=>Object.entries(defs).map(([name,def])=>({stage:Number(stage),name,def}))).find(x=>x.def.producer===schema.PRODUCER.HUMAN_DECISION);
  if(!candidate)throw new Error('No HUMAN_DECISION stage field exists to verify ownership.');const p=project('JOB-NEG-HUMAN-DECISION'),pr=savePrompt(p,candidate.stage),e=validEnvelope(p,candidate.stage,pr)||{schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:candidate.stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{},evidence:[{temporaryKey:'evidence-1',kind:'WORKFLOW_EVIDENCE',description:'ownership',location:'fixture',content:'ownership'}],unresolved:[],warnings:[],attachments:[]};e.stageData[candidate.name]=valueForDefinition(candidate.def);const prepared=ingestion.prepare(p,{stage:candidate.stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='FIELD_OWNERSHIP_VIOLATION'))throw new Error('Agent mutation of HUMAN_DECISION field was accepted.');negativeCount++;
}
{const externalRepoIssues=schema.sourceClassificationIssues({TITLE:'Official vendor reference implementation',ISSUING_ORGANIZATION_OR_AUTHOR:'Example Vendor',SOURCE_TYPE:'OFFICIAL SOURCE CODE REPOSITORY',PUBLICATION_ORIGIN:'Vendor-maintained repository',URL_REFERENCE:'https://github.com/example-vendor/reference-implementation',AUTHORITY_LEVEL:'PRIMARY DIRECT EVIDENCE',AUTHORITY_ROLE:'SUPPORTING EVIDENCE',RELEVANCE:'Direct evidence of the vendor implementation',APPLICABLE_PORTIONS:'Published implementation behavior',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT SUPERSEDED',CONTROLLING_STATE:'NON-GOVERNING EVIDENCE'});if(externalRepoIssues.length)throw new Error(`Legitimate external source-code repository was rejected: ${externalRepoIssues.join(' | ')}`);}
{const currentPatentForms=schema.sourceClassificationIssues({TITLE:'Current application forms and filing instructions',ISSUING_ORGANIZATION_OR_AUTHOR:'Independent Patent Office',SOURCE_TYPE:'OFFICIAL ADMINISTRATIVE SOURCE',PUBLICATION_ORIGIN:'Independent official website',URL_REFERENCE:'https://example.gov/current-application-forms',AUTHORITY_LEVEL:'OFFICIAL',AUTHORITY_ROLE:'OPERATIONAL GUIDANCE',RELEVANCE:'Current application forms for an external filing process',APPLICABLE_PORTIONS:'Current application forms',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT SUPERSEDED',CONTROLLING_STATE:'GOVERNING WHERE APPLICABLE'});if(currentPatentForms.length)throw new Error(`Legitimate external source containing the phrase current application was rejected: ${currentPatentForms.join(' | ')}`);}
// Specification 8.5: source byte identity, authenticity and freshness. Every claim on a source record arrives in an
// accepted external response and the application verifies none of them, so each newly accepted source records exactly
// that. The statuses are application-owned (no response can assert one), they are never promoted, they block nothing,
// and a source accepted before they were recorded is left exactly as it was stored.
const SOURCE_IDENTITY_STATUSES=Object.freeze({BYTE_IDENTITY_STATUS:'UNKNOWN',AUTHENTICITY_BASIS:'SELF_ASSERTED',AUTHENTICITY_STATUS:'SELF_ASSERTED',FRESHNESS_STATUS:'UNKNOWN'});
function verifySourceIdentityDeclaration(implementation){assert.deepEqual(JSON.parse(JSON.stringify(implementation.applicationInitialFields('sources'))),{...SOURCE_IDENTITY_STATUSES},'SOURCE_IDENTITY_STATUS_ORACLE: a newly accepted source must record that its byte identity and freshness are UNKNOWN and its authenticity is SELF_ASSERTED, and nothing stronger');}
let sourceIdentityStatuses;
{
  verifySourceIdentityDeclaration(engine);
  for(const name of Object.keys(SOURCE_IDENTITY_STATUSES))assert.equal(schema.RECORD_SCHEMAS.sources.fieldDefinitions[name]?.producer,schema.PRODUCER.APPLICATION,'SOURCE_IDENTITY_STATUS_ORACLE: '+name+' must be application-owned');
  const p=project('JOB-SOURCE-IDENTITY-STATUS'),pr=savePrompt(p,2),envelope=validEnvelope(p,2,pr);envelope.records={sources:[sourceProposal('source-identity-status')]};
  const prepared=ingestion.prepare(p,{stage:2,text:JSON.stringify(envelope),promptRecord:pr});assert.equal(prepared.validation.valid,true,'SOURCE_IDENTITY_STATUS_SETUP_ORACLE: '+JSON.stringify(prepared.validation.issues));
  const planned=prepared.proposal.canonicalRecords.sources[0],derived=prepared.proposal.changes.filter(row=>row.canonicalCollection==='sources'&&row.canonicalRecordId===planned.id&&row.origin==='APPLICATION_DERIVATION');
  assert.deepEqual(derived.map(row=>[row.canonicalField,row.normalizedValue,row.derivationKey]),Object.entries(SOURCE_IDENTITY_STATUSES).map(([name,value])=>[name,value,'sources.initial.'+name]),'SOURCE_IDENTITY_STATUS_ORACLE: the proposal must show each status as an application derivation, not an agent value');
  const accepted=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFICATION_OPERATOR'}).project,stored=engine.records(accepted,'sources').find(row=>engine.recordId(row,'sources')===planned.id);
  assert.ok(stored,'SOURCE_IDENTITY_STATUS_SETUP_ORACLE: the accepted source must be stored');
  for(const [name,value]of Object.entries(SOURCE_IDENTITY_STATUSES)){assert.equal(stored.fields[name],value,'SOURCE_IDENTITY_STATUS_ORACLE: stored '+name);assert.equal(engine.recordValue(stored,name),value,'SOURCE_IDENTITY_STATUS_ORACLE: readable '+name);}
  assert.equal(Object.hasOwn(stored.fields,'LOCAL_COPY_SHA256'),false,'SOURCE_IDENTITY_STATUS_ORACLE: no stored-copy digest may be recorded for bytes the application does not know to be the source');
  // A source accepted before these statuses existed is not rewritten, and the statuses change no Stage 02 or 03 gate result.
  const legacy=engine.clone(accepted),legacyRow=legacy.projectData.sources.find(row=>engine.recordId(row,'sources')===planned.id);
  for(const name of Object.keys(SOURCE_IDENTITY_STATUSES)){delete legacyRow.fields[name];delete legacyRow[name];}engine.refreshRecordHashes(legacyRow,'sources');
  const legacyBytes=JSON.stringify(legacyRow);engine.ensureShape(legacy);engine.recalculate(legacy);
  assert.equal(JSON.stringify(legacy.projectData.sources.find(row=>engine.recordId(row,'sources')===planned.id)),legacyBytes,'SOURCE_IDENTITY_STATUS_LEGACY_ORACLE: a source stored without these statuses was rewritten');
  const labelled=engine.clone(accepted);engine.recalculate(labelled);
  for(const stage of [2,3])assert.deepEqual(engine.gate(stage,legacy).reasons,engine.gate(stage,labelled).reasons,'SOURCE_IDENTITY_STATUS_GATE_ORACLE: the statuses changed the Stage '+stage+' gate');
  const sourceIdentityFaults=[],engineSource=fs.readFileSync('workflow-engine.js','utf8');
  for(const [fault,before,after]of [
    ['source-statuses-not-recorded',"sources:Object.freeze({BYTE_IDENTITY_STATUS:'UNKNOWN',AUTHENTICITY_BASIS:'SELF_ASSERTED',AUTHENTICITY_STATUS:'SELF_ASSERTED',FRESHNESS_STATUS:'UNKNOWN'})","sources:Object.freeze({})"],
    ['source-authenticity-promoted',"AUTHENTICITY_BASIS:'SELF_ASSERTED',AUTHENTICITY_STATUS:'SELF_ASSERTED',FRESHNESS_STATUS:'UNKNOWN'})","AUTHENTICITY_BASIS:'VERIFIED_EXTERNAL',AUTHENTICITY_STATUS:'VERIFIED',FRESHNESS_STATUS:'UNKNOWN'})"],
    ['source-freshness-promoted',"AUTHENTICITY_STATUS:'SELF_ASSERTED',FRESHNESS_STATUS:'UNKNOWN'})","AUTHENTICITY_STATUS:'SELF_ASSERTED',FRESHNESS_STATUS:'CURRENT'})"],
    ['source-stored-copy-claimed',"sources:Object.freeze({BYTE_IDENTITY_STATUS:'UNKNOWN',","sources:Object.freeze({BYTE_IDENTITY_STATUS:'VERIFIED',"]
  ]){
    assert.equal(engineSource.split(before).length,2,'Unique source identity status fault required: '+fault);
    const altered=createVerifierRuntime({Event:globalThis.Event,dispatchEvent:()=>true});
    for(const file of ['workbook.js','workflow-schema.js','test-runtime.js'])createVerifierRuntime.loadScript(altered,fs.readFileSync(file,'utf8'),{filename:file});
    createVerifierRuntime.loadScript(altered,engineSource.replace(before,after),{filename:'workflow-engine.js'});
    assert.throws(()=>verifySourceIdentityDeclaration(altered.closedLoopWorkflowEngine),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith('SOURCE_IDENTITY_STATUS_ORACLE'),'SOURCE_IDENTITY_STATUS_FAULT_DETECTION_ORACLE: '+fault);
    sourceIdentityFaults.push({fault,result:'DETECTED'});
  }
  sourceIdentityStatuses={recorded:{...SOURCE_IDENTITY_STATUSES},recordedAsApplicationDerivations:true,legacySourceUnchanged:true,gatesUnchanged:[2,3],faults:sourceIdentityFaults};
}
for(const [name,value]of [['BYTE_IDENTITY_STATUS','VERIFIED'],['AUTHENTICITY_BASIS','VERIFIED_EXTERNAL'],['AUTHENTICITY_STATUS','VERIFIED'],['FRESHNESS_STATUS','CURRENT']])negative('agent asserts source '+name,(e)=>{e.stageData={};e.records={sources:[sourceProposal('source-asserted-status',{[name]:value})]};},'FIELD_OWNERSHIP_VIOLATION');
negative('target product source',(e)=>{e.stageData={};e.records={sources:[sourceProposal('source-target',{TITLE:'Current application repository',ISSUING_ORGANIZATION_OR_AUTHOR:'Project repository',SOURCE_TYPE:'repository source code',PUBLICATION_ORIGIN:'current application',URL_REFERENCE:'https://github.com/sjonesjones917/closed-loop-tracker',AUTHORITY_LEVEL:'PRIMARY',AUTHORITY_ROLE:'GOVERNING',RELEVANCE:'target product',APPLICABLE_PORTIONS:'app-core.js',CONTROLLING_STATE:'CONTROLLING'})]};},'INVALID_EXTERNAL_SOURCE');
negative('duplicate temp key',(e)=>{e.stageData={};e.records={sources:[sourceProposal('dup'),sourceProposal('dup',{TITLE:'Second source'})]};},'DUPLICATE_TEMPORARY_KEY');
{
  const p=project('JOB-UNKNOWN-RECORD-FIELD-CONTROL'),promptRecord=savePrompt(p,2),e=validEnvelope(p,2,promptRecord);
  e.stageData={};e.records={sources:[sourceProposal('source-unknown')]};
  const control=ingestion.prepare(p,{stage:2,text:JSON.stringify(e),promptRecord});assert.equal(control.validation.valid,true,JSON.stringify(control.validation.issues));assert.ok(control.proposal);
  e.records.sources[0].fields.UNKNOWN_FIELD='forbidden';
  // The closed-schema token scan rejects the exact member before semantic
  // validation. Independently retain the later semantic field guard as well.
  const rejected=ingestion.prepare(p,{stage:2,text:JSON.stringify(e),promptRecord});
  assert.equal(rejected.validation.valid,false);assert.equal(rejected.proposal,null);assert.deepEqual(rejected.project.projectData.acceptedChanges,acceptedFixtureBaseline(p));
  assert.ok(rejected.validation.issues.some(row=>row.code==='UNKNOWN_PROPERTY'&&row.path==='/records/sources/0/fields/UNKNOWN_FIELD'));
  const semantic=ingestion.validateEnvelope(p,e,{stage:2,promptRecord,rawSha256:globalThis.closedLoopHash.sha256Text(JSON.stringify(e))});
  assert.equal(semantic.valid,false);assert.ok(semantic.issues.some(row=>row.code==='UNKNOWN_RECORD_FIELD'&&row.path==='/records/sources/0/fields/UNKNOWN_FIELD'));
}
negative('unknown record field',(e)=>{e.stageData={};e.records={sources:[sourceProposal('source-unknown',{UNKNOWN_FIELD:'forbidden'})]};},'UNKNOWN_PROPERTY');
negative('wrong value type',(e)=>{e.stageData={};const r=sourceProposal('source-type');r.fields.TITLE=42;e.records={sources:[r]};},'WRONG_VALUE_TYPE');
negative('prohibited null',(e)=>{e.stageData={};const r=sourceProposal('source-null');r.fields.TITLE=null;e.records={sources:[r]};},'PROHIBITED_NULL');
negative('empty required string',(e)=>{e.stageData={};const r=sourceProposal('source-empty');r.fields.TITLE='';e.records={sources:[r]};},'EMPTY_REQUIRED_STRING');
negative('placeholder value',(e)=>{e.stageData={};const r=sourceProposal('source-placeholder');r.fields.TITLE='<value>';e.records={sources:[r]};},'PLACEHOLDER_VALUE');
{const issues=[];ingestion.validateValue({valueType:'STRING',enumValues:['ALLOWED'],nullable:false},'__INVALID_ENUM__','/invalid-enum',issues,{required:true});if(!issues.some(i=>i.code==='INVALID_ENUM_VALUE'))throw new Error('invalid enum: expected INVALID_ENUM_VALUE.');negativeCount++;}
negative('missing evidence',(e)=>{e.evidence=[];},'MISSING_PROVENANCE');
negative('unresolved evidence reference',(e)=>{e.stageData={};const r=sourceProposal('source-evidence');r.evidenceRefs=['does-not-exist'];e.records={sources:[r]};},'UNRESOLVED_EVIDENCE_REFERENCE');
negative('unresolved evidence source',(e)=>{e.evidence[0].sourceRef={recordId:'SOURCE-NOT-THERE'};},'UNRESOLVED_EVIDENCE_SOURCE');
negative('unresolved evidence attachment',(e)=>{e.evidence[0].attachmentRef={recordId:'ARTIFACT-NOT-THERE'};},'UNRESOLVED_EVIDENCE_ATTACHMENT');
// Specification 4.1/16/17.5: an existing evidence identity must resolve to the
// compatible current family. Persisted availability is not current byte custody.
// Current reference controls use the owning operation that actually supplies the
// identity (Stage 3 sources and Stage 6 artifacts), under the controlling operation context.
// These are isolated production ingestion/acceptance boundaries, not an external
// agent or complete lifecycle claim. Existing response-local attachment controls
// below separately exercise the supported returned-file lane.
{
 let p=project('EVIDENCE-REFERENCE-SCOPE');p.job.CURRENT_SOURCE_SET_VERSION='SOURCE-CURRENT';
 p=stage02AcceptanceFixture({core,schema,engine,prompts,ingestion},p.job.JOB_ID,{project:p,sources:[sourceProposal()]});
 assert.equal(engine.sourceApplicabilityState(p).determination,'APPLICABLE_SOURCES_ESTABLISHED','EVIDENCE-SOURCE-ACCEPTED-PREFIX: current source reference requires an actually accepted applicable inventory');
 const acceptedSources=engine.recordsForCurrentScope(p,'sources');assert.equal(acceptedSources.length,1);const sourceId=engine.recordId(acceptedSources[0],'sources');
 const pr=savePrompt(p,3),base=validEnvelope(p,3,pr);base.evidence[0].sourceRef={recordId:sourceId};
 const current=ingestion.prepare(p,{stage:3,promptRecord:pr,text:JSON.stringify(base)});
 assert.equal(current.validation.valid,true,'EVIDENCE-SOURCE-CURRENT: a conforming current source reference must validate');
 assert.ok(ingestion.commit(current.project,current.proposal.proposalId).acceptedChange,'EVIDENCE-SOURCE-CURRENT: the current reference must remain acceptably committed');
 for(const [label,mutate]of [['stale-input',row=>{row.scope.inputVersion='INPUT-OBSOLETE';}],['stale-source-version',row=>{row.scope.sourceSetVersion='SOURCE-OBSOLETE';}],['wrong-project',row=>{row.jobId='ANOTHER-PROJECT';}],['inactive',row=>{row.active=false;}],['corrupted-target',row=>{row.TITLE=row.fields.TITLE='Changed without a refreshed target hash';}]]){
  const changed=structuredClone(p),row=changed.projectData.sources.find(row=>row.id===sourceId);mutate(row);if(label!=='corrupted-target')engine.refreshRecordHashes(row,'sources');
  const rejected=ingestion.prepare(changed,{stage:3,promptRecord:pr,text:JSON.stringify(base)});
  assert.equal(rejected.validation.valid,false,'EVIDENCE-SOURCE-'+label+': an invalid source relationship must be rejected');
  assert.ok(rejected.validation.issues.some(issue=>issue.code==='UNRESOLVED_EVIDENCE_SOURCE'),'EVIDENCE-SOURCE-'+label+': intended reference error must be preserved');
  assert.equal(rejected.proposal,null);assert.equal(rejected.rawRecord.completeRawResponse,JSON.stringify(base));
  const pending=structuredClone(current.project),target=pending.projectData.sources.find(row=>row.id===sourceId);mutate(target);if(label!=='corrupted-target')engine.refreshRecordHashes(target,'sources');
  const beforeCommit=JSON.stringify(pending);
  assert.throws(()=>ingestion.commit(pending,current.proposal.proposalId),error=>error.code==='STALE_PROPOSAL','EVIDENCE-SOURCE-'+label+': commit must recheck the typed current relationship');
  assert.equal(JSON.stringify(pending),beforeCommit,'EVIDENCE-SOURCE-'+label+': failed acceptance must preserve canonical state and recoverable raw/proposal work');
 }
 const omitted=structuredClone(base);delete omitted.evidence[0].sourceRef;
 assert.equal(ingestion.prepare(p,{stage:3,promptRecord:pr,text:JSON.stringify(omitted)}).validation.valid,true,'EVIDENCE-SOURCE-OMITTED: optional absence remains valid');
 const historyResult={scope:{inputVersion:'INPUT-OBSOLETE',sourceSetVersion:'SOURCE-OBSOLETE'},evidenceRefs:[]},historyEvidence={...current.proposal.evidence[0]},historical=structuredClone(p),historicalSource=historical.projectData.sources.find(row=>row.id===sourceId);historicalSource.scope=structuredClone(historyResult.scope);engine.refreshRecordHashes(historicalSource,'sources');
 assert.equal(engine.evaluateEvidenceContract(null,{scope:pr.scope},[historyEvidence],historical).sufficient,false,'EVIDENCE-SOURCE-CURRENT-CONSUMER: current evidence cannot use the stale source');
 assert.equal(engine.evaluateEvidenceContract(null,historyResult,[historyEvidence],historical).sufficient,true,'EVIDENCE-SOURCE-HISTORY: exact compatible historical execution evidence remains inspectable');
 const operationContextResult=await verifyIngestionContextReferences({report:false}),operationContext=operationContextResult.verificationObservations[0].observed;
 console.log(JSON.stringify({evidenceSourceScopeAuthority:true,operationContextCases:operationContextResult.observations,operationContextSourceHashes:operationContextResult.sourceHashes,evidenceExtractionMappings:operationContextResult.evidenceExtractionMappings,verificationObservations:[{checkId:'EVIDENCE-SOURCE-SCOPE-AUTHORITY',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:141','specification/closed-loop-reliability-controlling-implementation-specification.txt:1250','specification/closed-loop-reliability-controlling-implementation-specification.txt:129','specification/closed-loop-reliability-controlling-implementation-specification.txt:733','specification/closed-loop-reliability-controlling-implementation-specification.txt:2466','specification/closed-loop-reliability-controlling-implementation-specification.txt:1502'],boundary:'Production response prepare, operator commit preconditions, canonical evidence consumption, plus exact reserved ZIP/file/capture/operator/storage context controls; isolated synthetic project under transaction adapter, not browser or external-agent execution',expected:{currentAccepted:true,invalidAdmissionRejected:5,invalidPrecommitRejected:5,rawAndPendingStatePreserved:true,optionalOmissionAccepted:true,historicalExecutionEvidenceRetained:true,operationContext:{currentUnprovidedRejected:2,preFixEquivalentFalseAdmissions:2,legacyPendingCommitRejected:2,conformingControlsCommitted:5}},observed:{currentAccepted:true,invalidAdmissionRejected:5,invalidPrecommitRejected:5,rawAndPendingStatePreserved:true,optionalOmissionAccepted:true,historicalExecutionEvidenceRetained:true,operationContext},passed:true}],synthetic:true,actualBrowser:false}));
 negativeCount+=5;
}
{
 const p=project('EVIDENCE-ATTACHMENT-CUSTODY'),blob=new Blob(['Canonical evidence bytes'],{type:'text/plain'}),artifactId=artifactFixtureId(engine,p,'EVIDENCE-REFERENCE'),digest=await globalThis.closedLoopHash.sha256Bytes(blob),file={artifactId,name:'evidence.txt',type:'text/plain',size:blob.size,sha256:digest};
 preparePromptPrerequisites(p,6);
 await retainReturnedFixture(p,file,blob);
 engine.registerArtifactBytes(p,{stage:2,artifactId,filename:file.name,mediaType:file.type,byteSize:file.size,sha256:digest});
 const pr=savePrompt(p,6),base=validEnvelope(p,6,pr);base.evidence[0].attachmentRef={recordId:artifactId};
 const prepared=ingestion.prepare(p,{stage:6,promptRecord:pr,text:JSON.stringify(base)});
 assert.equal(prepared.validation.valid,true,'EVIDENCE-ATTACHMENT-CURRENT: current exact stored bytes must validate');
 assert.ok(ingestion.commit(prepared.project,prepared.proposal.proposalId).acceptedChange,'EVIDENCE-ATTACHMENT-CURRENT: current bytes must commit');
 const metadataOnly=structuredClone(p),target=metadataOnly.projectData.artifacts.find(row=>row.id===artifactId);target.fields.FILENAME=target.FILENAME='unverified-evidence.txt';engine.refreshRecordHashes(target,'artifacts');
 const rejected=ingestion.prepare(metadataOnly,{stage:6,promptRecord:pr,text:JSON.stringify(base)});
 assert.equal(rejected.validation.valid,false,'EVIDENCE-ATTACHMENT-CUSTODY: persisted availability without exact custody must fail');
 assert.ok(rejected.validation.issues.some(issue=>issue.code==='UNRESOLVED_EVIDENCE_ATTACHMENT'));assert.equal(rejected.proposal,null);
 const exactEvidence=prepared.proposal.evidence[0],result={scope:pr.scope};
 assert.equal(engine.evaluateEvidenceContract(null,result,[exactEvidence],metadataOnly).sufficient,false,'EVIDENCE-ATTACHMENT-CONSUMER: gate evidence must recheck exact byte custody');
 const stale=structuredClone(p),oldArtifact=stale.projectData.artifacts.find(row=>row.id===artifactId);oldArtifact.scope.inputVersion='INPUT-OBSOLETE';engine.refreshRecordHashes(oldArtifact,'artifacts');
 assert.equal(ingestion.prepare(stale,{stage:6,promptRecord:pr,text:JSON.stringify(base)}).validation.valid,false,'EVIDENCE-ATTACHMENT-SCOPE: actual stored bytes cannot authorize an obsolete input identity');
 const pending=structuredClone(prepared.project),pendingArtifact=pending.projectData.artifacts.find(row=>row.id===artifactId);pendingArtifact.fields.FILENAME=pendingArtifact.FILENAME='unverified-evidence.txt';engine.refreshRecordHashes(pendingArtifact,'artifacts');
 const beforeCommit=JSON.stringify(pending);
 assert.throws(()=>ingestion.commit(pending,prepared.proposal.proposalId),error=>error.code==='STALE_PROPOSAL','EVIDENCE-ATTACHMENT-PRECOMMIT: custody must be rechecked before acceptance');
 assert.equal(JSON.stringify(pending),beforeCommit,'EVIDENCE-ATTACHMENT-PRECOMMIT: rejected commit preserves canonical state and recoverable raw/proposal work');
 await returnedByteStore.deleteArtifact(artifactId,p.job.JOB_ID);
 const bytesLost=structuredClone(prepared.project),bytesLostBefore=JSON.stringify(bytesLost);
 assert.throws(()=>ingestion.commit(bytesLost,prepared.proposal.proposalId),error=>error.code==='STALE_PROPOSAL','EVIDENCE-ATTACHMENT-BYTES-LOST: actual byte loss must invalidate a pending proposal without a project revision change');
 assert.equal(JSON.stringify(bytesLost),bytesLostBefore,'EVIDENCE-ATTACHMENT-BYTES-LOST: missing bytes must preserve recoverable work');
 assert.equal(engine.evaluateEvidenceContract(null,result,[exactEvidence],p).sufficient,false,'EVIDENCE-ATTACHMENT-BYTES-LOST: canonical evidence cannot remain sufficient after actual bytes disappear');
 await retainReturnedFixture(p,file,blob);
 assert.ok(ingestion.commit(bytesLost,prepared.proposal.proposalId).acceptedChange,'EVIDENCE-ATTACHMENT-RESTORED: reverified exact bytes permit the preserved proposal to progress');
 console.log(JSON.stringify({evidenceAttachmentScopeCustody:true,verificationObservations:[{checkId:'EVIDENCE-ATTACHMENT-SCOPE-CUSTODY',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:141','specification/closed-loop-reliability-controlling-implementation-specification.txt:1490','specification/closed-loop-reliability-controlling-implementation-specification.txt:1503','specification/closed-loop-reliability-controlling-implementation-specification.txt:2321'],boundary:'Actual native Blob put/read/rehash/delete/restore, production response prepare, operator commit preconditions, and canonical evidence consumption; synthetic project and upstream prerequisite setup',expected:{currentBytesAccepted:true,metadataAndStaleAdmissionRejected:true,changedAndMissingBytesPrecommitRejected:true,pendingWorkPreserved:true,evidenceAfterByteLossInsufficient:true,restoredExactBytesProgress:true},observed:{currentBytesAccepted:true,metadataAndStaleAdmissionRejected:true,changedAndMissingBytesPrecommitRejected:true,pendingWorkPreserved:true,evidenceAfterByteLossInsufficient:true,restoredExactBytesProgress:true},passed:true}],synthetic:true,actualBrowser:false}));
 negativeCount+=3;
}

console.log(JSON.stringify(await verifyHumanJobAuthority()));
await verifyHumanDecisionCandidateTargets();
await verifyExternalResponseIdentityShape();
console.log(JSON.stringify(await verifyNestedResponseTypeSafety()));
console.log(JSON.stringify(await verifyExternalNativeReceiptAdmission()));
console.log(JSON.stringify(await verifyResponseTypeBoundaries()));
console.log(JSON.stringify(await verifyStage01CaptureCacheCompatibility()));
console.log(JSON.stringify(await verifyResponseIdentityUiBoundary()));
console.log(JSON.stringify(verifyStage01LegacyCaptureTypes()));
console.log(JSON.stringify(await verifyStage01LegacyNewResponses()));
console.log(JSON.stringify(await verifyObligationDispositionTypes()));
console.log(JSON.stringify(await verifyRepresentationObservationTypes()));
await verifyCanonicalResponseRecovery();
await verifySemanticResponseRetryPreservation();
await verifyCanonicalRetryResponseTypePopulation();
await verifyResponsePendingAuthorityControls();
await verifyNonfiniteResponseNumbers();
await verifyResponseCanonicalValueBoundaries();
console.log(JSON.stringify(await verifySyntaxTransportStage1()));
console.log(JSON.stringify(await verifyReturnedAttachmentBoundaries()));
// The device transport name and the browser media type are claims (Sections 19.7
// and 19.9). Each restored unsound comparison must fail its own named case.
const returnedTransportClaimFaults=[];
for(const [name,oracle]of [["device-name-is-canonical","RETURNED_TRANSPORT_CLAIM_STORED_NAME_ORACLE duplicate-suffix-parenthesized"],["suffix-ignores-digest","RETURNED_TRANSPORT_CLAIM_STORED_NAME_ORACLE duplicate-suffix-different-bytes"],["suffix-ignores-declared-name","RETURNED_TRANSPORT_CLAIM_STORED_NAME_ORACLE renamed-stem-with-suffix-equal-bytes"],["exact-media-type-string","RETURNED_TRANSPORT_CLAIM_ACCEPT_ORACLE media-type-parameter"],["plan-exact-media-type-string","RETURNED_TRANSPORT_CLAIM_PLAN_ORACLE media-type-parameter"]]){
 await assert.rejects(()=>verifyReturnedAttachmentBoundaries({fault:name}),error=>error.code==='ERR_ASSERTION'&&error.message.includes(oracle),'RETURNED_TRANSPORT_CLAIM_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 returnedTransportClaimFaults.push({name,oracle,detected:true});
}
console.log(JSON.stringify({returnedTransportClaims:'PASS',faults:returnedTransportClaimFaults}));

negative('invalid record identity',(e)=>{e.stageData={};const r=sourceProposal('source-both');r.targetId='SOURCE-ALSO';e.records={sources:[r]};},'INVALID_RECORD_IDENTITY');
// The published research PASS_NUMBER field is STRING. Keep relationship
// counterexamples free of an unrelated type error that stops before lookup.
negativeAt('unresolved relationship',3,(e)=>{e.stageData={};e.records={research:[{tempKey:'research-1',fields:{PASS_NUMBER:'1',EXACT_PORTION_EXAMINED:'Controlled source portion',FINDING_CLASSIFICATION:'FACT',SOURCE_EVIDENCE:'Controlled evidence'},relationships:{SOURCE_ID:{recordId:'SOURCE-DOES-NOT-EXIST'}},evidenceRefs:['evidence-1']}]};},'UNRESOLVED_RELATIONSHIP');
negativeAt('wrong relationship type',14,(e)=>{e.stageData={};e.records={rootCauses:[{tempKey:'wrong-type',fields:{CATEGORY:'INSTRUCTION',LAYER_TRACE:'trace',EARLIEST_DEFECTIVE_LAYER:'INSTRUCTION',ROOT_CAUSE:'cause',EVIDENCE:'evidence',DOWNSTREAM_INVALIDATION:'downstream'},relationships:{DEFECT_ID:{tempKey:'wrong-type'}},evidenceRefs:['evidence-1']}]};},'WRONG_RELATIONSHIP_TYPE');
negativeAt('wrong relationship cardinality',3,(e)=>{e.stageData={};e.records={research:[{tempKey:'research-cardinality',fields:{PASS_NUMBER:'1',EXACT_PORTION_EXAMINED:'Controlled source portion',FINDING_CLASSIFICATION:'FACT',SOURCE_EVIDENCE:'Controlled evidence'},relationships:{SOURCE_ID:[{recordId:'SOURCE-A'},{recordId:'SOURCE-B'}]},evidenceRefs:['evidence-1']}]};},'WRONG_VALUE_TYPE');
negative('mixed human input response',(e)=>{e.responseType='HUMAN_INPUT_REQUIRED';e.humanInputRequests=[{temporaryKey:'q',question:'Need input?',whyRequired:'Human authority required.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}];},'MIXED_RESPONSE_TYPE');
negative('mixed blocked response',(e)=>{e.responseType='BLOCKED';e.unresolved=[{temporaryKey:'u',kind:'MISSING_AUTHORITY',description:'Missing authority',whyBlocking:'Cannot proceed',affectedStageFields:[],affectedRecords:[],blocking:true}];},'MIXED_RESPONSE_TYPE');
negative('mixed execution failed response',(e)=>{e.responseType='EXECUTION_FAILED';e.unresolved=[{temporaryKey:'u',kind:'EXECUTION_FAILURE',description:'Execution failed',whyBlocking:'Cannot proceed',affectedStageFields:[],affectedRecords:[],blocking:true}];},'MIXED_RESPONSE_TYPE');
negative('empty data proposal',(e)=>{e.stageData={};e.records={};},'EMPTY_DATA_PROPOSAL');
// The physical-capacity owner imported above independently checks the actual
// evidence ceiling plus one and raw-byte rejection. The old ordinary500 limit
// must not reject this within-budget complete-replacement response.
{
  const p=project('JOB-EVIDENCE-501-COMPLETE'),promptRecord=savePrompt(p,2),e=validEnvelope(p,2,promptRecord);
  e.evidence=Array.from({length:501},(_,i)=>({temporaryKey:`e-${i}`,kind:'WORKFLOW_EVIDENCE',description:'e',location:'fixture',content:'e'}));
  const text=JSON.stringify(e),prepared=ingestion.prepare(p,{stage:2,text,promptRecord});
  assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));assert.ok(prepared.proposal);
  assert.equal(prepared.rawRecord.completeRawResponse,text);assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p));
}

// Attachment declarations are claims; only application-hashed supplied bytes may satisfy them.
{
  const attachmentBlob=new Blob([new Uint8Array(48203).fill(65)],{type:'application/pdf'}),exactFile={artifactId:'ARTIFACT-ATTACHMENT-1',name:'result.pdf',type:'application/pdf',size:attachmentBlob.size,sha256:await globalThis.closedLoopHash.sha256Bytes(attachmentBlob)};
  const make=(job='JOB-ATTACHMENT')=>{const p=project(job),stage=2,pr=saveAttachmentPrompt(p,stage),e=validEnvelope(p,stage,pr);e.attachments=[{temporaryKey:'attachment-1',filename:'result.pdf',mediaType:'application/pdf',byteSize:exactFile.size,sha256:exactFile.sha256,required:true}];issuedDeclarations(pr,e);e.evidence[0].attachmentRef={tempKey:'attachment-1'};return {p,stage,pr,e,exactFile:{...exactFile,artifactId:artifactFixtureId(engine,p,'ATTACHMENT-FILE')}};};
  {const {p,stage,pr,e,exactFile}=make('JOB-ATTACHMENT-VALID'),files=[{...exactFile,attachmentSlotId:ingestion.attachmentSlotPlan(p,e,pr)[0].attachmentSlotId}],options={...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr,files};
   const unverified=ingestion.prepare(p,options);assert.equal(unverified.validation.valid,false,'RETURNED_FILE_CUSTODY_ORACLE: selected metadata without stored bytes must be rejected');assert.ok(unverified.validation.issues.some(item=>item.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED'));assert.equal(unverified.proposal,null);assert.equal(unverified.project.projectData.artifacts.length,0);assert.deepEqual(unverified.project.projectData.acceptedChanges,acceptedFixtureBaseline(p));
   await retainReturnedFixture(p,exactFile,attachmentBlob);const prepared=ingestion.prepare(p,options);if(!prepared.validation.valid)throw new Error(`Valid verified attachment rejected: ${JSON.stringify(prepared.validation.issues)}`);if(prepared.proposal.tempToCanonical['attachment-1']?.id!==exactFile.artifactId||prepared.proposal.evidence[0].ATTACHMENT_ID!==exactFile.artifactId)throw new Error('Verified attachment temporary key did not resolve to the canonical artifact ID.');assert.equal(prepared.project.projectData.artifacts.length,0);assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p));}
  for(const [name,files,mutate,code] of [
    ['missing required attachment',[],()=>{},'MISSING_REQUIRED_ATTACHMENT'],
    ['wrong attachment filename',[exactFile],e=>{e.attachments[0].filename='other.pdf';},'ATTACHMENT_FILENAME_MISMATCH'],
    ['wrong attachment byte size',[exactFile],e=>{e.attachments[0].byteSize=48204;},'ATTACHMENT_BYTE_SIZE_MISMATCH'],
    ['wrong attachment hash',[exactFile],e=>{e.attachments[0].sha256='b'.repeat(64);},'ATTACHMENT_SHA256_MISMATCH']
  ]){const {p,stage,pr,e}=make(`JOB-${name.replace(/[^A-Z0-9]/gi,'').toUpperCase()}`);mutate(e);const mapped=files.map(file=>({...file,artifactId:artifactFixtureId(engine,p,'ATTACHMENT-FILE'),attachmentSlotId:ingestion.attachmentSlotPlan(p,e,pr)[0].attachmentSlotId}));for(const file of mapped)await retainReturnedFixture(p,file,attachmentBlob);const prepared=ingestion.prepare(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr,files:mapped});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code===code))throw new Error(`${name}: expected ${code}; got ${prepared.validation.issues.map(i=>i.code).join(', ')}.`);assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),`${name}: canonical state changed.`);negativeCount++;}
}

// Duplicate response is semantic, not whitespace-sensitive.
{
  let p=project('JOB-NEG-DUPLICATE'),stage=2,promptRecord=savePrompt(p,stage),envelope=validEnvelope(p,stage,promptRecord),text=JSON.stringify(envelope);
  const first=ingestion.prepare(p,{stage,text,promptRecord});
  if(!first.validation.valid)throw new Error('Duplicate fixture first response unexpectedly invalid.');
  const reordered={...envelope,warnings:[...envelope.warnings]};const second=ingestion.prepare(first.project,{stage,text:JSON.stringify(reordered,null,2),promptRecord});
  if(!second.duplicate||second.rawRecord.rawResponseId!==first.rawRecord.rawResponseId||second.receipt.receiptId!==first.receipt.receiptId)throw new Error('Semantic duplicate with different whitespace did not return the existing response and receipt.');
  negativeCount++;
}

// HUMAN_INPUT_REQUIRED must contain actual blocking human-authority work.
{
 const p=project('JOB-NONBLOCKING-HUMAN-INPUT'),stage=1,promptRecord=savePrompt(p,stage);
 const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:promptRecord.operation,promptIdentity:{instructionId:promptRecord.instructionId,bodySha256:promptRecord.bodySha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature},scope:promptRecord.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'question-optional',question:'Optional preference?',whyRequired:'This preference is not required to continue.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:false}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
 const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord});
 if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='MISSING_BLOCKING_HUMAN_INPUT_REQUEST'))throw new Error('All-nonblocking HUMAN_INPUT_REQUIRED was accepted.');
 if(prepared.project.projectData.acceptedChanges.length)throw new Error('Invalid clarification mutated canonical state.');
 negativeCount++;
}

// Clarification loop: structured question -> accepted question record -> human answer -> INPUT version increments.
{
  let p=project('JOB-CLARIFICATION'),stage=1,promptRecord=savePrompt(p,stage);
  const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:promptRecord.operation,promptIdentity:{instructionId:promptRecord.instructionId,bodySha256:promptRecord.bodySha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature},scope:promptRecord.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'question-1',question:'Which jurisdiction controls the requested release?',whyRequired:'The operator must establish jurisdictional scope.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord});
  if(!prepared.validation.valid)throw new Error(`Clarification envelope rejected: ${JSON.stringify(prepared.validation.issues)}`);
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFICATION_OPERATOR'});p=committed.project;
  const request=p.projectData.humanInputRequests.at(-1);if(!request||request.status!=='OPEN')throw new Error('Human clarification request was not created.');
  const before=p.job.CURRENT_INPUT_VERSION;
  const answered=ingestion.answerHumanInput(p,{[request.requestId]:'United States'},{operator:'VERIFICATION_OPERATOR'});p=answered.project;
  if(p.job.CURRENT_INPUT_VERSION===before)throw new Error('Clarification answer did not create a new User Job Input version.');
  if(engine.unresolvedHumanRequests(p,stage).length)throw new Error('Answered clarification remained open.');
}

// Exact primitive value-validator failures, including values JSON cannot represent faithfully.
for(const [name,definition,value,code] of [
  ['non-finite number',{valueType:'NUMBER',enumValues:[],nullable:false},Infinity,'WRONG_VALUE_TYPE'],
  ['integer required',{valueType:'INTEGER',enumValues:[],nullable:false},1.5,'WRONG_VALUE_TYPE'],
  ['boolean required',{valueType:'BOOLEAN',enumValues:[],nullable:false},'true','WRONG_VALUE_TYPE'],
  ['array required',{valueType:'STRING_ARRAY',enumValues:[],nullable:false},'x','WRONG_VALUE_TYPE'],
  ['empty required array',{valueType:'STRING_ARRAY',enumValues:[],nullable:false},[],'EMPTY_REQUIRED_ARRAY']
]){const issues=[];ingestion.validateValue(definition,value,`/${name}`,issues,{required:true});if(!issues.some(i=>i.code===code))throw new Error(`${name}: expected ${code}.`);negativeCount++;}

console.log(JSON.stringify({stagesExercised:allStages.length,responseSchema:schema.RESPONSE_SCHEMA,negativeCases:negativeCount,clarificationLoop:true,atomicPrecommit:true,extractionManifest:true,canonicalIdsApplicationAssigned:true,scopeIdentityMatrix:true,scopeChecks,negativeObservations,verifiedAttachmentBinding:true,sourceIdentityStatuses},null,2));

// PR3 transaction/disposition invariants.
{let p=project('JOB-PR3-IDEMP'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr);const first=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});const accepted=ingestion.commit(first.project,first.proposal.proposalId,{operator:'VERIFY'});const again=ingestion.commit(accepted.project,first.proposal.proposalId,{operator:'VERIFY'});if(!again.idempotent||again.project.projectData.acceptedChanges.length!==accepted.project.projectData.acceptedChanges.length)throw new Error('Repeat acceptance was not idempotent.');const repeated=ingestion.prepare(accepted.project,{stage,text:JSON.stringify(e),promptRecord:pr});if(!repeated.duplicate||repeated.receipt?.receiptId!==accepted.receipt?.receiptId)throw new Error('Repeated canonical envelope did not return existing receipt/disposition.');const manifest=accepted.manifest;if(!manifest.entries.some(x=>/^\/records\/[^/]+\/0\/fields\//.test(x.jsonPointer||''))&&!manifest.entries.some(x=>/^\/stageData\//.test(x.jsonPointer||'')))throw new Error('Extraction manifest does not contain exact response JSON pointers.');}
{let p=project('JOB-PR3-QUESTION'),stage=1,pr=savePrompt(p,stage);const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'q1',question:'Need number?',whyRequired:'Human-only value.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],answerType:'NUMBER',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});const control=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'});p=control.project;if(p.projectData.acceptedChanges.length)throw new Error('Question set counted as accepted DATA change.');const q=p.projectData.humanInputRequests.at(-1);let bad=false;try{ingestion.answerHumanInput(p,{[q.requestId]:'3'},{operator:'VERIFY'});}catch{bad=true;}if(!bad)throw new Error('NUMBER answer accepted a string.');const oldPrompt=pr.instructionId;const answered=ingestion.answerHumanInput(p,{[q.requestId]:3},{operator:'VERIFY'});p=answered.project;if(p.projectData.generatedPrompts.find(x=>(x.instructionId||x.promptId)===oldPrompt)?.invalidatedBy==null)throw new Error('Clarification did not invalidate prior prompt.');if(!answered.generatedPromptIds[0]||answered.generatedPromptIds[0]===oldPrompt)throw new Error('Clarification did not regenerate the stage prompt.');}
{let p=project('JOB-PR3-REJECT'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr),prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});p=ingestion.reject(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY',reason:'Controlled rejection.'}).project;let blocked=false;try{ingestion.commit(p,prepared.proposal.proposalId,{operator:'VERIFY'});}catch(error){blocked=error.code==='PROPOSAL_NOT_ACCEPTABLE';}if(!blocked)throw new Error('Acceptance after rejection was not prohibited.');negativeCount++;}
{let p=project('JOB-PR3-STALE-REVISION'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr),prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});p=prepared.project;p.revision=Number(p.revision||0)+1;let stale=false;try{ingestion.commit(p,prepared.proposal.proposalId,{operator:'VERIFY'});}catch(error){stale=error.code==='STALE_PROPOSAL';}if(!stale)throw new Error('Proposal stale after project revision change was accepted.');negativeCount++;}
{let p=project('JOB-PR3-STALE-PROMPT-ENGINE'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr);pr.promptEngineVersion='closed-loop-prompt-engine/obsolete';const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='STALE_PROMPT_ENGINE_VERSION'))throw new Error('Response to an obsolete prompt-engine instruction was accepted.');assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),'Obsolete prompt-engine response mutated canonical state.');negativeCount++;}
{let p=project('JOB-PR3-STALE-PROPOSAL-ENGINE'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr),prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});const proposal=prepared.project.projectData.responseProposals.find(x=>x.proposalId===prepared.proposal.proposalId);proposal.preconditions.promptEngineVersion='closed-loop-prompt-engine/obsolete';let stale=false;try{ingestion.commit(prepared.project,proposal.proposalId,{operator:'VERIFY'});}catch(error){stale=error.code==='STALE_PROPOSAL';}if(!stale)throw new Error('Proposal created under an obsolete prompt engine was accepted.');assert.deepEqual(prepared.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),'Obsolete prompt-engine proposal mutated canonical state.');negativeCount++;}
console.log(JSON.stringify({pr3Dispositions:true,preconditions:true,promptEnginePreconditions:true,idempotentAcceptance:true,canonicalEnvelopeIdempotency:true,typedHumanAnswers:true,clarificationPromptInvalidation:true,exactManifestPointers:true,acceptanceAfterRejectionBlocked:true,staleProjectRevisionBlocked:true,totalNegativeCases:negativeCount},null,2));
// Rejected output refinement becomes explicit controlling prompt context.
{let p=project('JOB-REFINEMENT-LOOP'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr),prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});preparePromptPrerequisites(prepared.project,stage);const result=ingestion.reject(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY',reason:'Add the missing controlling-source rationale and make the result more complete.',requestCorrection:true});p=result.project;const old=p.projectData.generatedPrompts.find(x=>(x.instructionId||x.promptId)===pr.instructionId),replacement=p.projectData.generatedPrompts.filter(x=>Number(x.stage)===stage&&!x.invalidatedBy).at(-1);if(!old?.invalidatedBy||!replacement||replacement.instructionId===pr.instructionId||!replacement.prompt.includes('Add the missing controlling-source rationale and make the result more complete.'))throw new Error('Correction request was not bound into a replacement prompt.');}
// EXECUTION_FAILED is fail-closed and a successful exact-scope replacement resolves it.
{let p=project('JOB-EXECUTION-FAIL-CLOSED'),stage=1,pr=savePrompt(p,stage);const fail={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'EXECUTION_FAILED',humanInputRequests:[],stageData:{},records:{},evidence:[],unresolved:[{temporaryKey:'failure-1',kind:'TOOL_FAILURE',description:'Required tool failed.',whyBlocking:'The operation could not be executed.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};let prepared=ingestion.prepare(p,{stage,text:JSON.stringify(fail),promptRecord:pr});p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;if(p.stages[stage].status!=='BLOCKED'||!engine.gate(stage,p).reasons.some(x=>x.includes('execution failure')))throw new Error('Accepted execution failure did not fail closed.');const replacement=validEnvelope(p,stage,pr);prepared=ingestion.prepare(p,{stage,text:JSON.stringify(replacement),promptRecord:pr});p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;if(p.projectData.executionFailures.some(x=>Number(x.stage)===stage&&!x.resolvedBy&&!x.invalidatedBy))throw new Error('Successful replacement did not resolve execution failure.');}

{let p=project('JOB-PARALLEL-PROMPT-VALIDATION'),stage=17;p.revision=0;const a={...fixtureBuildPrompt(stage,p,{operation:'EXECUTE_RUN',scope:{runId:'RUN-A',contextId:'CTX-A'}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(a);const b={...fixtureBuildPrompt(stage,p,{operation:'EXECUTE_RUN',scope:{runId:'RUN-B',contextId:'CTX-B'}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(b);assert.equal(a.scope.iterationId,engine.currentScope(p).iterationId,'PROMPT_SCOPE_CURRENT_PARENT_ORACLE');assert.equal(b.scope.iterationId,a.scope.iterationId,'PROMPT_SCOPE_SAME_ITERATION_ORACLE');assert.notEqual(b.scope.runId,a.scope.runId,'PROMPT_SCOPE_DISTINCT_RUN_ORACLE');assert.notEqual(b.scope.contextId,a.scope.contextId,'PROMPT_SCOPE_DISTINCT_CONTEXT_ORACLE');const q={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:a.operation,promptIdentity:{instructionId:a.instructionId,bodySha256:a.bodySha256,contractSha256:a.contractSha256,contextSignature:a.contextSignature},scope:a.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'parallel-q',question:'Provide the missing run-specific value.',whyRequired:'The selected run cannot continue without it.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(q),promptRecord:a});if(!prepared.validation.valid)throw new Error('Unrelated newer run prompt incorrectly staled the controlling run prompt: '+JSON.stringify(prepared.validation.issues));
 // Component identity control only: these are generated prompt records, not
 // concurrent external-operation reservations under Section 35.6.
 const acceptedBefore=engine.clone(p.projectData.acceptedChanges),sameTarget=engine.clone(p),replacement=prompts.reserveAndBuildPromptRecord(sameTarget,stage,{operation:a.operation,scope:Object.fromEntries(Object.entries(a.scope).filter(([key])=>key!=='projectRevision'))}).prompt;assert.equal(sameTarget.projectData.generatedPrompts.filter(x=>x.instructionId===replacement.instructionId).length,1,'PROMPT_SCOPE_SINGLE_REPLACEMENT_ORACLE');assert.equal(sameTarget.projectData.operationReservations.filter(x=>engine.recordId(x,'operationReservations')===replacement.operationReservationId).length,1,'PROMPT_SCOPE_SINGLE_RESERVATION_ORACLE');
 assert.notEqual(replacement.instructionId,a.instructionId);const reservation=sameTarget.projectData.operationReservations.find(x=>engine.recordId(x,'operationReservations')===replacement.operationReservationId);assert.equal(engine.recordValue(reservation,'PROMPT_ID'),replacement.instructionId);assert.deepEqual(engine.recordValue(reservation,'SCOPE'),replacement.scope);const superseded=ingestion.prepare(sameTarget,{stage,text:JSON.stringify(q),promptRecord:a});assert.equal(superseded.proposal,null,'PROMPT_SCOPE_INVALID_NO_PROPOSAL_ORACLE');assert.deepEqual(superseded.project.projectData.responseProposals,sameTarget.projectData.responseProposals,'PROMPT_SCOPE_INVALID_PROPOSALS_PRESERVED_ORACLE');assert.equal(superseded.validation.valid,false,'PROMPT_SCOPE_SUPERSEDED_REJECTION_ORACLE');assert(superseded.validation.issues.some(x=>x.code==='STALE_PROMPT_IDENTITY'),'PROMPT_SCOPE_SUPERSEDED_REASON_ORACLE');assert.deepEqual(superseded.project.projectData.acceptedChanges,acceptedBefore,'PROMPT_SCOPE_REJECTION_PRESERVATION_ORACLE');
 const missingIteration=engine.clone(p);missingIteration.projectData.iterations=[];missingIteration.job.CURRENT_ITERATION='NOT APPLICABLE';const stale=ingestion.prepare(missingIteration,{stage,text:JSON.stringify(q),promptRecord:a});assert.equal(stale.proposal,null,'PROMPT_SCOPE_INVALID_NO_PROPOSAL_ORACLE');assert.deepEqual(stale.project.projectData.responseProposals,missingIteration.projectData.responseProposals,'PROMPT_SCOPE_INVALID_PROPOSALS_PRESERVED_ORACLE');assert.equal(stale.validation.valid,false,'PROMPT_SCOPE_MISSING_ITERATION_REJECTION_ORACLE');assert(stale.validation.issues.some(x=>x.code==='STALE_SCOPE'),'PROMPT_SCOPE_MISSING_ITERATION_REASON_ORACLE');assert.deepEqual(stale.project.projectData.acceptedChanges,acceptedBefore,'PROMPT_SCOPE_STALE_PRESERVATION_ORACLE');}
{let p=project('JOB-SCOPED-CLARIFICATION'),stage=17;p.revision=0;const pr={...fixtureBuildPrompt(stage,p,{operation:'EXECUTE_RUN',scope:{runId:'RUN-CLARIFY',contextId:'CTX-CLARIFY'}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);const q={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'scoped-q',question:'Provide the run-specific missing input.',whyRequired:'This exact run is missing required human authority.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};let prepared=ingestion.prepare(p,{stage,text:JSON.stringify(q),promptRecord:pr});if(!prepared.validation.valid)throw new Error('Scoped clarification response invalid: '+JSON.stringify(prepared.validation.issues));p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;const request=p.projectData.humanInputRequests.at(-1);preparePromptPrerequisites(p,stage);const answered=ingestion.answerHumanInput(p,{[request.requestId]:'Exact run-specific answer'},{operator:'VERIFY'});p=answered.project;const storedRequest=p.projectData.humanInputRequests.find(x=>x.requestId===request.requestId),answer=p.projectData.humanInputAnswers.find(x=>x.requestId===request.requestId),clarification=p.projectData.userEntered.clarifications.find(x=>x.requestId===request.requestId);assert.equal(storedRequest.promptId,pr.instructionId);assert.equal(storedRequest.question,'Provide the run-specific missing input.');assert.equal(storedRequest.operation,'EXECUTE_RUN');assert.equal(storedRequest.scope.runId,pr.scope.runId);assert.equal(storedRequest.scope.contextId,pr.scope.contextId);assert.equal(storedRequest.status,'ANSWERED','SCOPED_CLARIFICATION_REQUEST_ORACLE');assert.equal(storedRequest.answerId,answer.answerId);for(const row of [answer,clarification]){assert.equal(row.answer,'Exact run-specific answer','SCOPED_CLARIFICATION_EXACT_ANSWER_ORACLE');assert.equal(row.operation,'EXECUTE_RUN');assert.equal(row.scope.runId,pr.scope.runId);assert.equal(row.scope.contextId,pr.scope.contextId);}assert.equal(answer.inputVersion,p.job.CURRENT_INPUT_VERSION);assert(p.projectData.generatedPrompts.find(x=>x.instructionId===pr.instructionId).invalidatedBy,'SCOPED_CLARIFICATION_PRIOR_INVALIDATION_ORACLE');assert.equal(answered.generatedPromptIds.length,1);assert.notEqual(answered.generatedPromptIds[0],pr.instructionId);const returnedPrompt=p.projectData.generatedPrompts.find(x=>x.instructionId===answered.generatedPromptIds[0]);assert(returnedPrompt&&!returnedPrompt.invalidatedBy,'SCOPED_CLARIFICATION_RETURNED_ID_ORACLE');assert.equal(returnedPrompt.operation,'EXECUTE_RUN');assert.equal(returnedPrompt.scope.runId,pr.scope.runId);assert.equal(returnedPrompt.scope.contextId,pr.scope.contextId);const active=p.projectData.generatedPrompts.filter(x=>Number(x.stage)===stage&&!x.invalidatedBy);assert.equal(active.length,1,'SCOPED_CLARIFICATION_SINGLE_ACTIVE_PROMPT_ORACLE');if(!active.some(x=>x.operation==='EXECUTE_RUN'&&x.scope?.runId===pr.scope.runId&&x.scope?.contextId===pr.scope.contextId))throw new Error('Scoped clarification did not regenerate the exact operation/run prompt.');if(active.some(x=>x.operation==='FREEZE'))throw new Error('Scoped clarification incorrectly regenerated the stage default operation.');}


// Raw capture audit scope must be controlled by the persisted prompt, not a caller-supplied context hint.
{
  const p=project('JOB-RAW-SCOPE');
  p.job.CURRENT_ITERATION='ITERATION-SCOPE-001';
  const prompt=fixtureBuildPrompt(17,p,{operation:'EXECUTE_RUN',scope:{iterationId:'ITERATION-SCOPE-001',candidateId:'CANDIDATE-SCOPE-001',runId:'RUN-SCOPE-001',contextId:'CONTEXT-SCOPE-001'}});
  p.projectData.generatedPrompts.push({...prompt,generatedAt:new Date().toISOString()});
  const captured=ingestion.captureRaw(p,{stage:17,text:'{}',promptRecord:prompt,contextId:'MISLEADING-CALLER-CONTEXT'});
  if(captured.rawRecord.runId!==prompt.scope.runId||captured.rawRecord.contextId!==prompt.scope.contextId||captured.rawRecord.iteration!==prompt.scope.iterationId)throw new Error('Raw-response audit identity is not bound to the controlling prompt scope.');
}


// Accepted BLOCKED canonical blockers must carry a hash of the complete stored record.
{
  let p=project('JOB-BLOCKER-RECORD-HASH'),stage=2,pr=savePrompt(p,stage);
  const blocked={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'BLOCKED',humanInputRequests:[],stageData:{},records:{},evidence:[],unresolved:[{temporaryKey:'blocked-1',kind:'MISSING_APPLICATION_CONTEXT',description:'Required application context is unavailable.',whyBlocking:'The current stage cannot proceed reliably.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(blocked),promptRecord:pr});
  if(!prepared.validation.valid)throw new Error('Blocked-response regression fixture is invalid: '+JSON.stringify(prepared.validation.issues));
  p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;
  const blocker=p.projectData.blockers.at(-1),expected=globalThis.closedLoopHash.recordSha256(blocker);
  if(!blocker||blocker.recordSha256!==expected||blocker.sha256!==expected)throw new Error('Accepted BLOCKED canonical blocker does not carry a recomputable complete-record hash.');
}


// A later accepted replacement resolves only earlier agent BLOCKED records in the exact stage/operation/scope lane.
{
  let p=project('JOB-BLOCKER-RECOVERY'),stage=2,pr=savePrompt(p,stage);
  const blocked={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'BLOCKED',humanInputRequests:[],stageData:{},records:{},evidence:[],unresolved:[{temporaryKey:'blocked-recovery-1',kind:'MISSING_APPLICATION_CONTEXT',description:'Required application context is unavailable.',whyBlocking:'The current stage cannot proceed reliably.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};
  let prepared=ingestion.prepare(p,{stage,text:JSON.stringify(blocked),promptRecord:pr});
  if(!prepared.validation.valid)throw new Error('Blocked recovery fixture is invalid: '+JSON.stringify(prepared.validation.issues));
  p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;
  const agentBlocker=p.projectData.blockers.at(-1);if(!agentBlocker||engine.openBlockers(p,stage).length!==1)throw new Error('Accepted BLOCKED response did not create exactly one open agent blocker.');
  const humanBlocker=engine.createHumanBlocker(p,{stage,reason:'Independent human blocker must remain open.',operatorLabel:'VERIFY'});
  const replacementPrompt=savePrompt(p,stage),replacement=validEnvelope(p,stage,replacementPrompt);
  prepared=ingestion.prepare(p,{stage,text:JSON.stringify(replacement),promptRecord:replacementPrompt});
  if(!prepared.validation.valid)throw new Error('Replacement recovery fixture is invalid: '+JSON.stringify(prepared.validation.issues));
  p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;
  const resolved=p.projectData.blockers.find(x=>engine.recordId(x,'blockers')===engine.recordId(agentBlocker,'blockers')),stillOpen=p.projectData.blockers.find(x=>engine.recordId(x,'blockers')===engine.recordId(humanBlocker,'blockers'));
  if(engine.recordValue(resolved,'STATUS')!=='RESOLVED'||engine.recordValue(resolved,'RESOLUTION_EVIDENCE')==='NONE')throw new Error('Accepted replacement did not resolve the earlier exact-lane agent blocker.');
  if(engine.recordValue(stillOpen,'STATUS')!=='OPEN')throw new Error('Accepted replacement incorrectly resolved an unrelated human blocker.');
  if(resolved.recordSha256!==globalThis.closedLoopHash.recordSha256(resolved)||resolved.sha256!==resolved.recordSha256)throw new Error('Resolved blocker hash was not refreshed from complete canonical state.');
}


// Semantic response-type and reference validation must fail closed.
{
  const issues=[];
  ingestion.validateValue({valueType:'REFERENCE',nullable:false,enumValues:[]},123,'/ref',issues);
  if(!issues.some(x=>x.code==='WRONG_VALUE_TYPE'))throw new Error('Numeric scalar REFERENCE escaped type validation.');
  const arrayIssues=[];
  ingestion.validateValue({valueType:'REFERENCE_ARRAY',nullable:false,enumValues:[]},['REQ-1',2],'/refs',arrayIssues);
  if(!arrayIssues.some(x=>x.code==='WRONG_VALUE_TYPE'))throw new Error('Mixed REFERENCE_ARRAY escaped item validation.');
  console.log(JSON.stringify({primitiveReferenceTypes:true,cases:[
    {caseId:'scalar-reference-number',issueCodes:issues.map(row=>row.code)},
    {caseId:'reference-array-mixed-item',issueCodes:arrayIssues.map(row=>row.code)}
  ]}));
}
{
  const p=project('JOB-BLOCKED-SEMANTICS'),stage=1,pr={...fixtureBuildPrompt(stage,p),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);
  const base={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,humanInputRequests:[],stageData:{},records:{},evidence:[],warnings:[],attachments:[]};
  const nonblocking={...base,responseType:'BLOCKED',unresolved:[{temporaryKey:'u1',kind:'MISSING_EVIDENCE',description:'Nonblocking observation',whyBlocking:'It is explicitly not blocking.',affectedStageFields:[],affectedRecords:[],blocking:false}]};
  const blocked=ingestion.prepare(p,{stage,text:JSON.stringify(nonblocking),promptRecord:pr});
  if(blocked.validation.valid||!blocked.validation.issues.some(x=>x.code==='MISSING_BLOCKING_UNRESOLVED'))throw new Error('BLOCKED without an actual blocker was accepted.');
  const mixed={...base,responseType:'DATA_PROPOSAL',stageData:{EXACT_DELIVERABLE_REQUESTED:'Self-contained specification'},evidence:[{temporaryKey:'e1',kind:'WORKFLOW_EVIDENCE',description:'Fixture',location:'test',content:'fixture'}],unresolved:[{temporaryKey:'u2',kind:'MISSING_EVIDENCE',description:'Blocking missing evidence',whyBlocking:'Cannot proceed reliably.',affectedStageFields:[],affectedRecords:[],blocking:true}]};
  const mixedResult=ingestion.prepare(p,{stage,text:JSON.stringify(mixed),promptRecord:pr});
  if(mixedResult.validation.valid||!mixedResult.validation.issues.some(x=>x.code==='MIXED_RESPONSE_TYPE'&&x.path==='/unresolved'))throw new Error('DATA_PROPOSAL with a blocking unresolved item was accepted.');
  const failed={...base,responseType:'EXECUTION_FAILED',humanInputRequests:[{temporaryKey:'q1',question:'Supply value?',whyRequired:'Needed after failure.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],unresolved:[{temporaryKey:'u3',kind:'EXECUTION_FAILURE',description:'Execution failed',whyBlocking:'Execution did not complete.',affectedStageFields:[],affectedRecords:[],blocking:true}]};
  const failedResult=ingestion.prepare(p,{stage,text:JSON.stringify(failed),promptRecord:pr});
  if(failedResult.validation.valid||!failedResult.validation.issues.some(x=>x.code==='MIXED_RESPONSE_TYPE'))throw new Error('EXECUTION_FAILED silently accepted human-input requests that commit would discard.');
}

// Operation field surfaces and record identity modes are enforced fail closed.
{
  let p=project('JOB-NEG-OPERATION-STAGEDATA'),stage=17;const pr={...fixtureBuildPrompt(stage,p,{operation:'EXECUTE_RUN',scope:{runId:'RUN-OP-1',contextId:'CTX-OP-1'}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{VERIFY_COMPLETED:'TRUE'},records:{},evidence:[{temporaryKey:'op-evidence',kind:'WORKFLOW_EVIDENCE',description:'operation isolation',location:'fixture',content:'operation isolation'}],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='FIELD_OWNERSHIP_VIOLATION'))throw new Error('EXECUTE_RUN accepted application-owned VERIFY stageData.');negativeCount++;
}
{
  const p=project('JOB-NEG-NONRESERVED-TARGET'),stage=2,pr=savePrompt(p,stage),e=validEnvelope(p,stage,pr);e.stageData={};e.records={sources:[sourceProposal('source-policy')]};delete e.records.sources[0].tempKey;e.records.sources[0].targetId='SOURCE-000001';const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='INVALID_RECORD_IDENTITY'))throw new Error('Non-reserved collection accepted targetId update semantics.');negativeObservations.push({checkId:'ingestion.invalid.append-only-targetId',name:'append-only targetId update',stage,expectedCode:'INVALID_RECORD_IDENTITY',observedCodes:prepared.validation.issues.map(issue=>issue.code),accepted:prepared.validation.valid,acceptedChanges:prepared.project.projectData.acceptedChanges.length-acceptedFixtureBaseline(p).length,acceptedPrefixChanges:acceptedFixtureBaseline(p).length});negativeCount++;
}
function completeFields(collection){const definition=schema.RECORD_SCHEMAS[collection],fields={};for(const name of definition.required)if(definition.fieldDefinitions[name]?.producer===schema.PRODUCER.AGENT)fields[name]=valueForDefinition(definition.fieldDefinitions[name]);return fields;}
function proposalEnvelope(p,stage,pr,records){return {schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records,evidence:[{temporaryKey:'policy-evidence',kind:'WORKFLOW_EVIDENCE',description:'record identity policy',location:'fixture',content:'record identity policy'}],unresolved:[],warnings:[],attachments:[]};}
{
  let p=project('JOB-NEG-RESERVED-TEMPKEY'),stage=21;p.job.CURRENT_BASELINE_ID='BASELINE-000001';p.job.CURRENT_PRODUCT_ID='PRODUCT-000001';const pr={...fixtureBuildPrompt(stage,p),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);const e=proposalEnvelope(p,stage,pr,{products:[{tempKey:'new-product',fields:completeFields('products'),relationships:{},evidenceRefs:['policy-evidence']}]});const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='INVALID_RECORD_IDENTITY'))throw new Error('Application-reserved collection accepted tempKey creation.');negativeCount++;
}
{
  let p=project('JOB-NEG-COMPLETED-TARGET'),stage=21,productId='PRODUCT-000001';preparePromptPrerequisites(p,stage);p.job.CURRENT_BASELINE_ID='BASELINE-000001';p.job.CURRENT_PRODUCT_ID=productId;p.projectData.products.push({id:productId,stage,active:true,status:'COMPLETED',scope:{baselineId:'BASELINE-000001',productId},fields:{PRODUCT_ID:productId,BASELINE_ID:'BASELINE-000001',STATUS:'RESERVED'},PRODUCT_ID:productId,BASELINE_ID:'BASELINE-000001',STATUS:'RESERVED'});const pr={...fixtureBuildPrompt(stage,p),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);assert(engine.records(p,'products').some(row=>engine.recordId(row,'products')===productId&&engine.isActiveRecord(row)&&row.status==='COMPLETED'),'COMPLETED_TARGET_ACTIVE_PRECONDITION_ORACLE');const e=proposalEnvelope(p,stage,pr,{products:[{targetId:productId,fields:completeFields('products'),relationships:{},evidenceRefs:['policy-evidence']}]});const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='INVALID_RESERVED_TARGET'))throw new Error('Completed reserved target was agent-completable a second time.');negativeCount++;
}
{
  let p=project('JOB-NEG-TARGET-SCOPE'),stage=11,runId='RUN-SCOPE-B';preparePromptPrerequisites(p,stage);p.projectData.runs.push({id:runId,stage,active:true,status:'RESERVED',scope:{},fields:{RUN_ID:runId,CONTEXT_ID:'CTX-SCOPE-B'},RUN_ID:runId,CONTEXT_ID:'CTX-SCOPE-B'});const pr={...fixtureBuildPrompt(stage,p,{scope:{runId:'RUN-SCOPE-A',contextId:'CTX-SCOPE-A'}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);assert(engine.records(p,'runs').some(row=>engine.recordId(row,'runs')===runId&&engine.isActiveRecord(row)),'TARGET_SCOPE_ACTIVE_WRONG_TARGET_ORACLE');assert.notEqual(pr.scope.runId,runId,'TARGET_SCOPE_DISTINCT_TARGET_ORACLE');const e=proposalEnvelope(p,stage,pr,{runs:[{targetId:runId,fields:completeFields('runs'),relationships:{},evidenceRefs:['policy-evidence']}]});const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='TARGET_SCOPE_MISMATCH'))throw new Error('Reserved target outside the controlling run/context scope was accepted.');negativeCount++;
}
console.log(JSON.stringify({operationStageDataIsolation:true,reservedTargetPolicy:true,completedReservedTargetBlocked:true,targetScopeIsolation:true,negativeObservations,totalNegativeCases:negativeCount},null,2));

// Additional fail-closed semantic boundaries found outside the prior matrix.
{
  const p=project('JOB-UNPERSISTED-PROMPT'),stage=2,pr=fixtureBuildPrompt(stage,p),e=validEnvelope(p,stage,pr);let rejected=false;
  try{ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});}catch(error){rejected=/controlling persisted prompt|unavailable/i.test(String(error.message||error));}
  if(!rejected)throw new Error('Caller-supplied prompt object was accepted without a persisted canonical prompt record.');negativeCount++;
}
{
  const p=project('JOB-READABLE-CLARIFICATION'),stage=3,pr=savePrompt(p,stage),e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'q-read',question:'Which accepted source should control this ambiguity?',whyRequired:'The question concerns an already-readable canonical source.',affectedStageFields:[],affectedRecords:['sources'],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(!prepared.validation.valid)throw new Error('Clarification could not reference readable Stage 3 source records: '+JSON.stringify(prepared.validation.issues));
}
{
  const p=project('JOB-HUMAN-QUESTION-MIX'),stage=1,pr=savePrompt(p,stage),e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'q-only',question:'Need input?',whyRequired:'Human authority required.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[{temporaryKey:'u-second',kind:'MISSING_HUMAN_INPUT',description:'Same missing input.',whyBlocking:'Same blocking condition.',affectedStageFields:[],affectedRecords:[],blocking:true}],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='MIXED_RESPONSE_TYPE'&&i.path==='/unresolved'))throw new Error('HUMAN_INPUT_REQUIRED accepted a second blocking unresolved channel.');negativeCount++;
}
{
  const p=project('JOB-QUESTION-VALUES'),stage=1,pr=savePrompt(p,stage),e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'q-choice',question:'Choose one.',whyRequired:'A controlled choice is required.',affectedStageFields:[],affectedRecords:[],answerType:'CHOICE',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='INVALID_ALLOWED_VALUES'))throw new Error('CHOICE question accepted an empty allowed-values contract.');negativeCount++;
}
{
  const p=project('JOB-HUMAN-ANSWER-EDGES');for(const [request,value] of [
    [{requestId:'Q-MULTI',answerType:'MULTI_CHOICE',allowedValues:['A','B'],blocking:true},[]],
    [{requestId:'Q-DATE',answerType:'DATE',allowedValues:[],blocking:true},'2026-02-31'],
    [{requestId:'Q-DUP',answerType:'MULTI_CHOICE',allowedValues:['A','B'],blocking:true},['A','A']]
  ]){let rejected=false;try{ingestion.validateHumanAnswer(request,value,p);}catch(error){rejected=error.code==='INVALID_HUMAN_ANSWER';}if(!rejected)throw new Error(`Invalid human answer was accepted for ${request.requestId}.`);negativeCount++;}
}

// Accepted control responses preserve evidence; supplied control flags are typed.
{
  const p=project('JOB-NEG-CONTROL-BOOLEAN'),pr=savePrompt(p,1);
  const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'q-bool',question:'Need value?',whyRequired:'Human authority required.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:'false'}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
  const prepared=ingestion.prepare(p,{stage:1,text:JSON.stringify(e),promptRecord:pr});
  if(prepared.validation.valid||!prepared.validation.issues.some(i=>i.code==='WRONG_VALUE_TYPE'&&i.path==='/humanInputRequests/0/blocking'))throw new Error('String blocking flag was accepted as Boolean.');
  negativeCount++;
}
for(const responseType of ['HUMAN_INPUT_REQUIRED','BLOCKED','EXECUTION_FAILED']){
  let p=project(`JOB-CONTROL-EVIDENCE-${responseType}`),pr=savePrompt(p,1);
  const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType,humanInputRequests:[],stageData:{},records:{},evidence:[{temporaryKey:'control-evidence',kind:'WORKFLOW_EVIDENCE',description:'Controlled recovery evidence',location:'verification fixture',content:'Canonical control-response evidence'}],unresolved:[],warnings:[],attachments:[]};
  if(responseType==='HUMAN_INPUT_REQUIRED')e.humanInputRequests=[{temporaryKey:'q',question:'Exact value?',whyRequired:'Human authority required.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}];
  else e.unresolved=[{temporaryKey:'u',kind:responseType==='BLOCKED'?'MISSING_APPLICATION_CONTEXT':'TOOL_FAILURE',description:'Cannot proceed.',whyBlocking:'Required condition unavailable.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],blocking:true}];
  const prepared=ingestion.prepare(p,{stage:1,text:JSON.stringify(e),promptRecord:pr});
  if(!prepared.validation.valid)throw new Error(`${responseType} control evidence fixture rejected: ${JSON.stringify(prepared.validation.issues)}`);
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFICATION_OPERATOR'});
  const ids=committed.disposition?.evidenceIds||[];
  if(ids.length!==1||!committed.project.projectData.evidenceRecords.some(r=>engine.recordId(r,'evidenceRecords')===ids[0]))throw new Error(`${responseType} discarded canonical evidence.`);
}
console.log(JSON.stringify({persistedPromptAuthority:true,readableClarificationTargets:true,humanInputResponseExclusivity:true,choiceContractValidation:true,humanAnswerEdgeValidation:true,totalNegativeCases:negativeCount},null,2));


// Final boundary: the stage contract is the only individual text-field length authority.
{
  const definition={valueType:'STRING',enumValues:[],nullable:false,closedProperties:null};
  const tooLong=[]; ingestion.validateValue(definition,'1234','/contract-text',tooLong,{maxTextFieldLength:3});
  if(!tooLong.some(item=>item.code==='TEXT_FIELD_TOO_LARGE'))throw new Error('validateValue ignored the supplied response-contract text limit.');
  const exact=[]; ingestion.validateValue(definition,'123','/contract-text',exact,{maxTextFieldLength:3});
  if(exact.some(item=>item.code==='TEXT_FIELD_TOO_LARGE'))throw new Error('validateValue rejected a value exactly at the response-contract text limit.');
}

// Final boundary: naming a required executable/input artifact is not possession of its bytes.
{
  const p=project('JOB-TEST-ARTIFACT-BYTES'),stage=6,pr=saveAttachmentPrompt(p,stage),e=validEnvelope(p,stage,pr);
  if(!e)throw new Error('Stage 06 did not produce a response envelope fixture.');
  const def=schema.RECORD_SCHEMAS.tests,fields={VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}};
  for(const name of def.required)if(def.fieldDefinitions[name]?.producer===schema.PRODUCER.AGENT)fields[name]=valueForDefinition(def.fieldDefinitions[name]);
  fields.EXECUTION_MODE='EXTERNAL_AGENT_TOOL';fields.REQUIRED_CAPABILITY='FIXTURE_EXTERNAL_TOOL';fields.EXECUTABLE_KIND='NONE';fields.ARTIFACT_REQUIREMENTS='fixture.js';
  e.stageData={};e.records={tests:[{tempKey:'test-artifact-record',fields,relationships:{},evidenceRefs:['evidence-1']}]};
  let prepared=ingestion.prepare(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr});
  if(!prepared.validation.valid)throw new Error('Stage 06 future artifact requirement was rejected before execution readiness: '+JSON.stringify(prepared.validation.issues));
  if(prepared.validation.issues.some(item=>item.code==='MISSING_REQUIRED_TEST_ARTIFACT'))throw new Error('Stage 06 incorrectly required execution bytes while accepting a test definition.');
  const fixtureBlob=new Blob(['x;\n'],{type:'application/javascript'}),sha=await globalThis.closedLoopHash.sha256Bytes(fixtureBlob);
  e.attachments=[{temporaryKey:'test-artifact-1',filename:'fixture.js',mediaType:'application/javascript',byteSize:3,sha256:sha,required:true}];
  issuedDeclarations(pr,e);e.evidence[0].attachmentRef={tempKey:'test-artifact-1'};
  const fixtureFile={artifactId:artifactFixtureId(engine,p,'ARTIFACT-TEST-000001'),name:'fixture.js',type:'application/javascript',size:fixtureBlob.size,sha256:sha,attachmentSlotId:ingestion.attachmentSlotPlan(p,e,pr)[0].attachmentSlotId};await retainReturnedFixture(p,fixtureFile,fixtureBlob);
  prepared=ingestion.prepare(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr,files:[fixtureFile]});
  if(prepared.validation.issues.some(item=>item.code==='MISSING_REQUIRED_TEST_ARTIFACT'))throw new Error('Byte-backed TEST artifact evidence did not satisfy artifact custody validation.');
  if(!prepared.validation.valid)throw new Error('Byte-backed TEST artifact fixture was otherwise invalid: '+JSON.stringify(prepared.validation.issues));
  const proposedTest=prepared.proposal?.canonicalRecords?.tests?.[0],proposedEvidence=prepared.proposal?.evidence?.[0];
  if(!proposedTest||!proposedEvidence||!(Array.isArray(proposedTest.evidenceRefs)?proposedTest.evidenceRefs:[]).includes(proposedEvidence.id)||proposedEvidence.ATTACHMENT_ID!==artifactFixtureId(engine,p,'ARTIFACT-TEST-000001'))throw new Error('TEST artifact custody did not resolve through canonical evidence to the verified artifact identity.');
}


// Regression execution truth cannot be asserted on the permanent regression definition.
negativeAt('regression definition execution-truth injection',15,(e)=>{
  const def=schema.RECORD_SCHEMAS.regressions,fields={};
  for(const name of def.required)if(def.fieldDefinitions[name]?.producer===schema.PRODUCER.AGENT)fields[name]=valueForDefinition(def.fieldDefinitions[name]);
  fields.PRE_CORRECTION_RESULT='VIOLATED';
  e.stageData={};
  e.records={regressions:[{tempKey:'regression-definition',fields,relationships:{},evidenceRefs:['evidence-1']}]};
},'FIELD_OWNERSHIP_VIOLATION');


// demonstrated-smart-quote-rejection-and-stageData-provenance-regression-v2
{
  let p=project('JOB-SMART-JSON-RECOVERY'),pr=savePrompt(p,1),e=validEnvelope(p,1,pr);
  e.stageData={...e.stageData,EXACT_DELIVERABLE_REQUESTED:'Patent application draft',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'Later filing-route facts'};
  const standard=JSON.stringify(e);const smart=standard.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g,'“$1”');
  const rejected=ingestion.prepare(p,{stage:1,text:smart,promptRecord:pr});
  if(rejected.validation.valid||!rejected.validation.issues.some(x=>x.code==='UNSAFE_SMART_QUOTES'))throw new Error('Smart-quote authoritative JSON was not rejected fail-closed.');
  if(rejected.rawRecord.completeRawResponse!==smart)throw new Error('Smart-quote rejection changed the preserved raw response.');
  if(rejected.project.projectData.acceptedChanges.length)throw new Error('Smart-quote rejection mutated canonical state.');
  const prepared=ingestion.prepare(p,{stage:1,text:standard,promptRecord:pr});
  if(!prepared.validation.valid)throw new Error('Valid ASCII JSON failed provenance preparation: '+JSON.stringify(prepared.validation.issues));
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'STAGEDATA_PROVENANCE_REGRESSION'});const stageEntries=committed.manifest.entries.filter(x=>x.canonicalCollection==='stageData');
  if(stageEntries.length!==4||stageEntries.some(x=>!Array.isArray(x.evidenceIds)||x.evidenceIds.length===0))throw new Error('StageData provenance is not linked to canonical response evidence.');
}


// reliability-v2: external responses remain unable to override application-derived proof authorities.
{
 const source=fs.readFileSync('workflow-engine.js','utf8');for(const token of ['evaluateContextIndependence','evaluateEvidenceSufficiency','detectCurrentContradictions'])if(!source.includes(token))throw new Error('Missing deterministic reliability authority: '+token);const ingestionSource=fs.readFileSync('response-ingestion.js','utf8');if(/INDEPENDENCE_PROVEN_BY_APPLICATION|EVIDENCE_SUFFICIENT/.test(ingestionSource))throw new Error('Ingestion introduced agent-writable derived reliability authority.');
}

// Explicit returned-file slot regression. Filename and picker order are not authority.
{
  const p=project('JOB-EXPLICIT-ATTACHMENT-SLOTS'),stage=2,pr=saveAttachmentPrompt(p,stage),e=validEnvelope(p,stage,pr);
  const contents=['first\n','second\n'],files=contents.map((text,i)=>({artifactId:artifactFixtureId(engine,p,`RETURNED-ARTIFACT-${i}`),name:`returned-${i}.txt`,type:'text/plain',size:new TextEncoder().encode(text).byteLength,sha256:globalThis.closedLoopHash.sha256Text(text)}));
  e.attachments=files.map((file,i)=>({temporaryKey:`slot-${i}`,filename:file.name,mediaType:file.type,byteSize:file.size,sha256:file.sha256,required:true}));issuedDeclarations(pr,e);e.evidence[0].attachmentRef={tempKey:'slot-0'};
  const slots=ingestion.attachmentSlotPlan(p,e,pr),mapped=files.map((file,i)=>({...file,attachmentSlotId:slots[i].attachmentSlotId}));
  for(const [index,file]of files.entries())await retainReturnedFixture(p,file,new Blob([contents[index]],{type:file.type}));
  const check=selected=>ingestion.prepare(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr,files:selected});
  for(const [name,selected] of [
    ['filename-alone',files],['picker-order-without-slots',[...files].reverse()],
    ['swapped-slots',mapped.map((file,i)=>({...file,attachmentSlotId:slots[1-i].attachmentSlotId}))],
    ['duplicate-slot',[...mapped,mapped[0]]],['missing-slot',[mapped[0]]],
    ['wrong-hash',[{...mapped[0],sha256:'0'.repeat(64)},mapped[1]]],
    ['stale-slot',[{...mapped[0],attachmentSlotId:'ATTACHMENT-SLOT-STALE'},mapped[1]]]
  ]){const result=check(selected);if(result.validation.valid)throw new Error(`Attachment-slot mutation accepted: ${name}`);assert.deepEqual(result.project.projectData.acceptedChanges,acceptedFixtureBaseline(p),'Rejected returned files mutated canonical accepted records.');if(result.project.projectData.artifacts.length)throw new Error('Rejected returned files mutated canonical artifacts.');negativeCount++;}
  const valid=check([...mapped].reverse());if(!valid.validation.valid)throw new Error(`Explicit reverse-order slot mapping rejected: ${JSON.stringify(valid.validation.issues)}`);
  const captured=ingestion.captureRaw(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr});
  const failed=ingestion.prepareCaptured(captured.project,{rawResponseId:captured.rawRecord.rawResponseId});
  if(failed.validation.valid)throw new Error('Missing returned slots were not rejected.');
  const rebound=ingestion.bindAttachmentSlots(failed.project,{rawResponseId:captured.rawRecord.rawResponseId,files:mapped});
  if(rebound.rawRecord.completeRawResponse!==captured.rawRecord.completeRawResponse||rebound.rawRecord.sha256!==captured.rawRecord.sha256||rebound.project.projectData.artifacts.length)throw new Error('Slot mapping altered raw bytes or prematurely promoted artifacts.');
  const repaired=ingestion.prepareCaptured(rebound.project,{rawResponseId:captured.rawRecord.rawResponseId});if(!repaired.validation.valid)throw new Error(`Slot repair did not progress: ${JSON.stringify(repaired.validation.issues)}`);
  const committed=ingestion.commit(repaired.project,repaired.proposal.proposalId,{operator:'DISPOSABLE_SLOT_REGRESSION'});
  if(committed.project.projectData.artifacts.length!==2)throw new Error('Accepted returned-byte metadata was not promoted atomically.');
  const retried=ingestion.commit(committed.project,repaired.proposal.proposalId);if(!retried.idempotent||retried.project.projectData.artifacts.length!==2)throw new Error('Returned-file acceptance retry duplicated effects.');
  console.log(JSON.stringify({attachmentSlotMapping:'PASS',explicitSlotsRequired:true,pickerOrderIndependent:true,filenameOnlyRejected:true,staleOrDuplicateSlotsRejected:true,slotMutationsDetected:7,rawBytesPreserved:true,failedResponseRepairedWithoutReselect:true,atomicReturnedArtifactPromotion:true,totalNegativeCases:negativeCount}));
}

// The raw transport name is a claim, never a trim-normalized identity. These
// otherwise-valid cases isolate the filename gate from slot and byte identity.
{
  const checked=[];
  for(const [declared,selected,expected] of [
    [' result.txt','result.txt','ATTACHMENT_FILENAME_MISMATCH'],
    ['result.txt ','result.txt ','INVALID_ATTACHMENT_FILENAME'],
    ['../result.txt','../result.txt','INVALID_ATTACHMENT_FILENAME'],
    ['bad\u0085name.txt','bad\u0085name.txt','INVALID_ATTACHMENT_FILENAME'],
    [42,'42','INVALID_ATTACHMENT_FILENAME'],
    ['re\u0301sume\u0301.txt','re\u0301sume\u0301.txt',null],
    ['中文-🙂.txt','中文-🙂.txt',null]
  ]){
    const p=project('JOB-FILENAME-GATE'),stage=2,pr=saveAttachmentPrompt(p,stage),e=validEnvelope(p,stage,pr),text='Exact bytes\n',sha256=globalThis.closedLoopHash.sha256Text(text);
    e.attachments=[{temporaryKey:'name-check',filename:declared,mediaType:'text/plain',byteSize:new TextEncoder().encode(text).byteLength,sha256,required:true}];issuedDeclarations(pr,e);e.evidence[0].attachmentRef={tempKey:'name-check'};
    const slot=ingestion.attachmentSlotPlan(p,e,pr)[0],files=[{artifactId:artifactFixtureId(engine,p,'FILENAME-FILE-'+checked.length),name:selected,type:'text/plain',size:e.attachments[0].byteSize,sha256,attachmentSlotId:slot.attachmentSlotId}];await retainReturnedFixture(p,files[0],new Blob([text],{type:'text/plain'}));
    const result=ingestion.prepare(p,{...returnedTransport(pr),stage,text:JSON.stringify(e),promptRecord:pr,files});
    if(expected){if(result.validation.valid||!result.validation.issues.some(issue=>issue.code===expected))throw new Error('FILENAME_GATE_ORACLE '+JSON.stringify({declared,expected,issues:result.validation.issues}));negativeCount++;}
    else {if(!result.validation.valid)throw new Error('FILENAME_VALID_ORACLE '+JSON.stringify(result.validation.issues));const accepted=ingestion.commit(result.project,result.proposal.proposalId),artifact=accepted.project.projectData.artifacts.at(-1);if(artifact.FILENAME!==selected||artifact.rawFilename!==selected||artifact.canonicalPath!==globalThis.closedLoopHash.pinnedNFC(selected))throw new Error('FILENAME_RAW_PRESERVATION_ORACLE');}
    checked.push({declared,expected,result:'PASS'});
  }
  console.log(JSON.stringify({filenameGate:'PASS',synthetic:true,checked}));
}

// Pending application-owned references must persist without pretending proof exists.
{
  const runtime={core,schema,engine,prompts,ingestion},p=stage04AcceptanceFixture(runtime,'JOB-PROOF-PERSISTENCE'),pr=prompts.buildPromptRecord(4,p,engine.preparePromptContext(p,4,{operation:'COMPLETE'}).options);p.projectData.generatedPrompts.push(pr);
  const envelope=stage04AcceptanceEnvelope(runtime,p,pr),prepared=ingestion.prepare(p,{stage:4,text:JSON.stringify(envelope),promptRecord:pr});
  if(!prepared.validation.valid)throw new Error(JSON.stringify(prepared.validation.issues));
  const accepted=ingestion.commit(prepared.project,prepared.proposal.proposalId).project,store=globalThis.closedLoopProjectStore,integrity=store.validateProjectIntegrity(accepted);
  if(!integrity.valid)throw new Error(`Accepted Stage 04 cannot persist: ${integrity.issues.join(' | ')}`);
  const obligation=accepted.projectData.proofObligations.find(engine.isActiveRecord);
  if(!obligation||engine.recordValue(obligation,'PROOF_EXPRESSION_ID')!==null||engine.gate(6,accepted).complete)throw new Error('Pending proof must be stored as absent and cannot satisfy Stage 06.');
  for(const value of ['', 'PROOF-EXPR-NOT-PRESENT']){
    const invalid=engine.clone(accepted),record=invalid.projectData.proofObligations.find(engine.isActiveRecord);record.fields.PROOF_EXPRESSION_ID=record.PROOF_EXPRESSION_ID=value;engine.refreshRecordHashes(record,'proofObligations');
    if(store.validateProjectIntegrity(invalid,{verifyDerived:false}).valid)throw new Error(`Invalid proof reference passed integrity: ${JSON.stringify(value)}`);
  }
  const field=schema.RECORD_SCHEMAS.humanDecisions.fieldDefinitions.VALUE;
  for(const value of ['approved',true,7,['ARTIFACT-1'],{authorized:true,artifactIds:['ARTIFACT-1']},null]){const issues=[];ingestion.validateValue(field,value,'/humanDecisions/VALUE',issues);if(issues.length)throw new Error(`Valid typed human decision rejected: ${JSON.stringify(issues)}`);}
  const cycle={};cycle.self=cycle;
  for(const value of [undefined,()=>true,NaN,Infinity,cycle,{value:undefined}]){const issues=[];ingestion.validateValue(field,value,'/humanDecisions/VALUE',issues);if(!issues.length)throw new Error('Non-JSON human decision value was accepted.');}
  console.log(JSON.stringify({acceptedPropositionPersistence:true,pendingProofCannotComplete:true,invalidProofReferencesRejected:true,typedHumanDecisionsValidated:true}));
}

// Keep authored append-only definitions and both source-set authoring paths
// at their existing production admission/canonical storage owner.
const schemaAppendOnlyDefinitionPersistence=await verifySchemaPolicyRuntime({projectStoreRuntime,canonicalFixtureRecord});
const schemaCurrentSourceSetPolicy=await verifySchemaCurrentSourceSetPolicy({projectStoreRuntime,stage02AcceptanceFixture,acceptPrerequisite,boundedSearchProposal});
console.log(JSON.stringify({schemaAppendOnlyDefinitionPersistence,schemaCurrentSourceSetPolicy}));

// Exact optional inbound archive assertions retain their own transport boundary.
const inboundResponseArchive=await verifyInboundResponseArchive(),inboundResponseArchiveFaults=[];
for(const [name,oracle]of [["trust-member-digest", "INBOUND_ARCHIVE_NEGATIVE_ORACLE: INBOUND_ARCHIVE_MEMBER_BYTES_MISMATCH"], ["omit-manifest-binding", "INBOUND_ARCHIVE_NEGATIVE_ORACLE: INBOUND_ARCHIVE_TRANSPORT_MISMATCH"], ["separate-files-only-prose", "INBOUND_ARCHIVE_MANDATORY_PROSE_ORACLE"]]){
 await assert.rejects(()=>verifyInboundResponseArchive({fault:name}),error=>error.code==='ERR_ASSERTION'&&error.message.includes(oracle),'INBOUND_ARCHIVE_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 inboundResponseArchiveFaults.push({name,oracle,detected:true});
}
console.log(JSON.stringify({inboundResponseArchive:'PASS',...inboundResponseArchive,faults:inboundResponseArchiveFaults}));

// Scoped Section 35.5 extraction-manifest carrier. This executes the actual
// response/storage owner under the existing transaction adapter and retains
// its partial boundary; it does not establish Stage 04 or native/browser import.
const extractionManifestBackupPersistence=await verifyExtractionManifestBackupPersistence();
console.log(JSON.stringify({extractionManifestBackupPersistence}));

// Exact finite Section38 relationship admission controls; runtime eligibility remains separate.
await verifySchemaReferenceAdmission();

// Optional memo admission preserves all mandatory ingestion work.
const envelopeDigestAdmission=await verifyEnvelopeDigestAdmission();
console.log(JSON.stringify({envelopeDigestAdmission}));
