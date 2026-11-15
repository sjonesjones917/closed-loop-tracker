import assert from 'node:assert/strict';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {responseFixture,OBJECTIVE} from './operator-journey-fixtures.mjs';
import {registerFixtureSourceSearchCapability} from './test-fixtures.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {createVerifierRuntime} from './verifier-runtime.mjs';
const faultName=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8);let fault=faultName==='global-input-gate'?{file:'workflow-engine.js',id:faultName,before:'function inputVersionForStage(project,stage){return inputSnapshotForStage(project,stage).version;}',after:'function inputVersionForStage(project,stage){return project.job.CURRENT_INPUT_VERSION;}'}:faultName==='global-input-selector'?{file:'workflow-engine.js',id:faultName,before:'const scope={...current,inputVersion:inputVersionForStage(project,stage),...scopeRule}',after:'const scope={...current,...scopeRule}'}:null;
if(faultName==='global-source-author')fault={file:'workflow-engine.js',id:faultName,before:'change.scope?.inputVersion===inputVersionForStage(project, 2)',after:'change.scope?.inputVersion===project.job.CURRENT_INPUT_VERSION'};
const r=projectStoreRuntime({fault}),{core,engine,prompts,ingestion,store,copy,runtime}=r,schema=runtime.closedLoopWorkflowSchema,cases=[],note=name=>cases.push({name,result:'PASS'});
let p=await store.createProject({commandId:'FILE-CORRECTION-PROJECT'}),draft=copy(p);draft.job.EXACT_USER_OBJECTIVE_VERBATIM=OBJECTIVE;engine.recordHumanInputVersion(draft,['EXACT_USER_OBJECTIVE_VERBATIM']);p=await store.writeProject(draft,{expectedProjectRevision:p.revision});
draft=copy(p);const prompt=prompts.reserveAndBuildPromptRecord(draft,1).prompt;p=await store.writeProject(draft,{expectedProjectRevision:p.revision});
const envelope=responseFixture({schema,engine,prompt,manifest:prompts.promptFileManifest(prompt),instructionBytes:Buffer.from(prompt.prompt)}),prepared=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:prompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));p=await store.writeProject(prepared.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});p=await store.writeProject(ingestion.commit(p,prepared.proposal.proposalId).project,{expectedProjectRevision:p.revision});
draft=copy(p);engine.recordStageConfirmation(draft,1,true,'Synthetic operator confirms the literal requested file.','SYNTHETIC',{acceptedChangeId:engine.acceptedChanges(draft,1).at(-1).changeId,inputVersion:draft.job.CURRENT_INPUT_VERSION});p=await store.writeProject(draft,{expectedProjectRevision:p.revision});assert.equal(engine.gate(1,p).complete,true);
const original=copy(p),originalInputVersion=p.job.CURRENT_INPUT_VERSION;draft=copy(p);const targetStage=core.STAGES[1].number,operationPrompt=prompts.reserveAndBuildPromptRecord(draft,targetStage).prompt;p=await store.writeProject(draft,{expectedProjectRevision:p.revision});
const requestEnvelope={packageId:operationPrompt.packageId,operationReservationId:operationPrompt.operationReservationId,challengeNonce:operationPrompt.challengeNonce,schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:targetStage,operation:operationPrompt.operation,promptIdentity:{instructionId:operationPrompt.instructionId,bodySha256:operationPrompt.bodySha256,contractSha256:operationPrompt.contractSha256,contextSignature:operationPrompt.contextSignature},scope:operationPrompt.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[{temporaryKey:'lookup-mode',question:'Which source lookup mode is authorized for this inventory?',whyRequired:'This operation requires a human-selected lookup mode.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
const requested=ingestion.prepare(p,{stage:targetStage,text:JSON.stringify(requestEnvelope),promptRecord:operationPrompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:operationPrompt.packageId,operationReservationId:operationPrompt.operationReservationId,challengeNonce:operationPrompt.challengeNonce}});assert.equal(requested.validation.valid,true,JSON.stringify(requested.validation.issues));p=await store.writeProject(requested.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});p=await store.writeProject(ingestion.commit(p,requested.proposal.proposalId).project,{expectedProjectRevision:p.revision});
const question=p.projectData.humanInputRequests.at(-1),answered=ingestion.answerHumanInput(p,{[question.requestId]:'Look up authoritative documentation manually.'});
assert.equal(engine.gate(core.STAGES[0].number,answered.project).complete,true,'CLARIFICATION_UPSTREAM_ORACLE: a scoped answer must retain its unchanged accepted upstream prerequisites');
assert.equal(answered.generatedPromptIds.length,1);const replacement=answered.project.projectData.generatedPrompts.find(row=>row.instructionId===answered.generatedPromptIds[0]);assert.equal(replacement.stage,targetStage);assert.equal(replacement.operation,operationPrompt.operation);assert.notEqual(replacement.scope.inputVersion,originalInputVersion);
const intake=prompts.buildPromptRecord(core.STAGES[0].number,answered.project);assert.ok(!intake.prompt.includes('Look up authoritative documentation manually.'),'CLARIFICATION_ISOLATION_ORACLE: a subsequent-stage answer must not appear in an earlier-stage handoff');
assert.equal(engine.stageContext(answered.project,core.STAGES[0].number).job.INPUT_SET_HASH_OR_MANIFEST,original.job.INPUT_SET_HASH_OR_MANIFEST,'CLARIFICATION_HASH_ORACLE: earlier handoffs must retain the matching input digest');
note('A human clarification resumes its operation with compatible upstream acceptance and an isolated input identity and digest');
async function persist(next){const impact=store.mutationImpact(p,next);p=await store.writeProject(next,{expectedProjectRevision:p.revision,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});return p;}
async function acceptExternal(pr){const response=responseFixture({schema,engine,prompt:pr,manifest:prompts.promptFileManifest(pr),instructionBytes:Buffer.from(pr.prompt)}),prepared=ingestion.prepare(p,{stage:pr.stage,text:JSON.stringify(response),promptRecord:pr,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce}});assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));p=await store.writeProject(prepared.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});await persist(ingestion.commit(p,prepared.proposal.proposalId).project);}
await persist(answered.project);await acceptExternal(replacement);
draft=copy(p);registerFixtureSourceSearchCapability({engine},draft);await persist(draft);
draft=copy(p);const review=prompts.reserveAndBuildPromptRecord(draft,targetStage,{operation:'SEARCH_ADEQUACY_REVIEW'}).prompt;await persist(draft);await acceptExternal(review);assert.equal(engine.gate(targetStage,p).complete,true,JSON.stringify(engine.gate(targetStage,p)));
const acceptedUpstream=copy(p);draft=copy(p);const nextStage=core.STAGES.find(stage=>stage.number>targetStage).number,nextPrompt=prompts.reserveAndBuildPromptRecord(draft,nextStage).prompt;await persist(draft);
const nextRequest={...copy(requestEnvelope),stage:nextStage,operation:nextPrompt.operation,packageId:nextPrompt.packageId,operationReservationId:nextPrompt.operationReservationId,challengeNonce:nextPrompt.challengeNonce,promptIdentity:{instructionId:nextPrompt.instructionId,bodySha256:nextPrompt.bodySha256,contractSha256:nextPrompt.contractSha256,contextSignature:nextPrompt.contextSignature},scope:nextPrompt.scope};
const questionResult=ingestion.prepare(p,{stage:nextStage,text:JSON.stringify(nextRequest),promptRecord:nextPrompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:nextPrompt.packageId,operationReservationId:nextPrompt.operationReservationId,challengeNonce:nextPrompt.challengeNonce}});assert.equal(questionResult.validation.valid,true,JSON.stringify(questionResult.validation.issues));p=await store.writeProject(questionResult.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});await persist(ingestion.commit(p,questionResult.proposal.proposalId).project);
const nextAnswer=ingestion.answerHumanInput(p,{[p.projectData.humanInputRequests.at(-1).requestId]:'Include the terminal LF in the research notes.'});
for(const definition of core.STAGES.filter(stage=>stage.number<nextStage))assert.equal(engine.gate(definition.number,nextAnswer.project).complete,true,'CLARIFICATION_SELECTOR_ORACLE: unchanged accepted upstream work remains valid after a later scoped answer');
const acceptedSourceState=engine.sourceApplicabilityState(acceptedUpstream),continuedSourceState=engine.sourceApplicabilityState(nextAnswer.project);
assert.notEqual(nextAnswer.project.job.CURRENT_INPUT_VERSION,acceptedUpstream.job.CURRENT_INPUT_VERSION,'CLARIFICATION_SOURCE_SCOPE_SETUP_ORACLE');
assert.equal(engine.inputVersionForStage(nextAnswer.project,targetStage),engine.inputVersionForStage(acceptedUpstream,targetStage),'CLARIFICATION_SOURCE_SCOPE_ORACLE');
assert.deepEqual(copy(continuedSourceState),copy(acceptedSourceState),'CLARIFICATION_SOURCE_PROVENANCE_ORACLE: unchanged source acceptance retains its exact author, contract, review, sources and evidence');
// These isolated retained-state controls change only their declared input or
// version. They are not admitted external responses or a new source search.
for(const change of ['stage-two-answer','intake-input','source-set']){
 const stale=copy(nextAnswer.project);
 if(change==='stage-two-answer'){stale.projectData.userEntered.clarifications.push(copy({stage:targetStage,operation:'COMPLETE',answer:'Use a different bounded source-search scope.'}));engine.recordHumanInputVersion(stale,['CLARIFICATION']);}
 else if(change==='intake-input'){stale.job.EXACT_USER_OBJECTIVE_VERBATIM+=' Include an additional controlling requirement.';engine.recordHumanInputVersion(stale,['EXACT_USER_OBJECTIVE_VERBATIM']);}
 else stale.job.CURRENT_SOURCE_SET_VERSION='SOURCE-SET-CHANGED-CONTROL';
 const state=engine.sourceApplicabilityState(stale);
 assert.equal(state.determination,'UNDETERMINED','CLARIFICATION_CHANGED_SOURCE_ORACLE: '+change);
 assert.equal(state.authorChangeId,null,'CLARIFICATION_CHANGED_AUTHOR_ORACLE: '+change);
 assert.equal(engine.gate(targetStage,stale).complete,false,'CLARIFICATION_CHANGED_SOURCE_GATE_ORACLE: '+change);
}
note('Source acceptance preserves exact provenance only while its stage-local inputs and source set remain current');
const context=engine.stageContext(nextAnswer.project,nextStage);assert.equal(engine.recordsForCurrentScope(context,'sourceSearchContracts').length,engine.recordsForCurrentScope(acceptedUpstream,'sourceSearchContracts').length,'CLARIFICATION_SELECTOR_ORACLE: projected context retains compatible prerequisite records');
await persist(nextAnswer.project);const checkpoint=(await store.historyList(p.job.JOB_ID)).activeId;const currentAfterAnswer=copy(p);await acceptExternal(p.projectData.generatedPrompts.find(row=>row.instructionId===nextAnswer.generatedPromptIds[0]));assert.equal(engine.gate(nextStage,p).complete,true,JSON.stringify(engine.gate(nextStage,p)));
note('A later clarification preserves accepted source work and supports successful subsequent acceptance');
const completed=(await store.historyList(p.job.JOB_ID)).activeId;
p=(await store.restoreCheckpoint(p.job.JOB_ID,checkpoint,{expectedProjectRevision:p.revision})).project;
assert.deepEqual(copy(p.projectData.inputVersions),copy(currentAfterAnswer.projectData.inputVersions));assert.equal(engine.gate(nextStage,p).complete,false);assert.equal(engine.gate(targetStage,p).complete,true);
p=(await store.restoreCheckpoint(p.job.JOB_ID,completed,{expectedProjectRevision:p.revision})).project;assert.equal(engine.gate(nextStage,p).complete,true);assert.equal(engine.gate(targetStage,p).complete,true);
note('Whole-version restoration retains matching input history, prerequisites, and accepted versus pending continuation');
// Optional fallback questions (blocking:false), Section 18 closed-loop-human-input-fallback/1. An admitted question is
// kept whichever response type carried it, is offered to the operator marked optional, never blocks, records no answer
// when left empty, and closes as invalidated (never as answered) with the event that retires its instruction or response.
// The actor, the questions and the answers are synthetic; no human answer is asserted.
// Values created inside the runtime realm are compared as plain data.
const same=(actual,expected,message)=>assert.deepEqual(JSON.parse(JSON.stringify(actual??null)),JSON.parse(JSON.stringify(expected??null)),message);
const OPTIONAL_HEADING='OPEN OPTIONAL HUMAN INPUT REQUESTS — NOT BLOCKING; THE HUMAN HAS GIVEN NO ANSWER AND NONE MAY BE ASSUMED';
function optionalQuestionUi(rt,project,stage,appSource){
 const source=(appSource.match(/^function (?:humanAnswerControl|clarificationMarkup|latestResponseAttempt|latestResponseValidation|interactionModeMarkup)\([^\n]+/gm)||[]).join('\n');
 const context=createVerifierRuntime({engine:rt.engine,current:project,safe:value=>Array.isArray(value)?value:[],esc:String,recordValue:rt.engine.recordValue,operatorLaneMatches:()=>false,currentNextAction:()=>({}),pendingProposal:()=>null,acceptedLaneChanges:()=>[],stageLocked:()=>null,canonicalCurrentStage:()=>stage,reviewerOperation:()=>false,returnedFileCorrectionPending:()=>false,returnedFileSlotsMarkup:()=>''});
 vm.runInContext(source+'\nglobalThis.ui={panel:clarificationMarkup,mode:interactionModeMarkup};',context,{filename:'app-core.js:clarification-ui'});
 return {panel:String(context.ui.panel(stage,false)),mode:String(context.ui.mode(stage))};
}
async function optionalQuestionLifecycle(rt,appSource){
 const {engine:e,prompts:pe,ingestion:ing,store:st,copy:cp,runtime:run}=rt,sch=run.closedLoopWorkflowSchema;
 let q=await st.createProject({commandId:'OPTIONAL-QUESTION-PROJECT'}),d=cp(q);d.job.EXACT_USER_OBJECTIVE_VERBATIM=OBJECTIVE;e.recordHumanInputVersion(d,['EXACT_USER_OBJECTIVE_VERBATIM']);q=await st.writeProject(d,{expectedProjectRevision:q.revision});
 const save=async next=>{const impact=st.mutationImpact(q,next);q=await st.writeProject(next,{expectedProjectRevision:q.revision,...(impact.requiresConfirmation?{mutationConfirmation:impact}:{})});return q;};
 const issue=async()=>{const draft=cp(q),prompt=pe.reserveAndBuildPromptRecord(draft,1).prompt;await save(draft);return prompt;};
 const transport=prompt=>({authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce});
 const admit=async(prompt,envelope)=>{const prepared=ing.prepare(q,{stage:1,text:JSON.stringify(envelope),promptRecord:prompt,expectedCommittedRevision:q.revision,transport:transport(prompt)});assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));q=await st.writeProject(prepared.project,{expectedProjectRevision:q.revision,expectedStateSha256:q.projectSha256,operational:true});const impact=ing.acceptanceImpact(q,prepared.proposal.proposalId);await save(ing.commit(q,prepared.proposal.proposalId,impact.requiresConfirmation?{replacementConfirmation:impact}:{}).project);return prepared.proposal;};
 const question=(temporaryKey,blocking,answerType='TEXT',allowedValues=[])=>({temporaryKey,question:'Synthetic fallback question '+temporaryKey+'?',whyRequired:'Synthetic control for '+temporaryKey+'.',affectedStageFields:[],affectedRecords:[],answerType,allowedValues,blocking});
 const request=(project,key)=>project.projectData.humanInputRequests.find(row=>row.temporaryKey===key),state=project=>Object.fromEntries(project.projectData.humanInputRequests.map(row=>[row.temporaryKey,row.status]));
 const open=project=>(e.openOptionalHumanRequests?.(project,1)||[]).map(row=>row.temporaryKey),answered=(project,key)=>project.projectData.humanInputAnswers.filter(row=>row.requestId===request(project,key).requestId),clarified=(project,key)=>cp(project.projectData.userEntered.clarifications||[]).filter(row=>row.requestId===request(project,key).requestId);
 // One response asks one required and three optional questions.
 const first=await issue();
 await admit(first,{packageId:first.packageId,operationReservationId:first.operationReservationId,challengeNonce:first.challengeNonce,schema:sch.RESPONSE_SCHEMA,contractProfileId:sch.CONTRACT_PROFILE_ID,jobId:q.job.JOB_ID,stage:1,operation:first.operation,promptIdentity:{instructionId:first.instructionId,bodySha256:first.bodySha256,contractSha256:first.contractSha256,contextSignature:first.contextSignature},scope:first.scope,responseType:'HUMAN_INPUT_REQUIRED',humanInputRequests:[question('required',true),question('optional-blank',false),question('optional-none-chosen',false,'MULTI_CHOICE',['A','B']),question('optional-answered',false)],humanAuthorityCandidates:[],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]});
 const shape=Object.keys(request(q,'required')),asked=cp(q);
 same(e.unresolvedHumanRequests(q,1).map(row=>row.temporaryKey),['required'],'OPTIONAL_QUESTION_GATE_ORACLE: only the required question is unresolved human input');
 same(open(q),['optional-blank','optional-none-chosen','optional-answered'],'OPTIONAL_QUESTION_GATE_ORACLE: the optional questions are open and separate');
 same(e.gate(1,q).reasons.filter(reason=>reason.includes('human-input')),['1 blocking human-input request is unresolved.'],'OPTIONAL_QUESTION_GATE_ORACLE');
 {const ui=optionalQuestionUi(rt,q,1,appSource),at=key=>ui.panel.indexOf('data-human-answer="'+request(q,key).requestId+'"');
  assert.ok(ui.panel.includes('<h2 class="section-title">Human clarification required</h2>')&&ui.panel.includes('id="save-human-answers"'),'OPTIONAL_QUESTION_PANEL_ORACLE: the required set keeps its heading');
  for(const key of ['required','optional-blank','optional-none-chosen','optional-answered'])assert.ok(at(key)>=0,'OPTIONAL_QUESTION_PANEL_ORACLE: every open question of the set has its control: '+key);
  assert.ok(at('required')<Math.min(at('optional-blank'),at('optional-none-chosen'),at('optional-answered')),'OPTIONAL_QUESTION_PANEL_ORACLE: required questions come first');
  assert.ok(ui.panel.includes('>'+request(q,'required').question+'</label>'),'OPTIONAL_QUESTION_PANEL_ORACLE: a required question keeps its exact label');
  for(const key of ['optional-blank','optional-none-chosen','optional-answered'])assert.ok(ui.panel.includes('>'+request(q,key).question+' (optional)</label>'),'OPTIONAL_QUESTION_PANEL_ORACLE: an optional question is labelled optional: '+key);
  assert.ok(ui.panel.includes('A question marked optional may be left blank; a blank optional answer is not recorded.'),'OPTIONAL_QUESTION_PANEL_ORACLE: the operator is told a blank optional answer is not recorded');
  const requiredOnly=cp(q);requiredOnly.projectData.humanInputRequests=requiredOnly.projectData.humanInputRequests.filter(row=>row.blocking!==false);const plain=optionalQuestionUi(rt,requiredOnly,1,appSource).panel;
  assert.ok(plain.includes('<p class="section-intro">Answer only these human-authority questions. Answers are type-validated and versioned as User Job Input before a new controlling instruction for the same stage is saved.</p>')&&!plain.includes('optional'),'OPTIONAL_QUESTION_PANEL_ORACLE: a set without optional questions reads as before');}
 // Empty optional answers record nothing; the required answer and the given optional answer are saved.
 const mixed=ing.answerHumanInput(q,{[request(q,'required').requestId]:'500',[request(q,'optional-blank').requestId]:'',[request(q,'optional-none-chosen').requestId]:[],[request(q,'optional-answered').requestId]:'blue'});
 assert.equal(mixed.answeredCount,2,'OPTIONAL_QUESTION_BLANK_ORACLE: only supplied answers are counted');
 for(const key of ['optional-blank','optional-none-chosen']){same([answered(mixed.project,key).length,clarified(mixed.project,key).length,request(mixed.project,key).answerId??null],[0,0,null],'OPTIONAL_QUESTION_BLANK_ORACLE: an empty optional answer must not become a human answer: '+key);same([request(mixed.project,key).status,request(mixed.project,key).invalidatedBy],['INVALIDATED',mixed.version.inputVersionId],'OPTIONAL_QUESTION_CLOSE_ORACLE: an unanswered optional question closes as invalidated by the new input version: '+key);}
 same([answered(mixed.project,'required').map(row=>row.answer),answered(mixed.project,'optional-answered').map(row=>[row.answer,row.authority]),request(mixed.project,'optional-answered').status],[['500'],[['blue','User Job Input']],'ANSWERED'],'OPTIONAL_QUESTION_ANSWER_ORACLE: a supplied optional answer is a human answer');
 // Required answers keep their refusal; an empty optional answer alone is no answer at all.
 assert.throws(()=>ing.answerHumanInput(q,{[request(q,'required').requestId]:'',[request(q,'optional-answered').requestId]:'blue'}),error=>error.code==='INVALID_HUMAN_ANSWER'&&error.message==='Answer is required for '+request(q,'required').requestId+'.','OPTIONAL_QUESTION_REQUIRED_ORACLE');
 assert.throws(()=>ing.answerHumanInput(q,{[request(q,'optional-blank').requestId]:'',[request(q,'optional-none-chosen').requestId]:[]}),/^Error: No open human-input request received an answer\.$/,'OPTIONAL_QUESTION_BLANK_ORACLE: empty optional answers alone save nothing');
 same(cp(q),asked,'OPTIONAL_QUESTION_REQUIRED_ORACLE: a refused save changes nothing');
 // Answering only the required question retires the instruction; the optional questions it carried close with it.
 const only=ing.answerHumanInput(q,{[request(q,'required').requestId]:'500'}),replacement=only.project.projectData.generatedPrompts.find(row=>row.instructionId===only.generatedPromptIds[0]);
 same(state(only.project),{required:'ANSWERED','optional-blank':'INVALIDATED','optional-none-chosen':'INVALIDATED','optional-answered':'INVALIDATED'},'OPTIONAL_QUESTION_CLOSE_ORACLE: unanswered optional questions must not stay open after their instruction is retired');
 for(const key of ['optional-blank','optional-none-chosen','optional-answered'])same([request(only.project,key).invalidatedBy,answered(only.project,key).length],[only.version.inputVersionId,0],'OPTIONAL_QUESTION_CLOSE_ORACLE: '+key);
 same([open(only.project),e.unresolvedHumanRequests(only.project,1).length],[[],0],'OPTIONAL_QUESTION_CLOSE_ORACLE');
 for(const text of ['UNRESOLVED HUMAN INPUT REQUESTS','OPEN OPTIONAL HUMAN INPUT REQUESTS','Synthetic fallback question optional-'])assert.ok(!replacement.prompt.includes(text),'OPTIONAL_QUESTION_CLOSE_ORACLE: the replacement instruction must not carry a retired optional question: '+text);
 assert.ok(replacement.prompt.includes('ANSWERED HUMAN CLARIFICATIONS'),'OPTIONAL_QUESTION_CLOSE_ORACLE: the saved answer reaches the replacement instruction');
 assert.equal(optionalQuestionUi(rt,only.project,1,appSource).panel,'','OPTIONAL_QUESTION_PANEL_ORACLE: no open question, no panel');
 await save(only.project);
 // An accepted data response keeps its optional question exactly as a question set keeps its own.
 const second=q.projectData.generatedPrompts.find(row=>row.instructionId===only.generatedPromptIds[0]),data=responseFixture({schema:sch,engine:e,prompt:second,manifest:pe.promptFileManifest(second),instructionBytes:Buffer.from(second.prompt)});data.humanInputRequests=[question('data-optional',false)];
 const before=q.projectData.humanInputRequests.length,proposal=await admit(second,data),kept=request(q,'data-optional');
 assert.equal(q.projectData.humanInputRequests.length,before+1,'OPTIONAL_QUESTION_RETAINED_ORACLE: an accepted data response must keep its optional question');
 same(Object.keys(kept),shape,'OPTIONAL_QUESTION_RETAINED_ORACLE: one record shape for every accepted question');
 same([/^HUMAN-INPUT-REQUEST-[0-9a-v]{32}$/.test(kept.requestId),kept.blocking,kept.status,kept.stage,kept.rawResponseId,kept.promptId,kept.operation,kept.question,kept.answerType,kept.invalidatedBy??null],[true,false,'OPEN',1,proposal.rawResponseId,second.instructionId,second.operation,data.humanInputRequests[0].question,'TEXT',null],'OPTIONAL_QUESTION_RETAINED_ORACLE');
 d=cp(q);e.recordStageConfirmation(d,1,true,'Synthetic operator confirms the literal requested file.','SYNTHETIC',{acceptedChangeId:e.acceptedChanges(d,1).at(-1).changeId,inputVersion:d.job.CURRENT_INPUT_VERSION});await save(d);
 same([e.gate(1,q).complete,e.unresolvedHumanRequests(q,1).length,open(q),q.job.CURRENT_STATE==='AWAITING_HUMAN_INPUT'],[true,0,['data-optional'],false],'OPTIONAL_QUESTION_GATE_ORACLE: an open optional question blocks nothing');
 {const ui=optionalQuestionUi(rt,q,1,appSource);
  assert.ok(ui.panel.includes('<h2 class="section-title">Optional questions from the agent</h2>')&&!ui.panel.includes('Human clarification required'),'OPTIONAL_QUESTION_PANEL_ORACLE: an optional question alone is not announced as required');
  assert.ok(ui.panel.includes('data-human-answer="'+kept.requestId+'"')&&ui.panel.includes('>'+kept.question+' (optional)</label>')&&ui.panel.includes('These questions are optional and block nothing.')&&ui.panel.includes('id="save-human-answers"'),'OPTIONAL_QUESTION_PANEL_ORACLE: the retained optional question is offered and marked optional');
  // The same admitted record at a later stage: an optional question never tells the operator to keep talking to the agent.
  const later=stage=>({activeStage:stage,stages:{[stage]:{status:'IN PROGRESS'}},projectData:{generatedPrompts:[],rawResponses:[],responseValidations:[],responseDispositions:[],humanInputRequests:[{...cp(kept),stage}]}}),optionalOnly=later(2),withRequired=later(2);withRequired.projectData.humanInputRequests.push({...cp(request(asked,'required')),stage:2});
  assert.match(optionalQuestionUi(rt,optionalOnly,2,appSource).mode,/One final JSON response file is now required/,'OPTIONAL_QUESTION_MODE_ORACLE: an optional question must not hold the response file back');
  assert.match(optionalQuestionUi(rt,withRequired,2,appSource).mode,/Continue talking to the agent\. Do not import a final response file yet\./,'OPTIONAL_QUESTION_MODE_ORACLE: a required question still does');}
 // A later instruction of the same stage and operation tells the agent the question is optional and unanswered.
 const later=pe.buildPromptRecord(1,q).prompt;
 assert.ok(later.includes(OPTIONAL_HEADING)&&later.includes(kept.question)&&!later.includes('UNRESOLVED HUMAN INPUT REQUESTS'),'OPTIONAL_QUESTION_PROMPT_ORACLE: an optional question is never listed as unresolved human input');
 // Answering it is an ordinary SAVE_HUMAN_INPUT: a human answer, a new input version, and a replacement instruction.
 const deferred=ing.answerHumanInput(q,{[kept.requestId]:'deferred'}),followUp=deferred.project.projectData.generatedPrompts.find(row=>row.instructionId===deferred.generatedPromptIds[0]);
 same([request(deferred.project,'data-optional').status,answered(deferred.project,'data-optional').map(row=>[row.answer,row.authority,row.inputVersion]),deferred.generatedPromptIds.length,followUp.stage,followUp.operation],['ANSWERED',[['deferred','User Job Input',deferred.version.version]],1,1,second.operation],'OPTIONAL_QUESTION_ANSWER_ORACLE');
 assert.ok(followUp.prompt.includes('ANSWERED HUMAN CLARIFICATIONS')&&!followUp.prompt.includes('OPEN OPTIONAL HUMAN INPUT REQUESTS'),'OPTIONAL_QUESTION_ANSWER_ORACLE: the answered question is no longer open');
 // A changed project input retires the stage's instructions: the question closes, and no answer is created.
 const edited=cp(q);edited.job.EXACT_USER_OBJECTIVE_VERBATIM+=' Include an additional controlling requirement.';e.recordHumanInputVersion(edited,['EXACT_USER_OBJECTIVE_VERBATIM']);
 same([request(edited,'data-optional').status,Boolean(request(edited,'data-optional').invalidatedBy),answered(edited,'data-optional').length,edited.projectData.humanInputAnswers.length,open(edited)],['INVALIDATED',true,0,q.projectData.humanInputAnswers.length,[]],'OPTIONAL_QUESTION_AUTHORITY_ORACLE: a new input version closes an unanswered optional question as invalidated');
 // A replacing response supersedes the first one: its optional question closes with it; the new one is open.
 const third=await issue(),replacing=responseFixture({schema:sch,engine:e,prompt:third,manifest:pe.promptFileManifest(third),instructionBytes:Buffer.from(third.prompt)});replacing.humanInputRequests=[question('data-optional-again',false)];await admit(third,replacing);
 same([request(q,'data-optional').status,request(q,'data-optional').invalidatedBy,answered(q,'data-optional').length,open(q)],['INVALIDATED',e.acceptedChanges(q,1).at(-1).changeId,0,['data-optional-again']],'OPTIONAL_QUESTION_SUPERSEDED_ORACLE: a superseded response takes its unanswered optional question with it');
 return {requests:q.projectData.humanInputRequests.length,answers:q.projectData.humanInputAnswers.length};
}
{
 const appSource=fs.readFileSync('app-core.js','utf8'),observed=await optionalQuestionLifecycle(projectStoreRuntime({fault}),appSource);
 same(observed,{requests:6,answers:1},'OPTIONAL_QUESTION_POPULATION_ORACLE');
 note('An optional fallback question is kept from either response type, offered marked optional, blocks nothing, records no empty answer, and closes as invalidated with its instruction or response');
 // Detecting controls: each removes one part of the corrected behaviour in memory; source files stay unchanged.
 if(!fault&&!process.argv.includes('--skip-matrix')){
  const controls=[
   ['empty-optional-answer-recorded','response-ingestion.js',"&&/* an optional question left unanswered records no answer */!(item.blocking===false&&humanAnswerMissing(item,answerMap[item.requestId])))",")",/OPTIONAL_QUESTION_BLANK_ORACLE/],
   ['optional-question-left-open','response-ingestion.js',"workflow.closeOptionalHumanRequests(next,stage,version.inputVersionId);","",/OPTIONAL_QUESTION_CLOSE_ORACLE/],
   ['data-response-question-dropped','response-ingestion.js',"retainHumanInputRequests(next,proposal,stage,committedRecordIds,stamp);","",/OPTIONAL_QUESTION_RETAINED_ORACLE/],
   ['optional-question-listed-unresolved','prompt-engine.js',"const blockingQuestions=questions.filter(x=>x.blocking!==false),optionalQuestions=questions.filter(x=>x.blocking===false&&!x.invalidatedBy);","const blockingQuestions=questions,optionalQuestions=[];",/OPTIONAL_QUESTION_PROMPT_ORACLE/],
   ['input-change-leaves-question-open','workflow-engine.js',"confirmation.invalidatedBy=id;closeOptionalHumanRequests(project,number,id);","confirmation.invalidatedBy=id;",/OPTIONAL_QUESTION_AUTHORITY_ORACLE/],
   ['superseded-question-left-open','response-ingestion.js',"workflow.closeOptionalHumanRequests(next,stage,changeId,request=>request.rawResponseId===prior.rawResponseId);","",/OPTIONAL_QUESTION_SUPERSEDED_ORACLE/],
   ['optional-question-hidden','app-core.js',"optional=openOptional.filter(q=>String(q.promptId||'')===questionSet);","optional=[];",/OPTIONAL_QUESTION_PANEL_ORACLE/],
   ['optional-question-holds-response','app-core.js',"String(x.status||'OPEN').toUpperCase()==='OPEN'&&x.blocking!==false),abandoned=","String(x.status||'OPEN').toUpperCase()==='OPEN'),abandoned=",/OPTIONAL_QUESTION_MODE_ORACLE/]],detected=[];
  for(const [id,file,before,after,oracle]of controls){
   const source=file==='app-core.js'?appSource:fs.readFileSync(file,'utf8');assert.equal(source.split(before).length-1,1,'OPTIONAL_QUESTION_FAULT_ANCHOR_ORACLE: '+id);
   await assert.rejects(()=>file==='app-core.js'?optionalQuestionLifecycle(projectStoreRuntime(),source.replace(before,after)):optionalQuestionLifecycle(projectStoreRuntime({fault:{file,id,before,after}}),appSource),oracle,'OPTIONAL_QUESTION_FAULT_UNDETECTED: '+id);detected.push(id);
  }
  cases.push({name:'Each optional-question correction is individually necessary',result:'PASS',detectedFaults:detected,syntheticInMemoryFaults:true});
 }
}
if(!process.argv.includes('--skip-matrix')){
const isolated=core.createBlankState('INPUT-SCOPE-UNIT');engine.ensureShape(isolated);isolated.job.EXACT_USER_OBJECTIVE_VERBATIM=OBJECTIVE;engine.recordHumanInputVersion(isolated,['EXACT_USER_OBJECTIVE_VERBATIM']);
const expectedByStage=new Map(core.STAGES.map(stage=>[stage.number,isolated.job.CURRENT_INPUT_VERSION]));let pairs=0;
for(const owner of core.STAGES){isolated.projectData.userEntered.clarifications.push(copy({stage:owner.number,operation:schema.STAGE_CONTRACTS[owner.number].operations[0],answer:'Scoped answer for '+owner.number}));engine.recordHumanInputVersion(isolated,['CLARIFICATION']);for(const selected of core.STAGES){if(selected.number>=owner.number)expectedByStage.set(selected.number,isolated.job.CURRENT_INPUT_VERSION);assert.equal(engine.inputVersionForStage(isolated,selected.number),expectedByStage.get(selected.number),'INPUT_VERSION_MATRIX_ORACLE');const projected=engine.stageContext(isolated,selected.number);assert.equal(projected.job.CURRENT_INPUT_VERSION,expectedByStage.get(selected.number),'INPUT_VERSION_MATRIX_ORACLE');for(const ancestor of core.STAGES.filter(stage=>stage.number<=selected.number))assert.equal(engine.inputVersionForStage(projected,ancestor.number),expectedByStage.get(ancestor.number),'INPUT_VERSION_NESTING_ORACLE');pairs++;}}
cases.push({name:'Stage-scoped input version selection covers every source and selected stage, including nested projections',result:'PASS',stages:core.STAGES.length,pairs,syntheticUnitState:true});
}
console.log(JSON.stringify({synthetic:true,actualBrowser:false,cases},null,2));
