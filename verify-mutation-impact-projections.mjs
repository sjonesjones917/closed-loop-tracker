import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {responseFixture,OBJECTIVE} from './operator-journey-fixtures.mjs';
const fault=process.argv.includes('--fault=stale-projection')?{file:'project-store.js',id:'STALE-PROJECTION-IMPACT',before:'const candidate=next;next=derivedNext||cloneOperationalPatchValue(candidate);',after:'const candidate=next;next=cloneOperationalPatchValue(candidate);derivedNext=candidate;'}:null;
const r=projectStoreRuntime({fault}),{core,engine,prompts,ingestion,store,copy,runtime}=r,schema=runtime.closedLoopWorkflowSchema,cases=[],note=name=>cases.push({name,result:'PASS'});
let p=await store.createProject({commandId:'FILE-CORRECTION-PROJECT'}),draft=copy(p);draft.job.EXACT_USER_OBJECTIVE_VERBATIM=OBJECTIVE;engine.recordHumanInputVersion(draft,['EXACT_USER_OBJECTIVE_VERBATIM']);p=await store.writeProject(draft,{expectedProjectRevision:p.revision});
// A public impact that needs no confirmation still binds its exact candidate digest;
// History views can retain it, so the store-internal lazy digest must not reach it.
{const publicCandidate=copy(p);publicCandidate.job.JOB_TITLE='Public impact candidate digest control';const publicImpact=store.mutationImpact(p,publicCandidate);assert.equal(publicImpact.requiresConfirmation===false&&publicImpact.candidateSha256===store.projectSha256(publicCandidate),true,'PUBLIC_IMPACT_CANDIDATE_DIGEST_ORACLE');}
draft=copy(p);const prompt=prompts.reserveAndBuildPromptRecord(draft,1).prompt;p=await store.writeProject(draft,{expectedProjectRevision:p.revision});
const envelope=responseFixture({schema,engine,prompt,manifest:prompts.promptFileManifest(prompt),instructionBytes:Buffer.from(prompt.prompt)}),prepared=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:prompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));p=await store.writeProject(prepared.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});p=await store.writeProject(ingestion.commit(p,prepared.proposal.proposalId).project,{expectedProjectRevision:p.revision});
draft=copy(p);engine.recordStageConfirmation(draft,1,true,'Synthetic operator confirms the literal requested file.','SYNTHETIC',{acceptedChangeId:engine.acceptedChanges(draft,1).at(-1).changeId,inputVersion:draft.job.CURRENT_INPUT_VERSION});p=await store.writeProject(draft,{expectedProjectRevision:p.revision});assert.equal(engine.gate(1,p).complete,true);
const before=copy(p),candidate=copy(p);candidate.projectData.stageConfirmations.at(-1).confirmed=false;
assert.equal(candidate.stages[1].status,'COMPLETE','The case must retain the old cached status until the production write derives it.');
const initialHistory=await store.historyList(p.job.JOB_ID);
await assert.rejects(store.writeProject(candidate,{expectedProjectRevision:p.revision}),error=>error.code==='MUTATION_CONFIRMATION_REQUIRED'&&error.impact.affected.some(item=>item.stage===1),'DERIVED_IMPACT_CONFIRMATION_ORACLE: cached complete status must not hide actual loss of accepted progress');
assert.deepEqual(await store.readProject(p.job.JOB_ID),before);assert.deepEqual(await store.historyList(p.job.JOB_ID),initialHistory);
const impact=store.mutationImpact(before,candidate);assert.equal(impact.requiresConfirmation,true);assert.ok(impact.affected.some(item=>item.stage===1));
const changed=copy(candidate);changed.job.JOB_TITLE='Changed after review';await assert.rejects(store.writeProject(changed,{expectedProjectRevision:p.revision,mutationConfirmation:impact}),error=>error.code==='MUTATION_CONFIRMATION_REQUIRED');
p=await store.writeProject(candidate,{expectedProjectRevision:p.revision,mutationConfirmation:impact});assert.equal(engine.gate(1,p).complete,false);assert.equal(p.projectData.stageConfirmations.at(-1).confirmed,false);
p=(await store.restoreCheckpoint(p.job.JOB_ID,initialHistory.activeId,{expectedProjectRevision:p.revision})).project;assert.equal(engine.gate(1,p).complete,true);assert.deepEqual(p.projectData,before.projectData);
// Section 39.6 change certainty. "Change details" reads the receipts, the
// DOWNSTREAM_INVALIDATED history event and the invalidatedBy marks the
// application writes. A replacement that resets later stages names its change
// and the reset stages; a reset stage names the upstream change; a rejected,
// pending or abandoned response changed nothing canonical. Opening and
// exporting an unchanged project leaves its backup content identical.
const changeCertaintyCases=[];
{
 const zlib=await import('node:zlib');
 const PRIOR_CHANGE_READER=`function actionReceiptState(project,stage){
  const latestReceipt=safe(project?.projectData?.outputReceipts).filter(item=>Number(item.stage)===Number(stage)).at(-1)||null;
  const latestAccepted=acceptedChanges(project,stage).at(-1)||null;
  return {
    canonicalStateChanged:latestReceipt?.canonicalStateChanged===true||Boolean(latestAccepted&&latestReceipt?.canonicalStateChanged!==false),
    acceptedChange:latestReceipt?.acceptedChange||latestReceipt?.changeId||latestAccepted?.changeId||null,
    downstreamInvalidated:safe(latestReceipt?.downstreamInvalidated||latestReceipt?.invalidatedStages),
    newPromptRequired:Boolean(latestReceipt?.newPromptRequired)
  };
}`;
 const engineSource=fs.readFileSync('workflow-engine.js','utf8'),readerStart=engineSource.indexOf('function actionReceiptState(project,stage){'),readerEnd=engineSource.indexOf('\n}\n',readerStart)+2;
 assert(readerStart>0&&readerEnd>readerStart&&engineSource.slice(readerStart,readerEnd).includes('stageChangeCertainty(project,stage)'),'CHANGE_CERTAINTY_FAULT_ANCHOR');
 const priorRuntime=projectStoreRuntime({sourceOverrides:{'workflow-engine.js':engineSource.slice(0,readerStart)+PRIOR_CHANGE_READER+engineSource.slice(readerEnd)}}),prior=priorRuntime.engine;
 const certaintyOf=action=>({canonicalStateChanged:action.canonicalStateChanged,acceptedChange:action.acceptedChange,downstreamInvalidated:[...action.downstreamInvalidated]});
 const certainty=(project,stage)=>certaintyOf(engine.stageChangeCertainty(project,stage));
 const none={canonicalStateChanged:false,acceptedChange:null,downstreamInvalidated:[]};
 async function stageResponse(stage,mutate=null){
  const d=copy(p),prompt=prompts.reserveAndBuildPromptRecord(d,stage).prompt;p=await store.writeProject(d,{expectedProjectRevision:p.revision});
  const envelope=responseFixture({schema,engine,prompt,manifest:prompts.promptFileManifest(prompt),instructionBytes:Buffer.from(prompt.prompt),contextFiles:prompts.materializePromptContextFiles(prompt,p).map(file=>({bytes:Buffer.from(file.text)}))});if(mutate)mutate(envelope);
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord:prompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});
  p=await store.writeProject(prepared.project,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,operational:true});return prepared;
 }
 async function accept(prepared){assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));const committed=ingestion.commit(p,prepared.proposal.proposalId,{replacementConfirmation:ingestion.acceptanceImpact(p,prepared.proposal.proposalId)});p=await store.writeProject(committed.project,{expectedProjectRevision:p.revision,mutationConfirmation:store.mutationImpact(p,committed.project)});return committed.acceptedChange;}
 const stage2=await accept(await stageResponse(2));
 assert.deepEqual(certainty(p,2),{canonicalStateChanged:true,acceptedChange:stage2.changeId,downstreamInvalidated:[]},'CHANGE_CERTAINTY_ACCEPTED_ORACLE');
 const upstream=await accept(await stageResponse(1)),receipt=p.projectData.outputReceipts.filter(row=>Number(row.stage)===1).at(-1),event=p.projectData.history.filter(row=>row.type==='DOWNSTREAM_INVALIDATED'&&row.changeId===upstream.changeId).at(-1);
 assert(event&&event.invalidatedStages.includes(2),'The upstream replacement did not reset Stage 02.');
 assert.equal(receipt.completionState,'ACCEPTED_DATA_CHANGE');assert.equal(receipt.acceptedCanonicalChangeId,upstream.changeId);
 const replaced={canonicalStateChanged:true,acceptedChange:receipt.acceptedCanonicalChangeId,downstreamInvalidated:[...event.invalidatedStages]};
 assert.deepEqual(certainty(p,1),replaced,'CHANGE_CERTAINTY_ORACLE: the replacement must name its change and the stages it reset.');
 assert.deepEqual(certainty(p,2),replaced,'CHANGE_CERTAINTY_ORACLE: a reset stage must name the upstream change that made it stale.');
 assert.deepEqual(certaintyOf(engine.operationalNextAction(p,1)),replaced,'CHANGE_CERTAINTY_ORACLE: the stage action must carry the certainty.');
 const current=Number(String(p.job.CURRENT_STAGE).replace(/\D/g,''));assert.deepEqual(certaintyOf(p.job.NEXT_REQUIRED_ACTION),certainty(p,current),'CHANGE_CERTAINTY_ORACLE: the saved next action must carry the certainty.');
 assert.notDeepEqual(certaintyOf(prior.operationalNextAction(priorRuntime.copy(p),1)),replaced,'CHANGE_CERTAINTY_FAULT: the prior reader passed the replacement oracle.');
 assert.notDeepEqual(certaintyOf(prior.operationalNextAction(priorRuntime.copy(p),2)),replaced,'CHANGE_CERTAINTY_FAULT: the prior reader passed the reset-stage oracle.');
 {
  // The acceptance notice names the reset stages without opening "Change details".
  const appSource=fs.readFileSync('app-core.js','utf8'),source=(appSource.match(/^function (?:latestResponseAttempt|latestResponseValidation|interactionModeMarkup)\([^\n]+/gm)||[]).join('\n');
  const context=createVerifierRuntime({engine,current:p,safe:value=>Array.isArray(value)?value:[],esc:String,operatorLaneMatches:(row,stage)=>Number(row.stage)===Number(stage),currentNextAction:()=>({}),pendingProposal:()=>null,acceptedLaneChanges:stage=>engine.acceptedChanges(p,stage),stageLocked:()=>null,canonicalCurrentStage:()=>1,reviewerOperation:()=>false,returnedFileCorrectionPending:()=>false,returnedFileSlotsMarkup:()=>''});
  vm.runInContext(source+'\nglobalThis.mode=interactionModeMarkup;',context,{filename:'app-core.js:acceptance-notice'});
  const notice=String(context.mode(1)),expected=`Later stages reset by this change: ${event.invalidatedStages.map(stage=>String(stage).padStart(2,'0')).join(', ')}. Redo them in order.`;
  assert(notice.includes('Response accepted.')&&notice.includes(expected),'CHANGE_CERTAINTY_NOTICE_ORACLE: '+notice);
 }
 changeCertaintyCases.push({name:'An accepted upstream replacement names its change and the reset stages; the reset stage names the upstream change',result:'PASS'});
 const failed=await stageResponse(1,envelope=>{envelope.responseType='NOT_A_RESPONSE_TYPE';});
 assert.equal(failed.validation.valid,false);assert.equal(p.projectData.outputReceipts.at(-1).completionState,'VALIDATION_FAILED_RESPONSE');
 assert.deepEqual(certainty(p,1),none,'CHANGE_CERTAINTY_ORACLE: a refused response changed nothing canonical.');
 assert.notDeepEqual(certaintyOf(prior.operationalNextAction(priorRuntime.copy(p),1)),none,'CHANGE_CERTAINTY_FAULT: the prior reader passed the refused-response oracle.');
 changeCertaintyCases.push({name:'A refused response after accepted work reports no canonical change',result:'PASS'});
 const pending=await stageResponse(1);assert.equal(pending.validation.valid,true,JSON.stringify(pending.validation.issues));
 assert.equal(p.projectData.outputReceipts.at(-1).completionState,'PARSED_PENDING_REVIEW');assert.deepEqual(certainty(p,1),none,'CHANGE_CERTAINTY_ORACLE: a pending response changed nothing canonical.');
 const save=async next=>{p=await store.writeProject(next,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,mutationConfirmation:store.mutationImpact(p,next)});};
 await save(ingestion.reject(p,pending.proposal.proposalId,{reason:'Synthetic operator rejects the pending response.'}).project);
 assert.equal(p.projectData.outputReceipts.at(-1).completionState,'REJECTED');assert.deepEqual(certainty(p,1),none,'CHANGE_CERTAINTY_ORACLE: a rejected response changed nothing canonical.');
 const abandoned=await stageResponse(1);assert.equal(abandoned.validation.valid,true);
 await save(ingestion.abandon(p,abandoned.proposal.proposalId).project);
 assert.equal(p.projectData.outputReceipts.at(-1).completionState,'ABANDONED_BY_OPERATOR');assert.deepEqual(certainty(p,1),none,'CHANGE_CERTAINTY_ORACLE: an abandoned attempt changed nothing canonical.');
 assert.deepEqual(certainty(p,2),replaced,'CHANGE_CERTAINTY_ORACLE: Stage 02 still names the upstream change that reset it.');
 changeCertaintyCases.push({name:'Pending, rejected and abandoned responses report no canonical change',result:'PASS'});
 const content=async()=>{const pkg=JSON.parse(zlib.gunzipSync(Buffer.from(await (await store.exportPackage(p.job.JOB_ID)).arrayBuffer())).toString('utf8'));delete pkg.exportedAt;delete pkg.packageSha256;return JSON.stringify(pkg);};
 const before=await content(),opened=await store.readProject(p.job.JOB_ID,{refreshProjection:true}),refreshed=await store.refreshProjectProjection(p.job.JOB_ID,{expectedProjectRevision:opened.revision,expectedStateSha256:opened.projectSha256});
 assert.equal(refreshed.revision,p.revision,'Opening an unchanged project wrote a new revision.');assert.equal(refreshed.projectSha256,p.projectSha256,'Opening an unchanged project changed it.');
 assert.equal(await content(),before,'BACKUP_BYTES_ORACLE: the exported backup of an unchanged project changed.');
 changeCertaintyCases.push({name:'Opening an unchanged project leaves its exported backup content identical apart from the export time',result:'PASS'});
}
console.log(JSON.stringify({synthetic:true,actualBrowser:false,environment:'Production workflow and project store with lifecycle transaction adapter',cases:[{name:'Recomputed completion loss requires confirmation even when the candidate retains a stale complete projection',result:'PASS'},{name:'Confirmation is bound to the exact candidate and restoring the previous version restores its matching approval',result:'PASS'},...changeCertaintyCases]},null,2));
