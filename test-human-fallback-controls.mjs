import {downloadSyntheticHandoff} from './test-browser-handoff-authorization.mjs';
import assert from 'node:assert/strict';
import {readStoreArchive} from './test-zip.mjs';
import {HUMAN_FALLBACK_CASES,humanFallbackResponse,humanFallbackAnswers} from './test-human-fallback-fixture.mjs';

// Actual operator/file path with explicitly synthetic human answers. This does
// not establish that a real human supplied the recorded fixture information.
export async function verifyHumanFallbackControls(browser,record){
 await browser.click('#new-project');
 await browser.fill('[data-job="JOB_TITLE"]','Synthetic eight-format human fallback controls');
 await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]','Prepare a field inventory using the human preferences supplied through the fallback controls.');
 await browser.click('#save-job');await browser.click('[data-view="Workflow"]');await browser.fill('#stage-picker',1);
 const supplied=Buffer.from('Synthetic visual reference bytes for fallback control verification.\n');
 await browser.selectFiles('#stage-files',[{filename:'fallback-reference.txt',bytes:supplied}]);
 const before=await browser.readProject(),artifact=before.projectData.artifacts.find(row=>row.fields?.FILENAME==='fallback-reference.txt');
 assert.ok(artifact?.fields?.ARTIFACT_ID,'FALLBACK_CONTROL_FILE_CUSTODY_ORACLE');
 const [download]=await downloadSyntheticHandoff(browser,'#next-export-prompt-file',{syntheticProject:true}),entries=readStoreArchive(download.bytes),manifest=JSON.parse(Buffer.from(entries.find(row=>row.canonicalPath==='manifest.json').bytes).toString());
 const response=Buffer.from(JSON.stringify(humanFallbackResponse(manifest))+'\n');
 await browser.selectFiles('#response-json-file',[{filename:'response.json',bytes:response}]);await browser.click('#process-response-file');
 const proposalState=await browser.readProject(),proposal=proposalState.projectData.responseProposals.at(-1),validation=proposalState.projectData.responseValidations.find(row=>row.validationId===proposal?.validationId);
 assert.equal(validation?.valid,true,'FALLBACK_CONTROL_RESPONSE_ADMISSION_ORACLE: '+JSON.stringify(validation?.issues));assert.equal(proposal?.status,'PENDING_OPERATOR_REVIEW');
 assert.equal(proposalState.projectData.rawResponses.at(-1).completeRawResponse,response.toString());await browser.click('#accept-proposal');
 const requested=await browser.readWorkflow([1]);assert.equal(requested.workflow[0].gate.complete,false);assert.equal(requested.project.projectData.acceptedChanges.length,0);
 const requests=HUMAN_FALLBACK_CASES.map(specimen=>{const request=requested.project.projectData.humanInputRequests.find(row=>row.question===specimen.question);assert.ok(request?.requestId);assert.equal(request.answerType,specimen.answerType);return {specimen,request};}),answers=humanFallbackAnswers(artifact.fields.ARTIFACT_ID);
 const observations=await browser.evaluate(`Array.from(document.querySelectorAll('[data-human-answer]')).map(node=>({requestId:node.dataset.humanAnswer,id:node.id,tagName:node.tagName,type:node.type,multiple:node.multiple===true,rendered:Boolean(node.getClientRects().length),disabled:node.disabled===true,labels:Array.from(node.labels||[]).map(label=>label.textContent.trim()),options:node.options?Array.from(node.options).map(option=>option.value):null}))`);
 for(const {specimen,request}of requests){
  const observed=observations.find(row=>row.requestId===request.requestId);assert.ok(observed,'FALLBACK_CONTROL_PRESENT_ORACLE: '+specimen.answerType);assert.ok(observed.rendered&&!observed.disabled,'FALLBACK_CONTROL_USABLE_ORACLE: '+specimen.answerType);
  assert.deepEqual(observed.labels,[specimen.question],'FALLBACK_CONTROL_ACCESSIBLE_NAME_ORACLE: '+specimen.answerType);
  const expected={TEXT:['INPUT','text'],LONG_TEXT:['TEXTAREA','textarea'],BOOLEAN:['SELECT','select-one'],NUMBER:['INPUT','number'],CHOICE:['SELECT','select-one'],MULTI_CHOICE:['SELECT','select-multiple'],DATE:['INPUT','date'],FILE_REFERENCE:['SELECT','select-one']}[specimen.answerType];
  assert.deepEqual([observed.tagName,observed.type],expected,'FALLBACK_CONTROL_TYPE_ORACLE: '+specimen.answerType);
  if(['CHOICE','MULTI_CHOICE'].includes(specimen.answerType))assert.deepEqual(observed.options.filter(Boolean),specimen.allowedValues);
  const selector='[data-human-answer="'+request.requestId+'"]',answer=answers[specimen.key];
  if(specimen.answerType==='MULTI_CHOICE'){
   const selected=await browser.evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});for(const option of node.options)option.selected=${JSON.stringify(answer)}.includes(option.value);node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));return Array.from(node.selectedOptions).map(option=>option.value);})()`);assert.deepEqual(selected,answer);await browser.settle();
  }else await browser.fill(selector,String(answer));
 }
 await browser.click('#save-human-answers');if(await browser.exists('#accept-replacement'))await browser.click('#accept-replacement');
 const saved=await browser.readWorkflow([1]);assert.notEqual(saved.project.job.CURRENT_INPUT_VERSION,requested.project.job.CURRENT_INPUT_VERSION);assert.equal(saved.workflow[0].gate.complete,false);assert.equal(saved.project.projectData.acceptedChanges.length,0);
 for(const {specimen,request}of requests){const answer=saved.project.projectData.humanInputAnswers.find(row=>row.requestId===request.requestId);assert.ok(answer,'FALLBACK_CONTROL_SAVE_ORACLE: '+specimen.answerType);assert.deepEqual(answer.answer,answers[specimen.key]);}
 await browser.reload();const reloaded=await browser.readWorkflow([1]);assert.equal(reloaded.workflow[0].gate.complete,false);
 for(const {specimen,request}of requests){const answer=reloaded.project.projectData.humanInputAnswers.find(row=>row.requestId===request.requestId);assert.ok(answer);assert.deepEqual(answer.answer,answers[specimen.key]);record('human fallback '+specimen.answerType+' control saves and reloads typed answer',{answerType:specimen.answerType,accessibleQuestion:true,nativeControl:true,typedAnswerPreserved:true,actualResponseFile:true,stageCompleted:false,syntheticHumanInformation:true});}
 assert.equal(reloaded.project.projectData.rawResponses.at(-1).completeRawResponse,response.toString());return {observations,requestCount:requests.length};
}

// Bounded optional-fallback unit controls; all answers are synthetic.
export async function verifyOptionalFallbackQuestions({sourceOverrides={}}={}){
 const fs=await import('node:fs'),{projectStoreRuntime}=await import('./test-project-store-runtime.mjs'),{stage01AcceptanceFixture,evidence}=await import('./test-fixtures.mjs'),{createVerifierRuntime}=await import('./verifier-runtime.mjs');
 const r=projectStoreRuntime({sourceOverrides}),schema=r.runtime.closedLoopWorkflowSchema,api={...r,schema};
 const fresh=()=>{const p=r.core.createBlankState('JOB-OPTIONAL-FALLBACK');Object.assign(p.job,{JOB_TITLE:'Synthetic fallback',EXACT_USER_OBJECTIVE_VERBATIM:'Prepare a checklist.',CURRENT_INPUT_VERSION:'INPUT-v001'});r.engine.ensureShape(p);r.engine.recalculate(p);return p;};
 const question=(key,blocking=false)=>({temporaryKey:key,question:key+' preference?',whyRequired:'Human preference.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking});
 const admit=(questions,data=false)=>{
  const p=fresh(),stageData=data?stage01AcceptanceFixture(api,p.job.JOB_ID,{project:p}).stages[1].agentData:{};
  const pr=r.prompts.reserveAndBuildPromptRecord(p,1,{operation:'COMPLETE'}).prompt;
  const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:pr.scope,responseType:data?'DATA_PROPOSAL':'HUMAN_INPUT_REQUIRED',humanInputRequests:questions,stageData,records:{},evidence:data?[evidence('optional-fallback')]:[],unresolved:[],warnings:[],attachments:[]};
  const prepared=r.ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:pr,transport:{authority:'NONAUTHORITATIVE_TEXT_FALLBACK',packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce}});
  assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));return r.ingestion.commit(prepared.project,prepared.proposal.proposalId).project;
 };
 const source=sourceOverrides['app-core.js']??fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
 const render=p=>{
  r.runtime.__optionalProject=p;
  createVerifierRuntime.loadScript(r.runtime,source.slice(0,source.indexOf("$('#project-picker').onchange"))+`core=globalThis.closedLoopCore;schema=globalThis.closedLoopWorkflowSchema;engine=globalThis.closedLoopWorkflowEngine;ingestion=globalThis.closedLoopResponseIngestion;current=__optionalProject;globalThis.optionalUi={html:clarificationMarkup(1,false),save:saveHumanAnswers};persistReplacement=async p=>{globalThis.optionalSaved=p;};announce=()=>{};render=()=>{};focusAfterAction=()=>{};reportActionFailure=e=>{throw e;};})();`,{filename:'app-core.js:optional-controls'});
  return r.runtime.optionalUi;
 };
 const p=admit([question('optional'),question('required',true)]),[optional,required]=p.projectData.humanInputRequests;
 assert.equal(p.projectData.humanInputRequests.length,2);assert.equal(r.engine.unresolvedHumanRequests(p,1).length,1);
 assert.ok(r.engine.gate(1,p).reasons.includes('1 blocking human-input request is unresolved.'));
 const before=JSON.stringify(p),ui=render(p);assert.equal(JSON.stringify(p),before);
 assert.ok(ui.html.includes('optional preference? (optional)'), 'OPTIONAL_FALLBACK_VISIBLE_ORACLE');assert.ok(ui.html.indexOf('required preference?')<ui.html.indexOf('optional preference?'));
 const answered=r.ingestion.answerHumanInput(p,{[optional.requestId]:'deferred'}).project;
 assert.equal(answered.projectData.humanInputRequests.find(q=>q.requestId===optional.requestId).status,'ANSWERED');assert.equal(answered.projectData.userEntered.clarifications.at(-1).answer,'deferred');
 r.runtime.document={querySelector:()=>null,querySelectorAll:()=>[{dataset:{humanAnswer:required.requestId},type:'text',value:'500'},{dataset:{humanAnswer:optional.requestId},type:'text',value:''}]};
 await ui.save();assert.equal(r.runtime.optionalSaved.projectData.humanInputAnswers.length,1,'OPTIONAL_FALLBACK_BLANK_UI_ORACLE');
 const data=admit([question('data-optional')],true);assert.equal(data.projectData.humanInputRequests.length,1,'OPTIONAL_DATA_PROPOSAL_PRESERVED_ORACLE');assert.equal(data.projectData.humanInputRequests[0].blocking,false);assert.equal(data.projectData.humanInputRequests[0].status,'OPEN');assert.ok(render(data).html.includes('data-optional preference? (optional)'),'OPTIONAL_ONLY_PANEL_ORACLE');
 const mixed=admit([question('required',true),question('blank'),question('answered'),question('omitted')]);
 const [requiredQ,blankQ,answeredQ,omittedQ]=mixed.projectData.humanInputRequests;
 for(const value of [undefined,null,''])assert.throws(()=>r.ingestion.answerHumanInput(mixed,{[requiredQ.requestId]:value}),e=>e.code==='INVALID_HUMAN_ANSWER');
 for(const value of ['',null,undefined,[]]){
  const input=r.copy(mixed);if(Array.isArray(value))input.projectData.humanInputRequests.find(q=>q.requestId===blankQ.requestId).answerType='MULTI_CHOICE';
  const result=r.ingestion.answerHumanInput(input,{[requiredQ.requestId]:'500',[blankQ.requestId]:value,[answeredQ.requestId]:'blue'}),saved=result.project;
  assert.equal(result.answeredCount,2,'OPTIONAL_UNANSWERED_NO_ASSERTION_ORACLE');
  for(const q of [blankQ,omittedQ]){assert.equal(saved.projectData.humanInputAnswers.some(a=>a.requestId===q.requestId),false,'OPTIONAL_UNANSWERED_NO_RECORD_ORACLE');assert.equal(saved.projectData.userEntered.clarifications.some(a=>a.requestId===q.requestId),false);const closed=saved.projectData.humanInputRequests.find(row=>row.requestId===q.requestId);assert.equal(closed.status,'INVALIDATED','OPTIONAL_PROMPT_LIFECYCLE_ORACLE');assert.equal(closed.invalidatedBy,result.version.inputVersionId);}
  assert.equal(saved.projectData.humanInputRequests.find(q=>q.requestId===answeredQ.requestId).status,'ANSWERED');
  assert.doesNotMatch(saved.projectData.generatedPrompts.at(-1).prompt,/UNRESOLVED HUMAN INPUT REQUESTS/,'OPTIONAL_REPLACEMENT_PROMPT_ORACLE');
 }
 return {passed:true,synthetic:true,actualBrowser:false};
}
if(process.argv.includes('--optional-questions'))console.log(JSON.stringify(await verifyOptionalFallbackQuestions()));
