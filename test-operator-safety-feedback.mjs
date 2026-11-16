import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {createStageOneIngestionFixture,stageOneResponseEnvelope} from './test-ingestion-context-reference.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
function bindUI(r,source,project){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{id:id.slice(1),textContent:'',innerHTML:'',hidden:false,className:'',isConnected:true,classList:{add(){}},dataset:{},style:{},attributes:{},setAttribute(name,value){this.attributes[name]=String(value);},getAttribute(name){return this.attributes[name]??null;},removeAttribute(name){delete this.attributes[name];},querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';},insertAdjacentHTML(_where,value){this.innerHTML+=value;},focus(){},append(){}});return nodes.get(id);};
 Object.assign(r.runtime,{__safetyProject:project,document:{currentScript:null,querySelector:node,querySelectorAll:()=>[],createElement:()=>({})},window:{scrollX:0,scrollY:0,scrollTo(){}},requestAnimationFrame:fn=>queueMicrotask(fn)});
 const end=source.indexOf('globalThis.closedLoopAppReady=false;');assert(end>0);
 vm.runInContext(source.slice(0,end)+`core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;ingestion=closedLoopResponseIngestion;projectStore=closedLoopProjectStore;current=__safetyProject;projects=[current];render=()=>{};focusAfterAction=()=>{};paintOperationStatus=()=>{};scheduleWorkflowActionInset=()=>{};captureCurrentView=async()=>{};
 globalThis.safetyUI={select:p=>{current=p;},slots:returnedFileSlotsMarkup,validation:validationMarkup,proposal:proposalMarkup,release,field,details,renderDetail,present:presentPreparedResponse,report:reportActionFailure,pending:proposal=>{pendingProposal=()=>proposal;},entries:()=>[...detailViews.entries()],regression:regressionLifecycleMarkup,accepted:acceptedStageMarkup,workflow:workflowMarkup,header,announce,bind:bindAction,engine:value=>{engine=value;}};})();`,r.runtime,{filename:'app-core.js:operator-safety-feedback'});
 return {ui:r.runtime.safetyUI,nodes,node};
}
// These fixtures exercise actual owners and real generated response bindings.
// DOM stand-ins expose generated markup/live text; they do not prove browser
// layout, screen-reader speech, real external performance, or physical devices.
const RUNTIME_SOURCE_NAMES=Object.freeze(['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js']);
export async function verifyOperatorSafetyFeedback({appSource=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),promptSource=fs.readFileSync(process.env.PROMPT_SOURCE||'prompt-engine.js','utf8'),withPanelFaults=false}={}){
 const names=RUNTIME_SOURCE_NAMES,sourceOverrides=Object.fromEntries(names.map(file=>[file,fs.readFileSync(file,'utf8')])),cases=[];
 sourceOverrides['prompt-engine.js']=promptSource;
 // One seeded Stage 01 job serves the missing-evidence response below and the Stage 01 summary panel response: each
 // response is staged, captured and prepared on its own from the seeded project, which neither changes (asserted
 // before the panels use it), so the costly seeding is paid once per run.
 const stageOneRuntime=projectStoreRuntime({sourceOverrides}),stageOneSeed=await createStageOneIngestionFixture(stageOneRuntime);
 const seedDigest=()=>sha(JSON.stringify([stageOneSeed.p,stageOneSeed.prompt,stageOneSeed.manifest])),seededDigest=seedDigest();
 {
  const r=stageOneRuntime,f=stageOneSeed,slot=f.manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert(slot);
  const bytes=Buffer.from('Exact required returned evidence.'),envelope=stageOneResponseEnvelope(r,f.p,f.prompt);envelope.attachments=[{temporaryKey:'support',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'exact-evidence.txt',mediaType:'text/plain',byteSize:bytes.length,sha256:sha(bytes),required:true}];envelope.evidence[0].attachmentRef={tempKey:'support'};
  const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce}),raw=r.ingestion.captureRaw(f.p,{stage:1,text,promptRecord:f.prompt,transport:{...staged,authority:'AUTHORITATIVE_RESPONSE_FILE'}}),prepared=r.ingestion.prepareCaptured(raw.project,{rawResponseId:raw.rawRecord.rawResponseId});
  assert.equal(prepared.validation.valid,false);assert(prepared.validation.issues.some(row=>row.code==='MISSING_REQUIRED_ATTACHMENT'),'MISSING_ATTACHMENT_INTENDED_BOUNDARY_ORACLE');
  const {ui,node}=bindUI(r,appSource,prepared.project),slots=ui.slots(),validation=ui.validation(1);assert(slots.includes('exact-evidence.txt ('+bytes.length+' bytes)'),'EXPECTED_RETURNED_FILE_DISPLAY_ORACLE');assert(slots.includes('data-returned-slot="'+slot.attachmentSlotId+'"'));assert.match(slots,/required/);assert.match(slots,/No file selected/);assert.match(validation,/Returned files need correction/,'MISSING_ATTACHMENT_VISIBLE_ORACLE');assert.doesNotMatch(ui.proposal(1),/id="accept-proposal"/,'MISSING_ATTACHMENT_NOT_ACCEPTABLE_ORACLE');
  ui.present(prepared,null);assert.match(node('#app-live-status').textContent,/Returned file validation failed/,'ATTACHMENT_LIVE_REGION_ORACLE');assert.match(node('#app-live-status').textContent,/exact-evidence\.txt/,'ATTACHMENT_LIVE_REGION_EXACT_FILE_ORACLE');
  cases.push({caseId:'UI-EXACT-RETURNED-FILE-AND-MISSING-EVIDENCE',result:'PASS',issuedSlot:true,actualMissingAttachmentValidation:true,acceptanceAbsent:true});
 }
 {
  const r=projectStoreRuntime({sourceOverrides}),p=r.core.createBlankState('SYNTHETIC-RELEASE-VISUAL'),scope=r.engine.currentScope(p),release={id:'SYNTHETIC-RELEASE',stage:27,active:true,scope,fields:{RELEASE_ID:'SYNTHETIC-RELEASE',DETERMINATION:'ACCEPTED'}},blocker={id:'SYNTHETIC-BLOCKER',stage:27,active:true,scope,fields:{BLOCKER_ID:'SYNTHETIC-BLOCKER',STATUS:'OPEN',WHY_WORK_CANNOT_CONTINUE:'Release proof remains missing.',DOWNSTREAM_WORK_STOPPED:'STAGE 27'}};p.projectData.releaseRecords.push(r.copy(release));p.projectData.blockers.push(r.copy(blocker));
  assert(r.engine.detectCurrentContradictions(p).some(row=>row.type==='ACCEPTED_RELEASE_WITH_BLOCKER'),'RELEASE_RENDER_CONTRADICTION_SETUP_ORACLE');const {ui}=bindUI(r,appSource,p),html=ui.release(),status=html.match(/<span class="status [^"]*">([^<]*)<\/span>/)?.[1];assert(status,'RELEASE_RENDER_STATUS_PRESENT_ORACLE');assert.notEqual(status,'ACCEPTED','RELEASE_RENDER_CONTRADICTION_ORACLE');assert.doesNotMatch(html,/<span class="status (?:complete|success|accepted)">/,'RELEASE_RENDER_CONTRADICTION_ORACLE');
  cases.push({caseId:'UI-CONTRADICTORY-RELEASE-IS-NOT-ACCEPTED',result:'PASS',actualContradiction:true,renderedDetermination:status,fixtureLimit:'Populated synthetic canonical records for false-acceptance counterexample; no assertion of a complete conforming release.'});
 }
 {
  const r=projectStoreRuntime({sourceOverrides}),p=r.core.createBlankState('SYNTHETIC-UNTRUSTED-DISPLAY'),{ui}=bindUI(r,appSource,p),vectors=['<script>globalThis.__unsafe=true</script>','"><img src=x onerror="globalThis.__unsafe=true">','<a href="javascript:globalThis.__unsafe=true">open</a>','<a href="data:text/html,unsafe">open</a>','<a href="file:///private">open</a>','<a href="https://unexpected.invalid/" target="_blank">open</a>','<style>body{background:red!important}</style>','" style="background:url(https://unexpected.invalid/)" onclick="unsafe()'];
  for(const value of vectors){const html=ui.field('Imported extension value',value);assert.doesNotMatch(html,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_LITERAL_RENDER_ORACLE');assert(html.includes('&lt;')||html.includes('&quot;'),'UNTRUSTED_LITERAL_RENDER_ORACLE');const details=ui.details('Preserved imported text',value,true),id=details.match(/data-detail-id="(\d+)"/)[1],body={innerHTML:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';}},node={dataset:{detailId:id},querySelector:()=>body};ui.renderDetail(node);assert.doesNotMatch(body.innerHTML,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_DISCLOSURE_RENDER_ORACLE');}
  // A list disclosure shows its item count under the same boundary. A stored value that is not an array (for example a
  // retained or imported gate-reason list that carries its own "length") is shown as text in the summary, never as markup.
  // Both list renderings (the application and its restored fault) bind afresh into one runtime of their own.
  const listRuntime=projectStoreRuntime({sourceOverrides}),listSummary=source=>{const bound=bindUI(listRuntime,source,r.core.createBlankState('SYNTHETIC-UNTRUSTED-LIST'));
   for(const value of vectors){const html=bound.ui.details('Completion gate is not satisfied.',{length:value},false,null,true);assert.doesNotMatch(html,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_LIST_COUNT_RENDER_ORACLE');assert(html.includes('&lt;')||html.includes('&quot;'),'UNTRUSTED_LIST_COUNT_RENDER_ORACLE');}
   assert.match(bound.ui.details('Completion gate is not satisfied.',['first','second'],false,null,true),/<span>2<\/span>/,'UNTRUSTED_LIST_COUNT_RENDER_ORACLE: an ordinary list keeps its count');};
  listSummary(appSource);
  {const before="kind==='array'||kind==='list'?esc(value.length):",after="kind==='array'||kind==='list'?value.length:";assert.equal(appSource.split(before).length,2,'UNTRUSTED_LIST_COUNT_FAULT_ANCHOR_ORACLE');assert.throws(()=>listSummary(appSource.replace(before,after)),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes('UNTRUSTED_LIST_COUNT_RENDER_ORACLE'),'UNTRUSTED_LIST_COUNT_INTENDED_FAULT_ORACLE');}
  for(const value of ['../secret.txt','folder/../../secret.txt','/absolute.txt','bad\u0000name.txt','bad\u202ename.txt'])assert.throws(()=>r.runtime.closedLoopHash.normalizeFilename(value,{allowPath:true}),/UNSAFE_FILENAME/,'UNSAFE_FILENAME_PRESENTATION_BOUNDARY_ORACLE');assert.equal(r.runtime.closedLoopHash.normalizeFilename('safe-report.txt').canonicalPath,'safe-report.txt');
  cases.push({caseId:'UI-UNTRUSTED-MARKUP-URL-ATTRIBUTE-CSS-AS-TEXT',result:'PASS',vectors:vectors.length,lazyDisclosureExercised:true,unsafeFilenameControls:5,externalNavigation:'Application renders untrusted URLs as text; no navigable external URL feature is exercised or fabricated.'});
 }
 {
  // Expose the actual prompt binding owner without changing its logic. This
  // isolates the independence boundary; it does not bypass an upstream gate
  // and pretend that a complete Stage 26 handoff was executed.
  const anchor='globalThis.closedLoopPromptEngine=Object.freeze(';assert.equal(promptSource.split(anchor).length,2);
  const exposed=promptSource.replace(anchor,'globalThis.__semanticBindingForTest=buildSemanticReviewBinding;'+anchor),r=projectStoreRuntime({sourceOverrides:{...sourceOverrides,'prompt-engine.js':exposed}}),p=r.core.createBlankState('SYNTHETIC-INDEPENDENCE-UI');r.engine.ensureShape(p);
  const reviewer={id:'CONTEXT-REVIEWER',stage:26,active:true,source:'HUMAN_REVIEWER_CONTEXT',fields:{CONTEXT_ID:'CONTEXT-REVIEWER',EXTERNAL_CONTEXT_IDENTIFIER:'SHARED-CONTEXT',CONTAMINATION_STATUS:'NONE'}},author={id:'CONTEXT-AUTHOR',stage:26,active:true,source:'APPLICATION',fields:{CONTEXT_ID:'CONTEXT-AUTHOR',EXTERNAL_CONTEXT_IDENTIFIER:'SHARED-CONTEXT',CONTAMINATION_STATUS:'NONE'}};
  p.projectData.freshContexts.push(r.copy(reviewer),r.copy(author));p.projectData.acceptedChanges.push(r.copy({changeId:'CHANGE-AUTHOR',stage:26,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'COMPLETE',promptId:'INSTRUCTION-AUTHOR',rawResponseId:'RESPONSE-AUTHOR'}));p.projectData.generatedPrompts.push(r.copy({instructionId:'INSTRUCTION-AUTHOR',operationReservationId:'RESERVATION-AUTHOR',contextManifest:{semanticReviewBinding:{authorContextId:'CONTEXT-AUTHOR'}}}));
  const {ui,node}=bindUI(r,appSource,p),binding=()=>r.runtime.__semanticBindingForTest(26,p,'SEMANTIC_REVIEW',r.copy({reviewerContextId:'CONTEXT-REVIEWER'}));
  const checkFailure=()=>{let error;try{binding();}catch(value){error=value;}assert(error,'INDEPENDENCE_BLOCKED_BINDING_ORACLE');ui.report(error);assert.match(node('#app-live-status').textContent,/Independent review is blocked/,'INDEPENDENCE_LIVE_REGION_ORACLE');assert.match(node('#app-live-status').textContent,/author or fresh-reviewer preparation/,'INDEPENDENCE_RECOVERY_GUIDANCE_ORACLE');assert.doesNotMatch(node('#app-live-status').textContent,/CHANGE-AUTHOR|CONTEXT-AUTHOR/,'INDEPENDENCE_PUBLIC_ID_PRIVACY_ORACLE');assert.equal(error.code,'SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED','INDEPENDENCE_TYPED_ERROR_ORACLE');assert(node('#operation-error').innerHTML.includes(error.message),'INDEPENDENCE_TECHNICAL_DETAILS_RETAINED_ORACLE');return error;};
  const reused=checkFailure();assert.match(reused.message,/not independently established from author CHANGE-AUTHOR/);
  p.projectData.freshContexts[0].fields.EXTERNAL_CONTEXT_IDENTIFIER='DISTINCT-REVIEWER-CONTEXT';const control=binding();assert.equal(control.bindingStatus,'BOUND','INDEPENDENCE_VALID_CONTROL_ORACLE');assert.equal(control.reviewerContextId,'CONTEXT-REVIEWER');assert.equal(control.authorContextId,'CONTEXT-AUTHOR');
  p.projectData.acceptedChanges[0].rawResponseId='';const unknown=checkFailure();assert.match(unknown.message,/lacks its actual operation reservation or raw response provenance/,'INDEPENDENCE_UNKNOWN_PROVENANCE_ORACLE');
  cases.push({caseId:'UI-INDEPENDENCE-BLOCKER-TYPED-AND-ACTIONABLE',result:'PASS',reusedExternalContextRejected:true,distinctRegisteredContextAccepted:true,missingAuthorProvenanceBlocked:true,technicalDetailsPreserved:true,boundary:'Actual prompt binding, independence evaluator and UI error reporter; synthetic provenance isolates the boundary, not a full Stage 26 or external-agent journey.'});
 }
 assert.equal(seedDigest(),seededDigest,'STAGE01_SHARED_SEED_UNCHANGED_ORACLE: the missing-evidence response changed the seeded Stage 01 job.');
 const panelRuntime=stageOneRuntime;cases.push(...await verifyRecordAndResultPanels({appSource,sourceOverrides,runtime:panelRuntime,stageOneSeed}));
 // On request the panel faults run here, in the runtime the unfaulted panels just passed in.
 const panelFaultRows=withPanelFaults?await panelFaultOutcomes({appSource,sourceOverrides,runtime:panelRuntime}):null;
 return {schema:'closed-loop-operator-safety-feedback-check/1',passed:true,synthetic:true,actualBrowser:false,sourceSha256:{...Object.fromEntries(names.map(file=>[file,sha(sourceOverrides[file])])),'app-core.js':sha(appSource),'test-operator-safety-feedback.mjs':sha(fs.readFileSync(import.meta.filename))},...(panelFaultRows?{panelFaults:panelFaultRows}:{}),cases};
}
// Record and result panels. The panel cases share one prepared runtime: they read blank or fixture projects and bind
// the application source afresh for each case, so the runtime set-up is paid once per run rather than once per case.
const stageOneSummaryFixtures=new WeakMap();
// A caller may pass an unchanged seeded Stage 01 job of that runtime (stageOneSeed); otherwise one is seeded here.
export async function verifyRecordAndResultPanels({appSource,sourceOverrides,runtime=projectStoreRuntime({sourceOverrides}),stageOneSeed=null}){
 const cases=[];
 // Record and result panels. A disclosure page is rendered through the production renderDetail together with every
 // record that page shows open, as wireDetails does in the browser; rows are read from the produced markup.
 const shown=(ui,title,offset=0)=>{const found=ui.entries().filter(([,entry])=>entry.title===title).at(-1);assert(found,'RECORD_PANEL_DISCLOSURE_ORACLE: '+title);found[1].offset=offset;const render=id=>{const body={innerHTML:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';}};ui.renderDetail({dataset:{detailId:String(id)},querySelector:()=>body});return body.innerHTML+[...body.innerHTML.matchAll(/<details class="record-card" data-detail-id="(\d+)" open>/g)].map(match=>render(match[1])).join('');};return render(found[0]);};
 const rowValues=(html,name)=>[...html.matchAll(/<div class="record-key">([^<]*)<\/div><div class="record-value[^"]*">([^<]*)<\/div>/g)].filter(match=>match[1]===name).map(match=>match[2]);
 const rowCount=(html,name)=>html.split('<div class="record-key">'+name+'</div>').length-1;
 {
  // Stage 01 acceptance summary (specification 3.4: counts are application-calculated). Captured statements live under
  // each unit of the capture; the summary counts those, and Stage 01 keeps its summary-first review.
  // The prepared Stage 01 response depends on the runtime only, not on the application source, so it is prepared once per runtime.
  const r=runtime,{capture,statements,prepared}=stageOneSummaryFixtures.get(r)||stageOneSummaryFixtures.set(r,await (async()=>{
  const f=stageOneSeed??await createStageOneIngestionFixture(r),envelope=stageOneResponseEnvelope(r,f.p,f.prompt),capture=JSON.parse(envelope.stageData.INPUT_SET_CONTENTS),first=capture.units[0];
  first.extractedStatements.push(...['Second','Third'].map((ordinal,index)=>({statementKey:'statement-extra-'+(index+1),text:ordinal+' statement of the first unit.',statementClass:'FACT',sourceLocation:first.extractedStatements[0].sourceLocation})));
  envelope.stageData.INPUT_SET_CONTENTS=JSON.stringify(capture);
  const statements=capture.units.reduce((total,unit)=>total+unit.extractedStatements.length,0);assert(statements>capture.units.length,'STAGE01_PROPOSAL_SUMMARY_FIXTURE_ORACLE');
  const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce}),raw=r.ingestion.captureRaw(f.p,{stage:1,text,promptRecord:f.prompt,transport:{...staged,authority:'AUTHORITATIVE_RESPONSE_FILE'}}),prepared=r.ingestion.prepareCaptured(raw.project,{rawResponseId:raw.rawRecord.rawResponseId});
  assert.equal(prepared.validation.valid,true,'STAGE01_PROPOSAL_SUMMARY_FIXTURE_ORACLE: '+JSON.stringify(prepared.validation.issues));
  return {capture,statements,prepared};})()).get(r);
  const {ui}=bindUI(r,appSource,prepared.project),html=ui.proposal(1);
  assert.deepEqual(rowValues(html,'Controlled Input Units Accounted'),[String(capture.units.length)],'STAGE01_PROPOSAL_UNIT_COUNT_ORACLE');
  assert.deepEqual(rowValues(html,'Intent Statements Captured'),[String(statements)],'STAGE01_PROPOSAL_INTENT_COUNT_ORACLE');
  assert.match(html,/<summary>Advanced Stage 01 extraction details/,'STAGE01_PROPOSAL_SUMMARY_EXCEPTION_ORACLE');assert.doesNotMatch(html,/<details class="record-card" data-detail-id="\d+" open>/,'STAGE01_PROPOSAL_SUMMARY_EXCEPTION_ORACLE');
  cases.push({caseId:'UI-STAGE01-PROPOSAL-COUNTS-STATEMENTS-UNDER-UNITS',result:'PASS',units:capture.units.length,statements,summaryFirstReviewKept:true});
 }
 {
  // Proposal review (specification 39.7): the normal diff shows every column, the mandatory current value included,
  // without a per-record toggle, at most one page of records at a time.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-PROPOSAL-DIFF');r.engine.ensureShape(p);p.activeStage=4;
  const scope=r.engine.currentScope(p),change=i=>({canonicalCollection:'requirements',canonicalRecordId:'REQ-DIFF-'+i,canonicalField:'OBLIGATION',temporaryResponseKey:'requirement-'+i,normalizedValue:'proposed obligation '+i,jsonPointer:'/records/requirements/'+i+'/fields/OBLIGATION',evidenceIds:'evidence-'+i}),proposal=count=>({proposalId:'SYNTHETIC-DIFF-'+count,stage:4,status:'PENDING_OPERATOR_REVIEW',changes:Array.from({length:count},(_,i)=>change(i)),envelope:{stageData:{}},humanAuthorityCandidates:[]});
  for(let i=0;i<60;i++)p.projectData.requirements.push(r.copy({id:'REQ-DIFF-'+i,stage:4,active:true,scope,fields:{REQ_ID:'REQ-DIFF-'+i,OBLIGATION:'current obligation '+i}}));
  const {ui}=bindUI(r,appSource,p),columns=['Record Type','Temporary Key','Canonical Id','Field','Current Value','Proposed Value','Json Pointer','Evidence','Validation'],limit=20;
  for(const count of [45,60]){
   ui.pending(proposal(count));const html=ui.proposal(4);
   assert(html.includes(' open><summary>Proposal diff<span>'+count+'</span>'),'PROPOSAL_DIFF_OPEN_ORACLE: a proposal of '+count+' rows must start with its diff shown.');
   for(let offset=0;offset<count;offset+=limit){
    const page=shown(ui,'Proposal diff',offset),size=Math.min(limit,count-offset),range=prefix=>Array.from({length:size},(_,i)=>prefix+(offset+i));
    assert.equal(page.split('<summary>Record ').length-1,size,'PROPOSAL_DIFF_PAGE_LIMIT_ORACLE: page at '+offset);
    for(const column of columns)assert.equal(rowCount(page,column),size,'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: '+column+' is not shown for every record of the page at '+offset);
    assert.deepEqual(rowValues(page,'Current Value'),range('current obligation '),'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: current values at '+offset);
    assert.deepEqual(rowValues(page,'Proposed Value'),range('proposed obligation '),'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: proposed values at '+offset);
   }
  }
  cases.push({caseId:'UI-PROPOSAL-DIFF-VALUES-SHOWN-WITHOUT-RECORD-TOGGLES',result:'PASS',proposals:[45,60],columns,recordsPerPage:limit});
 }
 {
  // Regression display (specification 39.9): values follow the engine's effective determination in the current scope,
  // never the RESULT word; an incomplete definition is reported; the panel stays available after Stage 15.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-REGRESSION-DISPLAY');r.engine.ensureShape(p);
  const scope=r.engine.currentScope(p),required=Object.fromEntries(r.runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS.regressions.required.map(name=>[name,name==='ACTIVE_RETIRED_STATE'?'ACTIVE':'recorded'])),regression=(id,fields={})=>({id,stage:15,active:true,scope,fields:{REG_ID:id,DEFECT_ID:'SYNTHETIC-DEFECT',...required,...fields}}),execution=(id,regId,phase,result)=>({id,stage:15,active:true,scope,fields:{REG_EXEC_ID:id,REG_ID:regId,PHASE:phase,RESULT:result},relationships:{REG_ID:regId}});
  p.projectData.regressions.push(r.copy(regression('REG-UNSUPPORTED')),r.copy(regression('REG-INCOMPLETE',{CORRECTION:''})),r.copy(regression('REG-SUPPORTED')));
  p.projectData.regressionExecutions.push(r.copy(execution('EXEC-PRE-UNSUPPORTED','REG-UNSUPPORTED','PRE_CORRECTION','FAILED')),r.copy(execution('EXEC-POST-UNSUPPORTED','REG-UNSUPPORTED','POST_CORRECTION','SATISFIED')),r.copy(execution('EXEC-PRE-SUPPORTED','REG-SUPPORTED','PRE_CORRECTION','NOT A RESULT WORD')),r.copy(execution('EXEC-POST-SUPPORTED','REG-SUPPORTED','POST_CORRECTION','NOT A RESULT WORD')));
  for(const row of r.engine.records(p,'regressionExecutions'))assert.notEqual(r.engine.effectiveDetermination('regressionExecutions',row,null,p),'SATISFIED','REGRESSION_PANEL_FIXTURE_ORACLE: the production engine must not establish an unevidenced execution.');
  // The engine is the only authority consulted: a stand-in determination establishes the REG-SUPPORTED executions alone.
  const {ui}=bindUI(r,appSource,p);ui.engine({...r.engine,effectiveDetermination:(collection,row,test,project)=>collection==='regressionExecutions'&&String(r.engine.recordValue(row,'REG_ID'))==='REG-SUPPORTED'?'SATISFIED':r.engine.effectiveDetermination(collection,row,test,project)});
  assert.equal(ui.regression(14),'','REGRESSION_PANEL_STAGE_ORACLE: no regression exists before Stage 15.');
  for(const stage of [15,17,24,30]){
   assert.match(ui.regression(stage),/<h2 class="section-title">Regression lifecycle<\/h2>/,'REGRESSION_PANEL_STAGE_ORACLE: Stage '+stage);
   // Open at Stage 15, where regressions are recorded; reachable but collapsed at later stages so the phone layout keeps the instruction controls near.
   assert.equal(/<details class="record-card" data-detail-id="\d+" open><summary>Permanent regressions/.test(ui.regression(stage)),stage===15,'REGRESSION_PANEL_STAGE_ORACLE: Permanent regressions must start open only at Stage 15; Stage '+stage);const page=shown(ui,'Permanent regressions');
   assert.deepEqual(rowValues(page,'Regression'),['REG-UNSUPPORTED','REG-INCOMPLETE','REG-SUPPORTED'],'REGRESSION_PANEL_INLINE_ORACLE: every regression must be shown without a per-record toggle at Stage '+stage);
   assert.deepEqual(rowValues(page,'Definition'),['COMPLETE','INCOMPLETE','COMPLETE'],'REGRESSION_PANEL_DEFINITION_ORACLE: Stage '+stage);
   assert.deepEqual(rowValues(page,'Failure Reproduced'),['NO','NO','YES'],'REGRESSION_PANEL_ENGINE_DETERMINATION_ORACLE: failure reproduced at Stage '+stage);
   assert.deepEqual(rowValues(page,'Correction Verified'),['NO','NO','YES'],'REGRESSION_PANEL_ENGINE_DETERMINATION_ORACLE: correction verified at Stage '+stage);
   assert.deepEqual(rowValues(page,'Latest Applicable Run'),['EXEC-POST-UNSUPPORTED','NONE','EXEC-POST-SUPPORTED'],'REGRESSION_PANEL_LATEST_RUN_ORACLE: Stage '+stage);
  }
  cases.push({caseId:'UI-REGRESSION-DISPLAY-FOLLOWS-ENGINE-DETERMINATION',result:'PASS',stages:[15,17,24,30],unsupportedSuccessShownVerified:false,incompleteDefinitionReported:true,fixtureLimit:'Synthetic regression records; the supported control uses a stand-in engine determination, not real evidence.'});
 }
 {
  // Agent-written determination and controlling-evidence stage fields (Stages 25, 26, 29) are labelled as the agent's
  // statement and shown beside what the application itself calculated. Stored agent data is never changed.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-AGENT-STATEMENTS');r.engine.ensureShape(p);const scope=r.engine.currentScope(p);
  p.stages[26].agentData={PROCESS_REVIEW:'reviewed',PROCESS_CORRECTNESS_DETERMINATION:'SATISFIED',PRODUCT_CORRECTNESS_DETERMINATION:'SATISFIED',RECONCILED_DETERMINATION:'SATISFIED',CONTROLLING_REASON:'All evidence agrees.',CONTROLLING_EVIDENCE:'Audit summary.'};p.stages[26].gate={complete:false,reasons:['Process audit is not SATISFIED.']};
  p.projectData.processAudits.push(r.copy({id:'SYNTHETIC-PROCESS-AUDIT',stage:26,active:true,scope,fields:{PROCESS_AUDIT_ID:'SYNTHETIC-PROCESS-AUDIT',PROCESS_DETERMINATION:'SATISFIED'}}));
  p.stages[25].agentData={CONTROLLING_EVIDENCE:'Inspection notes.'};p.stages[25].derivedData={FINAL_REPRESENTATION_DETERMINATION:'UNDETERMINED',TOTAL_DELIVERY_ARTIFACTS:0};
  p.stages[29].agentData={REPRODUCTION_INSTRUCTIONS:'steps',CONTROLLING_EVIDENCE:'Chain notes.'};p.stages[29].derivedData={FINAL_EVIDENCE_CHAIN_DETERMINATION:'INCOMPLETE'};
  p.stages[4].agentData={REQUIREMENT_SUMMARY:'unrelated agent data'};
  const stored=JSON.stringify(p.stages),processAudit=r.engine.recordsForCurrentScope(p,'processAudits')[0],calculated=r.engine.effectiveDetermination('processAudits',processAudit,null,p),{ui}=bindUI(r,appSource,p),agent=' (Stated By The Agent)',application=' (Calculated By The Application)';
  assert.notEqual(calculated,'SATISFIED','AGENT_STATEMENT_FIXTURE_ORACLE: the unevidenced audit must not be established by the engine.');
  ui.accepted(26);let page=shown(ui,'Accepted agent data');
  for(const [name,value] of [['PROCESS CORRECTNESS DETERMINATION','SATISFIED'],['PRODUCT CORRECTNESS DETERMINATION','SATISFIED'],['RECONCILED DETERMINATION','SATISFIED'],['CONTROLLING REASON','All evidence agrees.'],['CONTROLLING EVIDENCE','Audit summary.']]){assert.deepEqual(rowValues(page,name+agent),[value],'AGENT_STATEMENT_LABEL_ORACLE: Stage 26 '+name);assert.equal(rowCount(page,name),0,'AGENT_STATEMENT_LABEL_ORACLE: Stage 26 '+name+' is shown without its agent label.');}
  assert.deepEqual(rowValues(page,'PROCESS CORRECTNESS DETERMINATION'+application),[calculated],'AGENT_STATEMENT_APPLICATION_ORACLE: process audit');
  assert.deepEqual(rowValues(page,'PRODUCT CORRECTNESS DETERMINATION'+application),['NOT RECORDED'],'AGENT_STATEMENT_APPLICATION_ORACLE: product audit');
  assert.deepEqual(rowValues(page,'RECONCILED DETERMINATION'+application),['NOT SATISFIED'],'AGENT_STATEMENT_APPLICATION_ORACLE: completion gate');
  assert.deepEqual(rowValues(page,'PROCESS REVIEW'),['reviewed'],'AGENT_STATEMENT_LABEL_ORACLE: other agent data keeps its own label.');
  for(const [stage,determination,value] of [[25,'FINAL REPRESENTATION DETERMINATION','UNDETERMINED'],[29,'FINAL EVIDENCE CHAIN DETERMINATION','INCOMPLETE']]){ui.accepted(stage);page=shown(ui,'Accepted agent data');assert.equal(rowValues(page,'CONTROLLING EVIDENCE'+agent).length,1,'AGENT_STATEMENT_LABEL_ORACLE: Stage '+stage);assert.equal(rowCount(page,'CONTROLLING EVIDENCE'),0,'AGENT_STATEMENT_LABEL_ORACLE: Stage '+stage);assert.deepEqual(rowValues(page,determination+application),[value],'AGENT_STATEMENT_APPLICATION_ORACLE: Stage '+stage);}
  ui.accepted(4);assert.equal(ui.entries().filter(([,entry])=>entry.title==='Accepted agent data').at(-1)[1].value,p.stages[4].agentData,'AGENT_STATEMENT_PASS_THROUGH_ORACLE: a stage without such fields must show its stored agent data unchanged.');
  assert.equal(JSON.stringify(p.stages),stored,'AGENT_STATEMENT_STORED_DATA_ORACLE: labelling changed stored stage data.');
  cases.push({caseId:'UI-AGENT-DETERMINATIONS-LABELLED-BESIDE-APPLICATION-RESULT',result:'PASS',stages:[25,26,29],storedDataUnchanged:true,applicationProcessDetermination:calculated});
 }
 {
  // Native result ready: the saved automatic results of the shown stage sit directly after the next action, each with
  // the engine's determination. Other results of the stage and results of other stages are not listed.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-NATIVE-RESULTS');r.engine.ensureShape(p);p.activeStage=22;const scope=r.engine.currentScope(p);
  p.projectData.deterministicResults.push(r.copy({id:'NATIVE-RESULT-22',stage:22,active:true,scope,source:'APPLICATION_TEST_RUNTIME',fields:{DET_RESULT_ID:'NATIVE-RESULT-22',TEST_ID:'SYNTHETIC-TEST',APPLICATION_DETERMINATION:'SATISFIED'},relationships:{TEST_ID:'SYNTHETIC-TEST'}}),r.copy({id:'EXTERNAL-RESULT-22',stage:22,active:true,scope,fields:{DET_RESULT_ID:'EXTERNAL-RESULT-22',TEST_ID:'SYNTHETIC-TEST'}}));
  p.projectData.adversarialResults.push(r.copy({id:'NATIVE-RESULT-24',stage:24,active:true,scope,source:'APPLICATION_TEST_RUNTIME',fields:{ADV_RESULT_ID:'NATIVE-RESULT-24',TEST_ID:'SYNTHETIC-TEST',APPLICATION_DETERMINATION:'SATISFIED'}}));
  const native=r.engine.records(p,'deterministicResults').find(row=>r.engine.recordId(row,'deterministicResults')==='NATIVE-RESULT-22'),determination=r.engine.evaluateResultConsistency('deterministicResults',native,null,p).determination,{ui}=bindUI(r,appSource,p);
  assert.notEqual(determination,'SATISFIED','NATIVE_RESULT_FIXTURE_ORACLE: the unevidenced runtime claim must not be established by the engine.');
  const html=ui.workflow(),action=html.indexOf('id="next-required-action"'),results=html.indexOf('<div class="panel" id="native-result-heading" tabindex="-1"><h2 class="section-title">Automatic test results</h2>'),between=html.slice(action,results);
  assert(action>=0&&results>action,'NATIVE_RESULT_PANEL_ORACLE: saved automatic results must follow the next action.');
  for(const later of ['This stage</strong>','id="execution-guidance"','id="prompt-heading"','id="stage-files"'])assert(!between.includes(later),'NATIVE_RESULT_PANEL_ORACLE: '+later+' separates the next action from the saved automatic results.');
  assert(html.slice(results).startsWith('<div class="panel" id="native-result-heading" tabindex="-1"><h2 class="section-title">Automatic test results</h2><p class="section-intro">1 automatic result saved for this stage.'),'NATIVE_RESULT_PANEL_ORACLE: only the automatic results of the shown stage are counted.');
  const page=shown(ui,'Saved automatic results');
  assert.deepEqual(rowValues(page,'Result'),['NATIVE-RESULT-22'],'NATIVE_RESULT_PANEL_ORACLE: listed results');assert.deepEqual(rowValues(page,'Application Determination'),[determination],'NATIVE_RESULT_DETERMINATION_ORACLE: the engine determination, not the runtime claim, must be shown.');
  p.activeStage=23;assert(!ui.workflow().includes('id="native-result-heading"'),'NATIVE_RESULT_PANEL_ORACLE: a stage without saved automatic results shows no result panel.');
  cases.push({caseId:'UI-NATIVE-RESULTS-FOLLOW-NEXT-ACTION-WITH-ENGINE-DETERMINATION',result:'PASS',shownDetermination:determination,focusTarget:'next-required-action (unchanged; recorded decision)'});
 }
 {
  // Accessible state and error relationship (specification 39.12). View buttons are tabs of a tablist, so their selected
  // state is valid. A refused field is marked invalid with the visible error as its error message; a control whose action
  // failed is described by that error. The relationship ends with the error. Refusal text is shown unchanged.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-ACCESSIBLE-RELATIONSHIPS');r.engine.ensureShape(p);const {ui,node}=bindUI(r,appSource,p);
  ui.header();const tabs=[...node('#view-tabs').innerHTML.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)].map(match=>match[1]);
  assert(tabs.length>1&&tabs.every(attributes=>/\bdata-view="[^"]+"/.test(attributes)&&/\brole="tab"/.test(attributes)&&/\baria-selected="(?:true|false)"/.test(attributes)),'VIEW_TAB_ROLE_ORACLE: every view button must be a tab that states whether it is selected.');
  assert.equal(tabs.filter(attributes=>attributes.includes('aria-selected="true"')).length,1,'VIEW_TAB_ROLE_ORACLE: exactly one view is selected.');
  assert(fs.readFileSync('index.html','utf8').includes('<nav class="view-tabs" id="view-tabs" role="tablist" aria-label="Project views"></nav>'),'VIEW_TAB_ROLE_ORACLE: the view buttons must be owned by a named tablist.');
  const answer=node('#synthetic-invalid-answer'),refusal='Synthetic answer is not one of the permitted options.';
  ui.report(Object.assign(new Error(refusal),{control:'#synthetic-invalid-answer'}));
  assert.equal(node('#operation-error').textContent,refusal,'ERROR_RELATIONSHIP_TEXT_ORACLE: the refusal text must be shown unchanged.');
  assert.deepEqual([answer.getAttribute('aria-invalid'),answer.getAttribute('aria-errormessage')],['true','operation-error'],'ERROR_RELATIONSHIP_ORACLE: a refused field must be marked invalid and name the visible error.');
  ui.announce('human answers saved');assert.deepEqual([answer.getAttribute('aria-invalid'),answer.getAttribute('aria-errormessage')],[null,null],'ERROR_RELATIONSHIP_RELEASE_ORACLE: the field stays marked after its error ended.');
  const button=node('#synthetic-action'),actionRefusal='Synthetic action was refused.';button.textContent='Synthetic action';button.setAttribute('aria-describedby','synthetic-help');
  ui.bind(button,()=>{throw new Error(actionRefusal);});await button.onclick();
  assert.equal(node('#operation-error').textContent,actionRefusal,'ERROR_RELATIONSHIP_TEXT_ORACLE: the refusal text must be shown unchanged.');
  assert.equal(button.getAttribute('aria-describedby'),'synthetic-help operation-error','ERROR_RELATIONSHIP_ORACLE: the control that started a failed action must be described by the visible error and keep its own help.');
  assert.equal(button.getAttribute('aria-invalid'),null,'ERROR_RELATIONSHIP_ORACLE: an action control is not an invalid field.');
  ui.announce('saved');assert.equal(button.getAttribute('aria-describedby'),'synthetic-help','ERROR_RELATIONSHIP_RELEASE_ORACLE: the control stays described by an error that ended.');
  cases.push({caseId:'UI-ERROR-LINKED-TO-ITS-CONTROL-AND-VIEW-TABS-HAVE-ROLES',result:'PASS',tabs:tabs.length,invalidFieldLinked:true,actionControlLinked:true,relationshipReleased:true,boundary:'Generated markup and attribute stand-ins; assistive-technology speech is not asserted.'});
 }
 return cases;
}
// Record and result panel faults. Each restores one former presentation of the application source and must be rejected
// by the named oracle (the fault rows are run by verify-operator-action-lifecycle.mjs).
const panelFaults={
 'top-level-intent-count':["stageOneIntents=stageOneAccounting.flatMap(unit=>safe(unit?.extractedStatements))","stageOneIntents=safe(stageOneCaptured?.extractedStatements)"],
 'diff-records-behind-toggles':["entry.projectRow?entry.projectRow(item):item,entry.inline)","entry.projectRow?entry.projectRow(item):item)"],
 'long-diff-starts-closed':["details('Proposal diff',rows,true,projectRow,false,true)","details('Proposal diff',rows,!longProposal,projectRow,false,true)"],
 'regression-trusts-result-word':["established=x=>engine.effectiveDetermination('regressionExecutions',x,null,current)==='SATISFIED'","established=x=>['SATISFIED','SUCCESS','PASSED','VIOLATED','FAILED','FAIL'].includes(String(engine.recordValue(x,'RESULT')||'').toUpperCase())"],
 'regression-definition-always-complete':["&&!engine.deferredDefinitionIssues(current,reg,'regressions').length?'COMPLETE':'INCOMPLETE'","&&!engine.deferredDefinitionIssues(current,reg,'regressions').length||true?'COMPLETE':'INCOMPLETE'"],
 'regression-panel-stage15-only':["function regressionLifecycleMarkup(n){if(n<15)return '';","function regressionLifecycleMarkup(n){if(n!==15)return '';"],
 'agent-statement-unlabelled':["details('Accepted agent data',agentStatementView(n))","details('Accepted agent data',s.agentData)"],
 'native-results-not-shown':["${nextActionMarkup(true,n)}${nativeResultMarkup(n)}","${nextActionMarkup(true,n)}"],
 'native-result-trusts-runtime-claim':["applicationDetermination:result.determination","applicationDetermination:engine.recordValue(record,'APPLICATION_DETERMINATION')"],
 'error-not-linked-to-control':["if(actionFailureNotice&&report?.id&&origin?.setAttribute){","if(false){"],
 'error-link-never-released':["const {node,text,html,className,hidden,release}=actionFailureNotice;release?.();","const {node,text,html,className,hidden,release}=actionFailureNotice;"],
 'view-tabs-without-role':['role="tab" aria-selected=','aria-selected=']
};
// Each panel fault restores one former presentation in the given prepared runtime; its outcome is reported for the
// caller's oracle table (verify-operator-action-lifecycle.mjs).
async function panelFaultOutcomes({appSource,sourceOverrides,runtime}){
 const faults=[];
 for(const [fault,[before,after]]of Object.entries(panelFaults)){
  assert.equal(appSource.split(before).length,2,'PANEL_FAULT_ANCHOR_ORACLE: '+fault);
  try{await verifyRecordAndResultPanels({appSource:appSource.replace(before,after),sourceOverrides,runtime});faults.push({fault,detected:false});}
  catch(error){faults.push({fault,detected:true,code:error?.code??null,message:String(error?.message??error)});}
 }
 return faults;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 let appSource=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),promptSource=fs.readFileSync(process.env.PROMPT_SOURCE||'prompt-engine.js','utf8');const fault=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8);
 if(fault==='generic-attachment-feedback'){const before='const attachmentIssues=safe(prepared.validation?.issues).filter(';assert.equal(appSource.split(before).length,2);appSource=appSource.replace(before,'const attachmentIssues=[].filter(');}
 else if(fault==='trust-release-label'){const before='function release(){const metrics=engine.releaseMetrics(current);';assert.equal(appSource.split(before).length,2);appSource=appSource.replace(before,"function release(){const metrics={...engine.releaseMetrics(current),determination:'ACCEPTED'};");}
 else if(fault==='untyped-independence-error'){const before="error.code='SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED';";assert.equal(promptSource.split(before).length,2);promptSource=promptSource.replace(before,'');}
 else if(Object.hasOwn(panelFaults,fault??'')){const [before,after]=panelFaults[fault];assert.equal(appSource.split(before).length,2,'PANEL_FAULT_ANCHOR_ORACLE: '+fault);appSource=appSource.replace(before,after);}
 else assert.equal(fault,undefined);
 console.log(JSON.stringify(await verifyOperatorSafetyFeedback({appSource,promptSource}),null,2));
}
