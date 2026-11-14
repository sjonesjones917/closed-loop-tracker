import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {boundedSearchProposal,evidence,acceptPrerequisite,recordProposal} from './test-fixtures.mjs';
import {verifyAcceptanceStorageImpactRouting} from './test-acceptance-storage-impact-routing.mjs';
const cases=[],note=name=>cases.push({name,result:'PASS'});
const faultName=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8);
const faults={
 'audit-is-work':{file:'workflow-engine.js',id:'AUDIT-IS-WORK',before:"const families=new Set([...Object.keys(schema.RECORD_SCHEMAS),...Object.keys(DOWNSTREAM_WORK_COLLECTIONS)]);",after:"for(const row of safe(project.projectData.migrationArchives))if(Number(row.stage)>Number(stage))add(row.stage,'migrationArchives','');const families=new Set([...Object.keys(schema.RECORD_SCHEMAS),...Object.keys(DOWNSTREAM_WORK_COLLECTIONS)]);"},
 'blank-draft-is-work':{file:'workflow-engine.js',id:'BLANK-DRAFT-IS-WORK',before:"if(!text||text===core.stageTemplate(core.STAGES[Number(stage)-1]))return false;",after:"if(!text||text===core.stageTemplate(core.STAGES[Number(stage)-1]))return false;return true;"},
 'omit-pending-work':{file:'workflow-engine.js',id:'OMIT-PENDING-WORK',before:"if(collection==='responseProposals'&&row.status!=='PENDING_OPERATOR_REVIEW')continue;",after:"if(collection==='responseProposals')continue;"},
 'post-commit-failure-misreported':{file:'app-core.js',id:'POST-COMMIT-FAILURE-MISREPORTED',before:'if(!acceptance)showPostCommitRecoveryWarning();',after:'throw error;'}
};
assert.ok(!faultName||Object.hasOwn(faults,faultName),'Unknown active-work fault');
const hashSource=fs.readFileSync('hash.js','utf8'),hashAnchor='function sha256Value(value){';assert.equal(hashSource.split(hashAnchor).length-1,1);const countedHashSource=hashSource.replace(hashAnchor,hashAnchor+'if(value===globalThis.__acceptanceHashedProposal)globalThis.__acceptanceProposalHashCalls=(globalThis.__acceptanceProposalHashCalls||0)+1;');
const r=projectStoreRuntime({fault:faults[faultName],sourceOverrides:{'hash.js':countedHashSource}}),{core,engine,prompts,ingestion,store,copy,runtime}=r;
const originalSource=fs.readFileSync('app-core.js','utf8'),appFault=faults[faultName]?.file==='app-core.js'?faults[faultName]:null;
if(appFault)assert.equal(originalSource.split(appFault.before).length,2,'Unique acceptance fault anchor required');
const source=appFault?originalSource.replace(appFault.before,appFault.after):originalSource;
const extract=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return source.slice(a,b);};
const failures=[],observations=[];
Object.assign(runtime,{core,engine,prompts,ingestion,projectStore:store,schema:runtime.closedLoopWorkflowSchema,clone:copy,safe:engine.safe,views:['Overview','Project','Workflow','Records','Files','Release'],operationSelection:{},runSelection:{},replacementReview:null,responseActionFailure:null,projects:[],acceptanceSession:null,TAB_INSTANCE_ID:'SYNTHETIC-REPRODUCTION',withStorageActivity:async(_label,f)=>f(),unloadInactiveProjects:()=>{},mobileSessionCurrent:()=>false,recordMobileOperation:async()=>{},recordCommittedBoundary:async()=>{},render:()=>{},announce:message=>observations.push({announcement:message}),reportResponseFailure:(message,error)=>failures.push({message,error:String(error?.stack||error)}),reportActionFailure:error=>failures.push(String(error)),focusAfterAction:()=>{},reverifyReturnedFiles:async()=>{},$ :()=>({value:'SYNTHETIC',scrollIntoView(){},focus(){}}),document:{querySelectorAll:()=>[]}});
vm.runInContext(extract('const stageRecordText=','const label=')+extract('function blankStage(','function validateImport(')+extract('function acceptedContinuation(','const stageContinuationErrors=')+extract('function canonicalCurrentStage(','function currentNextAction('),runtime);
runtime.seed=copy(JSON.parse(fs.readFileSync('TEST_PROJECT.json','utf8')));
let p=vm.runInContext('importSeed(seed)',runtime);
p=await store.writeProject(p,{expectedProjectRevision:0,incrementRevision:false,createOnly:true});
runtime.current=p;runtime.projects=[p];
runtime.captureView=()=>copy({activeStage:runtime.current.activeStage,activeView:runtime.current.activeView,operationSelection:{},runSelection:{},pendingMutation:runtime.replacementReview?.next?{baseProjectSha256:runtime.current.projectSha256,next:runtime.replacementReview.next,impact:runtime.replacementReview.impact,expectedProjectRevision:runtime.replacementReview.expectedProjectRevision,acceptance:runtime.replacementReview.acceptance}:null});
runtime.captureCurrentView=async()=>store.saveCheckpoint(runtime.current.job.JOB_ID,{expectedProjectRevision:runtime.current.revision,view:runtime.captureView()});
runtime.pendingProposal=()=>runtime.current.projectData.responseProposals.filter(row=>row.stage===2&&row.status==='PENDING_OPERATOR_REVIEW').at(-1);
// Shared persistence runtime supplies the notice and continuation dependencies.
vm.runInContext(extract('async function persistReplacement(','async function save(')+extract('function humanAuthorityConfirmationValues(','async function rejectPendingProposal(')+extract('async function rejectPendingProposal(','async function addBlocker('),runtime);
async function savePrompt(){p=runtime.current;const draft=copy(p),prompt=prompts.reserveAndBuildPromptRecord(draft,2).prompt;await store.persistPromptContextFiles(prompt,draft);await runtime.persistReplacement(draft);return prompt;}
async function stage(text,prompt){p=runtime.current;const result=ingestion.prepare(p,{stage:2,text,promptRecord:prompt,expectedCommittedRevision:p.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});await runtime.persistReplacement(result.project,{operational:true});return result;}
// The retained import is historical evidence, not a current Stage1 capture.
// Reconcile it through the current producer/admission/acceptance contract before
// requesting Stage2, without editing its historical output or gate.
{
 const draft=copy(runtime.current),prompt=prompts.reserveAndBuildPromptRecord(draft,1,{operation:'RECONCILE_INTAKE'}).prompt;await store.persistPromptContextFiles(prompt,draft);await runtime.persistReplacement(draft);
 const manifest=engine.intakeCoverageManifest(runtime.current),capture={schema:'closed-loop-stage01-capture/2',inputVersion:manifest.inputVersion,manifestSha256:manifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:manifest.units.map((u,i)=>({sourceUnitId:u.unitId,sourceRawValueSha256:u.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'Retained synthetic project input accounted for without replacing its original bytes.',extractedStatements:[{statementKey:'retained-'+i,text:u.rawValueText,statementClass:'REQUIREMENT'}]}))},envelope={schema:runtime.schema.RESPONSE_SCHEMA,contractProfileId:runtime.schema.CONTRACT_PROFILE_ID,jobId:runtime.current.job.JOB_ID,stage:1,operation:prompt.operation,promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},scope:prompt.scope,packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{EXACT_DELIVERABLE_REQUESTED:'Synthetic retained-project acceptance regression exercise.',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)},records:{},evidence:[evidence('explicitly synthetic retained intake reconciliation')],unresolved:[],warnings:[],attachments:[]};
 const prepared=ingestion.prepare(runtime.current,{stage:1,text:JSON.stringify(envelope),promptRecord:prompt,expectedCommittedRevision:runtime.current.revision,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce}});assert.equal(prepared.validation.valid,true,'RETAINED_STAGE1_RECONCILIATION_ADMISSION: '+JSON.stringify(prepared.validation.issues));await runtime.persistReplacement(prepared.project,{operational:true});const result=ingestion.prepareAcceptanceCandidate(runtime.current,prepared.proposal.proposalId,{operator:'SYNTHETIC'});await runtime.persistReplacement(result.project,{acceptance:result.acceptance,mutationConfirmation:store.mutationImpact(runtime.current,result.project)});const confirmed=copy(runtime.current),change=confirmed.projectData.acceptedChanges.at(-1);engine.recordStageConfirmation(confirmed,1,true,'Synthetic retained intake confirmed','SYNTHETIC',{acceptedChangeId:change.changeId,inputVersion:confirmed.job.CURRENT_INPUT_VERSION,instructionId:change.promptId,contextSignature:change.contextSignature,operatorLabel:'SYNTHETIC'});await runtime.persistReplacement(confirmed,{mutationConfirmation:store.mutationImpact(runtime.current,confirmed)});if(engine.operationalNextAction(runtime.current,1).operation==='SEMANTIC_CHALLENGE'){const reviewed=acceptPrerequisite({schema:runtime.schema,engine,prompts,ingestion},copy(runtime.current),1,{operation:'SEMANTIC_CHALLENGE',records:{semanticChallenges:[recordProposal(runtime.schema,'semanticChallenges',{tempKey:'retained-intake-review',overrides:{FINDINGS:'Every declared input unit is retained in the fixture capture.',REASONING:'The synthetic counterpart compared the complete manifest and exact preserved source units, with no omitted unit or unresolved disposition. This is fixture evidence, not a real external reviewer claim.',DISPOSITION:'ACCEPTED'}})]}});await runtime.persistReplacement(reviewed.project,{mutationConfirmation:store.mutationImpact(runtime.current,reviewed.project)});const final=copy(runtime.current),reviewChange=final.projectData.acceptedChanges.at(-1);engine.recordStageConfirmation(final,1,true,'Synthetic reviewed intake confirmed','SYNTHETIC',{acceptedChangeId:reviewChange.changeId,inputVersion:final.job.CURRENT_INPUT_VERSION,instructionId:reviewChange.promptId,contextSignature:reviewChange.contextSignature,operatorLabel:'SYNTHETIC'});await runtime.persistReplacement(final,{mutationConfirmation:store.mutationImpact(runtime.current,final)});}assert.equal(engine.gate(runtime.current,1).complete,true,'RETAINED_STAGE1_RECONCILIATION_COMPLETION: '+JSON.stringify(engine.gate(runtime.current,1).reasons));
}
let pr=await savePrompt();
await stage('{"schema":}',pr);
const next=copy(runtime.current),continuation=ingestion.prepareStageContinuation(next,{stage:2,owningTabInstance:'SYNTHETIC-REPRODUCTION'});await runtime.persistReplacement(next);pr=continuation.prompt;
const browserSource=fs.readFileSync('verify-browser.mjs','utf8');
const begin=browserSource.indexOf('const envelope='),end=browserSource.indexOf('\n const longEnvelope=',begin);
runtime.retained=runtime.current;runtime.promptRecord=pr;
// The extracted browser fixture uses its native module helper and live schema.
// Preserve that dependency closure and create its records in the shared VM realm.
runtime.syntheticJobId=runtime.current.job.JOB_ID;
runtime.fixtureSchema=runtime.closedLoopWorkflowSchema;
runtime.boundedSearchProposal=value=>copy(boundedSearchProposal(value));
const envelope=vm.runInContext(browserSource.slice(begin,end)+'\nenvelope;',runtime);
assert.equal(envelope.jobId,runtime.current.job.JOB_ID,'Extracted browser response must belong to the current synthetic project');
// The reconciled retained project predates the job-level profile field; bind
// this synthetic response to the live contract without rewriting that project.
envelope.contractProfileId=runtime.closedLoopWorkflowSchema.CONTRACT_PROFILE_ID;
const longStart=browserSource.indexOf('const longEnvelope=',end),longEnd=browserSource.indexOf('\n await selectResponseFile',longStart);
const long=vm.runInContext(browserSource.slice(longStart,longEnd)+'\nlongEnvelope;',runtime);
let staged=await stage(JSON.stringify(long),pr);assert.equal(staged.validation.valid,true,JSON.stringify(staged.validation.issues));
await runtime.rejectPendingProposal(false);assert.equal(failures.length,0,JSON.stringify(failures));
pr=await savePrompt();
envelope.promptIdentity={instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature};envelope.packageId=pr.packageId;envelope.operationReservationId=pr.operationReservationId;envelope.challengeNonce=pr.challengeNonce;envelope.scope=pr.scope;
staged=await stage(JSON.stringify(envelope),pr);assert.equal(staged.validation.valid,true,JSON.stringify(staged.validation.issues));
const before=runtime.current,sourceBefore=runtime.closedLoopHash.stableStringify(before),sourceProposal=ingestion.findProposal(before,staged.proposal.proposalId),expectedProposalDigest=createHash('sha256').update(runtime.closedLoopHash.stableStringify(sourceProposal)).digest('hex');runtime.__acceptanceHashedProposal=sourceProposal;runtime.__acceptanceProposalHashCalls=0;const candidate=ingestion.prepareAcceptanceCandidate(before,staged.proposal.proposalId,{operator:'SYNTHETIC'});const currentProposalHashCalls=runtime.__acceptanceProposalHashCalls;assert.equal(currentProposalHashCalls,1,'ACCEPTANCE_PROPOSAL_DIGEST_REUSE_ORACLE');assert.equal(candidate.acceptance.proposalSha256,expectedProposalDigest,'ACCEPTANCE_PROPOSAL_DIGEST_IDENTITY_ORACLE');assert.equal(runtime.closedLoopHash.stableStringify(before),sourceBefore,'ACCEPTANCE_SOURCE_UNCHANGED_ORACLE');
// Equivalent old redundant call used the same untouched source proposal after commit prepared its isolated result.
runtime.closedLoopHash.sha256Value(sourceProposal);assert.equal(runtime.__acceptanceProposalHashCalls,2,'ACCEPTANCE_OLD_DUPLICATE_HASH_CONTROL');const acceptanceProposalDigestReuse={result:'PASS',currentProposalHashCalls,preFixEquivalentProposalHashCalls:runtime.__acceptanceProposalHashCalls,independentDigestMatched:true,sourceStateUnchanged:true};delete runtime.__acceptanceHashedProposal;const continued=ingestion.prepareStageContinuation(candidate.project,{stage:2,owningTabInstance:'SYNTHETIC-REPRODUCTION'});
assert.deepEqual(JSON.parse(JSON.stringify(candidate.acceptance.impact.affected)),[],'ACTIVE_WORK_IMPACT_ORACLE: initial acceptance must not require repeating audit archives or untouched legacy templates');
assert.equal(candidate.acceptance.impact.requiresConfirmation,false,'ACTIVE_WORK_IMPACT_ORACLE: no replacement or affected work means no second confirmation');
const archivedBefore=runtime.closedLoopHash.stableStringify(before.projectData.migrationArchives),checkpoint=(await store.historyList(before.job.JOB_ID)).activeId;
note('The retained-project path: malformed response, corrected prompt, rejected proposal, and valid initial response has no replacement impact');
await runtime.acceptPendingProposal();
assert.equal(runtime.replacementReview,null,'ACTIVE_WORK_IMPACT_ORACLE: initial acceptance must complete without an unnecessary replacement review');
assert.equal(failures.length,0,JSON.stringify(failures));
assert.equal(runtime.current.projectData.sources.length,1,'INITIAL_SOURCE_ACCEPTANCE: explicit acceptance of the valid initial response must commit exactly one source');
assert.equal(runtime.closedLoopHash.stableStringify(runtime.current.projectData.migrationArchives),archivedBefore);
const committed=copy(runtime.current);await runtime.acceptPendingProposal();assert.equal(runtime.current.projectSha256,committed.projectSha256);
note('Actual acceptance commits one source, preserves migration evidence, and repeated submission makes no second commit');
const restored=await store.restoreCheckpoint(before.job.JOB_ID,checkpoint,{expectedProjectRevision:runtime.current.revision});
assert.equal(restored.project.projectData.sources.length,0);assert.equal(ingestion.findProposal(restored.project,staged.proposal.proposalId).status,'PENDING_OPERATOR_REVIEW');assert.equal(runtime.closedLoopHash.stableStringify(restored.project.projectData.migrationArchives),archivedBefore);
note('Restoration returns the matching unaccepted proposal and exact migration evidence');
// A canonical acceptance commit is authoritative even if subsequent History/UI
// bookkeeping fails. Post-commit recovery work may warn, but it must never
// report that acceptance failed or that accepted work was unchanged.
runtime.current=restored.project;runtime.projects=[runtime.current];failures.length=0;observations.length=0;runtime.operatorActionInFlight={failed:false,focusReason:'FORWARD'};
const recoveryReport={id:'operation-error',hidden:true,textContent:'',children:[],append(node){this.children.push(node);},classes:new Set(),classList:{add(...names){names.forEach(name=>recoveryReport.classes.add(name));},remove(...names){names.forEach(name=>recoveryReport.classes.delete(name));}},setAttribute(){},scrollIntoView(){},focus(){}};const realDollar=runtime.$;runtime.$=selector=>selector==='#operation-error'?recoveryReport:realDollar(selector);
Object.assign(runtime,{actionFailureNotice:null,paintOperationStatus:()=>{},scheduleWorkflowActionInset:()=>{}});
runtime.document.createElement=tag=>({tagName:tag.toUpperCase(),type:'',textContent:'',onclick:null});
const realBoundary=runtime.recordCommittedBoundary;runtime.recordCommittedBoundary=async()=>{throw new Error('CONTROLLED_POST_COMMIT_HISTORY_FAILURE');};
await runtime.acceptPendingProposal();runtime.recordCommittedBoundary=realBoundary;runtime.$=realDollar;
const committedAfterBookkeepingFault=await store.readProject(before.job.JOB_ID);
assert.equal(committedAfterBookkeepingFault.projectData.sources.length,1,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: canonical acceptance did not remain committed');
assert.equal(runtime.current.projectData.sources.length,1,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: in-memory state did not retain the committed acceptance');
assert.equal(failures.length,0,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: post-commit bookkeeping was routed through failure reporting: '+JSON.stringify(failures));
assert.equal(runtime.operatorActionInFlight.failed,false,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: committed acceptance was marked as a failed operator action');
assert.equal(recoveryReport.hidden,false,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: post-commit bookkeeping failure did not become a visible recovery warning');
assert.ok(recoveryReport.classes.has('warn')&&!recoveryReport.classes.has('danger'),'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: post-commit bookkeeping was not presented as a warning');
assert.match(recoveryReport.textContent,/accepted and saved.*History recovery.*accepted work remains committed/i,'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: recovery warning did not preserve committed-acceptance truth');
assert.ok(observations.some(item=>/accepted|saved/i.test(item.announcement||'')),'ACCEPTANCE_TRANSACTION_BOUNDARY_ORACLE: committed acceptance lost its success feedback');
assert.equal(recoveryReport.children.length,1,'ACCEPTANCE_RECOVERY_NOTICE_ORACLE: one dismissal control is required');
assert.equal(recoveryReport.children[0].textContent,'Dismiss message');
recoveryReport.children[0].onclick();assert.equal(recoveryReport.hidden,true);
assert.equal(runtime.current.projectSha256,committedAfterBookkeepingFault.projectSha256,'ACCEPTANCE_RECOVERY_NOTICE_ORACLE: dismissing a warning must not change committed work');
note('Post-commit History/UI bookkeeping failure cannot misreport or undo canonical acceptance');
// Return to the retained unaccepted checkpoint for the remaining impact tests.
const restoredAgain=await store.restoreCheckpoint(before.job.JOB_ID,checkpoint,{expectedProjectRevision:runtime.current.revision});runtime.current=restoredAgain.project;runtime.projects=[runtime.current];failures.length=0;observations.length=0;
// Drafts are authored work, including partial values and unstructured notes.
// Unchanged legacy field names and titles do not make a blank template authored.
for(const definition of core.STAGES){
 const number=definition.number,template=core.stageTemplate(definition);
 assert.equal(engine.hasAuthoredStageDraft({draftRecord:template},number),false);
 assert.equal(engine.hasAuthoredStageDraft({draftRecord:`STAGE ${String(number).padStart(2,'0')} — Prior title\nLEGACY_FIELD: <<ENTER>>`},number),false,'ACTIVE_WORK_IMPACT_ORACLE: legacy template is not work');
 for(const text of [template.replace('<<ENTER>>','Actual draft'),template+'\nOperator note',JSON.stringify({note:'Actual draft'})])assert.equal(engine.hasAuthoredStageDraft({draftRecord:text},number),true,'AUTHORED_DRAFT_IMPACT_ORACLE: authored work must be protected');
}
note('Draft classification covers every stage, old templates, partial values, appended notes, and structured drafts');
// Use real generated pending work through the existing authoritative fixture.
const {stage04AcceptanceFixture,stage04AcceptanceEnvelope}=await import('./test-fixtures.mjs');
const later=stage04AcceptanceFixture(runtime,'ACTIVE-WORK-PENDING');
const pendingPrompt=prompts.reserveAndBuildPromptRecord(later,4).prompt;
const pendingEnvelope=stage04AcceptanceEnvelope(runtime,later,pendingPrompt);
const pending=ingestion.prepare(later,{stage:4,text:JSON.stringify(pendingEnvelope),promptRecord:pendingPrompt,transport:{authority:'AUTHORITATIVE_RESPONSE_FILE',packageId:pendingPrompt.packageId,operationReservationId:pendingPrompt.operationReservationId,challengeNonce:pendingPrompt.challengeNonce}});assert.equal(pending.validation.valid,true,JSON.stringify(pending.validation.issues));
const affected=engine.downstreamWorkImpact(pending.project,1);
assert.ok(affected.some(row=>row.stage===4&&row.work.some(work=>work.kind==='responseProposals'&&work.id===pending.proposal.proposalId)),'PENDING_WORK_IMPACT_ORACLE: a valid unaccepted downstream response must appear in confirmation');
const pendingArchive=JSON.stringify(pending.project.projectData.migrationArchives||[]);engine.invalidateDownstream(pending.project,1,'SYNTHETIC-UPSTREAM-CHANGE');
assert.equal(ingestion.findProposal(pending.project,pending.proposal.proposalId).status,'STALE');assert.equal(JSON.stringify(pending.project.projectData.migrationArchives||[]),pendingArchive);
note('Actual downstream prompt and pending proposal require confirmation and become stale on upstream replacement');
const acceptanceStorageImpactRouting=await verifyAcceptanceStorageImpactRouting();
console.log(JSON.stringify({acceptanceStorageImpactRouting,acceptanceProposalDigestReuse,synthetic:true,actualBrowser:false,environment:'Actual retained-project import, response and UI owners with production workflow and lifecycle transaction adapter',cases},null,2));
