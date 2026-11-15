import {createRetainedStage11Prerequisite} from './test-accepted-run-correction-journey.mjs';
import {recordProposal,evidence} from './test-fixtures.mjs';
import fs from 'node:fs';

// Restore the real operator-produced prerequisite and verify all current
// Stage1–10 gates. Each control receives its own clone of this reached state.
const {r,p:prerequisite}=await createRetainedStage11Prerequisite();
const engine=r.engine,prompts=r.prompts;
const assert=(value,message)=>{if(!value)throw new Error(message);};

function makeProject(){
  const p=engine.clone(prerequisite),scope=engine.currentScope(p);
  assert(engine.records(p,'runs').length===0,'The authentic prerequisite already contains runs.');
  return {p,iterationId:scope.iterationId,candidateId:scope.candidateId};
}

function setField(record,key,value){
  record.fields=record.fields&&typeof record.fields==='object'?record.fields:{};
  record.fields[key]=value;
  record[key]=value;
}

function buildCompletedBatch(){
  const {p,iterationId,candidateId}=makeProject();
  const slots=engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10});
  assert(slots.length===10,'The application did not reserve exactly ten run targets.');
  assert(engine.records(p,'runs',{stage:11}).length===10,'Run reservation did not create exactly ten canonical run records.');
  assert(engine.records(p,'freshContexts',{stage:11}).length===10,'Run reservation did not create exactly ten canonical fresh-context records.');

  const firstReservationEventCount=p.projectData.history.filter(item=>item?.type==='RUN_BATCH_RESERVED').length;
  const retry=engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10});
  assert(JSON.stringify(retry)===JSON.stringify(slots),'Exact run-batch retry did not return the same reserved targets.');
  assert(engine.records(p,'runs',{stage:11}).length===10&&engine.records(p,'freshContexts',{stage:11}).length===10,'Exact run-batch retry allocated duplicate records.');
  assert(p.projectData.history.filter(item=>item?.type==='RUN_BATCH_RESERVED').length===firstReservationEventCount,'Exact run-batch retry created a duplicate reservation event.');

  for(let index=0;index<slots.length;index++){
    const slot=slots[index];
    const run=engine.records(p,'runs').find(record=>engine.recordId(record,'runs')===slot.runId);
    const context=engine.records(p,'freshContexts').find(record=>engine.recordId(record,'freshContexts')===slot.contextId);
    assert(run&&context,`Reserved run/context ${index+1} is missing.`);
    assert(engine.recordValue(run,'CANDIDATE_ID')===candidateId,'A reserved run is not bound to the exact frozen candidate.');
    const options=engine.preparePromptContext(p,11,{operation:'EXECUTE_RUN',scope:{runId:slot.runId,contextId:slot.contextId}}).options;
    const {prompt}=prompts.reserveAndBuildPromptRecord(p,11,options);
    assert(prompts.runPromptContextIsolation(p,prompt).determination==='CURRENT','The retained execution instruction is not isolated.');
    const carriers=[prompt.prompt,...prompts.materializePromptContextFiles(prompt,p).map(file=>file.text)];
    for(let prior=0;prior<index;prior++)assert(carriers.every(text=>!text.includes(`STAGE15-RUN-${prior+1}-OUTPUT-SENTINEL`)),'A later run instruction exposed an earlier run output.');
    setField(context,'EXTERNAL_CONTEXT_IDENTIFIER',`external-stage15-${index+1}`);
    setField(context,'CONTAMINATION_STATUS','NONE');
    setField(context,'AUTHORIZED_PROJECT_INPUTS',['candidate']);
    setField(run,'CONTAMINATION_CHECK','NONE');
    setField(run,'TOOL_CONFIGURATION','IDENTICAL_CONTROLLED_CONFIGURATION');
    setField(run,'EXECUTION_STATUS','COMPLETED');
    setField(run,'COMPLETE_OUTPUT',`STAGE15-RUN-${index+1}-OUTPUT-SENTINEL`);
    run.status='COMPLETED';
    const rawResponseId=`RAW-STAGE15-${index+1}`;
    const changeId=`CHANGE-STAGE15-${index+1}`;
    p.projectData.rawResponses.push({rawResponseId,promptInstructionId:prompt.instructionId,stage:11,scope:{iterationId,candidateId,runId:slot.runId,contextId:slot.contextId}});
    p.projectData.acceptedChanges.push({changeId,stage:11,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'EXECUTE_RUN',rawResponseId,scope:{iterationId,candidateId,runId:slot.runId,contextId:slot.contextId},canonicalRecordIds:[slot.runId]});
    p.projectData.outputReceipts.push({receiptId:`RECEIPT-STAGE15-${index+1}`,rawResponseId,stage:11,iteration:iterationId,runId:slot.runId,contextId:slot.contextId});
  }
  return {p,iterationId,candidateId,slots};
}

const complete=buildCompletedBatch();
const independence=engine.evaluateContextIndependence(complete.p,{role:'RUN_BATCH',iterationId:complete.iterationId});
assert(independence.determination==='APPLICATION_ESTABLISHED',`Ten distinct current contexts were not established: ${JSON.stringify(independence)}`);
assert(new Set(complete.slots.map(slot=>slot.runId)).size===10,'RUN_ID identities are not distinct.');
assert(new Set(complete.slots.map(slot=>slot.contextId)).size===10,'CONTEXT_ID identities are not distinct.');
assert(complete.p.projectData.acceptedChanges.filter(change=>change.stage===11&&change.status==='COMMITTED').length===10,'Exactly ten accepted Stage 11 run changes were not preserved.');
assert(new Set(complete.p.projectData.outputReceipts.filter(receipt=>receipt.stage===11).map(receipt=>receipt.receiptId)).size===10,'Run output receipts are not separate.');

{
  const p=engine.clone(complete.p),raw=p.projectData.rawResponses.find(row=>row.rawResponseId==='RAW-STAGE15-1'),instructionId=raw.promptInstructionId;
  delete raw.promptInstructionId;
  assert(engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:complete.iterationId}).determination==='UNKNOWN','A missing raw-response instruction link established independence.');
  raw.promptInstructionId=instructionId;
  assert(engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:complete.iterationId}).determination==='APPLICATION_ESTABLISHED','Restoring the exact raw-response instruction link did not restore independence.');
  const index=p.projectData.generatedPrompts.findIndex(row=>row.instructionId===instructionId);
  assert(index>=0,'The retained instruction negative control has no source instruction.');
  const [prompt]=p.projectData.generatedPrompts.splice(index,1);
  assert(engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:complete.iterationId}).determination==='UNKNOWN','A missing retained instruction established independence.');
  p.projectData.generatedPrompts.splice(index,0,prompt);
  assert(engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:complete.iterationId}).determination==='APPLICATION_ESTABLISHED','Restoring the exact retained instruction did not restore independence.');
}

{
  const {p,iterationId}=buildCompletedBatch();
  const contexts=engine.records(p,'freshContexts',{stage:11});
  setField(contexts[1],'EXTERNAL_CONTEXT_IDENTIFIER',engine.recordValue(contexts[0],'EXTERNAL_CONTEXT_IDENTIFIER'));
  const result=engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId});
  assert(result.determination==='VIOLATED','Duplicate external context identity was not rejected.');
}

{
  const {p,iterationId}=buildCompletedBatch();
  const contexts=engine.records(p,'freshContexts',{stage:11});
  setField(contexts[4],'CONTAMINATION_STATUS','CONTAMINATED');
  setField(contexts[4],'AUTHORIZED_PROJECT_INPUTS',['candidate','prior-run output','reviewer feedback']);
  const result=engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId});
  assert(result.determination==='VIOLATED','Known run-context contamination was not rejected.');
}

{
  const {p,iterationId}=buildCompletedBatch();
  const runs=engine.records(p,'runs',{stage:11});
  setField(runs[7],'CANDIDATE_ID','CANDIDATE-WRONG');
  const result=engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId});
  assert(result.determination!=='APPLICATION_ESTABLISHED','A wrong-candidate run was represented as an established independent batch.');
}

{
  const {p,iterationId,candidateId}=buildCompletedBatch();
  const run=engine.records(p,'runs',{stage:11})[9];
  run.active=false;
  assert(engine.records(p,'runs',{stage:11}).filter(record=>record.active!==false).length===9,'Nine-run invalid fixture did not contain nine current runs.');
  let rejected=false;
  try{engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10});}catch{rejected=true;}
  assert(rejected,'A partial active batch was silently topped up instead of failing closed.');
}

// Specification 26.1 and 26.4. A run's own contamination report is a closed
// vocabulary: published in the response contract, refused before acceptance
// when it is anything else, and evaluated fail-closed. An affirmative report
// is VIOLATED; a blank, UNKNOWN or unrecognised retained wording establishes
// nothing and is UNKNOWN, never APPLICATION_ESTABLISHED and never VIOLATED.
const runContaminationVocabulary=['NONE','CONTAMINATED','UNKNOWN'];
function runContaminationEvaluationOracle(e,completed,iterationId){
  const observations=[];
  for(const [value,expected]of [['NONE','APPLICATION_ESTABLISHED'],['CLEAN','APPLICATION_ESTABLISHED'],['CONTAMINATED','VIOLATED'],['DETECTED','VIOLATED'],['UNKNOWN','UNKNOWN'],['','UNKNOWN'],['PENDING','UNKNOWN'],['No contamination detected.','UNKNOWN']]){
    const p=e.clone(completed),run=e.records(p,'runs',{stage:11})[3],runId=e.recordId(run,'runs');
    setField(run,'CONTAMINATION_CHECK',value);
    const result=e.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId});
    assert(result.determination===expected,`RUN_CONTAMINATION_EVALUATION_ORACLE: ${JSON.stringify(value)} expected ${expected} observed ${result.determination}`);
    if(expected!=='APPLICATION_ESTABLISHED')assert(result.affectedRunIds.length===1&&result.affectedRunIds[0]===runId&&result.reasons.length===1&&result.reasons[0]===runId+' contamination is affirmative or unknown.','RUN_CONTAMINATION_AFFECTED_RUN_ORACLE: '+JSON.stringify(value));
    observations.push({value,determination:result.determination});
  }
  return observations;
}
function runContaminationResponseOracle(runtime,source){
  const e=runtime.engine,schema=runtime.runtime.closedLoopWorkflowSchema,p=e.clone(source),scope=e.currentScope(p);
  const [slot]=e.reserveRunBatch(p,{stage:11,iterationId:scope.iterationId,candidateId:scope.candidateId,count:10});
  const {prompt}=runtime.prompts.reserveAndBuildPromptRecord(p,11,e.preparePromptContext(p,11,{operation:'EXECUTE_RUN',scope:{runId:slot.runId,contextId:slot.contextId}}).options);
  assert(JSON.stringify(runtime.prompts.responseContractDescriptor(11,'EXECUTE_RUN').records.runs.agentFields.CONTAMINATION_CHECK.enumValues)===JSON.stringify(runContaminationVocabulary),'RUN_CONTAMINATION_VOCABULARY_CONTRACT_ORACLE');
  assert(prompt.prompt.includes('CONTAMINATION_CHECK (STRING; '+runContaminationVocabulary.join(' | ')+')'),'RUN_CONTAMINATION_VOCABULARY_INSTRUCTION_ORACLE');
  const respond=value=>runtime.ingestion.prepare(p,{stage:11,promptRecord:prompt,transport:runtime.copy({authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}),text:JSON.stringify({schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:11,operation:'EXECUTE_RUN',promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},scope:prompt.scope,packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,responseType:'DATA_PROPOSAL',humanInputRequests:[],humanAuthorityCandidates:[],stageData:{},records:{runs:[recordProposal(schema,'runs',{targetId:prompt.scope.runId,overrides:{FRESH_CONTEXT_RECORD:prompt.scope.contextId,CONTAMINATION_CHECK:value,TOOL_CONFIGURATION:'Synthetic isolated executor, no real external actor',EXECUTION_STATUS:'COMPLETED',COMPLETE_OUTPUT:'VERIFIED\n'}})]},evidence:[evidence('run')],unresolved:[],warnings:[],attachments:[]})});
  const canonicalRuns=JSON.stringify(p.projectData.runs),observations=[];
  for(const value of ['No contamination detected.','none','PENDING']){
    const prepared=respond(value);
    assert(prepared.validation.valid===false&&prepared.proposal===null&&prepared.validation.issues.length===1&&prepared.validation.issues[0].code==='INVALID_ENUM_VALUE'&&prepared.validation.issues[0].path==='/records/runs/0/fields/CONTAMINATION_CHECK','RUN_CONTAMINATION_VOCABULARY_REFUSAL_ORACLE: '+JSON.stringify(value));
    assert(JSON.stringify(prepared.project.projectData.runs)===canonicalRuns&&JSON.stringify(p.projectData.runs)===canonicalRuns,'RUN_CONTAMINATION_REFUSAL_CANONICAL_STATE_ORACLE: '+JSON.stringify(value));
    observations.push({value,admitted:false});
  }
  for(const value of runContaminationVocabulary){const prepared=respond(value);assert(prepared.validation.valid===true&&Boolean(prepared.proposal),'RUN_CONTAMINATION_VOCABULARY_ADMISSION_ORACLE: '+value);observations.push({value,admitted:true});}
  return observations;
}
const runContaminationEvaluations=runContaminationEvaluationOracle(engine,complete.p,complete.iterationId);
const runContaminationResponses=runContaminationResponseOracle(r,prerequisite);
{
  const rejects=(fn,pattern,label)=>{let message='';try{fn();}catch(error){message=String(error?.message||error);}assert(pattern.test(message),label+': '+(message||'the fault was not detected'));};
  const engineSource=fs.readFileSync('workflow-engine.js','utf8'),schemaSource=fs.readFileSync('workflow-schema.js','utf8');
  const evaluatorBefore="if(['TRUE','YES','CONTAMINATED','DETECTED','POSITIVE'].includes(contamination))fail(rid+' contamination is affirmative or unknown.');else if(!['NONE','FALSE','CLEAN','NOT CONTAMINATED'].includes(contamination)){packetUnknownReasons.push(rid+' contamination is affirmative or unknown.');affected.add(rid);}",evaluatorAfter="if(!['NONE','FALSE','CLEAN','NOT CONTAMINATED'].includes(contamination))fail(rid+' contamination is affirmative or unknown.');";
  assert(engineSource.split(evaluatorBefore).length===2,'RUN_CONTAMINATION_EVALUATION_FAULT_ANCHOR');
  const unknownAsViolated=await createRetainedStage11Prerequisite({sourceOverrides:{'workflow-engine.js':engineSource.replace(evaluatorBefore,evaluatorAfter)}});
  rejects(()=>runContaminationEvaluationOracle(unknownAsViolated.r.engine,unknownAsViolated.r.copy(complete.p),complete.iterationId),/RUN_CONTAMINATION_EVALUATION_ORACLE: "UNKNOWN" expected UNKNOWN observed VIOLATED/,'RUN_CONTAMINATION_EVALUATION_FAULT_NOT_DETECTED');
  const vocabularyBefore="definition&&closed?{...definition,enumValues:closed}:definition;}",vocabularyAfter="definition;}";
  assert(schemaSource.split(vocabularyBefore).length===2,'RUN_CONTAMINATION_VOCABULARY_FAULT_ANCHOR');
  const openText=await createRetainedStage11Prerequisite({sourceOverrides:{'workflow-schema.js':schemaSource.replace(vocabularyBefore,vocabularyAfter)}});
  rejects(()=>runContaminationResponseOracle(openText.r,openText.p),/RUN_CONTAMINATION_VOCABULARY_CONTRACT_ORACLE/,'RUN_CONTAMINATION_VOCABULARY_FAULT_NOT_DETECTED');
}

console.log(JSON.stringify({
  controllerStage:'15',
  applicationStage:'11',
  tenIndependentRuns:'PASS',
  exactAcceptedRunCount:10,
  exactDistinctContextCount:10,
  exactCandidateBinding:true,
  separateOutputReceipts:true,
  idempotentBatchReservation:true,
  exactTenGateEvidence:'verify-complete.mjs',
  promptIsolationEvidence:'retained application-generated per-run instructions and exact context bytes; prior-run output exclusion',
  intentionalInvalidFixturesRejected:[
    'duplicate-external-context-identity',
    'known-context-contamination-and-prohibited-inputs',
    'wrong-candidate-run',
    'fewer-than-ten-current-runs',
    'partial-batch-top-up',
    'missing-raw-instruction-link',
    'missing-retained-instruction',
    'affirmative-run-contamination-report',
    'unknown-or-unrecognised-run-contamination-report',
    'run-contamination-wording-outside-published-vocabulary'
  ],
  runContaminationEvaluations,
  runContaminationResponses,
  runContaminationFaultsDetected:['unknown-reported-as-violated','vocabulary-not-published-or-enforced'],
  repairedPathProgressed:true,
  isolatedDisposableProjects:true
}));
