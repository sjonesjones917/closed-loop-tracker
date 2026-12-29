import {stage04AcceptanceFixture,stage04AcceptanceEnvelope} from './test-fixtures.mjs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {createStageOneIngestionFixture,stageOneResponseEnvelope} from './test-ingestion-context-reference.mjs';
import {authorizeSyntheticHandoff} from './test-handoff-authorization.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {verificationCatalog} from './verification-evidence-catalog.mjs';

const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const app=read('./app-core.js');
const prompt=read('./prompt-engine.js');
const engine=read('./workflow-engine.js');
const ingestion=read('./response-ingestion.js');
const store=read('./project-store.js');
const html=read('./index.html');
const ingestionProof=read('./verify-ingestion.mjs');
const collector=read('./collect-verification-evidence.mjs');

export function assertFileFirstResponseContract({appSource=app,promptSource=prompt,engineSource=engine,ingestionSource=ingestion,storeSource=store,htmlSource=html,ingestionProofSource=ingestionProof,catalog=verificationCatalog,collectorSource=collector}={}){
  assertResponseFileInstruction(promptSource);
  assert.doesNotMatch(engineSource,/PASTE_FINAL_JSON/,'Paste must not remain a primary workflow action.');
  assert.match(engineSource,/SELECT_RESPONSE_JSON_FILE/,'Workflow engine must expose authoritative response-file selection.');
  assert.match(appSource,/id="response-json-file"[^>]*type="file"/,'Primary response UI must use a file input.');
  assert.match(appSource,/id="process-response-file"/,'Primary response UI must stage and validate the selected file.');
  assert.match(appSource,/response-text-fallback[\s\S]*Nonauthoritative/,'Text entry must be explicitly nonauthoritative fallback only.');
  assert.match(appSource,/stageResponseFile\(/,'Application must stage selected response bytes before ingestion.');
  assert.match(appSource,/readStagedResponseFile\(/,'Application must read back and reverify staged response bytes.');
  assert.match(appSource,/new TextDecoder\('utf-8',\{fatal:true\}\)/,'Authoritative response bytes must use strict UTF-8 decoding.');
  assert.match(ingestionSource,/if\(responseContract&&raw\.charCodeAt\(0\)===0xFEFF\)throw Object\.assign\(new Error\('[^']*'\),\{code:'RESPONSE_FILE_BOM'\}\)/,'BOM mutation must be rejected.');
  assert.match(storeSource,/closed-loop-response-staging\/1/,'Project store must use one durable response-staging contract.');
  assert.match(storeSource,/HASHED_AND_REVERIFIED/,'Staging must record hash/read-back verification state.');
  assert.match(storeSource,/RESPONSE_STAGE_REHASH_MISMATCH/,'Read-back byte mismatch must fail closed.');
  assert.match(appSource,/AUTHORITATIVE_RESPONSE_FILE/,'Primary file path must declare authoritative response-file transport.');
  assert.match(ingestionSource,/transport:transportRecord/,'Raw response records must preserve the supplied transport basis.');
  assert.match(ingestionSource,/NONAUTHORITATIVE_TEXT_FALLBACK/,'Fallback transport must remain explicitly nonauthoritative.');
  assert.match(ingestionSource,/RESPONSE_FILE_DECODE_HASH_MISMATCH/,'Decoded text must remain bound to exact staged bytes.');
  assert.match(appSource,/id="next-export-prompt-file"/,'External work must expose the one consolidated stage-file package action.');
  for(const legacy of ['export-prompt-file','export-prompt-manifest','export-prompt-context','export-stage-files'])assert.doesNotMatch(appSource,new RegExp('id=\"'+legacy+'\"'),'Superseded per-artifact or duplicate export control remains: '+legacy);
  assert.match(htmlSource,/obtain the authoritative response\.json file for the current instruction/i,'Static operator guidance must identify the authoritative response.json filename and current-instruction binding.');
  assert.match(htmlSource,/Select the exact response\.json file returned by the agent in the application/i,'Static operator guidance must identify the selected response.json file and its external-agent origin.');
  assert.doesNotMatch(htmlSource,/Paste only that final JSON|Parse \/ validate response/,'Static guidance must not require pasted final JSON.');
  assert.deepEqual(catalog['verify-file-first-response.mjs']?.checks.map(check=>check.id),['response.file-selection','response.byte-rehash-wiring','response.paste-primary'],'The file-first regression must retain its separate required evidence catalog assertions.');
  assert.match(collectorSource,/for\(const suite of Object\.keys\(verificationCatalog\)\)/,'The collector must enumerate required catalogued producer suites.');
  assert.match(collectorSource,/await executeEvidenceProducer\(suite,\{directory,fingerprint\}\)/,'The collector must execute a missing catalogued producer.');
  assert.doesNotMatch(ingestionProofSource,/import ['"]\.\/verify-file-first-response\.mjs['"]/,'The ingestion wrapper must not rerun its separately owned file-first regression.');
  assert.match(ingestionProofSource,/const \{runIngestionFileFirstComponents\}=await import\(['"]\.\/test-file-first-components\.mjs['"]\);/,'The required ingestion proof must bind the operator component dispatcher.');
  assert.match(ingestionProofSource,/await runIngestionFileFirstComponents\(process\.argv\.slice\(2\)\);/,'The required ingestion proof must await the operator component dispatcher.');
  return true;
}

function assertResponseFileInstruction(text){
  assert.match(text,/create exactly one authoritative UTF-8 JSON file named response\.json/,'The controlling prompt must require the response.json file.');
  assert.match(text,/Return one authoritative UTF-8 JSON file named response\.json only when ready for machine ingestion/,'Mandatory response rules must require response.json file transport.');
  assert.match(text,/Return response\.json and every required output artifact as separate files matching the declared attachment entries, or package those same files in an optional inbound ZIP under the published inboundArchiveContract/,'Required returned artifacts must remain separately identified files, including within the optional inbound ZIP.');
  assert.match(text,/Do not substitute inline or pasted JSON for response\.json/,'Inline JSON must not replace the authoritative response file.');
  assert.match(text,/final chat message must contain only links or attachments to the actual returned files/,'The final files must be accessible to the operator.');
  assert.doesNotMatch(text,/return exactly one complete strict JSON object and no surrounding prose|Return one final strict JSON object only when ready for machine ingestion/,'Inline-only final JSON instructions must not remain.');
}

// Exercise the actual ingestion owner-wiring statements without rerunning the
// unrelated reservation/profile producers or the complete ingestion body.
// Only import resolution is substituted; the dispatch call and awaiting/failure
// behavior come from the checked source, including in the negative controls.
async function executeIngestionOperatorWiring(source,dispatch,args=[]){
  const start=source.indexOf("await import('./verify-reservation-contract.mjs');"),end=source.indexOf('\nglobalThis.Event=',start);
  assert(start>=0&&end>start,'INGESTION_OPERATOR_WIRING_BOUNDARY_ORACLE');
  const body=source.slice(start,end),events=[];let completed=false;
  const loadOwner=async name=>{
    events.push(name);
    if(name==='./verify-reservation-contract.mjs')return {};
    if(name==='./test-file-first-components.mjs')return {runIngestionFileFirstComponents:async actual=>{
      assert.deepEqual(actual,args,'INGESTION_OPERATOR_ARGUMENTS_ORACLE');events.push('operator-start');
      await dispatch(actual);completed=true;events.push('operator-complete');
    }};
    assert.equal(name,'./verify-response-contract-profile.mjs','INGESTION_OPERATOR_IMPORT_POPULATION_ORACLE');
    assert(completed,'INGESTION_OPERATOR_AWAIT_ORACLE');return {};
  };
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  await new AsyncFunction('loadOwner','process',body.replaceAll('import(','loadOwner('))(loadOwner,{argv:[process.execPath,'verify-ingestion.mjs',...args]});
  assert.deepEqual(events,['./verify-reservation-contract.mjs','./test-file-first-components.mjs','operator-start','operator-complete','./verify-response-contract-profile.mjs'],'INGESTION_OPERATOR_EXECUTION_POPULATION_ORACLE');
}
async function verifyIngestionOperatorWiring(){
  const call='await runIngestionFileFirstComponents(process.argv.slice(2));';
  assert.equal(ingestionProof.split(call).length-1,1,'INGESTION_OPERATOR_CALL_ANCHOR_ORACLE');
  const delayed=()=>new Promise(resolve=>setImmediate(resolve));
  await executeIngestionOperatorWiring(ingestionProof,delayed,['--control-argument']);
  await assert.rejects(()=>executeIngestionOperatorWiring(ingestionProof.replace(call,''),delayed),/INGESTION_OPERATOR_AWAIT_ORACLE/);
  await assert.rejects(()=>executeIngestionOperatorWiring(ingestionProof.replace(call,call.slice('await '.length)),delayed),/INGESTION_OPERATOR_AWAIT_ORACLE/);
  const sentinel=new Error('CONTROLLED_OPERATOR_FAILURE');
  await assert.rejects(()=>executeIngestionOperatorWiring(ingestionProof,async()=>{throw sentinel;}),error=>error===sentinel);
  await assert.rejects(()=>executeIngestionOperatorWiring(ingestionProof.replace(call,'try{'+call+'}catch{}'),async()=>{throw sentinel;}),/INGESTION_OPERATOR_AWAIT_ORACLE/);
  // Execute the real operator mutation through the real dispatcher. Its core
  // owner must reject the selected-operation fault; all siblings still join
  // under the original child deadlines before the failure reaches this owner.
  const {runIngestionFileFirstComponents}=await import('./test-file-first-components.mjs');
  await assert.rejects(()=>executeIngestionOperatorWiring(ingestionProof,runIngestionFileFirstComponents,['--fault=selected-operation']),error=>error.name==='Error'&&/FILE_FIRST_COMPONENT_FAILED/.test(error.message)&&/SELECTED_OPERATION_HANDOFF_ORACLE/.test(error.message));
  return {actualOperatorMutationRejected:true,awaitRequired:true,omittedDispatchRejected:true,swallowedFailureRejected:true,argumentsPreserved:true};
}

// Exercise the generated instruction for every registered operation in an isolated runtime.
const runtime=createVerifierRuntime({TextEncoder,TextDecoder,Event:class Event{constructor(type){this.type=type;}},dispatchEvent:()=>true});
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])vm.runInContext(read('./'+file),runtime,{filename:file});
const {closedLoopCore:core,closedLoopWorkflowSchema:schema,closedLoopWorkflowEngine:workflow,closedLoopPromptEngine:prompts}=runtime;
const state=core.createBlankState('JOB-RESPONSE-FILE-PROMPTS');
Object.assign(state.job,{EXACT_USER_OBJECTIVE_VERBATIM:'Verify response-file transport only.',SUPPLIED_MATERIALS_INVENTORY:'NONE',CURRENT_INPUT_VERSION:'INPUT-FILE-TEST'});
workflow.ensureShape(state);
const manifest=prompts.intakeCoverageManifest(state);
state.stages[1].agentData.INPUT_SET_CONTENTS=JSON.stringify({schema:'closed-loop-stage01-capture/2',inputVersion:manifest.inputVersion,manifestSha256:manifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:manifest.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',extractedStatements:[{statementKey:'S'+index,text:unit.rawValueText||unit.label,statementClass:'CONTEXT'}]}))});
Object.assign(state,stage04AcceptanceFixture({core,schema,engine:workflow,prompts,ingestion:runtime.closedLoopResponseIngestion},state.job.JOB_ID,{project:state,stageData:state.stages[1].agentData}));
let generatedOperations=0,conditionalRejections=0;
for(let stage=1;stage<=schema.STAGE_COUNT;stage++){
  if(stage>1){state.stages[stage-1].status='COMPLETE';state.stages[stage-1].gate={complete:true};}
  for(const operation of schema.STAGE_CONTRACTS[stage].operations){
    const contract=schema.operationContract(stage,operation),scope=Object.fromEntries(contract.scopeRequirements.map(key=>[key,key==='projectRevision'?0:key.toUpperCase()+'-FILE-TEST']));
    if(contract.deferredSubjectFamily){assert.throws(()=>prompts.buildPromptRecord(stage,state,{operation,scope}),error=>error?.code==='DEFERRED_EXECUTION_UNAVAILABLE','An unbound conditional operation must not generate a response-file handoff.');conditionalRejections++;continue;}
    if(contract.executorClass!=='EXTERNAL_AGENT'){let blocked=false;try{prompts.buildPromptRecord(stage,state,{operation,scope});}catch(error){blocked=error?.code==='NON_EXTERNAL_OPERATION';}assert(blocked,`Stage ${stage} ${operation} must not generate an external response-file prompt.`);continue;}
    const record=prompts.buildPromptRecord(stage,state,{operation,scope});
    assertResponseFileInstruction(record.prompt);
    generatedOperations++;
  }
}
assert(generatedOperations>=30,'Every stage must be exercised.');

assertFileFirstResponseContract();
const ingestionOperatorWiring=await verifyIngestionOperatorWiring();
assert.throws(()=>assertFileFirstResponseContract({engineSource:engine.replaceAll('SELECT_RESPONSE_JSON_FILE','PASTE_FINAL_JSON')}),/Paste must not remain/,'Mutation restoring paste as the workflow action must fail.');
assert.throws(()=>assertFileFirstResponseContract({appSource:app.replace('id="response-json-file" type="file"','id="response-json-file" type="text"')}),/file input/,'Mutation replacing the primary file selector must fail.');
assert.throws(()=>assertFileFirstResponseContract({storeSource:store.replaceAll('RESPONSE_STAGE_REHASH_MISMATCH','RESPONSE_STAGE_IGNORED_MISMATCH')}),/Read-back byte mismatch/,'Mutation removing staged-byte mismatch enforcement must fail.');
assert.throws(()=>assertFileFirstResponseContract({appSource:app.replaceAll('AUTHORITATIVE_RESPONSE_FILE','TEXT_ONLY')}),/authoritative response-file transport/,'Mutation erasing authoritative transport provenance must fail.');
assert.throws(()=>assertFileFirstResponseContract({htmlSource:html.replace('returned by the agent','from an unspecified source')}),/external-agent origin/,'Mutation erasing the returned-file origin must fail.');
assert.throws(()=>assertFileFirstResponseContract({catalog:{...verificationCatalog,'verify-file-first-response.mjs':undefined}}),/separate required evidence catalog assertions/,'Mutation removing the direct catalog owner must fail.');
assert.throws(()=>assertFileFirstResponseContract({collectorSource:collector.replace('await executeEvidenceProducer(suite,{directory,fingerprint})','undefined')}),/execute a missing catalogued producer/,'Mutation removing collector execution of the direct owner must fail.');
assert.throws(()=>assertFileFirstResponseContract({ingestionProofSource:ingestionProof+"\nimport './verify-file-first-response.mjs';\n"}),/must not rerun its separately owned file-first regression/,'Mutation restoring nested duplicate execution must fail.');

assert.throws(()=>assertFileFirstResponseContract({promptSource:prompt.replace('create exactly one authoritative UTF-8 JSON file named response.json','return exactly one complete strict JSON object and no surrounding prose')}),/response.json file/,'Mutation restoring inline-only output must fail.');
assert.throws(()=>assertFileFirstResponseContract({promptSource:prompt.replace('Return one authoritative UTF-8 JSON file named response.json only when ready for machine ingestion','Return one final strict JSON object only when ready for machine ingestion')}),/response.json file transport/,'Mutation restoring inline mandatory response rules must fail.');
assert.throws(()=>assertFileFirstResponseContract({promptSource:prompt.replace('Return response.json and every required output artifact as separate files matching the declared attachment entries','Describe output artifacts in chat')}),/separately identified files/,'Mutation dropping required artifact files must fail.');
assert.throws(()=>assertFileFirstResponseContract({promptSource:prompt.replace('final chat message must contain only links or attachments to the actual returned files','final chat message may describe unavailable files')}),/accessible to the operator/,'Mutation removing actual file delivery must fail.');

async function verifyStandaloneResponseMedia(stage){
  const r=projectStoreRuntime(),{store,prompts,ingestion,copy}=r;
  let p,prompt,input;
  if(stage===1){
    ({p,prompt}=await createStageOneIngestionFixture(r));
    input=stageOneResponseEnvelope(r,p,prompt);
  }else{
    const runtime={...r,schema:r.runtime.closedLoopWorkflowSchema};
    p=await store.writeProject(stage04AcceptanceFixture(runtime,'STAGE04-SLOT-MEDIA'),{expectedProjectRevision:0,incrementRevision:false,createOnly:true});
    const draft=copy(p),reserved=prompts.reserveAndBuildPromptRecord(draft,4,{operation:'COMPLETE'},{owningTabInstance:'SLOT-MEDIA'}).prompt;
    p=await store.writeProject(draft,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
    const auth=await authorizeSyntheticHandoff(r,{project:p,prompt:p.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId)});
    p=auth.project;
    prompt=auth.prompt;
    input=stage04AcceptanceEnvelope(runtime,p,prompt);
  }
  const text=JSON.stringify(input),manifest=prompts.promptFileManifest(prompt);
  const slot=manifest.attachmentSlots.find(row=>row.role==='STRUCTURED_RESPONSE');
  assert.deepEqual(Array.from(slot.allowedMediaTypes),['application/json']);
  const binding={promptIdentity:manifest.promptIdentity,packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce};
  async function submit(mediaType,rawFilename,project=p){
    const staged=await store.stageResponseFile({jobId:p.job.JOB_ID,stage,blob:new Blob([text],{type:mediaType}),rawFilename,mediaType,...binding});
    const read=await store.readStagedResponseFile({jobId:p.job.JOB_ID,stagingId:staged.stagingId});
    assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(read.bytes),text);
    const transport={authority:'AUTHORITATIVE_RESPONSE_FILE',stagingId:staged.stagingId,rawFilename,mediaType:read.mediaType,byteSize:read.byteSize,sha256:read.sha256,status:read.status,...binding};
    const captured=ingestion.captureRaw(project,{stage,promptRecord:prompt,text,transport});
    assert.equal(captured.rawRecord.sha256,read.sha256);
    return ingestion.prepareCaptured(captured.project,{rawResponseId:captured.rawRecord.rawResponseId,promptRecord:prompt});
  }
  const first=await submit('application/json','response.json');
  assert.ok(first.validation.valid&&first.proposal);
  const hasConflict=issue=>issue.code==='RESPONSE_MEDIA_TYPE_MISMATCH';
  function rejected(result){
    assert.equal(result.validation.valid,false,'A conflicting device media claim must fail validation.');
    assert.ok(result.validation.issues.some(hasConflict));
    assert.equal(result.receipt.completionState,'VALIDATION_FAILED_RESPONSE');
    assert.equal(result.rawRecord.completeRawResponse,text);
    assert.equal(result.rawRecord.sha256,first.rawRecord.sha256);
    assert.ok(!result.proposal&&!result.duplicate);
  }
  const failed=await submit('image/png','response (1).json');
  rejected(failed);
  rejected(await submit('text/html','response.json'));
  rejected(await submit('image/png','response (1).json',first.project));
  const corrected=await submit('application/json','response (1).json',failed.project);
  assert.ok(!corrected.duplicate&&!corrected.proposal&&corrected.validation.issues.some(issue=>issue.code==='STALE_OPERATION_RESERVATION')&&!corrected.validation.issues.some(hasConflict));
  const duplicate=await submit('application/json','response (1).json',first.project);
  assert.ok(duplicate.duplicate&&duplicate.proposal.proposalId===first.proposal.proposalId);
  for(const type of ['application/octet-stream','Application/JSON; charset=UTF-8']){
    const allowed=await submit(type,'response (1).json');
    assert.ok(allowed.validation.valid&&allowed.proposal);
  }
  const altered=copy(first.project);
  altered.projectData.rawResponses.find(row=>row.rawResponseId===first.rawRecord.rawResponseId).transport.mediaType='image/png';
  assert.throws(()=>ingestion.prepareAcceptanceCandidate(altered,first.proposal.proposalId,{operator:'SYNTHETIC_OPERATOR'}),e=>e.code==='STALE_PROPOSAL'&&e.issues?.some(hasConflict));
  return {stage,conflictsRejected:3,rejectedReservationClosed:true,duplicateReuse:true,precommitRecheck:true};
}

const standaloneResponseMedia=[await verifyStandaloneResponseMedia(1),await verifyStandaloneResponseMedia(4)];

console.log(JSON.stringify({
  standaloneResponseMedia,
  fileFirstResponseContract:'PASS',
  ingestionOperatorWiring,
  generatedStages:schema.STAGE_COUNT,
  generatedOperations,conditionalRejections,
  promptOutputMutationsDetected:4,
  primaryResponseFileSelection:true,
  durableByteStaging:true,
  stagedReadBackRehash:true,
  strictUtf8:true,
  textFallbackNonauthoritative:true,
  promptFileExportExposed:true,
  responseFileOriginBound:true,
  directCatalogOwner:true,
  collectorExecutesMissingOwner:true,
  nestedDuplicateRejected:true,
  pastePrimaryMutationDetected:true,
  fileSelectorMutationDetected:true,
  stagedRehashMutationDetected:true,
  provenanceMutationDetected:true,
  responseOriginMutationDetected:true,
  ciInvocationMutationDetected:true
},null,2));
