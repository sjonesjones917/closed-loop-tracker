(()=>{'use strict';
if(globalThis.closedLoopStartupGuard?.expired)return;
const RUNTIME_BUILD_ID=(()=>{try{return document.currentScript?.src?new URL(document.currentScript.src).searchParams.get('v')||'UNMANIFESTED_LOCAL_RUNTIME':'UNMANIFESTED_LOCAL_RUNTIME';}catch{return 'UNMANIFESTED_LOCAL_RUNTIME';}})();
const TAB_INSTANCE_ID=(()=>{try{return `TAB-${crypto.randomUUID()}`;}catch{const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return `TAB-${[...bytes].map(value=>value.toString(16).padStart(2,'0')).join('')}`;}})();
const $=s=>document.querySelector(s),safe=v=>Array.isArray(v)?v:[],clone=(v,copy=structuredClone)=>{if(v===undefined)return undefined;const copied=copy(v);globalThis.closedLoopPromptEngine?.copyRetainedPromptContextFiles?.(v,copied);return copied;},esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
// Closed link and download-name policy (39.17). A same-page link may only name an anchor of [A-Za-z0-9_-]. An external
// link must be https: (mailto: only when the caller asks for it), without credentials or control characters, to an
// origin the caller allows; none is allowed by default, so no external address is navigable. Refused targets are null.
safeLinkTarget=(value,{kind,allowedOrigins=[],allowMailto=false}={})=>{const text=String(value??'');if(kind==='FRAGMENT')return /^#[A-Za-z0-9_-]+$/.test(text)?text:null;if(kind!=='EXTERNAL'||/[\u0000-\u001f\u007f-\u009f]/.test(text))return null;let url;try{url=new URL(text);}catch{return null;}if(url.protocol==='mailto:')return allowMailto?url.href:null;if(url.protocol!=='https:'||url.username||url.password||!safe(allowedOrigins).includes(url.origin))return null;return url.href;},
// A download name keeps only its last path segment, without control or bidirectional-control characters.
safeDownloadName=name=>String(name??'').split(/[\/\\]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'')||'download';
const views=['Overview','Project','Workflow','Records','Files','Release'];
const OPERATION_LOADING_THRESHOLD_MS=1500;
const OPERATION_LATENCY_SAMPLE_LIMIT=512;
const operationLatencySamples=[];
let operationLatencySequence=0;
const operationClock=()=>Number(globalThis.performance?.now?.()??Date.now());
function recordOperationLatency(kind,label,startedAt,outcome){const durationMs=operationClock()-startedAt;operationLatencySamples.push({sequence:++operationLatencySequence,kind:String(kind||'operation'),label:String(label||'Operation'),durationMs,outcome:String(outcome||'COMPLETED'),thresholdMs:OPERATION_LOADING_THRESHOLD_MS});if(operationLatencySamples.length>OPERATION_LATENCY_SAMPLE_LIMIT)operationLatencySamples.splice(0,operationLatencySamples.length-OPERATION_LATENCY_SAMPLE_LIMIT);return durationMs;}
function operationLatencyEvidence(){return {sessionId:TAB_INSTANCE_ID,totalSamples:operationLatencySequence,thresholdMs:OPERATION_LOADING_THRESHOLD_MS,sampleLimit:OPERATION_LATENCY_SAMPLE_LIMIT,samples:operationLatencySamples.map(sample=>({...sample}))};}
globalThis.closedLoopOperationLatencyEvidence=operationLatencyEvidence;
let core,schema,engine,ingestion,projectStore,projects=[],current,acceptanceSession=null,projectUi={},projectStorage={artifactCount:0,byteSize:0,integrity:'NOT CHECKED',lastVerifiedAt:null,lastBackup:null,mismatches:[]};
const operationSelection={},runSelection={},responseFileSelection={},fileSelectionDrafts={},pendingBackupImports={};
function acceptedContinuation(project,acceptance){const id=String(acceptance?.continuationInstructionId||'');return id?safe(project?.projectData?.generatedPrompts).find(prompt=>prompt.instructionId===id&&!prompt.invalidatedBy)||null:null;}
function acceptedProposalHistoryView(project,view,acceptance){
 const draft=view?.drafts?.['#correction-reason'];
 if(!acceptance?.proposalId||!draft||Object.keys(draft).length!==1||draft.value!==''||!safe(project?.projectData?.responseProposals).some(proposal=>proposal.proposalId===acceptance.proposalId&&ingestion.proposalAccepted(proposal)))return view;
 // The consumed proposal no longer renders its empty correction control. Its
 // preceding view remains in History; other or nonempty drafts are untouched.
 const drafts={...view.drafts};delete drafts['#correction-reason'];return {...view,drafts};
}
function rebaseAcceptedLaneSelection(stage,continuation,operations=operationSelection,runs=runSelection){stage=Number(stage);if(!Number.isInteger(stage)||stage<1)return;delete operations[stage];delete runs[stage];if(continuation){operations[stage]=continuation.operation;if(continuation.scope?.runId)runs[stage]=continuation.scope.runId;}}
const stageContinuationErrors=new Map();
let responseActionFailure=null;
let handoffReview=null,handoffNavigationSequence=0;
let storageHealthRefresh=null;
const acceptanceSessionKey=jobId=>`stage30MobileAcceptance.v1:${String(jobId||'')}`;
async function loadAcceptanceSession({fromReload=false}={}){const jobId=current?.job?.JOB_ID,value=await projectStore.metaGet(acceptanceSessionKey(jobId))||null;if(current?.job?.JOB_ID!==jobId)return;acceptanceSession=value;if(fromReload&&mobileSessionCurrent()){const checkpoint=value?.checkpoint;if(checkpoint?.tabId!==TAB_INSTANCE_ID&&checkpoint?.projectSha256===current.projectSha256&&checkpoint?.revision===current.revision)await recordMobileOperation('PERSISTENCE_RELOAD_VERIFIED',{...checkpoint,reloadedTabId:TAB_INSTANCE_ID,readBackProjectSha256:current.projectSha256});}}
async function saveAcceptanceSession(){
  if(!current?.job?.JOB_ID)return;
  const jobId=String(current.job.JOB_ID),pending={...(acceptanceSession||{}),version:1,jobId,checkpoint:{tabId:TAB_INSTANCE_ID,revision:current.revision,projectSha256:current.projectSha256},runtimeCountsByTab:{...(acceptanceSession?.runtimeCountsByTab||{}),[TAB_INSTANCE_ID]:{errors:observedRuntimeExceptions,rejections:observedUnhandledRejections}}};
  delete pending.receiptPersistenceError;acceptanceSession=pending;
  const saved=await projectStore.metaPut(acceptanceSessionKey(jobId),pending);
  if(current?.job?.JOB_ID===jobId&&acceptanceSession===pending)acceptanceSession=saved;
  return saved;
}
const stageRecordText=(value,fallback)=>typeof value==='string'&&value.trim()?value:value&&typeof value==='object'&&Object.keys(value).length?JSON.stringify(value,null,2):fallback;
const stageOutputText=value=>typeof value==='string'?value:value&&typeof value==='object'?JSON.stringify(value,null,2):'';
const label=k=>String(k||'').replace(/([a-z0-9])([A-Z])/g,'$1 $2').replaceAll('_',' ').replace(/\s+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase());
const stageDisplayTitle=d=>Number(d?.number)===16?'CORRECT THE ROOT CAUSE':d?.title||'';
const statusClass=v=>{const s=String(v||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');if(!s)return '';if(['REJECTED','VIOLATED','FAILED','DEFECTIVE','UNAUTHORIZED','NOT AUTHORIZED'].includes(s))return 'danger';if(s.startsWith('NOT ')||['BLOCKED','UNKNOWN','UNDETERMINED','PENDING','IN PROGRESS','NOT STARTED'].includes(s))return 'warn';if(['ACCEPTED','AUTHORIZED','SATISFIED','COMPLETE','READY','SUCCESS','CONVERGED','CONFIRMED'].includes(s))return 'success';return '';};
// The stored stage status marks every unfinished gate BLOCKED. On screen a stage reads BLOCKED only while an open
// mandatory blocker affects it or its own next action is of type BLOCKED; otherwise it is IN PROGRESS or READY.
function stageStatusText(n){const status=String(current.stages?.[n]?.status||'NOT STARTED');return status!=='BLOCKED'||engine.openBlockers(current,n).length||displayedStageAction(n).actionType==='BLOCKED'?status:engine.hasStageActivity(current,n)?'IN PROGRESS':'READY';}
// "Current state" beside the next action is the job's CURRENT_STATE at the current stage; any other stage shows its own state.
function currentStateText(n,action){return Number(n)!==canonicalCurrentStage()?stageStatusText(n):action?.actionType==='BLOCKED'?'BLOCKED':String(current.job?.CURRENT_STATE||stageStatusText(n));}
function canonicalCurrentStage(){const scope=typeof presentationActions!=='undefined'&&presentationActions;if(!scope)return engine.currentWorkflowStage(current);if(!scope.has('currentStage'))scope.set('currentStage',engine.currentWorkflowStage(current));return scope.get('currentStage');}
// One synchronous screen build reads one immutable action per stage. Never
// retain this cache across a render, user action, revision, or project switch.
let presentationActions=null;
function presentationAction(stage){
 if(!presentationActions)return engine.operationalNextAction(current,stage);
 if(!presentationActions.has(stage))presentationActions.set(stage,engine.operationalNextAction(current,stage));
 return presentationActions.get(stage);
}
function currentNextAction(){
 // A retained version may contain an older derived action. Read the shared
 // policy without rewriting that version's saved data or replaying a command.
 return presentationAction(canonicalCurrentStage());
}
function displayedStageAction(n){
 const stage=Number(n||canonicalCurrentStage()),lock=stageLocked(stage);
 if(stage!==canonicalCurrentStage()&&lock)return {actionType:'BLOCKED',heading:'This stage is not ready',explanation:`${lock} Complete the prerequisite stages in order. Do not send a prompt or select a response file for this stage yet.`,primaryButton:null,secondaryAction:null,filesToSend:[],filesToWithhold:[],expectedReturnFiles:[],blockingReason:lock,canonicalStateChanged:false,acceptedChange:null,downstreamInvalidated:[],newPromptRequired:false};
 const action=exportAwareAction(stage,stage===canonicalCurrentStage()?currentNextAction():presentationAction(stage)),explicit=operationSelection[stage],registration=schema.STAGE_OPERATION_REGISTRY?.[`${stage}:${explicit}`];
 // A finished stage that is not the current one requires nothing, so the engine's standing request to redo that stage's
 // own work (external work, or freezing its candidate) is not shown as the next action. A proposal awaiting review, a
 // blocked action, a human capture, a saved operation and an explicitly selected operation keep their own action.
 if(stage!==canonicalCurrentStage()&&current.stages?.[stage]?.gate?.complete===true&&!action.pendingOperation&&['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE','AI_REVIEW','EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM','FREEZE_CANDIDATE'].includes(action.actionType)&&(!registration||explicit===action.operation)){const finished=current.job?.CURRENT_STATE==='WORKFLOW_COMPLETE',name=`Stage ${String(stage).padStart(2,'0')}`,target=`Stage ${String(canonicalCurrentStage()).padStart(2,'0')}`;return {...action,completedStage:true,heading:finished?`${name} is complete`:`${name} is complete — continue at ${target}`,explanation:`Nothing is required at this stage. ${finished?'The workflow is complete.':`The next required action is at ${target}.`} Accepted work stays unchanged unless a validated replacement for this stage is accepted.`,primaryButton:finished?null:`Go to ${target}`,filesToSend:[],filesToWithhold:[],expectedReturnFiles:[],blockingReason:null,newPromptRequired:false};}
 if(!registration||explicit===action.operation)return action;
 if(registration.deferredSubjectFamily){
  const reason=selectedOperationRegistration(stage)?.executionBlock;
  if(reason)return {...action,operation:explicit,actionType:'BLOCKED',heading:'Correct the scheduled test binding',explanation:reason,blockingReason:reason,primaryButton:null,filesToSend:[],filesToWithhold:[],expectedReturnFiles:[]};
 }
 // A suggested continuation cannot replace an explicitly selected operation.
 // The existing prompt/reservation owner still checks its scope and prerequisites.
 const external=registration.executorClass==='EXTERNAL_AGENT';
 if(external)return {...action,operation:explicit,actionType:'EXTERNAL_AGENT_TOOL',heading:`Export ${label(explicit).toLowerCase()} files`,explanation:'Export the selected operation, then return its response file. Accepted work stays unchanged until a valid response is accepted.',primaryButton:'Export instruction file',filesToSend:[],filesToWithhold:[],expectedReturnFiles:[],blockingReason:null,pendingOperation:false,newPromptRequired:!currentPromptRecord(stage),stageFilesExported:stageFilesAlreadyExported(stage)};
 if(['SELECT_RESPONSE_JSON_FILE','CONTINUE_AGENT_CONVERSATION','AI_REVIEW','EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM'].includes(action.actionType))return {...action,operation:explicit,actionType:'BLOCKED',heading:`Complete ${label(explicit).toLowerCase()} in the application`,explanation:'Use this operation’s application control when its prerequisites are satisfied. No external instruction or response belongs to this operation.',primaryButton:null,filesToSend:[],filesToWithhold:[],expectedReturnFiles:[]};
 return action;
}
// The engine has no "export first" state, and its stored action is not changed here. While the current instruction
// package of an unfinished stage has not been exported, a displayed request to select the response is headed by the
// export it depends on; once it has been exported the displayed action says so, and the export control reads that field.
function stageFilesAlreadyExported(stage){const key='stageFilesExported:'+stage;if(!presentationActions)return currentInstructionPackageExported(stage);if(!presentationActions.has(key))presentationActions.set(key,currentInstructionPackageExported(stage));return presentationActions.get(key);}
function exportAwareAction(stage,action){
 if(!['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE','AI_REVIEW','EXTERNAL_AGENT_TOOL'].includes(action.actionType))return action;
 if(stageFilesAlreadyExported(stage))return {...action,stageFilesExported:true};
 return action.actionType==='SELECT_RESPONSE_JSON_FILE'&&!action.pendingOperation&&current.stages?.[stage]?.gate?.complete!==true?{...action,heading:`Export the Stage ${String(stage).padStart(2,'0')} files`}:action;
}
function actionActor(action){return ({RUN_APP_TESTS:'Application',CALCULATE_CONVERGENCE:'Application',CALCULATE_UNCHANGED_CONFIRMATION:'Application',CALCULATE_RELEASE:'Application',BUILD_EVIDENCE_CHAINS:'Application',FREEZE_CANDIDATE:'Human operator and application',FREEZE_DELIVERY_CANDIDATE:'Human operator and application',RESERVE_RUN_BATCH:'Application',BEGIN_UNCHANGED_CONFIRMATION:'Application',FREEZE_BASELINE:'Human operator and application',REGISTER_PRODUCTION_CONTEXT:'Human operator',RESERVE_PRODUCT_EXECUTION:'Application',AI_REVIEW:'Fresh independent reviewer',EXTERNAL_AGENT_TOOL:'External tool-capable agent',HUMAN_INSPECTION:'Human operator',CONFIRM_STAGE_ONE_INTENT:'Human operator',CAPTURE_DELIVERY_INTENT:'Human operator',CALCULATE_TERMINAL:'Application',EXPORT_OR_SHARE_AUTHORIZED_ARTIFACTS:'Human operator and application',RECORD_DELIVERY_EVIDENCE:'Human operator',EXTERNAL_SYSTEM:'External system',ATTACH_REQUIRED_FILES:'Human operator',CONTINUE_AGENT_CONVERSATION:'Human and external agent',SELECT_RESPONSE_JSON_FILE:'Human operator',REVIEW_PROPOSAL:'Human operator',BLOCKED:'No executor until blocker is resolved',COMPLETE:'No further workflow execution'})[action.actionType]||'Current operator';}
function actionList(title,items,formatter){const rows=safe(items);return rows.length?details(title,rows.map(formatter),true):'';}
function independentReviewConversationMarkup(stage,operation){
 const policy=globalThis.closedLoopPromptEngine.deferredExecutionContextPolicy(current,Number(stage),operation);
 if(!policy?.requiresFreshConversation)return '';
 const exposure=policy.priorExportMayHaveExposedReviewContent?'An earlier exported package may have included prior reviewer conclusions or rejected response content. A replacement package or new identifier does not remove information already exposed. ':'';
 return `<div class="notice warn" id="independent-review-context-guidance"><strong>Start a fresh independent reviewer conversation.</strong><br>${exposure}Send only the files in the current stage package to a conversation that has not received prior verifier conclusions, proposed corrections, or rejected response content. Prior responses and valid work remain in project History.</div>`;
}
function nextActionMarkup(withPrimaryButton=true,stage=canonicalCurrentStage()){const action=displayedStageAction(stage),exportStageFiles=withPrimaryButton&&['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE'].includes(action.actionType),button=withPrimaryButton&&action.completedStage?`${action.primaryButton?`<button class="primary" data-stage="${canonicalCurrentStage()}" type="button">${esc(action.primaryButton)}</button>`:''}${externalAgentOperation(stage)?`<button id="next-export-prompt-file" data-operation="${esc(selectedOperation(stage))}" type="button">Export stage files again</button>`:''}`:exportStageFiles?`<button class="primary" id="next-export-prompt-file" data-operation="${esc(action.operation||selectedOperation(stage)||'COMPLETE')}" type="button">Export stage files${action.stageFilesExported?' again':''}</button>`:withPrimaryButton&&action.primaryButton?(action.correctionTarget?`<button class="primary" id="prepare-semantic-author-correction" type="button">${esc(action.primaryButton)}</button>`:action.primaryButton==='Export instruction file'?`<button class="primary" id="next-export-prompt-file" data-operation="${esc(action.operation||'COMPLETE')}" type="button">Export stage files${action.stageFilesExported?' again':''}</button>`:action.actionType==='RUN_APP_TESTS'?`<button class="primary" id="run-native-tests" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CALCULATE_CONVERGENCE'?`<button class="primary" id="calculate-stage18-convergence" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CALCULATE_UNCHANGED_CONFIRMATION'?`<button class="primary" id="calculate-stage19-confirmation" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CALCULATE_RELEASE'?`<button class="primary" id="calculate-stage27-release" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='EXPORT_PRE_DELIVERY_CHECKPOINT'?`<button class="primary" id="export-pre-delivery-checkpoint" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='BUILD_EVIDENCE_CHAINS'?`<button class="primary" id="build-evidence-chains" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='FREEZE_CANDIDATE'?`<button class="primary" id="next-freeze-candidate" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='FREEZE_DELIVERY_CANDIDATE'?`<button class="primary" id="freeze-delivery-candidate" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='RESERVE_RUN_BATCH'?`<button class="primary" id="next-reserve-run-batch" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='BEGIN_UNCHANGED_CONFIRMATION'?`<button class="primary" id="next-begin-unchanged-confirmation" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='FREEZE_BASELINE'?`<button class="primary" id="next-freeze-baseline" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='REGISTER_PRODUCTION_CONTEXT'?`<button class="primary" id="next-register-production-context" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='RESERVE_PRODUCT_EXECUTION'?`<button class="primary" id="next-reserve-product-execution" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='HUMAN_INSPECTION'?`<button class="primary" id="record-human-inspection" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CONFIRM_STAGE_ONE_INTENT'?`<button class="primary" id="confirm-stage-one" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CAPTURE_DELIVERY_INTENT'?`<button class="primary" id="capture-delivery-intent" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='CALCULATE_TERMINAL'?`<button class="primary" id="calculate-stage30-terminal" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='EXPORT_OR_SHARE_AUTHORIZED_ARTIFACTS'?`<button class="primary" id="export-authorized-artifacts" type="button">${esc(action.primaryButton)}</button>`:action.actionType==='RECORD_DELIVERY_EVIDENCE'?`<button class="primary" id="record-delivery-evidence" type="button">${esc(action.primaryButton)}</button>`:['AI_REVIEW','EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM'].includes(action.actionType)?`<button class="primary" id="download-execution-package" type="button">${esc(action.primaryButton)}</button>`:`<button class="primary" data-stage="${canonicalCurrentStage()}" type="button">${esc(action.primaryButton)}</button>`):'',send=actionList('Files you must send',action.filesToSend,item=>({artifactId:item.artifactId||item.id||'',filename:item.filename||'',sha256:item.sha256||'',role:item.role||''})),withhold=actionList('Files you must not send',action.filesToWithhold,item=>({item:item.artifactIdOrCategory||item.artifactId||item.category||'',reason:item.reason||''})),returns=actionList('Files or evidence you must return',action.expectedReturnFiles,item=>({kind:item.kind||'',filenameOrPattern:item.filenameOrPattern||item.filename||'',required:item.required!==false?'YES':'NO'}));const humanCapture=action.actionType==='HUMAN_INSPECTION'?`<div class="field full"><label for="human-inspection-observation">Actual human observation</label><textarea id="human-inspection-observation"></textarea><span class="help">Record only what the human actually observed for the current inspection. Do not paste an AI statement here.</span></div><div class="field full"><label for="human-inspection-evidence">Observation evidence / location</label><textarea id="human-inspection-evidence"></textarea></div>`:action.actionType==='CAPTURE_DELIVERY_INTENT'?`<div class="field full"><label for="delivery-intent-recipient">Recipient or class</label><input id="delivery-intent-recipient" type="text"></div><div class="field full"><label for="delivery-intent-destination">Destination</label><input id="delivery-intent-destination" type="text"></div><div class="field full"><label for="delivery-intent-purpose">Transfer purpose</label><input id="delivery-intent-purpose" type="text"></div><div class="field full"><label for="delivery-intent-channel">Transfer channel</label><input id="delivery-intent-channel" type="text"></div><div class="field full"><label for="delivery-intent-disclosure">Disclosure classification</label><input id="delivery-intent-disclosure" type="text"></div><div class="field full"><label for="delivery-intent-validity">Validity condition / trusted time basis</label><input id="delivery-intent-validity" type="text"><span class="help">Leave blank for an unconditional current intent; device-reported time alone cannot establish timed validity.</span></div><div class="field full"><label for="delivery-intent-count">Permitted transfer count</label><input id="delivery-intent-count" type="number" min="1" step="1" value="1"></div>`:action.actionType==='RECORD_DELIVERY_EVIDENCE'?deliveryObservationMarkup():'';return `<div class="panel next-action-panel next-action-summary" id="next-required-action" tabindex="-1"><h2 class="section-title">${esc(action.heading||'Next required action')}</h2><p class="section-intro"><strong>Stage ${String(stage).padStart(2,'0')} · Current state:</strong> ${esc(currentStateText(stage,action).toLowerCase().replaceAll('_',' '))}<br><strong>Who acts:</strong> ${esc(action.completedStage?'No action required':actionActor(action))}</p>${action.actionType==='BLOCKED'?'':independentReviewConversationMarkup(stage,action.operation||selectedOperation(stage)||'COMPLETE')}${button?`<div class="button-row">${button}</div>`:''}</div><div class="panel next-action-panel next-action-details"><div class="notice ${action.actionType==='BLOCKED'||action.actionType==='ATTACH_REQUIRED_FILES'?'warn':''}">${noticeText('Action details',action.explanation||action.blockingReason||'')}</div>${send}${withhold}${returns}${Number(stage)===30?'<p class="help">Only transfers started here can be counted. Transfers made elsewhere are outside this application’s control.</p>':''}${humanCapture}${safe(action.operatorChecks).length?`<details class="record-card operator-checks"><summary>Double-check before you continue<span>${safe(action.operatorChecks).length} checks</span></summary><div class="record-body"><ul>${safe(action.operatorChecks).map(item=>`<li>${esc(item)}</li>`).join('')}</ul></div></details>`:''}<details class="record-card"><summary>Change details</summary><div class="record-rows action-certainty">${field('Canonical state changed',action.canonicalStateChanged?'YES':'NO')}${field('Accepted change',action.acceptedChange||'NONE')}${field('Downstream invalidated',safe(action.downstreamInvalidated).length?action.downstreamInvalidated.join(', '):'NONE')}${field('New prompt required',action.newPromptRequired?'YES':'NO')}</div></details><details class="record-card"><summary>Advanced action details<span>Audit</span></summary><div class="record-body">${details('Structured operational action',action,true)}</div></details></div>`; }

function deliveryObservationMarkup(){
  const delivery=engine.recordsForCurrentScope(current,'deliveryRecords').filter(r=>recordValue(r,'DELIVERY_STATE')==='AUTHORIZED').at(-1),deliveryId=delivery?engine.recordId(delivery,'deliveryRecords'):'';
  const attempt=engine.records(current,'deliveryAttempts').filter(r=>engine.isActiveRecord(r)&&recordValue(r,'DELIVERY_ID')===deliveryId).at(-1);
  const uncertain=['PENDING','UNKNOWN'].includes(String(recordValue(attempt,'RESULT')));
  return `<p>${uncertain?'The transfer was interrupted or its outcome could not be saved. Check the destination before attempting another transfer.':'Confirm that the exported files reached the intended destination.'}</p><p>Destination: <strong>${esc(recordValue(attempt,'INTENDED_RECIPIENT_OR_DESTINATION')||'Unknown')}</strong> · Channel: <strong>${esc(recordValue(attempt,'CHANNEL')||'Unknown')}</strong></p><div class="field full"><label for="delivery-observed-outcome">Were all authorized files received?</label><select id="delivery-observed-outcome"><option value="">Choose the observed outcome</option><option value="RECEIVED">Yes, all files were received</option><option value="NOT_RECEIVED">No, files were not received</option><option value="UNKNOWN">I cannot confirm receipt</option></select></div><div class="field full"><label for="delivery-observation">What did you observe?</label><textarea id="delivery-observation"></textarea><span class="help">Describe what you actually observed for these files. This records a human observation with a self-asserted identity.</span></div><div class="field full"><label for="delivery-evidence-location">Receipt or observation location (optional)</label><input id="delivery-evidence-location" type="text"></div><div class="field full"><label for="delivery-observer">Your name or operator label</label><input id="delivery-observer" type="text" value="HUMAN_OPERATOR"></div>`;
}

let actionFailureNotice=null;
const UNCONFIRMED_ACTION_OUTCOME_MESSAGE='The action did not finish and the saved outcome needs verification. Review the stored project and History before retrying. No rollback is claimed.';
const COMMITTED_PARTIAL_ACTION_MESSAGE='The project was saved, but the action did not finish. Reload to inspect the saved project and History, then retry only the unfinished step. The saved change was not rolled back.';
const STORE_FULL_ACTION_MESSAGE='This browser has no room left to save, so this change was not saved. Your project is safe as it was before. Export it now: open Project actions and choose Export complete project. Then make room on this device and reload this page to try again.';
function confirmedCurrentActionCommit(){const pending=operatorActionInFlight,commit=pending?.confirmedCommit;return Boolean(commit&&pending.jobId===commit.jobId&&current?.job?.JOB_ID===commit.jobId&&Number(current.revision)===commit.revision&&current.projectSha256===commit.projectSha256);}
function actionOutcomeMessage(error=null){
 if(error?.existingProjectsUnchanged===false)return UNCONFIRMED_ACTION_OUTCOME_MESSAGE;
 if(confirmedCurrentActionCommit())return COMMITTED_PARTIAL_ACTION_MESSAGE;
 const pending=operatorActionInFlight;
 return pending&&((current?.job?.JOB_ID||null)!==pending.jobId||(current?.projectSha256||null)!==pending.projectSha256)?UNCONFIRMED_ACTION_OUTCOME_MESSAGE:null;
}
function addNoticeDismiss(report){
 if(report?.id!=='operation-error'||typeof document.createElement!=='function')return;
 const button=document.createElement('button');button.type='button';button.textContent='Dismiss message';button.onclick=()=>{report.hidden=true;actionFailureNotice?.release?.();actionFailureNotice=null;paintOperationStatus();scheduleWorkflowActionInset();};report.append(button);paintOperationStatus();scheduleWorkflowActionInset();
}
function reportActionFailure(error){
 if(error?.code==='MUTATION_REVIEW_SHOWN')return;
 // An automatic view save refused by a full browser is shown once by the store-full notice, not as a failure.
 if(globalThis.closedLoopProjectStore?.isStoreFullError?.(error)&&error?.[Symbol.for('closedLoop.viewCaptureFailure')]===true&&!historyRestoreController&&!(operatorActionInFlight&&!operatorActionInFlight.lookOnly)){noteStoreFull(error);return;}
 if(operatorActionInFlight){operatorActionInFlight.failed=true;operatorActionInFlight.focusReason='RETRY';}
 const diagnostic=String(error?.message||error||'The action could not be completed.'),code=String(error?.code||''),outcomeMessage=actionOutcomeMessage(error);
 const technical=/\b(?:JOB|ARTIFACT|SOURCE|PRODUCT|CHANGE|INSTRUCTION|CONTEXT|PACKAGE|RESERVATION|RESPONSE|CHECKPOINT)-[A-Za-z0-9-]+\b|\b[a-f0-9]{64}\b|\b[A-Z]+(?:_[A-Z0-9]+){2,}\b|Canonical project integrity|\bat .+\.(?:js|mjs):\d+/i.test(diagnostic);
 let message=diagnostic;
 if(code==='IMPORT_COMMITTED_REFRESH_FAILED')message='Project package imported and saved, but the view could not refresh. Reload the application to refresh the saved project.';
 else if(outcomeMessage)message=outcomeMessage;
 else if(globalThis.closedLoopProjectStore?.isStoreFullError?.(error)){message=STORE_FULL_ACTION_MESSAGE;noteStoreFull(error);}
 else if(code==='SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED')message='Independent review is blocked because the required independence is not established. Review the context details and complete the current author or fresh-reviewer preparation before exporting the instruction.';
 else if(code==='CROSS_PROJECT_ARTIFACT_ID_COLLISION')message='This file identity belongs to another project. Select the input file again in the current project.';
 else if(code==='PROJECT_INTEGRITY_FAILED'||diagnostic.includes('Canonical project integrity'))message='This change could not be saved because its data is inconsistent. Retry the action or restore a saved version from History.';
 else if(/^STALE_|CLONE_SOURCE_REQUIRED/.test(code))message='The project changed while this action was running. Review the current saved version and retry.';
 else if(/CLONE_SOURCE_FILE_INVALID|CLONE_FILE_CHANGED|ARTIFACT_ID_REUSE|HISTORY_FILE_INTEGRITY_FAILED/.test(code))message='A required file is missing or failed verification. Select the file again or restore a verified version from History.';
 else if(technical)message='The action could not be completed. Review the technical details, correct the input, and retry. Saved versions remain available in History.';
 announce(message);
 const report=$('#operation-error')||$('.next-action-panel > .notice')||$('#screen .notice')||$('#screen .section-intro');
 if(report){actionFailureNotice={node:report,text:report.textContent,html:report.innerHTML,className:report.className,hidden:report.hidden};report.hidden=false;report.textContent=message.slice(0,4096);if((message!==diagnostic||code)&&report.insertAdjacentHTML){const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));report.insertAdjacentHTML('beforeend',`<details class="record-card"><summary>Technical details</summary><pre>${escape(code?code+'\n'+diagnostic:diagnostic)}</pre></details>`);}report.classList.add('notice','danger');report.setAttribute('tabindex','-1');}
 addNoticeDismiss(report);
 const control=error?.control?$(error.control):null;
 // Error relationship: a field whose value was refused is marked invalid with this error as its error message; otherwise
 // the control that started the failed action is described by it. The relationship ends with the error (see announce).
 const origin=control||operatorActionInFlight?.control||null,relation=control?'aria-errormessage':'aria-describedby';
 if(actionFailureNotice&&report?.id&&origin?.setAttribute){const prior=origin.getAttribute?.(relation)??null;origin.setAttribute(relation,prior&&!control?prior+' '+report.id:report.id);if(control)origin.setAttribute('aria-invalid','true');actionFailureNotice.release=()=>{if(prior===null)origin.removeAttribute?.(relation);else origin.setAttribute(relation,prior);if(control)origin.removeAttribute?.('aria-invalid');};}
 // Recovery supersedes any earlier forward target and uses the same post-unlock
 // layout-settling authority as successful actions.
 focusAfterAction(control||report,{reason:'RETRY'});
}
const storageActivities=new Map();
let operatorActionInFlight=null;
let actionFocusTarget=null;
let focusPlacementSequence=0;
const FOCUS_LAYOUT_QUIESCENCE_MIN_FRAMES=4,FOCUS_LAYOUT_QUIESCENCE_STABLE_FRAMES=2,FOCUS_LAYOUT_QUIESCENCE_MAX_FRAMES=8;
const actionControls=new Map();
function setControlDisabled(control,disabled){
  if(!control)return;
  disabled=Boolean(disabled);
  if(operatorActionInFlight||historyRestoreController||restoringHistory){actionControls.set(control,disabled);control.disabled=true;}
  else{actionControls.delete(control);control.disabled=disabled;}
}
function paintOperationStatus(){
  const status=$('#app-operation-status'),text=$('#operation-label');
  const storage=[...storageActivities.values()].find(entry=>entry.visible);
  const label=operatorActionInFlight?(operatorActionInFlight.visible?operatorActionInFlight.label:null):historyRestoreController?(historyRestoreVisible?'Restoring project and verifying saved files…':null):storage?.label;
  if(status)status.hidden=!label||$('#app-startup-status')?.hidden===false||$('#operation-error')?.hidden===false;
  if(text&&label)text.textContent=label;
}
function paintOperatorAction(){
  const app=$('#app');
  paintOperationStatus();
  if(operatorActionInFlight||historyRestoreController||restoringHistory){
    app?.setAttribute('aria-busy','true');
    for(const control of document.querySelectorAll('button,input,select,textarea')){
      if(!actionControls.has(control))actionControls.set(control,control.disabled);
      control.disabled=true;
    }
  }else{
    app?.removeAttribute('aria-busy');
    for(const [control,disabled] of actionControls)if(control.isConnected)control.disabled=disabled;
    actionControls.clear();
  }
}
function runOperatorAction(label,operation,{retainsView=false,capturesView=true,lookOnly=false}={}){
  // One pending UI action owns the selected project and controls until it ends.
  // Storage still performs its own revision, identity, and transaction checks.
  // An operation that retains its starting view (retainsView) saves it in its
  // first write's History view, or captures it before replacing it otherwise;
  // captures already admitted still finish before it starts. An operation
  // that captures no view (capturesView false: a read-only file preview)
  // takes the same lock and controls but saves no view before or after it.
  if(operatorActionInFlight)return operatorActionInFlight.promise;
  if(historyRestoreController)return historyRestoreTail;
  const pending={label,promise:null,activationId:current?.historyActivationId||null,jobId:current?.job?.JOB_ID||null,projectSha256:current?.projectSha256||null,failed:false,visible:false,announcementMade:false,startedAt:operationClock(),timer:null};operatorActionInFlight=pending;
  // A look-only action (looking, opening a view, an export) goes on when a full browser refuses its view saves.
  pending.lookOnly=lookOnly;
  // Its activation never matches the project's, so the final capture below is skipped.
  if(!capturesView)pending.activationId=Symbol('no view capture');
  pending.timer=setTimeout(()=>{if(operatorActionInFlight!==pending)return;pending.visible=true;paintOperatorAction();if(!pending.failed&&!pending.announcementMade)announce(label);},OPERATION_LOADING_THRESHOLD_MS);
  paintOperatorAction();
  pending.promise=(async()=>{
    // Yield once so control disabling is painted before potentially expensive work.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    let outcome='COMPLETED';
    try{if(capturesView&&globalThis.history?.state?.closedLoopHistory)await captureCurrentView(retainsView?{retainedByWrite:true}:{coalesce:true});return await operation();}
    catch(error){outcome='FAILED';reportActionFailure(error);}
    finally{
      // Required view persistence belongs to the operation, including its lock,
      // loading interval, failure outcome and measured end-to-end duration.
      // The deferred focus target is placed first, so this capture already
      // holds the scroll position that focus leaves after unlocking. If the
      // capture fails without a confirmed commit, that placement is undone.
      if(actionFocusTarget)placeActionFocusBeforeCapture(pending);
      try{if(operatorActionInFlight===pending&&(current?.historyActivationId||null)===pending.activationId)await captureCurrentView({coalesce:true});}
      catch(error){
        const knownCommit=!pending.failed&&confirmedCurrentActionCommit();
        if(knownCommit){
          outcome='COMMITTED_VIEW_CAPTURE_FAILED';
          const diagnostic=String(error?.message||error||'Final draft and view capture failed.');
          globalThis.__closedLoopPostCommitRecoveryWarning={message:'Project change saved, but the final draft and view could not be saved. Reload to inspect the current saved project and History before retrying that view action. Reason: '+diagnostic.slice(0,512),diagnostic};
          showPostCommitRecoveryWarning();
        }else{outcome='FAILED';if(pending.prePlacementScroll)restorePrePlacementScroll(pending);reportActionFailure(error);}
      }
      finally{
        clearTimeout(pending.timer);if(pending.failed)outcome='FAILED';recordOperationLatency('operator',label,pending.startedAt,outcome);
        if(operatorActionInFlight===pending){operatorActionInFlight=null;paintOperatorAction();const deferredFocus=actionFocusTarget;actionFocusTarget=null;if(!historyRestoreController&&deferredFocus?.isConnected)focusAfterAction(deferredFocus,{reason:pending.focusReason||'FORWARD'});}
      }
    }
  })();
  return pending.promise;
}
function visibleContentTop(control,{excludeOperationStatus=false}={}){
 if(typeof globalThis.getComputedStyle!=='function'||globalThis.getComputedStyle(control).position==='fixed')return 0;
 let top=0;
 for(const selector of ['#app-operation-status','#operation-error','.app-header','.view-tabs','#next-required-action']){
  if(excludeOperationStatus&&selector==='#app-operation-status')continue;
  const node=$(selector);if(!node||node.hidden||node===control||node.contains?.(control)||control.contains?.(node))continue;
  const style=globalThis.getComputedStyle(node);if(!['fixed','sticky'].includes(style.position)||style.visibility==='hidden'||style.display==='none')continue;
  const rect=node.getBoundingClientRect(),inset=Number.parseFloat(style.top)||0;if(rect.top<=Math.max(top,inset)+1&&rect.bottom>top)top=rect.bottom;
 }
 return Math.max(0,Math.ceil(top));
}
function focusViewportHeight(){return Number(globalThis.innerHeight||document.documentElement?.clientHeight||0);}
function focusMayScrollUp(reason){return reason==='CORRECTION'||reason==='RETURN'||reason==='RETRY';}
// One placement pass: expose a clipped target with instant scrolling. Only an
// explicit return (CORRECTION, RETURN, RETRY) may move the document upward.
function placeFocusTarget(control,{allowUp=false,excludeOperationStatus=false}={}){
 const contentTop=()=>visibleContentTop(control,{excludeOperationStatus}),rect=control.getBoundingClientRect?.(),height=focusViewportHeight(),below=Boolean(rect&&height&&rect.bottom>height),above=Boolean(rect&&rect.top<contentTop());
 if(!below&&!(above&&allowUp))return;
 control.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
 const placed=control.getBoundingClientRect?.();
 if(placed&&height&&placed.bottom>height&&placed.height<=height)window.scrollBy?.({top:Math.ceil(placed.bottom-height),behavior:'instant'});
 if(placed&&placed.top<contentTop()&&allowUp)window.scrollBy?.({top:Math.floor(placed.top-contentTop()),behavior:'instant'});
}
// Before the action's final view capture, run its deferred focus target's
// placement pass so the capture records the scroll position that focus will
// keep; a later scroll event then finds that view already saved. Focus itself
// still waits for unlock, because the action keeps its controls disabled. The
// fixed progress banner is ignored: it is hidden once the action unlocks, so
// this pass computes what the post-unlock pass will, which then finds the
// target placed. A target inside a closed disclosure is left to that pass,
// which opens it. Placement here is advisory and never holds the action lock.
// A pass that moves the page records where it started (prePlacementScroll).
function placeActionFocusBeforeCapture(pending){
 const control=actionFocusTarget;
 if(operatorActionInFlight!==pending||(current?.historyActivationId||null)!==pending.activationId||historyRestoreController||!control?.isConnected)return;
 try{
  for(let parent=control.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS'&&!parent.open)return;
  const before=windowScrollPosition();
  try{placeFocusTarget(control,{allowUp:focusMayScrollUp(pending.focusReason||'FORWARD'),excludeOperationStatus:true});}
  finally{const after=windowScrollPosition();if(before&&after&&(after.left!==before.left||after.top!==before.top))pending.prePlacementScroll=before;}
 }catch{}
}
function windowScrollPosition(){try{return {left:Number(window.scrollX)||0,top:Number(window.scrollY)||0};}catch{return null;}}
// A final capture that fails without a confirmed commit saved no view, and its
// failure report replaces the placed target, so the operator was never sent to
// that position: the page returns to where the operation left it. A known
// commit keeps the placement. Advisory, like the placement it undoes.
function restorePrePlacementScroll(pending){
 const scroll=pending.prePlacementScroll;pending.prePlacementScroll=null;
 try{if(scroll&&typeof window.scrollTo==='function')window.scrollTo({left:scroll.left,top:scroll.top,behavior:'instant'});}catch{}
}
function focusAfterAction(control,{reason='FORWARD'}={}){if(!control)return;if(operatorActionInFlight){actionFocusTarget=control;operatorActionInFlight.focusReason=reason;return;}const sequence=++focusPlacementSequence;for(let parent=control.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;control.focus({preventScroll:true});const allowUp=focusMayScrollUp(reason),place=()=>{if(sequence!==focusPlacementSequence||!control.isConnected)return;placeFocusTarget(control,{allowUp});},geometry=()=>{if(sequence!==focusPlacementSequence||!control.isConnected)return null;const rect=control.getBoundingClientRect?.(),height=focusViewportHeight();return rect&&height?[rect.top,rect.bottom,rect.height,height].join('|'):null;};let previousGeometry=null,stableFrames=0,frameCount=0;place();const settle=()=>{if(sequence!==focusPlacementSequence||!control.isConnected)return;place();const currentGeometry=geometry();stableFrames=currentGeometry!==null&&currentGeometry===previousGeometry?stableFrames+1:0;previousGeometry=currentGeometry;frameCount+=1;if(frameCount<FOCUS_LAYOUT_QUIESCENCE_MAX_FRAMES&&(frameCount<FOCUS_LAYOUT_QUIESCENCE_MIN_FRAMES||stableFrames<FOCUS_LAYOUT_QUIESCENCE_STABLE_FRAMES))requestAnimationFrame(settle);};requestAnimationFrame(settle);}
function bindAction(selector,operation,label,{capture,retainsView=false}={}){
  const control=typeof selector==='string'?$(selector):selector;if(!control)return;
  control.onclick=()=>{const input=capture?.(),starting=!operatorActionInFlight,action=runOperatorAction(label||`Working: ${control.textContent.trim()||'current action'}`,()=>operation(input),{retainsView,lookOnly:arguments[3]?.lookOnly===true});if(starting&&operatorActionInFlight)operatorActionInFlight.control=control;return action;};
}
function bindFileAction(selector,operation,label){
  const control=typeof selector==='string'?$(selector):selector;if(!control)return;
  control.onchange=event=>{
    const files=Array.from(event.target.files||[]);if(!files.length)return;
    const starting=!operatorActionInFlight,action=runOperatorAction(label,()=>operation(files));if(starting&&operatorActionInFlight)operatorActionInFlight.control=control;
    return action.finally(()=>{control.value='';});
  };
}
function paintStorageActivity(){
  paintOperationStatus();
  const node=$('#storage-status');if(!node)return;const visible=[...storageActivities.values()].filter(entry=>entry.visible);
  if(!visible.length){node.removeAttribute('aria-busy');node.removeAttribute('data-operation');return;}
  const label=visible[0].label+(storageActivities.size>1?` · ${storageActivities.size-1} other operation(s)`:'');node.setAttribute('data-operation',label);node.setAttribute('aria-busy','true');
}
async function withStorageActivity(label,operation){
  // The visible operation indicator has its own status role. A passive save
  // may outlive the action whose completion the operator is still reading.
  const token={},entry={label,visible:false,startedAt:operationClock()};storageActivities.set(token,entry);
  const timer=setTimeout(()=>{entry.visible=true;paintStorageActivity();},OPERATION_LOADING_THRESHOLD_MS);
  let outcome='COMPLETED';
  try{return await operation();}catch(error){outcome='FAILED';throw error;}finally{clearTimeout(timer);recordOperationLatency('storage',label,entry.startedAt,outcome);storageActivities.delete(token);paintStorageActivity();}
}
function announce(message){if(operatorActionInFlight)operatorActionInFlight.announcementMade=true;if(actionFailureNotice){const {node,text,html,className,hidden,release}=actionFailureNotice;release?.();if(node.isConnected){if(html===undefined)node.textContent=text;else node.innerHTML=html;node.className=className;node.hidden=Boolean(hidden);}actionFailureNotice=null;}const node=$('#app-live-status');if(node)node.textContent=String(message||'');}
const recordValue=(record,key)=>record?.[key]??record?.fields?.[key]??'';
// UI disclosures retain references; closed panels never serialize their contents.
const detailViews=new Map();
const DATA_VIEW_LIMITS=Object.freeze({pageRecords:20,textCharacters:4096,promptCharacters:65536});
let detailSequence=0;
let promptPreviewCache=null;
function field(k,v){
  const empty=v===undefined||v===null||v==='';
  const value=empty?'Not recorded':v;
  const content=typeof value==='object'?details(label(k),value):String(value).length>DATA_VIEW_LIMITS.textCharacters?details(label(k),String(value)):esc(value);
  return `<div class="record-row"><div class="record-key">${esc(label(k))}</div><div class="record-value${empty?' empty':''}">${content}</div></div>`;
}
// inline: a list whose records are shown open on each page of at most pageRecords records.
function details(title,obj,open=false,projectRow=null,list=false,inline=false){
  const id=String(++detailSequence),value=obj??{},kind=list?'list':typeof value==='string'?'text':Array.isArray(value)?'array':'object';
  detailViews.set(id,{value,kind,offset:0,title,projectRow,inline});
  return `<details class="record-card" data-detail-id="${id}"${open?' open':''}><summary>${esc(title)}<span>${kind==='array'||kind==='list'?esc(value.length):kind==='text'?value.length.toLocaleString()+' characters':'View'}</span></summary><div class="record-body"></div></details>`;
}
function noticeText(title,value){
 const text=String(value??'');if(text.length>DATA_VIEW_LIMITS.textCharacters)return details(title,text);
 let readable=text;const counters={};
 for(const receipt of safe(current?.projectData?.allocationReceipts)){
  const family=String(receipt.collection||'record'),ordinal=counters[family]=(counters[family]||0)+1,id=String(receipt.resultingId||'');
  if(!id||!readable.includes(id))continue;
  const label=family.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/s$/,'').toLowerCase();
  readable=readable.replaceAll(id,`${label} ${ordinal}`);
 }
 return esc(readable)+(readable===text?'':details(title,text));
}
function diagnosticList(title,items,tone='warn'){
  return `<div class="notice ${tone}">${details(title,items,false,null,true)}</div>`;
}
function releaseDetailChildren(body){for(const child of body.querySelectorAll('[data-detail-id]'))detailViews.delete(child.dataset.detailId);body.replaceChildren();}
function renderDetail(node){
  const entry=detailViews.get(node.dataset.detailId);if(!entry)return;
  const body=node.querySelector(':scope > .record-body');releaseDetailChildren(body);
  if(entry.kind==='markup'){body.innerHTML=entry.value(entry.offset);wireDetails(body);for(const button of body.querySelectorAll('[data-provenance-page],[data-detail-offset]'))button.onclick=()=>{entry.offset=Number(button.dataset.provenancePage??button.dataset.detailOffset);renderDetail(node);node.querySelector('summary').focus();};return;}
  const {value,kind,offset}=entry,keys=kind==='object'?Object.keys(value):null,total=keys?keys.length:value.length,limit=kind==='text'?DATA_VIEW_LIMITS.textCharacters:DATA_VIEW_LIMITS.pageRecords,end=Math.min(total,offset+limit);
  const rows=kind==='text'?`<pre class="data-text-page">${esc(value.slice(offset,end))}</pre>`:kind==='list'?value.slice(offset,end).map((item,index)=>field(String(offset+index+1),item)).join(''):kind==='array'?value.slice(offset,end).map((item,index)=>details(`Record ${offset+index+1}`,entry.projectRow?entry.projectRow(item):item,entry.inline)).join(''):keys.slice(offset,end).map(key=>field(key,value[key])).join('');
  body.innerHTML=`<div class="record-rows">${rows||'<div class="empty-state">No records.</div>'}</div>${total>limit?`<div class="button-row"><button type="button" data-detail-page="previous"${offset===0?' disabled':''}>Previous</button><span>${offset+1}–${end} of ${total}</span><button type="button" data-detail-page="next"${end===total?' disabled':''}>Next</button>${kind==='text'?'<button type="button" data-detail-download>Download complete text</button>':''}</div>`:''}`;
  for(const button of body.querySelectorAll(':scope > .button-row > [data-detail-page]'))button.onclick=()=>{entry.offset=Math.max(0,Math.min(total-1,entry.offset+(button.dataset.detailPage==='next'?limit:-limit)));renderDetail(node);node.querySelector('summary').focus();};
  const download=body.querySelector('[data-detail-download]');if(download)download.onclick=()=>downloadBlob(new Blob([value],{type:'text/plain;charset=utf-8'}),'record.txt');
  wireDetails(body);
}
function wireDetails(root=document){
  for(const button of root.querySelectorAll('[data-download-artifact]'))bindAction(button,()=>downloadCanonicalArtifact(button.dataset.downloadArtifact),'Verifying and retrieving artifact',{lookOnly:true});
  for(const button of root.querySelectorAll('[data-preview-artifact]'))bindPreviewControl(button);
  for(const node of root.querySelectorAll('[data-detail-id]')){
    if(node.dataset.detailBound)continue;node.dataset.detailBound='true';
    node.addEventListener('toggle',()=>{if(node.open)renderDetail(node);else{releaseDetailChildren(node.querySelector(':scope > .record-body'));node.querySelector('summary').focus();}});
    if(node.open)renderDetail(node);
  }
}
function downloadBlob(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=safeDownloadName(filename);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function completion(p=current){return engine.workflowProgressState(p).completedStageCount;}
const projectUiEntry=jobId=>projectUi[String(jobId||'')]||{};
const projectDisplayName=project=>projectUiEntry(project?.job?.JOB_ID).displayName||project?.job?.JOB_TITLE||project?.job?.JOB_ID||'Untitled project';
const projectIsArchived=project=>Boolean(projectUiEntry(project?.job?.JOB_ID).archivedAt);
async function saveProjectUi(){await projectStore.metaPut('projectUi',projectUi);}
async function refreshProjectStorage({verify=false}={}){
  const owner=current,jobId=String(owner?.job?.JOB_ID||''),expectedProjectRevision=Number(owner?.revision||0);if(!jobId)return projectStorage;const [inventory,lastBackupRecord]=await Promise.all([projectStore.storedArtifactSummary(jobId),projectStore.metaGet('lastVerifiedExport:'+jobId)]);let verification=null;
  if(String(current?.job?.JOB_ID||'')!==jobId)return projectStorage;
  if(verify){verification=await projectStore.verifyProjectArtifacts(jobId);if(String(current?.job?.JOB_ID||'')!==jobId)return projectStorage;if(Number(current.revision||0)!==expectedProjectRevision)throw new Error('Project changed while stored files were being verified. Verify the current revision again.');const next=clone(owner),reconciliation=engine.reconcileArtifactCustodyVerification(next,{report:verification,stage:Number(owner.activeStage||1)});if(!verification.verified||safe(reconciliation.resolvedBlockerIds).length)await persistReplacement(next,{expectedProjectRevision});const prior=projectUiEntry(jobId);projectUi[jobId]={...prior,lastIntegrityVerification:verification.at,lastIntegrityStatus:verification.verified?'VERIFIED':'FAILED'};await saveProjectUi();}
  if(String(current?.job?.JOB_ID||'')!==jobId)return projectStorage;
  const prior=projectUiEntry(jobId);projectStorage={...inventory,integrity:verification?(verification.verified?'VERIFIED':'FAILED'):'NOT CHECKED',lastVerifiedAt:prior.lastIntegrityVerification||null,lastBackup:lastBackupRecord?.at||null,mismatches:verification?safe(verification.artifacts).filter(item=>!item.verified).map(item=>item.artifactId):[]};return projectStorage;
}
function storageHealthValue(key){
  const health=globalThis.closedLoopStorageHealth;
  return key==='persistent'?(health?.persistent===undefined?'UNKNOWN':health.persistent?'PERSISTENT':'NOT PERSISTENT'):health?.[key]??'UNKNOWN';
}
function storageHealthField(title,key){return field(title,storageHealthValue(key)).replace('class="record-value',`data-storage-health="${key}" class="record-value`);}
function paintStorageHealth(unavailable=false){
  const health=globalThis.closedLoopStorageHealth,node=$('#storage-status'),migration=health?.migrationStatus;
  const failure=migration?.status==='FAILED'?migration:globalThis.closedLoopLegacyMigrationError?{message:String(globalThis.closedLoopLegacyMigrationError)}:null;
  if(node)node.textContent=failure?'Saved project migration needs recovery. The app has not removed the original browser data.':globalThis.closedLoopStoreFull?'No room left to save in this browser. Export your project now.':unavailable?'Storage status unavailable.':!health?'Checking storage.':health.persistent===undefined?'Storage persistence unavailable. Keep an exported backup.':health.persistent?'Persistent storage available.':'Browser storage available. Keep an exported backup.';
  let recovery=$('#legacy-migration-recovery');
  if(failure&&!recovery&&node?.insertAdjacentHTML){
    node.insertAdjacentHTML('afterend','<div id="legacy-migration-recovery" class="notice warn"><p>Some older project data could not be opened. Download the original data, if available, before changing or clearing browser storage. This recovery file is protected evidence, not a current project backup. Other projects remain available.</p><button id="export-legacy-migration" type="button">Download original migration data</button><details><summary>Migration failure details</summary><p id="legacy-migration-reason"></p></details></div>');
    recovery=$('#legacy-migration-recovery');bindAction('#export-legacy-migration',downloadLegacyMigrationData,'Exporting original migration data',{lookOnly:true});
  }
  if(recovery){recovery.hidden=!failure;const reason=$('#legacy-migration-reason');if(reason)reason.textContent=failure?String(failure.message||'The migration could not finish.'):'';}
  for(const value of document.querySelectorAll('[data-storage-health]'))value.textContent=String(storageHealthValue(value.dataset.storageHealth));
}
// A browser with no room left to save. The state is in memory only: a save that
// succeeds again, or a reload, clears it. One notice above every view says so.
const STORE_FULL_NOTICE_TEXT='This browser has no room left to save your work. Your project is safe as it was last saved, and you can still look at every screen. Export it now: open Project actions and choose Export complete project. Then make room on this device and reload this page to save again.';
const STORE_FULL_SUMMARY_SUFFIX=' · No room left to save';
function noteStoreFull(error,{exportUnrecorded=false,protectedRefusal=null,operation=''}={}){
  const previous=globalThis.closedLoopStoreFull||null;
  globalThis.closedLoopStoreFull=error?{name:String(error.name||''),code:String(error.code??''),message:String(error.message||''),exportUnrecorded:Boolean(exportUnrecorded||previous?.exportUnrecorded)}:{name:previous?.name||'',code:previous?.code||'',message:previous?.message||'',exportUnrecorded:Boolean(exportUnrecorded||previous?.exportUnrecorded)};
  // A refused password-protected export is said in the same notice (the newest refusal shown).
  globalThis.closedLoopStoreFull.operation=operation||previous?.operation||'';
  globalThis.closedLoopStoreFull.protectedRefusal=protectedRefusal||previous?.protectedRefusal||null;
  paintStoreFullNotice();paintStorageHealth();
  const summary=$('#history-control > summary');if(summary&&!String(summary.textContent).endsWith(STORE_FULL_SUMMARY_SUFFIX))summary.textContent+=STORE_FULL_SUMMARY_SUFFIX;
  // Spoken once, when the browser is first found full; an open failure panel stays as it is.
  if(!previous){const live=$('#app-live-status');if(live)live.textContent=STORE_FULL_NOTICE_TEXT;}
}
function clearStoreFull(){
  globalThis.closedLoopStoreFull=null;
  const notice=$('#storage-full-notice');if(notice)notice.hidden=true;
  const summary=$('#history-control > summary'),text=String(summary?.textContent||'');if(summary&&text.endsWith(STORE_FULL_SUMMARY_SUFFIX))summary.textContent=text.slice(0,-STORE_FULL_SUMMARY_SUFFIX.length);
  void refreshStorageHealth();
}
function keepLookingWhenStoreFull(error,operation=''){if(!globalThis.closedLoopProjectStore?.isStoreFullError?.(error))throw error;noteStoreFull(error,{operation});}
// When no durable reservation remains, explain what this project can export
// while storage is full. Credential-bearing projects need space to replenish.
const PROTECTED_EXPORT_REFUSED_TEXT='A password-protected export cannot be made while this browser has no room left to save. Your project is safe as it was. Export complete project works now: open Project actions and choose Export complete project.';
const PROTECTED_EXPORT_REFUSED_QUARANTINE_TEXT='A password-protected export cannot be made while this browser has no room left to save. Your project is safe as it was. Free a little space on this device, then try this export again.';
function refuseProtectedExportWhenStoreFull(error,{quarantined=false}={}){
  if(!globalThis.closedLoopProjectStore?.isStoreFullError?.(error))return false;
  const onlyProtected=quarantined||(typeof completeExportNeedsPassword!=='undefined'&&completeExportNeedsPassword.has(String(current?.job?.JOB_ID||'')));
  const text=onlyProtected?PROTECTED_EXPORT_REFUSED_QUARANTINE_TEXT:PROTECTED_EXPORT_REFUSED_TEXT;
  noteStoreFull(error,{protectedRefusal:text});announce(text);return true;
}
function paintStoreFullNotice(){
  const state=globalThis.closedLoopStoreFull;let notice=$('#storage-full-notice');
  if(!state){if(notice)notice.hidden=true;return;}
  if(!notice){const main=$('main');if(!main||typeof document.createElement!=='function')return;notice=document.createElement('div');notice.id='storage-full-notice';notice.className='notice warn';notice.setAttribute('role','status');notice.hidden=true;main.prepend(notice);}
  // The notice sits above the page: when it first appears on a scrolled page,
  // the text the person is reading is kept where it was.
  const screen=$('#screen'),appearing=notice.hidden,before=appearing&&window.scrollY>0?screen?.getBoundingClientRect().top:null,opened=Boolean(notice.querySelector('details')?.open);
  const heading=document.createElement('strong'),text=document.createElement('p'),parts=[heading,text];
  heading.textContent='No room left to save';heading.style.fontSize='16px';text.textContent=STORE_FULL_NOTICE_TEXT;text.style.fontSize='16px';
  if(state.operation){
    const guidance=document.createElement('p');guidance.style.fontSize='16px';
    guidance.textContent='An export includes saved work. Keep any unsaved text separately before closing or reloading this tab. Do not clear site data.';
    parts.push(guidance);
  }
  if(state.protectedRefusal){const refused=document.createElement('p');refused.id='storage-full-protected-refusal';refused.textContent=state.protectedRefusal;refused.style.fontSize='16px';parts.push(refused);}
  if(state.exportUnrecorded){const unrecorded=document.createElement('p');unrecorded.textContent='Your export file was made, but this browser could not note that it was made, so the project may still show an older backup time.';unrecorded.style.fontSize='16px';parts.push(unrecorded);}
  const details=document.createElement('details'),summary=document.createElement('summary'),reason=document.createElement('pre');
  summary.textContent='Technical details';summary.style.minHeight='44px';reason.id='storage-full-reason';reason.textContent=[state.operation,state.name,state.code,state.message].filter(Boolean).join('\n');details.open=opened;details.append(summary,reason);parts.push(details);
  notice.replaceChildren(...parts);notice.hidden=false;
  if(typeof before==='number'){const after=screen.getBoundingClientRect().top;if(after!==before)window.scrollBy({top:after-before,behavior:'instant'});}
}
async function downloadLegacyMigrationData(){
  try{const blob=await projectStore.exportLegacyMigrationData({passphrase:takeBackupPassphrase()});downloadBlob(blob,'legacy-migration-recovery.closed-loop.enc.json');announce('Protected original migration data exported without removing or rewriting the original browser data.');}
  catch(error){if(!requestBackupPassword(downloadLegacyMigrationData,error))throw error;}
}
function refreshStorageHealth(){
  // Diagnostics do not own startup readiness or a completed package download.
  // Coalesce callers and update only their readings, preserving live forms.
  if(storageHealthRefresh)return storageHealthRefresh;
  storageHealthRefresh=Promise.resolve().then(()=>projectStore.storageHealth()).then(health=>{globalThis.closedLoopStorageHealth=health;paintStorageHealth();}).catch(()=>{globalThis.closedLoopStorageHealth=null;paintStorageHealth(true);}).finally(()=>{storageHealthRefresh=null;});
  return storageHealthRefresh;
}
function stageLocked(n){return engine.stageEntryState(current,n).reason||'';}
async function persistNewProject(project,{initialMobileAcceptanceSession=null}={}){const saved=await withStorageActivity('Creating project',()=>projectStore.writeProject(project,{expectedProjectRevision:0,incrementRevision:false,createOnly:true,...(initialMobileAcceptanceSession?{initialMobileAcceptanceSession}:{})}));projects=[saved,...projects];return saved;}
async function persistReplacement(next,{expectedProjectRevision=null,mutationConfirmation=null,acceptance=null,operational=false,pendingArtifacts=null,nativeProductResults=null,viewRetainedByWrite=false,recalculated=false}={}){
 const jobId=String(next?.job?.JOB_ID||''),selectedOwner=String(current?.job?.JOB_ID||'')===jobId,expectedStateSha256=next.projectSha256||(selectedOwner?current.projectSha256:null);
 const source=selectedOwner?current:projects.find(project=>project.job?.JOB_ID===jobId);
 if(expectedProjectRevision===null)expectedProjectRevision=Number(source?.revision??next.revision??0);
 // Canonical writes are confirmed by the store transaction itself, against its
 // own current row; its refusal (error.impact) opens the same review below.
 // Operational writes have no store-side confirmation, so they keep this one.
 // A candidate its caller has just recalculated is its own derived graph.
 const impact=nativeProductResults||acceptance||!operational?null:projectStore.mutationImpact?.(source,next,recalculated?next:null);
 if(impact?.requiresConfirmation&&mutationConfirmation?.confirmationKey!==impact.confirmationKey){await showReplacementReview({impact,next,expectedProjectRevision,acceptance});throw Object.assign(new Error('Review this change before saving.'),{code:'MUTATION_REVIEW_SHOWN'});}
 let committed,committedView,nativeCommandDispatched=false;
 try{
  // A caller whose write retains the selected view unchanged as this commit's
  // History view does not save that view separately at the prior revision.
  await captureCurrentView(viewRetainedByWrite&&selectedOwner&&!acceptance&&!nativeProductResults?{retainedByWrite:true}:undefined);
  committedView=String(current?.job?.JOB_ID||'')===jobId?{...captureView(),pendingMutation:null}:undefined;
  if(committedView&&acceptance?.stage){const continuation=acceptedContinuation(next,acceptance);rebaseAcceptedLaneSelection(acceptance.stage,continuation,committedView.operationSelection,committedView.runSelection);committedView=acceptedProposalHistoryView(next,committedView,acceptance);}
  committed=await withStorageActivity('Saving project · '+jobId,()=>{if(nativeProductResults){nativeCommandDispatched=true;return projectStore.commitNativeProductResults({jobId,stage:nativeProductResults.stage,results:nativeProductResults.results,expectedProjectRevision,expectedStateSha256,historyView:committedView});}return projectStore.replaceProject(next,{expectedProjectRevision,expectedStateSha256,operational,selectProject:false,historyView:committedView,mutationConfirmation,...(pendingArtifacts?{pendingArtifacts}:{})});});
 }
 catch(error){
  if((acceptance||!operational&&!nativeProductResults)&&error?.code==='MUTATION_CONFIRMATION_REQUIRED'&&error.impact){await showReplacementReview({impact:error.impact,next,expectedProjectRevision,acceptance});throw Object.assign(new Error('Review this change before saving.'),{code:'MUTATION_REVIEW_SHOWN'});}
  if(nativeProductResults)error.nativeProductCommandAttempted=nativeCommandDispatched;
  // Keep the compare-and-swap guard. Discard this candidate and refresh the
  // selected project so a retry can recompute from current canonical state.
  if(error?.code==='STALE_PROJECT_REVISION'&&String(current?.job?.JOB_ID||'')===jobId){
   const selectedAtConflict=current,latest=await projectStore.readProject(jobId);
   if(latest&&current===selectedAtConflict){latest.activeView=current.activeView;latest.activeStage=current.activeStage;projects=projects.map(p=>String(p.job?.JOB_ID||'')===jobId?latest:p);current=latest;render();}
  }
  throw error;
 }
 const projectChangeSaved=!source||Number(committed.revision)!==Number(source.revision)||committed.projectSha256!==source.projectSha256;
 projects=projects.map(p=>p.job?.JOB_ID===committed.job?.JOB_ID?committed:p);if(!projects.some(p=>p.job?.JOB_ID===committed.job?.JOB_ID))projects.unshift(committed);
 if(typeof operatorActionInFlight!=='undefined'&&operatorActionInFlight?.jobId===jobId&&projectChangeSaved)operatorActionInFlight.confirmedCommit={jobId,revision:Number(committed.revision),projectSha256:committed.projectSha256};
 if(String(current?.job?.JOB_ID||'')===jobId){committed.activeView=current.activeView;committed.activeStage=current.activeStage;current=committed;if(acceptance?.stage)rebaseAcceptedLaneSelection(acceptance.stage,acceptedContinuation(current,acceptance),operationSelection,runSelection);}unloadInactiveProjects();if(mobileSessionCurrent())try{await saveAcceptanceSession();}catch(error){acceptanceSession.receiptPersistenceError=String(error.message||error);}
 if(String(current?.job?.JOB_ID||'')===jobId)try{await recordCommittedBoundary({project:committed,view:committedView,acceptance});}catch(error){
  // The store returned successfully. A later History refresh cannot convert a
  // committed change into a storage failure; a no-op cannot claim a save.
  const message=!projectChangeSaved?'Project contents are unchanged. History recovery could not refresh after the operation. Reload the application to inspect the current project and History.':acceptance?'Response accepted and saved. History recovery could not refresh after the commit. Reload the application to refresh History; the accepted work remains committed.':'Project save completed. History recovery could not refresh afterward. Reload the application to refresh History and inspect the saved project.';
  globalThis.__closedLoopPostCommitRecoveryWarning={message,diagnostic:String(error?.message||error||'History recovery bookkeeping failed.')};
  if(!acceptance)showPostCommitRecoveryWarning();
 }
 return committed;
}
function showPostCommitRecoveryWarning(){
 const recoveryWarning=globalThis.__closedLoopPostCommitRecoveryWarning;if(!recoveryWarning)return;
 delete globalThis.__closedLoopPostCommitRecoveryWarning;
 try{
  const report=$('#operation-error')||$('.next-action-panel > .notice')||$('#screen .notice')||$('#screen .section-intro');
  if(!report){const live=$('#app-live-status');if(live)live.textContent=recoveryWarning.message;return;}
  report.hidden=false;report.textContent=recoveryWarning.message;report.classList?.remove?.('danger');report.classList?.add?.('notice','warn');report.setAttribute?.('tabindex','-1');report.scrollIntoView?.({block:'nearest'});addNoticeDismiss(report);
 }catch{
  // A broken notice widget cannot retroactively fail a durable commit.
  try{const live=document.querySelector('#app-live-status');if(live)live.textContent=recoveryWarning.message;}catch{}
 }
}
async function save(){try{await persistReplacement(current);announce('saved');return true;}catch(error){console.error(error);announce('storage failed');reportActionFailure(error);return false;}}
function blankStage(n){const d=core.STAGES[n-1];return {number:n,status:'NOT STARTED',draftRecord:core.stageTemplate(d),responseDraft:'',authorizedFiles:[],acceptedData:{},humanData:{},acceptedResponseIds:[],gate:{reasons:[]},revisions:[]};}
function ensureState(p){p=p&&typeof p==='object'?p:core.createBlankState();p.schema=core.SCHEMA;p.stages=p.stages&&typeof p.stages==='object'?p.stages:{};for(let n=1;n<=30;n++){const s=p.stages[n]||p.stages[String(n)]||blankStage(n);p.stages[n]={...blankStage(n),...s,number:n,authorizedFiles:safe(s.authorizedFiles),acceptedData:s.acceptedData&&typeof s.acceptedData==='object'?s.acceptedData:{},humanData:s.humanData&&typeof s.humanData==='object'?s.humanData:{},acceptedResponseIds:safe(s.acceptedResponseIds),revisions:safe(s.revisions)};}p.activeView=views.includes(p.activeView)?p.activeView:'Overview';p.activeStage=Math.max(1,Math.min(30,Number(p.activeStage||String(p.job?.CURRENT_STAGE||'').match(/\d+/)?.[0]||1)));p.release={gateState:'',auditedDraft:[],releaseDraft:[],comparisons:[],authorization:'NOT AUTHORIZED',authorizedArtifactIds:[],...(p.release||{})};engine.ensureShape(p);engine.recalculate(p);return p;}
function importSeed(raw){if(![core.SCHEMA,'human-project/30'].includes(raw?.schema))throw new Error('Bundled project must use a supported 30-stage project schema.');if(raw.stages)return ensureState(raw.schema===core.SCHEMA?raw:core.migrateState(raw));const legacyPointer=value=>value==null||['','NONE','NOT APPLICABLE'].includes(value)?null:value;const p=core.createBlankState(raw.jobId||'JOB-UNKNOWN');p.isRetainedTestProject=true;p.retainedSpecRevision=raw.specRevision||'';Object.assign(p.job,{JOB_ID:raw.jobId,JOB_TITLE:raw.title,JOB_OWNER:raw.jobOwner||'',DATE_OPENED:raw.dateOpened||'',EXACT_USER_OBJECTIVE_VERBATIM:raw.userJobInput?.objective||'',EXACT_DELIVERABLE_REQUESTED:raw.userJobInput?.deliverable||'',SUPPLIED_MATERIALS_INVENTORY:JSON.stringify(raw.suppliedMaterials||[],null,2),REQUIRED_OUTPUT_FORMAT:raw.userJobInput?.requiredOutputFormat||'',DEADLINE_OR_TEMPORAL_SCOPE:raw.userJobInput?.deadlineOrTemporalScope||'',DESIRED_SOURCE_COUNT:raw.userJobInput?.desiredSourceCount??null,KNOWN_AUTHORITATIVE_SOURCES:raw.userJobInput?.knownAuthorities||'',AVAILABLE_TOOLS:raw.userJobInput?.availableTools||'',PROHIBITED_ACTIONS:raw.userJobInput?.prohibitedActions||'',EXPLICIT_USER_REQUIREMENTS:(raw.userJobInput?.explicitRequirements||[]).join('\n'),ASSUMPTIONS:JSON.stringify(raw.assumptions||[],null,2),UNKNOWN_INFORMATION:JSON.stringify(raw.unknowns||[],null,2),CURRENT_ITERATION:legacyPointer(raw.currentIteration),CURRENT_STAGE:`STAGE ${String(raw.currentStage||1).padStart(2,'0')}`,CURRENT_STATE:raw.currentState||'NOT STARTED',CURRENT_INPUT_VERSION:raw.currentVersions?.input||'INPUT-v001',CURRENT_SOURCE_SET_VERSION:legacyPointer(raw.currentVersions?.sources),CURRENT_REQUIREMENTS_VERSION:legacyPointer(raw.currentVersions?.requirements),CURRENT_TEST_SUITE_VERSION:legacyPointer(raw.currentVersions?.tests),CURRENT_INSTRUCTION_VERSION:legacyPointer(raw.currentVersions?.instruction),CURRENT_BASELINE_ID:legacyPointer(raw.baseline?.baselineId),CURRENT_PRODUCT_ID:legacyPointer(raw.product?.productId),CURRENT_BLOCKERS:safe(raw.blockers).some(x=>String(x.status||x.CURRENT_STATUS||x.currentStatus).toUpperCase()==='OPEN')?'OPEN':'NONE',NEXT_REQUIRED_ACTION:raw.nextRequiredAction||'',LATEST_EVIDENCE_REFERENCE:raw.latestEvidenceReference||''});
 const map={sources:'sourceInventory',sourceConflicts:'sourceConflicts',research:'research',candidateRequirements:'candidateRequirements',requirements:'requirements',tests:'tests',failureTests:'mutations',instructions:'productionInstructions',preflightRecords:'preflightRecords',generatedPrompts:'generatedPrompts',generatedOutputs:'generatedOutputs',outputReceipts:'outputReceipts',freshContexts:'freshContexts',candidateFreezes:'candidateFreezes',iterations:'iterations',runs:'runRecords',verification:'verificationRecords',comparisons:'comparisons',defects:'defects',rootCauses:'rootCauses',regressions:'regressions',changes:'changes',blockers:'blockers',baselines:'baselines',products:'products',deterministicResults:'deterministicResults',meaningResults:'meaningResults',adversarialResults:'adversarialResults',representationInspections:'representationInspections',processAudits:'processAudits',productAudits:'productAudits',releaseRecords:'releaseRecords',artifactIdentities:'artifactIdentities',evidenceChains:'evidenceChains',newJobResets:'newJobResets',artifacts:'artifacts',reviews:'reviews'};
 p.projectData.userEntered=clone(raw.userJobInput||{});for(const [to,from] of Object.entries(map))p.projectData[to]=safe(raw[from]);p.projectData.permanentRegistry=clone(raw.permanentRegistry||{});projectStore.archiveMigrationPayload(p,{kind:'ORIGINAL_IMPORT_PAYLOAD',payload:clone(raw)});for(let n=1;n<=30;n++){const r=raw.stageRecords?.[String(n)]||raw.stageStates?.[String(n)]||{},s=p.stages[n];Object.assign(s,{status:r.status||'NOT STARTED',decision:r.decision||'',decisionEvidence:r.decisionEvidence||r.evidence||'',nextStage:r.nextStage||'',decidedBy:r.decidedBy||'',dateTime:r.dateTime||'',draftRecord:stageRecordText(r.record??r.evidenceRecord,s.draftRecord),responseDraft:stageOutputText(r.output??safe(raw.generatedOutputs).find(x=>Number(x.stage)===n)?.output)});if(r.status==='COMPLETE'||Object.keys(r).some(k=>k!=='status'))projectStore.archiveMigrationPayload(p,{kind:'LEGACY_STAGE_RECORD',stage:n,payload:clone(r)});}
 // Specification 13: legacy completion/output claims are historical evidence,
 // never current semantic intake, accepted responses, or human confirmation.
 // Use the shared profile migration owner to keep this import non-gating.
 for(const name of schema.AGENT_JOB_FIELDS)delete p.job[name];
 delete p.job.CONTRACT_PROFILE_ID;
 p.activeStage=1;p.activeView='Overview';
 return ensureState(schema.migrateProjectToCurrent(p));}

function normalize(p){if(p?.stages){const currentSchema=p.schema===core.PROJECT_SCHEMA&&p.workflow===core.WORKFLOW_ID&&Number(p.stageCount)===core.STAGE_COUNT,legacyNested=Boolean(p.projectData?.fullProject&&Object.keys(p.projectData.fullProject).length),legacyStageRecords=Boolean(p.projectData?.stageRecords&&Object.keys(p.projectData.stageRecords).length);return ensureState(currentSchema&&!legacyNested&&!legacyStageRecords?p:core.migrateState(p));}return importSeed(p);}
function validateImport(raw){if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('The selected file is not a project object.');if(raw.schema&&![core.SCHEMA,'human-project/30'].includes(raw.schema))throw new Error(`Unsupported project schema: ${raw.schema}`);const count=raw.stages?Object.keys(raw.stages).length:raw.stageRecords?Object.keys(raw.stageRecords).length:raw.stageStates?Object.keys(raw.stageStates).length:0;if(count!==30)throw new Error('A project must contain exactly 30 stage records.');const id=raw.job?.JOB_ID||raw.jobId;if(!String(id||'').trim())throw new Error('JOB_ID is required.');return raw;}
function header(){const progress=engine.workflowProgressState(current),done=progress.completedStageCount,resolved=progress.resolvedHistoricalStages.length,selectable=projects.filter(project=>!projectIsArchived(project));if(!selectable.includes(current)&&current)selectable.unshift(current);$('#current-project-summary').textContent=projectDisplayName(current);$('#current-project-summary').dataset.projectId=current.job.JOB_ID;$('#progress-label').textContent=`${done}/30 complete${resolved?`; ${resolved} historical stage resolved by correction`:''}${progress.workflowComplete?'; workflow complete':''}`;$('#progress-bar').style.width=`${progress.accountedStageCount/progress.stageCount*100}%`;$('#project-picker').innerHTML=selectable.map(p=>{const i=projects.indexOf(p);return `<option value="${i}"${p===current?' selected':''}>${esc(projectDisplayName(p))}</option>`;}).join('');$('#view-tabs').innerHTML=views.map(v=>`<button data-view="${v}" role="tab" aria-selected="${current.activeView===v}">${v}</button>`).join('');}
function stageList(stages=core.STAGES){return `<div class="workflow-list">${stages.map(d=>{const s=current.stages[d.number];return `<button class="workflow-button" data-stage="${d.number}"><div class="stage-card${current.activeStage===d.number?' current':''}"><div class="stage-head"><span class="stage-number">${String(d.number).padStart(2,'0')}</span><div><div class="stage-name">${esc(stageDisplayTitle(d))}</div><div class="stage-meta">${esc(d.result)}</div></div><span class="status ${statusClass(stageStatusText(d.number))}">${esc(stageStatusText(d.number))}</span></div></div></button>`;}).join('')}</div>`;}
// A project that took the legacy path (markLegacyNonGating) keeps that marker for life; it is shown, never changed here.
function legacyFormatNoticeMarkup(){return current?.projectData?.contractProfileMigration?.status==='LEGACY_NON_GATING'?'<div class="notice legacy-format-notice">This project was converted from an earlier format. Records from before the conversion are kept as history and do not count toward any stage. Work accepted from now on follows the current rules.</div>':'';}
function overview(){const currentStage=canonicalCurrentStage(),progress=engine.workflowProgressState(current),done=progress.completedStageCount,blockers=engine.openBlockers(current).length,reliability=engine.operationalMetrics(current),measured=reliability.materiallyIndependentAcceptedOperations>0,reliabilityMarkup=measured?`<div class=\"panel\"><h2 class=\"section-title\">Observed reliability — this project only</h2><p class=\"section-intro\">Operational measurement is reported separately from deterministic conformance. Browser-local project history is not a population-wide reliability claim.</p><div class=\"stage-action-strip\"><span>Materially independent accepted operations: <strong>${reliability.materiallyIndependentAcceptedOperations}</strong></span><span>Observed silent failures: <strong>${reliability.observedSilentFailures??'UNKNOWN'}</strong></span><span>Artifact identity mismatches: <strong>${reliability.artifactIdentityMismatches}</strong></span><span>Regression recurrences: <strong>${reliability.regressionRecurrences}</strong></span></div>${reliability.zeroFailure95PercentUpperBound!==null?`<div class=\"notice\">Zero silent failures observed across ${reliability.materiallyIndependentAcceptedOperations} materially independent accepted operations. Approximate 95% upper bound: ${(reliability.zeroFailure95PercentUpperBound*100).toFixed(2)}%. This is an observed project-local bound, not a guarantee.</div>`:''}</div>`:'',defectTimingRows=[['Defects caught before baseline',reliability.defectsBeforeBaselineMetric],['Defects found after baseline',reliability.defectsAfterBaselineMetric],['Defects found during final verification',reliability.defectsDuringFinalVerificationMetric]],defectTimingReference=reliability.defectsBeforeBaselineMetric,defectTimingMarkup=`<div class=\"panel\"><h2 class=\"section-title\">Defect timing — this project only</h2><p class=\"section-intro\">Counts are attributed only from committed accepted changes relative to the earliest baseline freeze of this project${defectTimingReference&&defectTimingReference.referenceBaselineId?` (reference baseline ${esc(defectTimingReference.referenceBaselineId)}, freeze event #${defectTimingReference.referenceBaselineSequence}, ${defectTimingReference.baselineFreezeEventCount} freeze event${defectTimingReference.baselineFreezeEventCount===1?'':'s'})`:' (no baseline freeze event yet)'}. Final verification counts defects named by Stage 22–25 result records (window pending independent review). Discovery attributions later invalidated by upstream or authority changes are retained and flagged${defectTimingReference&&Array.isArray(defectTimingReference.invalidatedAttributionIds)&&defectTimingReference.invalidatedAttributionIds.length?` (${defectTimingReference.invalidatedAttributionIds.length} retained after invalidation)`:''}, not discarded. UNKNOWN means attribution, baseline provenance or linkage is unresolved or conflicting. This is separate from the observed silent-failure proxy above.</p><div class=\"stage-action-strip\">${defectTimingRows.map(([label,metric])=>`<span>${label}: <strong>${metric&&metric.disposition==='SATISFIED'&&Number.isInteger(metric.value)?metric.value:'UNKNOWN'}</strong></span>`).join('')}</div></div>`;const releaseReversal=reliability.releaseReversalsMetric,releaseReversalMarkup=`<div class="panel"><h2 class="section-title">Release reversals — this project only</h2><p class="section-intro">A reversal is an ACCEPTED release determination for a product that a later REJECTED or BLOCKED determination for the same product withdraws, ordered by the recorded determination events; counted once per approval, including before final delivery. Repeated non-allowing determinations without a new approval are not reversals; superseded determinations are retained. UNKNOWN means determination order, product linkage or determination vocabulary is unresolved.</p><div class="stage-action-strip"><span>Release reversals: <strong>${releaseReversal&&releaseReversal.disposition==='SATISFIED'&&Number.isInteger(releaseReversal.value)?releaseReversal.value:'UNKNOWN'}</strong></span><span>Release determinations: <strong>${releaseReversal?releaseReversal.denominator:0}</strong></span><span>Products: <strong>${releaseReversal?releaseReversal.productIds.length:0}</strong></span></div></div>`;const integrityRows=[['Blocked capabilities',reliability.blockedCapabilitiesMetric],['Evidence-insufficiency failures',reliability.evidenceInsufficiencyFailuresMetric],['Independence violations',reliability.independenceViolationsMetric]],integrityMarkup=`<div class="panel"><h2 class="section-title">Capability, evidence and independence — this project only</h2><p class="section-intro">Blocked capabilities are retained test definitions whose execution capability is UNAVAILABLE. Evidence-insufficiency failures are retained result records the evidence evaluator rejects. Independence violations are runs named by a VIOLATED context-independence evaluation of their iteration. UNKNOWN means a definition lacks its execution mode or capability identity, a run lacks iteration linkage, or independence is not yet established.</p><div class="stage-action-strip">${integrityRows.map(([label,metric])=>`<span>${label}: <strong>${metric&&metric.disposition==='SATISFIED'&&Number.isInteger(metric.value)?metric.value:'UNKNOWN'}</strong></span>`).join('')}</div></div>`;return `<div class="hero project-hero"><div class="hero-top"><div><h2>${esc(current.job.JOB_TITLE)}</h2><p>Current project</p></div><span class="status ${statusClass(current.job.CURRENT_STATE)}">${esc(label(String(current.job.CURRENT_STATE||'').toLowerCase()))}</span></div><div class="facts overview-counts"><div class="fact"><strong>${done}/30</strong><span>Completed${progress.resolvedHistoricalStages.length?`; ${progress.resolvedHistoricalStages.length} historical stage resolved by correction`:''}${progress.workflowComplete?'; workflow complete':''}</span></div><div class="fact"><strong>${String(currentStage).padStart(2,'0')}</strong><span>Current stage</span></div><div class="fact"><strong>${safe(current.projectData.generatedPrompts).length}</strong><span>Instructions</span></div><div class="fact"><strong>${safe(current.projectData.generatedOutputs).length}</strong><span>Outputs</span></div></div></div>${legacyFormatNoticeMarkup()}${nextActionMarkup(true)}${blockers?`<div class="notice warn">${blockers} open mandatory blocker${blockers===1?'':'s'} affect progression.</div>`:''}${reliabilityMarkup}${defectTimingMarkup}${releaseReversalMarkup}${integrityMarkup}<div class="panel completed-work-panel"><h2 class="section-title">Completed work</h2>${stageList(core.STAGES.filter(d=>current.stages[d.number].status==='COMPLETE'))}</div>`;}
const jobFields=[['JOB_TITLE','Project title','input'],['JOB_OWNER','Project owner','input'],['EXACT_USER_OBJECTIVE_VERBATIM','Verbatim job request','textarea'],['SUPPLIED_MATERIALS_INVENTORY','Supplied materials / files','textarea'],['REQUIRED_OUTPUT_FORMAT','Output format (optional)','input'],['DEADLINE_OR_TEMPORAL_SCOPE','Temporal scope','input'],['DESIRED_SOURCE_COUNT','Desired / suggested source count (optional)','number'],['KNOWN_AUTHORITATIVE_SOURCES','Known authority supplied by user','textarea'],['AVAILABLE_TOOLS','Allowed / required tools','textarea'],['PROHIBITED_ACTIONS','Prohibited actions','textarea'],['EXPLICIT_USER_REQUIREMENTS','Explicit user requirements','textarea']];
function projectViewBase(){const derived=['JOB_ID','DATE_OPENED','CURRENT_ITERATION','CURRENT_STAGE','CURRENT_STATE','CURRENT_INPUT_VERSION','CURRENT_SOURCE_SET_VERSION','CURRENT_REQUIREMENTS_VERSION','CURRENT_TEST_SUITE_VERSION','CURRENT_INSTRUCTION_VERSION','CURRENT_BASELINE_ID','CURRENT_PRODUCT_ID','CURRENT_BLOCKERS','NEXT_REQUIRED_ACTION','LATEST_EVIDENCE_REFERENCE'];return `<div class="panel"><h2 class="section-title">Project information</h2><p class="section-intro">Enter only genuine human-owned User Job Input. The source count is a search target, not a quota. Project-relevant information is supplied once and then reused from canonical project state; do not re-enter data already captured. This static application does not itself access external repositories, websites, or accounts. The application derives workflow identity, versions, status, counts, and next action.</p><div class="grid-2">${jobFields.map(([k,l,t])=>`<div class="field${t==='textarea'?' full':''}"><label for="job-${k}">${l}</label>${t==='textarea'?`<textarea id="job-${k}" data-job="${k}">${esc(current.job[k]||'')}</textarea>`:`<input id="job-${k}" data-job="${k}" type="${t==='number'?'number':'text'}"${t==='number'?' min="0" step="1" inputmode="numeric" placeholder="Leave blank if unknown"':''} value="${esc(current.job[k]??'')}">`}${k==='REQUIRED_OUTPUT_FORMAT'?'<span class="help">You do not need to know the final file format in advance. A specification substitute requires human confirmation.</span>':t==='number'?'<span class="help">Whole number only. Leave blank if unknown or no preference.</span>':''}</div>`).join('')}</div><div class="button-row"><button class="primary" id="save-job">Save User Job Input</button></div></div><div class="panel"><h2 class="section-title">Application-derived job control</h2>${details('Current derived values',Object.fromEntries(derived.map(k=>[k,current.job[k]])),true)}</div>${Object.keys(current.projectData.userEntered||{}).length?`<div class="panel"><h2 class="section-title">Original project input</h2>${details('User-entered data',current.projectData.userEntered,true)}</div>`:''}`;}
function stagePlanItems(stage=current.activeStage,operation=selectedOperation(stage)){return engine.stageTestExecutionPlan(current,{stage,operation}).items;}
function nativeStage22Tests(){return nativeProductTests(22);}
// Retained only in this page session; an uncertain storage outcome is never replayed.
const pendingNativeProductCommands=new Map();
function nativeProductTests(stage=Number(current?.activeStage)){const owner=schema.NATIVE_PRODUCT_RESULT_CONTRACTS[stage];if(!owner||Number(current?.activeStage)!==stage)return [];const productId=String(current.job?.CURRENT_PRODUCT_ID||''),existing=new Set(engine.records(current,owner.collection).filter(r=>engine.isActiveRecord(r)&&(r.source!=='APPLICATION_TEST_RUNTIME'||engine.applicationNativeResultCurrent(current,owner.collection,r))).map(r=>String(engine.recordValue(r,'TEST_ID')||r.relationships?.TEST_ID||'')));return stagePlanItems(stage,owner.operation).filter(item=>item.executionMode==='APPLICATION_DETERMINISTIC'&&item.executableNow&&!existing.has(item.testId)&&engine.records(current,'tests').some(t=>engine.recordId(t,'tests')===item.testId&&globalThis.closedLoopTestRuntime?.supports(t))&&productId);}
function resolveNativeBinding(test,bindingName,binding,project=current){return engine.resolveNativeTestBinding(test,bindingName,binding,project);}
async function nativeTestInputs(test,project){
  project=engine.stageContext(project,Number(project.activeStage));
  const runtime=globalThis.closedLoopTestRuntime;if(!runtime)throw new Error('The application Test IR runtime is unavailable.');
  const bindings=engine.recordValue(test,'EXECUTABLE_INPUT_BINDINGS')||{},artifactPayload={},canonicalPayload={},identities=[],files=new Map(),resolved=[];let totalInputBytes=0;
  for(const [bindingName,binding] of Object.entries(bindings)){
    const input=engine.resolveTestInputBinding(project,test,bindingName,binding);
    if(input.kind==='CANONICAL_VALUE'){canonicalPayload[bindingName]={canonicalKey:input.canonicalKey,value:clone(input.value),valueSha256:input.valueSha256};continue;}
    const canonical=input.artifact,artifactId=engine.recordId(canonical,'artifacts');resolved.push({bindingName,artifactId,canonical});
    if(files.has(artifactId))continue;
    const row=await projectStore.getArtifact(artifactId),expectedSize=Number(engine.recordValue(canonical,'BYTE_SIZE'));
    if(!row||String(row.jobId)!==String(project.job.JOB_ID))throw new Error(`Stored bytes are missing for ${artifactId} in project ${project.job.JOB_ID}.`);
    if(!Number.isSafeInteger(expectedSize)||expectedSize<0||row.blob.size!==expectedSize)throw new Error(`Stored bytes for ${artifactId} no longer match canonical identity.`);
    totalInputBytes+=row.blob.size;if(totalInputBytes>runtime.LIMITS.maxTotalInputBytes)throw new Error(`Native test input exceeds the registered ${runtime.LIMITS.maxTotalInputBytes}-byte input limit.`);
    files.set(artifactId,{row,canonical});
  }
  // All known sizes are checked before any complete file is materialized.
  for(const [artifactId,file] of files){const actualSha=await globalThis.closedLoopHash.sha256Bytes(file.row.blob),expectedSha=String(engine.recordValue(file.canonical,'SHA256')||'');if(actualSha!==expectedSha)throw new Error(`Stored bytes for ${artifactId} no longer match canonical identity.`);file.sha256=actualSha;file.bytes=new Uint8Array(await file.row.blob.arrayBuffer());}
  for(const {bindingName,artifactId,canonical} of resolved){const file=files.get(artifactId),identity={artifactId,filename:String(engine.recordValue(canonical,'FILENAME')||file.row.filename),sha256:file.sha256,byteSize:file.bytes.byteLength};artifactPayload[bindingName]={...identity,bytes:file.bytes};identities.push(identity);}
  return {artifactPayload,canonicalPayload,identities};
}
async function runNativeStage22Tests(){return runNativeProductTests(22);}
async function runNativeProductTests(stage=Number(current?.activeStage)){
  if(!schema.NATIVE_PRODUCT_RESULT_CONTRACTS[stage]||Number(current?.activeStage)!==stage)throw new Error('This stage has no current registered application-native product operation.');
  const items=nativeProductTests(stage);if(!items.length){announce('no pending automatic tests');return;}
  const next=clone(current),jobId=next.job.JOB_ID,expectedProjectRevision=Number(next.revision||0),productId=String(next.job.CURRENT_PRODUCT_ID||''),key=jobId+':'+stage,runtime=globalThis.closedLoopTestRuntime,identity=JSON.stringify({jobId,stage,expectedProjectRevision,projectSha256:next.projectSha256,productId,testIds:items.map(item=>item.testId)});
  let pending=pendingNativeProductCommands.get(key);
  try{
    if(pending?.outcome==='UNCONFIRMED')throw Object.assign(new Error('The previous native-result save could not be confirmed. Reload and verify the stored project before running or saving these tests again.'),{code:'STORAGE_OUTCOME_UNCONFIRMED'});
    if(!pending||pending.outcome==='STALE'||pending.identity!==identity||pending.runtime!==runtime){pending={identity,runtime,results:[],outcome:'UNCOMMITTED'};pendingNativeProductCommands.set(key,pending);}
    for(const item of items){
      if(pending.results.some(result=>result.testId===item.testId))continue;
      const test=engine.records(next,'tests').find(test=>engine.recordId(test,'tests')===item.testId),inputs=await nativeTestInputs(test,next),runtimeResult=await runtime.executeTest(test,inputs.artifactPayload,inputs.canonicalPayload,{transferInputBuffers:true});
      pending.results.push({testId:item.testId,runtimeResult,inputArtifacts:inputs.identities});
    }
    pending.outcome='SAVING';
    try{await persistReplacement(next,{expectedProjectRevision,nativeProductResults:{stage,results:pending.results}});}
    catch(error){pending.outcome=error.code==='STALE_PROJECT_REVISION'?'STALE':error.nativeProductCommandAttempted===false||error.existingProjectsUnchanged===true?'UNCOMMITTED':'UNCONFIRMED';throw error;}
    pendingNativeProductCommands.delete(key);
    const unresolved=pending.results.filter(item=>item.runtimeResult?.status!=='COMPLETE'||item.runtimeResult?.determination==='UNDETERMINED').length;
    announce(`automatic test results saved: ${pending.results.length}${unresolved?`; ${unresolved} inconclusive result${unresolved===1?'':'s'} remain unresolved`:''}`);
    if(current.job.JOB_ID===jobId){render();focusAfterAction($('#next-required-action'));}
  }catch(error){
    announce(pending?.outcome==='STALE'?'The project changed. Prior results were not saved. Review the current project and run its pending tests again.':pending?.outcome==='UNCOMMITTED'&&pending.results.length?'Automatic results remain in this tab. Correct the failure and retry while this tab stays open.':'automatic verification blocked');reportActionFailure(error);
  }
}
async function runNativeDeferredTest(){
 const stage=Number(current.activeStage),operation=selectedOperation(stage),next=clone(current),expectedProjectRevision=Number(current.revision||0);
 try{
  const item=engine.currentDeferredExecution(next,stage,operation);
  const test=engine.records(next,'tests').find(row=>engine.recordId(row,'tests')===item.testId),inputs=await nativeTestInputs(test,next);
  await engine.executeDeferredNative(next,{stage,operation,subjectId:item.subjectId,bindingSha256:item.bindingSha256,artifactPayload:inputs.artifactPayload,canonicalPayload:inputs.canonicalPayload});
  await persistReplacement(next,{expectedProjectRevision});announce('scheduled test result saved');render();focusAfterAction($('#next-required-action'));
  }catch(error){reportActionFailure(error);}
}
async function downloadExecutionPackage(){return exportStageFiles();}
function projectManagementMarkup(){
  const jobId=String(current?.job?.JOB_ID||'').trim();if(!jobId)return '';
  const archived=projects.filter(project=>projectIsArchived(project)),lastEvent=safe(current.projectData.history).at(-1),lastBackup=projectStorage.lastBackup?{at:projectStorage.lastBackup}:null;
  const properties={DISPLAY_NAME:projectDisplayName(current),JOB_ID:jobId,CURRENT_STAGE:current.job.CURRENT_STAGE,CURRENT_STATE:current.job.CURRENT_STATE,PROJECT_REVISION:current.revision,CURRENT_INPUT_VERSION:current.job.CURRENT_INPUT_VERSION,CURRENT_SOURCE_SET_VERSION:current.job.CURRENT_SOURCE_SET_VERSION,CURRENT_REQUIREMENTS_VERSION:current.job.CURRENT_REQUIREMENTS_VERSION,CURRENT_TEST_SUITE_VERSION:current.job.CURRENT_TEST_SUITE_VERSION,CURRENT_INSTRUCTION_VERSION:current.job.CURRENT_INSTRUCTION_VERSION,CURRENT_ITERATION:current.job.CURRENT_ITERATION,CURRENT_CANDIDATE_ID:current.job.CURRENT_CANDIDATE_ID||'NONE',CURRENT_BASELINE_ID:current.job.CURRENT_BASELINE_ID,CURRENT_PRODUCT_ID:current.job.CURRENT_PRODUCT_ID,CURRENT_BLOCKERS:current.job.CURRENT_BLOCKERS,LAST_CANONICAL_EVENT:lastEvent?.deviceTimestamp||lastEvent?.createdAt||'NONE',LAST_BACKUP_PACKAGE_GENERATED:lastBackup?.at||'NONE',EXTERNAL_BACKUP_COPY:'NOT CONFIRMED BY THE APPLICATION'};
  const archiveRows=archived.map(project=>`<div class="button-row project-archive-row"><span>${esc(projectDisplayName(project))} · ${esc(project.job.JOB_ID)}</span><button type="button" data-restore-project="${esc(project.job.JOB_ID)}">Restore</button></div>`).join('');
  const danger=`<details class="record-card" id="project-danger-zone"><summary>Danger zone<span>Hidden</span></summary><div class="record-body"><div class="notice danger"><strong>Remove this project.</strong><br>This removes the active project from the project list. Its saved versions and files remain available to restore in History.</div><div class="field"><label for="delete-project-confirmation">Type the exact JOB_ID to enable removal</label><input id="delete-project-confirmation" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="${esc(jobId)}" aria-describedby="delete-project-confirmation-help"><span class="help" id="delete-project-confirmation-help">Required: ${esc(jobId)}</span></div><div class="button-row"><button class="danger" id="delete-project" type="button" disabled>Remove project</button></div></div></details>`;
  return `<details class="record-card" id="project-management"><summary>Project management<span>Options</span></summary><div class="record-body"><p class="section-intro">Routine workflow stays separate from project lifecycle actions. Display-name and archive preferences are browser-local management metadata and do not rewrite controlled job identity or accepted evidence.</p><div class="grid-2"><div class="field"><label for="project-display-name">Display name</label><input id="project-display-name" value="${esc(projectDisplayName(current))}"><span class="help">Changes only the human-facing project label. JOB_ID and controlled substantive content remain unchanged.</span></div><div class="field"><label>Safe copy</label><div class="button-row"><button id="duplicate-project" type="button">Start from copy</button></div><span class="help">Copies your project input and its supplied files into a new project. Accepted results and progress stay with the original.</span></div></div><div class="button-row"><button class="primary" id="rename-project" type="button">Save display name</button><button id="backup-project" type="button">Create backup now</button><button id="archive-project" type="button">Archive project</button></div>${details('Project properties',properties)}<details class="record-card"><summary>Storage & integrity<span>${projectStorage.artifactCount} files</span></summary><div class="record-body"><div class="record-rows">${field('Stored artifact Blob count',projectStorage.artifactCount)}${field('Stored artifact bytes',projectStorage.byteSize)}${field('Last explicit byte verification',projectStorage.lastVerifiedAt||'Not run')}${field('Integrity status',projectStorage.integrity==='VERIFIED'?'INTEGRITY_CHECKED':projectStorage.integrity)}${storageHealthField('Browser storage persistence','persistent')}${storageHealthField('Browser storage usage','usage')}${storageHealthField('Browser storage quota','quota')}</div><div class="button-row"><button id="verify-stored-files" type="button">Verify stored files now</button></div>${projectStorage.mismatches.length?diagnosticList('Stored byte mismatch',projectStorage.mismatches,'danger'):'<div class="notice">Verification re-reads stored Blob bytes and recomputes SHA-256. INTEGRITY_CHECKED means local consistency and corruption detection; it does not authenticate the source or mark tests passed.</div>'}</div></details>${archived.length?`<details class="record-card"><summary>Archived projects<span>${archived.length}</span></summary><div class="record-body">${archiveRows}</div></details>`:''}${danger}</div></details>`;
}
function projectView(){return projectViewBase()+projectManagementMarkup()+'<details class="record-card"><summary>Device acceptance checks<span>Advanced</span></summary><div class="record-body">'+mobileAcceptanceMarkup(30)+'</div></details>';}
function humanStageMarkup(n,locked){if(n===1){if(current.isRetainedTestProject&&current.stages[1].status==='COMPLETE')return `${legacyFormatNoticeMarkup()}<div class="notice success">Stage 01 is preserved completed history for this retained project. No historical event has been fabricated or rewritten.</div>`;return `${legacyFormatNoticeMarkup()}<div class="panel"><h2 class="section-title">Human job intake</h2><p class="section-intro">Stage 01 is an intake conversation. Save any facts you already know here, then send the generated instruction and only the files listed for that instruction. Resolve the remaining human-only questions in normal chat using that generated instruction. Continue until those questions are answered or explicitly deferred, then return the final response.json file to this application. HUMAN_INPUT_REQUIRED in this app is only a fallback when a required answer remains unavailable or deferred, or interactive conversation was unavailable.</p><div class="button-row"><button data-view="Project">Open User Job Input</button></div></div>`;}/* Stages 10, 20 and 28 record their human decisions through their own registered controls (candidate freeze, baseline freeze, delivery intent). No gate reads the generic fields there, so the generic editor is not offered for them. */const fields=[10,20,28].includes(Number(n))?[]:schema.humanStageFields(n);if(!fields.length)return '';const data=current.stages[n].humanData||{};return `<div class="panel"><h2 class="section-title">Human-owned stage input</h2><div class="grid-2">${fields.map(name=>`<div class="field"><label for="human-stage-${n}-${esc(name)}">${esc(label(name))}</label><input id="human-stage-${n}-${esc(name)}" data-human-stage-field="${esc(name)}" value="${esc(data[name]||'')}"${locked?' disabled':''}></div>`).join('')}</div><div class="button-row"><button id="save-human-stage"${locked?' disabled':''}>Save human decision/input</button></div></div>`;}
function humanAnswerControl(q){const id=esc(q.requestId),values=safe(q.allowedValues);switch(q.answerType){case 'TEXT':return `<input id="human-answer-${id}" data-human-answer="${id}" type="text">`;case 'LONG_TEXT':return `<textarea id="human-answer-${id}" data-human-answer="${id}"></textarea>`;case 'BOOLEAN':return `<select id="human-answer-${id}" data-human-answer="${id}"><option value=""></option><option value="true">True</option><option value="false">False</option></select>`;case 'NUMBER':return `<input id="human-answer-${id}" data-human-answer="${id}" type="number" step="any">`;case 'CHOICE':return `<select id="human-answer-${id}" data-human-answer="${id}"><option value=""></option>${values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`;case 'MULTI_CHOICE':return `<select id="human-answer-${id}" data-human-answer="${id}" multiple>${values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`;case 'DATE':return `<input id="human-answer-${id}" data-human-answer="${id}" type="date">`;case 'FILE_REFERENCE':{const artifacts=engine.records(current,'artifacts');return `<select id="human-answer-${id}" data-human-answer="${id}"><option value=""></option>${artifacts.map(a=>`<option value="${esc(engine.recordId(a,'artifacts'))}">${esc(recordValue(a,'FILENAME')||engine.recordId(a,'artifacts'))}</option>`).join('')}</select>`;}default:return `<textarea id="human-answer-${id}" data-human-answer="${id}"></textarea>`;}}
function clarificationMarkup(n,locked){const items=engine.unresolvedHumanRequests(current,n),/* Optional questions are offered one question set at a time: the set of the required questions, otherwise the latest set. They are marked optional and never block. */openOptional=engine.openOptionalHumanRequests(current,n),questionSet=String((items[0]||openOptional.at(-1))?.promptId||''),optional=openOptional.filter(q=>String(q.promptId||'')===questionSet);if(!items.length&&!optional.length)return '';return `<div class="panel"><h2 class="section-title">${items.length?'Human clarification required':'Optional questions from the agent'}</h2><p class="section-intro">${items.length?`Answer only these human-authority questions. Answers are type-validated and versioned as User Job Input before a new controlling instruction for the same stage is saved.${optional.length?' A question marked optional may be left blank; a blank optional answer is not recorded.':''}`:'These questions are optional and block nothing. Leave them blank to continue; a blank answer is not recorded. If you answer one, the answer is versioned as User Job Input and a new controlling instruction for this stage is saved, so a new response for this stage is then needed.'}</p>${[...items,...optional].map(q=>`<div class="field"><label for="human-answer-${esc(q.requestId)}">${esc(q.question)}${q.blocking===false?' (optional)':''}</label><span class="help">${esc(q.whyRequired)}</span>${humanAnswerControl(q)}</div>`).join('')}<div class="button-row"><button class="primary" id="save-human-answers"${locked?' disabled':''}>Save human answers</button></div></div>`;}
function stageOperations(n){const operations=safe(schema.STAGE_CONTRACTS[n]?.operations),deferred=engine.deferredExecutionPlan(current,Number(n));return (operations.length?operations:['COMPLETE']).filter(operation=>!schema.deferredExecutionFamily(Number(n),operation)||deferred.pending.some(item=>item.operation===operation));}
function selectedOperation(n){const allowed=stageOperations(n),next=(Number(n)===canonicalCurrentStage()?currentNextAction():presentationAction(Number(n))).operation;return allowed.includes(operationSelection[n])?operationSelection[n]:allowed.includes(next)?next:allowed[0];}
function selectedOperationRegistration(n){
 const operation=selectedOperation(Number(n)),registration=schema.STAGE_OPERATION_REGISTRY?.[`${Number(n)}:${operation}`]||null;
 if(!registration?.deferredSubjectFamily)return registration;
 const item=engine.deferredExecutionPlan(current,Number(n),{operation}).pending[0];
 if(!item)return registration;
 // Preserve the registered executor. A blocked test has no usable handoff,
 // even if the same selection was executable before losing artifact custody.
 const selected=item.native?{...registration,executorClass:'APPLICATION',acceptsExternalResponse:false,responseTypes:[],acceptanceMode:'DIRECT_COMMAND'}:registration;
 return item.executableNow?selected:{...selected,executionBlock:item.reasons.join(' ')||'The scheduled target is unavailable.'};
}
function operationExecutorClass(n){return selectedOperationRegistration(n)?.executorClass||'APPLICATION';}
function externalAgentOperation(n){return operationExecutorClass(n)==='EXTERNAL_AGENT';}
function currentRunSlots(n){const context=engine.stageContext(current,n),iteration=String(context.job.CURRENT_ITERATION||'');return engine.records(context,'runs').filter(r=>(Number(r.stage)===n||String(recordValue(r,'ITERATION_ID')||'')===iteration)&&String(recordValue(r,'ITERATION_ID')||'')===iteration);}
function selectedRun(n){const runs=currentRunSlots(n),selected=runs.find(r=>engine.recordId(r,'runs')===runSelection[n]);return selected||runs.find(r=>String(r.completionState||r.status||recordValue(r,'EXECUTION_STATUS')||'').toUpperCase()!=='COMPLETED')||runs[0]||null;}
function reviewerOperation(n){const op=selectedOperation(Number(n));return [9,12,23,24].includes(Number(n))||((Number(n)===5&&op==='SEMANTIC_REVIEW')||(Number(n)===6&&op==='PROOF_REVIEW'))||([17,19].includes(Number(n))&&op==='VERIFY');}
function currentStage5AuthorContext(){return engine.records(current,'freshContexts').filter(r=>engine.isActiveRecord(r)&&Number(r.stage)===5&&!String(r.source||'').endsWith('_REVIEWER_CONTEXT')).at(-1)||null;}
function currentReviewerContext(n,runId=null){if([23,24].includes(Number(n))&&selectedOperation(Number(n))==='COMPLETE')return engine.currentFinalReviewContext(current,Number(n));if(selectedOperation(Number(n))==='VERIFY'&&schema.operationContract(Number(n),'VERIFY')?.scopeRequirements.includes('runId')){const run=runId?null:selectedRun(Number(n)),target=runId||(run?engine.recordId(run,'runs'):null);return target?engine.currentVerificationContext(current,Number(n),target):null;}const noRun=value=>['','NONE','NOT APPLICABLE','UNASSIGNED','PENDING'].includes(String(value??'').trim().toUpperCase());return engine.records(current,'freshContexts').filter(r=>engine.isActiveRecord(r)&&Number(r.stage)===Number(n)&&noRun(recordValue(r,'RUN_ID')||r.scope?.runId)&&!engine.contextRunBinding(r,null).known&&(![5,6].includes(Number(n))||String(r.source||'').endsWith('_REVIEWER_CONTEXT'))).at(-1)||null;}
function promptOptions(n){const operation=selectedOperation(n),options={operation},requirements=schema.operationContract(n,operation)?.scopeRequirements||[],requiresRun=requirements.includes('runId'),requiresContext=requirements.includes('contextId'),reviewer=reviewerOperation(n);if(Number(n)===5&&operation==='COMPLETE'){const context=currentStage5AuthorContext();if(context)options.authorContextId=engine.recordId(context,'freshContexts');}if((Number(n)===5&&operation==='SEMANTIC_REVIEW')||(Number(n)===6&&operation==='PROOF_REVIEW')){const context=currentReviewerContext(n);if(context)options.reviewerContextId=engine.recordId(context,'freshContexts');}if(requiresRun){const run=selectedRun(n);if(run){const runId=engine.recordId(run,'runs'),generatorContextId=String(recordValue(run,'CONTEXT_ID')||run.relationships?.CONTEXT_ID||run.scope?.contextId||''),scope={runId};if(reviewer&&requirements.includes('contextId')){const context=currentReviewerContext(n,runId);if(context)scope.contextId=engine.recordId(context,'freshContexts');}else if(generatorContextId)scope.contextId=generatorContextId;options.scope=scope;}}else if(requiresContext){const context=currentReviewerContext(n);if(context)options.scope={contextId:engine.recordId(context,'freshContexts')};}return globalThis.closedLoopPromptEngine.deferredDefinitionCorrectionContinuationState(current,Number(n),options).options;}
// A lane predicate passes one lane object for all of its items. The selected
// operation and scope are read on the first item that reaches each check, in
// the same order, and then reused; nothing a predicate reads changes meanwhile.
function operatorLaneMatches(item,n,{accepted=false,lane=null}={}){
  if(Number(item?.stage)!==Number(n)||item?.invalidatedBy)return false;
  const operation=String(item?.envelope?.operation||item?.operation||'COMPLETE');if(operation!==(lane?(Object.hasOwn(lane,'operation')?lane.operation:(lane.operation=selectedOperation(n))):selectedOperation(n)))return false;
  const actual=item?.envelope?.scope||item?.scope||{},selected=(lane?(Object.hasOwn(lane,'scope')?lane.scope:(lane.scope=promptOptions(n).scope)):promptOptions(n).scope)||{};
  if(selected.runId&&String(actual.runId||'')!==String(selected.runId))return false;
  try{engine.assertOperationScope(current,n,operation,actual,{requireReserved:!accepted});return true;}catch{return false;}
}
function validationLaneRecord(validation){return safe(current.projectData.generatedPrompts).find(x=>(x.instructionId||x.promptId)===validation?.promptId)||validation;}
// Within a single synchronous screen build each stage shares one lane, and each lane
// predicate's result, under string keys of the presentation scope.
function acceptedLaneChanges(n){const actions=typeof presentationActions!=='undefined'&&presentationActions,key='operatorLane:'+typeof n+':'+n,lane=actions?actions.get(key)||actions.set(key,{}).get(key):{};if(!Object.hasOwn(lane,'acceptedLaneChanges'))lane.acceptedLaneChanges=engine.acceptedChanges(current,n).filter(x=>operatorLaneMatches(x,n,{accepted:true,lane}));return actions?lane.acceptedLaneChanges.slice():lane.acceptedLaneChanges;}
function promptMatches(record,n,options,requireCurrentRevision=true){if((record.historyActivationId||null)!==(current.historyActivationId||null)||Number(record.stage)!==Number(n)||record.invalidatedBy||(requireCurrentRevision&&Number(record.scope?.projectRevision)!==Number(current.revision||0))||record.operation!==options.operation||globalThis.closedLoopHash.sha256Value(record.contextManifest?.deferredDefinitionCorrectionTarget||null)!==globalThis.closedLoopHash.sha256Value(options.deferredDefinitionCorrectionTarget||null))return false;for(const [key,value] of Object.entries(options.scope||{}))if(String(record.scope?.[key]??'')!==String(value??''))return false;return true;}
function currentPromptEngineVersion(stage,operation){const prompts=globalThis.closedLoopPromptEngine;return prompts?.versionFor?.(stage,operation)||prompts?.version||null;}
function promptVersionCurrent(record){return Boolean(record)&&record.promptEngineVersion===currentPromptEngineVersion(record.stage,record.operation);}
function proposalVersionCurrent(proposal){return Boolean(proposal)&&proposal.preconditions?.promptEngineVersion===currentPromptEngineVersion(proposal.stage,proposal.envelope?.operation||proposal.operation);}
function currentPromptRecord(n){const options=promptOptions(n);if(globalThis.closedLoopPromptEngine.deferredDefinitionCorrectionContinuationState(current,Number(n),{operation:options.operation}).blocked)return null;return safe(current.projectData.generatedPrompts).filter(record=>{
 if(!promptMatches(record,n,options,true)||!promptVersionCurrent(record))return false;
 if(record.operation==='VERIFY'&&schema.operationContract(Number(n),'VERIFY')?.scopeRequirements.includes('runId')&&!engine.currentVerificationContext(current,Number(n),record.scope?.runId,record.scope?.contextId))return false;
 if([23,24].includes(Number(n))&&record.operation==='COMPLETE'&&!engine.currentFinalReviewContext(current,Number(n),record.scope?.contextId))return false;
 if(record.contextManifest?.comparisonMaterialityBinding&&!engine.comparisonMaterialityBindingCurrent(current,record.contextManifest.comparisonMaterialityBinding))return false;
 if(globalThis.closedLoopWorkflowSchema.SEMANTIC_STAGE_OPERATIONS[Number(n)]?.reviewOperations.includes(record.operation)){const reviewerId=record.contextManifest?.semanticReviewBinding?.reviewerContextId,context=reviewerId?engine.records(current,'freshContexts').find(row=>engine.recordId(row,'freshContexts')===reviewerId):null;if(context&&engine.contextRunBinding(context,null).known)return false;}
 const currentContractSha=globalThis.closedLoopHash.sha256Value(globalThis.closedLoopPromptEngine.responseContractDescriptor(Number(n),options.operation,{comparisonMaterialityBinding:record.contextManifest?.comparisonMaterialityBinding||null}));
 if(record.contractSha256!==currentContractSha||!globalThis.closedLoopPromptEngine.promptTransportBinding(current,n,record.operation,record.instructionId||record.promptId,record.scope))return false;
 // Reserved outputs are not accepted current inputs. Resolve every scope role
 // through the same policy that validates the eventual response.
 try{engine.assertOperationScope(current,n,record.operation,record.scope);return true;}catch{return false;}
}).at(-1)||null;}
// A saved response may be inspected independently. Validation owns its exact
// reservation revision and any explicitly retained recovery binding.
function responseAttemptPrompt(n){const options=promptOptions(n),saved=safe(current.projectData.generatedPrompts).filter(x=>x.transportBindingRequired&&promptMatches(x,n,options,false)).at(-1);if(saved)return saved;const selection=currentFileSelection('response',n),recovery=current.restoredCandidates;if(recovery?.activationId===current.historyActivationId&&selection?.files.some(file=>recovery.selectedFiles?.[file.artifactId]?.rawSha256===file.sha256))return safe(current.projectData.generatedPrompts).find(record=>(record.instructionId||record.promptId)===selection.promptId&&record.transportBindingRequired&&operatorLaneMatches(record,n))||null;return null;}
function responsePromptRecord(n,text){const expected=responseAttemptPrompt(n);let envelope=null;try{envelope=ingestion.strictParse(text,{limits:schema.responseResourceLimitsForPrompt(expected),responseContract:true});}catch{}const claimedInstructionId=envelope?.promptIdentity?.instructionId,instructionId=typeof claimedInstructionId==='string'?claimedInstructionId.trim():'';if(instructionId){const referenced=safe(current.projectData.generatedPrompts).find(x=>Number(x.stage)===Number(n)&&(x.instructionId||x.promptId)===instructionId);if(referenced)return referenced;}return expected;}
// Required-file controls reuse the current preview's metadata without reserving
// work or rebuilding accumulated context. Other projects/revisions/lanes cannot reuse it.
function promptPreviewKey(n,options=promptOptions(n)){return JSON.stringify({stage:n,revision:current.revision,options});}
function currentPromptPreview(n){return promptPreviewCache?.project===current&&promptPreviewCache.key===promptPreviewKey(n)?promptPreviewCache.record:null;}
function currentStagePrompt(n){const lock=stageLocked(n),registration=selectedOperationRegistration(n),executor=registration?.executorClass||'APPLICATION',operation=selectedOperation(n);if(registration?.executionBlock)return `CONTROLLING INSTRUCTION UNAVAILABLE\n\n${registration.executionBlock}\n\nDo not send a prompt or select an agent response file until this blocker is resolved.`;if(executor!=='EXTERNAL_AGENT'){const label=executor==='HUMAN_DECISION'?'human decision':executor==='OPERATOR_ACTION'?'operator action':'application command';return `NO EXTERNAL AGENT INSTRUCTION REQUIRED\n\nStage ${String(n).padStart(2,'0')} operation ${operation} is a ${label}, not external-agent work.\n\nComplete the current ${label} in the application. Do not send a prompt and do not select an agent response file. If a later operation requires an external agent, select that exact operation and the application will generate its controlling instruction.`;}if(lock&&current.stages[n]?.status!=='COMPLETE')return `CONTROLLING INSTRUCTION UNAVAILABLE\n\n${lock}\n\nThis stage is inspectable only. Complete the prerequisite stages in order before generating, saving, copying, sending, or responding to a controlling instruction for this stage.`;const saved=currentPromptRecord(n);if(saved?.prompt)return saved.prompt;try{const options=promptOptions(n),key=promptPreviewKey(n,options);if(promptPreviewCache?.project===current&&promptPreviewCache.key===key)return promptPreviewCache.record.prompt;const prepared=engine.preparePromptContext(current,n,options,{preview:true}),preview={...prepared.project,revision:Number(current.revision||0)+1},record=globalThis.closedLoopPromptEngine.buildPromptRecord(n,preview,prepared.options);promptPreviewCache={project:current,key,record};return record.prompt;}catch(error){if(error?.code==='INVALID_DEFERRED_DEFINITION_CORRECTION_LINEAGE')return `CONTROLLING INSTRUCTION UNAVAILABLE\n\n${error.message}`;if(error?.code==='MISSING_REQUIRED_PROMPT_SCOPE'||error?.code==='INVALID_SCOPE_REFERENCE')return `CONTROLLING INSTRUCTION UNAVAILABLE\n\n${error.message}\n\nReserve/select the exact execution lane shown for this stage, then save or copy the instruction.`;if(error?.code==='STAGE4_UPSTREAM_INCOMPLETE')return `CONTROLLING INSTRUCTION UNAVAILABLE\n\n${error.message}\n\nStage 04 remains inspectable, but no Stage 04 controlling instruction can be generated, saved, copied, or executed until complete Stage 01 human-authority intake and complete Stage 03 research are established. Do not ask the user to resupply prior project information.`;if(error?.code==='NON_EXTERNAL_OPERATION')return `NO EXTERNAL AGENT INSTRUCTION REQUIRED\n\nStage ${String(n).padStart(2,'0')} operation ${operation} is not external-agent work.`;throw error;}}
function operationMarkup(n,locked){const operations=stageOperations(n);if(operations.length<=1)return '';const active=selectedOperation(n);return `<div class="panel"><h2 class="section-title">Stage operation</h2><p class="section-intro">Choose the exact sub-operation. External-agent operations generate a controlling instruction; application, human-decision, and operator operations never generate one. Each operation has its own readable context, writable collections, scope, and executor.</p><div class="field"><label for="operation-picker">Operation</label><select id="operation-picker"${locked?' disabled':''}>${operations.map(op=>`<option value="${esc(op)}"${op===active?' selected':''}>${esc(op.replaceAll('_',' '))}</option>`).join('')}</select></div></div>`;}
function reportResponseFailure(message,error=null){
 if(error?.code==='MUTATION_REVIEW_SHOWN')return;
 if(operatorActionInFlight){operatorActionInFlight.failed=true;operatorActionInFlight.focusReason='RETRY';}
  message=actionOutcomeMessage(error)||message;
 responseActionFailure={jobId:current.job.JOB_ID,stage:current.activeStage,message,detail:error?String(error.message||error):''};announce(message);
 const report=$('#validation-report'),responsePanel=$('#response-json-file')?.closest?.('.panel');
 if(report?.replaceWith||responsePanel?.before){
  const template=document.createElement('template');template.innerHTML=validationMarkup(current.activeStage);const replacement=template.content.firstElementChild;
  if(report?.replaceWith){for(const child of report.querySelectorAll('[data-detail-id]'))detailViews.delete(child.dataset.detailId);report.replaceWith(replacement);}else responsePanel.before(replacement);
  wireDetails(replacement);
 }else render();
 queueMicrotask(()=>focusAfterAction($('#validation-report'),{reason:'RETRY'}));
}
function validationMarkup(n){
 const failure=responseActionFailure;if(failure&&failure.jobId===current.job.JOB_ID&&failure.stage===n)return `<div class="notice danger" id="validation-report" tabindex="-1"><strong>${esc(failure.message)}</strong>${failure.detail?details('Technical validation details',failure.detail):''}</div>`;
 const v=latestResponseValidation(n);if(!v||v.valid)return '';
 const selected=currentFileSelection('response',n)?.files?.[0],raw=latestResponseAttempt(n);
 if(selected&&selected.sha256!==raw?.sha256)return '<div class="notice warn" id="validation-report" tabindex="-1"><strong>Replacement file not evaluated.</strong><p>The selected file is saved. Stage and validate it to review the new response. The prior rejection remains in History.</p></div>';
 const issues=safe(v.issues),staleCodes=new Set(['STALE_SCOPE','STALE_PROMPT_IDENTITY','STALE_PROMPT_HASH','STALE_CONTRACT_HASH','STALE_CONTEXT_SIGNATURE']),stale=issues.some(x=>staleCodes.has(String(x.code||''))),typographyNormalized=issues.some(x=>String(x.code||'')==='JSON_TYPOGRAPHY_NORMALIZED'),technical=details('Validation issues',issues);
 if(returnedFileCorrectionPending(n,v))return `<div class="notice danger" id="validation-report" tabindex="-1"><strong>Returned files need correction.</strong><br>Nothing was accepted or changed. Keep this exact instruction and response.json. Select the exact returned files in their named slots, then validate the response and mapped files below. No new agent response is needed for this file correction.<details class="record-card"><summary>Technical validation details<span>Audit</span></summary><div class="record-body">${technical}</div></details></div>`;
 if(pendingInstructionUnchanged(n))return `<div class="notice danger" id="validation-report" tabindex="-1"><strong>Response rejected; current request unchanged.</strong><br>Nothing was accepted or changed.${unchangedInstructionGuidance(n)} This rejection remains in History.<details class="record-card"><summary>Technical validation details<span>Audit</span></summary><div class="record-body">${technical}</div></details></div>`;
 const saved=currentPromptRecord(n),savedId=saved?.instructionId||saved?.promptId,failedId=raw?.promptInstructionId||v.promptId,history=safe(current.projectData.history),failedEvent=history.filter(event=>event.type==='RESPONSE_VALIDATION_FAILED'&&event.validationId===v.validationId&&event.rawResponseId===raw?.rawResponseId).at(-1),savedEvent=history.filter(event=>event.type==='INSTRUCTION_SAVED'&&event.recordId===savedId).at(-1),replacementReady=Boolean(saved&&failedId&&savedId!==failedId&&raw?.validationId===v.validationId&&Number(failedEvent?.eventSequence)>0&&Number(savedEvent?.eventSequence)>Number(failedEvent.eventSequence));
 const guidance=replacementReady?'The app preserved this validation failure and saved an updated correction instruction above. Export the updated instruction, send that exact file to the agent, then select the replacement response.json file and stage/validate it. The updated prompt includes this validation report automatically; diagnostic fallback text is nonauthoritative.':saved?'The app preserved this validation failure. The current controlling instruction is ready to export. Send that exact file and select the response.json returned for it. This rejection remains in History; diagnostic fallback text is nonauthoritative.':'The app preserved this validation failure. No updated controlling instruction has been saved. Follow the current required action above to resolve its blocker or prepare the permitted correction before sending another response. This rejection remains in History; diagnostic fallback text is nonauthoritative.';
 if(stale)return `<div class=\"notice danger\" id=\"validation-report\" tabindex=\"-1\"><strong>This response belongs to an older instruction.</strong><br>Nothing was accepted or changed. ${guidance}${typographyNormalized?'<br><br>The smart quotation marks were normalized successfully; they are not the reason this response was rejected.':''}<details class=\"record-card\"><summary>Technical validation details<span>Audit</span></summary><div class=\"record-body\">${technical}</div></details></div>`;
 return `<div class=\"notice danger\" id=\"validation-report\" tabindex=\"-1\"><strong>Response rejected before canonical mutation.</strong><br>Nothing was accepted or changed. ${guidance}<details class=\"record-card\"><summary>Technical validation details<span>Audit</span></summary><div class=\"record-body\">${technical}</div></details></div>`;
}
function returnedFileCorrectionPending(n,validation=latestResponseValidation(n)){const raw=latestResponseAttempt(n);if(!raw?.promptInstructionId)return false;const saved=currentPromptRecord(n);return Boolean(saved&&raw.promptInstructionId===(saved.instructionId||saved.promptId)&&ingestion.validationAwaitsReturnedFiles(validation));}
function pendingInstructionUnchanged(n){const raw=latestResponseAttempt(n),saved=currentPromptRecord(n);if(!raw||!saved)return false;const history=safe(current.projectData.history),issued=Number(history.find(event=>event.type==='INSTRUCTION_SAVED'&&event.recordId===(saved.instructionId||saved.promptId))?.eventSequence||0),captured=Number(history.find(event=>event.type==='RAW_RESPONSE_PRESERVED'&&event.rawResponseId===raw.rawResponseId)?.eventSequence||0);return issued>0&&captured>issued;}

function instructionRegenerated(n,saved=currentPromptRecord(n)){return Boolean(saved&&safe(current.projectData.generatedPrompts).some(p=>Number(p.stage)===Number(n)&&p.operation===saved.operation&&p!==saved&&String(p.scope?.runId||'')===String(saved.scope?.runId||'')&&(!saved.instructionMaterialSha256||p.instructionMaterialSha256!==saved.instructionMaterialSha256)));}
function currentInstructionPackageExported(n){const saved=currentPromptRecord(n);return Boolean(saved&&safe(current.projectData.history).some(event=>event.type==='INSTRUCTION_PACKAGE_EXPORTED'&&event.promptId===(saved.instructionId||saved.promptId)&&event.packageId===saved.packageId&&event.operationReservationId===saved.operationReservationId));}
function unchangedInstructionGuidance(n){return currentInstructionPackageExported(n)?' Keep this exact instruction and exported stage file package. If you already sent that package, continue the same agent request; otherwise send only the files in that package. Select response.json returned for this exact instruction; no replacement request was created.':` Export the ${instructionRegenerated(n)?'updated':'current'} stage file package, then send only the files in that package to the agent. Use only the new response.json returned for this exact instruction; no replacement request was created by this rejected upload.`;}

function proposalActionLabel(proposal){
  const stage=Number(proposal.stage),operation=proposal.envelope?.operation,policy=schema.SEMANTIC_STAGE_OPERATIONS[stage];
  if(policy?.reviewOperations.includes(operation)){
    const records=proposal.envelope?.records||{},findings=[...safe(records.semanticReviews),...safe(records.semanticChallenges)],blocked=findings.some(r=>(r.fields?.RESULT??r.fields?.DISPOSITION)!=='ACCEPTED');
    return blocked?'Record findings and prepare correction':'Save review and check completion';
  }
  if(policy?.authorOperations.includes(operation))return [5,6].includes(stage)?'Save decisions and prepare review':'Save decisions and check completion';
  return 'Save response and check completion';
}

let replacementReview=null;
function replacementConfirmationMarkup(n){
 const review=replacementReview;if(!review||(!review.next&&review.impact.stage!==Number(n))||review.impact.jobId!==current.job.JOB_ID)return '';
 // Stage 01 has no upstream gate. The retained intake can be reviewed
 // with its original writer. Current integrity checks still apply at commit.
 const lock=review.acceptance?.proposalId&&Number(review.acceptance.stage)!==1&&ingestion.proposalAcceptanceBlock(current,ingestion.findProposal(current,review.acceptance.proposalId))?.reason;
 const impact=review.impact,acceptanceStage=review.acceptance?.stage,names=impact.affected.map(item=>`Stage ${String(item.stage).padStart(2,'0')}: ${stageDisplayTitle(core.STAGES[item.stage-1])}`),followup=acceptanceStage&&!review.next.stages[acceptanceStage]?.gate?.complete?engine.operationalNextAction(review.next,acceptanceStage).heading:null;
 return `<section class="notice warn" id="replacement-confirmation" tabindex="-1"><h3>${impact.replaces.length?'Review replacement':'Review changes'}</h3><p>${review.acceptance?(impact.replaces.length?'This will replace selected accepted work.':'This will add the proposed records.'):review.next?'This correction changes existing work.':impact.replaces.length?'This will replace the accepted result for this operation.':'This will change the accepted upstream work.'}</p>${followup?`<p>After accepting: ${esc(followup)}.</p>`:''}${names.length?`<p>The affected work must be completed and accepted again:</p><ul>${names.map(name=>`<li>${esc(name)}</li>`).join('')}</ul>`:''}<p>The previous project version remains available to restore in History.</p>${lock?`<p id="replacement-lock">${esc(lock)}</p>`:''}<div class="button-row"><button class="primary" id="accept-replacement" type="button"${lock?' disabled aria-describedby="replacement-lock"':''}>${impact.replaces.length?'Accept replacement':'Accept changes'}</button><button id="keep-current-progress" type="button">Keep current progress</button></div></section>`;
}
function proposalMarkup(n){const p=pendingProposal();if(!p)return replacementConfirmationMarkup(n);const authorityRows=ingestion.classifyHumanAuthorityCandidates(current,p),rows=safe(p.changes),projectRow=c=>({recordType:c.canonicalRecordType||c.canonicalCollection||'stageData',temporaryKey:c.temporaryResponseKey||'',canonicalId:c.canonicalRecordId||'APPLICATION_ASSIGNED',field:c.canonicalField||c.canonicalRelationship||'',currentValue:(()=>{const collection=c.canonicalCollection||c.canonicalRecordType,record=collection&&c.canonicalRecordId?engine.records(current,collection).find(r=>engine.recordId(r,collection)===c.canonicalRecordId):null;return record?engine.recordValue(record,c.canonicalField||c.canonicalRelationship||'')??'NONE':current.stages[n]?.agentData?.[c.canonicalField]??current.stages[n]?.humanData?.[c.canonicalField]??current.stages[n]?.derivedData?.[c.canonicalField]??'NONE';})(),proposedValue:c.normalizedValue,jsonPointer:c.jsonPointer||'',evidence:c.evidenceIds||'',validation:'SATISFIED'}),stale=!proposalVersionCurrent(p),stageOne=n===1,lock=stageOne?null:ingestion.proposalAcceptanceBlock(current,p)?.reason,longProposal=rows.length>50,stageOneCaptured=stageOne?engine.parseCapturedInputSet({agentData:p.envelope?.stageData||{}}):null,stageOneAccounting=safe(stageOneCaptured?.units),stageOneIntents=stageOneAccounting.flatMap(unit=>safe(unit?.extractedStatements)),stageOneSummary=stageOne?`<div class="record-card"><div class="record-body"><div class="record-rows">${field('Requested deliverable',p.envelope?.stageData?.EXACT_DELIVERABLE_REQUESTED||'UNKNOWN')}${field('Controlled input units accounted',stageOneAccounting.length)}${field('Intent statements captured',stageOneIntents.length)}${field('Assumptions',p.envelope?.stageData?.ASSUMPTIONS||'NONE')}${field('Unresolved human information',p.envelope?.stageData?.UNKNOWN_INFORMATION||'NONE')}</div></div></div><details class="record-card"><summary>Advanced Stage 01 extraction details<span>${rows.length}</span></summary><div class="record-body">${details('Complete extraction diff',rows,false,projectRow,false,true)}</div></details>`:details('Proposal diff',rows,true,projectRow,false,true);return replacementConfirmationMarkup(n)+`<div class="panel" id="proposal-heading" data-long-review="${longProposal}" tabindex="-1"><h2 class="section-title">Proposed extracted changes</h2>${stale?'<div class="notice warn"><strong>Obsolete instruction version.</strong><br>This proposal cannot be accepted. Save and send the current instruction, then parse the replacement response.</div>':'<p class="section-intro">Saving records the validated response. Stage completion is checked separately.</p>'}${stageOneSummary}${safe(p.humanAuthorityCandidates).length?`<div class="record-card"><div class="record-body"><h3>Human answers reported by the agent</h3><p class="section-intro">Confirm or correct newly supplied answers against what you actually said. Information already supplied in current authorized human input is reused without another confirmation. Exact confirmation of new answers is committed atomically with this proposal; editing an answer records a human correction and requires a replacement prompt.</p>${authorityRows.map(({candidate:c,answer:existing})=>{return `<div class="field"><label for="human-authority-${esc(c.temporaryKey)}">${esc(c.label||c.temporaryKey)}</label>${existing?`<p class="help">Already supplied in current authorized human input; reused without another confirmation. Edit only to correct this answer; a changed answer requires a replacement response.</p><textarea id="human-authority-${esc(c.temporaryKey)}" data-human-authority-correction="${esc(c.temporaryKey)}" data-human-authority-original="${esc(JSON.stringify(c.value))}">${esc(JSON.stringify(c.value))}</textarea>`:`<textarea id="human-authority-${esc(c.temporaryKey)}" data-human-authority-confirmation="${esc(c.temporaryKey)}">${esc(JSON.stringify(c.value))}</textarea><span class="help">Reported basis: ${esc(c.claimedConversationBasis||'UNKNOWN')} · response pointer: ${esc(c.externalResponsePointer||'UNKNOWN')}</span>`}</div>`;}).join('')}</div></div>`:''}<details class="record-card"><summary>Advanced raw proposal<span>Audit</span></summary><div class="record-body">${details('Complete proposal',p)}</div></details>${lock?`<p class="notice warn" id="proposal-lock">${esc(lock)} This proposal is saved for review.</p>`:''}<div class="button-row" id="proposal-actions" tabindex="-1">${stale?'':`<button class="primary" id="accept-proposal"${lock?' disabled aria-describedby="proposal-lock"':''}>${esc(proposalActionLabel(p))}</button>`}<button id="reject-proposal">Reject response</button><button id="request-correction">Request correction</button></div><div class="field"><label for="correction-reason">Correction or refinement needed</label><textarea id="correction-reason" placeholder="State exactly what is missing, incorrect, or should be made more complete."></textarea></div></div>`;}
function stageConfirmationMarkup(n,locked){if(n!==1||current.stages[1].status==='COMPLETE'||displayedStageAction(n).actionType!=='CONFIRM_STAGE_ONE_INTENT')return '';return `<div class="panel" id="stage-one-confirmation-required"><h2 class="section-title">Human intent confirmation</h2><p class="section-intro">The accepted Stage 01 response is complete. Confirm only that its objective and requested deliverable match what you meant. You do not need to retype anything or contact the agent again. If the representation is wrong, use Refine accepted result instead.</p></div>`;}
function acceptedStageMarkup(n){const s=current.stages[n],collections=schema.STAGE_CONTRACTS[n].allowedCollections,records=collections.flatMap(c=>engine.records(current,c,{stage:n}).map(r=>({collection:c,...r})));return `<div class="panel"><h2 class="section-title">Accepted canonical stage record</h2><p class="section-intro">Agent-owned and application-derived data are read-only after validated ingestion. Corrections use the owning authority's controlled path; canonical application state is not directly editable.</p>${Object.keys(s.agentData||{}).length?details('Accepted agent data',agentStatementView(n)):'<div class="empty-state">No accepted agent data yet.</div>'}${Object.keys(s.derivedData||{}).length?details('Application-derived values',s.derivedData):''}${records.length?details('Accepted linked records',records):''}${s.gate?.reasons?.length?(n===1&&displayedStageAction(n).actionType==='CONFIRM_STAGE_ONE_INTENT'?`<div class="notice warn"><strong>Stage 01 is waiting for your confirmation.</strong><br>The agent response is accepted and the intake is complete. Use <strong>Confirm represented intent</strong> above. No retyping or new agent response is required.</div>`:diagnosticList('Completion gate is not satisfied.',s.gate.reasons)):`<div class="notice success">Completion gate is satisfied by current canonical evidence.</div>`}${acceptedLaneChanges(n).length&&!current.isRetainedTestProject?`<details class="record-card"><summary>Refine accepted result<span>Controlled</span></summary><div class="record-body"><div class="field"><label for="accepted-refinement-reason">Why refinement is required</label><textarea id="accepted-refinement-reason"></textarea></div><div class="button-row"><button id="refine-accepted-response">Prepare replacement instruction</button><button type="button" data-jump-provenance>View exact evidence / provenance</button></div></div></details>`:''}</div>`;}
// A determination or controlling-evidence stage field that the agent writes is the agent's statement, not an application
// result. It is shown under that label, beside what the application itself calculated for the same thing: the engine's
// determination of the current audit records, the stage's completion gate, or the stage's application-derived determination.
function agentStatementView(n){const s=current.stages[n],fields=schema.STAGE_FIELDS[n]||{},summary=/_DETERMINATION$|^CONTROLLING_(REASON|EVIDENCE)$|^FINAL_/,stated=key=>summary.test(key)&&fields[key]?.producer==='AGENT';if(!Object.keys(s.agentData||{}).some(stated))return s.agentData;const audit=collection=>engine.recordsForCurrentScope(current,collection).map(record=>engine.effectiveDetermination(collection,record,null,current)).join(', ')||'NOT RECORDED',calculated=key=>key==='PROCESS_CORRECTNESS_DETERMINATION'?[[key,audit('processAudits')]]:key==='PRODUCT_CORRECTNESS_DETERMINATION'?[[key,audit('productAudits')]]:key==='RECONCILED_DETERMINATION'?[[key,s.gate?.complete?'SATISFIED':'NOT SATISFIED']]:key==='CONTROLLING_EVIDENCE'?Object.values(fields).filter(d=>d.producer==='APPLICATION'&&summary.test(d.name)).map(d=>[d.name,s.derivedData?.[d.name]??'NOT CALCULATED']):[];return Object.fromEntries(Object.entries(s.agentData).flatMap(([key,value])=>stated(key)?[[key+' (stated by the agent)',value],...calculated(key).map(([name,result])=>[name+' (calculated by the application)',result])]:[[key,value]]));}
function controls(d,locked){const n=d.number,humanBlockers=engine.openBlockers(current,n).filter(x=>x.source==='HUMAN_DECISION'),resolvedHumanBlockers=engine.records(current,'blockers',{active:false}).filter(x=>x.source==='HUMAN_DECISION'&&['RESOLVED','CLOSED'].includes(String(engine.recordValue(x,'STATUS')||'').toUpperCase()));return `<details class="record-card"><summary>Supporting records<span>Contextual</span></summary><div class="record-body"><p class="section-intro">Use authority-specific controls only. Canonical IDs, lifecycle state, timestamps, and hashes are application-assigned.</p><div class="field"><label for="blocker-reason">Blocker reason</label><textarea id="blocker-reason"></textarea></div><div class="button-row"><button id="add-blocker"${locked?' disabled':''}>Create blocker</button></div>${humanBlockers.length?`<div class="field"><label for="blocker-resolution-evidence">Resolution evidence for human-created blocker</label><textarea id="blocker-resolution-evidence"></textarea></div>${humanBlockers.map(b=>`<div class="button-row"><button data-resolve-blocker="${esc(engine.recordId(b,'blockers'))}">Resolve ${esc(engine.recordId(b,'blockers'))}</button></div>`).join('')}`:''}${resolvedHumanBlockers.length?`<details class="record-card"><summary>Resolved human blockers<span>${resolvedHumanBlockers.length}</span></summary><div class="record-body"><div class="field"><label for="blocker-reopen-reason">Why this blocker must be reopened</label><textarea id="blocker-reopen-reason"></textarea><span class="help">Reopening is append-only: the closed blocker remains preserved and a new blocker receives a new application ID.</span></div>${resolvedHumanBlockers.map(b=>`<div class="button-row"><button data-reopen-blocker="${esc(engine.recordId(b,'blockers'))}">Reopen ${esc(engine.recordId(b,'blockers'))} as new blocker</button></div>`).join('')}</div></details>`:''}<div class="field"><label for="operator-label">Operator label</label><input id="operator-label" value="HUMAN_OPERATOR"><span class="help">Identity assurance: SELF_ASSERTED</span></div></div></details>`;}
function selectedArtifactIds(stage=current.activeStage){return safe(current.stages[stage]?.authorizedFiles).map(x=>String(x.artifactId||x.id||'')).filter(Boolean);}
function currentStageProduct(){const productId=String(current.job.CURRENT_PRODUCT_ID||'').trim();if(!productId||['NONE','NOT APPLICABLE','UNKNOWN','PENDING','UNASSIGNED'].includes(productId.toUpperCase()))return null;return engine.records(current,'products').find(record=>engine.recordId(record,'products')===productId&&Number(record.stage)===21&&engine.isActiveRecord(record))||null;}
function stageOneInputCorrectionMarkup(locked){
 const inputs=engine.stageOneSuppliedInputSelection(current);if(!inputs.length)return '';
 const options=inputs.map(row=>`<option value="${esc(row.artifactId)}"${row.withdrawable?'':' disabled'}>${esc(row.filename)} — ${esc(row.disclosureClassification)}${row.blockingReason?' — '+esc(row.blockingReason):''}</option>`).join('');
 return `<details class="record-card" id="stage-input-correction"><summary>Withdraw or replace a supplied input<span>Controlled correction</span></summary><div class="record-body"><p>Withdrawal removes the selected file and its cached text from current Stage 01 input. The original bytes, prior input versions, and History remain preserved privately, and the withdrawn file’s bytes and text are not included in later instructions. The next exported instruction does tell the agent about the withdrawal: it includes the withdrawn file’s name and SHA-256, the replacement file you choose (if any), the reason and the operator label you enter below, and the application’s identifiers for this change. A new input version invalidates dependent work through the normal correction review.</p><p>To replace a sensitive file, first attach a separately reviewed nonsecret derivative using the file control above. Then choose that retained derivative below. The application does not silently redact or reclassify the original.</p><div class="field full"><label for="withdraw-input-artifact">Current supplied input to withdraw</label><select id="withdraw-input-artifact"${locked?' disabled':''}><option value="">Select the current input</option>${options}</select></div><div class="field full"><label for="replacement-input-artifact">Replacement supplied file</label><select id="replacement-input-artifact"${locked?' disabled':''}><option value="">No replacement — withdraw this input</option>${inputs.filter(row=>row.replacementEligible).map(row=>`<option value="${esc(row.artifactId)}">${esc(row.filename)} — ${esc(row.disclosureClassification)}</option>`).join('')}</select></div><div class="field full"><label for="withdraw-input-reason">Reason and intended correction</label><textarea id="withdraw-input-reason"${locked?' disabled':''}></textarea><span class="help">The agent will read this reason. Do not repeat the sensitive content here.</span></div><div class="field full"><label for="withdraw-input-operator">Human operator label</label><input id="withdraw-input-operator"${locked?' disabled':''}></div><label><input id="withdraw-input-confirmed" type="checkbox"${locked?' disabled':''}> I confirm this current-input correction and understand that the original remains in private History.</label><div class="button-row"><button id="withdraw-stage-input" type="button"${locked?' disabled':''}>Review input withdrawal or replacement</button></div></div></details>`;
}
async function withdrawCurrentStageInput(){
 const origin=handoffSelection(),view=captureView(),focused=document.activeElement?.id||'withdraw-stage-input';let saved=false;
 try{
 if(origin.stage!==1)throw new Error('Supplied-input correction belongs to Stage 01.');
 const next=clone(current),expectedProjectRevision=Number(current.revision||0);
 engine.withdrawStageOneSuppliedInput(next,{artifactId:$('#withdraw-input-artifact')?.value||'',replacementArtifactId:$('#replacement-input-artifact')?.value||null,reason:$('#withdraw-input-reason')?.value.trim()||'',operatorLabel:$('#withdraw-input-operator')?.value.trim()||'',confirmed:$('#withdraw-input-confirmed')?.checked===true});
 await persistReplacement(next,{expectedProjectRevision});saved=true;assertHandoffSelection(origin);handoffReview=null;
 announce('Current input selection corrected. The original remains preserved privately; review and export the new current instruction before continuing.');render();focusAfterAction($('#next-required-action'));
 }catch(error){if(JSON.stringify(origin)===JSON.stringify(handoffSelection())){applySavedView(view,{position:false});if(focused&&$('#'+CSS.escape(focused))&&!error.control)error.control='#'+CSS.escape(focused);}if(saved)throw Object.assign(new Error('The input correction was saved, but its view could not finish updating. Reopen the project to review its current inputs. '+String(error?.message||error)),{cause:error,control:error.control});throw error;}
}

function artifactControlMarkup(n,locked){
  if(n===19)return `<div class="panel"><h2 class="section-title">Unchanged candidate control</h2><p class="section-intro">Stage 19 reuses the exact current Stage 17 frozen candidate identity and hashes. Do not select replacement files or create a new candidate.</p><div class="button-row"><button id="begin-unchanged-confirmation"${locked?' disabled':''}>Begin unchanged confirmation using Stage 17 candidate</button></div></div>`;
  const files=safe(current.stages[n].authorizedFiles),action=displayedStageAction(n);
  const applicable=[1,10,17,20,21,25].includes(n),requiredReturns=safe(action.expectedReturnFiles).filter(item=>item?.required!==false&&String(item?.kind||'').toUpperCase()!=='STRUCTURED_RESPONSE'),needsFileControl=applicable||files.length>0||action.actionType==='ATTACH_REQUIRED_FILES'||requiredReturns.length>0;
  if(!needsFileControl)return '';
  const productReady=n!==21||Boolean(currentStageProduct()),fileLocked=locked||!productReady;
  const title=n===1?'One-time Stage 01 input files':applicable?'Artifact control':'Returned response files';
  const retainedInputCount=n===1?engine.currentAuthorizedInputArtifacts(current).filter(row=>engine.timingArtifactAvailability(current,engine.recordId(row,'artifacts'))==='TRUE').length:0;
  const intro=n===1?(retainedInputCount?`${retainedInputCount} supplied Stage 01 ${retainedInputCount===1?'file is':'files are'} retained with verified bytes. Do not attach ${retainedInputCount===1?'it':'them'} again. After Stage 01 acceptance, later stages use the captured project data and retained files when authorized.`:String(current.job.SUPPLIED_MATERIALS_INVENTORY||'').trim()?'Attach only the project files or intent material the user actually supplied, and attach each supplied Stage 01 input only once. After Stage 01 acceptance, later stages consume the canonical captured project data; do not attach or resend those original Stage 01 files again.':'No separate intent file is required. Attach a file here only if it is genuinely part of the user-supplied Stage 01 project input; do not create or request a duplicate intent file.'): 'Use this control only when the current stage explicitly requires an exact artifact or the agent actually returned a file required by its response contract. Do not reattach, resend, or substitute the original Stage 01 intent file. Actual selected bytes are stored in IndexedDB, hashed by the application, read back, and rehashed before becoming canonical artifact identities. A filename, hash claim, or code block is not file possession.';
  return `<div class="panel"><h2 class="section-title">${title}</h2><p class="section-intro">${intro}</p><div class="grid-2"><div class="field"><label for="stage-files">${n===1?'Attach supplied files once':'Attach exact required/returned files only'}</label><input id="stage-files" type="file" multiple${fileLocked?' disabled':''}></div><div class="field"><label for="stage-directory">Select structured package folder</label><input id="stage-directory" type="file" webkitdirectory directory multiple${fileLocked?' disabled':''}><span class="help">Use folder selection when directory structure is meaningful; canonical filenames preserve paths relative to the selected root.</span></div></div>${files.length?details('Verified artifact bytes',files,true):'<div class="empty-state">No verified stage artifact bytes.</div>'}${n===1?stageOneInputCorrectionMarkup(fileLocked):''}<div class="button-row">${[10,17].includes(n)?`<button id="freeze-candidate"${locked?' disabled':''}>${n===17?'Freeze corrected candidate':'Freeze selected candidate'}</button>`:''}${n===20?`<button id="freeze-baseline"${locked?' disabled':''}>Freeze selected baseline</button>`:''}</div></div>`;
}
function runBatchMarkup(n){if(![11,12,17,19].includes(n))return '';const runs=currentRunSlots(n),selected=selectedRun(n),rows=runs.map(r=>({RUN_ID:engine.recordId(r,'runs'),CONTEXT_ID:recordValue(r,'CONTEXT_ID'),ITERATION_ID:recordValue(r,'ITERATION_ID'),CANDIDATE_ID:recordValue(r,'CANDIDATE_ID'),operation:r.operation||'EXECUTE_RUN',promptIdentity:r.promptInstructionId||r.currentPromptId||'NOT YET GENERATED',rawResponseStatus:r.rawResponseStatus||'NOT RECEIVED',validationStatus:r.validationStatus||'NOT VALIDATED',proposalStatus:r.proposalStatus||'NONE',acceptedStatus:r.completionState||r.status||recordValue(r,'EXECUTION_STATUS')||'RESERVED',receipt:r.receiptId||'NONE'}));const picker=(schema.operationContract(n,selectedOperation(n))?.scopeRequirements||[]).includes('runId')&&runs.length?`<div class="field"><label for="run-slot-picker">Run slot for this instruction</label><select id="run-slot-picker">${runs.map((r,index)=>{const id=engine.recordId(r,'runs');return `<option value="${esc(id)}"${selected&&engine.recordId(selected,'runs')===id?' selected':''}>Run ${index+1} · ${esc(String(r.completionState||r.status||recordValue(r,'EXECUTION_STATUS')||'Reserved').toLowerCase().replaceAll('_',' '))}</option>`;}).join('')}</select></div>`:'';return `<div class="panel"><h2 class="section-title">Run batch</h2>${picker}${rows.length?details('Run and context details',rows):'<div class="empty-state">No run batch has been reserved.</div>'}</div>`;}
let capabilityEvidenceDraft=null;
function externalCapabilityMarkup(items){
  const tests=items.filter(item=>['EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM'].includes(item.executionMode)).map(item=>({...item,testId:item.sourceSearchContractId||item.testId}));if(!tests.length)return '';
  const labels=new Map(tests.map((test,index)=>[test.testId,test.sourceSearchContractId?'Bounded source search':`External test ${index+1}`]));
  const draft=capabilityEvidenceDraft?.jobId===current.job.JOB_ID&&capabilityEvidenceDraft.revision===Number(current.revision||0)&&tests.some(test=>test.testId===(capabilityEvidenceDraft.report.request.sourceSearchContractId||capabilityEvidenceDraft.report.request.testId))?capabilityEvidenceDraft:null;
  return `<section class="record-card" id="external-capability-evidence"><h3>External tool readiness</h3><p>Download the request for the current search or test. Have its actual performer complete the readiness checks with current evidence, then select the completed JSON report. Unknown or failed checks keep the work blocked.</p><div class="field"><label for="capability-test">Search or test requiring external access</label><select id="capability-test">${tests.map(test=>`<option value="${esc(test.testId)}">${esc(labels.get(test.testId))} — ${test.capabilityReady?'Ready':'Evidence needed'}</option>`).join('')}</select></div><div class="button-row"><button type="button" id="download-capability-request">Download readiness request</button></div><div class="field"><label for="capability-evidence-file">Completed readiness report (JSON, up to 256 KiB)</label><input type="file" id="capability-evidence-file" accept=".json,application/json"></div>${draft?`<div class="notice"><strong>Review ${esc(labels.get(draft.report.request.sourceSearchContractId||draft.report.request.testId))}</strong><br>Environment: ${esc(draft.report.environment)}<br>Target: ${esc(draft.report.action.target)}<br>Purpose: ${esc(draft.report.request.purpose)}<br>Effect: ${esc(draft.report.action.expectedEffect)}<br>Risk: ${esc(draft.report.action.riskClasses.join(', '))}<br>Maximum cost: ${esc(draft.report.action.maximumCost)}<br>Valid until: ${esc(draft.report.validUntil)}</div>${details('Readiness evidence and action boundaries',draft.report)}<p>This records your confirmation of external evidence. The application does not connect to or independently verify the external environment.</p><div class="field"><label for="capability-operator">Your name or operator identifier</label><input id="capability-operator" autocomplete="name"></div><label><input type="checkbox" id="capability-confirm"> I reviewed this evidence and authorize the stated target, purpose, effect, and risk boundaries.</label><div class="button-row"><button type="button" id="register-capability-evidence">Save readiness evidence</button></div>`:''}</section>`;
}
function assertCapabilityRequestSelection(targetId){if($('#capability-test')?.value!==targetId)throw new Error('The selected readiness request changed. Review the current target before exporting. No files were exported.');}
async function downloadCapabilityRequest(){
 const origin=handoffSelection(),targetId=$('#capability-test')?.value,review=await projectStore.prepareCapabilityRequestReview({project:current,targetId});
 assertHandoffSelection(origin);assertCapabilityRequestSelection(targetId);
 if(!review.authorization.allowed){presentHandoffReview(review,'capability-request',origin);await captureCurrentView();return;}
 const file=await projectStore.readAuthorizedCapabilityRequest({project:current,targetId});assertHandoffSelection(origin);assertCapabilityRequestSelection(targetId);
 downloadBlob(file.blob,file.filename||file.canonicalPath);handoffReview=null;announce('Authorized readiness-request download started. This requests a report; it does not authorize executing the test or search.');render();
}

async function selectCapabilityEvidence(file){
  capabilityEvidenceDraft=null;
  try{
    if(!(file instanceof Blob)||file.size>262144)throw new Error('Select a JSON readiness report no larger than 256 KiB.');
    const owner=current,jobId=owner.job.JOB_ID,revision=Number(owner.revision||0),reportText=await file.text(),report=ingestion.strictParse(reportText);
    if(current.job.JOB_ID!==jobId||Number(current.revision||0)!==revision)throw new Error('The project changed. Select the report for the current project version.');
    engine.validateExternalCapabilityEvidence(current,report);
    capabilityEvidenceDraft={file,reportText,report,jobId,revision};render();focusAfterAction($('#capability-operator'));announce('Review the external evidence and action boundaries before authorizing.');
  }catch(error){render();throw error;}
}
async function registerCapabilityEvidence(){
  const draft=capabilityEvidenceDraft,owner=current,jobId=owner.job.JOB_ID,revision=Number(owner.revision||0),operatorLabel=$('#capability-operator')?.value.trim(),operatorConfirmed=$('#capability-confirm')?.checked===true;
  if(!draft||draft.jobId!==jobId||draft.revision!==revision)throw new Error('Select a current readiness report first.');
  if(!operatorConfirmed||!operatorLabel)throw new Error('Enter your operator identifier and confirm the evidence and action boundaries.');
  engine.validateExternalCapabilityEvidence(owner,draft.report);
  const next=clone(owner);let storedId=null;
  try{
    const {stored}=await storeArtifactFile(draft.file,owner.activeStage,{purpose:'EXTERNAL_CAPABILITY_EVIDENCE',...(draft.report.request.sourceSearchContractId?{targetFamily:'sourceSearchContracts',targetId:draft.report.request.sourceSearchContractId}:{testId:draft.report.request.testId})},next);storedId=stored.artifactId;
    if(current.job.JOB_ID!==jobId||Number(current.revision||0)!==revision)throw new Error('The project changed while the report was being stored. Select it again in the current version.');
    engine.registerArtifactBytes(next,{stage:owner.activeStage,artifactId:stored.artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256,lineage:stored.lineage,role:'EXTERNAL_CAPABILITY_EVIDENCE'});
    const record=engine.registerExternalCapabilityEvidence(next,{reportText:draft.reportText,artifactId:stored.artifactId,operatorConfirmed,operatorLabel});
    await persistReplacement(next,{expectedProjectRevision:revision});storedId=null;capabilityEvidenceDraft=null;
    announce(capabilityEvidenceSaveMessage(record));render();focusAfterAction($('#execution-guidance'));
  }catch(error){if(storedId&&error.existingProjectsUnchanged!==false&&error.code!=='MUTATION_REVIEW_SHOWN')try{await projectStore.deleteArtifact(storedId,jobId);}catch{}throw error;}
}
function capabilityEvidenceSaveMessage(record){return engine.recordValue(record,'CAPABILITY_READY')===true?'External readiness evidence saved.':'Evidence saved; unresolved readiness checks still block execution.';}
function wireExternalCapabilityEvidence(){
  bindAction('#download-capability-request',downloadCapabilityRequest,'Preparing readiness request');
  bindFileAction('#capability-evidence-file',files=>selectCapabilityEvidence(files[0]),'Checking readiness evidence');
  bindAction('#register-capability-evidence',registerCapabilityEvidence,'Saving readiness evidence');
}

function testExecutionGuidanceMarkup(n){
  if(n===2){const contract=engine.recordsForCurrentScope(current,'sourceSearchContracts').at(-1);if(!contract)return '';const state=engine.sourceSearchCapabilityState(current,contract);return `<div class="panel" id="execution-guidance"><h2 class="section-title">Source-search execution evidence</h2><p>The accepted search must identify its actual performer, capability and retained execution evidence before independent adequacy review can complete this stage. The application verifies the report bytes and bindings; the report remains an operator-confirmed external claim.</p>${externalCapabilityMarkup([{sourceSearchContractId:engine.recordId(contract,'sourceSearchContracts'),executionMode:'EXTERNAL_AGENT_TOOL',capabilityReady:state.complete}])}</div>`;}
  const operation=selectedOperation(n),verificationStage=Boolean(schema.deferredExecutionFamily(n,operation))||n===6||n===12||[22,23,24].includes(n)||(n===17&&['VERIFY','REGRESSION'].includes(operation))||(n===19&&['VERIFY','REGRESSION_VERIFY'].includes(operation));if(!verificationStage)return '';
  const plan=engine.testExecutionPlan(current),planItems=stagePlanItems(n,operation);if(!planItems.length&&n!==6)return '';
  const actionRows=planItems.map(item=>({test:item.testId,requirement:item.requirementId,executor:item.executorClass,executionMode:item.executionMode,capability:item.requiredCapability,ready:item.executableNow?'YES':'NO',action:item.operatorAction,blockingReason:item.blockingReason||'NONE',files:item.requiredArtifactIds.map((id,index)=>`${id} — ${item.requiredArtifactNames[index]||'file'}`).join('; ')||'NONE',returnEvidence:item.returnRequirements.requiredEvidenceDescription})),handoffRun=promptOptions(n).scope?.runId,handoff=(currentPromptRecord(n)||currentPromptPreview(n))?.contextManifest?.executionHandoff||engine.executionHandoff(current,{stage:n,operation,...(handoffRun?{runIds:[handoffRun]}:{})}),handoffRows=[...handoff.send.map(x=>({direction:'SEND',item:`${x.artifactId} — ${x.filename}`,reason:`SHA-256 ${x.sha256}`})),...handoff.withhold.map(x=>({direction:'DO NOT SEND',item:x.artifactIdOrCategory,reason:x.reason})),...handoff.expectBack.map(x=>({direction:'RETURN',item:x.filenameOrPattern||x.kind,reason:x.required?'REQUIRED':'OPTIONAL'}))],blocked=planItems.filter(x=>n!==6&&!x.executableNow),next=blocked[0]||planItems.find(x=>x.operatorAction!=='NO_ACTION')||planItems[0]||null,actionText=n===6?(planItems.length?'Test definitions are recorded. Each test runs at its scheduled stage; no test is being run here.':'No accepted test definition exists yet.'):!next?'No test is due for this operation.':!next.executableNow?`Blocked — ${next.testId}: ${next.blockingReason||'execution cannot proceed.'}`:next.operatorAction==='SEND_TO_INDEPENDENT_REVIEWER'?`Open a fresh independent reviewer context for ${next.testId}. Send only the exact files listed below and return the required JSON/evidence.`:next.operatorAction==='SEND_TO_TOOL_AGENT'?`Run ${next.testId} in an environment that actually has ${next.requiredCapability}. Send the exact files listed below and return the required evidence.`:next.operatorAction==='HUMAN_INSPECTION'?`Complete the human inspection for ${next.testId} and preserve the requested human observation evidence.`:next.operatorAction==='USE_EXTERNAL_SYSTEM'?`Run ${next.testId} in the required external system (${next.requiredCapability}) and return its exact evidence/files.`:`No operator action — the application can perform ${next.testId} deterministically.`,heading=n===6?'Verification execution plan':'Verification — what you need to do now',intro=n===6?'Stage 06 defines who will execute each test, with what capability, files, and proof. No test is represented as executed here.':'The application derives this action from the accepted test definition. You do not need to interpret internal execution modes.';
  return `<div class="panel" id="execution-guidance"${blocked.length?' tabindex="-1"':''}><h2 class="section-title">${esc(heading)}</h2><p class="section-intro">${esc(intro)}</p><div class="notice ${blocked.length?'warn':''}"><strong>What you need to do now</strong><br>${noticeText('Execution details',actionText)}</div>${planItems.filter(item=>item.executionMode==='APPLICATION_DETERMINISTIC'&&!item.applicationExecutorSupported).length?`<div class="notice danger"><strong>Invalid application executor claim.</strong><br>No registered application-native executor exists for the tests listed below. Request a corrected Stage 6 test definition; do not substitute or fabricate native execution.${details('Unsupported application tests',planItems.filter(item=>item.executionMode==='APPLICATION_DETERMINISTIC'&&!item.applicationExecutorSupported).map(item=>item.testId),false,null,true)}</div>`:''}${externalCapabilityMarkup(planItems)}${handoffRows.length?details('Exact handoff — send / do not send / return',handoffRows,true):''}<details class="record-card"><summary>Advanced verification details<span>Audit</span></summary><div class="record-body"><p class="section-intro"><strong>Who performs the current tests</strong> is derived here for audit. Executor class, execution mode, capability readiness, and blocking diagnostics remain available without making the operator interpret them. If execution is blocked, the app identifies the exact artifact bytes that are missing or unverified. Remember: browser storage alone does not give an external executor access to those bytes. A filename, hash claim, or code block is not file possession, and browser-local custody does not transfer bytes to an external executor.</p>${actionRows.length?details('Derived execution routing',actionRows):'<div class="empty-state">No accepted test definition exists yet.</div>'}</div></details></div>`;
}
// Native result ready (specification 39.12): the automatic results saved at this stage in the current scope are listed
// directly under the next action, each with the engine's effective determination and never the runtime's claim alone.
function nativeResultMarkup(n){const rows=['deterministicResults','adversarialResults','regressionExecutions','verification'].flatMap(collection=>engine.recordsForCurrentScope(current,collection).filter(record=>record.source==='APPLICATION_TEST_RUNTIME'&&Number(record.stage)===n).map(record=>({collection,record})));if(!rows.length)return '';const projectRow=({collection,record})=>{const testId=String(engine.recordValue(record,'TEST_ID')||record.relationships?.TEST_ID||''),test=engine.records(current,'tests').find(row=>engine.recordId(row,'tests')===testId)||null,result=engine.evaluateResultConsistency(collection,record,test,current);return {result:engine.recordId(record,collection),test:testId||'NONE',applicationDetermination:result.determination,reasons:result.reasons.join(' ')||'NONE'};};return `<div class="panel" id="native-result-heading" tabindex="-1"><h2 class="section-title">Automatic test results</h2><p class="section-intro">${rows.length} automatic result${rows.length===1?'':'s'} saved for this stage. Each is listed with the application's own determination.</p>${details('Saved automatic results',rows,false,projectRow,false,true)}</div>`;}
function interactionModeMarkup(n,action=currentNextAction(),applicationOnly=false){const pending=pendingProposal(),latestRaw=latestResponseAttempt(n),latestValidation=latestResponseValidation(n),accepted=acceptedLaneChanges(n).at(-1),requests=safe(current.projectData.humanInputRequests).filter(x=>Number(x.stage)===n&&String(x.status||'OPEN').toUpperCase()==='OPEN'&&x.blocking!==false),abandoned=safe(current.projectData.responseDispositions).filter(x=>Number(x.stage)===n&&x.type==='ABANDONED_RESPONSE').at(-1),lockReason=stageLocked(n);if(pending)return `<div class="notice"><strong>Review the proposal in this application.</strong><br>The final JSON was validated, but canonical state changed: NO until you accept the complete proposal.</div>`;if((String(latestRaw?.status||'').toUpperCase()==='PRESERVED'||latestValidation&&!latestValidation.valid&&returnedFileCorrectionPending(n,latestValidation))&&returnedFileSlotsMarkup())return `<div class="notice warn"><strong>The response cannot be processed until the listed returned files are selected into their named attachment slots.</strong><br>Canonical state changed: NO. The response bytes are already preserved; do not select the response again. Select each listed file under Returned files below, then validate the response and mapped files.</div>`;if(String(latestRaw?.status||'').toUpperCase()==='DUPLICATE_RESPONSE')return latestValidation&&!latestValidation.valid?`<div class="notice danger"><strong>This is the same rejected response file.</strong><br>No new agent output was received. Export the current stage file package, send only the files in that package to the agent, and use only the new response.json returned for the current instruction. Do not reuse an earlier response or manifest.</div>`:`<div class="notice"><strong>This response is already recorded.</strong><br>No additional changes were accepted from this copy. Follow the current action for the remaining work.</div>`;if(latestValidation&&!latestValidation.valid)return `<div class="notice danger"><strong>Return a corrected final JSON.</strong><br>Canonical state changed: NO. Export the replacement stage file package, send only the files in that package to the agent, and use only the new response.json returned for that exact instruction. Do not reuse any prior instruction, manifest, or rejected response.</div>`;if(accepted){const complete=current.stages[n]?.gate?.complete,certainty=engine.stageChangeCertainty(current,n),reset=certainty.acceptedChange===accepted.changeId?safe(certainty.downstreamInvalidated):[];return `<div class="notice ${complete?'success':'warn'}"><strong>${complete?'The response is saved and this stage is complete.':'The response is saved; this stage has not passed.'}</strong><br>${complete?'Completion gate: SATISFIED.':'Completion gate: NOT SATISFIED. Follow the current action to resolve the remaining work.'}<br>Response accepted. Use the current instruction for further work.${reset.length?`<br>Later stages reset by this change: ${reset.map(stage=>String(stage).padStart(2,'0')).join(', ')}. Redo them in order.`:''}</div>`;}if(abandoned)return `<div class="notice"><strong>The pending attempt was discarded.</strong><br>Canonical accepted work changed: NO · Audit state changed: YES · New prompt required: YES. Use only the newly generated authoritative prompt; the abandoned response cannot be accepted later.</div>`;if(lockReason)return `<div class="notice warn"><strong>No external response is expected yet.</strong><br>${esc(lockReason)} Complete the prerequisite stages in order before sending a prompt or selecting a response file for this stage.</div>`;if(['RUN_APP_TESTS','CALCULATE_CONVERGENCE','CALCULATE_UNCHANGED_CONFIRMATION','CALCULATE_RELEASE','BUILD_EVIDENCE_CHAINS','FREEZE_CANDIDATE','RESERVE_RUN_BATCH','BEGIN_UNCHANGED_CONFIRMATION','FREEZE_BASELINE','REGISTER_PRODUCTION_CONTEXT','RESERVE_PRODUCT_EXECUTION'].includes(action.actionType))return `<div class="notice"><strong>Complete this control step now.</strong><br>${noticeText('Action details',action.explanation||action.heading)} Do not send an agent prompt or select the final response JSON file until the application shows a new current action.</div>`;if(action.actionType==='ATTACH_REQUIRED_FILES')return `<div class="notice warn"><strong>The required files must be supplied first.</strong><br>${noticeText('Action details',action.explanation||action.blockingReason||'Attach the exact files listed by the application.')} Do not select the final response JSON file until this file step is complete.</div>`;if(action.actionType==='HUMAN_INSPECTION')return `<div class="notice"><strong>Perform the human inspection now.</strong><br>${noticeText('Action details',action.explanation||action.heading)} Record the actual human observation in the application before any structured result is accepted.</div>`;if(applicationOnly)return `<div class="notice"><strong>No agent response file is required for this operation.</strong><br>${esc(action.heading||'Follow the current action in this application.')}</div>`;if(reviewerOperation(n)&&!currentReviewerContext(n))return `<div class="notice warn"><strong>Use a fresh independent reviewer conversation.</strong><br>Export the stage files. The application prepares the reviewer reference automatically. Send only those files to the new conversation, then select the final JSON file returned by that reviewer.</div>`;if(requests.length||n===1&&!current.stages[1].responseDraft)return `<div class="notice"><strong>Continue talking to the agent. Do not import a final response file yet.</strong><br>Do not paste the conversation into the application. Continue until the agent has enough information to return the final response file.</div>`;return `<div class="notice"><strong>One final JSON response file is now required. Select that file below.</strong><br>The application stages, hashes, re-reads, and preserves its bytes before parsing. If the response declares returned files, select those exact files into their named slots before acceptance.</div>`;}
function stabilityMarkup(n){if(![13,18,19].includes(n))return '';const iteration=engine.records(current,'iterations').filter(r=>engine.isActiveRecord(r)).at(-1),id=iteration?engine.recordId(iteration,'iterations'):null;if(!id)return '';const m=engine.executionStability(current,id),reqs=Object.values(m.requirementStability),complete=reqs.filter(x=>x.agreementRate===1).length,disagree=reqs.length-complete,violated=reqs.filter(x=>x.violated>0).length,undetermined=reqs.filter(x=>x.undetermined>0).length;return `<div class="panel"><h2 class="section-title">Execution stability</h2><div class="stage-action-strip"><span>${m.runCount}/10 runs</span><span>Complete agreement: <strong>${complete}/${reqs.length}</strong></span><span>Disagreement: <strong>${disagree}</strong></span><span>Violation: <strong>${violated}</strong></span><span>Undetermined: <strong>${undetermined}</strong></span></div>${details('New defects by run',m.newDefectsByRun,true)}</div>`;}
// Regression display (specification 39.9): every value is the engine's effective determination, never the RESULT word an
// agent returned. Failure reproduced: a pre-correction execution whose failure is sufficiently evidenced. Correction
// verified and latest applicable run: the latest later execution in the current scope. Definition: the schema's required
// fields are recorded and the engine reports no definition issue.
function regressionLifecycleMarkup(n){if(n<15)return '';const rows=engine.records(current,'regressions'),projectRow=reg=>{const id=engine.recordId(reg,'regressions'),linked=x=>String(engine.recordValue(x,'REG_ID')||x.relationships?.REG_ID||'')===id,before=x=>String(engine.recordValue(x,'PHASE')||'').toUpperCase()==='PRE_CORRECTION',established=x=>engine.effectiveDetermination('regressionExecutions',x,null,current)==='SATISFIED',failures=engine.records(current,'regressionExecutions').filter(x=>linked(x)&&before(x)),pre=failures.find(established)||failures.at(-1),post=engine.recordsForCurrentScope(current,'regressionExecutions').filter(x=>linked(x)&&!before(x)).at(-1);return {regression:id,definition:schema.RECORD_SCHEMAS.regressions.required.every(name=>String(engine.recordValue(reg,name)??'').trim())&&!engine.deferredDefinitionIssues(current,reg,'regressions').length?'COMPLETE':'INCOMPLETE',failureReproduced:pre&&established(pre)?'YES':'NO',preCorrectionEvidence:pre?safe(pre.evidenceRefs).join(', ')||engine.recordValue(pre,'EVIDENCE_ID')||'MISSING':'MISSING',correctionVerified:post&&established(post)?'YES':'NO',latestApplicableRun:post?engine.recordId(post,'regressionExecutions'):'NONE',permanentStatus:engine.recordValue(reg,'ACTIVE_RETIRED_STATE')||'ACTIVE'};};return rows.length?`<div class="panel"><h2 class="section-title">Regression lifecycle</h2>${details('Permanent regressions',rows,n===15,projectRow,false,true)}</div>`:'';}
function contradictionMarkup(){const c=engine.detectCurrentContradictions(current);return c.length?`<div class="notice danger" id="contradiction-warning"><strong>Current evidence is contradictory.</strong><br>Release acceptance is impossible until these contradictions are resolved.${c.some(x=>x.type==='DETERMINISTIC_MEANING_CONFLICT'||x.type==='MEANING_ADVERSARIAL_CONFLICT')?'<br>A violated result is failure evidence in its own right. Where the passing and the violated result come from different tests, do not reconcile them: correct the product through root cause and controlled correction, and the entry clears when the corrected product is verified.':''}${details('Contradictions',c,true)}</div>`:'';}
function evidenceExplanationMarkup(n){if(n!==29)return '';const rows=engine.records(current,'evidenceChains');return rows.length?`<div class="panel"><h2 class="section-title">Why the application believes each requirement is established</h2>${details('Proposition support',rows,true,chain=>engine.evidenceChainExplanation(current,chain))}</div>`:'';}

function rootCauseCorrectionMarkup(n){
  if(n!==16)return '';
  const plan=engine.stage16CorrectionPlan(current),tone=plan.actionType==='BLOCKED'?'warn':plan.actionType==='NO_SPECIFICATION_CHANGE'?'success':'',rows=safe(plan.items).map(item=>({defect:item.defectId||'UNKNOWN',earliestDefectiveLayer:item.earliestDefectiveLayer||'UNKNOWN',rootCause:item.rootCause||'UNKNOWN',requiredAction:item.requiredAction,downstreamWork:item.downstreamInvalidation||'Application determines this from accepted correction scope.'}));
  return `<div class="panel" id="root-cause-correction"><h2 class="section-title">${esc(plan.heading)}</h2><p class="section-intro">Stage 16 fixes the earliest thing that caused each confirmed defect. Do not patch a downstream output merely because that is where the failure became visible.</p><div class="notice ${tone}"><strong>What happens now</strong><br>${noticeText('Correction details',plan.explanation)}</div>${rows.length?details('Current root-cause correction plan',rows,true):'<div class="empty-state">No current evidence-supported root cause is available yet.</div>'}<div class="notice"><strong>The application handles the control work.</strong><br>You do not choose canonical IDs, version numbers, hashes, invalidation targets, or rerun scope. If human authority is genuinely required, the app asks only for that decision; otherwise the correction follows the validated Stage 16 response path.</div></div>`;
}



function suppliedFileMaterialLabels(){
  const raw=String(current?.job?.SUPPLIED_MATERIALS_INVENTORY||'').trim();
  if(!raw)return [];
  const fileType=/FILE|ARTIFACT|ATTACHMENT|ZIP|ARCHIVE|DIRECTORY|FOLDER/i;
  const nonFileType=/^(MESSAGE|TEXT|PROMPT|USER_MESSAGE|CHAT)$/i;
  try{
    const parsed=JSON.parse(raw),items=Array.isArray(parsed)?parsed:[parsed];
    return items.flatMap(item=>{
      if(!item||typeof item!=='object')return [];
      const type=String(item.type||item.materialType||item.kind||'').trim();
      if(nonFileType.test(type))return [];
      const label=String(item.exactNameOrReference||item.filename||item.fileName||item.name||item.description||'').trim();
      const looksFile=fileType.test(type)||/\.(zip|pdf|docx?|xlsx?|csv|json|png|jpe?g|svg|txt|md|gz|tar|7z)$/i.test(label);
      return looksFile&&label?[label]:[];
    });
  }catch{}
  const quoted=raw.match(/(?:zip|archive|file|attachment)\s+(?:file\s+)?[“"']?\s*([^”"'\n;]+?)(?=[”"']|$)/i);
  if(quoted?.[1])return [quoted[1].trim()];
  const named=raw.match(/([^\n;,]+\.(?:zip|pdf|docx?|xlsx?|csv|json|png|jpe?g|svg|txt|md|gz|tar|7z))/i);
  return named?.[1]?[named[1].trim()]:[];
}
function stageArtifactHelpText(n){
  const supplied=suppliedFileMaterialLabels();
  const rawSupplied=String(current?.job?.SUPPLIED_MATERIALS_INVENTORY||'').trim();
  let hasNonMessageSuppliedMaterial=false;
  if(rawSupplied&&!/^(UNKNOWN|NONE|NOT APPLICABLE)$/i.test(rawSupplied)){
    try{
      const parsed=JSON.parse(rawSupplied),items=Array.isArray(parsed)?parsed:[parsed];
      hasNonMessageSuppliedMaterial=items.some(item=>{
        if(!item||typeof item!=='object')return true;
        const type=String(item.type||item.materialType||item.kind||'').trim();
        return !/^(MESSAGE|TEXT|PROMPT|USER_MESSAGE|CHAT)$/i.test(type);
      });
    }catch{hasNonMessageSuppliedMaterial=true;}
  }
  if((n===1||n===2)&&(supplied.length||hasNonMessageSuppliedMaterial)){
    const names=supplied.join('; ');
    if(n===1)return names
      ?`Include the supplied project artifact(s) with the Stage 01 prompt if ChatGPT does not already have them in this chat: ${names}.`
      :'Include the supplied project artifact(s) with the Stage 01 prompt if ChatGPT does not already have those files in this chat.';
    return 'Stage 02 researches independent external sources. Supplied project artifacts are not required for this stage.';
  }
  const later={
    10:'Include the exact candidate component files selected for the freeze if this operation must inspect their bytes.',
    11:'Include the exact frozen candidate package required for the selected run.',
    12:'Include the exact run output, candidate files, test fixtures, or other artifacts required by the accepted test definitions.',
    17:'Include the exact corrected candidate/package and any test artifacts required by the selected operation.',
    19:'Include the exact unchanged frozen candidate/package and any test or regression artifacts required by the confirmation operation.',
    20:'Include the exact approved component files being frozen into the production baseline when byte inspection is required.',
    21:'Include the exact approved baseline files/materials used to generate the finished product.',
    22:'Include the exact finished-product files and any deterministic test artifacts required by the accepted tests.',
    23:'Include the exact finished-product files being reviewed and any source/requirement artifact whose content is required for the meaning comparison.',
    24:'Include the exact finished-product files under adversarial review and any required regression fixtures or supporting artifacts.',
    25:'Include every exact delivery file and rendered or packaged representation that must be inspected.',
    26:'Include the exact finished-product or evidence artifacts this reconciliation operation must inspect.',
    27:'Include the exact product/evidence artifacts required for the release-gate determination when that determination depends on their contents.',
    28:'No files are handed over: the application rehashes the stored bytes of the current delivery candidate.'
  };
  return later[n]||'';
}
// The hand-off steps are shown only while the displayed structured action of the selected stage is an external
// hand-off, and the only files listed are the ones that action names. Any other action gets one line saying so.
function updateStageHelp(){
  const row=$('#stage-artifact-help');if(!row)return;
  const stage=Number(current?.activeStage||1);let action=null;try{action=current?displayedStageAction(stage):null;}catch{}
  const handoff=!action||(['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE','AI_REVIEW','EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM'].includes(action.actionType)&&!action.completedStage),names=action&&handoff?safe(action.filesToSend).map(item=>String(item?.filename||item?.artifactId||'')).filter(Boolean):[],steps=$('#stage-handoff-help'),local=$('#stage-local-help');
  if(steps)steps.hidden=!handoff;
  if(local){local.hidden=handoff;local.textContent=handoff?'':action.completedStage?`Current action: ${action.heading||action.actionType}. Nothing is required at this stage. The hand-off steps appear here when the current action is an external hand-off.`:`Current action: ${action.heading||action.actionType}. This action is not an external hand-off: do not export or send stage files and do not select a response file for it. Follow the current action shown in the application. The hand-off steps appear here when the current action is an external hand-off.`;}
  row.hidden=!names.length;
  row.innerHTML=names.length?`<strong>Files the current action names for this hand-off.</strong> ${esc(names.join('; '))}`:'';
}

function reviewerContextMarkup(){return '';}
function stagePurposeMarkup(n){const text={4:'The application supplies the complete Stage 04 obligation manifest from the current User Job Input, accepted Stage 01 capture, and accepted Stage 03 research. No original Stage 01 intent file is required here. If required upstream canonical data is incomplete, this stage remains unavailable until the deficient earlier stage is completed.',6:'AI is creating verification tests now. Test definition is not execution.',7:'Invalid examples are being created and actually checked so a validator cannot appear reliable without rejecting known-invalid cases.',10:'Select the exact verified files that make up this candidate. The application freezes their identities and hashes.',11:'The same frozen candidate is executed 10 times in independent fresh contexts.',12:'Each run is checked against the stored tests. Verifiers must remain independent from the generating run.',15:'Every confirmed defect becomes a permanent regression: definition, reproduced failure, later correction proof, and active future protection remain distinct.',16:'Fix the earliest controlled thing that caused each confirmed defect. The application preserves the old version, handles IDs/versions/hashes, and determines what must be repeated. Execution-only failures do not trigger unsupported specification edits.',17:'The corrected candidate is rerun through the complete ten-execution verification loop.',19:'The unchanged final candidate is rerun in ten new contexts to confirm stability without changing the candidate.',21:'The approved final product is created from the baseline. These exact stored output bytes become the product under test.',22:'The exact finished-product bytes are checked by the executor declared in each deterministic test. The application never invents execution that did not occur.',23:'Requirements needing meaning judgment go to an independent reviewer with only the context needed for that comparison.',24:'The finished product is deliberately challenged for failures and regressions without feeding the reviewer prior conclusions.',25:'The exact frozen delivery-candidate set is being opened and visually or package inspected.',26:'Process evidence and product evidence are reconciled as separate propositions.',27:'The application calculates whether release is allowed. Neither the agent nor the operator sets the release state.',28:'No external agent response is used here. Open Release control and tap Verify stored candidate bytes; the application rehashes the stored delivery candidate and compares byte size and SHA-256 before authorization.',29:'The application proves every mandatory requirement has a current structural evidence chain and evidence capable of proving the proposition.'}[n];const primary=displayedStageAction(n),automatic=n===22&&nativeStage22Tests().length&&!(primary.actionType==='RUN_APP_TESTS'&&primary.primaryButton)?`<div class="button-row"><button class="primary" id="run-native-tests" type="button">Run ${nativeStage22Tests().length} automatic test${nativeStage22Tests().length===1?'':'s'}</button></div>`:'';return text?`<div class="notice"><strong>This stage</strong><br>${esc(text)}${n===28?'<div class="button-row"><button class="primary" type="button" data-view="Release">Open release controls</button></div>':''}${automatic}</div>`:automatic;}
function provenanceAnchor(kind,id){return `provenance-${kind}-${String(id||'UNKNOWN').replace(/[^A-Za-z0-9_-]+/g,'-')}`;}
function provenanceLink(kind,id,label){const href=safeLinkTarget('#'+provenanceAnchor(kind,id),{kind:'FRAGMENT'});return href?`<a href="${esc(href)}">${label}</a>`:'';}
function provenanceMarkup(n){
  let count=0;
  for(const manifest of safe(current.projectData.extractionManifests)){
    if(Number(manifest.stage)===n)count+=safe(manifest.entries||manifest.changes).length;
  }
  if(!count)return '';
  const id=String(++detailSequence);detailViews.set(id,{kind:'markup',offset:0,value:offset=>provenanceContents(n,offset,count)});
  return `<details class="record-card" id="provenance-navigation" data-detail-id="${id}" tabindex="-1"><summary>Provenance navigation<span>${count} traces</span></summary><div class="record-body"></div></details>`;
}
function provenanceTargets(records,ids,identify,active){
  const found=new Map();
  // The former lookup kept the last matching record for each identity.
  for(let index=records.length-1;index>=0&&found.size<ids.size;index--){
    const record=records[index],id=String(identify(record)||'');
    if(ids.has(id)&&!found.has(id)&&(!active||active(record)))found.set(id,record);
  }
  return found;
}
function provenanceContents(n,offset,total){
  const usedRaw=new Set(),usedPrompts=new Set(),usedEvidence=new Set(),traceRows=[];
  let skip=offset;
  for(const manifest of safe(current.projectData.extractionManifests)){
    if(Number(manifest.stage)!==n)continue;
    const entries=safe(manifest.entries||manifest.changes);
    if(skip>=entries.length){skip-=entries.length;continue;}
    const end=Math.min(entries.length,skip+DATA_VIEW_LIMITS.pageRecords-traceRows.length);
    for(let index=skip;index<end;index++){
      const entry=entries[index],rawId=String(manifest.rawResponseId||manifest.RAW_RESPONSE_ID||''),promptId=String(manifest.promptIdentity?.instructionId||manifest.promptId||manifest.PROMPT_ID||''),evidenceIds=safe(entry.evidenceIds).map(String);
      traceRows.push({m:manifest,e:entry,rawId,promptId,evidenceIds});
      if(rawId)usedRaw.add(rawId);
      if(promptId)usedPrompts.add(promptId);
      for(const id of evidenceIds)usedEvidence.add(id);
    }
    if(traceRows.length===DATA_VIEW_LIMITS.pageRecords)break;
    skip=0;
  }
  if(!traceRows.length)return '';
  const data=current.projectData;
  const rawById=provenanceTargets(safe(data.rawResponses),usedRaw,row=>row.rawResponseId);
  const promptById=provenanceTargets(safe(data.generatedPrompts),usedPrompts,row=>row.instructionId||row.promptId);
  const evidenceById=provenanceTargets(safe(data.evidenceRecords),usedEvidence,row=>engine.recordId(row,'evidenceRecords'),engine.isActiveRecord);
  const cards=traceRows.map(({m,e,rawId,promptId,evidenceIds})=>{const name=`${e.canonicalCollection||e.canonicalRecordType||''}/${e.canonicalRecordId||''}/${e.canonicalField||e.canonicalRelationship||''}`;const links=[rawId&&rawById.has(rawId)?provenanceLink('raw',rawId,'Preserved raw response'):'',promptId&&promptById.has(promptId)?provenanceLink('prompt',promptId,'Controlling prompt'):'',...evidenceIds.filter(id=>evidenceById.has(id)).map(id=>provenanceLink('evidence',id,`Evidence ${esc(id)}`))].filter(Boolean).join(' · ');return `<details class="record-card provenance-trace"><summary>${esc(name)}<span>Trace</span></summary><div class="record-body"><p class="section-intro">Canonical field → extraction manifest → exact response pointer → preserved raw response → controlling prompt → canonical evidence.</p><p class="compact-provenance-targets">Preserved raw response: ${esc(rawId||'NONE')} · Controlling prompt: ${esc(promptId||'NONE')} · Canonical evidence: ${esc(evidenceIds.length?evidenceIds.join(', '):'NONE')}</p>${details('Extraction manifest and response pointer',{manifestId:m.manifestId,responsePointer:e.jsonPointer||e.JSON_POINTER_IN_RESPONSE||'',rawResponseId:rawId||'NONE',promptId:promptId||'NONE',evidenceIds},true)}${links?`<div class="notice provenance-links">${links}</div>`:'<div class="notice warn">One or more provenance targets are unavailable for this trace.</div>'}</div></details>`;});
  const rawLookups=[...usedRaw].map(id=>rawById.get(id)).filter(Boolean).map(raw=>`<div id="${esc(provenanceAnchor('raw',raw.rawResponseId))}">${details(`Preserved raw response — ${raw.rawResponseId}`,raw)}</div>`).join('');
  const promptLookups=[...usedPrompts].map(id=>promptById.get(id)).filter(Boolean).map(prompt=>{const id=prompt.instructionId||prompt.promptId;return `<div id="${esc(provenanceAnchor('prompt',id))}">${details(`Controlling prompt — ${id}`,prompt)}</div>`;}).join('');
  const evidenceLookups=[...usedEvidence].map(id=>evidenceById.get(id)).filter(Boolean).map(record=>{const id=engine.recordId(record,'evidenceRecords');return `<div id="${esc(provenanceAnchor('evidence',id))}">${details(`Canonical evidence — ${id}`,record)}</div>`;}).join('');
  return `<p class="section-intro">Each accepted field points to its exact saved provenance. Records load when opened.</p>${cards.join('')}<details class="record-card provenance-targets"><summary>Provenance source records<span>${usedRaw.size+usedPrompts.size+usedEvidence.size}</span></summary><div class="record-body">${rawLookups}${promptLookups}${evidenceLookups}</div></details>${total>DATA_VIEW_LIMITS.pageRecords?`<div class="button-row"><button data-provenance-page="${Math.max(0,offset-DATA_VIEW_LIMITS.pageRecords)}"${offset===0?' disabled':''}>Previous traces</button><span>${offset+1}–${Math.min(total,offset+DATA_VIEW_LIMITS.pageRecords)} of ${total}</span><button data-provenance-page="${offset+DATA_VIEW_LIMITS.pageRecords}"${offset+DATA_VIEW_LIMITS.pageRecords>=total?' disabled':''}>Next traces</button></div>`:''}`;
}
function mobileAcceptanceMarkup(n){if(Number(n)!==30)return '';const target=acceptanceSession?.target||null,probe=acceptanceSession?.probe||null,receipts=safe(acceptanceSession?.receipts),measurements=acceptanceSession?.measurements||{};return `<div class="panel" id="mobile-acceptance-panel"><h2 class="section-title">Physical iPhone Safari acceptance</h2><p class="section-intro">Load the pinned target and create its disposable test project on the physical iPhone. Perform the file operations, select exported copies to verify their bytes, and capture the probe and receipts. The initial project backup and storage observations are saved before the acceptance journey. Device observations remain attributed to the pinned performer.</p>${mobileDeviceFactsMarkup()}<div class="field full"><label for="mobile-acceptance-target-json">Pinned mobile acceptance target JSON</label><textarea id="mobile-acceptance-target-json" class="code-text" spellcheck="false">${target?esc(JSON.stringify(target,null,2)):''}</textarea></div><div class="field full"><span class="group-label">Performer statement</span><label for="mobile-physical-device-assertion" style="display:grid;grid-template-columns:44px minmax(0,1fr);gap:10px;align-items:center"><input id="mobile-physical-device-assertion" type="checkbox" style="width:44px;height:44px;margin:0"><span>I am the pinned performer and I personally confirm this is the actual iPhone in Safari.</span></label><label for="mobile-evidence-references">Where your screenshots or screen recordings are kept, one per line</label><textarea id="mobile-evidence-references" spellcheck="false"></textarea><span class="help">Tick the statement only after personally confirming this is the actual iPhone in Safari; the application never ticks it. Name your actual screenshots or recordings. Make both entries last, immediately before exporting: capturing receipts, running the probe or verifying a file redraws this panel and clears them. The application adds the pinned challenge, performer, identity assurance and device facts exactly as the target froze them, including permitted UNKNOWN values, with the evidence basis HUMAN_OBSERVATION. A changed pinned fact requires a new target. The application supplies preparation, receipts, runtime findings, measurements and the capability probe.</span></div><div class="record-rows">${field('Acceptance mode challenge',probe?.challenge||'Not recorded')}${field('Capability probe',probe?.result||'NOT RECORDED')}${field('Application receipts',`${receipts.length} recorded`)}</div><details class="record-card"><summary>Record application-observable acceptance checks<span>Required before export</span></summary><div class="record-body"><div class="button-row"><button type="button" id="record-mobile-acceptance-receipt">Verify and capture application acceptance receipts</button></div><div class="notice">Measurements are calculated from the current DOM and runtime; operator-entered values are not accepted.</div><div class="button-row"><button type="button" id="record-mobile-acceptance-measurements">Calculate and capture observed measurements</button></div></div></details><div class="button-row"><button type="button" id="start-mobile-acceptance-project">Create pinned test project</button><button type="button" id="run-mobile-capability-probe">Run MOBILE_CAPABILITY_PROBE</button><button class="primary" type="button" id="export-mobile-acceptance-evidence">Export mobile-acceptance-evidence.json</button></div><details class="record-card"><summary>Capability file operations<span>Before response ingestion</span></summary><div class="record-body"><p class="section-intro">Export each member, then select its exported copy in the matching control. Export a complete backup using Project actions and restore that exact file using Import. Run the capability probe again to verify all results before beginning the acceptance journey.</p>${['RESPONSE','RETURNED','MANIFEST'].map(role=>`<div class="field full"><button type="button" data-mobile-probe-export="${role}">Export ${role.toLowerCase()} capability file</button><label for="mobile-probe-${role}">Select exported ${role.toLowerCase()} capability file</label><input id="mobile-probe-${role}" data-mobile-probe-file="${role}" type="file"></div>`).join('')}</div></details><div class="field full"><label for="mobile-export-check">Verify a file exported during this session</label><input id="mobile-export-check" type="file"><span class="help">Select the downloaded stage files package or artifact from Files. Selecting the stage files package also reads its instruction and attachment manifest back out of that file and records them. Matching stored metadata alone does not establish a successful file export.</span></div><div class="notice warn">The exported evidence is checked against the pinned deployment before physical acceptance is recorded.</div></div>`;}
function workflow(){
 // Inside render the screen is part of render's synchronous build: share its scope, so the markup and the stage
 // help render adds after it read the same action per stage. Called alone, the screen is its own build.
 const previous=presentationActions;presentationActions=previous||new Map();
 try{return workflowMarkup();}finally{presentationActions=previous;}
}
function workflowMarkup(){const n=current.activeStage,d=core.STAGES[n-1],s=current.stages[n],lock=stageLocked(n),locked=Boolean(lock)&&s.status!=='COMPLETE',registration=selectedOperationRegistration(n),executionBlock=registration?.executionBlock,savedPrompt=executionBlock?null:currentPromptRecord(n),prompt=savedPrompt?.prompt||currentStagePrompt(n),applicationOnlyInteraction=registration?.executorClass!=='EXTERNAL_AGENT',responseLocked=locked||applicationOnlyInteraction||Boolean(executionBlock),latestValidation=latestResponseValidation(n),retryPreview=!savedPrompt&&latestValidation&&!latestValidation.valid,promptIntro=locked?'This future stage is inspectable, but no controlling instruction is available until every prerequisite stage is complete.':applicationOnlyInteraction?(n===28?'No external instruction is used at Stage 28. Use Release control for the application-owned byte comparison.':displayedStageAction(n).actionType==='BUILD_EVIDENCE_CHAINS'?'No external instruction is used while the application constructs the current canonical evidence chains. Build the chains first; only unresolved missing evidence may later require an agent investigation.':displayedStageAction(n).actionType==='CALCULATE_RELEASE'?'No external instruction is used while the application calculates the release determination from current evidence. No agent or human may select the release state.':'No external instruction is used for the current application control step. Complete the current application action shown above first. If external agent work is required afterward, the application will expose a new current controlling instruction.'):savedPrompt?(instructionRegenerated(n,savedPrompt)?'Regenerated and saved for the remaining work. This exact saved instruction is ready to export.':'This exact saved instruction is the controlling request. Its identity and strict response contract are embedded below.')+(latestValidation&&!latestValidation.valid?(returnedFileCorrectionPending(n,latestValidation)?' Keep this exact instruction and response.json. Select the returned files in their named slots, then validate them below.':pendingInstructionUnchanged(n)?unchangedInstructionGuidance(n):' Export the updated stage file package, then send only the files in that package to the agent. Use only the new response.json returned for this instruction.'):''):retryPreview?'Updated correction instruction preview. The latest validation failure is included automatically. Export the updated stage file package, send only the files in that package to the agent, and do not reuse any earlier package or response; only the committed instruction identity is controlling.':'This is an unsaved preview. Export the stage file package before sending anything to an agent; only the committed instruction identity is controlling.';return `<div class="panel"><div class="stage-nav"><button data-stage="${Math.max(1,n-1)}" aria-label="Previous stage">‹</button><select id="stage-picker">${core.STAGES.map(x=>`<option value="${x.number}"${x.number===n?' selected':''}>${String(x.number).padStart(2,'0')} — ${esc(stageDisplayTitle(x))}</option>`).join('')}</select><button data-stage="${Math.min(30,n+1)}" aria-label="Next stage">›</button></div></div><div class="hero stage-hero"><div class="hero-top"><div><h2>Stage ${String(n).padStart(2,'0')} — ${esc(stageDisplayTitle(d))}</h2><p>${esc(d.result)}</p></div><span class="status ${statusClass(stageStatusText(n))}">${esc(stageStatusText(n))}</span></div><div class="stage-action-strip"><span>${esc(label(currentStateText(n,displayedStageAction(n))))}</span><span>${esc(displayedStageAction(n).heading||displayedStageAction(n).actionType)}</span></div></div>${nextActionMarkup(true,n)}${nativeResultMarkup(n)}${!responseLocked&&gptAvailable(n)?'<div class="panel"><button type="button" id="send-gpt">Send to GPT</button><p class="help">Review these files first. CLRT can send them to OpenAI and check the returned JSON for you. API charges may apply.</p></div>':''}${stageContinuationErrors.has(current.job.JOB_ID)?`<div class="notice danger">${esc(stageContinuationErrors.get(current.job.JOB_ID))}</div>`:''}${mobileAcceptanceMarkup(n)}${locked?`<div class="notice warn">${esc(lock)}</div>`:''}${stagePurposeMarkup(n)}${reviewerContextMarkup(n,locked)}${n===1?'<div class="notice"><strong>Talk with the agent before the final response file.</strong> Answer needed questions in ChatGPT and stay there until the agent has enough information and returns response.json. Return to this app and select that exact file; use the app clarification controls only when an unresolved fallback question is explicitly shown here.</div>':''}${humanStageMarkup(n,locked)}${clarificationMarkup(n,locked)}${operationMarkup(n,locked)}${runBatchMarkup(n)}${executionBlock?`<div class="notice warn" id="execution-guidance" tabindex="-1"><strong>Scheduled execution is blocked.</strong><br>${esc(executionBlock)}</div>`:testExecutionGuidanceMarkup(n)}${stabilityMarkup(n)}${regressionLifecycleMarkup(n)}${rootCauseCorrectionMarkup(n)}${contradictionMarkup()}${evidenceExplanationMarkup(n)}${executionBlock?'':interactionModeMarkup(n,displayedStageAction(n),applicationOnlyInteraction)}<div class="panel" id="prompt-heading" tabindex="-1"><div class="prompt-heading-row"><h2 class="section-title">Generated instruction</h2><button id="collapse-prompt" class="compact-button" type="button" aria-controls="generated-prompt" aria-expanded="true" hidden>Collapse preview</button></div><p class="section-intro">${executionBlock?'Resolve the scheduled test blocker before requesting an instruction.':promptIntro}</p><pre class="prompt expandable-prompt" id="generated-prompt" tabindex="0">${esc(prompt.slice(0,DATA_VIEW_LIMITS.promptCharacters))}</pre>${prompt.length>DATA_VIEW_LIMITS.promptCharacters?'<p class="help">Preview limited for device memory. Export instructions to read the complete exact text.</p>':''}<div class="prompt-toolbar"><span class="prompt-meta">${prompt.length.toLocaleString()} characters · ${savedPrompt?'saved controlling instruction':responseLocked?'no instruction is exported for this step':'unsaved preview, not the exported instruction'}</span><div class="button-row"><button id="toggle-prompt" aria-controls="generated-prompt" aria-expanded="false">Expand preview</button></div></div>${promptContextMarkup(responseLocked?null:savedPrompt||currentPromptPreview(n))}<details class="record-card"><summary>Instruction tools<span>Optional</span></summary><div class="record-body"><div class="button-row"><button id="save-prompt"${responseLocked?' disabled':''}>Save instruction</button><button id="copy-prompt"${responseLocked?' disabled':''}>Copy authorized instruction</button><button id="review-handoff"${responseLocked?' disabled':''}>Review sharing permissions</button></div></div></details></div>${pendingProposal()?'':validationMarkup(n)}<div class="panel" id="response-heading" tabindex="-1"><h2 class="section-title">Returned agent response</h2><p class="section-intro">${executionBlock?'Resolve the blocker before selecting a response file.':locked?'No response belongs to this stage yet. Complete every prerequisite stage first; do not send a prompt or paste JSON for this stage.':applicationOnlyInteraction?(n===28?'No agent response belongs to Stage 28. Complete the byte-identity comparison in Release control.':displayedStageAction(n).actionType==='BUILD_EVIDENCE_CHAINS'?'No agent response belongs to the application-owned evidence-chain construction step. Build the canonical chains first; if the application then identifies a missing link, use the new current Stage 29 investigation instruction for only that missing evidence.':displayedStageAction(n).actionType==='CALCULATE_RELEASE'?'No agent response belongs to the application-owned release calculation step. Calculate the release determination first.':'No agent response belongs to the current application control step. Complete the application action shown above first. If external work is required afterward, use only the new current instruction the application generates.'):String(s.status||'').toUpperCase()==='COMPLETE'&&Number(n)<canonicalCurrentStage()?'This stage contains accepted work in the active project version. Any permitted replacement requires validation and review before it changes that work.':'After the external conversation is complete, select the exact response.json file returned for this instruction. The application stages, hashes, read-back verifies, and preserves those exact bytes before parsing; canonical project records remain unchanged until validation and any required proposal acceptance complete. If the response declares returned files, select those exact files into their named controls or select the ZIP bundle returned under this instruction’s manifest contract. Never reattach the original Stage 01 intent file merely to rediscover accepted semantics; later stages consume canonical captured authority and upstream records.'}</p><div class="field full"><label for="response-json-file">Response JSON file or ZIP bundle</label><input id="response-json-file" type="file" accept="application/json,.json,application/zip,.zip"${responseLocked?' disabled':''}><span class="help">${responseLocked?'Response selection is unavailable for this operation.':'Select response.json, or a ZIP containing manifest.json, response.json and the declared returned files. The current instruction defines the bundle contract. Original bytes are preserved; every returned file is verified against its named slot.'}</span></div><div class="stage-output-hint"><span>Authoritative content: response.json and its named returned files.</span><span id="response-file-status">${esc(responseSelectionLabel(n))}</span></div><div class="button-row"><button class="primary" id="process-response-file"${responseLocked?' disabled':''}>Stage and validate response file</button></div><details class="record-card response-text-fallback"><summary>Diagnostic text fallback<span>Nonauthoritative</span></summary><div class="record-body"><p class="section-intro">Use only when file selection is unavailable for accessibility or diagnostics. The text is first materialized as an application-generated response-file Blob and then sent through the same byte-staging path; it receives no weaker validation.</p><textarea class="code-text stage-output" id="stage-output"${responseLocked?' disabled':''}>${esc(typeof s.responseDraft==='string'?s.responseDraft:'')}</textarea><div class="button-row"><button id="materialize-response-fallback"${responseLocked?' disabled':''}>Materialize and validate fallback</button></div></div></details><details class="record-card response-actions"><summary>Response actions<span>Optional</span></summary><div class="record-body"><div class="button-row"><button type="button" id="clear-response"${responseLocked?' disabled':''}>Clear unsaved response</button>${pendingProposal()?'<button type="button" id="discard-pending-attempt">Discard pending attempt</button>':''}${latestValidation&&!latestValidation.valid?'<button type="button" id="prepare-replacement-attempt">Prepare replacement attempt</button>':''}</div><p class="section-intro">Clearing or discarding here does not accept, reject, or alter canonical evidence. Preserved raw audit records remain preserved. Canonical state changed: NO.</p></div></details></div>${returnedFileSlotsMarkup()}${proposalMarkup(n)}${stageConfirmationMarkup(n,locked)}${acceptedStageMarkup(n)}${artifactControlMarkup(n,locked)}${provenanceMarkup(n)}${controls(d,locked)}`;}
function records(){const d=current.projectData,groups=[['Original user-entered data',d.userEntered],['Stage records',d.stageRecords],['Generated instructions',d.generatedPrompts],['Raw agent responses',d.rawResponses],['Parsed proposals',d.responseProposals],['Validation reports',d.responseValidations],['Accepted canonical changes',d.acceptedChanges],['Rejected responses',d.rejectedResponses],['Extraction manifests',d.extractionManifests],['Human input requests',d.humanInputRequests],['Human input answers',d.humanInputAnswers],['Stage confirmations',d.stageConfirmations],['Generated outputs',d.generatedOutputs],['Output receipts',d.outputReceipts],['External sources',d.sources],['Source conflicts',d.sourceConflicts],['Research',d.research],['Candidate requirements',d.candidateRequirements],['Requirements',d.requirements],['Tests',d.tests],['Failure tests',d.failureTests],['Production instructions',d.instructions],['Instruction reviews',d.preflightRecords],['Fresh contexts',d.freshContexts],['Candidate freezes',d.candidateFreezes],['Iterations',d.iterations],['Run records',d.runs],['Verification records',d.verification],['Cross-run comparisons',d.comparisons],['Defects',d.defects],['Root causes',d.rootCauses],['Regressions',d.regressions],['Changes and invalidations',d.changes],['Blockers',d.blockers],['Convergence',d.convergenceRecords],['Confirmation',d.confirmationRecords],['Baselines',d.baselines],['Products',d.products],['Deterministic verification',d.deterministicResults],['Independent meaning review',d.meaningResults],['Adversarial review',d.adversarialResults],['Representation inspections',d.representationInspections],['Process audits',d.processAudits],['Product audits',d.productAudits],['Release gate reviews',d.releaseGateReviews],['Release records',d.releaseRecords],['Artifact identity records',d.artifactIdentities],['Evidence investigations',d.evidenceInvestigations],['Evidence chains',d.evidenceChains],['Permanent registry',d.permanentRegistry],['New-job reset records',d.newJobResets],['History',d.history],['Migration archives',d.migrationArchives],['Recovered original projects',d.recoveredProjects]];return `<div class="panel"><h2 class="section-title">Complete project record</h2><p class="section-intro">All actual User Job Input, prompts, raw responses, accepted canonical records, evidence, decisions, release records, and retained failures remain inspectable.</p><div class="record-stack">${groups.filter(([,v])=>v&&(!(Array.isArray(v))||v.length)&&(!(typeof v==='object'&&!Array.isArray(v))||Object.keys(v).length)).map(([n,v])=>details(n,v)).join('')}</div></div>`;}
async function verifiedCanonicalArtifact(artifactId,blockedAction='Download'){const id=String(artifactId||''),canonical=engine.records(current,'artifacts').find(record=>engine.recordId(record,'artifacts')===id&&engine.isActiveRecord(record));if(!canonical)throw new Error('The selected canonical artifact is missing or inactive.');if(String(engine.recordValue(canonical,'AVAILABILITY')||'').toUpperCase()!=='BYTES_PERSISTED_AND_VERIFIED')throw new Error('The selected artifact does not have application-verified stored bytes.');const stored=await projectStore.getArtifact(id);if(!stored||String(stored.jobId)!==String(current.job.JOB_ID))throw new Error('The exact stored artifact bytes are unavailable for this project.');const actualSize=stored.blob.size,actualSha256=await globalThis.closedLoopHash.sha256Bytes(stored.blob),expectedSha256=String(engine.recordValue(canonical,'SHA256')||''),expectedSize=Number(engine.recordValue(canonical,'BYTE_SIZE')),expectedFilename=String(engine.recordValue(canonical,'FILENAME')||stored.filename||id);if(actualSize!==expectedSize||actualSha256!==expectedSha256||String(stored.sha256)!==expectedSha256||Number(stored.byteSize)!==expectedSize||String(stored.filename)!==expectedFilename)throw new Error(blockedAction==='Download'?'Stored bytes no longer match the canonical filename, byte size, and SHA-256. Download was blocked.':`Stored bytes no longer match the canonical filename, byte size, and SHA-256. ${blockedAction} was blocked.`);return {...stored,filename:expectedFilename};}
async function downloadCanonicalArtifact(artifactId){const stored=await verifiedCanonicalArtifact(artifactId);downloadBlob(stored.blob,stored.filename);await recordMobileExport('ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED',stored.blob,stored.filename);announce('verified artifact ready for transfer: '+stored.filename);}
// Section 39.17 inline preview. Only verified stored bytes are read; text is shown through textContent, never as
// markup. Opening a preview writes nothing and records nothing; its status is derived from the current project.
const PREVIEW_CONTRACT=Object.freeze({renderer:'closed-loop-text-preview/1',maxBytes:65536,maxLines:1000});
const PREVIEW_MEDIA_TYPES=Object.freeze(['text/plain','application/json','text/csv','text/html','image/svg+xml']),PREVIEW_EXTENSIONS=Object.freeze(['txt','md','log','json','csv','html','htm','svg']);
let openFilePreview=null;
function previewStatus(record,artifactId){
  const delivery=engine.recordsForCurrentScope(current,'deliveryRecords').filter(r=>recordValue(r,'DELIVERY_STATE')==='AUTHORIZED').at(-1);
  if(delivery&&safe(recordValue(delivery,'AUTHORIZED_ARTIFACT_IDS')).map(String).includes(String(artifactId)))return 'Authorized for delivery';
  // The artifact's recorded stage, read as the engine reads an artifact's owning stage (stageContext): stage, STAGE,
  // fields.STAGE or lineage.stage, a "STAGE NN" form included.
  const stage=Number(String(record?.stage??record?.STAGE??record?.fields?.STAGE??record?.lineage?.stage??'').replace(/^STAGE\s+/i,''));
  return current.stages?.[stage]?.status==='COMPLETE'?'Accepted in this project':'Provisional: not yet accepted';
}
async function filePreviewView(artifactId){
  const id=String(artifactId||''),record=engine.records(current,'artifacts').find(item=>engine.recordId(item,'artifacts')===id&&engine.isActiveRecord(item)),base={artifactId:id,filename:String(engine.recordValue(record,'FILENAME')||id),version:String(engine.recordValue(record,'VERSION')||''),revision:Number(current.revision||0),renderer:PREVIEW_CONTRACT.renderer};
  let stored;try{stored=await verifiedCanonicalArtifact(id,'Preview');}catch(error){return {...base,kind:'UNAVAILABLE',reason:String(error?.message||error)};}
  const total=stored.blob.size,view={...base,filename:stored.filename,sha256:String(stored.sha256),totalBytes:total,status:previewStatus(record,id)};
  const media=String(stored.mediaType||engine.recordValue(record,'TYPE')||'').toLowerCase().split(';')[0].trim(),extension=(/\.([A-Za-z0-9]+)$/.exec(stored.filename)?.[1]||'').toLowerCase();
  if(!PREVIEW_MEDIA_TYPES.includes(media)&&!PREVIEW_EXTENSIONS.includes(extension))return {...view,kind:'UNSUPPORTED'};
  // At most the first 64 KiB: a character cut by that limit is left out whole; bytes are never replaced.
  const bytes=new Uint8Array(await stored.blob.slice(0,PREVIEW_CONTRACT.maxBytes).arrayBuffer());let end=bytes.length;
  if(total>end){let lead=end-1;while(lead>0&&end-lead<4&&(bytes[lead]&0xC0)===0x80)lead--;const first=bytes[lead],length=first>=0xF0?4:first>=0xE0?3:first>=0xC0?2:1;if(lead+length>end)end=lead;}
  let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,end));}catch{return {...view,kind:'MALFORMED'};}
  for(let index=0,lines=0;index<text.length;index++)if(text[index]==='\n'&&++lines===PREVIEW_CONTRACT.maxLines){text=text.slice(0,index+1);break;}
  return {...view,kind:'TEXT',text,shownBytes:new TextEncoder().encode(text).length};
}
function filePreviewPanel(view){
  const element=(tag,text,className)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=String(text);return node;};
  const panel=element('section',undefined,'panel file-preview'),heading=element('h3',view.filename,'section-title');panel.dataset.filePreview=view.artifactId;panel.setAttribute('aria-label','File preview');heading.tabIndex=-1;panel.append(heading);
  if(view.kind==='UNAVAILABLE')panel.append(element('p','Unavailable. The saved copy of this file is missing or does not match its record. Use Verify stored files in the Project view, or restore a saved version from History.','notice warn'));
  else{
    panel.append(element('p',view.status,'help'));
    if(view.kind==='TEXT')panel.append(element('p',view.shownBytes===view.totalBytes?`Showing the whole file (${view.totalBytes} bytes)`:`Showing bytes 1–${view.shownBytes} of ${view.totalBytes}`,'help'),element('pre',view.text,'data-text-page'));
    else panel.append(element('p',view.kind==='MALFORMED'?'This file is not plain UTF-8 text, so it is not shown here. Nothing was changed.':'This kind of file cannot be shown here. Use Save a copy.','notice'));
  }
  const more=element('details'),close=element('button','Close');more.append(element('summary','Details'));
  for(const [name,value] of [['Artifact id',view.artifactId],['Version',view.version||'Not recorded'],['Verified SHA-256',view.sha256||'Not verified'],['Byte length',view.totalBytes??'Unknown'],['Shown bytes',view.kind!=='TEXT'?'None':view.shownBytes?'1–'+view.shownBytes:0],['Project revision',view.revision],['Renderer',view.renderer],...(view.reason?[['Reason',view.reason]]:[])])more.append(element('p',name+': '+value,'help'));
  const row=element('div',undefined,'button-row');close.type='button';close.dataset.filePreviewClose='';row.append(close);panel.append(more,row);
  return {panel,heading,close};
}
// Everything a preview does that can move the page (a panel removed or inserted, its focus target's placement) is done
// while its action holds the lock, and the scroll events that follow are delivered before the lock is released, so the
// scroll listener saves none of them. The passes match the placement after unlock (forward only; the progress banner,
// hidden at unlock, ignored), which then finds the target placed.
async function settlePreviewPlacement(target){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()));let previous=null,stable=0;
  for(let count=1;count<=FOCUS_LAYOUT_QUIESCENCE_MAX_FRAMES;count++){
    await frame();let geometry=null;
    try{if(target?.isConnected){placeFocusTarget(target,{excludeOperationStatus:true});const rect=target.getBoundingClientRect?.();geometry=rect?[rect.top,rect.bottom,windowScrollPosition()?.top].join('|'):null;}}catch{}
    stable=geometry!==null&&geometry===previous?stable+1:0;previous=geometry;
    if(count>=FOCUS_LAYOUT_QUIESCENCE_MIN_FRAMES&&(geometry===null||stable>=FOCUS_LAYOUT_QUIESCENCE_STABLE_FRAMES))break;
  }
  await frame();await frame();
}
async function previewArtifact(artifactId,control){
  openFilePreview?.remove();openFilePreview=null;
  const view=await filePreviewView(artifactId),row=control?.closest?.('.project-archive-row');if(!row?.isConnected)return settlePreviewPlacement(null);
  const {panel,heading,close}=filePreviewPanel(view);openFilePreview=panel;row.after(panel);
  // Close is read-only too: the same lock, no view saved, the focus returned to the View file button that opened it.
  close.onclick=()=>runOperatorAction('Closing file',async()=>{panel.remove();if(openFilePreview===panel)openFilePreview=null;const target=control.isConnected?control:null;await settlePreviewPlacement(target);if(target)focusAfterAction(target);},{capturesView:false});
  announce((view.kind==='UNAVAILABLE'?'File unavailable: ':'File shown: ')+view.filename);await settlePreviewPlacement(heading);focusAfterAction(heading);
}
// A preview is read-only. It runs as an operator action (one lock, controls disabled, the usual working label,
// focus, announcement and failure display) that saves no History view: that view capture re-verifies every stored
// file and refuses when one is damaged, and the preview must then say Unavailable.
function bindPreviewControl(control){
  control.onclick=()=>{const starting=!operatorActionInFlight,action=runOperatorAction('Opening file',()=>previewArtifact(control.dataset.previewArtifact,control),{capturesView:false});if(starting&&operatorActionInFlight)operatorActionInFlight.control=control;return action;};
}
function files(){
  const canonical=safe(current.projectData.artifacts).filter(record=>engine.isActiveRecord(record)),all=[...canonical,...Object.values(current.stages).flatMap(s=>safe(s.authorizedFiles))],downloadable=canonical.filter(record=>String(engine.recordValue(record,'AVAILABILITY')||'').toUpperCase()==='BYTES_PERSISTED_AND_VERIFIED');
  const rows=offset=>downloadable.slice(offset,offset+DATA_VIEW_LIMITS.pageRecords).map(record=>{const id=engine.recordId(record,'artifacts'),name=engine.recordValue(record,'FILENAME')||id;return `<div class="button-row project-archive-row"><span>${esc(name)}</span><button type="button" data-download-artifact="${esc(id)}">Download exact bytes</button><button type="button" data-preview-artifact="${esc(id)}">View file</button></div>`;}).join('');
  let downloads='';
  if(downloadable.length>DATA_VIEW_LIMITS.pageRecords){
    const id=String(++detailSequence),total=downloadable.length,limit=DATA_VIEW_LIMITS.pageRecords;
    detailViews.set(id,{kind:'markup',title:'Stored files',offset:0,value:offset=>rows(offset)+`<div class="button-row"><button type="button" data-detail-offset="${Math.max(0,offset-limit)}"${offset===0?' disabled':''}>Previous</button><span>${offset+1}–${Math.min(total,offset+limit)} of ${total}</span><button type="button" data-detail-offset="${offset+limit}"${offset+limit>=total?' disabled':''}>Next</button></div>`});
    downloads=`<details class="record-card" data-detail-id="${id}" open><summary>Stored files<span>${total}</span></summary><div class="record-body"></div></details>`;
  }else downloads=rows(0);
  return `<div class="panel"><h2 class="section-title">Files and artifacts</h2><p class="section-intro">Hashes are calculated only from actual bytes available to the browser. Download re-verifies the stored Blob against the current canonical filename, byte size, and SHA-256 before transfer.</p>${downloads?`<div class="record-stack">${downloads}</div>`:'<div class="empty-state">No application-verified artifact bytes are currently downloadable.</div>'}${all.length?details('Recorded file identities',all):'<div class="empty-state">No file bytes or artifact metadata have been recorded.</div>'}</div>`;
}
function release(){const metrics=engine.releaseMetrics(current);return `<div class="hero release-hero"><div class="hero-top"><div><h2>Release control</h2><p>Release requires Stage 27 acceptance and exact audited-versus-delivery byte identity.</p></div><span class="status ${statusClass(metrics.determination)}">${esc(metrics.determination)}</span></div></div><div class="panel"><h2 class="section-title">Release gate</h2>${details('Calculated release metrics',metrics,true)}<div class="button-row"><button id="calculate-release-state">Recalculate release determination</button></div></div><div class="panel"><h2 class="section-title">Exact artifact identity</h2><p class="section-intro">The application rehashes the stored bytes of the exact Stage 25 delivery candidate and compares them with the frozen identity. You do not need to select files.</p><div class="button-row"><button class="primary" id="verify-stored-identity">Verify stored candidate bytes</button></div><details class="record-card" id="release-device-copies"><summary>Or compare copies on this device</summary><p class="section-intro">Select the audited canonical files and the exact delivery files. The application hashes both selections. Audited selections must match one artifact of the current delivery candidate exactly; delivery selections are then compared to that canonical identity by authorized filename, byte size, and SHA-256.</p><div class="grid-2"><div class="field"><label for="audited-files">Audited canonical files</label><input id="audited-files" type="file" multiple><label for="audited-directory">or audited package folder</label><input id="audited-directory" type="file" webkitdirectory directory multiple></div><div class="field"><label for="release-files">Exact delivery files</label><input id="release-files" type="file" multiple><label for="release-directory">or delivery package folder</label><input id="release-directory" type="file" webkitdirectory directory multiple></div></div><div class="button-row"><button id="hash-audited">Verify audited selection</button><button id="hash-release">Hash delivery selection</button><button id="compare-release">Compare exact identity</button></div></details>${details('Release state',current.release,true)}</div>`;}
let historyState=null,restoringHistory=false,historyRestoreVisible=false,historyRestoreTimer=null,historyRestoreController=null,navigationSequence=0;
let savedDraftView=null,savedViewSignature=null,capturingViewPromise=null,historyRestoreTail=Promise.resolve();
let displayedHistoryEntryId=null,pendingRestoredPresentation=null;
const pendingViewCaptures=[];
const APPLICATION_SESSION_ID=(()=>{try{const key='closed-loop-application-session',prior=sessionStorage.getItem(key);if(prior)return prior;const id=crypto.randomUUID();sessionStorage.setItem(key,id);return id;}catch{return TAB_INSTANCE_ID;}})();
// The browser entry whose version this tab presents, and the project head it
// presents it against, outlive a reload in this tab's session storage. Startup
// uses them to tell a reload from a traversal. They hold no project data and
// are never a recovery source: without them, or when they cannot be written,
// the stored active version is shown.
const PRESENTED_ENTRY_KEY='closed-loop-presented-entry';
const DAMAGED_PROJECT_CODES=new Set(['PROJECT_HASH_MISMATCH','PROJECT_REVISION_MISMATCH','PROJECT_INTEGRITY_FAILED','OPERATIONAL_STATE_INTEGRITY_FAILED']);
// Whether a saved view carries anything the operator entered or chose.
function savedViewHoldsInput(view){return Boolean(view?.pendingMutation)||Object.keys(view?.fileSelections||{}).length>0||Object.values(view?.drafts||{}).some(draft=>draft&&(Object.hasOwn(draft,'checked')?draft.checked===true:Array.isArray(draft.value)?draft.value.length>0:String(draft.value??'')!==''));}
function rememberPresentedEntry(){try{sessionStorage.setItem(PRESENTED_ENTRY_KEY,JSON.stringify({entryId:displayedHistoryEntryId,jobId:current.job.JOB_ID,projectSha256:current.projectSha256||null}));}catch{try{sessionStorage.removeItem(PRESENTED_ENTRY_KEY);}catch{}}}
function presentedEntryBeforeReload(){try{return JSON.parse(sessionStorage.getItem(PRESENTED_ENTRY_KEY));}catch{return null;}}
const VIEW_NAVIGATION_CONTROL_IDS=new Set(['stage-picker','operation-picker','run-slot-picker','history-project','history-version']);
// The physical performer's statement is given in the page when the evidence is
// exported. It is never saved with a view, so no reload, restore or imported
// view can tick it.
const PERFORMER_STATEMENT_CONTROL_IDS=new Set(['mobile-physical-device-assertion']);
function isWorkflowDraftControl(node){return Boolean(node)&&node.type!=='file'&&node.type!=='password'&&!VIEW_NAVIGATION_CONTROL_IDS.has(node.id)&&!PERFORMER_STATEMENT_CONTROL_IDS.has(node.id);}
function captureView(){
 const drafts={};
 for(const node of document.querySelectorAll('#screen input,#screen textarea,#screen select')){
  if(!isWorkflowDraftControl(node))continue;
  const selector=node.id?'#'+CSS.escape(node.id):['job','humanStageField','humanAnswer','humanAuthorityConfirmation'].find(key=>node.dataset[key])?(function(){const key=['job','humanStageField','humanAnswer','humanAuthorityConfirmation'].find(key=>node.dataset[key]),attribute=key.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());return `[data-${attribute}="${CSS.escape(node.dataset[key])}"]`;})():null;
  if(selector){const draft={value:node.multiple?[...node.selectedOptions].map(option=>option.value):String(node.value??'')};if(['checkbox','radio'].includes(node.type))draft.checked=Boolean(node.checked);drafts[selector]=draft;}
 }
 return {handoffReview:handoffReviewMatchesSelection()?clone(handoffReview):null,fileSelections:selectedProjectFileDrafts(),pendingMutation:replacementReview?.next?{baseProjectSha256:current.projectSha256,next:replacementReview.next,impact:replacementReview.impact,expectedProjectRevision:replacementReview.expectedProjectRevision,...(replacementReview.acceptance?{acceptance:clone(replacementReview.acceptance)}:{})}:null,activeView:current.activeView,activeStage:current.activeStage,scrollX:String(window.scrollX||0),scrollY:String(window.scrollY||0),drafts,operationSelection:clone(operationSelection),runSelection:clone(runSelection)};
}
function selectedProjectFileDrafts(){return Object.fromEntries(Object.entries(fileSelectionDrafts).filter(([,selection])=>selection.jobId===current.job.JOB_ID));}
function replacementReviewFromSavedView(view){
 const pending=view?.pendingMutation;if(!pending)return null;const acceptance=pending.acceptance?clone(pending.acceptance):null,semanticImpact=acceptance?ingestion.acceptanceImpact(current,acceptance.proposalId):null;if(acceptance)acceptance.impact=semanticImpact;return {next:pending.next,impact:acceptance?.confirmationAuthority==='ACCEPTANCE'?semanticImpact:pending.impact,expectedProjectRevision:pending.expectedProjectRevision,...(acceptance?{acceptance}:{})};
}
function selectSavedView(view,{alreadyRebased=false}={}){
 handoffNavigationSequence++;handoffReview=null;
 pendingBackupAction=null;takeBackupPassphrase();const pendingButton=$('#backup-password-continue');if(pendingButton)pendingButton.hidden=true;
 replacementReview=null;
 for(const key of Object.keys(operationSelection))delete operationSelection[key];
 for(const key of Object.keys(runSelection))delete runSelection[key];
 for(const key of Object.keys(fileSelectionDrafts))delete fileSelectionDrafts[key];
 if(!view)return null;if(!alreadyRebased)view=projectStore.rebaseHistoryView(current,view);replacementReview=replacementReviewFromSavedView(view);current.activeView=views.includes(view.activeView)?view.activeView:'Workflow';current.activeStage=Math.max(1,Math.min(schema.STAGE_COUNT,Number(view.activeStage)||1));
 Object.assign(operationSelection,view.operationSelection||{});Object.assign(runSelection,view.runSelection||{});Object.assign(fileSelectionDrafts,clone(view.fileSelections||{}));
 if(view.handoffReview?.origin&&view.handoffReview?.review?.authorization&&Array.isArray(view.handoffReview.review.members)&&Array.isArray(view.handoffReview.review.authorization.reasons)){handoffReview=clone(view.handoffReview);handoffReview.origin.navigationSequence=handoffNavigationSequence;if(!handoffReviewMatchesSelection())handoffReview=null;}
 return view;
}
function applySavedView(view,{position=true}={}){
 if(!view)return;
 for(const key of Object.keys(fileSelectionDrafts))delete fileSelectionDrafts[key];Object.assign(fileSelectionDrafts,clone(view.fileSelections||{}));
 const fileStatus=$('#response-file-status');if(fileStatus)fileStatus.textContent=responseSelectionLabel();
 for(const [selector,draft] of Object.entries(view.drafts||{})){let node;try{node=document.querySelector(selector);}catch{continue;}if(!node||node.type==='file'||node.type==='password'||PERFORMER_STATEMENT_CONTROL_IDS.has(node.id))continue;if(node.multiple&&Array.isArray(draft.value)){for(const option of node.options)option.selected=draft.value.includes(option.value);}else node.value=String(draft.value??'');if(['checkbox','radio'].includes(node.type))node.checked=Boolean(draft.checked);}
 // The device comparison reads the target box, which a saved view fills only now.
 if(Object.hasOwn(view.drafts||{},'#mobile-acceptance-target-json'))paintMobileDeviceFacts();
 if(position)requestAnimationFrame(()=>window.scrollTo(Number(view.scrollX||0),Number(view.scrollY||0)));
}
function entryUrl(entry){
 const url=new URL(location.href);url.searchParams.set('project',entry.jobId);
 if(entry.unsavedPosition)url.searchParams.delete('version');else url.searchParams.set('version',entry.checkpointId);
 url.searchParams.set('stage',String(entry.view.activeStage));url.searchParams.set('view',entry.view.activeView);return url;
}
function displayedBrowserEntry(){const entry=history.state;return entry?.closedLoopHistory&&entry.entryId===displayedHistoryEntryId?entry:null;}
// Browser navigation entries can outlive the tab. Keep the editable screen
// values inline, but reference an already verified, immutable checkpoint for
// its full pending project. An unsaved or subsequently changed candidate
// still uses the original self-contained representation.
let retainedBrowserView=null;
async function readBrowserViewSource(checkpointId,view,project){
 // A no-op save may name an active checkpoint whose override was rebased by
 // Undo. Browser history must continue to resolve after another tab moves on.
 // Keep its immutable source when normal presentation reproduces the live view.
 const hash=globalThis.closedLoopHash.sha256Value,jobId=project.job.JOB_ID,viewSha256=hash(view);
 const descriptor=historyState?.jobId===jobId&&historyState.activeEntry?.id===checkpointId?historyState.activeEntry:null;
 const original=descriptor?.viewSha256===viewSha256?view:await projectStore.readHistoryView(jobId,checkpointId,{originalCheckpoint:true});
 if(!original)return null;
 const originalSha256=original===view?viewSha256:hash(original),pending=view.pendingMutation;
 let matches=originalSha256===viewSha256,pendingMatches=false;
 if(pending?.next&&original.pendingMutation?.next){
  const captured=hash(pending);
  pendingMatches=matches||hash(original.pendingMutation)===captured;
  if(!pendingMatches&&original.pendingMutation.baseProjectSha256===project.restoredCandidates?.sourceProjectSha256){
   const rebased=projectStore.rebaseHistoryView(project,original);
   pendingMatches=hash(rebased.pendingMutation)===captured;
   if(pendingMatches)matches=hash(rebased)===viewSha256;
  }
 }
 return {jobId,checkpointId,viewSha256:matches?viewSha256:null,originalSha256,
  ...(pendingMatches?{capturedPendingSha256:hash(pending),storedPending:clone({...original.pendingMutation,next:null}),pendingProject:{jobId,checkpointId,sha256:hash(original.pendingMutation.next)}}:{})};
}
async function writeRetainedBrowserEntry(checkpointId,view,options,stillCurrent){
 const project=current,prior=retainedBrowserView,pending=view.pendingMutation;
 let checked=false;
 if(pending?.next&&!(prior?.jobId===project.job.JOB_ID&&prior.checkpointId===checkpointId&&prior.capturedPendingSha256===globalThis.closedLoopHash.sha256Value(pending))){
  const proof=await readBrowserViewSource(checkpointId,view,project);
  if(!stillCurrent())return null;
  retainedBrowserView=proof;checked=true;
 }
 try{return writeBrowserEntry(checkpointId,view,options);}
 catch(error){
  if(checked||!browserEntrySizeFailure(error))throw error;
  const proof=await readBrowserViewSource(checkpointId,view,project);
  if(!stillCurrent())return null;
  if(!proof?.viewSha256)throw error;
  retainedBrowserView=proof;return writeBrowserEntry(checkpointId,view,options);
 }
}
function writeBrowserEntry(checkpointId,view,{replace=false,restored=false,unsavedPosition=false}={}){
 if(historyRestoreController&&!restored)return null;
 const jobId=current.job.JOB_ID,previous=history.state,pending=view.pendingMutation,hash=globalThis.closedLoopHash.sha256Value;
 const source=retainedBrowserView?.jobId===jobId&&retainedBrowserView.checkpointId===checkpointId?retainedBrowserView:null;
 let pendingProject=null,storedPending=null;
 if(pending?.next){
  if(source?.capturedPendingSha256&&source.capturedPendingSha256===hash(pending)){
   pendingProject=source.pendingProject;storedPending=source.storedPending;
  }else if(previous?.pendingProject?.jobId===jobId&&previous.pendingProject.checkpointId===checkpointId&&
           previous.view?.pendingMutation?.baseProjectSha256===pending.baseProjectSha256&&previous.pendingProject.sha256===hash(pending.next)){
   pendingProject=previous.pendingProject;storedPending={...pending,next:null};
  }
 }
 const entry={closedLoopHistory:1,sessionId:APPLICATION_SESSION_ID,entryId:replace&&previous?.closedLoopHistory?previous.entryId:crypto.randomUUID(),jobId,checkpointId,
  view:pendingProject?{...view,pendingMutation:storedPending}:view,...(pendingProject?{pendingProject}:{})};
 if(unsavedPosition)entry.unsavedPosition=true;
 const write=value=>history[replace?'replaceState':'pushState'](value,'',entryUrl(value));
 // If the browser's session entry limit is lower than the size of an
 // already-committed form, its checked snapshot remains the exact source.
 try{write(entry);}
 catch(error){
  if(!source?.viewSha256||!browserEntrySizeFailure(error)||hash(view)!==source.viewSha256)throw error;
  delete entry.pendingProject;entry.storedViewSha256=source.originalSha256;
  entry.view={activeView:view.activeView,activeStage:view.activeStage};
  write(entry);
 }
 displayedHistoryEntryId=entry.entryId;rememberPresentedEntry();return entry;
}
function browserEntrySizeFailure(error){
 return error?.name==='DataCloneError'||error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_ILLEGAL_VALUE';
}
function browserEntryHasStoredView(entry){return entry&&(Object.hasOwn(entry,'pendingProject')||Object.hasOwn(entry,'storedViewSha256'));}
async function materializeBrowserEntryView(entry){
 if(Object.hasOwn(entry,'storedViewSha256')){
  if(Object.hasOwn(entry,'pendingProject')||typeof entry.storedViewSha256!=='string'||!/^[a-f0-9]{64}$/.test(entry.storedViewSha256))throw new Error('The stored browser view reference is invalid.');
  const hash=globalThis.closedLoopHash.sha256Value,view=await projectStore.readHistoryView(entry.jobId,entry.checkpointId,{originalCheckpoint:true});
  if(view&&hash(view)===entry.storedViewSha256)return view;
  // Older entries could name the current override. Recover only its exact authenticated bytes.
  const active=await projectStore.readHistoryView(entry.jobId,entry.checkpointId);
  if(!active||hash(active)!==entry.storedViewSha256)throw new Error('The browser view does not match its retained History checkpoint.');
  return active;
 }
 if(!Object.hasOwn(entry,'pendingProject'))return entry.view;
 const reference=entry.pendingProject;
 const invalid=()=>new Error('The saved replacement review could not be verified against its History checkpoint.');
 if(!reference||reference.jobId!==entry.jobId||reference.checkpointId!==entry.checkpointId||
    !/^[a-f0-9]{64}$/.test(reference.sha256)||!entry.view?.pendingMutation||entry.view.pendingMutation.next!==null)throw invalid();
 const saved=await projectStore.readHistoryView(entry.jobId,entry.checkpointId,{originalCheckpoint:true});
 const hash=globalThis.closedLoopHash.sha256Value,next=saved?.pendingMutation?.next;
 if(next&&hash(next)===reference.sha256&&saved.pendingMutation.baseProjectSha256===entry.view.pendingMutation.baseProjectSha256)
  return {...entry.view,pendingMutation:{...entry.view.pendingMutation,next}};
 const active=(await projectStore.readHistoryView(entry.jobId,entry.checkpointId))?.pendingMutation;
 if(!active?.next||hash(active.next)!==reference.sha256||hash({...active,next:null})!==hash(entry.view.pendingMutation))throw invalid();
 return {...entry.view,pendingMutation:active};
}
let recoveryProjects=[],quarantinedProjects=[],responseStagingRecovery=[],responseStagingRecoveryReadError=null,historyBrowseState=null,historyDestination=null;
let historyPageState=null,historyReadSequence=0;
async function loadHistoryPage(jobId,{cursor=null,selectedId=null,selectedRef=null}={}){
 const options={cursor,selectedId,selectedRef,anchorId:selectedId,sessionId:APPLICATION_SESSION_ID};
 try{return await projectStore.readHistoryPage(jobId,options);}
 catch(error){if(!cursor||error.code!=='HISTORY_PAGE_STALE')throw error;return {...await projectStore.readHistoryPage(jobId,{...options,cursor:null}),refreshed:true};}
}
async function readShownHistoryPage(jobId,{cursor=null}={}){
 const sequence=++historyReadSequence,currentJobId=current.job.JOB_ID,selectedId=historyDestination?.jobId===jobId?historyDestination.checkpointId:null;
 const page=await loadHistoryPage(jobId,{cursor,selectedId,selectedRef:historyDestination?.jobId===jobId?historyDestination.entryRef:null});
 if(sequence!==historyReadSequence||current.job.JOB_ID!==currentJobId||jobId===currentJobId&&historyState?.jobId===jobId&&historyState.generation>page.generation)return null;
 if(page.inspectionOnly){historyBrowseState=page;historyDestination=page.selectedRef?{jobId,entryRef:page.selectedRef}:null;}
 else{if(jobId===currentJobId){historyPageState=page;historyState=page.overview;historyBrowseState=null;}else historyBrowseState=page;historyDestination=page.selectedId?{jobId,checkpointId:page.selectedId}:null;}
 paintHistory();if(page.refreshed)announce('Saved versions changed. The selected version has been kept where it remains available.');return page;
}
function historyPageControls(page){
 const total=page?.total||0,start=total?page.offset+1:0,end=page?Math.min(page.offset+page.entries.length,total):0;
 return `<p id="history-page-count" aria-live="polite">Saved versions ${start}–${end} of ${total}</p><div class="button-row"><button id="history-newer-page" type="button"${page?.newer?'':' disabled'}>Newer versions</button><button id="history-older-page" type="button"${page?.older?'':' disabled'}>Older versions</button></div>${page?.selectionMissing?'<p role="status">The selected version is no longer available. Choose a retained version before restoring.</p>':page?.selectedId&&!page.entries.some(entry=>entry.id===page.selectedId)?'<p role="status">The selected version is on another page. Paging keeps that selection; choose a version here to change it.</p>':''}`;
}
async function refreshHistory(){
 const sequence=historyReadSequence,jobId=current.job.JOB_ID,selectedId=historyDestination?.jobId===jobId?historyDestination.checkpointId:null,cursor=historyPageState?.jobId===jobId?historyPageState.cursor:null;
 const [page,recoverable,quarantined,pendingImport,stagingRecovery]=await Promise.all([loadHistoryPage(jobId,{cursor,selectedId}),projectStore.listRecoverableProjects(),projectStore.listQuarantinedProjects?.()||[],projectStore.pendingBackupImportIdentity(jobId),Promise.resolve(projectStore.listResponseStagingRecovery?.(jobId)||[]).then(rows=>({rows,error:null}),error=>({rows:[],error:String(error?.message||error)}))]);
 if(current.job.JOB_ID!==jobId||historyState?.jobId===jobId&&historyState.generation>page.generation)return;
 if(page.inspectionOnly)throw Object.assign(new Error('This saved History can be inspected, but this app version cannot activate it. Original data is preserved.'),{code:'PRIVATE_HISTORY_STORAGE_UNSUPPORTED'});
 [historyState,recoveryProjects,quarantinedProjects,responseStagingRecovery]=[page.overview,recoverable,quarantined,stagingRecovery.rows];
 if(sequence===historyReadSequence){historyPageState=page;if(!historyBrowseState)historyDestination=page.selectedId?{jobId,checkpointId:page.selectedId}:null;}
 responseStagingRecoveryReadError=stagingRecovery.error;if(pendingImport)pendingBackupImports[jobId]=pendingImport;else delete pendingBackupImports[jobId];paintHistory();paintPendingBackupImport();
}
function responseStagingRecoveryMarkup(){
 const startupError=globalThis.closedLoopStagingRecoveryError||responseStagingRecoveryReadError;
 if(!responseStagingRecovery.length&&!startupError)return '';
 const blocked=Boolean(startupError)||responseStagingRecovery.some(row=>row.outcome==='BLOCKED');
 const records=responseStagingRecovery.map(row=>{
  const raw=row.kind==='RAW_RESPONSE',returned=row.kind==='RETURNED_FILE';
  const stale=raw&&['RESPONSE_STAGE_PROMPT_IDENTITY_MISMATCH','RESPONSE_STAGE_TRANSPORT_BINDING_STALE','RESPONSE_STAGE_SCOPE_STALE','RESPONSE_STAGE_HISTORY_ACTIVATION_STALE','RESPONSE_STAGE_FOREIGN_PROJECT'].includes(row.code);
  let title,message;
  if(row.outcome==='UNREFERENCED_STAGING_REMOVED'&&(row.stagingOccurrenceRemoved===true||row.bytesRemoved===true)){
   title='Retired response staging removed';
   message='The original instruction can no longer accept this staged selection. Recovery recorded the failure and removed its unreferenced staging copy after checking saved project and History references. Review the current required action in the stage shown; export its current package if another response is required.';
   if(row.bytesRemoved===false)message+=' No file bytes were removed.';
  }else if(row.outcome==='METADATA_RECOVERED'){
   title=raw?'Interrupted response file recovered':'File metadata recovered';
   message=raw?'The original file identity and bytes were recovered. In the stage shown, use the saved response selection or select the original file, then choose Stage and validate response file to continue. Recovery does not accept a proposal or complete a stage.':'Review the recovered file in the stage shown before continuing. Recovery does not accept a proposal or complete a stage.';
  }else if(row.outcome==='ALREADY_RECORDED'){
   title=raw?(row.code==='RESPONSE_STAGE_METADATA_AVAILABLE'?'Response selection available':'Response already recorded'):'File relationship recorded';
   message='The saved file relationship is available. Review the stage shown before deciding whether more work is needed. This notice does not establish byte integrity, acceptance or stage completion.';
  }else{
   title=raw?'Response file needs recovery':returned?'Returned file needs recovery':'Project file needs recovery';
   message=stale?'This response selection belongs to an older or unavailable instruction. Review the current required action in the stage shown. Export its current stage file package before requesting a new response; repeating the old response cannot establish the new instruction binding.':returned?'In the stage shown, select the original returned file in its named Returned files slot, then choose Validate response and mapped files. If that response is no longer current, follow the current required action. A verified backup can restore missing work.':raw?'The saved response information could not be reconciled with the available file bytes. In the stage shown, use the saved selection if available or select the original response for the current instruction. Restore a verified backup if the required original data is unavailable.':'Open Files to inspect the saved file information. Select the exact original file through its owning stage, or restore a verified backup if the original data is unavailable.';
  }
  return `<details class="record-card" data-recovery-disclosure="response-staging:${esc(row.artifactId)}"><summary>${title}</summary><p>${Number.isInteger(row.stage)?`Stage ${esc(String(row.stage).padStart(2,'0'))}`:'Stage unavailable'}${row.rawFilename?` · ${esc(row.rawFilename)}`:''}</p><p>${message}</p><pre>${esc(row.code)}\n${esc(row.artifactId)}\n${esc(row.checkedAt)}</pre></details>`;
 }).join('');
 return `<details class="notice ${blocked?'warn':''}" data-recovery-disclosure="response-staging"><summary>File recovery${blocked?' needs attention':''}</summary><p>Files for ${esc(current.job.JOB_TITLE||current.job.JOB_ID)}.</p>${startupError?`<p>File recovery could not finish. Existing project and file data have been preserved. Reload to retry recovery before staging files again.</p>${globalThis.closedLoopStagingRecoveryStoreFull===true?'<p>This happened because this browser has no room left to save. Your project and files are safe as they were. Export your project now, then make room on this device and reload this page.</p>':''}<pre>${esc(startupError)}</pre>`:''}${records}</details>`;
}
function quarantineMarkup(){return quarantinedProjects.length?`<div class="notice danger" id="quarantine-notice"><strong>Project recovery needed</strong><p>The damaged copies are read-only. Restore a saved version or a verified backup to continue.</p>${quarantinedProjects.map(entry=>`<details class="record-card" data-recovery-disclosure="quarantine:${esc(entry.key)}"><summary>${esc(entry.title)}</summary><div class="record-body"><p>${entry.completeSnapshot?'The stored project and files present when this copy was quarantined are preserved.':'This older recovery record may not include its original files.'}</p><div class="button-row"><button type="button" data-quarantine-history="${esc(entry.jobId)}">View saved versions</button><button type="button" data-quarantine-import>Restore a backup</button><button type="button" data-quarantine-export="${esc(entry.key)}">Export protected recovery evidence</button></div><details data-recovery-disclosure="quarantine-integrity:${esc(entry.key)}"><summary>Integrity details</summary><p>${esc(entry.reason)}</p></details><details data-recovery-disclosure="quarantine-remove:${esc(entry.key)}"><summary>Remove damaged copy</summary><p>Remove this damaged copy from recovery evidence? Saved versions stay in History.</p><button type="button" data-quarantine-remove="${esc(entry.key)}">Remove damaged copy</button></details></div></details>`).join('')}</div>`:'';}
async function exportQuarantineEvidence(key){try{const blob=await projectStore.exportQuarantinedProject(key,{passphrase:takeBackupPassphrase()});downloadBlob(blob,'project-recovery-evidence.closed-loop.enc.json');announce('Protected recovery evidence exported. This file preserves the damaged data for inspection.');}catch(error){if(!requestBackupPassword(()=>exportQuarantineEvidence(key),error)&&!(globalThis.closedLoopProjectStore?.isStoreFullError?.(error)&&refuseProtectedExportWhenStoreFull(error,{quarantined:true})))throw error;}}
async function exportHistoryEvidence(jobId){
 if(String(historyBrowseState?.jobId||current.job.JOB_ID)!==String(jobId))throw Object.assign(new Error('The selected History project changed. Select the intended project and export its recovery evidence again.'),{code:'HISTORY_EVIDENCE_SCOPE_CHANGED'});
 try{const blob=await projectStore.exportHistoryRecoveryEvidence(jobId,{passphrase:takeBackupPassphrase()});downloadBlob(blob,'history-recovery-evidence.closed-loop.enc.json');announce('Protected History evidence exported. Original data is preserved; this file is not a restorable project backup.');}
 catch(error){if(!requestBackupPassword(()=>exportHistoryEvidence(jobId),error)&&!(globalThis.closedLoopProjectStore?.isStoreFullError?.(error)&&refuseProtectedExportWhenStoreFull(error)))throw error;}
}
async function exportHistoryRecoveryBackup(jobId){
 if(String(historyBrowseState?.jobId||current.job.JOB_ID)!==String(jobId))throw Object.assign(new Error('The selected History project changed. Choose it again before exporting.'),{code:'HISTORY_EVIDENCE_SCOPE_CHANGED'});
 const passphrase=takeBackupPassphrase();
 try{const blob=await projectStore.exportPackage(jobId,{passphrase,historyRecovery:true}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=safeDownloadName(jobId+'.history-recovery.closed-loop.enc.json');a.click();if(projectStore.exportWasRecorded?.(blob)===false)noteStoreFull(null,{exportUnrecorded:true});setTimeout(()=>URL.revokeObjectURL(a.href),1000);announce('protected recovery backup exported; original invalid saved versions remain unavailable for restoration');void refreshStorageHealth();}
 catch(error){if(!requestBackupPassword(()=>exportHistoryRecoveryBackup(jobId),error)&&!(globalThis.closedLoopProjectStore?.isStoreFullError?.(error)&&refuseProtectedExportWhenStoreFull(error)))throw error;}
}
// The seeded carrier has no restore lifecycle yet. Opaque storage references
// remain inspection selections and never become canonical checkpoint IDs.
let privateHistoryDisclosure=null;
async function closePrivateHistoryDisclosure(){
 const prior=privateHistoryDisclosure;privateHistoryDisclosure=null;
 if(prior)await prior.iterator.return?.();
}
async function readPrivateHistoryDisclosure(field){
 const shown=historyBrowseState;if(!shown?.inspectionOnly||!shown.selectedRef)throw new Error('Choose a saved version to inspect.');
 const entry=shown.selected,prior=privateHistoryDisclosure,sequence=historyReadSequence;
 if(!prior||prior.token!==entry.token||prior.field!==field||prior.generation!==shown.generation){
  await closePrivateHistoryDisclosure();
  privateHistoryDisclosure={token:entry.token,generation:shown.generation,field,iterator:projectStore.streamHistoryEntryField(shown.jobId,shown.selectedRef,field)[Symbol.asyncIterator](),text:'',segment:0,done:false};
 }
 const owner=privateHistoryDisclosure;if(owner.done)return;
 try{const item=await owner.iterator.next();if(sequence!==historyReadSequence||privateHistoryDisclosure!==owner){await owner.iterator.return?.();return;}owner.done=Boolean(item.done);owner.text=item.done?'End of field.':item.value;owner.segment++;paintHistory();}
 catch(error){if(privateHistoryDisclosure===owner)privateHistoryDisclosure=null;try{await owner.iterator.return?.();}catch{}throw error;}
}
function paintPrivateHistory(host,shown){
 const entries=shown.entries,selected=shown.selected,token=selected?.token||'',disclosure=privateHistoryDisclosure;
 host.innerHTML=`<p role="status">These original saved versions are available for inspection. Restore and backup from this storage format are unavailable in this app version. Original data is preserved.</p><label for="history-version">Saved versions</label><select id="history-version">${entries.map(entry=>`<option value="${esc(entry.token)}"${entry.token===token?' selected':''}>${entry.sessionStart?'Session start':esc(entry.label.text)}${entry.label.truncated?'…':''} · ${esc(entry.createdAt.text)}${entry.createdAt.truncated?'…':''}${entry.unavailable?' · unavailable; original preserved':''}</option>`).join('')}</select>${historyPageControls(shown)}${selected&&!entries.some(entry=>entry.token===token)?'<p role="status">The selected version is on another page. Paging keeps that selection.</p>':''}<button id="history-restore" type="button" disabled>Restore unavailable</button><p>Long fields are shown one segment at a time. Reading every segment discloses the complete field.</p><div class="button-row">${['id','label','createdAt'].map(field=>`<button id="history-inspect-${field}" type="button"${selected?'':' disabled'}>Read next ${field==='id'?'identifier':field==='createdAt'?'creation time':'label'} segment</button>`).join('')}</div>${disclosure&&disclosure.token===token&&disclosure.generation===shown.generation?`<p>Field ${esc(disclosure.field)} · segment ${disclosure.segment}${disclosure.done?' · complete':''}</p><pre id="history-field-segment">${esc(disclosure.text)}</pre>`:''}<button id="history-return-current" type="button">Return to current History</button>`;
 const destination=$('#history-version');if(destination){destination.value=token;if(!entries.some(entry=>entry.token===token))destination.selectedIndex=-1;destination.onchange=()=>{const selected=entries.find(entry=>entry.token===destination.value);if(!selected)return;historyReadSequence++;historyDestination={jobId:shown.jobId,entryRef:selected.entryRef};historyBrowseState={...shown,selected,selectedRef:selected.entryRef};void closePrivateHistoryDisclosure().catch(reportActionFailure);paintHistory();};}
 for(const field of ['id','label','createdAt'])bindAction('#history-inspect-'+field,()=>readPrivateHistoryDisclosure(field),'Reading saved field',{lookOnly:true});
 bindAction('#history-newer-page',async()=>{await closePrivateHistoryDisclosure();await readShownHistoryPage(shown.jobId,{cursor:shown.newer});},'Loading newer versions',{lookOnly:true});
 bindAction('#history-older-page',async()=>{await closePrivateHistoryDisclosure();await readShownHistoryPage(shown.jobId,{cursor:shown.older});},'Loading older versions',{lookOnly:true});
 bindAction('#history-return-current',async()=>{await closePrivateHistoryDisclosure();historyReadSequence++;historyBrowseState=null;historyDestination=null;await refreshHistory();},'Loading current History',{lookOnly:true});
}
function paintHistory(){
 const host=$('#project-history');if(!host)return;
 if(historyBrowseState?.inspectionOnly){paintPrivateHistory(host,historyBrowseState);return;}
 // Saving a scroll position refreshes History. Retain opened recovery controls
 // by their stable evidence key so the refresh cannot close an active action.
 const openRecoveryDisclosures=new Set([...document.querySelectorAll('#project-history details[data-recovery-disclosure][open]')].map(node=>node.dataset.recoveryDisclosure));
 const shown=historyBrowseState||historyPageState,entries=shown?.entries||[],targetJobId=shown?.jobId||current.job.JOB_ID,previous=historyState?.undoId;
 const destinationId=historyDestination?.jobId===targetJobId?historyDestination.checkpointId:shown?.selectedId;
 host.innerHTML=`<div class="button-row"><button id="history-redo" type="button"${historyState?.redoId?'':' disabled'}>Redo</button></div>${recoveryProjects.length>1?`<label for="history-project">Project</label><select id="history-project">${recoveryProjects.map(project=>`<option value="${esc(project.jobId)}"${project.jobId===targetJobId?' selected':''}>${esc(project.title)}${project.removed?' · removed':''}</option>`).join('')}</select>`:''}<label for="history-version">Saved versions</label><select id="history-version">${entries.map(entry=>`<option value="${esc(entry.id)}"${entry.id===destinationId?' selected':''}>${entry.sessionStart?'Session start':esc(entry.label)} · ${esc(new Date(entry.createdAt).toLocaleString())}${entry.unavailable?' · unavailable; original preserved':''}</option>`).join('')}</select>${historyPageControls(shown)}<button id="history-restore" type="button"${!shown?.selected||shown.selectionMissing?' disabled':''}>Restore selected version</button><button id="history-session-start" type="button">Return to session start</button><details><summary>Recovery storage</summary><p>History keeps each saved version in this browser. When device storage fills, the save stops and previously committed versions remain available. Complete project backups include that project's retained History and recorded session starts. Removed projects remain available here. Restoring project state does not reverse a transfer outside this application.</p></details><details data-recovery-disclosure="history-evidence"><summary>Recover and preserve History</summary><button id="history-export-recovery-backup" type="button">Export protected recovery backup</button><p>A recovery backup restores verified current work and preserves the original saved versions. Damaged originals remain unavailable for restoration; they are never rewritten as valid.</p><p>For inspection, export original project information, saved versions and available bytes, including damaged versions. This separate evidence file cannot be imported as a project backup.</p><button id="history-export-evidence" type="button">Export protected recovery evidence</button></details>`;
 host.insertAdjacentHTML?.('afterbegin',quarantineMarkup()+responseStagingRecoveryMarkup());
 document.querySelectorAll('#project-history details[data-recovery-disclosure]').forEach(node=>{node.open=openRecoveryDisclosures.has(node.dataset.recoveryDisclosure);});
 const summary=$('#history-control > summary');if(summary)summary.textContent=(quarantinedProjects.length||globalThis.closedLoopStagingRecoveryError||responseStagingRecoveryReadError||responseStagingRecovery.some(row=>row.outcome==='BLOCKED')?'History · Recovery needed':'History')+(globalThis.closedLoopStoreFull?' · No room left to save':'');
 document.querySelectorAll('[data-quarantine-history]').forEach(button=>bindAction(button,async()=>{const page=await readShownHistoryPage(button.dataset.quarantineHistory);if(page&&!page.total)announce('No valid saved version is available for this project. Restore a verified backup or export its preserved recovery evidence.');},'Loading saved versions',{lookOnly:true}));
 document.querySelectorAll('[data-quarantine-import]').forEach(button=>bindAction(button,()=>$('#import-file').click(),'Selecting backup'));
 document.querySelectorAll('[data-quarantine-export]').forEach(button=>bindAction(button,()=>exportQuarantineEvidence(button.dataset.quarantineExport),'Exporting recovery evidence',{lookOnly:true}));
 document.querySelectorAll('[data-quarantine-remove]').forEach(button=>bindAction(button,async()=>{await projectStore.removeQuarantinedProject(button.dataset.quarantineRemove);await refreshHistory();announce('Damaged copy removed from recovery evidence.');},'Removing damaged copy'));
 const undo=$('#history-undo');if(undo){undo.hidden=!previous;setControlDisabled(undo,!previous);}
 bindAction('#history-undo',()=>restoreHistoryVersion(previous,{mode:'UNDO'}),'Restoring previous version');
 bindAction('#history-redo',checkpointId=>restoreHistoryVersion(checkpointId,{mode:'REDO'}),'Restoring next version',{capture:()=>historyState.redoId});
 bindAction('#history-export-recovery-backup',()=>exportHistoryRecoveryBackup(targetJobId),'Exporting protected recovery backup',{lookOnly:true});
 bindAction('#history-export-evidence',()=>exportHistoryEvidence(targetJobId),'Exporting protected History evidence',{lookOnly:true});
 const destination=$('#history-version');if(destination){destination.value=destinationId||'';if(!entries.some(entry=>entry.id===destinationId))destination.selectedIndex=-1;destination.onchange=()=>{historyReadSequence++;historyDestination={jobId:targetJobId,checkpointId:destination.value};shown.selectedId=destination.value;shown.selected=entries.find(entry=>entry.id===destination.value)||null;shown.selectionMissing=!shown.selected;paintHistory();};}
 bindAction('#history-newer-page',()=>readShownHistoryPage(targetJobId,{cursor:shown.newer}),'Loading newer versions',{lookOnly:true});
 bindAction('#history-older-page',()=>readShownHistoryPage(targetJobId,{cursor:shown.older}),'Loading older versions',{lookOnly:true});
 const picker=$('#history-project');if(picker)picker.onchange=()=>runOperatorAction('Loading saved History',async()=>{historyDestination=null;await readShownHistoryPage(picker.value);},{lookOnly:true});
 bindAction('#history-restore',selection=>restoreHistoryVersion(selection.checkpointId,{jobId:selection.jobId}),'Restoring saved version',{capture:()=>{const selected=historyDestination?.jobId===targetJobId?historyDestination.checkpointId:shown?.selectedId;if(!selected||shown.selectionMissing)throw new Error('Choose an available saved version.');return {checkpointId:selected,jobId:targetJobId};}});
 bindAction('#history-session-start',async()=>{const session=await projectStore.metaGet('recoverySession:'+APPLICATION_SESSION_ID),jobId=session?.selectedProject||Object.keys(session?.checkpoints||{})[0]||current.job.JOB_ID,id=session?.checkpoints?.[jobId]||historyState.sessionStartId;if(!id)throw new Error('The session-start checkpoint is unavailable. Your current project is preserved.');await restoreHistoryVersion(id,{jobId});},'Restoring session start');
}
// A capture is saved as the current view only of a saved view of the same
// place, so every navigation entry names a version that holds its own place.
function viewKeepsPlace(saved,view){const place=shown=>globalThis.closedLoopHash.sha256Value({activeView:String(shown.activeView),activeStage:Number(shown.activeStage),operationSelection:shown.operationSelection||{},runSelection:shown.runSelection||{}});return Boolean(saved)&&!view.pendingMutation&&place(saved)===place(view);}
async function captureCurrentView({retainedByWrite=false,coalesce=false,typed=null,arrival=null}={}){
 if(!current||!projectStore?.saveCheckpoint||restoringHistory)return;
 // The caller's next write retains this unchanged view as its own History
 // view. Captures already admitted still complete first, in order, and their
 // failure still refuses that write; no edit capture is delayed or dropped.
 // A current view that no History entry holds yet is still retained first,
 // so Undo returns to it as it does after every other project change.
 if(retainedByWrite&&!replacementReview&&!String(savedViewSignature).startsWith('current:'))return capturingViewPromise;
 const snapshot={jobId:current.job.JOB_ID,revision:current.revision,view:captureView(),entryId:displayedHistoryEntryId},last=pendingViewCaptures.at(-1);
 snapshot.projectSha256=current.projectSha256;snapshot.arrival=arrival;
 // A capture of a view the operator is still in (coalesce) is saved as the
 // active version's current view and adds no History entry; a capture of a
 // view that is being left retains it. A queued capture keeps the stricter kind.
 snapshot.coalesce=coalesce;
 // The draft of the control the operator is typing in (an input event), as
 // this capture names it. History keeps the saved view first when anything
 // else in the form differs: that was rewritten by a render, not typed.
 snapshot.typed=typed?Object.keys(snapshot.view.drafts).find(selector=>{try{return document.querySelector(selector)===typed;}catch{return false;}})||null:null;
 if(last&&!arrival&&!last.arrival&&last.jobId===snapshot.jobId&&last.revision===snapshot.revision&&last.projectSha256===snapshot.projectSha256&&last.entryId===snapshot.entryId){snapshot.coalesce=coalesce&&last.coalesce;if(!snapshot.typed&&last.typed&&globalThis.closedLoopHash.sha256Value(last.view.drafts)===globalThis.closedLoopHash.sha256Value(snapshot.view.drafts))snapshot.typed=last.typed;pendingViewCaptures[pendingViewCaptures.length-1]=snapshot;}else pendingViewCaptures.push(snapshot);
 if(capturingViewPromise)return operatorActionInFlight?.lookOnly?capturingViewPromise.catch(error=>keepLookingWhenStoreFull(error)):capturingViewPromise;
 const owner=operatorActionInFlight;
 const capture=withStorageActivity('Saving draft and view',async()=>{
  while(pendingViewCaptures.length){
   const {jobId,revision,projectSha256,view,entryId,coalesce:inPlace,typed:typedDraft,arrival:destination}=pendingViewCaptures.shift(),signature=globalThis.closedLoopHash.sha256Value({jobId,revision,projectSha256:projectSha256||null,entryId:entryId||null,view});if(signature===savedViewSignature||inPlace&&'current:'+signature===savedViewSignature)continue;
   const coalesced=inPlace&&viewKeepsPlace(savedDraftView,view),checkpointId=await projectStore.saveCheckpoint(jobId,{expectedProjectRevision:revision,expectedStateSha256:projectSha256,view,label:'Saved view',sessionId:APPLICATION_SESSION_ID,...(coalesced?{coalesceView:true,supersedesViewSha256:globalThis.closedLoopHash.sha256Value(savedDraftView),supersedesView:savedDraftView,typedDraft}:{})});
   // A save has committed: the browser has room again.
   if(globalThis.closedLoopStoreFull)clearStoreFull();
   if(current.job.JOB_ID!==jobId||current.revision!==revision||current.projectSha256!==projectSha256)continue;
   const sameProject=()=>current.job.JOB_ID===jobId&&current.revision===revision&&current.projectSha256===projectSha256;
   const stillDisplayed=()=>sameProject()&&displayedBrowserEntry()?.entryId===entryId;
   // The departing entry must not be replaced with the destination. Its
   // caller will push the exact checkpoint returned by this write, even if
   // another tab has taken ownership of the active project in the meantime.
   if(destination)Object.assign(destination,{checkpointId,view});
   else if(stillDisplayed())await writeRetainedBrowserEntry(checkpointId,view,{replace:true},stillDisplayed);
   if(!sameProject())continue;
   savedDraftView=view;savedViewSignature=signature;await refreshHistory();
   // While no entry holds it, a later capture that leaves this same view still retains it.
   if(coalesced&&savedViewSignature===signature&&historyState?.jobId===jobId&&historyState.activeViewOverride&&globalThis.closedLoopHash.sha256Value(historyState.activeViewOverride)!==historyState.activeEntry?.viewSha256)savedViewSignature='current:'+signature;
  }
 });capturingViewPromise=capture;
 try{await capture;if(owner)owner.captureFailure=null;}
 catch(error){pendingViewCaptures.length=0;try{if(error&&typeof error==='object')error[Symbol.for('closedLoop.viewCaptureFailure')]=true;}catch{}
  // A look-only action goes on when a full browser refuses its view save.
  if(owner?.lookOnly&&owner===operatorActionInFlight&&globalThis.closedLoopProjectStore?.isStoreFullError?.(error)){noteStoreFull(error);return;}
  if(owner)owner.captureFailure=error;throw error;}
 finally{if(capturingViewPromise===capture)capturingViewPromise=null;}
}

async function recordCommittedBoundary(committed=null){
 if(historyRestoreController||restoringHistory||!current||!projectStore?.historyList)return;
 await refreshHistory();const view=acceptedProposalHistoryView(current,captureView(),committed?.acceptance);if(historyState.activeId)writeBrowserEntry(historyState.activeId,view);
 savedDraftView=null;savedViewSignature=null;replacementReview=null;
 // The transaction already retained this exact view. Reuse only that confirmed
 // checkpoint identity; new drafts, a changed project, or an uncommitted view
 // must still pass the normal durable view-capture boundary.
 const active=historyState.activeEntry,committedView=committed?.view;
 if(committed?.project!==current||!committedView||historyState.jobId!==current.job.JOB_ID||historyState.activeProjectSha256!==current.projectSha256||!active)return;
 const sha256=globalThis.closedLoopHash.sha256Value,expected=sha256(committedView),retained=historyState.activeViewOverride?sha256(historyState.activeViewOverride):active.viewSha256;
 if(retained!==expected)return;
 // The new version holds the committed view. A capture of the view shown
 // after the change, in the same place, names it as the view it replaces.
 savedDraftView=committedView;
 if(sha256(view)!==expected)return;
 savedDraftView=view;savedViewSignature=sha256({jobId:current.job.JOB_ID,revision:current.revision,projectSha256:current.projectSha256||null,entryId:displayedHistoryEntryId||null,view});
}
async function navigateWithinVersion({activeView=current.activeView,activeStage=current.activeStage}={}){
 await captureCurrentView();const nextView=views.includes(activeView)?activeView:'Workflow',nextStage=Math.max(1,Math.min(schema.STAGE_COUNT,Number(activeStage)||1));
 if(current.activeView===nextView&&current.activeStage===nextStage)return;
 const project=current,revision=current.revision,projectSha256=current.projectSha256,source=captureView(),arrival={};
 const sourceCheckpoint=displayedBrowserEntry()?.checkpointId||historyState.activeId;
 const sameProject=()=>current===project&&current.revision===revision&&current.projectSha256===projectSha256;
 handoffNavigationSequence++;handoffReview=null;replacementReview=null;current.activeView=nextView;current.activeStage=nextStage;
 try{
  // Save the actual controls of the destination once, before publishing
  // its address. A second snapshot of an empty form would consume History.
  render();await captureCurrentView({coalesce:true,arrival});
  if(!sameProject())return;
  if(arrival.checkpointId){
   const entry=await writeRetainedBrowserEntry(arrival.checkpointId,arrival.view,{},sameProject);
   if(entry&&sameProject())savedViewSignature=globalThis.closedLoopHash.sha256Value({jobId:current.job.JOB_ID,revision,projectSha256:projectSha256||null,entryId:entry.entryId,view:arrival.view});
  }else if(operatorActionInFlight?.lookOnly&&globalThis.closedLoopStoreFull){
   // Looking remains possible at quota. Back has its original anchor in
   // this tab, but the address cannot claim that anchor saved this view.
   writeBrowserEntry(sourceCheckpoint,captureView(),{unsavedPosition:true});
  }else throw new Error('The selected view could not be saved.');
 }catch(error){
  if(sameProject()){savedViewSignature=null;savedDraftView=null;selectSavedView(source,{alreadyRebased:true});render();applySavedView(source);}
  throw error;
 }
 if(current.activeView==='Workflow')requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));else window.scrollTo(0,0);
}
function presentRestoredVersion(presentation,{writeEntry=false,stillCurrent=()=>true}={}){
 let selected=selectSavedView(presentation.view,{alreadyRebased:presentation.alreadyRebased})||presentation.view;
 savedDraftView=selected;savedViewSignature=null;
 if(selected.pendingMutation&&!replacementReview)throw new Error('The saved unaccepted replacement could not be restored. The current project remains recoverable in History.');
 for(const key of Object.keys(responseFileSelection))delete responseFileSelection[key];
 displayedHistoryEntryId=presentation.entryId;
 const finish=()=>{if(!stillCurrent())return;render();applySavedView(selected);pendingRestoredPresentation=null;};
 if(writeEntry)return writeRetainedBrowserEntry(presentation.checkpointId,selected,{restored:true},stillCurrent).then(finish);
 rememberPresentedEntry();finish();
}
async function restoreHistoryVersion(checkpointId,{jobId=current.job.JOB_ID,mode='HISTORY',view=null,traversal=false,pendingAction=null,pendingCapture=null,browserEntry=null}={}){
 if(!checkpointId)throw new Error('No retained version is available in that direction.');
 const sequence=++navigationSequence;historyRestoreController?.abort();const controller=new AbortController();historyRestoreController=controller;
 const preceding=historyRestoreTail,pendingUi=pendingAction,pendingOwner=pendingUi&&operatorActionInFlight?.promise===pendingUi?operatorActionInFlight:null,admittedCapture=(pendingCapture||capturingViewPromise)?.then(()=>null,error=>error),destination=history.state?.closedLoopHistory&&history.state.jobId===jobId&&history.state.checkpointId===checkpointId?history.state.entryId:null;
 let release,restoreOutcome='COMPLETED';const restoreStartedAt=operationClock();historyRestoreTail=new Promise(resolve=>{release=resolve;});
 ++focusPlacementSequence;historyRestoreVisible=false;clearTimeout(historyRestoreTimer);
 const timer=setTimeout(()=>{if(sequence!==navigationSequence)return;historyRestoreVisible=true;paintOperatorAction();announce('Restoring project and verifying saved files…');},OPERATION_LOADING_THRESHOLD_MS);historyRestoreTimer=timer;paintOperatorAction();
 try{
  await preceding;await pendingUi;
  const captureError=await admittedCapture;if(captureError)throw captureError;if(pendingOwner?.captureFailure)throw pendingOwner.captureFailure;
  await capturingViewPromise;if(sequence!==navigationSequence){restoreOutcome='INTERRUPTED';return;}
  if(!traversal)await captureCurrentView();if(sequence!==navigationSequence){restoreOutcome='INTERRUPTED';return;}
  if(browserEntryHasStoredView(browserEntry)){view=await materializeBrowserEntryView(browserEntry);if(sequence!==navigationSequence){restoreOutcome='INTERRUPTED';return;}}
  restoringHistory=true;replacementReview=null;
  const prior=jobId===current.job.JOB_ID?current:projects.find(project=>project.job.JOB_ID===jobId);
  const result=await projectStore.restoreCheckpoint(jobId,checkpointId,{expectedProjectRevision:prior?.revision,signal:controller.signal,mode,requireNavigationTarget:mode==='UNDO'||mode==='REDO'});
  // Keep our committed concurrency head even when a newer destination is queued.
  // The newer restore must not mistake our own completed activation for another tab.
  current=result.project;historyBrowseState=null;historyDestination=null;const index=projects.findIndex(project=>project.job.JOB_ID===jobId);if(index<0)projects.unshift(current);else projects[index]=current;
  pendingRestoredPresentation={project:current,checkpointId,entryId:destination,view:view||result.view||{activeView:'Workflow',activeStage:1},alreadyRebased:!view&&Boolean(result.view)};
  if(sequence!==navigationSequence)return;
  await loadAcceptanceSession();await refreshHistory();if(sequence!==navigationSequence)return;
  await presentRestoredVersion(pendingRestoredPresentation,{writeEntry:!traversal,stillCurrent:()=>sequence===navigationSequence});if(sequence===navigationSequence)announce('Saved version restored.');
 }catch(error){
  restoreOutcome=error.code==='RESTORE_INTERRUPTED'?'INTERRUPTED':'FAILED';
  if(sequence===navigationSequence&&error.code!=='RESTORE_INTERRUPTED'){
   if(pendingRestoredPresentation?.project===current){await loadAcceptanceSession();await refreshHistory();if(sequence===navigationSequence)await presentRestoredVersion(pendingRestoredPresentation);}
   if(error.code==='HISTORY_NAVIGATION_CHANGED')await refreshHistory();
   if(sequence===navigationSequence)reportActionFailure(error);
  }
  throw error;
 }finally{clearTimeout(timer);recordOperationLatency('restoration','Restoring project and verifying saved files…',restoreStartedAt,restoreOutcome);release();if(sequence===navigationSequence){historyRestoreTimer=null;restoringHistory=false;historyRestoreVisible=false;historyRestoreController=null;paintOperatorAction();}}
}

async function initializeHistoryNavigation(sessionCheckpoints=null,sessionWriteRefused=false){
 // A browser history entry has its own size limit. A refusal is not evidence
 // that the project database is full. Do not retry the same failed payload in
 // the recovery handler or sacrifice the restored form and its event handlers.
 let entryRefused=false;
 const rememberStartupView=(id,view,{unsavedPosition=false}={})=>{
  try{writeBrowserEntry(id,view,{replace:true,unsavedPosition});}
  catch(error){if(!browserEntrySizeFailure(error))throw error;entryRefused=true;}
 };
 history.scrollRestoration='manual';await refreshHistory();
 const session=await projectStore.metaGet('recoverySession:'+APPLICATION_SESSION_ID);if(session&&!Object.keys(session.checkpoints||{}).length){session.selectedProject=current.job.JOB_ID;session.checkpoints={[current.job.JOB_ID]:historyState.activeId};await projectStore.metaPut('recoverySession:'+APPLICATION_SESSION_ID,session).catch(error=>keepLookingWhenStoreFull(error,'Recording the session start'));}
 const url=new URL(location.href),entry=history.state?.closedLoopHistory?{...history.state}:null,version=url.searchParams.get('version'),jobId=url.searchParams.get('project');
 // A reload re-displays the entry this tab already presents and keeps the
 // stored active version. An entry is restored only as a traversal: this tab
 // last presented another entry of the project, against the head still stored.
 try{if(entry){
  if(browserEntryHasStoredView(entry))entry.view=await materializeBrowserEntryView(entry);
  const presented=presentedEntryBeforeReload(),own=entry.jobId===current.job.JOB_ID;
  // The entry's own project is shown again. When its stored copy fails its
  // integrity check, the version the entry names is restored from History, as
  // a reload always did for a damaged project.
  let damaged=false,unkept=null;
  if(!own){try{current=await materializeProject({_unloaded:true,job:{JOB_ID:entry.jobId}});await loadAcceptanceSession();await refreshHistory();await refreshProjectStorage();}catch(error){if(!DAMAGED_PROJECT_CODES.has(error.code))throw error;damaged=true;}}
  if(damaged||(own&&entry.checkpointId!==historyState.activeId&&presented?.entryId&&presented.entryId!==entry.entryId&&presented.jobId===entry.jobId&&presented.projectSha256&&presented.projectSha256===current.projectSha256))await restoreHistoryVersion(entry.checkpointId,{jobId:entry.jobId,view:entry.view,traversal:true});
  else{
   // A saved view is shown only with the work it was captured against.
   const viewSha256=globalThis.closedLoopHash.sha256Value(entry.view),facts=await projectStore.historyNavigationFacts(current.job.JOB_ID,{checkpointId:entry.checkpointId,viewSha256,expectedGeneration:historyState.generation});
   const work=saved=>saved?saved.workSha256||saved.projectSha256:null,stale=entry.checkpointId!==facts.activeId;
   let savedView=entry.view;
   if(stale&&!(work(facts.source)&&work(facts.source)===work(facts.active))){
    // What the page had not finished saving stays recoverable in History,
    // against the exact version it was entered on; nothing is activated.
    const source=facts.source;
    if(source&&!facts.hasSourceView){try{await projectStore.saveCheckpoint(current.job.JOB_ID,{expectedStateSha256:source.projectSha256,view:entry.view});}catch(error){unkept=error;if(globalThis.closedLoopProjectStore?.isStoreFullError?.(error))noteStoreFull(error);}await refreshHistory();}
    // Input History cannot hold against its own version is reported, never dropped silently.
    else if(!source&&savedViewHoldsInput(entry.view)&&!facts.hasView)unkept=new Error('That version is no longer retained in History.');
    // The entry keeps its own stage and position inside the active version,
    // whose drafts are shown only on the stage and view they were saved on.
    const active=await projectStore.readHistoryView?.(current.job.JOB_ID),position={activeView:entry.view.activeView,activeStage:entry.view.activeStage,scrollX:entry.view.scrollX,scrollY:entry.view.scrollY};
    savedView={...active,...position,...(active&&active.activeView===position.activeView&&Number(active.activeStage)===Number(position.activeStage)?{}:{drafts:{}})};
   }
   displayedHistoryEntryId=entry.entryId;const restoredEntryView=selectSavedView(savedView)||savedView;
   if(stale&&historyState.activeId)rememberStartupView(historyState.activeId,restoredEntryView||captureView(),{unsavedPosition:true});else rememberPresentedEntry();
   render();applySavedView(restoredEntryView);
   if(unkept)reportActionFailure(new Error('The saved view could not be restored. Your current project is preserved and History is available. What was entered on an earlier version in this tab could not be kept. '+String(unkept.message||unkept)));
  }
 }
 else if(version){
  if(!jobId)throw new Error('A saved-version link must identify its project.');
  // A copied link to the exact active version is a second view of that
  // version. Restoring it would mint another revision and invalidate the
  // original tab even though neither tab has changed the project.
  const generation=historyState?.generation;
  const exactHead=()=>jobId===current.job.JOB_ID&&historyState?.jobId===jobId&&
    Number.isSafeInteger(generation)&&historyState.generation===generation&&
    historyState.activeId===version&&historyState.activeEntry?.id===version&&
    !historyState.activeEntry.unavailable&&Boolean(current.projectSha256)&&
    historyState.activeEntry.projectSha256===current.projectSha256&&
    historyState.activeProjectSha256===current.projectSha256&&historyState.activeRevision===current.revision;
  const linkedView=exactHead()?await projectStore.readHistoryView(jobId,version):null;
  if(linkedView&&!linkedView.pendingMutation){
   await refreshHistory();
   if(!exactHead())throw new Error('This project changed while the saved view was opening. Reload to review the current version.');
   const selected=selectSavedView(linkedView)||linkedView;
   render();applySavedView(selected);rememberStartupView(version,selected);
  }else{
   await restoreHistoryVersion(version,{jobId,traversal:true});rememberStartupView(version,captureView());
  }
 }
 else{
  if(jobId&&jobId!==current.job.JOB_ID){const loaded={_unloaded:true,job:{JOB_ID:jobId}};current=await materializeProject(loaded);const index=projects.findIndex(project=>project.job.JOB_ID===jobId);if(index<0)projects.unshift(current);else projects[index]=current;}
  // The session opener has already verified and captured each existing project.
  // A URL with no browser entry must still authenticate its actual retained
  // view. Reuse the capture only if it names this same live canonical head
  // before and after that read; a migrated, new or concurrently changed head
  // takes the normal revision-checked Session start write.
  const id=current.job.JOB_ID,startId=sessionCheckpoints&&Object.hasOwn(sessionCheckpoints,id)?sessionCheckpoints[id]:null;
  const generation=historyState?.generation;
  const sameSessionHead=()=>typeof startId==='string'&&startId.length>0&&Number.isSafeInteger(generation)&&
    current.job.JOB_ID===id&&historyState?.jobId===id&&historyState.generation===generation&&
    historyState.sessionStartId===startId&&historyState.activeId===startId&&historyState.activeEntry?.id===startId&&
    !historyState.activeEntry.unavailable&&Boolean(current.projectSha256)&&historyState.activeEntry.projectSha256===current.projectSha256&&
    historyState.activeProjectSha256===current.projectSha256&&historyState.activeRevision===current.revision;
  const sessionAlreadyCaptured=sameSessionHead();
  let retainedView=await projectStore.readHistoryView?.(current.job.JOB_ID);if(retainedView)retainedView=selectSavedView(retainedView)||retainedView;
  // A position-only address can be opened while there is no room for
  // checkpoints. Never turn it back into a link to a different saved view.
  const stage=Number(url.searchParams.get('stage')),positionOnly=Number.isInteger(stage)&&stage>=1&&stage<=schema.STAGE_COUNT;
  if(positionOnly){
   const requested=url.searchParams.get('view'),view=requested&&views.includes(requested)?requested:'Workflow';
   if((stage!==current.activeStage||view!==current.activeView)&&retainedView){
    retainedView={...retainedView,activeStage:stage,activeView:view,drafts:{},handoffReview:null,pendingMutation:null,scrollX:'0',scrollY:'0'};
    selectSavedView(retainedView,{alreadyRebased:true});
   }
   current.activeStage=stage;current.activeView=view;
  }
  render();applySavedView(retainedView);
  if(sessionAlreadyCaptured&&retainedView)await refreshHistory();
  // Session creation already tried to save this browser's history. Under
  // quota pressure keep the verified view readable, without fabricating a
  // session receipt or immediately attempting the same write again.
  if(!sessionWriteRefused&&(!sessionAlreadyCaptured||!retainedView||!sameSessionHead())){
   try{await projectStore.saveCheckpoint(current.job.JOB_ID,{expectedProjectRevision:current.revision,sessionId:APPLICATION_SESSION_ID,label:'Session start'});}
   catch(error){keepLookingWhenStoreFull(error,'Saving the session start');}
   await refreshHistory();
  }
  // Restoring scroll waits for a paint. With no intervening storage await,
  // captureView can still see the previous page position.
  const startupView=captureView();
  for(const key of ['scrollX','scrollY'])if(retainedView?.[key]!=null)startupView[key]=retainedView[key];
  if(historyState.activeId)rememberStartupView(historyState.activeId,startupView,{unsavedPosition:positionOnly});
  render();applySavedView(startupView);
 }
 }catch(error){await refreshHistory();if(historyState.activeId)rememberStartupView(historyState.activeId,captureView());render();if(globalThis.closedLoopProjectStore?.isStoreFullError?.(error))noteStoreFull(error,{operation:'Restoring the saved view'});else reportActionFailure(new Error('The saved view could not be restored. Your current project is preserved and History is available. '+String(error.message||error)));}
 if(entryRefused)reportActionFailure(new Error('This browser could not save the tab position. The workbook is open. Use History to find saved versions before relying on a copied link.'));
 window.addEventListener('popstate',event=>{const destination=event.state;if(!destination?.closedLoopHistory)return;const pendingCapture=captureCurrentView();void restoreHistoryVersion(destination.checkpointId,{jobId:destination.jobId,view:destination.view,browserEntry:destination,traversal:true,pendingAction:operatorActionInFlight?.promise,pendingCapture}).catch(()=>{});});
 // Remember the current entry synchronously, then persist the complete view.
 // A later edit is coalesced behind an in-flight checkpoint, never dropped.
 let scrollViewTimer=null;
 const canPreserveView=()=>Boolean(current&&!operatorActionInFlight&&!historyRestoreController&&!restoringHistory);
 // Both synchronous view captures below read one immutable action per stage.
 const preserveView=(typed=null)=>{clearTimeout(scrollViewTimer);scrollViewTimer=null;if(!canPreserveView())return;const previousPresentationActions=presentationActions;presentationActions=new Map();try{
   const entry=displayedBrowserEntry();let coalesce=true;
   if(entry?.jobId===current.job.JOB_ID)try{writeBrowserEntry(entry.checkpointId,captureView(),{replace:true,unsavedPosition:entry.unsavedPosition});}
   catch(error){if(!browserEntrySizeFailure(error))throw error;coalesce=false;}
   void captureCurrentView({coalesce,typed}).catch(reportActionFailure);
  }finally{presentationActions=previousPresentationActions;}};
 document.addEventListener('input',event=>{if(event.target?.closest?.('#screen')&&isWorkflowDraftControl(event.target))preserveView(event.target);});
 // A scroll gesture may emit dozens of events. Save its final position once,
 // while edits, navigation and page departure retain their immediate capture.
 window.addEventListener('scroll',()=>{clearTimeout(scrollViewTimer);if(canPreserveView())scrollViewTimer=setTimeout(()=>preserveView(),180);},{passive:true});
 window.addEventListener('pagehide',()=>preserveView());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')preserveView();});
}

function syncStagePickerShell(){
 const select=$('#stage-picker');if(!select)return;let shell=select.closest('.stage-picker-shell');
 if(!shell){shell=document.createElement('div');shell.className='stage-picker-shell';select.before(shell);shell.append(select);const display=document.createElement('span');display.className='stage-picker-display';display.setAttribute('aria-hidden','true');shell.append(display);}
 const display=shell.querySelector('.stage-picker-display');if(display)display.textContent=select.selectedOptions[0]?.textContent||'';
}
let renderedViewIdentity=null;
// The sole next-action surface belongs to the whole current view, not a short
// details panel. Its sticky inset follows the actual header and tab geometry.
// Forward progress therefore never needs an upward jump to recover its control.
let workflowActionInsetFrame=null;
function updateWorkflowActionInset(){
 const screen=$('#screen');if(!screen?.style||typeof globalThis.getComputedStyle!=='function')return;
 let inset=0;
 for(const selector of ['.app-header','.view-tabs']){const node=$(selector);if(!node)continue;const position=globalThis.getComputedStyle(node).position;if(position==='sticky'||position==='fixed')inset=Math.max(inset,Number(node.getBoundingClientRect().bottom)||0);}
 const value=`${Math.max(0,Math.ceil(inset))}px`;if(screen.style.getPropertyValue('--workflow-action-inset')!==value)screen.style.setProperty('--workflow-action-inset',value);
 const summary=$('#next-required-action');let contentInset=inset+(summary?.getBoundingClientRect().height||0);
 for(const selector of ['#operation-error','#app-operation-status']){const node=$(selector);if(node&&!node.hidden&&globalThis.getComputedStyle(node).visibility!=='hidden')contentInset=Math.max(contentInset,node.getBoundingClientRect().bottom);}
 const contentValue=`${Math.max(0,Math.ceil(contentInset))}px`;if(screen.style.getPropertyValue('--workflow-content-inset')!==contentValue)screen.style.setProperty('--workflow-content-inset',contentValue);
}
function scheduleWorkflowActionInset(){if(workflowActionInsetFrame!==null)return;workflowActionInsetFrame=requestAnimationFrame(()=>{workflowActionInsetFrame=null;updateWorkflowActionInset();});}
globalThis.addEventListener?.('scroll',scheduleWorkflowActionInset,{passive:true});
globalThis.addEventListener?.('resize',scheduleWorkflowActionInset,{passive:true});
globalThis.visualViewport?.addEventListener('resize',scheduleWorkflowActionInset,{passive:true});
globalThis.addEventListener?.('resize',()=>paintMobileDeviceFacts(),{passive:true});
function render(){if(!current)return;const viewIdentity=JSON.stringify([current.job.JOB_ID,current.activeView,current.activeStage]);const enteringView=renderedViewIdentity!==viewIdentity;renderedViewIdentity=viewIdentity;unloadInactiveProjects();paintStorageHealth();if(promptPreviewCache?.project!==current)promptPreviewCache=null;detailViews.clear();header();const previousPresentationActions=presentationActions;presentationActions=new Map();try{$('#screen').innerHTML=({Overview:overview,Project:projectView,Workflow:workflow,Records:records,Files:files,Release:release}[current.activeView]||overview)();if(handoffReviewMatchesSelection())$('#screen').insertAdjacentHTML('afterbegin',handoffReviewMarkup());if(replacementReview?.next&&!$('#replacement-confirmation'))$('#screen').insertAdjacentHTML('afterbegin',replacementConfirmationMarkup(current.activeStage));updateStageHelp();}finally{presentationActions=previousPresentationActions;}wire();wireDetails();syncStagePickerShell();paintOperatorAction();updateWorkflowActionInset();if(enteringView&&!restoringHistory)window.scrollTo(0,0);document.dispatchEvent(new Event('closed-loop-rendered'));}
async function saveJob(){const sourceCountInput=document.querySelector('[data-job="DESIRED_SOURCE_COUNT"]');if(sourceCountInput){sourceCountInput.setCustomValidity('');const raw=sourceCountInput.value.trim(),numeric=Number(raw);if(raw!==''&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(numeric))){sourceCountInput.setCustomValidity('Enter a whole number of 0 or more, or leave this field blank.');actionFocusTarget=sourceCountInput;sourceCountInput.focus();sourceCountInput.reportValidity();announce('source count must be a whole number or blank');return;}}const changed=[];let next=null;document.querySelectorAll('[data-job]').forEach(x=>{const key=x.dataset.job,value=x.type==='number'?(x.value===''?null:Number(x.value)):x.value;if((next||current).job[key]!==value){if(!next)next=clone(current,engine.copyProjectForEditing);next.job[key]=value;changed.push(key);}});if(!changed.length){current.activeView='Workflow';current.activeStage=canonicalCurrentStage();render();focusAfterAction($('#next-required-action'));return;}next.projectData.userEntered={...next.projectData.userEntered,objective:next.job.EXACT_USER_OBJECTIVE_VERBATIM,suppliedMaterials:next.job.SUPPLIED_MATERIALS_INVENTORY,requiredOutputFormat:next.job.REQUIRED_OUTPUT_FORMAT,deadlineOrTemporalScope:next.job.DEADLINE_OR_TEMPORAL_SCOPE,desiredSourceCount:next.job.DESIRED_SOURCE_COUNT,knownAuthorities:next.job.KNOWN_AUTHORITATIVE_SOURCES,availableTools:next.job.AVAILABLE_TOOLS,prohibitedActions:next.job.PROHIBITED_ACTIONS,explicitRequirements:String(next.job.EXPLICIT_USER_REQUIREMENTS||'').split(/\r?\n/).filter(Boolean)};engine.recordHumanInputVersion(next,changed,'HUMAN_OPERATOR');await persistReplacement(next);announce('Project information saved.');current.activeView='Workflow';current.activeStage=canonicalCurrentStage();render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}
// This is the synchronous human-field preparation owner. It grants no new
// authority: the engine owns field validation, input versioning and invalidation.
// Persist/review retains the exact returned candidate; confirmation never reruns
// this preparation. A future paged owner must implement those complete engine
// dependencies before replacing this compatibility path.
function prepareHumanStageFields(source,fieldInputs,readOperatorLabel){
 const stage=source.activeStage,changed=[];let next=null;
 for(const {field,value} of fieldInputs){
  const observed=next||source;
  if(observed.stages[stage].humanData[field]===value)continue;
  if(!next)next=clone(source,engine.copyProjectForEditing);
  engine.recordHumanDecision(next,{stage,field,value,operatorLabel:readOperatorLabel()});
  changed.push(field);
 }
 if(!next)return null;
 engine.recordHumanInputVersion(next,changed.map(field=>`STAGE_${stage}:${field}`),'HUMAN_OPERATOR');
 if(source.stages[stage].status==='COMPLETE')engine.invalidateStageForAuthorityChange(next,{stage,reason:'Human-owned stage input changed after completion.',operatorLabel:readOperatorLabel()});
 return next;
}
async function saveHumanStageFields(){
 const inputs=(function*(){for(const control of document.querySelectorAll('[data-human-stage-field]'))yield {field:control.dataset.humanStageField,value:control.value};})();
 const next=prepareHumanStageFields(current,inputs,()=>$('#operator-label')?.value.trim()||'HUMAN_OPERATOR');
 if(next)await persistReplacement(next);
 render();
}
async function saveHumanAnswers(){const requests=new Map(safe(current.projectData.humanInputRequests).map(q=>[q.requestId,q]));const answers=Object.fromEntries([...document.querySelectorAll('[data-human-answer]')].map(x=>{const q=requests.get(x.dataset.humanAnswer);let value;if(x.multiple)value=[...x.selectedOptions].map(o=>o.value);else if(q?.answerType==='BOOLEAN')value=x.value===''?'':x.value==='true';else if(x.type==='number')value=x.value===''?'':schema.canonicalDecimal(x.value);else value=x.value;return [x.dataset.humanAnswer,value];}));try{const result=ingestion.answerHumanInput(current,answers,{operator:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(result.project);announce('human answers saved');render();focusAfterAction($('#next-required-action'));}catch(error){const control=error?.requestId?`[data-human-answer="${CSS.escape(error.requestId)}"]`:null;reportActionFailure(control?Object.assign(error,{control}):error);}}
async function confirmStageOne(){try{const next=clone(current),operatorLabel=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR',latest=engine.acceptedChanges(next,1).at(-1);if(!latest)throw new Error('Stage 01 confirmation requires a current accepted response.');engine.recordStageConfirmation(next,1,true,'The represented objective and deliverable match the human operator intent.',operatorLabel,{acceptedChangeId:latest.changeId,inputVersion:engine.inputVersionForStage(next,1),operatorLabel});await persistReplacement(next);announce('intent confirmation saved');render();focusAfterAction($('#next-required-action'));}catch(error){announce('intent confirmation blocked');reportActionFailure(error);}}
async function savePromptRecord(n,retry=true){
  if(!externalAgentOperation(n))throw new Error(`Operation ${selectedOperation(n)} is ${operationExecutorClass(n)} and must be completed in the application; no external prompt exists.`);
  const jobId=current.job.JOB_ID,existing=currentPromptRecord(n),needsSchedule=existing&&(existing.contextManifest?.verificationScheduleVersion!==globalThis.closedLoopWorkflowSchema.TIMING_SCHEDULE_CONTRACT.schema||existing.contextManifest?.targetAvailabilityContractVersion!==globalThis.closedLoopWorkflowSchema.TARGET_CONDITION_CONTRACT.schema||existing.contextManifest?.proofExpressionContractVersion!==globalThis.closedLoopWorkflowEngine.PROOF_EXPRESSION_CONTRACT.schema);if(existing&&!needsSchedule)return existing;
  const expectedProjectRevision=Number(current.revision||0),next=clone(current);
  if(needsSchedule){const reservation=safe(next.projectData.operationReservations).find(r=>engine.recordId(r,'operationReservations')===existing.operationReservationId);if(reservation)engine.transitionOperationReservation(reservation,'SUPERSEDED');}
  const created=globalThis.closedLoopPromptEngine.reserveAndBuildPromptRecord(next,n,promptOptions(n),{owningTabInstance:TAB_INSTANCE_ID}),record=created.prompt;
  try{await persistReplacement(next,{expectedProjectRevision});}catch(error){if(retry&&error?.code==='STALE_PROJECT_REVISION'&&current.job.JOB_ID===jobId&&current.activeStage===n)return savePromptRecord(n,false);throw error;}
  const committed=currentPromptRecord(n);if(!committed||committed.instructionId!==record.instructionId||!committed.transportBindingRequired)throw new Error('The generated prompt was not committed with its controlling reservation revision.');return committed;
}
function promptTransportFilename(record,stage){const raw=`${current?.job?.JOB_ID||'JOB'}_${String(stage).padStart(2,'0')}_${record?.operation||selectedOperation(stage)||'COMPLETE'}_${record?.instructionId||record?.promptId||'INSTRUCTION'}.txt`;return globalThis.closedLoopHash.normalizeFilename(raw).canonicalPath;}
let promptExportInFlight=null;
const promptExportRequests=new Map();
// One-use UI continuation only. Package/member owners still re-read all bytes
// and independently decide current authorization before any transfer.
const autoHandoffContinuations=new WeakMap(),autoHandoffDenial=Symbol('auto-handoff-denial');
// Inside an operator action whose project activation is unchanged, the
// action's own final capture (runOperatorAction) saves the current view after
// placing its deferred focus target, so a capture of that same view a moment
// before it is superseded. Outside an action every capture is kept.
function finalActionCaptureFollows(){return typeof operatorActionInFlight!=='undefined'&&Boolean(operatorActionInFlight)&&(current?.historyActivationId||null)===operatorActionInFlight.activationId&&typeof historyRestoreController!=='undefined'&&!historyRestoreController;}
function handoffContinuationValues(record,args,origin,actionKey){
 const field=(value,key)=>{const item=value?.[key];return {present:Boolean(value&&Object.hasOwn(value,key)),type:typeof item,value:item===undefined?null:item};};
 const {project,...options}=args;
 return {record,options,project:{job:field(project?.job,'JOB_ID'),jobId:field(project,'jobId'),revision:field(project,'revision'),historyActivationId:field(project,'historyActivationId'),projectSha256:field(project,'projectSha256')},origin,selection:handoffSelection(),actionKey};
}
function captureHandoffContinuation(record,args,origin,actionKey){
 try{
  if(!record||actionKey==='capability-request'||actionKey==='review')return null;
  const api=globalThis.closedLoopHash,serialize=api?.stableStringify;if(typeof serialize!=='function')return null;
  return {record,api,serialize,values:serialize(handoffContinuationValues(record,args,origin,actionKey))};
 }catch{return null;}
}
function handoffContinuationMatches(capture,record,args,origin,actionKey){
 try{return Boolean(capture)&&record===capture.record&&globalThis.closedLoopHash===capture.api&&capture.api.stableStringify===capture.serialize&&capture.serialize(handoffContinuationValues(record,args,origin,actionKey))===capture.values;}catch{return false;}
}
function retainAutoHandoffContinuation(capture,review,record,origin,actionKey){
 try{
  if(review?.authorization?.allowed!==true||!handoffContinuationMatches(capture,record,handoffPackageArguments(record),origin,actionKey))return null;
  const token={};autoHandoffContinuations.set(token,{capture,review,reviewValues:capture.serialize(review)});return token;
 }catch{return null;}
}
function autoHandoffReviewMatches(reuse,record,origin,actionKey,args=null){
 try{return Boolean(reuse)&&handoffContinuationMatches(reuse.capture,record,args||handoffPackageArguments(record),origin,actionKey)&&reuse.review.authorization.allowed===true&&reuse.capture.serialize(reuse.review)===reuse.reviewValues;}catch{return false;}
}
async function readAutoHandoffInput(read){
 try{return await read();}catch(error){
  const review=error?.review;
  if(!['HANDOFF_AUTHORIZATION_REQUIRED','HANDOFF_CREDENTIAL_SECRET_BLOCKED'].includes(error?.code)||review?.authorization?.allowed!==false||!Array.isArray(review.members)||!review.scan||!Array.isArray(review.scan.findings))throw error;
  return {[autoHandoffDenial]:review};
 }
}
function handoffSelection(){return {jobId:current.job.JOB_ID,stage:Number(current.activeStage),operation:selectedOperation(current.activeStage),runId:runSelection[current.activeStage]||null,activeView:current.activeView,historyActivationId:current.historyActivationId||null,navigationSequence:handoffNavigationSequence};}
function handoffReviewMatchesSelection(){return Boolean(handoffReview?.origin)&&JSON.stringify(handoffReview.origin)===JSON.stringify(handoffSelection());}
function assertHandoffSelection(origin){if(JSON.stringify(origin)!==JSON.stringify(handoffSelection()))throw new Error('The selected project, stage, operation or view changed. Return to the intended stage and review its current sharing permissions. No files were exported.');}
function retainHandoffReview(review,actionKey,origin){
 // History retains the display and input draft, not authority. Every subsequent
 // command derives its subject again from the current stored package bytes.
 const {subject,...authorization}=review.authorization;
 handoffReview={origin:clone(origin),actionKey:actionKey==='review'?'stage-files':actionKey,review:{...(review.capabilityRequest?{capabilityRequest:clone(review.capabilityRequest)}:{}),members:clone(review.members),authorization:clone(authorization),scan:clone(review.scan)}};
}
function presentHandoffReview(review,actionKey,origin,{preserveDrafts=false,message=null}={}){
 const saved=captureView(),focused=preserveDrafts?document.activeElement?.id:null;if(!preserveDrafts)saved.drafts=Object.fromEntries(Object.entries(saved.drafts||{}).filter(([key])=>!key.startsWith('#handoff-')));
 retainHandoffReview(review,actionKey,origin);render();
 applySavedView(saved,{position:false});const confirmation=$('#handoff-confirmed');if(confirmation)confirmation.checked=false;if(focused)focusAfterAction($('#'+CSS.escape(focused)),{reason:'RETURN'});
 else focusAfterAction($('#handoff-review'),{reason:'CORRECTION'});
 announce(message||'Review the exact files and sharing permissions. No files have been exported.');
}
function handoffReviewMarkup(){
 const gpt=handoffReview.actionKey==='send-gpt';
 const review=handoffReview.review,a=review.authorization,c=schema.HANDOFF_AUTHORIZATION_CONTRACT,required=new Set(safe(a.requiredPurposes)),purposes=safe(a.applicablePurposes),riskAction=safe(a.risk?.actionContracts)[0]||{};
 const input=(id,title,value='')=>`<div class="field full"><label for="${esc(id)}">${esc(title)}</label><textarea id="${esc(id)}">${esc(value)}</textarea></div>`;
 if(gpt)required.add('DISCLOSURE_AUTHORIZATION');
 const disclosures=purposes.includes('DISCLOSURE_AUTHORIZATION')?c.disclosureFields.map(key=>gpt&&['recipient','provider'].includes(key)?`<div class="field full"><label for="handoff-${key}">${esc(label(key))}</label><textarea id="handoff-${key}" readonly>${key==='recipient'?'OpenAI Responses API':'OpenAI'}</textarea></div>`:input('handoff-'+key,label(key),gpt?'':a.disclosure?.[key]||'')).join(''):'';
 const action=purposes.includes('EXTERNAL_ACTION_RISK_AUTHORIZATION')?`<fieldset><legend>Exact external action</legend>${c.actionFields.map(key=>key==='riskClasses'?`<div class="field full"><label for="handoff-riskClasses">Action risk classes</label><select id="handoff-riskClasses" multiple>${c.riskClasses.map(value=>`<option value="${esc(value)}"${safe(riskAction.riskClasses).includes(value)?' selected':''}>${esc(label(value))}</option>`).join('')}</select><span class="help">Select every applicable class. Resolve unknown risk before authorizing.</span></div>`:input('handoff-action-'+key,label(key),riskAction[key]||'')).join('')}</fieldset>`:'';
 const inspection=a.inspectionRequired?`<fieldset><legend>Inspect possible credential markers</legend><p>A pattern match may be an example, but a clean scan does not prove that secrets are absent. Inspect the flagged original files locally. Never approve actual credentials.</p>${details('Flagged locations',safe(review.scan?.findings).filter(row=>row&&typeof row==='object').map(row=>({file:row.canonicalPath,rule:row.ruleId,offset:row.offset})),true)}<div class="field full"><label for="handoff-inspection-classification">Inspection result</label><select id="handoff-inspection-classification"><option value="">Select after inspecting the exact files</option>${c.scanInspection.classificationValues.map(value=>`<option value="${esc(value)}">${esc(label(value))}</option>`).join('')}</select></div>${input('handoff-inspection-basis','Basis for the noncredential determination')}</fieldset>`:'';
 return `<section class="panel" id="handoff-review" tabindex="-1" aria-labelledby="handoff-review-heading"><h2 class="section-title" id="handoff-review-heading">Review external sharing</h2>${gpt?'<p class="notice">Approve one request to OpenAI using GPT-5.4 mini. CLRT sends the listed files through its Cloudflare service. API charges may apply. The reply is checked locally and any proposal needs your review. Use manual export for tools, binary inputs or additional output files.</p>':''}${review.capabilityRequest?'<p class="notice">This is a readiness-report request only. Approval permits sharing this request; it does not authorize executing the test or search.</p>':''}<p>These are the exact files proposed for the selected operation. Approval applies to this content and recipient/provider. Material changes require a new review. Downloading a package does not prove it was sent.</p><p class="help">Known-pattern scan: ${esc(safe(schema.HANDOFF_SECRET_SCAN_CONTRACT.literalEncodings).join(', '))} literal bytes.${schema.HANDOFF_SECRET_SCAN_CONTRACT.compressedOrContainerDecoding?'':' Compressed or container contents are not decoded.'} A clean scan does not establish a file classification or prove that secrets are absent.</p>${a.reasons.length?`<div class="notice ${a.blocked?'danger':'warn'}">${a.reasons.map(esc).join('<br>')}</div>`:'<p class="notice">Current sharing permissions allow this handoff.</p>'}${details('Files proposed for sharing',safe(review.members).filter(row=>row&&typeof row==='object').map(row=>({path:row.canonicalPath,classification:row.disclosureClassification,bytes:row.byteSize,sha256:row.sha256})),true)}${a.canAuthorize?`<fieldset><legend>Decisions to record</legend>${purposes.map(purpose=>`<label><input id="handoff-purpose-${esc(purpose)}" type="checkbox" value="${esc(purpose)}"${required.has(purpose)?' checked':''}> ${esc(label(purpose))}</label>`).join('')}<p class="help">Select the decisions to approve, update, or revoke. If action authorization is selected, save it first; then review the updated files and confirm disclosure separately. Previous decisions remain in History.</p></fieldset>${disclosures}${action}${inspection}${input('handoff-operator','Human operator label')}<label><input id="handoff-confirmed" type="checkbox"> I am recording my own decision for the exact files and selected purposes.</label><div class="button-row"><button id="authorize-handoff" class="primary" type="button">${gpt&&!required.has('EXTERNAL_ACTION_RISK_AUTHORIZATION')?'Approve and send to GPT':'Save authorization and continue'}</button><button id="revoke-handoff" type="button">Revoke selected permissions</button></div>`:''}<div class="button-row">${a.allowed&&!gpt?'<button id="continue-handoff" type="button">Continue with current permissions</button>':''}${a.credentialProhibited&&current.activeStage===1&&engine.stageOneSuppliedInputSelection(current).some(row=>row.withdrawable)?'<button id="open-input-correction" type="button">Correct supplied inputs</button>':''}<button id="close-handoff-review" type="button">Close review</button></div><p class="help">${a.credentialProhibited?'Credential-secret content cannot be approved. Keep the original private. This handoff must use reviewed nonsecret inputs before it can continue.':'Sharing and action authorization are recorded human decisions; they do not establish that an external action occurred.'}</p></section>`;
}
async function promptExport(action,actionKey=null,continuation=null){
  const origin=handoffSelection(),stage=origin.stage,jobId=origin.jobId,preceding=promptExportInFlight,key=actionKey?`${jobId}:${stage}:${origin.operation}:${origin.runId||''}:${actionKey}`:null;
  if(key&&promptExportRequests.has(key))return promptExportRequests.get(key).catch(()=>{});
  let reuse=autoHandoffContinuations.get(continuation);autoHandoffContinuations.delete(continuation);
  const request=(async()=>{
   if(preceding)await preceding.catch(()=>{});assertHandoffSelection(origin);
   if(reuse&&!autoHandoffReviewMatches(reuse,reuse.capture.record,origin,actionKey))reuse=null;
   announce('preparing files');await new Promise(resolve=>setTimeout(resolve,0));assertHandoffSelection(origin);
   if(reuse&&!autoHandoffReviewMatches(reuse,reuse.capture.record,origin,actionKey))reuse=null;
   const record=await savePromptRecord(stage);assertHandoffSelection(origin);const args=handoffPackageArguments(record);
   if(reuse&&!autoHandoffReviewMatches(reuse,record,origin,actionKey,args))reuse=null;
   const review=reuse?reuse.review:await projectStore.prepareExecutionPackageReview(args);assertHandoffSelection(origin);
   if(actionKey==='review'||!review.authorization.allowed){await captureCurrentView();assertHandoffSelection(origin);presentHandoffReview(review,actionKey,origin);if(!finalActionCaptureFollows())await captureCurrentView();return;}
   if(actionKey==='send-gpt'&&!reuse){
    await captureCurrentView();assertHandoffSelection(origin);
    presentHandoffReview(review,'send-gpt',origin,{message:'Review this request to OpenAI. Prior permissions cannot send files automatically.'});
    if(!finalActionCaptureFollows())await captureCurrentView();
    return;
   }
   if(!reuse)return action(record,args,review,origin);
   const result=await action(record,args,review,origin,true);
   if(result?.[autoHandoffDenial]){assertHandoffSelection(origin);await captureCurrentView();assertHandoffSelection(origin);presentHandoffReview(result[autoHandoffDenial],actionKey,origin);await captureCurrentView();return;}
   return result;
  })();
  promptExportInFlight=request;if(key)promptExportRequests.set(key,request);
  try{return await request;}catch(error){reportActionFailure(error);}finally{reuse=null;if(promptExportInFlight===request)promptExportInFlight=null;if(key&&promptExportRequests.get(key)===request)promptExportRequests.delete(key);}
}
async function recordCurrentHandoffAuthorization(authorized){
 const retainedView=captureView(),retainedOrigin=handoffSelection(),retainedFocus=document.activeElement?.id||(authorized?'authorize-handoff':'revoke-handoff');let decisionSaved=false;
 try{
 const pending=handoffReview;if(!handoffReviewMatchesSelection())throw new Error('Review the current operation before recording sharing permissions.');
 const values=Object.fromEntries(schema.HANDOFF_AUTHORIZATION_CONTRACT.disclosureFields.map(key=>[key,$('#handoff-'+key)?.value.trim()||''])),purposes=safe(pending.review.authorization.applicablePurposes).filter(purpose=>$('#handoff-purpose-'+purpose)?.checked),confirmed=$('#handoff-confirmed')?.checked===true,operatorLabel=$('#handoff-operator')?.value.trim()||'',action=Object.fromEntries(schema.HANDOFF_AUTHORIZATION_CONTRACT.actionFields.map(key=>[key,key==='riskClasses'?[...($('#handoff-riskClasses')?.selectedOptions||[])].map(option=>option.value):$('#handoff-action-'+key)?.value.trim()||''])),scanInspection={classification:$('#handoff-inspection-classification')?.value||'',basis:$('#handoff-inspection-basis')?.value.trim()||''};
 if(!purposes.length)throw Object.assign(new Error('Select at least one decision to record.'),{control:'#handoff-review'});
 if(!confirmed||!operatorLabel)throw Object.assign(new Error('Enter your operator label and explicitly confirm your decision.'),{control:!operatorLabel?'#handoff-operator':'#handoff-confirmed'});
 const gptTransfer=authorized&&pending.actionKey==='send-gpt'&&!purposes.includes('EXTERNAL_ACTION_RISK_AUTHORIZATION');
 if(gptTransfer){
  if(!gptAvailable(current.activeStage)||!purposes.includes('DISCLOSURE_AUTHORIZATION')||values.recipient!=='OpenAI Responses API'||values.provider!=='OpenAI'||!values.suitabilityBasis)throw new Error('Confirm disclosure to OpenAI and explain why these files are suitable to share.');
  await gptRequest('status');assertHandoffSelection(pending.origin);
 }
 const origin=clone(pending.origin),capabilityTarget=pending.review.capabilityRequest?.targetId,record=capabilityTarget?null:await savePromptRecord(origin.stage);assertHandoffSelection(origin);if(capabilityTarget)assertCapabilityRequestSelection(capabilityTarget);
 const review=capabilityTarget?await projectStore.prepareCapabilityRequestReview({project:current,targetId:capabilityTarget}):await projectStore.prepareExecutionPackageReview(handoffPackageArguments(record));assertHandoffSelection(origin);if(capabilityTarget)assertCapabilityRequestSelection(capabilityTarget);
 if(review.authorization.subjectSha256!==pending.review.authorization.subjectSha256){await captureCurrentView();assertHandoffSelection(origin);if(capabilityTarget)assertCapabilityRequestSelection(capabilityTarget);presentHandoffReview(review,pending.actionKey,origin,{preserveDrafts:true,message:'The proposed files changed. Review the updated contents and confirm a new decision. Nothing was authorized or exported.'});await captureCurrentView();return;}
 const next=clone(current),expectedProjectRevision=Number(current.revision||0),riskFirst=authorized&&purposes.includes('EXTERNAL_ACTION_RISK_AUTHORIZATION'),decisions=riskFirst?['EXTERNAL_ACTION_RISK_AUTHORIZATION']:purposes;
 let gptDecision;
 for(const purpose of decisions)gptDecision=engine.recordHandoffAuthorization(next,{...(capabilityTarget?{capabilityRequest:review.capabilityRequest}:{promptRecord:record}),members:review.members,scan:review.scan,purpose,...values,action,scanInspection,operatorLabel,confirmed,authorized});
 // The canonical decision advances the revision and expires the old prompt.
 // Prepare its replacement in the same transaction instead of saving the
 // complete project and recovery history a second time for transport alone.
 // Keep a separate decision-only candidate if prompt preparation cannot finish.
 let committing=next,promptPreparationError=null;
 if(!capabilityTarget){
  const prepared=clone(next);
  try{
   const reservation=safe(prepared.projectData.operationReservations).find(row=>engine.recordId(row,'operationReservations')===record.operationReservationId);
   if(!reservation)throw new Error('The reviewed instruction reservation is unavailable.');
   engine.transitionOperationReservation(reservation,'EXPIRED_BY_SCOPE');
   // Derive the same current projections that canonical persistence will retain
   // before their exact bytes become the replacement instruction's material.
   engine.recalculate(prepared);
   globalThis.closedLoopPromptEngine.reserveAndBuildPromptRecord(prepared,origin.stage,promptOptions(origin.stage),{owningTabInstance:TAB_INSTANCE_ID});
   committing=prepared;
  }catch(error){promptPreparationError=error;}
 }
 await persistReplacement(committing,{expectedProjectRevision,viewRetainedByWrite:true});decisionSaved=true;
 assertHandoffSelection(origin);const checkbox=$('#handoff-confirmed');if(checkbox)checkbox.checked=false;
 // Commit is complete. Regeneration may still fail; keep the decision and the
 // operator's draft recoverable, and never announce an export at this boundary.
 announce(riskFirst?'Action authorization saved. Preparing the updated files for disclosure review.':authorized?'Sharing decision saved. Checking the current handoff.':'Selected permissions revoked. No files were exported.');
 if(promptPreparationError)throw promptPreparationError;
 const freshRecord=capabilityTarget?null:await savePromptRecord(origin.stage);assertHandoffSelection(origin);if(capabilityTarget)assertCapabilityRequestSelection(capabilityTarget);
  const freshArgs=capabilityTarget?null:handoffPackageArguments(freshRecord),continuationCapture=!capabilityTarget&&!riskFirst&&authorized?captureHandoffContinuation(freshRecord,freshArgs,origin,pending.actionKey):null;
  const freshReview=capabilityTarget?await projectStore.prepareCapabilityRequestReview({project:current,targetId:capabilityTarget}):await projectStore.prepareExecutionPackageReview(freshArgs,{retainPackage:continuationCapture!==null&&['stage-files','send-gpt'].includes(pending.actionKey)});assertHandoffSelection(origin);if(capabilityTarget)assertCapabilityRequestSelection(capabilityTarget);
  const continuation=continuationCapture?retainAutoHandoffContinuation(continuationCapture,freshReview,freshRecord,origin,pending.actionKey):null;
 presentHandoffReview(freshReview,pending.actionKey,origin,{preserveDrafts:true,message:riskFirst?'Action authorization saved. Review the updated files, select disclosure authorization and confirm the sharing decision. No files were exported.':authorized?'Sharing decision saved. Current files checked.':'Selected permissions revoked. No files were exported.'});
 if(riskFirst){const risk=$('#handoff-purpose-EXTERNAL_ACTION_RISK_AUTHORIZATION'),disclosure=$('#handoff-purpose-DISCLOSURE_AUTHORIZATION');if(risk)risk.checked=false;if(disclosure)disclosure.checked=safe(freshReview.authorization.requiredPurposes).includes('DISCLOSURE_AUTHORIZATION');}
 // An authorized continuation records its transfer in an operational write
 // that retains this reviewed view as its History view (recordInstructionExport);
 // a denial, or a transfer needing no write, captures this view first. A
 // denial inside the operator action leaves it to the action's final capture.
 const continuing=!riskFirst&&authorized&&freshReview.authorization.allowed&&freshReview.authorization.subjectSha256===review.authorization.subjectSha256;
 if(!continuing&&finalActionCaptureFollows())return;
 if(!continuing||capabilityTarget)await captureCurrentView();
 if(continuing&&gptTransfer&&(!gptDecision||freshReview.authorization.disclosure.disclosureAuthorizationIds[0]!==engine.recordId(gptDecision,'humanDecisions')))throw new Error('The current GPT disclosure could not be verified. Nothing was sent.');
 if(continuing){assertHandoffSelection(origin);return resumeHandoff(pending.actionKey,continuation);}
 }catch(error){
  if(JSON.stringify(retainedOrigin)===JSON.stringify(handoffSelection())){if(handoffReviewMatchesSelection()&&!$('#handoff-review'))render();applySavedView(retainedView,{position:false});if(retainedFocus&&$('#'+CSS.escape(retainedFocus))&&!error.control)error.control='#'+CSS.escape(retainedFocus);}
  if(decisionSaved)throw Object.assign(new Error('The sharing decision was saved, but continuation did not finish. Review the current handoff before exporting. '+String(error?.message||error)),{cause:error,control:error.control});
  throw error;
 }
}
function resumeHandoff(key,continuation=null){if(key==='send-gpt')return sendGptPackage(continuation);if(key==='capability-request')return downloadCapabilityRequest();if(key==='context')return exportPromptContext(continuation);if(key==='manifest')return exportPromptManifest(continuation);if(key==='instruction')return exportPromptFile(continuation);if(key==='copy')return copyAuthorizedPrompt(continuation);return exportStageFiles(continuation);}

async function recordInstructionExport(record){
 const basis=arguments[1]||'APPLICATION_DOWNLOAD_ACTION';
 const next=clone(current),reservation=safe(next.projectData.operationReservations).find(row=>engine.recordId(row,'operationReservations')===record.operationReservationId);
 if(!reservation||Number(record.scope?.projectRevision)!==Number(next.revision)||(record.historyActivationId||null)!==(next.historyActivationId||null))throw new Error('The project changed before its instruction export could be recorded.');
 let status=String(engine.recordValue(reservation,'STATUS'));if(status==='ORPHANED'){engine.transitionOperationReservation(reservation,'RESUMED');status='RESUMED';}
 // No record is due for a reservation that is no longer reserved or resumed.
 if(!['RESERVED','RESUMED'].includes(status))return 'NO_TRANSFER_RECORD';
 engine.transitionOperationReservation(reservation,'EXPORTED');engine.addHistory(next,'INSTRUCTION_PACKAGE_EXPORTED',{stage:record.stage,promptId:record.instructionId,packageId:record.packageId,operationReservationId:record.operationReservationId,projectRevision:next.revision,basis});await persistReplacement(next,{operational:true,viewRetainedByWrite:true});
}
// A transfer whose record write retains the reviewed view as its History view
// needs no capture; with no record due, the view is captured here, outside the
// record's failure wrapper, so a failed capture reports its own code.
async function recordCompletedHandoffTransfer(record,observation,basis){let outcome;try{outcome=await recordInstructionExport(record,basis);}catch(error){throw Object.assign(new Error(observation+', but its export record could not be saved. '+String(error?.message||error)),{cause:error,code:'HANDOFF_TRANSFER_RECORD_FAILED'});}if(outcome==='NO_TRANSFER_RECORD')await captureCurrentView();}
function handoffPackageArguments(record){
  const owner=current,stage=Number(owner.activeStage),options=promptOptions(stage),operation=options.operation,scope=options.scope||{},action=displayedStageAction(stage),operatorAction=({AI_REVIEW:'SEND_TO_INDEPENDENT_REVIEWER',EXTERNAL_AGENT_TOOL:'SEND_TO_TOOL_AGENT',EXTERNAL_SYSTEM:'USE_EXTERNAL_SYSTEM',HUMAN_INSPECTION:'HUMAN_INSPECTION'})[action.actionType]||null;
  const providedTestIds=new Set((record.contextManifest?.readCollections?.tests||[]).map(item=>String(item.id)));
  const testIds=stagePlanItems(stage,operation).filter(item=>providedTestIds.has(String(item.testId))&&item.executionMode!=='APPLICATION_DETERMINISTIC'&&item.operatorAction!=='NO_ACTION'&&(!operatorAction||item.operatorAction===operatorAction)).map(item=>item.testId);
  return {project:owner,jobId:owner.job.JOB_ID,stage,operation,testIds,productId:owner.job.CURRENT_PRODUCT_ID,runId:scope.runId||null,instructionId:record.instructionId||record.promptId};
}
// Only the operator's current confirmation can supply the one-use continuation.
// A restored form, a download permission, and a server status check cannot send.
function gptAvailable(stage){
 const action=displayedStageAction(stage);
 return Number(current.activeStage)===Number(stage)&&!stageLocked(stage)&&
  externalAgentOperation(stage)&&!selectedOperationRegistration(stage)?.executionBlock&&
  !pendingProposal()&&!action.completedStage&&!current.stages[stage]?.gate?.complete&&
  ['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE','AI_REVIEW'].includes(action.actionType);
}
function requestGptReview(){
 if(!gptAvailable(current.activeStage))throw new Error('Complete the current prerequisite before sending to GPT.');
 return promptExport(()=>{},'send-gpt');
}
function gptDevice(){
 const key='clrt.gpt.device.v1';
 let value=localStorage.getItem(key);
 if(!value){
  value=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
  localStorage.setItem(key,value);
 }
 if(!/^[a-f0-9]{64}$/.test(value)||localStorage.getItem(key)!==value)throw new Error('Device pairing is unavailable. Enable local storage.');
 return value;
}
async function gptRequest(path,headers={},body=null){
 const token=gptDevice(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),body?240000:15000);
 try{
  const result=await fetch('https://closed-loop-tracker-gpt.sjones-jones917.workers.dev/v1/'+path,{
   method:'POST',mode:'cors',redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
   headers:{...headers,Authorization:'Bearer '+token},body,signal:controller.signal
  });
  if(!body){
   const state=result.ok?(await result.json()).status:null;
   if(state==='ready')return;
   const device=' Device pairing ID '+globalThis.closedLoopHash.sha256Text(token)+'.';
   if(state==='paused')throw new Error('GPT requests are paused. No files were sent.'+device);
   if(state==='pair_required')throw new Error('Pair this device with CLRT before sending. No files were sent.'+device);
   if(state==='key_required')throw new Error('CLRT needs its private OpenAI key. No files were sent.');
   throw new Error('GPT status is unavailable. No files were sent.');
  }
  if(!result.ok){
   if(result.status===409)throw new Error('This package was already submitted. No repeat request was made.');
   if([400,401,403,413,415,422,423,429].includes(result.status))throw new Error('CLRT declined this package before calling GPT. Check pairing, permissions, limits and file types. You can still export stage files.');
   throw new Error('A GPT request may have been billed. No complete reply was received. Check API usage before trying again.');
  }
  if(result.headers.get('X-CLRT-Package-SHA256')!==headers['X-CLRT-Package-SHA256']||
     result.headers.get('Content-Type')?.split(';')[0]!=='application/json')throw new Error('The GPT receipt did not match this package. Check API usage before retrying.');
  const file=await result.blob();
  if(!file.size||file.size>8388608)throw new Error('No usable GPT reply arrived. Check API usage before trying again.');
  Object.defineProperty(file,'name',{value:'response.json'});
  return file;
 }catch(error){
  if(error.name==='AbortError'||error.name==='TypeError'||error.name==='SyntaxError')throw new Error(body?'GPT delivery is uncertain. No automatic retry. Check API usage before trying again.':'Cannot reach CLRT’s GPT service. No project files were sent.');
  throw error;
 }finally{clearTimeout(timer);}
}
async function sendGptPackage(continuation){
 if(!continuation||!autoHandoffContinuations.has(continuation))throw new Error('Review and approve this GPT transfer again.');
 return promptExport(async(record,args,review,origin,reused)=>{
  const stage=origin.stage,disclosure=review.authorization.disclosure,revision=current.revision;
  if(!reused||review.authorization.allowed!==true||!disclosure?.allowed||disclosure.recipient!=='OpenAI Responses API'||disclosure.provider!=='OpenAI'||!gptAvailable(stage))throw new Error('Review the current stage and OpenAI disclosure again.');
  const pkg=await readAutoHandoffInput(async()=>await projectStore.takeRetainedExecutionPackage?.(review,args)||projectStore.createExecutionPackage(args));
  if(pkg?.[autoHandoffDenial])return pkg;
  const m=pkg.manifest,h=m.handoff;
  if(pkg.blob.size>8388608||m.attachmentSlots.some(s=>s.required&&s.role!=='STRUCTURED_RESPONSE'))throw new Error('Use Export stage files for packages above 8 MiB or tasks requiring returned attachments.');
  const matches=()=>{
   const expected=responseAttemptPrompt(stage);
   return JSON.stringify(origin)===JSON.stringify(handoffSelection())&&current.revision===revision&&
    expected?.instructionId===record.instructionId&&expected.packageId===record.packageId&&
    expected.operationReservationId===record.operationReservationId&&expected.challengeNonce===record.challengeNonce;
  };
  if(!matches()||m.jobId!==origin.jobId||m.stage!==stage||m.operation!==origin.operation||
     m.instructionId!==record.instructionId||m.packageId!==record.packageId||m.challengeNonce!==record.challengeNonce||
     m.operationReservationId!==record.operationReservationId||m.scope.projectRevision!==revision||
     h.recipient!==disclosure.recipient||h.provider!==disclosure.provider||h.disclosureAuthorizationIds?.length!==1||
     h.disclosureAuthorizationIds[0]!==disclosure.disclosureAuthorizationIds[0])throw new Error('This package or its sharing decision changed. Review it again.');
  announce('Sending the approved files to GPT. Keep CLRT open while waiting for the response.');
  const file=await gptRequest('stage',{'Content-Type':'application/zip','X-CLRT-Package-SHA256':pkg.packageSha256},pkg.blob);
  let retained=false;
  try{
   if(!matches())throw new Error('The active instruction changed during delivery.');
   await recordCompletedHandoffTransfer(record,'GPT returned a response','OPENAI_RESPONSES_API_REPLY');
   if(!matches())throw new Error('The active instruction changed before saving the reply.');
   handoffReview=null;
   await saveFileSelection('response',[file],stage);retained=true;
   const [saved]=await readFileSelection('response',stage);
   if(!matches()||!saved||await globalThis.closedLoopHash.sha256Bytes(saved)!==await globalThis.closedLoopHash.sha256Bytes(file)||!matches())throw new Error('The selected response or instruction changed.');
   await prepareStageResponseFile(saved,{pinnedInstruction:record.instructionId});
  }catch(error){
   if(!retained){
    downloadBlob(file,'response.json');
    throw new Error('GPT replied, but CLRT could not save it in the original stage. A response.json download was requested. Keep it for the original instruction. Do not resend.');
   }
   throw error;
  }
 },'send-gpt',continuation);
}
async function exportStageFiles(continuation=null){return promptExport(async (record,args,review,origin,reusedReview=false)=>withStorageActivity('Preparing stage files',async()=>{
  const owner=current,stage=Number(owner.activeStage),revision=Number(owner.revision||0);
  // A reused authorized review may hold this exact package, which the store
  // releases only after its own staleness read and a new authorization decision.
  const pkg=reusedReview?await readAutoHandoffInput(async()=>await projectStore.takeRetainedExecutionPackage?.(review,args)||projectStore.createExecutionPackage(args||handoffPackageArguments(record))):await projectStore.createExecutionPackage(args||handoffPackageArguments(record));if(reusedReview&&pkg?.[autoHandoffDenial])return pkg;
  if(current.job.JOB_ID!==owner.job.JOB_ID||current.activeStage!==stage||Number(current.revision||0)!==revision)throw new Error('The project changed while preparing files. Export the current stage again.');
  assertHandoffSelection(origin);downloadBlob(pkg.blob,pkg.filename);await recordCompletedHandoffTransfer(record,'The stage package download started');await recordMobileExport('LOGICAL_EXECUTION_PACKAGE_EXPORTED',pkg.blob,pkg.filename);handoffReview=null;announce('Stage files ready for '+review.authorization.disclosure.recipient+' via '+review.authorization.disclosure.provider+'. Open the ZIP and send only its files.');render();
  // Reveal the response section now, with an instant scroll, so the action's
  // final view capture holds this position; a smooth scroll on a later frame
  // would move the page after that capture and cost another one.
  const responseHeading=$('#response-heading'),viewportHeight=Number(globalThis.innerHeight||0);if(viewportHeight&&responseHeading?.getBoundingClientRect?.().bottom>viewportHeight)responseHeading.scrollIntoView?.({block:'start',behavior:'instant'});
  requestAnimationFrame(()=>{$('#response-heading')?.focus({preventScroll:true});});
}),'stage-files',continuation);}
async function exportHandoffMember(canonicalPath,actionKey,{copy=false,mobileEvent=null,continuation=null}={}){return promptExport(async(record,args,review,origin,reusedReview=false)=>{
 const file=reusedReview?await readAutoHandoffInput(()=>projectStore.readAuthorizedHandoffMember({...args,canonicalPath})):await projectStore.readAuthorizedHandoffMember({...args,canonicalPath});if(reusedReview&&file?.[autoHandoffDenial])return file;assertHandoffSelection(origin);
  if(copy){if(!navigator.clipboard?.writeText)throw new Error('Clipboard API unavailable. Use Export stage files.');const text=await globalThis.closedLoopHash.readWithDeadline(file.blob.text(),'Reading authorized instruction');assertHandoffSelection(origin);await navigator.clipboard.writeText(text);await recordCompletedHandoffTransfer(record,'The authorized instruction was copied');}
 else {downloadBlob(file.blob,file.filename||canonicalPath);await recordCompletedHandoffTransfer(record,'The authorized file download started');if(mobileEvent)await recordMobileExport(mobileEvent,file.blob,file.filename||canonicalPath);}
 handoffReview=null;announce(copy?'Authorized instruction copied.':'Authorized handoff file ready.');render();
},actionKey,continuation);}
async function exportPromptContext(continuation=null){return exportHandoffMember('context.json','context',{continuation});}
async function copyAuthorizedPrompt(continuation=null){return exportHandoffMember('instruction.txt','copy',{copy:true,continuation});}

function promptContextMarkup(record){
  if(!record)return '';
  const files=record.contextManifest?.promptContext?.attachments||[],launcher=globalThis.closedLoopPromptEngine.externalChatLauncher();
  const context=files.length?'<p class="help">This instruction requires context.json. It is included in the one stage ZIP.</p>':'';
  return context+'<details class="record-card"><summary>If the external chat requires a message</summary><div class="record-body"><p>Attach the authorized files, then enter this exact message only if the conversation requires one. File-only sharing remains available. This message does not replace instruction.txt.</p><pre>'+esc(launcher.text)+'</pre></div></details>';
}
async function exportPromptManifest(continuation=null){return exportHandoffMember('manifest.json','manifest',{mobileEvent:'INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED',continuation});}
async function exportPromptFile(continuation=null){return exportHandoffMember('instruction.txt','instruction',{mobileEvent:'PROMPT_FILE_EXPORTED_OR_SHARED',continuation});}

function fileSelectionKey(kind,stage=current.activeStage){return JSON.stringify({jobId:current.job.JOB_ID,kind,stage:Number(stage),operation:kind==='response'?selectedOperation(stage):null,runId:kind==='response'?(runSelection[stage]||null):null});}
function currentFileSelection(kind,stage=current.activeStage){return fileSelectionDrafts[fileSelectionKey(kind,stage)]||null;}
function responseSelectionLabel(stage=current.activeStage){const selection=currentFileSelection('response',stage),file=selection?.files?.[0];return file?`${file.filename} · ${file.byteSize.toLocaleString()} bytes saved`:'No response file selected yet';}
async function saveFileSelection(kind,files,stage=current.activeStage){
 const jobId=current.job.JOB_ID,revision=current.revision,projectSha256=current.projectSha256||null,key=fileSelectionKey(kind,stage),entryId=history.state?.entryId,prior=fileSelectionDrafts[key],viewBefore=captureView(),stored=[];
 await captureCurrentView();
 try{
  const prompt=kind==='response'?responseAttemptPrompt(stage):null;
  for(const file of files){const row=await projectStore.putArtifact({artifactId:artifactIdFor(jobId),jobId,blob:file.slice(0,file.size,file.type||'application/octet-stream'),filename:logicalFilePath(file),mediaType:file.type||'application/octet-stream',lineage:{stage:Number(stage),role:'FILE_SELECTION_RECOVERY',selectionKind:kind,promptId:prompt?.instructionId||prompt?.promptId||null}});stored.push({artifactId:row.artifactId,filename:row.filename,mediaType:row.mediaType,byteSize:row.byteSize,sha256:row.sha256});}
  if(current.job.JOB_ID!==jobId||current.revision!==revision)throw new Error('Project changed while the selected files were being saved.');
  fileSelectionDrafts[key]={jobId,stage:Number(stage),kind,promptId:prompt?.instructionId||prompt?.promptId||null,files:stored};
  const view={...viewBefore,fileSelections:selectedProjectFileDrafts()},id=await projectStore.saveCheckpoint(jobId,{expectedProjectRevision:revision,view,label:kind==='response'?'Selected response file':'Selected '+kind+' files',sessionId:APPLICATION_SESSION_ID});
  const entryWritten=history.state?.entryId===entryId&&!restoringHistory;if(entryWritten)writeBrowserEntry(id,view,{replace:true});
  await refreshHistory();
  // The checkpoint just saved this exact view for the displayed entry; a later
  // capture of the identical view (the action's final capture) skips it, as
  // captureCurrentView does after its own checkpoint. The checkpoint is bound
  // only to the revision, so the signature is recorded only when History's
  // active entry is that checkpoint of this tab's own project bytes; a tab
  // left stale by another tab's write still saves its bound copy. Any change saves.
  if(entryWritten&&displayedHistoryEntryId===entryId&&current.job.JOB_ID===jobId&&current.revision===revision&&(current.projectSha256||null)===projectSha256&&historyState?.jobId===jobId&&historyState.activeId===id&&(historyState.activeProjectSha256||null)===projectSha256){savedDraftView=view;savedViewSignature=globalThis.closedLoopHash.sha256Value({jobId,revision,projectSha256,entryId,view});}
  if(kind==='response'){responseActionFailure=null;render();applySavedView(view,{position:false});focusAfterAction($('#process-response-file'));}const status=$('#response-file-status');if(kind==='response'&&status)status.textContent=responseSelectionLabel(stage);announce(kind==='response'?'Response file saved. Stage and validate it when ready.':'Selected files saved.');
 }catch(error){if(prior)fileSelectionDrafts[key]=prior;else delete fileSelectionDrafts[key];throw error;}
}
async function readFileSelection(kind,stage=current.activeStage){
 const selection=currentFileSelection(kind,stage);if(!selection)return [];
 const files=[];for(const descriptor of selection.files){const row=await projectStore.getArtifact(descriptor.artifactId);if(!row||row.jobId!==current.job.JOB_ID||row.filename!==descriptor.filename||row.byteSize!==descriptor.byteSize||row.sha256!==descriptor.sha256||row.blob.size!==descriptor.byteSize||await (projectStore.observedArtifactDigest?.(row)||globalThis.closedLoopHash.sha256Bytes(row.blob))!==descriptor.sha256)throw new Error('The saved selection '+descriptor.filename+' ('+descriptor.byteSize+' bytes, SHA-256 '+descriptor.sha256+') is missing or corrupt. Select that same original file again. This is only a file action; nothing you entered has to be supplied again.');const file=row.blob.slice(0,row.blob.size,row.mediaType);Object.defineProperties(file,{name:{value:row.filename},recoverySelectionArtifactId:{value:row.artifactId}});files.push(file);}return files;
}
async function responseFilePayload(file,promptRecord,checkOwner){
  const bytes=new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(file.slice(0,4).arrayBuffer(),'Inspecting returned file format'));checkOwner();
  const zipSignature=bytes.length===4&&bytes[0]===0x50&&bytes[1]===0x4b&&((bytes[2]===3&&bytes[3]===4)||(bytes[2]===5&&bytes[3]===6)||(bytes[2]===7&&bytes[3]===8));
  const archiveClaim=/\.zip$/i.test(file.name||'')||/^(?:application\/(?:zip|x-zip-compressed))$/i.test(file.type||'');
  if(!zipSignature&&!archiveClaim)return {file,files:[],archive:null};
  // The original container is retained by the same selection/History path as
  // separate files. Extracted members never replace those original bytes.
  if(!file.recoverySelectionArtifactId){await saveFileSelection('response',[file]);checkOwner();file=(await readFileSelection('response'))[0];checkOwner();}
  const extracted=await projectStore.extractInboundArchive(file,{jobId:current.job.JOB_ID,stage:Number(promptRecord.stage),promptIdentity:{instructionId:promptRecord.instructionId||promptRecord.promptId,bodySha256:promptRecord.bodySha256||promptRecord.sha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature}});checkOwner();
  const original=await projectStore.getArtifact(file.recoverySelectionArtifactId);checkOwner();
  if(!original||original.jobId!==current.job.JOB_ID||original.byteSize!==extracted.archive.byteSize||original.sha256!==extracted.archive.sha256||original.blob?.size!==extracted.archive.byteSize||await globalThis.closedLoopHash.sha256Bytes(original.blob)!==extracted.archive.sha256)throw new Error('The saved original ZIP is unavailable or changed. Select the original bundle again; no extracted response has been committed.');
  checkOwner();const validated=await ingestion.validateInboundResponseArchive(current,{...extracted,promptRecord});checkOwner();
  const response=validated.response.blob.slice(0,validated.response.blob.size,validated.response.mediaType);
  Object.defineProperties(response,{name:{value:validated.response.filename},recoverySelectionArtifactId:{value:file.recoverySelectionArtifactId}});
  return {file:response,files:validated.files,archive:{selectionArtifactId:file.recoverySelectionArtifactId,sha256:extracted.archive.sha256,byteSize:extracted.archive.byteSize,manifestSha256:validated.manifestSha256,parserVersion:extracted.archive.parserVersion}};
}
async function prepareStageResponseFile(file,{nonauthoritativeFallback=false,pinnedInstruction=null}={}){
  const n=current.activeStage,jobId=current.job.JOB_ID,revision=Number(current.revision||0),operation=selectedOperation(n),runId=runSelection[n]||null;responseActionFailure=null;if(!(file instanceof Blob)){reportResponseFailure('Select the response JSON file or returned ZIP bundle first.');return;}let staged,verified,text,prompt,captured,inbound,rawCommitted=false,returnedCommitted=false,leadingBom=false;
  const checkOwner=()=>{if(current.job.JOB_ID!==jobId||Number(current.revision||0)!==revision||current.activeStage!==n||selectedOperation(n)!==operation||(runSelection[n]||null)!==runId)throw new Error('Project, stage, operation, run, or revision changed while response bytes were being prepared. Saved original selections remain in History. Return to the original project and select the response for its current instruction.');};
  try{
    const expectedPrompt=responseAttemptPrompt(n);if(pinnedInstruction&&expectedPrompt?.instructionId!==pinnedInstruction)throw new Error('The original GPT instruction changed. The saved file remains in History.');if(!expectedPrompt?.transportBindingRequired)throw new Error('Save/export the current authoritative instruction before selecting its response. The operation reservation, package identity, and challenge nonce must exist first.');
    inbound=nonauthoritativeFallback?{file,files:[],archive:null}:await responseFilePayload(file,expectedPrompt,checkOwner);file=inbound.file;checkOwner();
    const promptIdentity={instructionId:expectedPrompt.instructionId||expectedPrompt.promptId,bodySha256:expectedPrompt.bodySha256||expectedPrompt.sha256,contractSha256:expectedPrompt.contractSha256,contextSignature:expectedPrompt.contextSignature};
    staged=await projectStore.stageResponseFile({jobId:current.job.JOB_ID,stage:n,blob:file,rawFilename:file.name||'response.json',mediaType:file.type||'application/json',promptIdentity,packageId:expectedPrompt.packageId,operationReservationId:expectedPrompt.operationReservationId,challengeNonce:expectedPrompt.challengeNonce});
    checkOwner();verified=await projectStore.readStagedResponseFile({jobId,stagingId:staged.stagingId});checkOwner();
    const bytes=verified.bytes;leadingBom=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{
      // Bytes that are not UTF-8 cannot be a response.json and no text reproduces them. The staged bytes stay where they
      // are; the rejected attempt is recorded in History with its exact name, size and digest, and the operator is told
      // exactly what to ask the agent for.
      const rejected=ingestion.recordUndecodableResponseFile(current,{stage:n,promptRecord:expectedPrompt,transport:{stagingId:verified.stagingId,rawFilename:verified.rawFilename,mediaType:verified.mediaType,byteSize:verified.byteSize,sha256:verified.sha256}});
      await persistReplacement(rejected.project,{expectedProjectRevision:revision,operational:true});
      responseActionFailure={jobId,stage:n,message:'This file is not a UTF-8 response.json, so it was rejected. Nothing was accepted or changed. Ask the agent to send response.json for the current instruction again, saved as UTF-8 text without a byte-order mark, then select that file here.',detail:`Rejected file: ${verified.rawFilename} · ${verified.byteSize} bytes · SHA-256 ${verified.sha256}. Its bytes are not valid UTF-8, so no response record could be created from it. The rejection is recorded in History, and the selected bytes remain staged in this browser.`};
      announce(responseActionFailure.message);render();queueMicrotask(()=>focusAfterAction($('#validation-report'),{reason:'RETRY'}));return;
    }
    // A leading byte-order mark is restored so the preserved text reproduces the exact selected bytes. The response
    // validator then rejects the attempt (RESPONSE_FILE_BOM) with the same stored record as any other rejected response.
    if(leadingBom)text='\uFEFF'+text;
    if(globalThis.closedLoopHash.sha256Text(text)!==verified.sha256)throw Object.assign(new Error('Decoded response text does not reproduce the exact selected response-file bytes.'),{code:'RESPONSE_FILE_DECODE_HASH_MISMATCH'});
    prompt=pinnedInstruction?expectedPrompt:responsePromptRecord(n,text);if(!prompt)throw new Error('No saved instruction matches this response file. Save/export the current instruction, run that exact instruction in the external context, then select its final response JSON file.');
    const existing=pendingProposal(),existingRaw=existing&&safe(current.projectData.rawResponses).find(r=>r.rawResponseId===existing.rawResponseId);
    if(existing&&proposalVersionCurrent(existing)&&Number(existing.preconditions?.projectRevision)===Number(current.revision)&&existing.promptId===(prompt.instructionId||prompt.promptId)&&existingRaw?.status==='VALIDATED_PENDING_REVIEW'&&existingRaw.sha256===verified.sha256&&ingestion.responseMediaTypeAllowed(verified.mediaType)&&ingestion.responseMediaTypeAllowed(existingRaw.transport?.mediaType)&&existingRaw.transport?.authority===(nonauthoritativeFallback?'NONAUTHORITATIVE_TEXT_FALLBACK':'AUTHORITATIVE_RESPONSE_FILE')){await projectStore.removeStagedResponseFile({jobId:current.job.JOB_ID,stagingId:verified.stagingId});announce('response already staged; proposal ready');render();queueMicrotask(()=>focusAfterAction($('#proposal-heading')));return;}
    const transport={authority:nonauthoritativeFallback?'NONAUTHORITATIVE_TEXT_FALLBACK':'AUTHORITATIVE_RESPONSE_FILE',materializedAsResponseFile:Boolean(nonauthoritativeFallback),stagingId:verified.stagingId,rawFilename:verified.rawFilename,mediaType:verified.mediaType,byteSize:verified.byteSize,sha256:verified.sha256,status:verified.status,promptIdentity:verified.promptIdentity||null,packageId:verified.packageId||null,operationReservationId:verified.operationReservationId||null,challengeNonce:verified.challengeNonce||null,recoverySelectionArtifactId:file.recoverySelectionArtifactId||null,...(inbound.archive?{archive:inbound.archive}:{})};
    captured=ingestion.captureRaw(current,{stage:n,text,promptRecord:prompt,contextId:prompt.scope?.contextId||'UNKNOWN',files:[],transport});
    captured.project.stages[n].responseDraft='';const committed=await persistReplacement(captured.project,{expectedProjectRevision:revision,operational:true});rawCommitted=true;
    if(!nonauthoritativeFallback)await recordMobileOperation('RESPONSE_JSON_SELECTED_AND_INGESTED',{rawResponseId:captured.rawRecord.rawResponseId,stage:n,sha256:verified.sha256,byteSize:verified.byteSize});
    announce('response file staged and raw bytes preserved');if(current.job.JOB_ID!==jobId||Number(current.revision)!==Number(committed.revision)||current.activeStage!==n||selectedOperation(n)!==operation||(runSelection[n]||null)!==runId)return;
    if(inbound.files.length&&!leadingBom){
      const owner=current,returnedRevision=owner.revision,returnedSha256=owner.projectSha256,next=clone(owner),pendingArtifacts=[],returnedFiles=[];
      for(const member of inbound.files){
        const memberFile=member.blob.slice(0,member.blob.size,member.mediaType);Object.defineProperty(memberFile,'name',{value:member.filename});
        const {stored,view}=await storeArtifactFile(memberFile,n,{rawResponseId:captured.rawRecord.rawResponseId,attachmentSlotId:member.attachmentSlotId,...(Number(n)===21?{productId:String(prompt.scope?.productId||'')}: {})},next,{persist:false});
        if(current.job.JOB_ID!==jobId||current.revision!==returnedRevision||current.projectSha256!==returnedSha256||current.activeStage!==n||selectedOperation(n)!==operation||(runSelection[n]||null)!==runId)throw new Error('The project or selected operation changed while archive files were being mapped. The original archive and response bytes remain saved.');
        pendingArtifacts.push(stored);returnedFiles.push({...view,attachmentSlotId:member.attachmentSlotId});
      }
      const bound=ingestion.bindAttachmentSlots(next,{rawResponseId:captured.rawRecord.rawResponseId,files:returnedFiles});
      await persistReplacement(bound.project,{expectedProjectRevision:returnedRevision,operational:true,pendingArtifacts});returnedCommitted=true;
      for(const mapped of returnedFiles)await recordMobileOperation('RETURNED_FILE_SLOTS_SELECTED',{slotId:mapped.attachmentSlotId,artifactId:mapped.artifactId,sha256:mapped.sha256,rawResponseId:captured.rawRecord.rawResponseId,intakeMode:'ARCHIVE_MEMBERS',slotIds:inbound.files.map(member=>member.attachmentSlotId)});
      return validateReturnedResponse(false,captured.rawRecord.rawResponseId);
    }
  }catch(error){
    if(rawCommitted&&current.job.JOB_ID===jobId&&current.activeStage===n)render();
    const message=returnedCommitted?'The response and returned files are saved, but follow-up recording did not finish. Validate the response and mapped files to continue. Your accepted work is unchanged.':rawCommitted&&inbound.files.length?'The response bytes are saved, but the returned archive files could not be mapped. Retry the saved bundle or select its exact files in their named slots. Your accepted work is unchanged.':rawCommitted?'The response bytes are saved, but follow-up recording did not finish. Continue with the saved response shown on this stage. Your accepted work is unchanged.':'The response could not be staged. Your accepted work and existing proposal are unchanged.';
    reportResponseFailure(message,error);return;
  }
  try{const slots=ingestion.attachmentSlotPlan(current,ingestion.strictParse(text,{limits:schema.responseResourceLimitsForPrompt(prompt),responseContract:true}),prompt);if(slots.length&&ingestion.responseMediaTypeAllowed(verified.mediaType)){announce('Select the returned files in their named attachment slots.');render();queueMicrotask(()=>focusAfterAction($('#returned-file-slots')));return;}}catch{/* The normal validator records malformed response and identity findings. */}
  try{const expectedProjectRevision=Number(current.revision||0),prepared=ingestion.prepareCaptured(current,{rawResponseId:captured.rawRecord.rawResponseId,promptRecord:prompt,expectedCommittedRevision:expectedProjectRevision});await persistReplacement(prepared.project,{expectedProjectRevision,operational:true,recalculated:!prepared.idempotent&&!prepared.duplicate});const continuation=!prepared.validation?.valid?await saveRequiredContinuation(n):null;await recordMobileValidation(prepared);if(continuation)selectStageContinuation(continuation.prompt);presentPreparedResponse(prepared,continuation);}
  catch(error){reportResponseFailure('The response bytes are preserved, but validation could not be saved. Your accepted work is unchanged.',error);}
}
function presentPreparedResponse(prepared,continuation){
 const pending=pendingProposal(),ready=Boolean(prepared.validation?.valid&&pending&&pending.proposalId===prepared.proposal?.proposalId);
 const attachmentIssues=safe(prepared.validation?.issues).filter(issue=>typeof issue?.path==='string'&&(issue.path==='/attachments'||issue.path.startsWith('/attachments/'))&&String(issue.severity||'ERROR').toUpperCase()!=='WARNING');
 const failure=attachmentIssues.length?'Returned file validation failed. '+(attachmentIssues.find(issue=>typeof issue.message==='string'&&issue.message.trim())?.message||'Review the named attachment slots and validation details.'):'validation failed';
 announce(ready?'proposal ready':prepared.validation?.valid?'response already recorded; follow the current action':attachmentIssues.length?failure+(continuation?.created?' Corrected instruction saved.':''):continuation?.created?'response rejected; corrected instruction saved':failure);
 render();queueMicrotask(()=>$(ready?'#proposal-heading':prepared.validation?.valid?'#next-required-action':'#validation-report')?.focus());
}
async function prepareStageResponseFallback(){const text=$('#stage-output')?.value||'';if(!text.trim()){reportResponseFailure('Enter diagnostic fallback JSON text first.');return;}const blob=new Blob([new TextEncoder().encode(text)],{type:'application/json'});Object.defineProperty(blob,'name',{value:`${current.job.JOB_ID}_S${String(current.activeStage).padStart(2,'0')}_FALLBACK_RESPONSE.json`});return prepareStageResponseFile(blob,{nonauthoritativeFallback:true});}
function latestResponseAttempt(stage=current.activeStage){const actions=typeof presentationActions!=='undefined'&&presentationActions,key='operatorLane:'+typeof stage+':'+stage,lane=actions?actions.get(key)||actions.set(key,{}).get(key):{};if(Object.hasOwn(lane,'latestResponseAttempt'))return lane.latestResponseAttempt;const prompts=new Map(safe(current.projectData.generatedPrompts).map(p=>[p.instructionId||p.promptId,p]));return lane.latestResponseAttempt=safe(current.projectData.rawResponses).filter(raw=>{if(Number(raw.stage)!==Number(stage))return false;const prompt=prompts.get(raw.promptInstructionId);return prompt&&operatorLaneMatches({stage:raw.stage,operation:prompt.operation,scope:prompt.scope},stage,{lane});}).at(-1)||null;}
function latestResponseValidation(stage=current.activeStage){const raw=latestResponseAttempt(stage);return raw?.validationId?safe(current.projectData.responseValidations).find(x=>x.validationId===raw.validationId)||null:null;}
function pendingReturnedResponse(){const raw=latestResponseAttempt();return raw&&['PRESERVED','VALIDATION_FAILED'].includes(raw.status)?raw:null;}
function returnedFileSlotsMarkup(){
  const raw=pendingReturnedResponse();if(!raw)return '';let slots;
  try{const prompt=responsePromptRecord(raw.stage,raw.completeRawResponse);slots=ingestion.attachmentSlotPlan(current,ingestion.strictParse(raw.completeRawResponse,{limits:schema.responseResourceLimitsForPrompt(prompt),responseContract:true}),prompt);}catch{return '';}
  if(!slots.length)return '';
  return `<section id="returned-file-slots" tabindex="-1"><h3>Returned files</h3><p>Select each file in its named slot. The response bytes are already preserved; you do not need to select the response again.</p>${slots.map(slot=>{const selected=safe(raw.files).find(file=>file.attachmentSlotId===slot.attachmentSlotId);return `<label>${esc(slot.filename)} (${Number(slot.byteSize)} bytes)${slot.required?' — required':' — optional'}<input type="file" data-returned-slot="${esc(slot.attachmentSlotId)}"><span>${selected?`Selected: ${esc(selected.name)}${selected.rawFilename?` (device name ${esc(selected.rawFilename)})`:''}`:'No file selected'}</span></label>`;}).join('')}<button id="validate-returned-files">Validate response and mapped files</button></section>`;
}
async function selectReturnedSlotFile(slotId,file){
  responseActionFailure=null;
  const raw=pendingReturnedResponse();if(!raw||!(file instanceof Blob))return;
  const owner=current,jobId=owner.job.JOB_ID,revision=owner.revision,expectedStateSha256=owner.projectSha256,next=clone(owner);
  try{
    const {stored,view}=await storeArtifactFile(file,raw.stage,{rawResponseId:raw.rawResponseId,attachmentSlotId:slotId,...(Number(raw.stage)===21?{productId:String(raw.promptScope?.productId||'')}: {})},next,{persist:false});
    if(current.job.JOB_ID!==jobId||current.revision!==revision||current.projectSha256!==expectedStateSha256)throw new Error('Project changed while returned-file bytes were being stored. Select the file again in the current version.');
    const latest=ingestion.findRaw(next,raw.rawResponseId),files=[...safe(latest.files).filter(item=>item.attachmentSlotId!==slotId),{...view,attachmentSlotId:slotId}];
    const bound=ingestion.bindAttachmentSlots(next,{rawResponseId:raw.rawResponseId,files});
    await persistReplacement(bound.project,{operational:true,expectedProjectRevision:revision,pendingArtifacts:[stored]});
    await recordMobileOperation('RETURNED_FILE_SLOTS_SELECTED',{slotId,rawResponseId:raw.rawResponseId,artifactId:view.artifactId,sha256:view.sha256});announce('Returned-file bytes stored, rehashed, and mapped to their slot.');render();
  }catch(error){reportResponseFailure('The returned file could not be mapped. Your accepted work is unchanged.',error);}
}
async function reverifyReturnedFiles(raw){
  for(const file of safe(raw?.files).filter(item=>item.attachmentSlotId)){const row=await projectStore.getArtifact(file.artifactId);if(!row||String(row.jobId)!==String(current.job.JOB_ID)||row.filename!==file.name||row.mediaType!==file.type||row.blob.size!==Number(file.size)||await (projectStore.observedArtifactDigest?.(row)||globalThis.closedLoopHash.sha256Bytes(row.blob))!==file.sha256)throw new Error(`Returned file ${file.name} (${Number(file.size)} bytes, SHA-256 ${file.sha256}) is missing or changed. Select the original bytes in its named slot. This is only a file action; nothing you entered has to be supplied again.`);}
}
async function validateReturnedResponse(retry=true,rawResponseId=null){
  responseActionFailure=null;
  const raw=rawResponseId?ingestion.findRaw(current,rawResponseId):pendingReturnedResponse();if(!raw)return;if(rawResponseId&&!['PRESERVED','VALIDATION_FAILED'].includes(raw.status)){render();return;}const jobId=current.job.JOB_ID,revision=current.revision;
  try{await reverifyReturnedFiles(raw);if(current.job.JOB_ID!==jobId||current.revision!==revision)throw new Error('Project changed while returned-file bytes were being verified.');const expectedProjectRevision=Number(current.revision||0),prepared=ingestion.prepareCaptured(current,{rawResponseId:raw.rawResponseId,expectedCommittedRevision:expectedProjectRevision});await persistReplacement(prepared.project,{expectedProjectRevision,operational:true,recalculated:!prepared.idempotent&&!prepared.duplicate});const continuation=!prepared.validation?.valid?await saveRequiredContinuation(raw.stage):null;await recordMobileValidation(prepared);if(continuation)selectStageContinuation(continuation.prompt);presentPreparedResponse(prepared,continuation);}catch(error){if(retry&&error?.code==='STALE_PROJECT_REVISION'&&current.job.JOB_ID===jobId)return validateReturnedResponse(false,raw.rawResponseId);reportResponseFailure('The returned files could not be validated. Your accepted work is unchanged.',error);}
}
async function saveRequiredContinuation(stage){const next=clone(current),continuation=ingestion.prepareStageContinuation(next,{stage,owningTabInstance:TAB_INSTANCE_ID});if(continuation?.created)await persistReplacement(next);return continuation;}
function pendingProposal(){const n=current.activeStage,actions=typeof presentationActions!=='undefined'&&presentationActions,key='operatorLane:'+typeof n+':'+n,lane=actions?actions.get(key)||actions.set(key,{}).get(key):{};if(Object.hasOwn(lane,'pendingProposal'))return lane.pendingProposal;return lane.pendingProposal=safe(current.projectData.responseProposals).filter(x=>x.status==='PENDING_OPERATOR_REVIEW'&&operatorLaneMatches(x,n,{lane})).at(-1);}
function humanAuthorityConfirmationValues(){const values={};for(const node of [...document.querySelectorAll('[data-human-authority-confirmation]'),...document.querySelectorAll('[data-human-authority-correction]')]){let value;try{value=JSON.parse(node.value);}catch{value=node.value;}if(node.dataset.humanAuthorityCorrection){let original;try{original=JSON.parse(node.dataset.humanAuthorityOriginal);}catch{continue;}if(globalThis.closedLoopHash.stableStringify(value)===globalThis.closedLoopHash.stableStringify(original))continue;}values[node.dataset.humanAuthorityConfirmation||node.dataset.humanAuthorityCorrection]=value;}return values;}
async function showReplacementReview({impact,next,expectedProjectRevision,acceptance=null}){
 const previousReview=replacementReview;replacementReview={impact:clone(impact),next:clone(next,globalThis.closedLoopWorkflowEngine?.copyProjectForEditing),expectedProjectRevision,...(acceptance?{acceptance:clone(acceptance)}:{})};
 try{await captureCurrentView();}catch(error){replacementReview=previousReview;throw error;}
 render();const panel=$('#replacement-confirmation');panel?.scrollIntoView({block:'start'});focusAfterAction(panel);
 announce('Review replacement. Choose Accept replacement or Keep current progress.');return replacementReview;
}
async function finishAcceptedProposal(acceptance){
 const {proposalId,rawResponseId,stage,continuationInstructionId}=acceptance;replacementReview=null;
 await recordMobileOperation('PROPOSAL_REVIEWED_AND_ACCEPTED',{proposalId,rawResponseId,stage});
 const continuation=acceptedContinuation(current,acceptance);
 announce(continuation?'Stage '+String(stage).padStart(2,'0')+' is not complete; the next instruction is saved and ready to export':current.stages[stage]?.gate?.complete?`response accepted; Stage ${String(stage).padStart(2,'0')} is complete`:`response saved; Stage ${String(stage).padStart(2,'0')} has not passed its completion gate`);
 current.activeStage=canonicalCurrentStage();current.activeView='Workflow';render();focusAfterAction($('#next-required-action'));
 showPostCommitRecoveryWarning();
}
async function keepCurrentProgress(){
 const review=replacementReview;if(!review)return;
 replacementReview=null;
 try{await captureCurrentView();}catch(error){replacementReview=review;throw error;}
 announce('Current progress kept. The replacement remains unaccepted.');render();focusAfterAction($('#next-required-action'));
}
async function confirmReplacement(){
 if(!replacementReview?.next)return acceptPendingProposal(false);
 const review=replacementReview;let mutationConfirmation=review.impact;
 if(review.acceptance){
  if(Number(current.revision)!==Number(review.expectedProjectRevision))return acceptPendingProposal(false);
  const jobId=current.job.JOB_ID,sourceSha256=current.projectSha256;
  await reverifyReturnedFiles(ingestion.findRaw(current,review.acceptance.rawResponseId));
  if(current.job.JOB_ID!==jobId||current.projectSha256!==sourceSha256)throw new Error('Project changed while returned bytes were being verified. Review the current response again.');
  if(globalThis.closedLoopHash.sha256Value(humanAuthorityConfirmationValues())!==globalThis.closedLoopHash.sha256Value(review.acceptance.humanAuthorityConfirmations||{}))return acceptPendingProposal(false);
  const currentAcceptanceImpact=ingestion.acceptanceImpact(current,review.acceptance.proposalId);
  if(review.acceptance.confirmationAuthority==='ACCEPTANCE'&&currentAcceptanceImpact.confirmationKey!==review.acceptance.impact?.confirmationKey)return acceptPendingProposal(false);
  ingestion.validateAcceptanceCandidate(current,review.next,review.acceptance);
  const storageImpact=projectStore.mutationImpact?.(current,review.next);
  if(review.acceptance.confirmationAuthority!=='ACCEPTANCE'&&review.impact?.requiresConfirmation&&storageImpact?.confirmationKey!==review.impact.confirmationKey){await showReplacementReview({impact:storageImpact,next:review.next,expectedProjectRevision:review.expectedProjectRevision,acceptance:{...review.acceptance,impact:currentAcceptanceImpact}});return;}
  mutationConfirmation=storageImpact;
 }
 const priorCapabilities=new Set(engine.records(current,'externalCapabilities').map(record=>engine.recordId(record,'externalCapabilities')));
 let committed;try{committed=await persistReplacement(review.next,{expectedProjectRevision:review.expectedProjectRevision,mutationConfirmation,acceptance:review.acceptance});}catch(error){if(error?.code==='MUTATION_REVIEW_SHOWN')return;throw error;}
 if(review.acceptance)return finishAcceptedProposal(review.acceptance);
 const savedCapabilities=engine.records(committed,'externalCapabilities').filter(record=>!priorCapabilities.has(engine.recordId(record,'externalCapabilities'))),savedCapability=savedCapabilities.find(record=>engine.recordValue(record,'CAPABILITY_READY')!==true)||savedCapabilities.at(-1);
 if(savedCapability)capabilityEvidenceDraft=null;
 replacementReview=null;current.activeView='Workflow';current.activeStage=canonicalCurrentStage();render();announce((savedCapability?capabilityEvidenceSaveMessage(savedCapability):'Correction saved.')+' The previous version is available with Undo.');focusAfterAction($('#next-required-action'),{reason:'CORRECTION'});
}
async function acceptPendingProposal(){
 responseActionFailure=null;const p=pendingProposal();if(!p)return;
 try{
  const jobId=current.job.JOB_ID,revision=current.revision,sourceSha256=current.projectSha256;
  await reverifyReturnedFiles(ingestion.findRaw(current,p.rawResponseId));
  if(current.job.JOB_ID!==jobId||current.projectSha256!==sourceSha256)throw new Error('Project changed while returned bytes were being verified.');
  const authorityConfirmations=humanAuthorityConfirmationValues(),operator=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR';
  try{
   const result=ingestion.prepareAcceptanceCandidate(current,p.proposalId,{operator,reviewNote:'Operator recorded the complete validated structured response; stage completion is derived separately.',humanAuthorityConfirmations:authorityConfirmations}),continuation=ingestion.prepareStageContinuation(result.project,{stage:p.stage,owningTabInstance:TAB_INSTANCE_ID}),semanticImpact=clone(result.acceptance.impact||ingestion.acceptanceImpact(current,p.proposalId));
   const acceptance={...result.acceptance,impact:semanticImpact,continuationInstructionId:continuation?.prompt?.instructionId||null,humanAuthorityConfirmations:authorityConfirmations};
   if(semanticImpact?.requiresConfirmation){acceptance.confirmationAuthority='ACCEPTANCE';await showReplacementReview({impact:semanticImpact,next:result.project,expectedProjectRevision:revision,acceptance});return;}
   await persistReplacement(result.project,{expectedProjectRevision:revision,acceptance});
   await finishAcceptedProposal(acceptance);
  }catch(error){
   if(error?.code==='HUMAN_AUTHORITY_CORRECTION_REQUIRES_REPLACEMENT'){const corrected=ingestion.correctHumanAuthorityCandidates(current,p.proposalId,authorityConfirmations,{operator});await persistReplacement(corrected.project);announce('human correction saved; replacement prompt required');render();return;}
   if(error?.code==='MUTATION_REVIEW_SHOWN')return;
   throw error;
  }
 }catch(error){reportResponseFailure('The response could not be accepted. Your existing proposal and accepted work are unchanged.',error);}
}
async function rejectPendingProposal(requestCorrection=false){responseActionFailure=null;const p=pendingProposal();if(!p)return;const correction=$('#correction-reason')?.value.trim()||'';if(requestCorrection&&!correction){reportResponseFailure('Describe the correction or refinement that is required.');focusAfterAction($('#correction-reason'),{reason:'CORRECTION'});return;}try{const result=ingestion.reject(current,p.proposalId,{operator:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR',reason:requestCorrection?correction:'Rejected after proposal review.',requestCorrection,deferReplacement:true});await persistReplacement(result.project,{operational:true});if(requestCorrection)await saveRequiredContinuation(p.stage);announce(requestCorrection?'correction requested':'response rejected');render();focusAfterAction($('#next-required-action'),{reason:requestCorrection?'CORRECTION':'RETRY'});}catch(error){reportResponseFailure('The correction request could not be saved. Your existing proposal is unchanged.',error);}}
async function addBlocker(){const reason=$('#blocker-reason')?.value.trim(),operatorLabel=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR';if(!reason){reportActionFailure('A blocker reason is required.');return;}const next=clone(current);engine.createHumanBlocker(next,{stage:current.activeStage,reason,operatorLabel});await persistReplacement(next);announce('blocker saved');render();}
async function resolveHumanBlocker(blockerId){const resolutionEvidence=$('#blocker-resolution-evidence')?.value.trim(),operatorLabel=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR';if(!resolutionEvidence){reportActionFailure('Resolution evidence is required before closing a human-created blocker.');focusAfterAction($('#blocker-resolution-evidence'));return;}try{const next=clone(current);engine.resolveHumanBlocker(next,{blockerId,resolutionEvidence,operatorLabel});await persistReplacement(next);announce('human blocker resolved');render();}catch(error){reportActionFailure(error);}}
async function addFreshContext(){const externalContextIdentifier=$('#fresh-context-id')?.value.trim(),operatorLabel=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR';if(!externalContextIdentifier){reportActionFailure('An external fresh-context identifier is required.');return;}const next=clone(current);engine.registerFreshContext(next,{stage:current.activeStage,externalContextIdentifier,operatorLabel,purpose:reviewerOperation(current.activeStage)?'REVIEWER':'GENERAL'});await persistReplacement(next);announce('fresh context saved');render();focusAfterAction($('#next-required-action'));}
async function reserveRunBatch(){const next=clone(current);try{engine.reserveRunBatch(next,{stage:current.activeStage,count:10});await persistReplacement(next);announce('ten run slots reserved');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}}
const artifactIdFor=(jobId=current.job.JOB_ID)=>`${String(jobId||'JOB').replace(/[^A-Za-z0-9-]/g,'')}-ARTIFACT-${crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2,8)}`}`;
function logicalFilePath(file){const supplied=String(file?.webkitRelativePath||''),raw=supplied||String(file?.name||'');globalThis.closedLoopHash.normalizeFilename(raw,{allowPath:true});const parts=raw.replaceAll('\\','/').split('/'),logical=supplied&&parts.length>1?parts.slice(1).join('/'):parts.join('/');globalThis.closedLoopHash.normalizeFilename(logical,{allowPath:true});return logical;}
async function storeArtifactFile(file,stage,lineage,project,{commandId=crypto.randomUUID(),persist=true}={}){
 if(!project||project===current)throw new Error('File allocation requires a private working project.');
 const jobId=String(project.job.JOB_ID),transportName=logicalFilePath(file),blob=file.slice(0,file.size,file.type||'application/octet-stream'),mediaType=file.type||'application/octet-stream',sha256=await globalThis.closedLoopHash.sha256Bytes(blob),/* The device name of a returned-slot file is a claim. A duplicate-name suffix added in transport is set aside only when the slot, the preserved response and these exact bytes establish the declared member; the device name is kept as rawFilename. */filename=lineage?.attachmentSlotId?globalThis.closedLoopResponseIngestion.returnedSlotFilename(project,{rawResponseId:lineage.rawResponseId,attachmentSlotId:lineage.attachmentSlotId,transportName,byteSize:blob.size,sha256}):transportName;if(filename!==transportName)lineage={...lineage,rawFilename:transportName};const artifactId=engine.allocateId(project,'artifacts',{commandId:String(commandId),targetSlot:String(lineage?.attachmentSlotId||''),parentId:String(lineage?.rawResponseId||''),idempotencyKey:'FILE_INTAKE',payload:{stage:Number(stage),filename,mediaType,byteSize:blob.size,sha256,lineage}});
 const prepared={artifactId,jobId,blob,filename,mediaType,byteSize:blob.size,sha256,lineage:{stage,role:core.STAGES[stage-1]?.role||'UNKNOWN',logicalPath:filename,...lineage},createdAt:new Date().toISOString()},stored=persist?await projectStore.putArtifact({...prepared,expectedSha256:sha256}):prepared;
 // A returned-slot candidate stays private until its bytes, allocation and slot
 // mapping commit together. Other file flows retain their durable review path.
 return {stored,view:{artifactId,name:stored.filename,...(filename!==transportName?{rawFilename:transportName}:{}),type:stored.mediaType,size:stored.byteSize,sha256:stored.sha256,stage:`STAGE ${String(stage).padStart(2,'0')}`,role:core.STAGES[stage-1]?.role||'UNKNOWN',retainedBytes:true,availability:persist?'IndexedDB Blob bytes persisted and rehashed on read-back.':'Verified selected bytes commit atomically with this returned-file slot.',addedAt:new Date().toISOString()}};
}
// Blob.text() drops a leading UTF-8 byte-order mark. The Stage 01 text projection keeps it (closed-loop-raw-units/1: "BOM
// bytes, if present, remain part of the exact projection"), so the kept text re-encodes to the stored bytes and a file
// saved with a BOM keeps its physical line units instead of falling back to one whole-file unit.
async function suppliedUtf8BomPrefix(file){if(file.size<3)return '';const head=new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(file.slice(0,3).arrayBuffer(),'Reading supplied input bytes'));return head[0]===0xEF&&head[1]===0xBB&&head[2]===0xBF?'\uFEFF':'';}
async function registerStageFiles(fileList){const owner=current,jobId=String(owner.job.JOB_ID),expectedProjectRevision=Number(owner.revision||0),stage=owner.activeStage,created=[],archiveNotices=[];try{const product=stage===21?currentStageProduct():null;if(stage===21&&!product)throw new Error('Reserve the current Stage 21 product execution before selecting finished-product files.');const productId=product?engine.recordId(product,'products'):null,paths=fileList.map(logicalFilePath);globalThis.closedLoopHash.normalizeFilenameSet(paths);const next=clone(owner);for(const file of fileList)created.push(await storeArtifactFile(file,stage,productId?{productId}:{},next));engine.registerArtifactBytesBatch(next,created.map(({stored})=>({stage,artifactId:stored.artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256,lineage:stored.lineage})));for(const item of created)next.stages[stage].authorizedFiles.push(item.view);if(stage===1){const suppliedArtifactFiles={...next.projectData.userEntered?.suppliedArtifactFiles},suppliedArtifactText={...next.projectData.userEntered?.suppliedArtifactText},/* Stage 01 line units depend on the bytes; the name and the browser media type are claims. A fatal decoder reads 64 KiB slices and stops at the first invalid sequence, so binary input is never loaded whole. */exactUtf8=async blob=>{const decoder=new TextDecoder('utf-8',{fatal:true});for(let offset=0;offset<blob.size;offset+=65536){const bytes=new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(blob.slice(offset,offset+65536).arrayBuffer(),'Reading supplied input bytes'));try{decoder.decode(bytes,{stream:true});}catch{return false;}}try{decoder.decode();}catch{return false;}return true;};for(let index=0;index<created.length;index++){const stored=created[index].stored,file=fileList[index],metadata={artifactId:stored.artifactId,filename:stored.filename,sha256:stored.sha256,byteSize:stored.byteSize,mediaType:stored.mediaType};suppliedArtifactFiles[stored.artifactId]=metadata;const textLike=/^text\//i.test(file.type)||/^(?:application\/(?:json|xml|javascript|x-javascript|yaml|x-yaml))$/i.test(file.type)||/\.(?:txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|html|htm|css|js|mjs|cjs|ts|tsx|jsx|py|java|c|cc|cpp|h|hpp|rs|go|sh|ps1|sql|ini|cfg|conf|log)$/i.test(stored.filename);if(textLike)suppliedArtifactText[stored.artifactId]={...metadata,text:await suppliedUtf8BomPrefix(file)+await file.text()};else if(await exactUtf8(file)){/* A file outside the listed text names keeps its text only when its exact bytes are valid UTF-8 that the text projection re-encodes. */const text=await suppliedUtf8BomPrefix(file)+await file.text();if(new TextEncoder().encode(text).length===stored.byteSize)suppliedArtifactText[stored.artifactId]={...metadata,text};}}const suppliedArchiveMembers={...next.projectData.userEntered?.suppliedArchiveMembers};for(let index=0;index<created.length;index++){const stored=created[index].stored;if(!await suppliedZipCandidate(fileList[index],stored.filename))continue;const {listing,reason}=await suppliedArchiveListing(fileList[index],stored);suppliedArchiveMembers[stored.artifactId]=listing;if(listing.status==='BLOCKED')archiveNotices.push(['INBOUND_ARCHIVE_WORKER_TIMEOUT','INBOUND_ARCHIVE_WORKER_FAILED'].includes(listing.blockedCode)?`The ZIP ${stored.filename} was kept as one file, but its contents could not be listed because the isolated reader timed out or stopped. An independent review will be requested for it. To go on, withdraw this file at Stage 01 and attach it again, or attach its files separately instead of as a ZIP.`:`The ZIP ${stored.filename} was kept as one file, but its contents could not be listed (${reason}). An independent review will be requested for it.`);}next.projectData.userEntered={...next.projectData.userEntered,suppliedArtifactFiles,suppliedArtifactText,...(Object.keys(suppliedArchiveMembers).length?{suppliedArchiveMembers}:{})};engine.recordHumanInputVersion(next,['STAGE_01_SUPPLIED_ARTIFACTS'],'HUMAN_OPERATOR');}await persistReplacement(next,{expectedProjectRevision});}catch(error){if(error.code==='MUTATION_REVIEW_SHOWN')return;if(error.existingProjectsUnchanged!==false)for(const item of created)try{await projectStore.deleteArtifact?.(item.stored.artifactId,jobId);}catch{}announce('storage failed');reportActionFailure(error.existingProjectsUnchanged===false?error:`Artifact storage failed without authorizing metadata-only state: ${error.message||error}`);return;}if(stage===1)await recordMobileOperation('RAW_FILE_INTAKE',{stage,files:created.map(item=>({artifactId:item.stored.artifactId,sha256:item.stored.sha256,byteSize:item.stored.byteSize}))});announce(['artifact bytes saved and verified',...archiveNotices].join(' '));if(String(current?.job?.JOB_ID||'')===jobId)render();}
// A supplied ZIP stays one stored file. Its member listing is recorded once, at
// attach, so Stage 01 accounts for every member. ZIP-based document formats keep
// whole-file treatment; a ZIP that cannot be listed is kept and marked blocked.
// A listing stopped by the isolated reader itself (deadline or failure) says how to get it listed: withdrawing the
// file and attaching it again. The stored BLOCKED listing and its code are unchanged.
const SUPPLIED_ZIP_DOCUMENT_FORMATS=/\.(?:docx|xlsx|pptx|odt|ods|odp|epub|pages|numbers|key)$/i,SUPPLIED_ZIP_SIGNATURES=[0x04034b50,0x06054b50,0x06064b50,0x07064b50];
async function suppliedLeadingWord(blob){const head=new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(blob.slice(0,4).arrayBuffer(),'Reading supplied input bytes'));return head.length===4?(head[0]|head[1]<<8|head[2]<<16|head[3]<<24)>>>0:null;}
async function suppliedZipCandidate(file,filename){if(SUPPLIED_ZIP_DOCUMENT_FORMATS.test(filename))return false;if(/\.zip$/i.test(filename)||/^application\/(?:zip|x-zip-compressed)$/i.test(String(file.type||'')))return true;if(SUPPLIED_ZIP_SIGNATURES.includes(await suppliedLeadingWord(file)))return true;const tail=new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(file.slice(Math.max(0,file.size-65557)).arrayBuffer(),'Reading supplied input bytes'));for(let at=tail.length-4;at>=0;at--)if(tail[at]===0x50&&tail[at+1]===0x4b&&tail[at+2]===5&&tail[at+3]===6)return true;return false;}
async function suppliedArchiveMemberText(blob){try{const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(new Uint8Array(await globalThis.closedLoopHash.readWithDeadline(blob.arrayBuffer(),'Reading supplied archive member')));return new TextEncoder().encode(text).length===blob.size?text:null;}catch{return null;}}
async function suppliedArchiveListing(file,stored){const base={schema:'closed-loop-supplied-archive-members/1',parserVersion:globalThis.closedLoopWorkflowSchema.inboundResponseArchiveContractForLimits(globalThis.closedLoopWorkflowSchema.DEFAULT_RESOURCE_LIMITS).parserVersion,archiveSha256:stored.sha256,archiveByteSize:stored.byteSize};try{const result=await withStorageActivity('Listing ZIP contents',()=>projectStore.extractInboundArchive(file,{intake:true}));if(result?.archive?.sha256!==stored.sha256||result.archive.byteSize!==stored.byteSize)throw Object.assign(new Error('the listed archive is not the stored file'),{code:'INBOUND_ARCHIVE_INVALID'});const members=[];for(const [index,member] of result.members.entries()){const segments=member.canonicalPath.replace(/\/$/,'').split('/'),last=segments.at(-1),platform=member.kind!=='DIRECTORY'&&(segments[0]==='__MACOSX'||last==='.DS_Store'||last.startsWith('._')&&await suppliedLeadingWord(member.blob)===0x07160500),kind=member.kind==='DIRECTORY'?'DIRECTORY':platform?'PLATFORM_METADATA':member.nestedArchive&&!SUPPLIED_ZIP_DOCUMENT_FORMATS.test(member.canonicalPath)?'NESTED_ARCHIVE':'FILE',row={index,rawFilename:member.rawFilename,canonicalPath:member.canonicalPath,byteSize:member.byteSize,sha256:member.sha256,crc32:member.crc32,compressionMethod:member.compressionMethod,kind};if(kind==='FILE'){const text=await suppliedArchiveMemberText(member.blob);if(text!==null)row.text=text;}members.push(row);}return {listing:{...base,status:'ENUMERATED',members}};}catch(error){return {listing:{...base,status:'BLOCKED',blockedCode:String(error?.code||'INBOUND_ARCHIVE_INVALID'),members:[]},reason:String(error?.message||error||'unreadable archive')};}}
async function digestFile(file){const sha256=await globalThis.closedLoopHash.sha256Bytes(file);return {name:logicalFilePath(file),type:file.type||'application/octet-stream',size:file.size,sha256};}
async function auditedSelections(files){const candidate=engine.currentDeliveryCandidate?.(current),candidateIds=candidate?new Set(safe(recordValue(candidate,'ARTIFACT_IDS')).map(String)):null,canonical=engine.records(current,'artifacts').filter(record=>!candidateIds||candidateIds.has(String(engine.recordId(record,'artifacts')))),out=[];for(const file of files){const digest=await digestFile(file),matches=canonical.filter(a=>String(recordValue(a,'FILENAME'))===digest.name);if(matches.length!==1)throw new Error(`Audited selection ${digest.name} must match exactly one current canonical artifact by filename; found ${matches.length}.`);const artifact=await projectStore.getArtifact(engine.recordId(matches[0],'artifacts'));if(!artifact)throw new Error(`No stored canonical bytes exist for ${digest.name}.`);const stored={size:artifact.blob.size,sha256:await globalThis.closedLoopHash.sha256Bytes(artifact.blob)};if(stored.size!==digest.size||stored.sha256.toLowerCase()!==digest.sha256.toLowerCase())throw new Error(`Audited selection ${digest.name} does not match the current stored canonical bytes.`);out.push({...digest,artifactId:engine.recordId(matches[0],'artifacts'),storageReference:'INDEXEDDB',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:`AUDIT-${crypto.randomUUID?.()||Date.now()}`,artifactId:engine.recordId(matches[0],'artifacts'),byteSize:stored.size,sha256:stored.sha256},lineage:recordValue(matches[0],'LINEAGE')||{}});}return out;}
// Stage 28 reads the exact stored bytes of the current frozen delivery candidate
// twice, independently, so the operator never re-selects bytes the application holds.
async function storedCandidateSelections(){const candidate=engine.currentDeliveryCandidate(current);if(!candidate)throw new Error('Artifact identity verification requires the exact current Stage 25 delivery candidate set.');const ids=safe(recordValue(candidate,'ARTIFACT_IDS')).map(String).sort(),rawNames=recordValue(candidate,'AUTHORIZED_FILENAMES'),names=Array.isArray(rawNames)?Object.fromEntries(ids.map((id,index)=>[id,String(rawNames[index]||'')])):rawNames||{},audited=[],delivery=[];for(const id of ids){const canonical=engine.records(current,'artifacts').find(record=>engine.recordId(record,'artifacts')===id);for(const [list,storageReference,prefix] of [[audited,'INDEXEDDB','AUDIT'],[delivery,'APPLICATION_STORED_DELIVERY_BYTES','DELIVERY']]){const stored=await verifiedCanonicalArtifact(id,'Stage 28 verification'),size=stored.blob.size,sha256=await globalThis.closedLoopHash.sha256Bytes(stored.blob);list.push({name:String(names[id]||stored.filename),type:stored.mediaType||stored.blob.type||'application/octet-stream',size,sha256,artifactId:id,storageReference,byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:`${prefix}-${crypto.randomUUID?.()||Date.now()}`,artifactId:id,byteSize:size,sha256},...(prefix==='AUDIT'?{lineage:recordValue(canonical,'LINEAGE')||{}}:{})});}}return {audited,delivery};}
async function deliverySelections(files,audited){const byName=new Map(audited.map(a=>[a.name,a]));if(byName.size!==audited.length)throw new Error('Audited canonical filenames must be unique before delivery comparison.');const out=[];for(const file of files){const digest=await digestFile(file),left=byName.get(digest.name);if(!left)throw new Error(`Delivery file ${digest.name} has no audited canonical artifact with the authorized filename.`);out.push({...digest,artifactId:left.artifactId,storageReference:'OPERATOR_SELECTED_DELIVERY_BYTES',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:`DELIVERY-${crypto.randomUUID?.()||Date.now()}`,artifactId:left.artifactId,byteSize:digest.size,sha256:digest.sha256}});}return out;}
async function renameCurrentProject(){const jobId=String(current?.job?.JOB_ID||''),name=$('#project-display-name')?.value.trim();if(!name){reportActionFailure('Enter a display name.');return;}projectUi[jobId]={...projectUiEntry(jobId),displayName:name};await saveProjectUi();announce('project display name saved; canonical job identity unchanged');render();}
async function duplicateCurrentProject({commandId=crypto.randomUUID()}={}){
 const source=current;
 const copied=await withStorageActivity('Copying project inputs',()=>projectStore.createProject({commandId,sourceJobId:source.job.JOB_ID,expectedSourceSha256:source.projectSha256}));
 projectUi[copied.job.JOB_ID]={displayName:`${projectDisplayName(source)} — copy`};await saveProjectUi();
 const activation=await prepareProjectActivation(copied);installProjectActivation(activation);await finishProjectActivation(activation);
 announce('Project copy saved with its supplied input files. Continue with intake.');
}
function selectStageContinuation(prompt){if(!prompt)return;operationSelection[prompt.stage]=prompt.operation;if(prompt.scope?.runId)runSelection[prompt.stage]=prompt.scope.runId;}
async function restoreStageContinuation(project,{throwOnFailure=false,retry=true}={}){
  const jobId=project?.job?.JOB_ID;if(!jobId||project.isRetainedTestProject)return project;
  try{
    const recovery=ingestion.recoverInvalidSemanticReviews(project,{owningTabInstance:TAB_INSTANCE_ID});let next=recovery.project,continuation=recovery.continuation;
    const stage=Number(String(next.job?.CURRENT_STAGE||'').match(/\d+/)?.[0]);
    if(!recovery.changed){const plan=ingestion.prepareStageContinuation(project,{stage,preview:true});if(!plan?.needed){if(plan?.prompt)selectStageContinuation(plan.prompt);stageContinuationErrors.delete(jobId);return project;}next=clone(project);continuation=ingestion.prepareStageContinuation(next,{stage,owningTabInstance:TAB_INSTANCE_ID});}
    const saved=await withStorageActivity('Saving the next instruction',()=>projectStore.replaceProject(next,{expectedProjectRevision:Number(project.revision||0),selectProject:false}));
    projects=projects.map(p=>p.job.JOB_ID===jobId?saved:p);if(continuation)selectStageContinuation(continuation.prompt);stageContinuationErrors.delete(jobId);return saved;
  }catch(error){
    if(retry&&error?.code==='STALE_PROJECT_REVISION'){const latest=await projectStore.readProject(jobId);if(latest)return restoreStageContinuation(normalize(latest),{throwOnFailure,retry:false});}
    stageContinuationErrors.set(jobId,`The next instruction could not be saved. Your existing project is preserved. Retry Export stage files. ${error.message||error}`);if(throwOnFailure)throw error;return project;
  }
}
async function materializeProject(project,{startup=false}={}){
  if(!project)return project;
  let stored;try{
    stored=project._unloaded?await projectStore.readProject(project.job.JOB_ID,{refreshProjection:true}):project;
    if(stored?.projectSha256&&!project._unloaded)stored=await projectStore.refreshProjectProjection(stored.job.JOB_ID,{expectedProjectRevision:Number(stored.revision||0),expectedStateSha256:stored.projectSha256});
  }catch(error){
    if(!startup||!['PROJECT_HASH_MISMATCH','PROJECT_REVISION_MISMATCH','PROJECT_INTEGRITY_FAILED','OPERATIONAL_STATE_INTEGRITY_FAILED'].includes(error.code))throw error;
    projects=projects.filter(item=>item.job.JOB_ID!==project.job.JOB_ID);let available=projects.find(item=>!projectIsArchived(item))||projects[0];if(!available){available=await projectStore.createProject();projects.unshift(available);}
    announce('A damaged project was preserved. Open History for recovery.');return materializeProject(available,{startup:true});
  }if(!stored)throw new Error(`Project ${project.job.JOB_ID} is no longer stored.`);
  // The store verifies the saved canonical state at its recorded observation,
  // then persists any changed current readiness as a new ordinary revision.
  // History keeps the original bytes and restores navigation separately.
  const loaded=stored;
  projects=projects.map(item=>item.job.JOB_ID===loaded.job.JOB_ID?loaded:item);return loaded;
}
function unloadInactiveProjects(){projects=projects.map(project=>project===current||project._unloaded?project:{_unloaded:true,job:{JOB_ID:project.job.JOB_ID,JOB_TITLE:project.job.JOB_TITLE},revision:project.revision,isRetainedTestProject:project.isRetainedTestProject,retainedSpecRevision:project.retainedSpecRevision,activeView:project.activeView,activeStage:project.activeStage});}
async function prepareProjectActivation(project,{session,captureDeparting=true}={}){
 if(captureDeparting)await captureCurrentView();
 const loaded=await materializeProject(project),jobId=loaded.job.JOB_ID,saved=await projectStore.readHistoryView?.(jobId);
 const view=saved?projectStore.rebaseHistoryView(loaded,saved):{activeView:views.includes(loaded.activeView)?loaded.activeView:'Workflow',activeStage:loaded.activeStage||1,scrollX:'0',scrollY:'0',drafts:{},operationSelection:{},runSelection:{},fileSelections:{},pendingMutation:null};
 const destinationSession=session===undefined?await projectStore.metaGet(acceptanceSessionKey(jobId))||null:session;
 return {project:loaded,view,session:destinationSession};
}
function installProjectActivation(activation){
 current=activation.project;projects=projects.map(project=>project.job.JOB_ID===current.job.JOB_ID?current:project);if(!projects.includes(current))projects.unshift(current);unloadInactiveProjects();
 acceptanceSession=activation.session;responseActionFailure=null;promptPreviewCache=null;historyBrowseState=null;historyDestination=null;
 for(const key of Object.keys(responseFileSelection))delete responseFileSelection[key];
 activation.view=selectSavedView(activation.view,{alreadyRebased:true});savedDraftView=activation.view;savedViewSignature=null;
 // Install destination controls before any awaited post-commit refresh or view capture.
 render();applySavedView(activation.view,{position:false});
 activation.activeView=current.activeView;activation.activeStage=current.activeStage;
}
async function finishProjectActivation(activation){
 const owner=activation.project;if(current!==owner)return;
 await projectStore.metaPut('selectedProject',owner.job.JOB_ID);if(current!==owner)return;
 await refreshProjectStorage();if(current!==owner)return;
 await refreshHistory();if(current!==owner)return;
 const unchanged=current.activeView===activation.activeView&&current.activeStage===activation.activeStage,view=unchanged?activation.view:captureView();
 if(historyState.activeId)writeBrowserEntry(historyState.activeId,view);
 savedDraftView=view;savedViewSignature=null;
 // Refresh readings without replacing destination drafts or newer navigation.
 const live=captureView();render();applySavedView(live,{position:false});
 if(unchanged)requestAnimationFrame(()=>{if(current===owner&&current.activeView===activation.activeView&&current.activeStage===activation.activeStage)window.scrollTo(Number(view.scrollX||0),Number(view.scrollY||0));});
}
let projectSelectionSequence=0;
async function selectProject(project){
  const sequence=++projectSelectionSequence,owner=current;
  try{const activation=await withStorageActivity('Opening project · '+projectDisplayName(project),()=>prepareProjectActivation(project));if(sequence!==projectSelectionSequence||current!==owner)return;installProjectActivation(activation);await finishProjectActivation(activation);}
  catch(error){if(sequence===projectSelectionSequence){reportActionFailure(error);await refreshHistory();const unavailable=new Set(quarantinedProjects.map(entry=>entry.jobId));projects=projects.filter(item=>item===current||!unavailable.has(item.job.JOB_ID));header();}}
}
async function archiveCurrentProject(){const jobId=current.job.JOB_ID;projectUi[jobId]={...projectUiEntry(jobId),archivedAt:new Date().toISOString()};await saveProjectUi();let replacement=projects.find(p=>p!==current&&!projectIsArchived(p));if(!replacement)replacement=await withStorageActivity('Creating project',()=>projectStore.createProject());const activation=await prepareProjectActivation(replacement);installProjectActivation(activation);await finishProjectActivation(activation);announce('project archived; canonical project content unchanged');}
async function restoreArchivedProject(jobId){const id=String(jobId||''),project=projects.find(p=>p.job?.JOB_ID===id);if(!project)return;const ui={...projectUiEntry(id)};delete ui.archivedAt;projectUi[id]=ui;await saveProjectUi();const activation=await prepareProjectActivation(project);installProjectActivation(activation);await finishProjectActivation(activation);announce('project restored from archive');}
function paintPendingBackupImport(){const button=$('#resume-backup-import');if(button)button.hidden=!pendingBackupImports[current?.job?.JOB_ID]&&!Object.values(fileSelectionDrafts).some(selection=>selection.jobId===current?.job?.JOB_ID&&selection.kind==='backup-import');}
async function resumePendingBackupImport(){
  const jobId=current.job.JOB_ID,pending=await projectStore.readPendingBackupImport(jobId);
  if(pending){if(current.job.JOB_ID!==jobId)throw new Error('The selected project changed. Return to the project whose backup is waiting.');const file=pending.blob.slice(0,pending.blob.size,pending.mediaType);Object.defineProperty(file,'name',{value:pending.rawFilename});return importProjectPackageFile(file,{recordSelection:false,mobileSelected:await mobileBackupSelection(file),pendingBackupImport:{jobId,stagingId:pending.stagingId}});}
  // Earlier versions promised selected backup bytes as saved History. Keep
  // that recovery route without converting new imports into History copies.
  const selection=Object.values(fileSelectionDrafts).find(item=>item.jobId===jobId&&item.kind==='backup-import');if(!selection)throw new Error('Select a backup file first.');
  const files=await readFileSelection('backup-import',selection.stage);return importProjectPackageFile(files[0],{recordSelection:false,mobileSelected:await mobileBackupSelection(files[0])});
}
async function importProjectPackageFile(file,{recordSelection=true,mobileSelected=null,pendingBackupImport=null}={}){
  const f=file;
  if(recordSelection){
    const owner=current,jobId=owner.job.JOB_ID;await captureCurrentView();
    if(current!==owner)throw new Error('The selected project changed before the backup could be saved. Select it again for the current project.');
    let staged;
    try{staged=await projectStore.stageBackupImport({jobId,blob:f,rawFilename:logicalFilePath(f),mediaType:f.type||'application/octet-stream',expectedProjectRevision:owner.revision,expectedStateSha256:owner.projectSha256,expectedStagingId:pendingBackupImports[jobId]?.stagingId??null});}
    catch(error){
      if(error.code==='STALE_BACKUP_IMPORT_SELECTION'){const latest=await projectStore.pendingBackupImportIdentity(jobId);if(latest)pendingBackupImports[jobId]=latest;else delete pendingBackupImports[jobId];paintPendingBackupImport();}
      throw error;
    }
    pendingBackupImports[jobId]=staged;pendingBackupImport={jobId,stagingId:staged.stagingId};paintPendingBackupImport();
    if(current!==owner)throw new Error('The backup was saved for the previous project. Return to that project to resume its import.');
  }
  const attempt=async()=>{
    let imported;
    try{imported=await withStorageActivity('Importing and verifying package',()=>projectStore.importPackage(f,{passphrase:takeBackupPassphrase(),...(pendingBackupImport?{pendingBackupImport}:{})}));}catch(error){if(requestBackupPassword(attempt,error))return;reportActionFailure(error.existingProjectsUnchanged===false?error:`Import rejected without changing existing projects: ${error.message||error}`);return;}
    if(pendingBackupImport&&pendingBackupImports[pendingBackupImport.jobId]?.stagingId===pendingBackupImport.stagingId)delete pendingBackupImports[pendingBackupImport.jobId];
    // The transaction has committed. Retain its state even if the subsequent
    // display refresh fails; do not clone or reload unrelated projects.
    const index=projects.findIndex(project=>project.job.JOB_ID===imported.job.JOB_ID);
    if(index<0)projects=[imported,...projects];else projects=projects.map((project,i)=>i===index?imported:project);
    current=imported;let activated=false;
    try{
      const activation=await prepareProjectActivation(imported,{captureDeparting:false});installProjectActivation(activation);activated=true;
      await recordMobileBackupRestore(mobileSelected);await finishProjectActivation(activation);announce('project package imported and reloaded');
    }catch(error){
      if(!activated)try{selectSavedView(null);for(const key of Object.keys(responseFileSelection))delete responseFileSelection[key];acceptanceSession=null;promptPreviewCache=null;render();}catch{}
      reportActionFailure(Object.assign(new Error(`Project package imported and saved, but the view could not refresh: ${error.message||error}. Reload the application to refresh the saved project.`),{code:'IMPORT_COMMITTED_REFRESH_FAILED'}));
    }
  };
  await attempt();
}
let pendingBackupAction=null;
function takeBackupPassphrase(){const input=$('#backup-passphrase'),value=input?.value||null;if(input)input.value='';return value;}
function requestBackupPassword(retry,error,jobId=current.job.JOB_ID){
  if(!['BACKUP_PASSPHRASE_REQUIRED','BACKUP_AUTHENTICATION_FAILED'].includes(error?.code))return false;
  const revision=current.revision,activationId=current.historyActivationId||null;pendingBackupAction=()=>{if(current.job.JOB_ID!==jobId||current.revision!==revision||(current.historyActivationId||null)!==activationId)throw new Error('The project changed while waiting for a backup password. Return to the owning project and choose Restore selected backup in Project actions, or start the backup action again.');return retry();};const panel=$('#backup-protection'),input=$('#backup-passphrase'),button=$('#backup-password-continue'),help=$('#backup-password-help');
  if(panel){panel.open=true;const menu=panel.closest('.project-action-menu');if(menu)menu.open=true;}if(button)button.hidden=false;if(help)help.textContent=error.message;if(input){input.value='';focusAfterAction(input,{reason:'RETRY'});}announce(error.message);return true;
}
let projectPackageExportInFlight=null;
// In memory only: projects whose complete export asked for a password in this tab.
const completeExportNeedsPassword=new Set();
async function downloadProjectPackage(kind='export',options={}){
  const jobId=options.jobId||current.job.JOB_ID,passphrase=takeBackupPassphrase(),preceding=projectPackageExportInFlight;
  const request=(async()=>{if(preceding)await preceding.catch(()=>{});const blob=await withStorageActivity((kind==='backup'?'Creating backup · ':'Exporting project · ')+jobId,()=>projectStore.exportPackage(jobId,{passphrase})),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=safeDownloadName(`${jobId||'project'}${kind==='backup'?'.backup':''}${blob.type==='application/vnd.closed-loop.encrypted+json'?'.closed-loop.enc.json':'.closed-loop.json.gz'}`);a.click();if(projectStore.exportWasRecorded?.(blob)===false)noteStoreFull(null,{exportUnrecorded:true});setTimeout(()=>URL.revokeObjectURL(a.href),1000);await recordMobileExport('BACKUP_EXPORTED',blob,a.download);void refreshStorageHealth();await refreshProjectStorage();announce(kind==='backup'?'complete project backup exported':'complete project package exported');render();})();
  projectPackageExportInFlight=request;
  try{return await request;}catch(error){if(error?.code==='BACKUP_PASSPHRASE_REQUIRED')completeExportNeedsPassword.add(String(jobId));if(!requestBackupPassword(()=>downloadProjectPackage(kind,{jobId}),error,jobId)&&!(passphrase&&globalThis.closedLoopProjectStore?.isStoreFullError?.(error)&&refuseProtectedExportWhenStoreFull(error)))throw error;}finally{if(projectPackageExportInFlight===request)projectPackageExportInFlight=null;}
}
async function exportPreDeliveryCheckpoint(){
  try{
    const jobId=current.job.JOB_ID,revision=current.revision,blob=await projectStore.exportPackage(jobId,{passphrase:takeBackupPassphrase(),requireReceipt:true}),exported=await projectStore.metaGet('lastVerifiedExport:'+jobId),packageSha256=await globalThis.closedLoopHash.sha256Bytes(blob);
    if(current.job.JOB_ID!==jobId||current.revision!==revision||exported?.projectRevision!==revision||exported?.projectSha256!==current.projectSha256)throw new Error('Project changed while preparing the backup. Export the current revision again.');
    const next=clone(current),checkpoint=engine.createPreDeliveryCheckpoint(next,{packageId:'BACKUP-'+packageSha256,packageSha256,projectSha256:exported.projectSha256,projectRevision:revision,artifactManifestSha256:exported.artifactManifestSha256});
    await persistReplacement(next,{expectedProjectRevision:revision});
    const saved=await projectStore.readProject(jobId);if(!saved||saved.revision!==current.revision)throw new Error('Project changed before the backup export. Export the current revision again.');
    const filename=jobId+'.pre-delivery'+(blob.type==='application/vnd.closed-loop.encrypted+json'?'.closed-loop.enc.json':'.closed-loop.json.gz');downloadBlob(blob,filename);
    const completed=clone(current);engine.recordCheckpointExportAction(completed,{checkpointId:engine.recordId(checkpoint,'backupCheckpoints'),packageSha256,filename});await persistReplacement(completed);
    await recordMobileExport('BACKUP_EXPORTED',blob,filename);announce('Pre-delivery backup export action recorded. Keep the exported copy for recovery.');render();focusAfterAction($('#next-required-action'));
  }catch(error){if(!requestBackupPassword(exportPreDeliveryCheckpoint,error))reportActionFailure(error);}
}
async function verifyStoredFilesNow(){try{await refreshProjectStorage({verify:true});announce(projectStorage.integrity==='VERIFIED'?'stored artifact bytes verified':'stored artifact mismatch detected');render();if(projectStorage.mismatches.length)reportActionFailure(`Stored artifact byte verification failed for: ${projectStorage.mismatches.join(', ')}`);}catch(error){announce('stored artifact verification failed');reportActionFailure(error);}}
async function discardCurrentAttempt(){const p=pendingProposal(),node=$('#stage-output');if(node)node.value='';if(!p){announce('unsaved attempt cleared; canonical state changed: NO');render();queueMicrotask(()=>focusAfterAction($('#next-required-action'),{reason:'RETRY'}));return;}try{const result=ingestion.abandon(current,p.proposalId,{operator:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR',deferReplacement:true});await persistReplacement(result.project,{operational:true});await saveRequiredContinuation(p.stage);announce('pending attempt discarded; canonical accepted work changed: NO; audit state changed: YES; new prompt required: YES');render();queueMicrotask(()=>focusAfterAction($('#next-required-action'),{reason:'RETRY'}));}catch(error){announce('pending attempt was not discarded');reportActionFailure(`Pending attempt was not discarded: ${error.message||error}`);}}
function clearUnsavedResponse(){delete fileSelectionDrafts[fileSelectionKey('response')];responseFileSelection[current.activeStage]=null;const file=$('#response-json-file'),node=$('#stage-output');if(file)file.value='';if(node)node.value='';announce('Response selection cleared. The saved version remains in History.');void captureCurrentView().catch(reportActionFailure);file?.focus();}
async function prepareReplacementAttempt(){responseActionFailure=null;try{delete fileSelectionDrafts[fileSelectionKey('response')];responseFileSelection[current.activeStage]=null;const node=$('#stage-output');if(node)node.value='';await savePromptRecord(current.activeStage);announce('replacement instruction saved; use the new controlling prompt');render();queueMicrotask(()=>focusAfterAction($('#next-required-action'),{reason:'RETRY'}));}catch(error){reportResponseFailure('The replacement instruction could not be saved.',error);}}
async function reopenHumanBlocker(blockerId){const reason=$('#blocker-reopen-reason')?.value.trim(),operatorLabel=$('#operator-label')?.value.trim()||'HUMAN_OPERATOR';if(!reason){reportActionFailure('Explain why the blocker must be reopened.');focusAfterAction($('#blocker-reopen-reason'));return;}try{const next=clone(current);engine.createHumanBlocker(next,{stage:current.activeStage,reason:`Reopened ${blockerId}: ${reason}`,operatorLabel});await persistReplacement(next);announce('new blocker created; prior resolved blocker preserved');render();}catch(error){reportActionFailure(error);}}
function syncDeleteProjectControl(){
  const input=$('#delete-project-confirmation'),button=$('#delete-project');
  if(!input||!button)return;
  setControlDisabled(button,input.value.trim()!==String(current?.job?.JOB_ID||'').trim());
}
async function deleteCurrentProject(){
  const input=$('#delete-project-confirmation'),button=$('#delete-project'),jobId=String(current?.job?.JOB_ID||'').trim();
  if(!jobId||!input||input.value.trim()!==jobId){input?.focus();syncDeleteProjectControl();return;}
  const deletingProject=current,remaining=projects.filter(project=>String(project?.job?.JOB_ID||'')!==jobId);let replacement=remaining[0]||null,createdReplacement=null,activation;
  setControlDisabled(input,true);setControlDisabled(button,true);
  try{
    if(!replacement){
      createdReplacement=await projectStore.createProject();
      replacement=createdReplacement;remaining.push(replacement);
    }
    activation=await prepareProjectActivation(replacement);replacement=activation.project;
    const removed=await projectStore.removeProject(jobId,{expectedProjectRevision:Number(deletingProject.revision||0),replacementSelectedProjectId:String(replacement.job.JOB_ID),suppressRetainedProject:Boolean(deletingProject.isRetainedTestProject),historyView:captureView()});
    if(!removed)throw new Error('The project no longer exists in browser storage.');
  }catch(error){
    if(createdReplacement&&replacement)try{await projectStore.removeProject(String(replacement.job.JOB_ID),{expectedProjectRevision:Number(replacement.revision||0)});}catch{}
    setControlDisabled(input,false);syncDeleteProjectControl();announce('project deletion failed');reportActionFailure(`Project was not deleted. No project data was intentionally removed: ${error.message||error}`);return;
  }
  try{
    // The replacement was verified before deletion. Install it immediately at
    // commit so later navigation cannot operate on the deleted/unloaded row.
    projects=remaining;installProjectActivation(activation);
    const summaries=await projectStore.listProjectSummaries();projects=summaries.map(project=>project.job.JOB_ID===current.job.JOB_ID?current:project);projectUi=await projectStore.metaGet('projectUi')||{};
    await finishProjectActivation(activation);announce('Project removed. Its saved versions remain in History.');
  }catch(error){announce('project deleted; application reload required');location.reload();}
}
function setProjectActionsOpen(open){const menu=$('.project-action-menu'),toggle=$('#project-actions-toggle'),expanded=Boolean(open);if(!menu||!toggle)return;menu.open=expanded;toggle.setAttribute('aria-expanded',String(expanded));}
async function freezeDeliveryCandidate(){try{const next=clone(current),product=engine.recordsForCurrentScope(next,'products').at(-1),artifactIds=safe(recordValue(product,'GENERATED_ARTIFACT_INVENTORY')).map(String).sort();const decision=engine.recordRegisteredHumanDecision(next,{stage:25,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:globalThis.closedLoopHash.sha256Value(artifactIds),value:artifactIds,operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});engine.freezeDeliveryCandidate(next,{artifactIds,selectionDecisionId:engine.recordId(decision,'humanDecisions'),operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('delivery candidate frozen from stored verified bytes');render();}catch(error){announce('delivery candidate freeze rejected');reportActionFailure(error);}}
async function calculateStage30Terminal(){try{if(Number(current.activeStage)!==30)throw new Error('Terminal calculation belongs only to Stage 30.');const expectedProjectRevision=Number(current.revision||0),next=clone(current);engine.calculateTerminal(next,{expectedRevision:Number(current.revision||0)});await persistReplacement(next,{expectedProjectRevision});announce('Stage 30 terminal determination calculated');render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}catch(error){announce('terminal calculation blocked');reportActionFailure(error);}}
async function exportAuthorizedArtifacts(){
  let pendingId=null,transferStarted=false;
  try{
    if(Number(current.activeStage)!==30)throw new Error('Authorized export/share belongs only to Stage 30.');
    const checked=await projectStore.assertRecoveryTransfer(current),artifactIds=checked.authorized;
    // Verify every file before initiating any transfer. Commit the pending
    // attempt with CAS before the first browser side effect.
    const files=[];for(const artifactId of artifactIds)files.push(await verifiedCanonicalArtifact(artifactId));
    const next=clone(current),pending=engine.recordDeliveryAttempt(next,{deliveryId:checked.deliveryId,artifactIds,commandId:crypto.randomUUID(),expectedRevision:current.revision,result:'PENDING'});
    await persistReplacement(next);pendingId=engine.recordId(pending,'deliveryAttempts');
    const latest=await projectStore.readProject(current.job.JOB_ID);
    if(!latest)throw new Error('The project is unavailable; no transfer was started.');
    engine.deliveryTransferPrecondition(latest,{deliveryId:checked.deliveryId,artifactIds});
    for(const file of files){transferStarted=true;downloadBlob(file.blob,file.filename);}
    const completed=clone(latest);engine.completeDeliveryAttempt(completed,{attemptId:pendingId,result:'SUCCEEDED'});await persistReplacement(completed);
    announce('Export action completed. Confirm receipt of the files below.');render();focusAfterAction($('#next-required-action'));
  }catch(error){
    if(pendingId){try{const latest=await projectStore.readProject(current.job.JOB_ID);engine.completeDeliveryAttempt(latest,{attemptId:pendingId,result:transferStarted?'UNKNOWN':'FAILED'});await persistReplacement(latest);}catch{ /* The persisted pending receipt remains recoverable after reload. */ }}
    render();reportActionFailure(error);
  }
}
async function recordCurrentDeliveryEvidence(){
  try{
    if(Number(current.activeStage)!==30)throw new Error('Delivery evidence belongs only to Stage 30.');
    const delivery=engine.recordsForCurrentScope(current,'deliveryRecords').filter(r=>recordValue(r,'DELIVERY_STATE')==='AUTHORIZED').at(-1),deliveryId=delivery?engine.recordId(delivery,'deliveryRecords'):'';
    const attempt=engine.records(current,'deliveryAttempts').filter(r=>engine.isActiveRecord(r)&&recordValue(r,'DELIVERY_ID')===deliveryId).at(-1);
    if(!attempt)throw new Error('A current delivery-attempt record is required before delivery evidence can be recorded.');
    const observation=String($('#delivery-observation')?.value||'').trim();
    if(!observation){focusAfterAction($('#delivery-observation'));throw new Error('Describe how you confirmed receipt of the exact authorized files.');}
    const next=clone(current);engine.recordDeliveryEvidence(next,{attemptId:engine.recordId(attempt,'deliveryAttempts'),observation,outcome:$('#delivery-observed-outcome')?.value||'',evidenceDescription:$('#delivery-evidence-location')?.value||'',operatorLabel:$('#delivery-observer')?.value.trim()||'HUMAN_OPERATOR'});
    await persistReplacement(next);announce('Delivery observation saved. The recorded outcome determines completion.');render();focusAfterAction($('#next-required-action'));
  }catch(error){reportActionFailure(error);}
}
// Written without indentation: the exported evidence is pasted into a size-limited manual-run input.
function downloadJsonFile(filename,value){const blob=new Blob([JSON.stringify(value)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=safeDownloadName(filename);a.click();setTimeout(()=>URL.revokeObjectURL(url),0);}
function parseMobileAcceptanceTargetControl({required=false}={}){const text=String($('#mobile-acceptance-target-json')?.value||'').trim();if(!text){if(required)throw new Error('Import a pinned mobile acceptance target before continuing.');return null;}let target;try{target=JSON.parse(text);}catch{throw new Error('Pinned mobile acceptance target must be valid JSON.');}if(!target||typeof target!=='object'||Array.isArray(target)||!target.challenge||!target.mobileAcceptanceTargetId)throw new Error('Pinned mobile acceptance target must contain challenge and mobileAcceptanceTargetId.');return target;}
function assertMobileProbeTargetBinding(target,probe){if(!probe||probe.challenge!==target.challenge||probe.targetId!==target.mobileAcceptanceTargetId)throw new Error('Run the application-recorded capability probe for the persisted pinned target first.');for(const field of ['sourceCommit','deploymentManifestDigest','origin','basePath','testProjectId','procedureVersion','deviceModel','iosVersion','safariVersion','safariUserAgent'])if(probe[field]!==target[field])throw new Error(`Persisted mobile capability probe no longer matches the pinned target: ${field}.`);if(globalThis.closedLoopHash.sha256Value(probe.viewport)!==globalThis.closedLoopHash.sha256Value(target.viewport))throw new Error('Persisted mobile capability probe no longer matches the pinned target viewport.');return probe;}
function sessionBoundMobileAcceptanceTarget({allowUnpersisted=false,requireProbe=false}={}){const visible=parseMobileAcceptanceTargetControl(),stored=acceptanceSession?.target||null;if(!stored){if(allowUnpersisted)return visible||parseMobileAcceptanceTargetControl({required:true});throw new Error('Run the application-recorded capability probe before continuing the mobile acceptance session.');}if(acceptanceSession?.jobId&&String(acceptanceSession.jobId)!==String(current?.job?.JOB_ID||''))throw new Error('The persisted mobile acceptance target belongs to a different project.');if(visible&&globalThis.closedLoopHash.sha256Value(visible)!==globalThis.closedLoopHash.sha256Value(stored))throw new Error('Visible mobile acceptance target does not match the persisted acceptance-session target.');if(requireProbe){assertMobileProbeTargetBinding(stored,acceptanceSession?.probe);assertMobilePreparationBinding(stored);}return stored;}
const mobileReceiptKinds=['PROJECT_CREATED','RAW_FILE_INTAKE','PROMPT_FILE_EXPORTED_OR_SHARED','INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED','RESPONSE_JSON_SELECTED_AND_INGESTED','RETURNED_FILE_SLOTS_SELECTED','VALIDATION_FAILURE_RECOVERED','PROPOSAL_REVIEWED_AND_ACCEPTED','PERSISTENCE_RELOAD_VERIFIED','ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED','LOGICAL_EXECUTION_PACKAGE_EXPORTED','BACKUP_EXPORTED','BACKUP_RESTORED_FROM_EXPORTED_COPY','ACCESSIBILITY_AND_OVERFLOW_VERIFIED','DEPLOYED_BUILD_IDENTITY_VERIFIED','RUNTIME_EXCEPTION_CHECK_COMPLETED'];
let observedRuntimeExceptions=0,observedUnhandledRejections=0;
if(typeof addEventListener==='function'){
  addEventListener('error',()=>{observedRuntimeExceptions++;if(mobileSessionCurrent())void saveAcceptanceSession().catch(()=>{});});
  addEventListener('unhandledrejection',()=>{observedUnhandledRejections++;if(mobileSessionCurrent())void saveAcceptanceSession().catch(()=>{});});
}
function mobileSessionCurrent(){return Boolean(acceptanceSession?.target&&acceptanceSession.jobId===current?.job?.JOB_ID&&acceptanceSession.target.testProjectId===current.job.JOB_ID&&acceptanceSession.buildIdentity===RUNTIME_BUILD_ID);}
async function recordMobileOperation(kind,observation,{result='PASS'}={}){
  if(!mobileSessionCurrent())return;
  if(!['PROJECT_CREATED','DEPLOYED_BUILD_IDENTITY_VERIFIED'].includes(kind)){if(acceptanceSession.probe?.result!=='PASS')return;assertMobilePreparationBinding(acceptanceSession.target);}
  if(!observation||!Object.keys(observation).length)throw new Error('Mobile observation requires executed-operation evidence.');
  if(!['PASS','FAIL'].includes(result))throw new Error('Mobile operation result must be PASS or FAIL.');
  const target=acceptanceSession.target,receipt={receiptId:`MOBILE-RECEIPT-${crypto.randomUUID()}`,kind,result,recordedAt:new Date().toISOString(),challenge:target.challenge,targetId:target.mobileAcceptanceTargetId,sourceCommit:target.sourceCommit,deploymentManifestDigest:target.deploymentManifestDigest,origin:target.origin,basePath:target.basePath,testProjectId:target.testProjectId,procedureVersion:target.procedureVersion,buildIdentity:RUNTIME_BUILD_ID,projectRevision:current.revision,evidenceBasis:'APPLICATION_OBSERVATION',observation};
  acceptanceSession.observations=[...safe(acceptanceSession.observations),receipt];try{await saveAcceptanceSession();}catch(error){acceptanceSession.receiptPersistenceError=String(error.message||error);}
}
async function recordMobileValidation(prepared){
  if(!mobileSessionCurrent())return;const raw=prepared.rawRecord||safe(prepared.project?.projectData?.rawResponses).at(-1),valid=prepared.validation?.valid===true;
  if(!valid)await recordMobileOperation('RESPONSE_VALIDATION_REJECTED',{rawResponseId:raw?.rawResponseId,stage:raw?.stage,issues:safe(prepared.validation?.issues).map(x=>x.code)});
  else{const rejected=safe(acceptanceSession.observations).filter(x=>x.kind==='RESPONSE_VALIDATION_REJECTED'&&x.observation.stage===raw?.stage).at(-1);if(rejected)await recordMobileOperation('VALIDATION_FAILURE_RECOVERED',{rawResponseId:raw?.rawResponseId,stage:raw?.stage,rejectedReceiptId:rejected.receiptId,rejectedResponseId:rejected.observation.rawResponseId,validationId:prepared.validation.validationId,valid:true});}
}
async function recordMobileExport(kind,blob,filename){
  if(!mobileSessionCurrent())return;
  // The recorded name is the name the download used (downloadBlob applies the same policy).
  filename=safeDownloadName(filename);
  const sha256=await globalThis.closedLoopHash.sha256Bytes(blob);
  acceptanceSession.exports=[...safe(acceptanceSession.exports),{kind,filename,sha256,byteSize:blob.size,projectRevision:current.revision}];
  try{await saveAcceptanceSession();}catch(error){acceptanceSession.receiptPersistenceError=String(error.message||error);}
}
async function verifyMobileExportedFile(files){
  if(!mobileSessionCurrent())throw new Error('Start the pinned acceptance project first.');
  const file=files[0],sha256=await globalThis.closedLoopHash.sha256Bytes(file),exported=safe(acceptanceSession.exports).find(x=>x.sha256===sha256&&x.byteSize===file.size&&x.filename===file.name);
  if(!exported)throw new Error('Selected bytes or filename do not match an export recorded in this acceptance session.');
  if(exported.kind!=='BACKUP_EXPORTED')await recordMobileOperation(exported.kind,{...exported,selectedFilename:file.name,verification:'EXPORTED_BYTES_SELECTED_AND_REHASHED'});
  // The stage package is the one export control. Its instruction and manifest
  // are read out of the selected exported bytes and rehashed; nothing is
  // recorded for a member the selected package does not actually contain.
  if(exported.kind==='LOGICAL_EXECUTION_PACKAGE_EXPORTED'){
    const members=safe((await projectStore.extractInboundArchive(file))?.members);
    for(const [kind,canonicalPath]of [['PROMPT_FILE_EXPORTED_OR_SHARED','instruction.txt'],['INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED','manifest.json']]){
      const member=members.find(row=>row.canonicalPath===canonicalPath);
      if(!member||await globalThis.closedLoopHash.sha256Bytes(member.blob)!==member.sha256||member.blob.size!==member.byteSize)throw new Error(`The selected stage package does not contain a readable ${canonicalPath}. Export the current stage files again and select that file.`);
      await recordMobileOperation(kind,{kind,filename:canonicalPath,sha256:member.sha256,byteSize:member.byteSize,projectRevision:exported.projectRevision,packageFilename:exported.filename,packageSha256:exported.sha256,selectedFilename:file.name,verification:'EXPORTED_BYTES_SELECTED_AND_REHASHED'});
    }
  }
  announce('Selected exported file matches the recorded bytes and filename.');render();
}
// Read-only facts the target must pin, named as the target names them.
function mobileDeviceFacts(){return {origin:location.origin,basePath:new URL('.',location.href).pathname,viewport:{width:innerWidth,height:innerHeight,devicePixelRatio},safariUserAgent:navigator.userAgent};}
function mobileDeviceFactDifferences(target,facts=mobileDeviceFacts()){
  return [['user agent',facts.safariUserAgent,target?.safariUserAgent],['viewport width',facts.viewport.width,target?.viewport?.width],['viewport height',facts.viewport.height,target?.viewport?.height],['device pixel ratio',facts.viewport.devicePixelRatio,target?.viewport?.devicePixelRatio],['origin',facts.origin,target?.origin],['base path',facts.basePath,target?.basePath]].filter(([,reported,pinned])=>reported!==pinned).map(([name,reported,pinned])=>`${name} (this device reports ${JSON.stringify(reported)}; the target pins ${JSON.stringify(pinned)})`);
}
function mobileDeviceFactsState(target){return !target?'No target loaded':mobileDeviceFactDifferences(target).length?'Differs from target':'Matches target';}
function mobileDeviceFactsStatus(target){if(!target)return 'No pinned target is loaded to compare with.';const differences=mobileDeviceFactDifferences(target);return differences.length?'Differs from the pinned target: '+differences.join('; ')+'.':'Every value matches the pinned target.';}
function mobileDeviceFactsRows(){const facts=mobileDeviceFacts();return `<div class="record-rows">${field('User agent',facts.safariUserAgent)}${field('Viewport width',facts.viewport.width)}${field('Viewport height',facts.viewport.height)}${field('Device pixel ratio',facts.viewport.devicePixelRatio)}${field('Origin',facts.origin)}${field('Base path',facts.basePath)}</div>`;}
// The markup reads nothing from the browser; paintMobileDeviceFacts fills it after every render.
function mobileDeviceFactsMarkup(){return `<details class="record-card" id="mobile-device-facts"><summary style="min-height:44px">This device reports<span id="mobile-device-facts-state"></span></summary><div class="record-body"><p class="section-intro">The target must pin exactly these values. They are read from this browser now and are never typed in; turning the phone or a change in the Safari toolbar changes the viewport.</p><div id="mobile-device-facts-rows"></div><div class="notice" id="mobile-device-facts-status"></div><div class="button-row"><button type="button" id="copy-mobile-device-facts">Copy device facts</button></div></div></details>`;}
function paintMobileDeviceFacts(){const rows=$('#mobile-device-facts-rows'),status=$('#mobile-device-facts-status'),state=$('#mobile-device-facts-state');if(!rows||!status||!state)return;let target=acceptanceSession?.target||null;if(!target)try{target=parseMobileAcceptanceTargetControl();}catch{target=null;}rows.innerHTML=mobileDeviceFactsRows();status.textContent=mobileDeviceFactsStatus(target);state.textContent=mobileDeviceFactsState(target);}
// The write starts inside the tap itself, for browsers that allow a clipboard write only there.
function startMobileDeviceFactsCopy(){return navigator.clipboard?.writeText?navigator.clipboard.writeText(JSON.stringify(mobileDeviceFacts(),null,2)).then(()=>null,error=>error):null;}
async function copyMobileDeviceFacts(started=startMobileDeviceFactsCopy()){if(!started)throw new Error('Clipboard is unavailable in this browser. Read the device facts shown in this panel instead.');if(await started)throw new Error('This browser did not allow the copy. Read the device facts shown in this panel instead.');announce('Device facts copied.');}
async function verifyMobileBuild(target){
  if(target.buildIdentity!==RUNTIME_BUILD_ID)throw new Error('Pinned mobile target does not match the running build identity. Obtain a target for this deployment.');
  if(location.origin!==target.origin||new URL('.',location.href).pathname!==target.basePath)throw new Error('Pinned mobile target does not match this deployment origin and base path.');
  if(navigator.userAgent!==target.safariUserAgent||innerWidth!==target.viewport?.width||innerHeight!==target.viewport?.height||devicePixelRatio!==target.viewport?.devicePixelRatio)throw new Error('Current browser or viewport does not match the pinned mobile target. Differs: '+mobileDeviceFactDifferences(target).join('; ')+'.');
  const manifest=await readApplicationResource(new URL('closed-loop-deployment-manifest.json',location.href),'json','Reading deployment identity'),body={...manifest};delete body.manifestDigest;
  if(manifest.sourceCommit!==target.sourceCommit||manifest.manifestDigest?.digest!==target.deploymentManifestDigest||globalThis.closedLoopHash.sha256Value(body)!==target.deploymentManifestDigest||manifest.buildIdentity!==RUNTIME_BUILD_ID||document.querySelector('meta[name="closed-loop-build-identity"]')?.content!==RUNTIME_BUILD_ID)throw new Error('Running build does not match the pinned source revision and manifest.');
  const verified=[];
  for(const resource of manifest.runtimeResources||[]){
    const url=new URL(resource.path,new URL('.',location.href));if(url.origin!==target.origin||!url.pathname.startsWith(target.basePath))throw new Error('Deployment resource leaves the pinned origin or path.');
    const bytes=await readApplicationResource(url,'blob',`Verifying deployment resource ${resource.path}`);if(bytes.size!==resource.byteSize||await globalThis.closedLoopHash.sha256Bytes(bytes)!==resource.digest)throw new Error(`Deployment resource bytes differ: ${resource.path}`);
    verified.push({path:resource.path,sha256:resource.digest,byteSize:resource.byteSize});
  }
  if(!['app-core.js','test-runtime.js','test-worker.js','project-store.js'].every(path=>verified.some(x=>x.path===path)))throw new Error('Pinned manifest omits a required application or worker dependency.');
  return {buildIdentity:RUNTIME_BUILD_ID,resources:verified};
}
async function captureMobileInitialPackage(jobId,initialState){
  const blob=await projectStore.exportPackage(jobId,{requireReceipt:true}),bytes=new Uint8Array(await blob.arrayBuffer());
  const exported=await projectStore.metaGet('lastVerifiedExport:'+jobId);
  if(!initialState||exported?.projectRevision!==initialState.revision||exported?.projectSha256!==initialState.projectSha256)throw new Error('The acceptance project changed before its initial backup was captured. Preserve this project and obtain a new target.');
  if(blob.type!=='application/gzip')throw new Error('The new acceptance project must have a complete unencrypted initial backup.');
  let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  return {testProjectId:jobId,mediaType:blob.type,base64:btoa(binary),sha256:await globalThis.closedLoopHash.sha256Bytes(bytes),byteSize:bytes.length,capturedAt:new Date().toISOString()};
}
function assertMobilePreparationBinding(target,preparation=acceptanceSession?.preparation){
  if(!preparation||preparation.schema!=='closed-loop-mobile-acceptance-preparation/1'||preparation.evidenceBasis!=='APPLICATION_OBSERVATION')throw new Error('Finish and save the pinned capability preparation before acceptance operations.');
  for(const field of ['preparationId','challenge','sourceCommit','deploymentManifestDigest','origin','basePath','testProjectId','procedureVersion','buildIdentity'])if(preparation[field]!==target[field])throw new Error(`Saved mobile preparation differs from the pinned target: ${field}.`);
  if(preparation.targetId!==target.mobileAcceptanceTargetId||globalThis.closedLoopHash.sha256Value(preparation.initialProjectPackage)!==globalThis.closedLoopHash.sha256Value(acceptanceSession.initialProjectPackage))throw new Error('Saved mobile preparation does not match the original initial project package.');
  return preparation;
}
async function mobileStorageObservations(persistent,storageError){
  const observations={persistent:typeof persistent==='boolean'?persistent:'UNKNOWN',quotaBytes:'UNKNOWN',usageBytes:'UNKNOWN',evidenceBasis:'APPLICATION_OBSERVATION',unavailableReasons:{}};
  if(observations.persistent==='UNKNOWN')observations.unavailableReasons.persistent=storageError||'The storage API did not return a persistence observation.';
  try{
    if(typeof navigator.storage?.estimate!=='function')throw new Error('Storage quota estimation is unavailable.');
    const estimate=await navigator.storage.estimate();
    for(const [field,key]of [['quotaBytes','quota'],['usageBytes','usage']])if(typeof estimate?.[key]==='number'&&Number.isFinite(estimate[key])&&estimate[key]>=0)observations[field]=estimate[key];else observations.unavailableReasons[field]=`Storage estimation did not provide a finite nonnegative ${key}.`;
  }catch(error){observations.unavailableReasons.quotaBytes=observations.unavailableReasons.usageBytes=String(error.message||error);}
  observations.recordedAt=new Date().toISOString();return observations;
}
async function startMobileAcceptanceProject(){
  const target=parseMobileAcceptanceTargetControl({required:true});
  for(const field of ['preparationId','performer','identityAssurance','buildIdentity'])if(typeof target[field]!=='string'||!target[field].trim())throw new Error(`Pinned mobile target must freeze ${field} before the acceptance run.`);
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(target.testProjectId||''))throw new Error('Pinned test-project identity is invalid.');
  const build=await verifyMobileBuild(target),key=acceptanceSessionKey(target.testProjectId);
  let saved,session=await projectStore.metaGet(key),created=false;
  if(projects.some(p=>p.job.JOB_ID===target.testProjectId)){
    if(!session||globalThis.closedLoopHash.sha256Value(session.target)!==globalThis.closedLoopHash.sha256Value(target))throw new Error('The pinned test project already exists without this target. Obtain a new target for a new run.');
    saved=await projectStore.readProject(target.testProjectId);
    if(!session.initialProjectPackage&&(saved?.revision!==session.initialProjectState?.revision||saved?.projectSha256!==session.initialProjectState?.projectSha256))throw new Error('The acceptance project changed before its initial package was saved. Preserve this project and obtain a new target.');
  }else{
    const project=ensureState(core.createBlankState(target.testProjectId));project.activeView='Project';engine.createNewJobReset(project);
    session={version:1,jobId:target.testProjectId,target,buildIdentity:RUNTIME_BUILD_ID,observations:[],exports:[],receipts:[],runtimeCountsByTab:{}};
    saved=await persistNewProject(project,{initialMobileAcceptanceSession:session});created=true;
    session=await projectStore.metaGet(key);
    if(!session?.initialProjectState)throw new Error('The acceptance project was created, but its saved preparation could not be read. Reload and resume the same pinned target.');
  }
  if(!session.initialProjectPackage){session={...session,initialProjectPackage:await captureMobileInitialPackage(target.testProjectId,session.initialProjectState)};await projectStore.metaPut(key,session);}
  const activation=await prepareProjectActivation(saved,{session});installProjectActivation(activation);await finishProjectActivation(activation);
  if(created||!safe(session.observations).some(row=>row.kind==='PROJECT_CREATED'))await recordMobileOperation('PROJECT_CREATED',{createdProjectId:current.job.JOB_ID,revision:session.initialProjectState.revision});
  await recordMobileOperation('DEPLOYED_BUILD_IDENTITY_VERIFIED',build);announce('Pinned acceptance project and original backup saved. Complete the capability probe before the acceptance journey.');
}
function mobileProbeMembers(){
  const target=sessionBoundMobileAcceptanceTarget(),response=new Blob([JSON.stringify({schema:'closed-loop-mobile-transport-probe/1',challenge:target.challenge,role:'RESPONSE'})+'\n'],{type:'application/json'}),returned=new Blob([target.challenge+'\n'],{type:'text/plain'});
  return {RESPONSE:{blob:response,filename:'capability-response.json'},RETURNED:{blob:returned,filename:'capability-returned.txt'}};
}
async function exportMobileProbeMember(role){
  if(!mobileSessionCurrent()||acceptanceSession.probe?.result==='PASS')throw new Error('Capability files belong to the current unfinished probe.');
  const members=mobileProbeMembers();let member=members[role];
  if(role==='MANIFEST'){
    const entries=[];for(const [slot,value] of Object.entries(members))entries.push({slot,path:value.filename,byteSize:value.blob.size,sha256:await globalThis.closedLoopHash.sha256Bytes(value.blob)});
    member={filename:'capability-manifest.json',blob:new Blob([JSON.stringify({schema:'closed-loop-mobile-transport-probe/1',challenge:acceptanceSession.target.challenge,members:entries})+'\n'],{type:'application/json'})};
  }
  if(!member)throw new Error('Unknown mobile capability file.');
  downloadBlob(member.blob,member.filename);await recordMobileExport('CAPABILITY_'+role,member.blob,member.filename);announce('Capability file prepared. Select the exported copy in its named file control.');
}
async function selectMobileProbeMember(role,files){
  if(!mobileSessionCurrent()||acceptanceSession.probe?.result==='PASS')throw new Error('No unfinished pinned capability probe is selected.');
  const file=files[0],sha256=await globalThis.closedLoopHash.sha256Bytes(file),expected=safe(acceptanceSession.exports).find(x=>x.kind==='CAPABILITY_'+role&&x.filename===file.name&&x.sha256===sha256&&x.byteSize===file.size);
  if(!expected)throw new Error('Capability file does not match the named exported member and exact bytes.');
  if(role==='RESPONSE'&&JSON.parse(await file.text()).challenge!==acceptanceSession.target.challenge)throw new Error('Response-file capability challenge differs.');
  acceptanceSession.capabilityCopies={...(acceptanceSession.capabilityCopies||{}),[role]:{...expected,selectedFilename:file.name,verifiedAt:new Date().toISOString(),evidenceBasis:'APPLICATION_OBSERVATION'}};await saveAcceptanceSession();announce('Selected capability member verified. Continue with the remaining files and a backup restore.');
}
async function mobileBackupSelection(file){
  if(!mobileSessionCurrent())return null;
  const sha256=await globalThis.closedLoopHash.sha256Bytes(file),exported=safe(acceptanceSession.exports).find(x=>x.kind==='BACKUP_EXPORTED'&&x.sha256===sha256&&x.byteSize===file.size);
  return exported?{...exported,selectedFilename:file.name,testProjectId:current.job.JOB_ID}:null;
}
async function recordMobileBackupRestore(selected){
  if(!selected||!mobileSessionCurrent()||selected.testProjectId!==current.job.JOB_ID)return;
  const verifiedImport=await projectStore.metaGet('lastVerifiedImport');
  if(verifiedImport?.jobId!==current.job.JOB_ID)throw new Error('Backup import receipt does not match the selected pinned test project.');
  const observation={...selected,restoredRevision:current.revision,packageSha256:verifiedImport.packageSha256,artifactCount:verifiedImport.artifactCount,verification:'SELECTED_EXPORTED_BYTES_IMPORTED_AND_VERIFIED'};
  if(acceptanceSession.probe?.result==='PASS'){
    await recordMobileOperation('BACKUP_EXPORTED',observation);await recordMobileOperation('BACKUP_RESTORED_FROM_EXPORTED_COPY',observation);
  }else{acceptanceSession.capabilityBackup=observation;await saveAcceptanceSession();}
}
async function runMobileCapabilityProbe(){
  try{
    const target=sessionBoundMobileAcceptanceTarget({allowUnpersisted:true});
    const assertSession=()=>{if(!mobileSessionCurrent()||globalThis.closedLoopHash.sha256Value(acceptanceSession.target)!==globalThis.closedLoopHash.sha256Value(target))throw new Error('The selected acceptance project or target changed. Resume its saved session before running the capability probe.');};
    if(!mobileSessionCurrent())throw new Error('Create the pinned test project before running its capability probe.');
    if(acceptanceSession.probe?.result==='PASS'){announce('The recorded capability probe is already complete. Continue the acceptance journey.');return;}
    await verifyMobileBuild(target);
    let persistenceRequestCompleted=false,persistent=null,storageError=null;
    try{if(typeof navigator.storage?.persist!=='function')throw new Error('Persistent-storage request is unavailable.');persistent=await navigator.storage.persist();persistenceRequestCompleted=true;}catch(error){storageError=String(error.message||error);}
    assertSession();
    const copies=acceptanceSession.capabilityCopies||{};
    const capabilities={FILE_EXPORT_OR_SHARE:Boolean(copies.RESPONSE),RESPONSE_FILE_SELECTION:Boolean(copies.RESPONSE),RETURNED_FILE_SLOT_SELECTION:Boolean(copies.RETURNED),PERSISTENT_STORAGE_REQUEST:persistenceRequestCompleted,LOGICAL_PACKAGE_EXPORT:Boolean(copies.MANIFEST&&copies.RESPONSE&&copies.RETURNED),BACKUP_EXPORT_AND_RESTORE:Boolean(acceptanceSession.capabilityBackup)};
    const missingCapabilities=Object.keys(capabilities).filter(key=>!capabilities[key]);
    if(!missingCapabilities.length&&safe(current.projectData?.rawResponses).length)throw new Error('The capability probe must finish before response ingestion begins. Use a new pinned test project for a new acceptance run.');
    const previousPreparation=acceptanceSession.preparation;
    if(!missingCapabilities.length){
      if(acceptanceSession.preparation)assertMobilePreparationBinding(target);
      else{
        if(!acceptanceSession.initialProjectPackage)throw new Error('The initial acceptance project package is unavailable. Create a new pinned test project before running acceptance.');
        const storageObservations=await mobileStorageObservations(persistent,storageError);
        assertSession();
        acceptanceSession.preparation={schema:'closed-loop-mobile-acceptance-preparation/1',preparationId:target.preparationId,targetId:target.mobileAcceptanceTargetId,...Object.fromEntries(['challenge','sourceCommit','deploymentManifestDigest','origin','basePath','testProjectId','procedureVersion','buildIdentity'].map(key=>[key,target[key]])),recordedAt:new Date().toISOString(),evidenceBasis:'APPLICATION_OBSERVATION',initialProjectPackage:clone(acceptanceSession.initialProjectPackage),storageObservations};
      }
    }
    const previousProbe=acceptanceSession.probe;
    acceptanceSession.probe={probeId:`MOBILE-PROBE-${crypto.randomUUID()}`,result:missingCapabilities.length?'BLOCKED':'PASS',capabilities,missingCapabilities,persistent,storageError,evidenceBasis:'APPLICATION_OBSERVATION',observations:{selectedMembers:copies,backupRestore:acceptanceSession.capabilityBackup||null,persistenceRequest:{completed:persistenceRequestCompleted,persistent,storageError}},recordedAt:new Date().toISOString(),challenge:target.challenge,targetId:target.mobileAcceptanceTargetId,...Object.fromEntries(['sourceCommit','deploymentManifestDigest','origin','basePath','testProjectId','procedureVersion','viewport','deviceModel','iosVersion','safariVersion','safariUserAgent'].map(key=>[key,target[key]]))};
    const savingSession=acceptanceSession;
    try{await saveAcceptanceSession();}catch(error){if(acceptanceSession?.target===savingSession.target){acceptanceSession.probe=previousProbe;if(previousPreparation)acceptanceSession.preparation=previousPreparation;else delete acceptanceSession.preparation;}throw error;}
    render();announce(missingCapabilities.length?`Mobile capability evidence still required: ${missingCapabilities.join(', ')}`:'Mobile capability operations and initial preparation saved.');
  }catch(error){reportActionFailure(error);}
}
function currentMobileAcceptanceReceipts(target){
  const observations=safe(acceptanceSession?.observations).filter(r=>r.challenge===target.challenge&&r.targetId===target.mobileAcceptanceTargetId&&r.testProjectId===current.job.JOB_ID&&r.buildIdentity===RUNTIME_BUILD_ID&&r.evidenceBasis==='APPLICATION_OBSERVATION'&&r.observation&&Object.keys(r.observation).length);
  observations.sort((a,b)=>String(a.recordedAt||'').localeCompare(String(b.recordedAt||''))||String(a.receiptId||'').localeCompare(String(b.receiptId||'')));
  // A failed required physical-acceptance operation invalidates this target's
  // result. Device clock order cannot turn its retained failure into a PASS.
  return mobileReceiptKinds.map(kind=>{const rows=observations.filter(r=>r.kind===kind);return rows.filter(r=>r.result!=='PASS').at(-1)||rows.at(-1);}).filter(Boolean);
}
function mobileRuntimeFindings(){
  let runtimeExceptions=observedRuntimeExceptions,unhandledRejections=observedUnhandledRejections;
  for(const [id,counts]of Object.entries(acceptanceSession?.runtimeCountsByTab||{}))if(id===TAB_INSTANCE_ID){runtimeExceptions=Math.max(runtimeExceptions,counts.errors);unhandledRejections=Math.max(unhandledRejections,counts.rejections);}else{runtimeExceptions+=counts.errors;unhandledRejections+=counts.rejections;}
  return {runtimeExceptions,unhandledRejections};
}
async function recordMobileAcceptanceReceipt(){
  try{
    const target=sessionBoundMobileAcceptanceTarget({requireProbe:true});
    await saveAcceptanceSession();
    const savedTarget=sessionBoundMobileAcceptanceTarget({requireProbe:true});
    if(globalThis.closedLoopHash.sha256Value(savedTarget)!==globalThis.closedLoopHash.sha256Value(target))throw new Error('The selected acceptance target changed. Resume its saved session before capturing receipts.');
    acceptanceSession.receipts=currentMobileAcceptanceReceipts(target);
    await saveAcceptanceSession();render();const currentReceipts=currentMobileAcceptanceReceipts(target),missing=mobileReceiptKinds.filter(kind=>!currentReceipts.some(r=>r.kind===kind&&r.result==='PASS'));
    announce(missing.length?`Acceptance operations still required: ${missing.join(', ')}`:'All required executed-operation receipts captured.');
  }catch(error){reportActionFailure(error);}
}
function measureMobileAcceptance(){
  const visible=node=>Boolean(node.getClientRects().length)&&getComputedStyle(node).visibility!=='hidden',minimum=(selector,measure)=>{const values=[...document.querySelectorAll(selector)].filter(visible).map(measure).filter(Number.isFinite);return values.length?Math.min(...values):null;};
  return {...mobileRuntimeFindings(),horizontalOverflowPx:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),minimumPrimaryTextPx:minimum('button,input:not([type=hidden]),select,textarea,p.section-intro',node=>Number.parseFloat(getComputedStyle(node).fontSize)),minimumSecondaryTextPx:minimum('.help,.record-key,.micro',node=>Number.parseFloat(getComputedStyle(node).fontSize)),minimumTouchTargetPx:minimum('button,[role=button],input:not([type=hidden]),select,textarea,summary',node=>Math.min(node.getBoundingClientRect().width,node.getBoundingClientRect().height)),recordedAt:new Date().toISOString()};
}

async function recordMobileAcceptanceMeasurements(){try{
  const target=sessionBoundMobileAcceptanceTarget({requireProbe:true}),measurements=measureMobileAcceptance(),panel=$('#mobile-acceptance-panel'),live=$('#app-live-status');
  panel?.setAttribute('tabindex','-1');panel?.focus();const focused=document.activeElement===panel;
  announce('Application measurements captured.');
  const liveAnnounced=Boolean(live&&live.textContent==='Application measurements captured.'&&(live.getAttribute('aria-live')||live.getAttribute('role')==='status'));
  acceptanceSession.measurements={...measurements,challenge:target.challenge,targetId:target.mobileAcceptanceTargetId};await saveAcceptanceSession();
  const runtimeFindings=mobileRuntimeFindings(),runtimePass=runtimeFindings.runtimeExceptions===0&&runtimeFindings.unhandledRejections===0;
  await recordMobileOperation('RUNTIME_EXCEPTION_CHECK_COMPLETED',{...runtimeFindings,observedTabs:Object.keys(acceptanceSession.runtimeCountsByTab)},{result:runtimePass?'PASS':'FAIL'});
  const accessibilityPass=schema.uiAcceptanceMeasurementIssues(measurements).length===0&&focused&&liveAnnounced;
  await recordMobileOperation('ACCESSIBILITY_AND_OVERFLOW_VERIFIED',{...measurements,view:current.activeView,stage:current.activeStage,focusTarget:panel?.id||null,liveRegion:live?.id||null,liveAnnouncement:live?.textContent||'',focused,liveAnnounced},{result:accessibilityPass?'PASS':'FAIL'});
  announce(runtimePass&&accessibilityPass?'Observed measurements saved.':'Failed observed measurements saved. Physical acceptance remains blocked for this target.');
}catch(error){reportActionFailure(error);}}

function prepareMobileActorEvidence(){
  const target=sessionBoundMobileAcceptanceTarget(),assertion=$('#mobile-physical-device-assertion'),references=$('#mobile-evidence-references');
  if(!assertion||!references)throw new Error('The performer evidence control is unavailable.');
  // Only the performer's own tick and typed references enter the statement.
  return {...Object.fromEntries(['challenge','performer','identityAssurance','iosVersion','iosBuild','safariUserAgent','deviceModel','safariVersion','webkitBuild'].map(field=>[field,target[field]])),physicalDeviceAssertion:assertion.checked===true,evidenceBasis:'HUMAN_OBSERVATION',screenshotOrRecordingReferences:String(references.value||'').split('\n').map(line=>line.trim()).filter(Boolean)};
}
async function exportMobileAcceptanceEvidence(){
  try{
    const target=sessionBoundMobileAcceptanceTarget({requireProbe:true}),actorEvidence=prepareMobileActorEvidence();
    await saveAcceptanceSession();
    const currentTarget=sessionBoundMobileAcceptanceTarget({requireProbe:true});
    if(globalThis.closedLoopHash.sha256Value(currentTarget)!==globalThis.closedLoopHash.sha256Value(target))throw new Error('The mobile acceptance target changed during export. Resume the saved target.');
    const probe=acceptanceSession.probe,receipts=currentMobileAcceptanceReceipts(target),measurements=acceptanceSession.measurements,runtimeFindings=mobileRuntimeFindings();
    if(acceptanceSession.receiptPersistenceError)throw new Error('Acceptance receipt persistence failed; repeat the affected observations before export.');
    if(!actorEvidence?.challenge||!probe)throw new Error('Run MOBILE_CAPABILITY_PROBE and provide actor evidence before export.');
    if(!mobileReceiptKinds.every(kind=>receipts.some(receipt=>receipt.kind===kind&&receipt.result==='PASS')))throw new Error('Record every required application-observable mobile operation before export.');
    if(actorEvidence.challenge!==target.challenge)throw new Error('Actor evidence challenge does not match the pinned target.');
    if(actorEvidence.physicalDeviceAssertion!==true)throw Object.assign(new Error('The physical performer must supply the actual device observation.'),{control:'#mobile-physical-device-assertion'});
    if(actorEvidence.evidenceBasis!=='HUMAN_OBSERVATION')throw new Error('The supported physical-device evidence basis is HUMAN_OBSERVATION by the pinned performer.');
    if(!Array.isArray(actorEvidence.screenshotOrRecordingReferences)||!actorEvidence.screenshotOrRecordingReferences.length||actorEvidence.screenshotOrRecordingReferences.some(value=>typeof value!=='string'||!value.trim()))throw Object.assign(new Error('Supply screenshotOrRecordingReferences as a nonempty array of actual screenshot or recording references.'),{control:'#mobile-evidence-references'});
    for(const field of ['performer','identityAssurance','iosVersion','iosBuild','safariUserAgent','deviceModel','safariVersion','webkitBuild'])if(actorEvidence[field]!==target[field])throw new Error(`Actor evidence ${field} does not match the frozen target. Obtain a new target if a pinned fact changed.`);
    if(probe.result!=='PASS')throw new Error('The application-recorded MOBILE_CAPABILITY_PROBE must be PASS.');
    if(!measurements||measurements.challenge!==target.challenge)throw new Error('Record current application-observable measurements before export.');
    const preparation=assertMobilePreparationBinding(target),acceptanceModeReceipt={receiptId:globalThis.crypto?.randomUUID?.()||`MOBILE-RECEIPT-${Date.now()}`,kind:'MOBILE_ACCEPTANCE_EXPORT_PREPARED',challenge:target.challenge,targetId:target.mobileAcceptanceTargetId,recordedAt:new Date().toISOString()};
    const evidence={...actorEvidence,buildIdentity:RUNTIME_BUILD_ID,mobileAcceptanceTargetId:target.mobileAcceptanceTargetId,sourceCommit:target.sourceCommit,deploymentManifestDigest:target.deploymentManifestDigest,origin:target.origin,basePath:target.basePath,testProjectId:target.testProjectId,procedureVersion:target.procedureVersion,viewport:target.viewport,preparation:clone(preparation),mobileCapabilityProbe:probe,operationReceipts:receipts,runtimeFindings,measurements:{horizontalOverflowPx:measurements.horizontalOverflowPx,minimumPrimaryTextPx:measurements.minimumPrimaryTextPx,minimumSecondaryTextPx:measurements.minimumSecondaryTextPx,minimumTouchTargetPx:measurements.minimumTouchTargetPx},exportedProjectDigest:receipts.find(x=>x.kind==='BACKUP_RESTORED_FROM_EXPORTED_COPY')?.observation.sha256||null,acceptanceModeReceipt};
    acceptanceSession={...acceptanceSession,exportReceipt:acceptanceModeReceipt,evidenceId:acceptanceSession.evidenceId||`MOBILE-ACCEPTANCE-${globalThis.crypto?.randomUUID?.()||Date.now()}`};
    await saveAcceptanceSession();evidence.runtimeFindings=mobileRuntimeFindings();evidence.operationReceipts=currentMobileAcceptanceReceipts(target);evidence.mobileAcceptanceEvidenceId=acceptanceSession.evidenceId;
    if(!mobileReceiptKinds.every(kind=>evidence.operationReceipts.some(receipt=>receipt.kind===kind&&receipt.result==='PASS')))throw new Error('A required acceptance operation has missing or failed evidence in the saved session. Preserve the failure record and obtain a new target for a new acceptance run.');
    downloadJsonFile('mobile-acceptance-evidence.json',evidence);announce(evidence.runtimeFindings.runtimeExceptions||evidence.runtimeFindings.unhandledRejections?'Mobile evidence exported with recorded runtime failures. Physical acceptance remains blocked.':'mobile-acceptance-evidence.json ready for CI submission');
  }catch(error){announce('mobile evidence export blocked');reportActionFailure(error);}
}
function setPromptExpanded(expanded){
 const prompt=$('#generated-prompt'),toggle=$('#toggle-prompt'),collapse=$('#collapse-prompt');if(!prompt||!toggle)return;
 const sequence=++focusPlacementSequence;
 prompt.classList.toggle('expanded',expanded);toggle.textContent=expanded?'Collapse preview':'Expand preview';toggle.setAttribute('aria-expanded',String(expanded));
 if(collapse)collapse.hidden=!expanded;
 if(!expanded)requestAnimationFrame(()=>{if(sequence!==focusPlacementSequence)return;prompt.parentElement?.querySelector('.prompt-toolbar')?.scrollIntoView({block:'end',inline:'nearest',behavior:'instant'});focusAfterAction(toggle,{reason:'RETURN'});});
}
function wire(){bindAction('#send-gpt',()=>requestGptReview(),'Preparing GPT review');wireExternalCapabilityEvidence();paintPendingBackupImport();bindAction('#accept-replacement',confirmReplacement,'Accepting replacement');bindAction('#keep-current-progress',keepCurrentProgress,'Keeping current progress');document.querySelectorAll('[data-mobile-probe-export]').forEach(b=>bindAction(b,()=>exportMobileProbeMember(b.dataset.mobileProbeExport),'Exporting capability file'));document.querySelectorAll('[data-mobile-probe-file]').forEach(input=>bindFileAction(input,files=>selectMobileProbeMember(input.dataset.mobileProbeFile,files),'Verifying selected capability file'));bindAction('#next-export-prompt-file',()=>{if($('#next-export-prompt-file').dataset.operation!==selectedOperation(current.activeStage))throw new Error('The selected operation changed. Export its current stage files again.');return exportStageFiles();});document.querySelectorAll('[data-returned-slot]').forEach(input=>bindFileAction(input,files=>selectReturnedSlotFile(input.dataset.returnedSlot,files[0]),'Storing and checking returned file'));bindAction('#validate-returned-files',validateReturnedResponse);const projectActionsToggle=$('#project-actions-toggle');if(projectActionsToggle){const menu=projectActionsToggle.closest('details');projectActionsToggle.onclick=event=>{event.preventDefault();setProjectActionsOpen(!Boolean(menu?.open));};if(menu)menu.ontoggle=()=>projectActionsToggle.setAttribute('aria-expanded',String(Boolean(menu.open)));}if($('#next-freeze-candidate'))$('#next-freeze-candidate').onclick=()=>$('#freeze-candidate')?.click();bindAction('#calculate-stage18-convergence',async()=>{try{const next=clone(current);engine.recordConvergence(next);await persistReplacement(next);announce('convergence calculated');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindAction('#calculate-stage19-confirmation',async()=>{try{const next=clone(current);engine.recordUnchangedConfirmation(next);await persistReplacement(next);announce('unchanged confirmation calculated');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindAction('#next-reserve-run-batch',()=>reserveRunBatch());if($('#next-begin-unchanged-confirmation'))$('#next-begin-unchanged-confirmation').onclick=()=>$('#begin-unchanged-confirmation')?.click();if($('#next-freeze-baseline'))$('#next-freeze-baseline').onclick=()=>$('#freeze-baseline')?.click();bindAction('#freeze-delivery-candidate',freezeDeliveryCandidate);if($('#next-register-production-context'))$('#next-register-production-context').onclick=()=>{const input=$('#fresh-context-id');const box=input?.closest('details');if(box)box.open=true;input?.scrollIntoView({behavior:'smooth',block:'center'});input?.focus();};if($('#next-reserve-product-execution'))$('#next-reserve-product-execution').onclick=()=>$('#reserve-product-execution')?.click();document.querySelectorAll('[data-view]').forEach(b=>bindAction(b,()=>navigateWithinVersion({activeView:b.dataset.view}),'Opening view',{lookOnly:true}));document.querySelectorAll('[data-stage]').forEach(b=>bindAction(b,()=>navigateWithinVersion({activeStage:Number(b.dataset.stage),activeView:'Workflow'}),'Opening stage',{lookOnly:true}));if($('#stage-picker'))$('#stage-picker').onchange=e=>{const activeStage=Number(e.target.value);e.target.value=String(current.activeStage);return runOperatorAction('Opening stage',()=>navigateWithinVersion({activeStage,activeView:'Workflow'}),{lookOnly:true});};if($('#operation-picker'))$('#operation-picker').onchange=e=>{const value=e.target.value;return runOperatorAction('Opening operation',async()=>{await captureCurrentView();operationSelection[current.activeStage]=value;replacementReview=null;handoffNavigationSequence++;handoffReview=null;writeBrowserEntry(historyState.activeId,{...captureView(),drafts:{},scrollX:0,scrollY:0});render();window.scrollTo(0,0);});};if($('#run-slot-picker'))$('#run-slot-picker').onchange=e=>{const value=e.target.value;return runOperatorAction('Opening run',async()=>{await captureCurrentView();runSelection[current.activeStage]=value;replacementReview=null;handoffNavigationSequence++;handoffReview=null;writeBrowserEntry(historyState.activeId,{...captureView(),drafts:{},scrollX:0,scrollY:0});render();window.scrollTo(0,0);});};bindAction('#save-job',saveJob);if($('#delete-project-confirmation'))$('#delete-project-confirmation').oninput=syncDeleteProjectControl;bindAction('#delete-project',deleteCurrentProject);syncDeleteProjectControl();bindAction('#rename-project',renameCurrentProject);bindAction('#duplicate-project',duplicateCurrentProject);bindAction('#archive-project',archiveCurrentProject);bindAction('#backup-project',()=>downloadProjectPackage('backup').catch(error=>reportActionFailure(`Complete backup failed: ${error.message||error}`)),undefined,{lookOnly:true});bindAction('#verify-stored-files',verifyStoredFilesNow);bindAction('#run-native-tests',()=>{if(schema.deferredExecutionFamily(Number(current.activeStage),selectedOperation(Number(current.activeStage))))return runNativeDeferredTest();if(!schema.NATIVE_PRODUCT_RESULT_CONTRACTS[Number(current.activeStage)]){announce('native execution blocked for this stage');reportActionFailure('This stage has no registered application-native product operation.');return;}return runNativeProductTests(Number(current.activeStage));});bindAction('#calculate-stage27-release',async()=>{try{if(Number(current.activeStage)!==27)throw new Error('Release calculation belongs only to Stage 27.');const next=clone(current);engine.recordReleaseDetermination(next);await persistReplacement(next);announce('release determination calculated');render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}catch(error){announce('release calculation blocked');reportActionFailure(error);}});bindAction('#build-evidence-chains',async()=>{try{if(Number(current.activeStage)!==29)throw new Error('Evidence-chain construction is available only at Stage 29.');const next=clone(current);engine.calculateEvidenceChains(next);await persistReplacement(next);announce('evidence chains calculated');render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}catch(error){announce('evidence-chain construction blocked');reportActionFailure(error);}});bindAction('#export-pre-delivery-checkpoint',exportPreDeliveryCheckpoint,'Preparing and exporting pre-delivery backup');bindAction('#calculate-stage30-terminal',calculateStage30Terminal);bindAction('#start-mobile-acceptance-project',startMobileAcceptanceProject,'Creating pinned acceptance project');bindFileAction('#mobile-export-check',verifyMobileExportedFile,'Comparing exported file bytes');bindAction('#run-mobile-capability-probe',runMobileCapabilityProbe);bindAction('#record-mobile-acceptance-receipt',recordMobileAcceptanceReceipt);bindAction('#record-mobile-acceptance-measurements',recordMobileAcceptanceMeasurements);bindAction('#copy-mobile-device-facts',copyMobileDeviceFacts,'Copying device facts',{capture:startMobileDeviceFactsCopy});paintMobileDeviceFacts();if($('#mobile-acceptance-target-json'))$('#mobile-acceptance-target-json').oninput=paintMobileDeviceFacts;bindAction('#export-mobile-acceptance-evidence',exportMobileAcceptanceEvidence);bindAction('#export-authorized-artifacts',exportAuthorizedArtifacts);bindAction('#record-delivery-evidence',recordCurrentDeliveryEvidence);bindAction('#record-human-inspection',async()=>{try{const action=currentNextAction(),observation=$('#human-inspection-observation')?.value.trim()||'',evidenceDescription=$('#human-inspection-evidence')?.value.trim()||'';if(action.actionType!=='HUMAN_INSPECTION'||!action.testId)throw new Error('No current human-inspection test is selected.');if(!observation){announce('human inspection observation required');focusAfterAction($('#human-inspection-observation'));return;}const next=clone(current);engine.recordHumanInspectionEvidence(next,{testId:action.testId,observation,evidenceDescription,operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('human inspection observation recorded');render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}catch(error){announce('human inspection evidence rejected');reportActionFailure(error);}});bindAction('#capture-delivery-intent',async()=>{try{const action=currentNextAction();if(action.actionType!=='CAPTURE_DELIVERY_INTENT')throw new Error('No current delivery-intent capture action is available.');const candidate=engine.currentDeliveryCandidate(current),release=engine.recordsForCurrentScope(current,'releaseRecords').at(-1),identities=engine.recordsForCurrentScope(current,'artifactIdentities'),value={authorized:true,deliveryCandidateSetId:engine.recordId(candidate,'deliveryCandidateSets'),releaseId:engine.recordId(release,'releaseRecords'),artifactIds:identities.map(record=>String(engine.recordValue(record,'ARTIFACT_ID'))).sort(),authorizedFilenames:Object.fromEntries(identities.map(record=>[String(engine.recordValue(record,'ARTIFACT_ID')),String(engine.recordValue(record,'RELEASE_FILENAME'))])),recipientOrClass:$('#delivery-intent-recipient')?.value.trim()||'',destination:$('#delivery-intent-destination')?.value.trim()||'',transferPurpose:$('#delivery-intent-purpose')?.value.trim()||'',transferChannel:$('#delivery-intent-channel')?.value.trim()||'',disclosureClassification:$('#delivery-intent-disclosure')?.value.trim()||'',disclosureAuthorization:true,validityCondition:$('#delivery-intent-validity')?.value.trim()||'',permittedTransferCount:Number($('#delivery-intent-count')?.value||0)};const next=clone(current);engine.captureDeliveryIntent(next,{value,operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('delivery intent captured');render();requestAnimationFrame(()=>focusAfterAction($('#next-required-action')));}catch(error){announce('delivery intent rejected');reportActionFailure(error);}});bindAction('#download-execution-package',downloadExecutionPackage);document.querySelectorAll('[data-restore-project]').forEach(b=>bindAction(b,()=>restoreArchivedProject(b.dataset.restoreProject)));if($('#clear-response'))$('#clear-response').onclick=clearUnsavedResponse;bindAction('#discard-pending-attempt',discardCurrentAttempt);bindAction('#prepare-replacement-attempt',prepareReplacementAttempt);document.querySelectorAll('[data-jump-provenance]').forEach(b=>b.onclick=()=>{const node=$('#provenance-navigation');if(node?.tagName==='DETAILS')node.open=true;node?.scrollIntoView({behavior:'smooth',block:'start'});node?.focus();});document.querySelectorAll('[data-download-artifact]').forEach(b=>bindAction(b,()=>downloadCanonicalArtifact(b.dataset.downloadArtifact),'Verifying and retrieving artifact',{lookOnly:true}));document.querySelectorAll('[data-preview-artifact]').forEach(bindPreviewControl);bindAction('#save-human-stage',saveHumanStageFields);bindAction('#save-human-answers',saveHumanAnswers);bindAction('#confirm-stage-one',confirmStageOne);bindAction('#save-prompt',async()=>{try{await savePromptRecord(current.activeStage);announce('instruction saved');render();}catch(error){reportActionFailure(error);}});if($('#toggle-prompt'))$('#toggle-prompt').onclick=()=>setPromptExpanded(!$('#generated-prompt')?.classList.contains('expanded'));if($('#collapse-prompt'))$('#collapse-prompt').onclick=()=>setPromptExpanded(false);bindAction('#withdraw-stage-input',withdrawCurrentStageInput,'Saving current input correction');bindAction('#open-input-correction',()=>{const panel=$('#stage-input-correction');if(panel)panel.open=true;focusAfterAction($('#withdraw-input-artifact'),{reason:'CORRECTION'});});bindAction('#copy-prompt',copyAuthorizedPrompt);bindAction('#review-handoff',()=>promptExport(()=>{},'review'));bindAction('#authorize-handoff',()=>recordCurrentHandoffAuthorization(true),'Saving sharing authorization',{retainsView:true});bindAction('#revoke-handoff',()=>recordCurrentHandoffAuthorization(false),'Revoking sharing authorization',{retainsView:true});bindAction('#continue-handoff',()=>{if(!handoffReviewMatchesSelection())throw new Error('Review the current operation first.');return resumeHandoff(handoffReview.actionKey);});bindAction('#close-handoff-review',async()=>{handoffReview=null;await captureCurrentView();render();focusAfterAction($('#next-required-action'),{reason:'RETURN'});});bindFileAction('#response-json-file',files=>saveFileSelection('response',files),'Saving selected response file');bindAction('#process-response-file',async()=>prepareStageResponseFile((await readFileSelection('response'))[0]||responseFileSelection[current.activeStage]||$('#response-json-file')?.files?.[0]||null));if($('#stage-output'))$('#stage-output').oninput=()=>{const report=$('#validation-report');if(!report||!report.classList.contains('danger'))return;report.classList.remove('danger');report.classList.add('warn');releaseDetailChildren(report);report.innerHTML='<strong>Fallback replacement not evaluated.</strong><br>The diagnostic fallback text changed after the last rejection. Materialize and validate it to evaluate the replacement. The prior rejection remains preserved in the audit record.';announce('fallback replacement not evaluated');};bindAction('#materialize-response-fallback',prepareStageResponseFallback);bindAction('#accept-proposal',acceptPendingProposal);bindAction('#reject-proposal',()=>rejectPendingProposal(false));bindAction('#prepare-semantic-author-correction',async()=>{
 const revision=Number(current.revision||0),next=clone(current),reviewStage=current.activeStage;
 const created=globalThis.closedLoopPromptEngine.prepareSemanticAuthorCorrection(next,reviewStage,{owningTabInstance:TAB_INSTANCE_ID});
 next.activeStage=created.prompt.stage;await persistReplacement(next,{expectedProjectRevision:revision});selectStageContinuation(created.prompt);
 announce('Responsible stage replacement instruction saved. Accepted progress is preserved until you accept a validated replacement.');render();focusAfterAction($('#next-required-action'),{reason:'CORRECTION'});
});bindAction('#refine-accepted-response',async()=>{
 const reason=$('#accepted-refinement-reason')?.value.trim();if(!reason){reportActionFailure('Describe the required correction.');return;}
 const revision=Number(current.revision||0),next=clone(current),stage=current.activeStage,change=acceptedLaneChanges(stage).at(-1);if(!change)throw new Error('No accepted response matches this operation.');
 // Accepted run slots cannot be executed twice within the same iteration.
 if(change.operation==='EXECUTE_RUN')throw new Error('An accepted run belongs to its completed iteration. Use the defect and correction workflow to establish a new iteration.');
 engine.addHistory(next,'REPLACEMENT_REQUESTED',{stage,operation:selectedOperation(stage),scope:clone(change.scope||{}),rawResponseId:change.rawResponseId,promptId:change.promptId||null,reason});
 const created=globalThis.closedLoopPromptEngine.reserveAndBuildPromptRecord(next,stage,promptOptions(stage),{owningTabInstance:TAB_INSTANCE_ID});
 await persistReplacement(next,{expectedProjectRevision:revision});selectStageContinuation(created.prompt);announce('Replacement instruction saved. Accepted progress is preserved until you accept a validated replacement.');render();focusAfterAction($('#next-required-action'),{reason:'CORRECTION'});
});bindAction('#request-correction',()=>rejectPendingProposal(true));bindAction('#add-blocker',addBlocker);document.querySelectorAll('[data-resolve-blocker]').forEach(b=>bindAction(b,()=>resolveHumanBlocker(b.dataset.resolveBlocker)));document.querySelectorAll('[data-reopen-blocker]').forEach(b=>bindAction(b,()=>reopenHumanBlocker(b.dataset.reopenBlocker)));bindAction('#add-fresh-context',addFreshContext);bindAction('#reserve-run-batch',reserveRunBatch);bindAction('#freeze-candidate',async()=>{try{const next=clone(current);const artifactIds=selectedArtifactIds(),selectionDecision=engine.recordRegisteredHumanDecision(next,{stage:current.activeStage,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:globalThis.closedLoopHash.sha256Value([...artifactIds].sort()),value:[...artifactIds].sort(),operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});engine.freezeCandidate(next,{stage:current.activeStage,artifactIds,selectionDecisionId:engine.recordId(selectionDecision,'humanDecisions'),operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce(current.activeStage===19?'unchanged candidate verified':'candidate frozen');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindAction('#begin-unchanged-confirmation',async()=>{try{const next=clone(current),candidate=engine.records(next,'candidateFreezes').filter(r=>Number(r.stage)===17&&engine.isActiveRecord(r)).at(-1);if(!candidate)throw new Error('A current Stage 17 frozen candidate is required.');engine.beginUnchangedConfirmationIteration(next,{candidateId:engine.recordId(candidate,'candidateFreezes'),operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('unchanged confirmation iteration started');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindAction('#freeze-baseline',async()=>{try{const next=clone(current);const iteration=engine.records(next,'iterations').find(r=>engine.recordId(r,'iterations')===String(next.job.CURRENT_ITERATION||'')&&engine.isActiveRecord(r)),candidateId=iteration?String(engine.recordValue(iteration,'CANDIDATE_ID')||iteration.scope?.candidateId||''):'',authorizationDecision=engine.recordRegisteredHumanDecision(next,{stage:20,purpose:'BASELINE_AUTHORIZATION',targetFamily:'candidateFreezes',targetId:candidateId,value:'AUTHORIZED',operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});engine.freezeBaseline(next,{artifactIds:selectedArtifactIds(),authorizationDecisionId:engine.recordId(authorizationDecision,'humanDecisions'),operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('baseline frozen');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindAction('#reserve-product-execution',async()=>{try{const next=clone(current);engine.reserveProductExecution(next,{operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);announce('product execution reserved');render();focusAfterAction($('#next-required-action'));}catch(error){reportActionFailure(error);}});bindFileAction('#stage-files',registerStageFiles,'Storing and verifying selected files');bindFileAction('#stage-directory',registerStageFiles,'Storing and verifying selected files');bindAction('#calculate-release-state',async()=>{try{const next=clone(current);engine.recordReleaseDetermination(next);await persistReplacement(next);announce('release determination recalculated');render();}catch(error){reportActionFailure(error);}});const identityStage=schema.RECORD_SCHEMAS.artifactIdentities.stage;bindAction('#verify-stored-identity',async()=>{try{const {audited,delivery}=await storedCandidateSelections(),next=clone(current);next.release.auditedDraft=audited;next.release.releaseDraft=delivery;engine.verifyArtifactIdentity(next,audited,delivery);await persistReplacement(next);announce('artifact identity verified from stored bytes; human delivery authorization remains required');render();}catch(error){reportActionFailure(error);}});bindFileAction('#audited-files',files=>saveFileSelection('audited',files,identityStage),'Saving audited file selection');bindFileAction('#audited-directory',files=>saveFileSelection('audited',files,identityStage),'Saving audited folder selection');bindFileAction('#release-files',files=>saveFileSelection('delivery',files,identityStage),'Saving delivery file selection');bindFileAction('#release-directory',files=>saveFileSelection('delivery',files,identityStage),'Saving delivery folder selection');bindAction('#hash-audited',async()=>{try{const draft=await auditedSelections(await readFileSelection('audited',identityStage)),next=clone(current);next.release.auditedDraft=draft;next.release.releaseDraft=[];await persistReplacement(next);announce('audited selection verified');render();}catch(error){reportActionFailure(error);}});bindAction('#hash-release',async()=>{try{if(!current.release.auditedDraft.length)throw new Error('Verify the audited canonical selection before hashing delivery files.');const draft=await deliverySelections(await readFileSelection('delivery',identityStage),current.release.auditedDraft),next=clone(current);next.release.releaseDraft=draft;await persistReplacement(next);announce('delivery selection hashed');render();}catch(error){reportActionFailure(error);}});bindAction('#compare-release',async()=>{try{const next=clone(current);engine.verifyArtifactIdentity(next,next.release.auditedDraft,next.release.releaseDraft);await persistReplacement(next);announce('artifact identity verified; human delivery authorization remains required');render();}catch(error){reportActionFailure(error);}});}
function createUniqueJobId(){const base=new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,17);let suffix=0,id;do{id=`JOB-${base}${suffix?`-${String(suffix).padStart(2,'0')}`:''}`;suffix++;}while(projects.some(p=>p.job?.JOB_ID===id));return id;}
async function addNew(){const project=await withStorageActivity('Creating project',()=>projectStore.createProject()),activation=await prepareProjectActivation(project);installProjectActivation(activation);await finishProjectActivation(activation);announce('Project created');}
async function readApplicationResource(url,format='json',label='Reading application resource'){
  const controller=new AbortController();
  return globalThis.closedLoopHash.readWithDeadline((async()=>{
    const response=await fetch(url,{cache:'no-store',redirect:'error',signal:controller.signal});
    if(controller.signal.aborted)throw Object.assign(new Error('Application resource read was abandoned.'),{code:'IO_READ_TIMEOUT'});
    if(!response.ok)throw new Error(`${label}: HTTP ${response.status}`);
    const value=await response[format]();
    if(controller.signal.aborted)throw Object.assign(new Error('Application resource read was abandoned.'),{code:'IO_READ_TIMEOUT'});
    return value;
  })(),label,()=>controller.abort());
}
async function retainedProjectForBuild(){
  const buildIdentity=typeof RUNTIME_BUILD_ID==='string'?RUNTIME_BUILD_ID:'UNMANIFESTED_LOCAL_RUNTIME',cached=await projectStore.metaGet('retainedBundleIdentity'),stored=projects.find(project=>project.isRetainedTestProject);
  if(buildIdentity!=='UNMANIFESTED_LOCAL_RUNTIME'&&cached?.buildIdentity===buildIdentity&&stored?.job?.JOB_ID===cached.jobId&&stored.retainedSpecRevision===cached.retainedSpecRevision)return stored;
  const test=importSeed(await readApplicationResource(`TEST_PROJECT.json?retained=${Date.now()}`,'json','Loading the retained verification project'));
  await projectStore.metaPut('retainedBundleIdentity',{buildIdentity,jobId:test.job.JOB_ID,retainedSpecRevision:test.retainedSpecRevision||null});return test;
}
async function load(){core=globalThis.closedLoopCore;schema=globalThis.closedLoopWorkflowSchema;engine=globalThis.closedLoopWorkflowEngine;ingestion=globalThis.closedLoopResponseIngestion;projectStore=globalThis.closedLoopProjectStore;if(!core||!schema||!engine||!ingestion||!projectStore)throw new Error('Closed-loop runtime modules did not load.');await projectStore.ready;let sessionCheckpoints=null,sessionWriteRefused=false;try{sessionCheckpoints=await projectStore.beginHistorySession(APPLICATION_SESSION_ID);}catch(error){keepLookingWhenStoreFull(error,'Saving session history');sessionWriteRefused=true;}projectUi=await projectStore.metaGet('projectUi')||{};const savedSelectedProjectId=await projectStore.metaGet('selectedProject');projects=await projectStore.listProjectSummaries();let needsPersist=false,retainedSnapshot=null;if(!(await projectStore.metaGet('retainedProjectSuppressed')))try{let test=await retainedProjectForBuild(),i=projects.findIndex(p=>p.isRetainedTestProject||p.job.JOB_ID===test.job.JOB_ID);if(i>=0){const stored=projects[i];retainedSnapshot=stored;projects.splice(i,1);if(stored.retainedSpecRevision&&stored.retainedSpecRevision===test.retainedSpecRevision)test=stored;else needsPersist=true;}else needsPersist=true;projects.unshift(test);}catch(error){console.error('Bundled retained project could not load',error);}if(!projects.length){projects=[await projectStore.createProject()];needsPersist=false;}const startupUrl=new URL(location.href),linkedProjectId=!history.state?.closedLoopHistory&&!startupUrl.searchParams.get('version')?startupUrl.searchParams.get('project'):null,linkedProject=projects.find(p=>p.job?.JOB_ID===linkedProjectId);current=linkedProject||projects.find(p=>p.job?.JOB_ID===savedSelectedProjectId&&!projectIsArchived(p))||projects.find(p=>!projectIsArchived(p))||projects[0];current=await materializeProject(current,{startup:true});const initiallyActivatedProject=current;await loadAcceptanceSession({fromReload:true});if(needsPersist){const selectedId=current.job.JOB_ID;try{const retained=projects.find(project=>project.isRetainedTestProject);if(retained){const saved=await projectStore.writeProject(retained,{expectedProjectRevision:Number(retainedSnapshot?.revision||0),incrementRevision:Boolean(retainedSnapshot),createOnly:!retainedSnapshot});projects=projects.map(project=>project===retained?saved:project);}else if(projects.length===1){const only=projects[0],saved=await projectStore.writeProject(only,{expectedProjectRevision:0,incrementRevision:false,createOnly:true});projects=[saved];}}catch(error){console.error('Startup support-project persistence failed; continuing without rewriting user projects.',error);if(['STALE_PROJECT_REVISION','PROJECT_ALREADY_EXISTS'].includes(error?.code)){const retained=projects.find(project=>project.isRetainedTestProject),latest=await projectStore.readProject(retained?.job.JOB_ID||selectedId);if(latest)projects=projects.map(project=>project.job.JOB_ID===latest.job.JOB_ID?latest:project);}}current=projects.find(project=>project.job?.JOB_ID===selectedId)||projects.find(project=>!projectIsArchived(project))||projects[0];if(current)try{await projectStore.metaPut('selectedProject',current.job.JOB_ID);}catch(error){console.error('Selected-project metadata could not be persisted during startup.',error);}}if(current!==initiallyActivatedProject)current=await materializeProject(current,{startup:true});unloadInactiveProjects();await refreshProjectStorage();await initializeHistoryNavigation(sessionCheckpoints,sessionWriteRefused);void refreshStorageHealth();}

$('#project-picker').onchange=e=>{const selected=projects[Number(e.target.value)];return runOperatorAction('Opening project',()=>selectProject(selected));};bindAction('#new-project',addNew,'Creating project');bindAction('#export-project',()=>downloadProjectPackage('export'),'Exporting complete project',{lookOnly:true});bindAction('#header-backup-project',()=>downloadProjectPackage('backup'),'Creating complete backup',{lookOnly:true});$('#import-project').onclick=()=>$('#import-file').click();bindFileAction('#import-file',async files=>{const file=files[0],mobileSelected=await mobileBackupSelection(file);await importProjectPackageFile(file,{mobileSelected});},'Importing and verifying project package');
bindAction('#resume-backup-import',resumePendingBackupImport,'Restoring selected backup');
bindAction('#backup-password-continue',()=>{const action=pendingBackupAction;pendingBackupAction=null;const button=$('#backup-password-continue');if(button)button.hidden=true;return action?.();},'Unlocking backup',{lookOnly:true});

globalThis.closedLoopAppReady=false;globalThis.closedLoopAppError=null;
globalThis.closedLoopStartupGuard?.runtimeLoaded();
let startupPromise=null,startupTerminal=false,startupCoreTimer=null;
function failClosedLoopStartup(error,startedAt){
  if(startupTerminal)return;
  startupTerminal=true;clearTimeout(startupCoreTimer);
  recordOperationLatency('startup','Loading project',startedAt,'FAILED');
  globalThis.closedLoopAppError=String(error?.stack||error);console.error(error);
  const app=$('#app');app?.removeAttribute('aria-busy');app?.setAttribute('inert','');
  const operation=$('#app-operation-status');if(operation)operation.hidden=true;
  if(globalThis.closedLoopStartupGuard)globalThis.closedLoopStartupGuard.fail(error);
  else{const startup=$('#app-startup-status');if(startup){startup.hidden=false;startup.classList.add('danger');startup.innerHTML=`<strong>Startup failed.</strong><span>${esc(error?.message||error)}. Reload to check the saved project and available recovery history.</span>`;}announce('Startup failed. Reload to recover the saved project.');}
}
const startClosedLoopApp=()=>{
  if(startupPromise)return startupPromise;
  if(startupTerminal||globalThis.closedLoopStartupGuard?.expired)return Promise.resolve(false);
  clearTimeout(startupCoreTimer);
  const startedAt=operationClock(),startup=$('#app-startup-status'),app=$('#app');
  // Secure contexts (54 S7): an insecure page still starts, with a plain notice beside the work.
  if(globalThis.isSecureContext===false){const insecure=$('#insecure-context-notice');if(insecure)insecure.hidden=false;}
  if(startup)startup.hidden=false;app?.setAttribute('aria-busy','true');app?.setAttribute('inert','');
  startupPromise=(async()=>{
    try{await load();if(startupTerminal)return false;startupTerminal=true;globalThis.closedLoopAppReady=true;recordOperationLatency('startup','Loading project',startedAt,'COMPLETED');globalThis.closedLoopStartupGuard?.complete();if(startup)startup.hidden=true;app?.removeAttribute('inert');app?.removeAttribute('aria-busy');return true;}
    catch(error){failClosedLoopStartup(error,startedAt);return false;}
  })();
  return startupPromise;
};
if(globalThis.closedLoopCore)void startClosedLoopApp();
else{const startedAt=operationClock();startupCoreTimer=setTimeout(()=>failClosedLoopStartup(Object.assign(new Error('Required application modules did not become available. Check the connection, then reload.'),{code:'STARTUP_MODULE_TIMEOUT'}),startedAt),30000);addEventListener('closed-loop-core-ready',()=>{void startClosedLoopApp();},{once:true});}
// Long-section navigation belongs to the UI layer. It is frame-coalesced and samples only viewport-intersecting sections to avoid synchronous whole-document layout scans on mobile.
if(typeof document!=='undefined'){
  const jumpId='prompt-bottom-jump';
  function promptBottomJump(){
    let button=document.getElementById(jumpId);
    if(button)return button;
    button=document.createElement('button');
    button.id=jumpId;
    button.type='button';
    button.textContent='↓';
    button.setAttribute('aria-label','Scroll to bottom of expanded message');
    button.title='Scroll to bottom of expanded message';
    Object.assign(button.style,{position:'fixed',right:'max(6px, env(safe-area-inset-right))',bottom:'calc(12px + env(safe-area-inset-bottom))',zIndex:'40',width:'44px',height:'44px',minWidth:'44px',minHeight:'44px',padding:'0',border:'1px solid #164f45',borderRadius:'999px',background:'#164f45',color:'#fff',font:'800 22px/1 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',boxShadow:'0 4px 14px rgba(21,24,23,.16)',cursor:'pointer',display:'grid',placeItems:'center',touchAction:'manipulation'});
    button.hidden=true;
    button.addEventListener('click',()=>{
      const prompt=document.getElementById('generated-prompt');
      if(!prompt?.classList.contains('expanded'))return;
      prompt.scrollTo({top:prompt.scrollHeight,behavior:'smooth'});
      const toolbar=prompt.parentElement?.querySelector('.prompt-toolbar');
      toolbar?.scrollIntoView({behavior:'smooth',block:'end'});
    });
    document.body.append(button);
    return button;
  }
  function syncPromptBottomJump(){syncMatchedScrollJumps();}
  document.addEventListener('click',()=>queueMicrotask(syncPromptBottomJump));
  document.addEventListener('change',()=>queueMicrotask(syncPromptBottomJump));


  function matchedScrollJump(id,text,ariaLabel,bottomOffset,handler){
    let button=document.getElementById(id);
    if(button)return button;
    button=document.createElement('button');
    button.id=id;
    button.type='button';
    button.textContent=text;
    button.setAttribute('aria-label',ariaLabel);
    button.title=ariaLabel;
    button.style.cssText=promptBottomJump().style.cssText;
    button.style.bottom=`calc(${bottomOffset}px + env(safe-area-inset-bottom))`;
    button.hidden=true;
    button.addEventListener('click',handler);
    document.body.append(button);
    return button;
  }
  function scrollToMatchedTarget(target,block){
    if(!target)return;
    target.scrollIntoView({behavior:'smooth',block,inline:'nearest'});
    requestAnimationFrame(()=>(target.querySelector?.('button:not([hidden])')||target).focus?.({preventScroll:true}));
  }
  const promptTopJump=matchedScrollJump('prompt-top-jump','↑','Scroll to top of expanded message',62,()=>{document.getElementById('generated-prompt')?.scrollTo({top:0,behavior:'smooth'});scrollToMatchedTarget(document.querySelector('#prompt-heading .prompt-heading-row'),'start');});
  const reviewTopJump=matchedScrollJump('review-top-jump','↑','Scroll to top of proposal review',62,()=>scrollToMatchedTarget(document.getElementById('proposal-heading'),'start'));
  const reviewBottomJump=matchedScrollJump('review-bottom-jump','↓','Scroll to bottom of proposal review',12,()=>scrollToMatchedTarget(document.getElementById('proposal-actions'),'end'));
  let activeLongSection=null;
  function sectionSummary(section){
    const first=section?.firstElementChild;
    return first?.tagName==='SUMMARY'?first:section?.querySelector('summary');
  }
  function sectionDepth(section){
    let depth=0,node=section;
    while(node?.parentElement){depth++;node=node.parentElement;}
    return depth;
  }
  function scrollJumpBounds(rect){
    if(!rect||rect.height<=innerHeight)return {active:false,top:false,bottom:false};
    const visible=Math.max(0,Math.min(rect.bottom,innerHeight)-Math.max(rect.top,0));
    const minimumVisible=Math.min(320,Math.max(180,innerHeight*.38));
    if(visible<minimumVisible)return {active:false,top:false,bottom:false};
    const edgeInset=Math.min(112,Math.max(72,innerHeight*.1));
    return {active:true,top:rect.top<-edgeInset,bottom:rect.bottom>innerHeight+edgeInset};
  }
  function scrollTargetBounds(target){
    const rect=target?.getBoundingClientRect();
    if(!rect)return {active:false,top:false,bottom:false};
    if(target.scrollHeight<=target.clientHeight+1)return scrollJumpBounds(rect);
    const visible=Math.max(0,Math.min(rect.bottom,innerHeight)-Math.max(rect.top,0)),edgeInset=Math.min(112,Math.max(72,innerHeight*.1));
    return {active:visible>=Math.min(320,Math.max(180,innerHeight*.38)),top:target.scrollTop>1||rect.top<-edgeInset,bottom:target.scrollTop+target.clientHeight<target.scrollHeight-1||rect.bottom>innerHeight+edgeInset};
  }
  function sectionScroller(section){const text=section?.querySelector(':scope > .record-body > .record-rows > .data-text-page');return text&&text.scrollHeight>text.clientHeight+1?text:null;}
  function visibleLongSection(){
    const x=Math.max(1,Math.min(innerWidth-1,innerWidth/2)),ys=[Math.max(1,innerHeight*.25),Math.max(1,innerHeight*.5),Math.max(1,innerHeight*.75)];
    const seen=new Set(),candidates=[];
    for(const y of ys){
      let section=document.elementFromPoint(x,y)?.closest?.('details.record-card[open]')||null;
      while(section){
        if(!seen.has(section)){const scroller=sectionScroller(section),rect=section.getBoundingClientRect();if((scroller||!section.closest('#proposal-heading'))&&scrollTargetBounds(scroller||section).active)candidates.push({section,rect,depth:sectionDepth(section)});seen.add(section);}
        section=section.parentElement?.closest?.('details.record-card[open]')||null;
      }
    }
    candidates.sort((a,b)=>b.depth-a.depth||Math.abs(a.rect.top)-Math.abs(b.rect.top));
    return candidates[0]?.section||null;
  }
  function scrollLongSection(bottom){const text=sectionScroller(activeLongSection);if(text)text.scrollTo({top:bottom?text.scrollHeight:0,behavior:'smooth'});scrollToMatchedTarget(bottom?activeLongSection:sectionSummary(activeLongSection)||activeLongSection,bottom?'end':'start');}
  const sectionTopJump=matchedScrollJump('section-top-jump','↑','Scroll to top of long section',62,()=>scrollLongSection(false));
  const sectionBottomJump=matchedScrollJump('section-bottom-jump','↓','Scroll to bottom of long section',12,()=>scrollLongSection(true));
  function syncMatchedScrollJumps(){
    const prompt=document.getElementById('generated-prompt');
    const promptBounds=scrollTargetBounds(prompt);
    activeLongSection=visibleLongSection();
    const textActive=Boolean(sectionScroller(activeLongSection));
    const review=document.getElementById('proposal-heading');
    const reviewRect=review?.getBoundingClientRect();
    const reviewBounds=scrollJumpBounds(reviewRect);
    const longReview=Boolean(review&&review.querySelector('details.record-card[open]')&&reviewRect?.height>innerHeight);
    const reviewActive=Boolean(longReview&&reviewBounds.active&&!textActive);
    const reviewPast=Boolean(longReview&&reviewRect&&reviewRect.bottom<=0);
    const promptActive=Boolean(prompt?.classList.contains('expanded')&&promptBounds.active&&!reviewActive&&!reviewPast&&!textActive);
    if(reviewActive||promptActive)activeLongSection=null;
    const sectionBounds=scrollTargetBounds(sectionScroller(activeLongSection)||activeLongSection);
    const sectionActive=Boolean(activeLongSection&&sectionBounds.active);
    promptBottomJump().hidden=!(promptActive&&promptBounds.bottom);
    promptTopJump.hidden=!(promptActive&&promptBounds.top);
    reviewTopJump.hidden=!(reviewActive&&reviewBounds.top);
    reviewBottomJump.hidden=!(reviewActive&&reviewBounds.bottom);
    sectionTopJump.hidden=!(sectionActive&&sectionBounds.top);
    sectionBottomJump.hidden=!(sectionActive&&sectionBounds.bottom);
    if(sectionActive){
      const name=String(sectionSummary(activeLongSection)?.textContent||'section').replace(/\s+/g,' ').trim()||'section';
      sectionTopJump.setAttribute('aria-label','Scroll to top of '+name);
      sectionBottomJump.setAttribute('aria-label','Scroll to bottom of '+name);
      sectionTopJump.title='Scroll to top of '+name;
      sectionBottomJump.title='Scroll to bottom of '+name;
    }
  }
  let syncFrame=0;
function scheduleMatchedScrollJumps(){if(syncFrame)return;syncFrame=requestAnimationFrame(()=>{syncFrame=0;syncMatchedScrollJumps();});}
document.addEventListener('click',scheduleMatchedScrollJumps);
document.addEventListener('change',scheduleMatchedScrollJumps);
document.addEventListener('toggle',scheduleMatchedScrollJumps,true);
document.addEventListener('scroll',scheduleMatchedScrollJumps,{capture:true,passive:true});
document.addEventListener('closed-loop-rendered',scheduleMatchedScrollJumps);
addEventListener('scroll',scheduleMatchedScrollJumps,{passive:true});
addEventListener('resize',scheduleMatchedScrollJumps,{passive:true});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scheduleMatchedScrollJumps,{once:true});
else scheduleMatchedScrollJumps();
}
})();
