import {runVerifier} from './verify-conformance-regressions.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {appMarkup,observeWorkflowMarkup,assertWorkflowPresentation} from './test-app-markup.mjs';
import {verifyRenderLaneMemo} from './test-render-lane-memo.mjs';
globalThis.dispatchEvent=()=>true;
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const {verifyPrimaryGuidanceCurrentRunScope}=await import('./test-primary-guidance-current-run.mjs');
const currentRunScope=verifyPrimaryGuidanceCurrentRunScope();
const {buildUnchangedConfirmationFixture}=await import('./stage19-fixture.mjs');
const {p}=buildUnchangedConfirmationFixture('JOB-GUIDANCE-REGRESSION'),engine=globalThis.closedLoopWorkflowEngine,schema=globalThis.closedLoopWorkflowSchema,core=globalThis.closedLoopCore;
const source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),pages=[],presentationCases=[];
for(const stage of core.STAGES){
 for(const operation of schema.STAGE_CONTRACTS[stage.number].operations||['COMPLETE']){
  const project=engine.clone(p);project.activeStage=stage.number;
  const rendered=appMarkup(globalThis,project,{source,instructionEvidence:true,operations:{[stage.number]:typeof operation==='string'?operation:operation.id||operation.operation}});
  presentationCases.push(assertWorkflowPresentation(observeWorkflowMarkup(rendered.html),{instruction:rendered.instruction,caseId:`selected-stage-${stage.number}-${operation}`}));
  pages.push({stage:stage.number,operation,html:rendered.html});
 }
}
for(const view of ['Overview','Files'])pages.push({view,html:appMarkup(globalThis,engine.clone(p),{source,view})});
// Operator-visible state and finished stages. Specification 15: CURRENT_STATE is exactly one of BLOCKED,
// AWAITING_HUMAN_INPUT, PROPOSAL_PENDING_REVIEW, RESPONSE_STAGED, AWAITING_EXTERNAL_RESPONSE,
// READY_FOR_NEXT_OPERATION and WORKFLOW_COMPLETE; 39.1 asks what must happen next and what blocks correctness;
// 39.11 keeps current state beside the next action. A healthy unfinished stage is never shown as blocked, and a
// finished stage that is not the current one requires nothing and points to the stage that does.
const stateLine=html=>html.match(/Current state:<\/strong> ([^<]*)<br>/)?.[1]??null,firstPill=html=>html.match(/<span class="status[^"]*">([^<]*)<\/span>/)?.[1]??null,stripState=html=>html.match(/<div class="stage-action-strip"><span>([^<]*)<\/span>/)?.[1]??null;
const actionPanel=html=>{const start=html.indexOf('id="next-required-action"'),end=html.indexOf('next-action-details',start);assert.ok(start>=0&&end>start,'OPERATOR_GUIDANCE_PANEL_ORACLE');return html.slice(start,end);};
function operatorState(appSource){
 const view=(project,options={})=>appMarkup(globalThis,engine.clone(project),{source:appSource,...options});
 const observed=project=>{const workflow=view(project),overview=view(project,{view:'Overview'});return {line:stateLine(workflow),pill:firstPill(workflow),strip:stripState(workflow),overviewLine:stateLine(overview),badge:firstPill(overview)};};
 const fresh=core.createBlankState('JOB-GUIDANCE-OPERATOR-STATE');fresh.job.EXACT_USER_OBJECTIVE_VERBATIM='Exercise operator-visible state.';engine.ensureShape(fresh);engine.recordHumanInputVersion(fresh,['EXACT_USER_OBJECTIVE_VERBATIM'],'SYNTHETIC_OPERATOR');engine.recalculate(fresh);
 assert.equal(fresh.job.CURRENT_STATE,'READY_FOR_NEXT_OPERATION','OPERATOR_STATE_FIXTURE_ORACLE');assert.equal(engine.openBlockers(fresh).length,0,'OPERATOR_STATE_FIXTURE_ORACLE');
 const newProject=observed(fresh);assert.deepEqual(newProject,{line:'ready for next operation',pill:'READY',strip:'READY FOR NEXT OPERATION',overviewLine:'ready for next operation',badge:'Ready For Next Operation'},'OPERATOR_STATE_NEW_PROJECT_ORACLE');
 const awaiting=engine.clone(fresh),reservation=engine.reserveOperation(awaiting,{stage:1,operation:'COMPLETE',scope:{projectRevision:awaiting.revision,inputVersion:awaiting.job.CURRENT_INPUT_VERSION},expectedRevision:awaiting.revision,owningTabInstance:'GUIDANCE_OPERATOR_STATE',payload:{purpose:'operator-visible state'}});engine.transitionOperationReservation(reservation,'EXPORTED');engine.recalculate(awaiting);
 const awaitingResponse=observed(awaiting);assert.deepEqual(awaitingResponse,{line:'awaiting external response',pill:'READY',strip:'AWAITING EXTERNAL RESPONSE',overviewLine:'awaiting external response',badge:'Awaiting External Response'},'OPERATOR_STATE_AWAITING_RESPONSE_ORACLE');
 const blocked=engine.clone(fresh);engine.createHumanBlocker(blocked,{stage:1,reason:'Required human authority is unavailable.',operatorLabel:'SYNTHETIC_OPERATOR'});engine.recalculate(blocked);
 const openBlocker=observed(blocked);assert.deepEqual(openBlocker,{line:'blocked',pill:'BLOCKED',strip:'BLOCKED',overviewLine:'blocked',badge:'Blocked'},'OPERATOR_STATE_BLOCKER_ORACLE');
 // An engine action of type BLOCKED is shown as blocked even though no blocker record exists.
 const installed=globalThis.closedLoopWorkflowEngine;let blockedAction;
 try{globalThis.closedLoopWorkflowEngine={...installed,operationalNextAction:(project,stage)=>({...installed.operationalNextAction(project,stage),actionType:'BLOCKED',heading:'Synthetic blocked action',explanation:'Synthetic blocked action.',blockingReason:'Synthetic blocked action.',primaryButton:null})};const forced=view(fresh);blockedAction={line:stateLine(forced),pill:firstPill(forced),strip:stripState(forced)};}
 finally{globalThis.closedLoopWorkflowEngine=installed;}
 assert.deepEqual(blockedAction,{line:'blocked',pill:'BLOCKED',strip:'BLOCKED'},'OPERATOR_STATE_BLOCKED_ACTION_ORACLE');
 return {newProject,awaitingResponse,openBlocker,blockedAction};
}
function finishedStages(appSource){
 const currentStage=engine.currentWorkflowStage(p),target=`Stage ${String(currentStage).padStart(2,'0')}`,rows=[];
 assert.ok(currentStage>18&&[1,10,12,18].every(stage=>p.stages[stage].gate?.complete===true),'FINISHED_STAGE_FIXTURE_ORACLE');
 for(const stage of [1,10,12,18]){
  const project=engine.clone(p);project.activeStage=stage;
  const rendered=appMarkup(globalThis,project,{source:appSource,instructionEvidence:true}),panel=actionPanel(rendered.html),name=`Stage ${String(stage).padStart(2,'0')}`;
  const buttons=[...panel.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(match=>({attributes:match[1],text:match[2]})),navigation=buttons.filter(button=>/data-stage="/.test(button.attributes)),exports=buttons.filter(button=>/id="next-export-prompt-file"/.test(button.attributes));
  assert.ok(panel.includes(`>${name} is complete — continue at ${target}</h2>`),'FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' heading');
  assert.equal(stateLine(rendered.html),'complete','FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' state');
  assert.ok(panel.includes('<strong>Who acts:</strong> No action required'),'FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' actor');
  assert.deepEqual(navigation.map(button=>button.text),[`Go to ${target}`],'FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' navigation');assert.ok(/class="primary"/.test(navigation[0].attributes)&&navigation[0].attributes.includes(`data-stage="${currentStage}"`),'FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' navigation target');
  assert.ok(!rendered.html.includes('Files you must send')&&!/Select the final response JSON file|Complete the one-time Stage 01 intake/.test(panel),'FINISHED_STAGE_GUIDANCE_ORACLE: '+stage+' stale request');
  // Exporting again stays available for an external-agent stage, never as the primary control; an application-owned stage offers no export.
  const external=schema.STAGE_OPERATION_REGISTRY[`${stage}:${rendered.selectedOperation}`]?.executorClass==='EXTERNAL_AGENT';
  assert.equal(exports.length,external?1:0,'FINISHED_STAGE_EXPORT_ORACLE: '+stage+' export control count');
  assert.equal(buttons.filter(button=>/class="primary"/.test(button.attributes)).length,1,'FINISHED_STAGE_EXPORT_ORACLE: '+stage+' has more than one primary control');
  if(external)assert.ok(exports[0].attributes.includes(`data-operation="${rendered.selectedOperation}"`),'FINISHED_STAGE_EXPORT_ORACLE: '+stage+' export is not bound to the selected operation');
  // The stage's double-check list stays with the export control it belongs to (the selected-operation handoff rule of verify-file-first-operator.mjs).
  if(external)assert.ok(rendered.html.includes('Double-check before you continue'),'FINISHED_STAGE_EXPORT_ORACLE: '+stage+' export lost its operator checks');
  rows.push({stage,heading:`${name} is complete — continue at ${target}`,primary:navigation[0].text,exportControl:external?'SECONDARY':'NONE'});
 }
 // An explicitly selected different operation on a finished stage keeps its own export action.
 {const project=engine.clone(p);project.activeStage=5;const panel=actionPanel(appMarkup(globalThis,project,{source:appSource,operations:{5:'SEMANTIC_REVIEW'}}));assert.match(panel,/class="primary" id="next-export-prompt-file" data-operation="SEMANTIC_REVIEW"/,'FINISHED_STAGE_EXPLICIT_OPERATION_ORACLE');assert.doesNotMatch(panel,/is complete — continue at/,'FINISHED_STAGE_EXPLICIT_OPERATION_ORACLE');}
 // Work that is really waiting on a finished stage keeps its own action: a proposal awaiting review is never replaced by "nothing is required".
 {const project=engine.clone(p);assert.ok(currentStage!==3&&project.stages[3].gate?.complete===true,'FINISHED_STAGE_FIXTURE_ORACLE');project.projectData.responseProposals.push({stage:3,status:'PENDING_OPERATOR_REVIEW'});project.activeStage=3;assert.equal(engine.operationalNextAction(project,3).actionType,'REVIEW_PROPOSAL','FINISHED_STAGE_FIXTURE_ORACLE');const panel=actionPanel(appMarkup(globalThis,project,{source:appSource}));assert.ok(panel.includes('>Review the proposed canonical change</h2>'),'FINISHED_STAGE_PENDING_WORK_ORACLE');assert.doesNotMatch(panel,/is complete — continue at|No action required/,'FINISHED_STAGE_PENDING_WORK_ORACLE');}
 // The current stage keeps its own required action.
 {const project=engine.clone(p);project.activeStage=currentStage;assert.doesNotMatch(actionPanel(appMarkup(globalThis,project,{source:appSource})),/is complete — continue at/,'FINISHED_STAGE_CURRENT_STAGE_ORACLE');}
 return rows;
}
const operatorStateEvidence=operatorState(source),finishedStageEvidence=finishedStages(source),operatorGuidanceFaults=[];
// Fault controls: each former presentation is rejected by its own oracle.
for(const [id,oracle,check,before,after] of [
 ['state-line-ignores-job-state','OPERATOR_STATE_NEW_PROJECT_ORACLE',operatorState,"function currentStateText(n,action){return Number(n)!==canonicalCurrentStage()?","function currentStateText(n,action){return true?"],
 ['pill-shows-unfinished-gate-as-blocked','OPERATOR_STATE_NEW_PROJECT_ORACLE',operatorState,"return status!=='BLOCKED'||engine.openBlockers(current,n).length||displayedStageAction(n).actionType==='BLOCKED'?status:","return true?status:"],
 ['overview-badge-reads-stage-status','OPERATOR_STATE_NEW_PROJECT_ORACLE',operatorState,"${esc(label(String(current.job.CURRENT_STATE||'').toLowerCase()))}","${esc(label(current.stages?.[currentStage]?.status||'Not started'))}"],
 ['blocked-action-shown-as-ready','OPERATOR_STATE_BLOCKED_ACTION_ORACLE',operatorState,"?stageStatusText(n):action?.actionType==='BLOCKED'?'BLOCKED':","?stageStatusText(n):false?'BLOCKED':"],
 ['finished-stage-requests-a-response','FINISHED_STAGE_GUIDANCE_ORACLE',finishedStages,"current.stages?.[stage]?.gate?.complete===true&&!action.pendingOperation","false&&!action.pendingOperation"],
 ['finished-stage-hides-pending-work','FINISHED_STAGE_PENDING_WORK_ORACLE',finishedStages,"&&['CONTINUE_AGENT_CONVERSATION','SELECT_RESPONSE_JSON_FILE','AI_REVIEW','EXTERNAL_AGENT_TOOL','EXTERNAL_SYSTEM','FREEZE_CANDIDATE'].includes(action.actionType)&&(!registration","&&(!registration"],
 ['finished-stage-export-is-primary','FINISHED_STAGE_EXPORT_ORACLE',finishedStages,'<button id="next-export-prompt-file" data-operation="${esc(selectedOperation(stage))}" type="button">','<button class="primary" id="next-export-prompt-file" data-operation="${esc(selectedOperation(stage))}" type="button">']
]){assert.equal(source.split(before).length-1,1,'OPERATOR_GUIDANCE_FAULT_ANCHOR_ORACLE: '+id);assert.throws(()=>check(source.replace(before,after)),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes(oracle),'OPERATOR_GUIDANCE_FAULT_ORACLE: '+id);operatorGuidanceFaults.push({id,oracle,detected:true});}
const parser=`import sys,json
from html.parser import HTMLParser
class P(HTMLParser):
 def __init__(self):super().__init__();self.stack=[];self.parts=[]
 def handle_starttag(self,t,a):
  a=dict(a);hidden=t in ['details','script','style'] or a.get('id')=='generated-prompt' or 'hidden' in a
  if t not in ['input','br','hr','img','meta','link']:self.stack.append((t,hidden))
 def handle_endtag(self,t):
  for i in range(len(self.stack)-1,-1,-1):
   if self.stack[i][0]==t:self.stack=self.stack[:i];break
 def handle_data(self,text):
  if not any(hidden for _,hidden in self.stack):self.parts.append(text)
out=[]
for row in json.load(sys.stdin):
 p=P();p.feed(row.pop('html'));out.append(dict(row,text=' '.join(p.parts)))
print(json.dumps(out))`;
const parsed=await runVerifier('python',['-c',parser],{input:JSON.stringify(pages),encoding:'utf8',maxBuffer:64*1024*1024,timeout:120000});assert.equal(parsed.status,0,parsed.stderr);
const observations=JSON.parse(parsed.stdout),ids=new Set(p.projectData.allocationReceipts.map(row=>row.resultingId));
const cases=observations.map(row=>({stage:row.stage??null,operation:row.operation??null,view:row.view||'Workflow',leakedIds:[...ids].filter(id=>row.text.includes(id))}));
// One render reads each stage's operator lane once; its markup is unchanged.
const renderLaneMemo=await verifyRenderLaneMemo({source});
console.log(JSON.stringify({synthetic:true,actualBrowser:false,currentRunScope,source:process.env.APP_SOURCE||'app-core.js',expected:'Every stage and available operation keeps internal identities out of primary guidance and presents one instruction with at most one consolidated handoff control; exact bindings and diagnostic disclosures remain available',cases,presentationCases,renderLaneMemo,operatorState:operatorStateEvidence,finishedStages:finishedStageEvidence,operatorGuidanceFaults},null,2));
assert.ok(cases.every(row=>!row.leakedIds.length),'PRIMARY_GUIDANCE_ORACLE: current-stage controls and next-action guidance must not expose internal identities outside instructions or disclosures.');
