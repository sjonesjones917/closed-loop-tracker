import {isComponentInfrastructureFailure,isComponentProcessingFailure,fileFirstComponentFailure,VerifierInfrastructureError} from './test-file-first-components.mjs';
import {recoveryScopeSelected,recoveryScopeReport,assertRecoveryScopeReport} from './recovery-scope-contract.mjs';
const recoveryScope=recoveryScopeSelected(process.argv.slice(2));
import {runVerifier,assertDetectedFault} from './verify-conformance-regressions.mjs';
import {verifyRetainedHistoryOracles} from './verify-retained-history-oracles.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {deferredDefinitionRestorationFixture} from './test-fixtures.mjs';
import {appMarkup} from './test-app-markup.mjs';
const {createBrowserReadiness}=await import(process.env.OPERATOR_DRIVER_MODULE||'./operator-browser-driver.mjs');

// Execute the real UI bindings with a deliberately delayed storage boundary.
// The oracle is the operator contract: one action, immediate duplicate lockout,
// delayed progress only past the configured threshold, and usable controls after completion.
let source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
if(process.argv.includes('--fault=obsolete-recovery-control')){
 const before='setControlDisabled(undo,!previous);';
 assert(source.includes(before),'Recovery control fault anchor is missing');
 source=source.replace(before,'undo.disabled=!previous;');
}
if(process.argv.includes('--fault=overlapping-complete-exports')){
 const before='if(operatorActionInFlight)return operatorActionInFlight.promise;';
 assert(source.includes(before),'Complete-export duplicate fault anchor is missing');
 source=source.replace(before,"if(operatorActionInFlight&&label!=='Creating complete backup')return operatorActionInFlight.promise;");
}
if(process.argv.includes('--fault=incorrect-storage-persistence')){
 const before="health.persistent?'Persistent storage available.':'Browser storage available. Keep an exported backup.'";
 assert.equal(source.split(before).length-1,1,'Storage persistence fault anchor is missing');
 source=source.replace(before,"!"+before);
}
const workflowActionCall=source.slice(source.indexOf('function workflow(')).match(/\$\{(nextActionMarkup\([^}]+\))\}/)?.[1];
const cases=[];
// Choosing the already selected view does not leave it. Its current drafts and
// pending review stay visible, while ordinary navigation still captures History.
{
 const start=source.indexOf('async function navigateWithinVersion('),section=source.slice(start);
 const end=section.search(/^(?:async )?function presentRestoredVersion\(/m);
 assert(start>=0&&end>0,'NAVIGATION_OWNER_SOURCE_ORACLE');
 const r=createVerifierRuntime({});
 createVerifierRuntime.loadScript(r,fs.readFileSync('hash.js','utf8'),{filename:'hash.js'});
 vm.runInContext(`
 let current={job:{JOB_ID:'TEST'},revision:1,activeView:'Workflow',activeStage:30},draft='Exact unsaved performer observation',captures=0,arrivals=0,renders=0,entries=0;
 let handoffNavigationSequence=7,handoffReview={pending:true},replacementReview={pending:true};
 const views=['Overview','Workflow'],schema={STAGE_COUNT:30},historyState={activeId:'RETAINED-VIEW'};
 const captureView=()=>({drafts:{actor:{value:draft}},activeView:current.activeView,activeStage:current.activeStage});
 const captureCurrentView=async({arrival}={})=>{
  if(!arrival){captures++;return;}
  arrivals++;Object.assign(arrival,{view:captureView(),checkpointId:'ARRIVAL'});
 };
 let pushed=null,savedViewSignature=null;
 const displayedBrowserEntry=()=>({checkpointId:'RETAINED-VIEW'}),writeRetainedBrowserEntry=async(id,view)=>{entries++;pushed={id,view};return {entryId:'NEW-ENTRY'};};
 const render=()=>{renders++;draft='';},requestAnimationFrame=fn=>fn(),focusAfterAction=()=>{},$=()=>null,window={scrollTo(){}};
 ${section.slice(0,end)}
 globalThis.navigationDraftTest={navigate:navigateWithinVersion,state:()=>({draft,captures,arrivals,pushed,renders,entries,handoffNavigationSequence,handoffReview,replacementReview,view:current.activeView,stage:current.activeStage})};`,r);
 const t=r.navigationDraftTest;await t.navigate({activeView:'Workflow',activeStage:30});const same=t.state();
 assert.equal(same.draft,'Exact unsaved performer observation','NOOP_NAVIGATION_DRAFT_ORACLE');assert.equal(same.captures,1);assert.equal(same.renders,0);assert.equal(same.entries,0);assert.equal(same.handoffNavigationSequence,7);assert(same.handoffReview?.pending&&same.replacementReview?.pending);
 await t.navigate({activeView:'Overview',activeStage:30});const changed=t.state();assert.equal(changed.captures,2);assert.equal(changed.renders,1);assert.equal(changed.entries,1);assert.equal(changed.view,'Overview');assert.equal(changed.handoffReview,null);assert.equal(changed.replacementReview,null);
 assert.equal(same.arrivals,0);assert.equal(changed.arrivals,1);assert.equal(changed.pushed.id,'ARRIVAL');assert.equal(changed.pushed.view.activeView,'Overview');assert.equal(changed.pushed.view.drafts.actor.value,'');
 cases.push({caseId:'NOOP-NAVIGATION-PRESERVES-VISIBLE-DRAFT-AND-REVIEW',result:'PASS',ordinaryNavigationStillCapturesHistory:true});
}
if(process.argv.includes('--navigation-draft-only')){console.log(JSON.stringify({navigationDraftRetention:true,cases}));process.exit(0);}
// A deliberately blocked startup must let the browser verifier observe the
// destination document before application interactivity. Normal navigation
// still waits for the interactive application boundary.
{
 let loader='L0',interactiveWaits=0;
 const cdp={async send(method){
  if(method==='Page.getFrameTree')return {frameTree:{frame:{loaderId:loader}}};
  if(method==='Page.navigate'){loader=loader==='L0'?'L1':'L2';return {loaderId:loader};}
  throw new Error('Unexpected CDP command '+method);
 }};
 const wait=async(read,description)=>{
  if(description==='The destination document did not arrive'){const value=await read();assert.equal(value,true);return true;}
  if(description==='The application did not become interactive'){interactiveWaits++;return true;}
  throw new Error('Unexpected readiness wait '+description);
 };
 const readiness=createBrowserReadiness(cdp,async()=>true,{timeout:1000,wait});
 await readiness.navigate('Page.navigate',{url:'http://fixture.invalid/'},{waitForInteractive:false});
 assert.equal(interactiveWaits,0,'BLOCKED_STARTUP_NAVIGATION_ORACLE: blocked-startup observation was forced through interactive readiness');
 await readiness.navigate('Page.navigate',{url:'http://fixture.invalid/'});
 assert.equal(interactiveWaits,1,'Normal navigation stopped enforcing application interactivity.');
 cases.push({caseId:'BROWSER-BLOCKED-STARTUP-DOCUMENT-BOUNDARY',result:'PASS'});
}
// Execute the actual shared activation policy with supplied DOM observations.
// This proves decision/dispatch logic; real-browser layout remains mandatory.
{
 let driver=fs.readFileSync(process.env.OPERATOR_DRIVER_SOURCE||'operator-browser-driver.mjs','utf8');
 if(process.argv.includes('--fault=forced-operator-scroll')){
  const before="if(rect.top<top||rect.left<left||rect.bottom>bottom||rect.right>right)node.scrollIntoView({block:'nearest',inline:'nearest'});";
  assert.equal(driver.split(before).length-1,1,'Operator scroll fault anchor is missing');
  driver=driver.replace(before,"node.scrollIntoView({block:'center'});");
 }
 const start=driver.indexOf('async function click(selector)'),end=driver.indexOf('async function fill(',start);
 assert.ok(start>=0&&end>start,'The actual browser-driver control activation is required.');
 const helperStart=driver.indexOf('export async function activateOperatorControl('),helperEnd=driver.indexOf('// This starts its own disposable CI browser.',helperStart);
 const helper=helperStart<0?'':driver.slice(helperStart,helperEnd).replace('export async function','async function');
 const rect=(top,left=24,width=180,height=44)=>({top,left,width,height,bottom:top+height,right:left+width});
 for(const specimen of [
  {name:'visible centre',box:rect(310),scroll:false},
  {name:'visual viewport offset',box:rect(860),viewport:{offsetTop:87,offsetLeft:19,width:393,height:852,scale:1},scroll:false},
  {name:'scaled visual viewport uses CSS input',box:rect(240,100),viewport:{offsetTop:120,offsetLeft:40,width:260,height:400,scale:2},scroll:false},
  {name:'below visual viewport',box:rect(600,100),viewport:{offsetTop:120,offsetLeft:40,width:260,height:400,scale:2},scroll:true},
  {name:'visible at top edge',box:rect(0),scroll:false},
  {name:'visible at bottom edge',box:rect(808),scroll:false},
  {name:'pending focus before activation',box:rect(310),frameMotion:true,pendingFocus:true,scroll:true},
  {name:'partly above',box:rect(-12),scroll:true},
  {name:'partly below',box:rect(825),scroll:true},
  {name:'partly left',box:rect(310,-8),scroll:true},
  {name:'partly right',box:rect(310,380),scroll:true},
  {name:'inside closed disclosure',box:rect(210),disclosure:true,scroll:false},
  {name:'closed disclosure summary',box:rect(100),disclosure:true,summaryTarget:true,scroll:false},
  {name:'covered by sticky header',box:rect(70),obscuredUntilReveal:true,scroll:true},
  {name:'sticky header reveal on later frames',box:rect(70),obscuredUntilReveal:true,frameMotion:true,scroll:true},
  {name:'sticky panel covers viewport center',box:rect(70),obscuredUntilReveal:true,centerCovered:true,scroll:true},
  {name:'display none',box:rect(310),display:'none',reject:true},
  {name:'visibility hidden',box:rect(310),visibility:'hidden',reject:true},
  {name:'zero area',box:rect(310,24,0,0),reject:true},
  {name:'obstructed control',box:rect(310),obscured:true,reject:true},
  {name:'disabled control',box:rect(310),disabled:true,reject:true},
  {name:'inert control',box:rect(310),inert:true,reject:true},
  {name:'layout hides revealed control',box:rect(900),hideAfterReveal:true,reject:true}
 ]){
  const viewport=specimen.viewport||{offsetTop:0,offsetLeft:0,width:393,height:852,scale:1};
  const moves=[],events=[],inputEvents=[];let clicks=0,directClicks=0,opened=!specimen.disclosure,box={...specimen.box},pendingReveal=false,hidden=false,revealBlock;
  let focusFrames=specimen.pendingFocus?2:0,revealFrames=0,layoutFrames=0;
  const summary={disabled:false,parentElement:null,getBoundingClientRect:()=>rect(100),contains:n=>n===summary,click(){opened=true;disclosure.open=true;directClicks++;}};
  const disclosure={tagName:'DETAILS',open:false,parentElement:null,querySelector(){return summary;}};
  if(specimen.summaryTarget)summary.parentElement=disclosure;
  const control={disabled:Boolean(specimen.disabled),parentElement:specimen.disclosure?disclosure:null,contains:n=>n===control,closest:()=>specimen.inert?{}:null,
   getBoundingClientRect(){assert.ok(opened,'Visibility is measured after opening the target disclosure.');return box;},
   scrollIntoView(options){moves.push({...options});revealBlock=options.block;pendingReveal=true;revealFrames=2;},click(){clicks++;directClicks++;}};
  const target=specimen.summaryTarget?summary:control;
  const currentNode=()=>specimen.summaryTarget||specimen.disclosure&&!disclosure.open?summary:target;
  let covered=Boolean(specimen.obscuredUntilReveal);
  const finishReveal=()=>{box=rect(specimen.centerCovered&&revealBlock==='end'?852-box.height:specimen.obscuredUntilReveal?310:Math.max(viewport.offsetTop,Math.min(viewport.offsetTop+viewport.height-box.height,box.top)),Math.max(viewport.offsetLeft,Math.min(viewport.offsetLeft+viewport.width-box.width,box.left)),box.width,box.height);hidden=Boolean(specimen.hideAfterReveal);covered=Boolean(specimen.centerCovered&&revealBlock!=='end');pendingReveal=false;};
  // Interactivity does not settle a prior action's deferred focus or a reveal.
  // These controls move only on later browser frames, just as the native case.
  const animationFrame=callback=>setTimeout(()=>{layoutFrames++;if(focusFrames){focusFrames--;box=rect(focusFrames?900:930,box.left,box.width,box.height);}if(pendingReveal&&--revealFrames===0)finishReveal();callback(performance.now());},0);
  const dom=createVerifierRuntime({document:{querySelector:()=>target,elementFromPoint:()=>specimen.obscured||covered?{}:currentNode()},innerHeight:specimen.viewport?1000:852,innerWidth:specimen.viewport?500:393,visualViewport:specimen.viewport,scrollX:0,scrollY:0,requestAnimationFrame:animationFrame,getComputedStyle:()=>({visibility:specimen.visibility||'visible',display:hidden?'none':specimen.display||'block',opacity:'1'})});
  const idle=async()=>{if(pendingReveal&&!specimen.frameMotion)finishReveal();};
  const page={send:async(method,params)=>{assert.equal(method,'Input.dispatchMouseEvent','DRIVER_POINTER_AUTHORITY_ORACLE');assert.ok(!focusFrames&&!pendingReveal,'DRIVER_LAYOUT_SETTLEMENT_ORACLE: native activation preceded deferred focus or reveal completion: '+specimen.name);if(specimen.viewport){const hit=currentNode().getBoundingClientRect(),expectedX=(Math.max(viewport.offsetLeft,hit.left)+Math.min(viewport.offsetLeft+viewport.width,hit.right))/2-viewport.offsetLeft,expectedY=(Math.max(viewport.offsetTop,hit.top)+Math.min(viewport.offsetTop+viewport.height,hit.bottom))/2-viewport.offsetTop;assert.equal(params.x,expectedX,'DRIVER_VISUAL_VIEWPORT_INPUT_ORACLE: CSS x');assert.equal(params.y,expectedY,'DRIVER_VISUAL_VIEWPORT_INPUT_ORACLE: CSS y');}inputEvents.push(params);if(params.type==='mouseReleased'){if(specimen.summaryTarget){disclosure.open=!disclosure.open;opened=disclosure.open;clicks++;}else if(specimen.disclosure&&!disclosure.open){opened=true;disclosure.open=true;}else clicks++;}}};
  const click=Function('idle','evaluate','events','performance','assert','page',helper+driver.slice(start,end)+';return click;')(idle,async expression=>vm.runInContext(expression,dom),events,performance,assert,page);
  let rejection=null;try{await click('#current-action');}catch(error){rejection=error;}
  if(specimen.reject){
   assert.equal(clicks,0,'DRIVER_INTERACTABILITY_ORACLE: hidden or obstructed control was activated: '+specimen.name);
   assert.ok(rejection?.message.startsWith('DRIVER_INTERACTABILITY_ORACLE'),'DRIVER_INTERACTABILITY_ORACLE: rejection must identify the unavailable control: '+specimen.name);
   assert.equal(events.length,0,'DRIVER_INTERACTABILITY_ORACLE: rejected activation was recorded as success');
   assert.equal(inputEvents.length,0,'DRIVER_INTERACTABILITY_ORACLE: rejected activation sent input');
  }else{
   if(specimen.centerCovered)assert.equal(rejection,null,'DRIVER_STICKY_REVEAL_ORACLE: a sticky panel covering the viewport center must allow an ordinary reveal below it');
   if(rejection)throw rejection;
   if(specimen.summaryTarget){assert.equal(clicks,1,'DRIVER_SUMMARY_TOGGLE_ORACLE: the requested summary must toggle exactly once');assert.equal(disclosure.open,true,'DRIVER_SUMMARY_TOGGLE_ORACLE: the requested opening was immediately reversed');}
   assert.equal(clicks,1,'DRIVER_ACTIVATION_ORACLE: one selected control must be activated exactly once');
   assert.equal(directClicks,0,'DRIVER_POINTER_AUTHORITY_ORACLE: a DOM click is not native operator input');
   assert.equal(inputEvents.length,specimen.disclosure&&!specimen.summaryTarget?4:2,'DRIVER_POINTER_AUTHORITY_ORACLE: each activation needs one press/release pair');
   for(let index=0;index<inputEvents.length;index+=2){assert.equal(inputEvents[index].type,'mousePressed');assert.equal(inputEvents[index+1].type,'mouseReleased');assert.equal(inputEvents[index].x,inputEvents[index+1].x);assert.equal(inputEvents[index].y,inputEvents[index+1].y);}
   assert.equal(moves.length,specimen.centerCovered?2:specimen.scroll?1:0,'DRIVER_VIEW_PRESERVATION_ORACLE: activating an already visible control must not manufacture a new view: '+specimen.name);
   if(specimen.centerCovered)assert.deepEqual(moves,[{block:'center',inline:'nearest',behavior:'instant'},{block:'end',inline:'nearest',behavior:'instant'}],'DRIVER_STICKY_REVEAL_ORACLE: the native hit must follow bounded ordinary viewport reveals');
   if(specimen.scroll&&!specimen.obscuredUntilReveal)assert.deepEqual(moves,[{block:'nearest',inline:'nearest'}],'DRIVER_VIEW_PRESERVATION_ORACLE: an ordinary viewport reveal must not recenter the complete view');
   assert.equal(events.length,1,'One actual driver activation must retain one event.');
  }
  cases.push({caseId:'DRIVER-VIEW-PRESERVATION',class:specimen.name,result:'PASS',actualBrowser:false,scrollRequests:moves.length,layoutFrames,activations:clicks,nativeInputEvents:inputEvents.length,rejection:rejection?.message||null});
 }
}

// Run each existing caller's function with a controlled shared-policy boundary.
// A copied DOM-click implementation cannot satisfy this caller contract.
for(const file of ['verify-browser.mjs','verify-browser-extra.mjs','verify-mobile-stage-action.mjs']){
 const source=fs.readFileSync(file,'utf8'),start=source.indexOf('async function click(cdp,'),end=source.indexOf('\nasync function ',start+5);
 assert.ok(start>=0&&end>start,'DRIVER_CONSUMER_ORACLE: missing caller '+file);
 const invocations=[],cdp={fixture:file};
 const policy=async(channel,evaluate,idle,selector)=>{assert.equal(channel,cdp);await idle();assert.equal(await evaluate('CONTROLLED_QUERY'),'CONTROLLED_RESULT');invocations.push(selector);};
 const evaluate=async(channel,expression)=>{assert.equal(channel,cdp);return expression==='CONTROLLED_QUERY'?'CONTROLLED_RESULT':true;};
 const click=Function('activateOperatorControl','evalValue','evaluate','waitForIdle','assert',source.slice(start,end)+';return click;')(policy,evaluate,evaluate,async()=>{},assert);
 await click(cdp,'#controlled-target');
 assert.deepEqual(invocations,['#controlled-target'],'DRIVER_CONSUMER_ORACLE: '+file+' must use the shared observed pointer activation');
 cases.push({caseId:'DRIVER-CONSUMER-AUTHORITY',consumer:file,result:'PASS',actualBrowser:false});
}

if(process.argv.includes('--driver-activation-only')){console.log(JSON.stringify({operatorActivation:'PASS',cases,actualBrowser:false}));process.exit(0);}

async function runLifecycleUI(){
function node(id){return {id,disabled:false,hidden:true,textContent:'',isConnected:true,attrs:{},setAttribute(k,v){this.attrs[k]=String(v);},removeAttribute(k){delete this.attrs[k];},getAttribute(k){return this.attrs[k]??null;},focus(){},classList:{contains(){return false;},add(){},remove(){}},querySelector(){return null;}};}
const nodes=new Map(['project-picker','new-project','export-project','header-backup-project','import-project','import-file','save-prompt','app-operation-status','operation-label','app-live-status','app','storage-status','history-undo','project-history'].map(id=>['#'+id,node(id)]));
const frames=[];
const context=createVerifierRuntime({console,Event:class Event{},dispatchEvent(){},structuredClone,URL,Blob,TextDecoder,TextEncoder,crypto:globalThis.crypto,setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:fn=>frames.push(fn),
  document:{currentScript:null,querySelector:s=>nodes.get(s)||null,querySelectorAll:s=>s.includes('button')||s.includes('input')||s.includes('select')?[...nodes.values()].filter(n=>!['app','app-live-status','app-operation-status','operation-label','storage-status','project-history'].includes(n.id)):[]}});
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context);
vm.runInContext(source.slice(0,source.indexOf('globalThis.closedLoopAppReady=false;'))+`
  schema=globalThis.closedLoopWorkflowSchema;projectStore={HISTORY_LIMITS:{maxCheckpoints:2048}};
  globalThis.ui={
    bind:()=>wire(),
    historyAvailable:available=>{historyState={jobId:current.job.JOB_ID,entries:[],sessions:{},redo:[],undoId:available?'PREVIOUS-COMPLETE-VERSION':null};paintHistory();},
    select:stage=>{current={job:{JOB_ID:'DISPOSABLE-UI'},activeStage:stage,revision:0};},
    install:fn=>{addNew=fn;savePromptRecord=fn;render=()=>wire();},
    exports:fn=>{downloadProjectPackage=fn;render=()=>wire();},
    health:fn=>{projectStore={storageHealth:fn};globalThis.closedLoopStorageHealth=null;paintStorageHealth();},
    refreshHealth:()=>refreshStorageHealth(),
    humanControls:stage=>{current=globalThis.closedLoopCore.createBlankState('SYNTHETIC-HUMAN-CONTROLS');return humanStageMarkup(stage,false);},
    stageHelp:(action,stage,replacement=null)=>{current={job:{JOB_ID:'DISPOSABLE-UI'},activeStage:stage,stages:{[stage]:{status:'IN PROGRESS'}}};displayedStageAction=()=>action;(replacement?eval('('+replacement+')'):updateStageHelp)();},
    authorityControls:()=>{engine=globalThis.closedLoopWorkflowEngine;ingestion=globalThis.closedLoopResponseIngestion;current=globalThis.closedLoopCore.createBlankState('SYNTHETIC-AUTHORITY-CONTROL');const original=pendingProposal;pendingProposal=()=>({changes:[],humanAuthorityCandidates:[{temporaryKey:'synthetic-human-answer',label:'Reported audience',value:'Field technicians'}]});try{return proposalMarkup(1);}finally{pendingProposal=original;}},

    history:available=>{projectStore={HISTORY_LIMITS:{maxCheckpoints:2048}};historyState={entries:[],undoId:available?'SAVED-PREVIOUS':null};historyBrowseState=null;recoveryProjects=[];quarantinedProjects=[];paintHistory();},
    action:fn=>runOperatorAction('Restoring version',fn),
    markup:(action,stage=1)=>{
      current={job:{JOB_ID:'DISPOSABLE-UI',CURRENT_STATE:'IN PROGRESS',CURRENT_STAGE:String(stage)},activeStage:stage,stages:{[stage]:{status:'IN PROGRESS'}}};
      // The state shown beside the action is read through the workflow engine, as in the application.
      engine=globalThis.closedLoopWorkflowEngine;
      displayedStageAction=()=>action;nativeStage22Tests=()=>[{}];selectedOperation=()=> 'COMPLETE';
      stagePlanItems=()=>[{executionMode:'AI_REVIEW',operatorAction:'REVIEW'}];
      const call=${JSON.stringify(workflowActionCall)};
      if(!call)throw new Error('Workflow has no operational action rendering call');
      const markup=Function('nextActionMarkup','displayedStageAction','n','return '+call)(nextActionMarkup,displayedStageAction,stage);
      return {markup,purpose:stagePurposeMarkup(stage)};
    },
  };
})();`,context);
// The full journey already observed the stored project after exporting the
// request. Reuse that pre-operation observation, never a post-mutation cache.
// This runs the actual verifier control sequence with a bounded driver double;
// production acceptance and browser file transport remain separate gates.
{
 let journey=fs.readFileSync(process.env.OPERATOR_JOURNEY_SOURCE||'verify-complete-operator-journey.mjs','utf8');
 if(process.argv.includes('--fault=repeat-pre-ingestion-read')){
  const before='const before=observedBefore||await saved(),count=before.projectData.acceptedChanges.length';
  assert.equal(journey.split(before).length-1,1,'Pre-ingestion observation fault anchor is missing');
  journey=journey.replace(before,'const before=await saved(),count=before.projectData.acceptedChanges.length');
 }
 if(process.argv.includes('--fault=stale-post-ingestion-state')){
  const before='const observation=await saved({workflow:true}),after=observation.project;';
  assert.equal(journey.split(before).length-1,1,'Post-ingestion observation fault anchor is missing');
  journey=journey.replace(before,'const observation={project:before,workflow:[]},after=observation.project;');
 }
 const start=journey.indexOf('async function ingest('),end=journey.indexOf('async function external(',start);
 assert.ok(start>=0&&end>start,'The actual journey ingestion verifier is required.');
 for(const invalid of [false,true])for(const reuse of [true,false]){
  const request={jobId:invalid?'WRONG-PROJECT':'READ-BOUNDARY',operation:'COMPLETE',attachments:[]};
  const stored={job:{JOB_ID:'READ-BOUNDARY'},revision:4,projectData:{acceptedChanges:[{changeId:'PREVIOUS'}],rawResponses:[],responseValidations:[]}};
  const before=structuredClone(stored),report={operations:[]};let reads=0,selected;
  const saved=async({workflow=false}={})=>{reads++;const project=structuredClone(stored);return workflow?{project,workflow:[{stage:1,revision:project.revision}]}:project;};
  const browser={selectFiles:async(_selector,files)=>{selected=files[0].bytes;},
   click:async selector=>{
    if(selector==='#process-response-file'&&invalid)stored.projectData.responseValidations.push({valid:false});
    if(selector==='#accept-proposal'){stored.projectData.acceptedChanges.push({changeId:'ACCEPTED'});stored.projectData.rawResponses.push({completeRawResponse:selected.toString()});stored.revision++;}
   },exists:async selector=>selector==='#accept-proposal',evaluate:async()=>({validation:'Controlled failed acceptance',operation:'Controlled diagnostic'})};
  const ingest=Function('saved','browser','stage','report','assert','digest','preserveReport',journey.slice(start,end)+';return ingest;')(
   saved,browser,1,report,assert,bytes=>context.closedLoopHash.sha256Text(bytes.toString()),()=>{});
  const observedAfter=await ingest(request,{invalid,...(reuse?{observedBefore:before}:{})});
  if(!invalid){assert.deepEqual(observedAfter.project,stored,'JOURNEY_POST_OBSERVATION_ORACLE: continuation receives the independently verified post-action project');assert.equal(observedAfter.workflow[0].revision,stored.revision,'JOURNEY_POST_OBSERVATION_ORACLE: decisions belong to the same post-action version');}
  assert.equal(reads,reuse?1:2,'JOURNEY_READ_BOUNDARY_ORACLE: an unchanged pre-operation snapshot must not trigger another complete project read; the post-action observation is always fresh');
  assert.deepEqual(before.projectData.acceptedChanges,[{changeId:'PREVIOUS'}],'Pre-operation observations must remain unchanged.');
  assert.equal(report.operations.length,invalid?0:1,'The actual verifier must still distinguish rejection from committed acceptance.');
  cases.push({caseId:'JOURNEY-READ-BOUNDARY',invalid,reusedPreOperation:reuse,result:'PASS',actualBrowser:false,reads,freshPostActionRead:true});
 }
}

// Run the actual all-stage verifier loop with a bounded operation adapter.
// Only the verifier's observation reuse is under test here: it must consume
// fresh post-action results and discard them across another UI action.
{
 let journey=fs.readFileSync(process.env.OPERATOR_JOURNEY_SOURCE||'verify-complete-operator-journey.mjs','utf8');
 if(process.argv.includes('--fault=repeat-post-ingestion-read')){
  const before='const observed=nextObservedWorkflow||await saved({workflow:true})';
  assert.equal(journey.split(before).length-1,1,'Continuation observation fault anchor is missing');
  journey=journey.replace(before,'const observed=await saved({workflow:true})');
 }
 if(process.argv.includes('--fault=detached-workflow-decision')){
  const before='p=observed.project,{gate,action}=observed.workflow[0]';
  assert.equal(journey.split(before).length-1,1,'Workflow runtime fault anchor is missing');
  journey=journey.replace(before,'p=observed.project,gate=engine.gate(stage,p),action=engine.operationalNextAction(p,stage)');
 }
 const start=journey.indexOf('  for(stage=1;stage<=30;stage++){'),end=journey.indexOf('  for(const selected of ',start);
 assert.ok(start>=0&&end>start,'The complete existing operator loop is required.');
 for(const mode of ['external-observation','external-without-observation','application-command','reload']){
  const report={operations:[],stages:[]},complete=new Set();let selected=1,reads=0,revision=0;
  const state=()=>({activeStage:selected,revision,projectData:{acceptedChanges:[...complete]},stages:Object.fromEntries(Array.from({length:30},(_,i)=>[i+1,{status:complete.has(i+1)?'COMPLETE':'READY'}]))});
  const browser={fill:async(selector,value)=>{if(selector==='#stage-picker')selected=Number(value);},settle:async()=>{},visible:async()=>true,
   inspect:async()=>({synthetic:true}),reload:async()=>{},click:async selector=>{if(selector==='#confirm-stage-one'){complete.add(selected);revision++;}}};
  const owner={gate:(stage,p)=>({complete:p.stages[stage].status==='COMPLETE',reasons:[]}),
   operationalNextAction:(p,stage)=>({actionType:p.stages[stage].status==='COMPLETE'?'COMPLETE':mode==='application-command'?'CONFIRM_STAGE_ONE_INTENT':'EXTERNAL_AGENT_TOOL'}),
   recordValue:()=>true,recordsForCurrentScope:()=>[{}]};
  const detachedDecision=()=>assert.fail('JOURNEY_RUNTIME_AUTHORITY_ORACLE: JSON alone cannot re-establish the observed application workflow or artifact custody.');
  const engine={...owner,gate:detachedDecision,operationalNextAction:detachedDecision};
  const observation=()=>{const project=structuredClone(state());return {project,workflow:[{stage:selected,gate:owner.gate(selected,project),action:owner.operationalNextAction(project,selected)}]};};
  const saved=async({workflow=false}={})=>{reads++;return workflow?observation():structuredClone(state());};
  const external=async()=>{complete.add(selected);revision++;report.operations.push({stage:selected});return mode==='external-without-observation'?null:observation();};
  const run=Function('browser','engine','saved','external','report','assert','inspectPresentation','verifyCompletedStageProjection','preserveReport','captureOperationLatency','schema','console','mode',
   'return (async()=>{let stage=1,sequence=0,reloaded=mode!=="reload";'+journey.slice(start,end)+';return sequence;})();');
  await run(browser,engine,saved,external,report,assert,async()=>{},(p,stage)=>{assert.equal(p.stages[stage].status,'COMPLETE');return {verified:true};},()=>{},async()=>{},{},{log(){}},mode);
  const expected=mode==='external-observation'?30:mode==='reload'?33:60;
  assert.equal(reads,expected,'JOURNEY_CONTINUATION_READ_ORACLE: consume the verified post-operation snapshot only until another state-changing browser action: '+mode);
  assert.equal(report.stages.length,30,'All existing stage iterations must still finish.');
  cases.push({caseId:'JOURNEY-CONTINUATION-READS',mode,result:'PASS',actualBrowser:false,stages:report.stages.length,reads});
 }
}

async function paint(){for(let n=0;n<3;n++){const pending=frames.splice(0);pending.forEach(fn=>fn());await Promise.resolve();}}
for(const stage of [1]){
  let entered=0,release;
  const held=new Promise(resolve=>release=resolve);
  context.ui.select(stage);context.ui.install(async()=>{entered++;await held;});context.ui.bind();
  const first=nodes.get('#save-prompt').onclick();
  const duplicate=nodes.get('#save-prompt').onclick();
  await paint();
  assert.equal(entered,1,`Stage ${stage}: repeated click started another operation.`);
  assert.equal(nodes.get('#app-operation-status').hidden,true,`Stage ${stage}: sub-threshold action displayed a loading indicator.`);
  assert.equal(nodes.get('#save-prompt').disabled,true,`Stage ${stage}: repeated action remains enabled.`);
  await new Promise(resolve=>setTimeout(resolve,1510));await paint();
  assert.equal(nodes.get('#app-operation-status').hidden,false,`Stage ${stage}: over-threshold action has no visible loading indicator.`);
  assert.equal(nodes.get('#operation-label').textContent,'Working: current action',`Stage ${stage}: loading indicator is not bound to the actual action.`);
  release();await Promise.all([first,duplicate]);await paint();
  assert.equal(nodes.get('#save-prompt').disabled,false,`Stage ${stage}: successful completion left controls disabled.`);
  assert.equal(nodes.get('#app-operation-status').hidden,true,`Stage ${stage}: completed action still appears to run.`);
  cases.push({caseId:'UI-SHARED-ACTION-DUPLICATE',fixtureStage:stage,operation:'SAVE_INSTRUCTION',repeatedClicks:2,executions:entered,result:'PASS'});
}
// Execute the actual final backup/restore sequence with fixed, small bytes.
// Export once, import those bytes through the control, then observe fresh saved
// state. A second whole-History export is not a read and adds no acceptance proof.
{
 const journey=fs.readFileSync(process.env.OPERATOR_JOURNEY_SOURCE||'verify-complete-operator-journey.mjs','utf8');
 const functionStart=journey.indexOf('async function verifyFinalBackupRoundTrip(');
 const start=functionStart>=0?functionStart:journey.indexOf('  const before=await saved({backup:true}),backup=snapshot.file;');
 const end=functionStart>=0?journey.indexOf('\nasync function ingest(',start):journey.indexOf('  await captureOperationLatency();assert.equal(report.operationLatency.thresholdMs',start);
 assert.ok(start>=0&&end>start,'The actual final backup round trip must be executable.');
 const sequence=journey.slice(start,end)+(functionStart>=0?'\nawait verifyFinalBackupRoundTrip();':'');
 const bytes=Buffer.from('fixed exported backup bytes'),snapshot={file:{bytes,sha256:'verified-backup-digest'}},report={},phases=[],calls=[];
 const project={revision:10,historyActivationId:'BEFORE-IMPORT',job:{JOB_ID:'ROUNDTRIP'},projectData:{acceptedChanges:[{changeId:'accepted'}]},stages:Object.fromEntries(Array.from({length:30},(_,i)=>[i+1,{status:'COMPLETE'}]))};
 let exported=0,imported=false,reads=0,historyObserved=false,exportChecked=false,restoreChecked=false,currentRead=null,exportedProject=null,restoredRead=null;
 const retained={history:{entries:[{id:"first"},{id:"second"}],sessions:{session:{checkpointId:"first"}}}},exportedHistory={history:retained.history,bytes:[{id:"first",sha256:"first-byte-digest"}],report:{retainedPrefix:true}},restoredHistory={retainedPrefix:true,retainedSessions:true,retainedHistoryBytes:true};
 const restoredProject={...project,revision:11,historyActivationId:'AFTER-IMPORT'};
 const workflow=Object.keys(project.stages).map(stage=>({stage:Number(stage),gate:{complete:true},action:{actionType:'COMPLETE'}}));
 const saved=async({backup=false,workflow:includeWorkflow=false,stages=[]}={})=>{if(backup){assert.equal(historyObserved,true,'FINAL_BACKUP_HISTORY_OBSERVATION_ORACLE: observe the naturally accumulated History before export without changing its roots');exported++;calls.push('EXPORT');}else{assert.equal(imported,true,'Restore observation must follow the import control');reads++;calls.push('READ_RESTORED');}if(includeWorkflow){assert.deepEqual(stages,workflow.map(row=>row.stage));restoredRead=structuredClone(restoredProject);return {project:restoredRead,workflow:structuredClone(workflow)};}exportedProject=structuredClone(project);return exportedProject;};
 const browser={readProject:async()=>{calls.push('READ_CURRENT');currentRead=structuredClone(project);return currentRead;},selectFiles:async(selector,files)=>{assert.equal(selector,'#import-file');assert.deepEqual(files[0].bytes,bytes,'BACKUP_INPUT_BYTES_ORACLE: restore must select the actual exported bytes');calls.push('IMPORT');imported=true;}};
 // These are explicit sequence spies, not populated-family preservation proof.
 // The actual family owner separately verifies its independent content hashes.
 const canonicalBefore={fixture:'small-sequence-spy',jobId:'ROUNDTRIP'},canonicalExport={fixture:'small-sequence-spy',boundary:'DOWNLOADED_BACKUP'},canonicalRestore={fixture:'small-sequence-spy',boundary:'UI_IMPORTED_PROJECT'};
 const observeBackupCanonicalFamilies=current=>{assert.equal(current,currentRead,'FINAL_BACKUP_CANONICAL_BEFORE_INPUT_ORACLE');assert.deepEqual(current,project);assert.equal(exported,0);assert.equal(imported,false);calls.push('OBSERVE_CANONICAL_BEFORE');return canonicalBefore;};
 const verifyBackupCanonicalFamilies=(before,current,boundary)=>{assert.equal(before,canonicalBefore,'FINAL_BACKUP_CANONICAL_OBSERVATION_REUSE_ORACLE');if(boundary==='DOWNLOADED_BACKUP'){assert.equal(current,exportedProject,'FINAL_BACKUP_CANONICAL_EXPORT_INPUT_ORACLE');assert.equal(exported,1,'FINAL_BACKUP_OBSERVATION_ORACLE: canonical export verification requires exactly one complete export');assert.equal(imported,false,'FINAL_BACKUP_OBSERVATION_ORACLE: canonical export verification precedes import');calls.push('VERIFY_CANONICAL_EXPORT');return canonicalExport;}assert.equal(boundary,'UI_IMPORTED_PROJECT');assert.equal(current,restoredRead,'FINAL_BACKUP_CANONICAL_RESTORE_INPUT_ORACLE');assert.deepEqual(current,restoredProject);assert.equal(imported,true,'FINAL_BACKUP_OBSERVATION_ORACLE: canonical restore verification requires the completed import');assert.equal(reads,1,'FINAL_BACKUP_OBSERVATION_ORACLE: verify a fresh post-import stored project');calls.push('VERIFY_CANONICAL_RESTORE');return canonicalRestore;};
 const observeRetainedHistory=async (driver,current,{verifyBytes=false}={})=>{assert.equal(driver,browser);if(verifyBytes){assert.equal(imported,true);assert.equal(reads,1,'FINAL_BACKUP_OBSERVATION_ORACLE: actual fresh restored state must precede history byte observation');assert.deepEqual(current,restoredProject);calls.push('OBSERVE_RESTORED_HISTORY');return retained;}assert.deepEqual(current,project);calls.push('OBSERVE_CURRENT_HISTORY');historyObserved=true;return retained;};
 const verifyRetainedBackup=(before,file,{decoded}={})=>{assert.equal(before,retained);assert.equal(file,snapshot.file);assert.equal(decoded,snapshot.package);calls.push('VERIFY_HISTORY_EXPORT');exportChecked=true;return exportedHistory;};
 const verifyRetainedRestore=(expected,actual)=>{assert.equal(expected,exportedHistory);assert.equal(actual,retained);calls.push('VERIFY_HISTORY_RESTORE');restoreChecked=true;return restoredHistory;};
 await Function('saved','browser','snapshot','report','assert','schema','preserveReport','stage','sequence','observeRetainedHistory','verifyRetainedBackup','verifyRetainedRestore','observeBackupCanonicalFamilies','verifyBackupCanonicalFamilies','return (async()=>{'+sequence+'})();')(saved,browser,snapshot,report,assert,{STAGE_COUNT:30},()=>phases.push(report.currentOperation?.phase),31,133,observeRetainedHistory,verifyRetainedBackup,verifyRetainedRestore,observeBackupCanonicalFamilies,verifyBackupCanonicalFamilies);
 assert.equal(exportChecked,true,'FINAL_BACKUP_HISTORY_EXPORT_ORACLE: actual downloaded recovery bytes must be checked');
 assert.equal(restoreChecked,true,'FINAL_BACKUP_HISTORY_RESTORE_ORACLE: actual restored recovery bytes must be checked');
 assert.equal(exported,1,'FINAL_BACKUP_OBSERVATION_ORACLE: restored state must be read without exporting the complete history again');
 assert.equal(reads,1,'FINAL_BACKUP_OBSERVATION_ORACLE: verify a fresh post-import stored project');
 assert.deepEqual(report.backupRestore,{selectedSha256:snapshot.file.sha256,stagesPreserved:30,workflow,canonicalFamilies:{before:canonicalBefore,export:canonicalExport,restore:canonicalRestore},history:restoredHistory,activation:{beforeRevision:10,restoredRevision:11,beforeHistoryActivationId:'BEFORE-IMPORT',restoredHistoryActivationId:'AFTER-IMPORT',activatedNewRevision:true}});
 assert.deepEqual(phases,['FINAL_BACKUP_HISTORY_OBSERVATION','FINAL_BACKUP_EXPORT','FINAL_BACKUP_HISTORY_EXPORT_VERIFY','FINAL_BACKUP_IMPORT','FINAL_BACKUP_VERIFY','FINAL_BACKUP_HISTORY_RESTORE_VERIFY'],'FINAL_BACKUP_PHASE_ORACLE: an interruption must identify the actual final operation');
 assert.deepEqual(calls,['READ_CURRENT','OBSERVE_CANONICAL_BEFORE','OBSERVE_CURRENT_HISTORY','EXPORT','VERIFY_CANONICAL_EXPORT','VERIFY_HISTORY_EXPORT','IMPORT','READ_RESTORED','VERIFY_CANONICAL_RESTORE','OBSERVE_RESTORED_HISTORY','VERIFY_HISTORY_RESTORE'],'FINAL_BACKUP_SEQUENCE_DEPENDENCY_ORDER_ORACLE');
 cases.push({caseId:'FINAL-BACKUP-OBSERVATION',result:'PASS',actualBrowser:false,exports:exported,freshReads:reads,historyExportChecked:exportChecked,historyRestoreChecked:restoreChecked,phases,canonicalFamilySequenceChecked:true,canonicalFamilyContentProof:false,calls});
 const retainedOracles=await verifyRetainedHistoryOracles();cases.push(...retainedOracles.cases);
}
// The complete-export and backup controls share the same pending UI action.
// A second disabled control is not another queued operator request. Once that
// action finishes, a newly activated backup remains a separate valid action.
{
 const exportKinds=[];let releaseExport;
 const held=new Promise(resolve=>releaseExport=resolve);
 context.ui.select(1);context.ui.exports(async kind=>{exportKinds.push(kind);if(kind==='export')await held;});context.ui.bind();
 const first=nodes.get('#export-project').onclick(),duplicate=nodes.get('#header-backup-project').onclick();
 await paint();
 assert.deepEqual(exportKinds,['export'],'UI_EXPORT_DUPLICATE_ORACLE: two in-flight controls must execute one operator action');
 assert.equal(nodes.get('#export-project').disabled,true,'Complete export must remain disabled while it is pending.');
 assert.equal(nodes.get('#header-backup-project').disabled,true,'Backup must remain disabled while complete export owns the action.');
 releaseExport();await Promise.all([first,duplicate]);await paint();
 assert.deepEqual(exportKinds,['export'],'UI_EXPORT_DUPLICATE_ORACLE: a blocked backup must not silently queue after export');
 const second=nodes.get('#header-backup-project').onclick();await paint();await second;await paint();
 assert.deepEqual(exportKinds,['export','backup'],'A new backup action must execute after the earlier export completes.');
 assert.equal(nodes.get('#header-backup-project').disabled,false,'Completed backup must release its control.');
 cases.push({caseId:'UI-COMPLETE-EXPORT-CROSS-CONTROL-DUPLICATE',result:'PASS',simultaneousActivations:2,simultaneousExecutions:1,subsequentBackupExecuted:true});
}
// Execute the browser gate's actual completion predicate against the real
// asynchronous health painter. A copied obsolete label cannot hide until CI.
{
 let browserSource=fs.readFileSync(process.env.BROWSER_EXTRA_SOURCE||'verify-browser-extra.mjs','utf8');
 if(process.argv.includes('--fault=obsolete-storage-health-oracle')){
  const before="document.querySelector('#storage-status').textContent===(closedLoopStorageHealth?.persistent===true?'Persistent storage available.':closedLoopStorageHealth?.persistent===false?'Browser storage available. Keep an exported backup.':null)";
  assert.equal(browserSource.split(before).length-1,1,'Browser completion fault anchor is missing');
  browserSource=browserSource.replace(before,"/^Storage: (persistent|not persistent)/.test(document.querySelector('#storage-status').textContent)");
 }
 const anchor='await waitExpr(cdp,failHealth?',start=browserSource.indexOf(anchor);
 assert.ok(start>=0,'The existing browser health-completion predicate is required.');
 const end=browserSource.indexOf(',30000);',start);
 assert.ok(end>start,'The browser health wait must have its existing finite deadline.');
 const completionFor=Function('failHealth','return ('+browserSource.slice(start+'await waitExpr(cdp,'.length,end)+');');
 for(const persistent of [false,true])for(const failHealth of [false,true]){
  let releaseHealth,calls=0;
  const held=new Promise(resolve=>releaseHealth=resolve),health={persistent,usage:1024,quota:4096};
  context.ui.select(1);context.ui.health(async()=>{calls++;await held;if(failHealth)throw new Error('CONTROLLED_HEALTH_METADATA_FAILURE');return health;});
  const first=context.ui.refreshHealth(),coalesced=context.ui.refreshHealth();
  await paint();assert.equal(calls,1,'STORAGE_HEALTH_COALESCING_ORACLE: pending optional health calls must share one request');
  assert.equal(nodes.get('#storage-status').textContent,'Checking storage.');
  assert.equal(vm.runInContext(completionFor(failHealth),context),false,'STORAGE_HEALTH_BROWSER_ORACLE: unresolved health cannot satisfy the completed observation');
  const exports=[];context.ui.exports(async kind=>exports.push(kind));context.ui.bind();
  const exported=nodes.get('#export-project').onclick();await paint();await exported;await paint();
  const backedUp=nodes.get('#header-backup-project').onclick();await paint();await backedUp;await paint();
  assert.deepEqual(exports,['export','backup'],'Optional diagnostics must not own the completion of independent exports.');
  assert.equal(calls,1,'Exports must not start another pending health request.');
  releaseHealth();await Promise.all([first,coalesced]);await paint();
  const text=nodes.get('#storage-status').textContent;
  assert.equal(vm.runInContext(completionFor(failHealth),context),true,
   'STORAGE_HEALTH_BROWSER_ORACLE: the existing browser completion predicate rejected settled truthful production status: '+JSON.stringify({persistent,failHealth,text}));
  assert.equal(text,failHealth?'Storage status unavailable.':persistent?'Persistent storage available.':'Browser storage available. Keep an exported backup.',
   'STORAGE_HEALTH_TRUTH_ORACLE: a completed optional observation must report its actual persistence result');
  cases.push({caseId:'UI-OPTIONAL-HEALTH-BROWSER-COMPLETION',persistent,failHealth,healthCalls:calls,exports:exports.length,status:text,result:'PASS'});
 }
}
let failures=0;
context.ui.install(async()=>{failures++;throw new Error('Injected storage failure');});
const failed=nodes.get('#save-prompt').onclick();await paint();await failed;
assert.equal(nodes.get('#save-prompt').disabled,false,'Failure left the action disabled.');
assert.match(nodes.get('#app-live-status').textContent,/Injected storage failure/,'Failure was not announced.');
context.ui.install(async()=>{failures++;});
const retry=nodes.get('#save-prompt').onclick();await paint();await retry;
assert.equal(failures,2,'A failed action prevented its corrected retry.');
cases.push({caseId:'UI-ACTION-FAILURE-RETRY',result:'PASS'});
for(const initiallyAvailable of [false,true])for(const becomesAvailable of [false,true])for(const failsAfterUpdate of [false,true]){
 context.ui.history(initiallyAvailable);
 let observedWhilePending=false;
 const pending=context.ui.action(async()=>{
  context.ui.history(becomesAvailable);
  observedWhilePending=nodes.get('#history-undo').disabled;
  if(failsAfterUpdate)throw new Error('Injected failure after current History was rendered');
 });
 await paint();await pending;
 assert.equal(observedWhilePending,true,'HISTORY_CONTROL_STATE_ORACLE: a newly available Undo must stay disabled while restoration owns the controls');
 assert.equal(nodes.get('#history-undo').disabled,!becomesAvailable,'HISTORY_CONTROL_STATE_ORACLE: action completion restored obsolete Undo availability');
 assert.equal(nodes.get('#history-undo').hidden,!becomesAvailable,'History visibility must reflect the restored version');
 cases.push({caseId:'UI-HISTORY-CONTROL-STATE',initiallyAvailable,becomesAvailable,failsAfterUpdate,result:'PASS'});
}
for(const available of [true,false]){
 const undo=nodes.get('#history-undo');undo.disabled=available;
 let release;const held=new Promise(resolve=>release=resolve);
 context.ui.install(async()=>{context.ui.historyAvailable(available);await held;});
 const pending=nodes.get('#save-prompt').onclick();await paint();
 assert.equal(undo.disabled,true,'HISTORY_CONTROL_STATE_ORACLE: History repaint must keep its control disabled while the action is pending');
 release();await pending;await paint();
 assert.equal(undo.disabled,!available,'HISTORY_CONTROL_STATE_ORACLE: completed action restored obsolete Undo availability');
 cases.push({caseId:'UI-RECOVERY-AVAILABILITY-'+available,result:'PASS'});
}

// Execute the actual workflow's nextActionMarkup invocation, not a re-created
// argument. A false primary flag used to hide every control except confirmation.
// These are DOM-markup ownership checks; viewport geometry is checked by Chrome
// in verify-complete-operator-journey.mjs, not inferred from this VM.
const primaryControls=[
 ['CONTINUE_AGENT_CONVERSATION','Export instruction file','next-export-prompt-file',1],
 ['CONTINUE_AGENT_CONVERSATION','Continue conversation','next-export-prompt-file',1],
 ['AI_REVIEW','Export instruction file','next-export-prompt-file',23],
 ['EXTERNAL_AGENT_TOOL','Export instruction file','next-export-prompt-file',21],
 ['RUN_APP_TESTS','Run automatic tests','run-native-tests',22],
 ['CALCULATE_CONVERGENCE','Calculate convergence','calculate-stage18-convergence',18],
 ['CALCULATE_UNCHANGED_CONFIRMATION','Calculate confirmation','calculate-stage19-confirmation',19],
 ['CALCULATE_RELEASE','Calculate release','calculate-stage27-release',27],
 ['BUILD_EVIDENCE_CHAINS','Build evidence chains','build-evidence-chains',29],
 ['FREEZE_CANDIDATE','Freeze candidate','next-freeze-candidate',10],
 ['FREEZE_DELIVERY_CANDIDATE','Freeze delivery candidate','freeze-delivery-candidate',25],
 ['RESERVE_RUN_BATCH','Reserve ten runs','next-reserve-run-batch',11],
 ['BEGIN_UNCHANGED_CONFIRMATION','Begin unchanged confirmation','next-begin-unchanged-confirmation',19],
 ['FREEZE_BASELINE','Freeze baseline','next-freeze-baseline',20],
 ['REGISTER_PRODUCTION_CONTEXT','Register production context','next-register-production-context',21],
 ['RESERVE_PRODUCT_EXECUTION','Reserve product execution','next-reserve-product-execution',21],
 ['HUMAN_INSPECTION','Record observation','record-human-inspection',22],
 ['CONFIRM_STAGE_ONE_INTENT','Confirm captured intent','confirm-stage-one',1],
 ['CAPTURE_DELIVERY_INTENT','Record delivery intent','capture-delivery-intent',30],
 ['CALCULATE_TERMINAL','Calculate terminal state','calculate-stage30-terminal',30],
 ['EXPORT_PRE_DELIVERY_CHECKPOINT','Export recovery checkpoint','export-pre-delivery-checkpoint',30],
 ['EXPORT_OR_SHARE_AUTHORIZED_ARTIFACTS','Export authorized files','export-authorized-artifacts',30],
 ['AI_REVIEW','Download verification package','download-execution-package',23],
 ['EXTERNAL_SYSTEM','Download verification package','download-execution-package',22],
];
for(const [actionType,primaryButton,id,stage]of primaryControls){
 const action={actionType,primaryButton,heading:'Perform the current action',explanation:'LONG-EXPLANATION '.repeat(300),operation:'COMPLETE',filesToSend:[],filesToWithhold:[],expectedReturnFiles:[],canonicalStateChanged:true,acceptedChange:'ACCEPTED-1',downstreamInvalidated:[23],newPromptRequired:true};
 const {markup,purpose}=context.ui.markup(action,stage),combined=markup+purpose;
 const occurrences=[...combined.matchAll(/id="([^" ]+)"/g)].map(match=>match[1]);
 assert.equal(occurrences.filter(value=>value===id).length,1,`PRIMARY_ACTION_ORACLE: ${actionType} must own exactly one live primary control ${id}`);
 const regionStart=markup.indexOf('id="next-required-action"'),control=markup.indexOf('id="'+id+'"'),explanation=markup.indexOf('<div class="notice');
 assert.ok(regionStart>=0&&control>regionStart&&control<explanation,`PRIMARY_ACTION_ORACLE: ${actionType} buried the control after unbounded explanation`);
 assert.match(markup.slice(regionStart,control),/Current state:/,'Current state must be adjacent to the primary control');
 assert.match(markup.slice(regionStart,control),/Who acts:/,'Actor must be adjacent to the primary control');
 for(const label of ['Canonical State Changed','Accepted Change','Downstream Invalidated','New Prompt Required'])assert.ok(markup.includes(label),`Required outcome accounting was removed: ${label}`);
 assert.ok(markup.includes('Advanced action details'),'Audit disclosure must be retained');
 cases.push({caseId:'UI-WORKFLOW-PRIMARY-'+actionType,stage,control:id,...(recoveryScope?{primaryButton}:{}),uniqueControl:true,beforeLongDetails:true,result:'PASS'});
}
// The export control reads the displayed action's structured export fact at both of its sites: it says the stage
// files were already exported only when the displayed action records that, and never from a button label.
for(const [actionType,primaryButton,stage]of [['SELECT_RESPONSE_JSON_FILE','Select response JSON file',3],['CONTINUE_AGENT_CONVERSATION','Continue conversation',1],['EXTERNAL_AGENT_TOOL','Export instruction file',21]])for(const stageFilesExported of [false,true]){
 const {markup}=context.ui.markup({actionType,primaryButton,stageFilesExported,heading:'Perform the current action',explanation:'Synthetic action.',operation:'COMPLETE',filesToSend:[],filesToWithhold:[],expectedReturnFiles:[]},stage);
 assert.ok(markup.includes('id="next-export-prompt-file" data-operation="COMPLETE" type="button">Export stage files'+(stageFilesExported?' again':'')+'</button>'),'EXPORT_CONTROL_STATE_ORACLE: '+actionType+(stageFilesExported?' exported':' not exported'));
}
// "How to use this stage" follows the displayed structured action of the selected stage (specification 39.1 "What exact
// files do I send?"; 39.3: an application action has "No external prompt or JSON handoff"). The hand-off steps are shown
// only for an external hand-off, the only files listed are the ones that action names, and every other action gets one
// line saying it is not a hand-off. Browser visibility of the static guide keeps its browser owner.
{
 const guide=fs.readFileSync('index.html','utf8'),opening='<div id="stage-handoff-help">',container=guide.indexOf(opening),localLine=guide.indexOf('<p id="stage-local-help" hidden></p>'),fileRow=guide.indexOf('<li id="stage-artifact-help" hidden></li>'),close=guide.indexOf('</p></div></div></details></div>',container);
 assert.ok(container>=0&&guide.startsWith('<ol>',container+opening.length)&&localLine>=0&&localLine<container&&fileRow>container&&close>fileRow&&guide.split(opening).length===2,'STAGE_HELP_MARKUP_ORACLE');
 for(const sentence of ['Export the current stage file package shown by the application.','Select the exact response.json file returned by the agent in the application'])assert.ok(guide.indexOf(sentence)>container&&guide.indexOf(sentence)<close,'STAGE_HELP_MARKUP_ORACLE: the hand-off steps must be inside the hand-off container');
 const start=source.indexOf('function updateStageHelp(){'),end=source.indexOf('\n}\n',start)+2;assert.ok(start>=0&&end>start+2,'STAGE_HELP_OWNER_ORACLE');const owner=source.slice(start,end);
 const stageHelp=(replacement,action,stage)=>{
  const helpNodes=new Map(['stage-artifact-help','stage-handoff-help','stage-local-help'].map(id=>['#'+id,{id,hidden:id!=='stage-handoff-help',textContent:'',innerHTML:''}])),original=context.document.querySelector;
  context.document.querySelector=selector=>helpNodes.get(selector)||original(selector);try{context.ui.stageHelp(action,stage,replacement);}finally{context.document.querySelector=original;}
  const steps=helpNodes.get('#stage-handoff-help'),local=helpNodes.get('#stage-local-help'),files=helpNodes.get('#stage-artifact-help');return {steps:!steps.hidden,local:local.hidden?null:local.textContent,files:files.hidden?null:files.innerHTML};
 };
 const stageHelpFollowsAction=replacement=>{
  const named=[{artifactId:'ARTIFACT-1',filename:'supplied <b>one</b>.txt',sha256:'a'.repeat(64),role:'STAGE_ARTIFACT'},{artifactId:'ARTIFACT-2',filename:'second.pdf'}];
  for(const [actionType,stage]of [['CONTINUE_AGENT_CONVERSATION',1],['SELECT_RESPONSE_JSON_FILE',3],['AI_REVIEW',23],['EXTERNAL_AGENT_TOOL',21],['EXTERNAL_SYSTEM',22]]){
   const withFiles=stageHelp(replacement,{actionType,heading:'Synthetic hand-off',filesToSend:named},stage),withoutFiles=stageHelp(replacement,{actionType,heading:'Synthetic hand-off',filesToSend:[]},stage);
   assert.equal(JSON.stringify(withoutFiles),JSON.stringify({steps:true,local:null,files:null}),'STAGE_HELP_NAMED_FILES_ORACLE: '+actionType);
   assert.equal(JSON.stringify(withFiles),JSON.stringify({steps:true,local:null,files:'<strong>Files the current action names for this hand-off.</strong> supplied &lt;b&gt;one&lt;/b&gt;.txt; second.pdf'}),'STAGE_HELP_HANDOFF_ORACLE: '+actionType);
  }
  for(const [actionType,stage]of [['RUN_APP_TESTS',22],['CALCULATE_RELEASE',27],['ATTACH_REQUIRED_FILES',28],['FREEZE_CANDIDATE',10],['HUMAN_INSPECTION',22],['REVIEW_PROPOSAL',3],['BLOCKED',12],['COMPLETE',30]]){
   const observed=stageHelp(replacement,{actionType,heading:'Synthetic local action',filesToSend:named},stage);
   assert.equal(observed.steps,false,'STAGE_HELP_LOCAL_ORACLE: '+actionType+' shows the hand-off steps');
   assert.equal(observed.files,null,'STAGE_HELP_LOCAL_ORACLE: '+actionType+' lists files to send');
   assert.ok(String(observed.local).startsWith('Current action: Synthetic local action. This action is not an external hand-off: do not export or send stage files and do not select a response file for it.'),'STAGE_HELP_LOCAL_ORACLE: '+actionType+' has no local line');
  }
  // A finished stage that requires nothing is not a hand-off, whatever action type it retains.
  assert.equal(stageHelp(replacement,{actionType:'SELECT_RESPONSE_JSON_FILE',completedStage:true,heading:'Stage 02 is complete',filesToSend:[]},2).steps,false,'STAGE_HELP_LOCAL_ORACLE: finished stage shows the hand-off steps');
  // The finished stage keeps its re-export control, so its line must not tell the operator not to export.
  assert.ok(!String(stageHelp(replacement,{actionType:'SELECT_RESPONSE_JSON_FILE',completedStage:true,heading:'Stage 02 is complete',filesToSend:[]},2).local).includes('do not export'),'STAGE_HELP_LOCAL_ORACLE: finished stage line contradicts its re-export control');
 };
 stageHelpFollowsAction(null);
 for(const [id,oracle,before,after]of [
  ['handoff-steps-for-a-local-action','STAGE_HELP_LOCAL_ORACLE: RUN_APP_TESTS shows the hand-off steps','if(steps)steps.hidden=!handoff;','if(steps)steps.hidden=false;'],
  ['files-listed-for-a-local-action','STAGE_HELP_LOCAL_ORACLE: RUN_APP_TESTS lists files to send','names=action&&handoff?safe(action.filesToSend)','names=action?safe(action.filesToSend)'],
  ['files-not-taken-from-the-action','STAGE_HELP_NAMED_FILES_ORACLE: CONTINUE_AGENT_CONVERSATION',"row.hidden=!names.length;","names.push('Any artifact that may be needed');row.hidden=!names.length;"],
  ['file-name-markup-not-escaped','STAGE_HELP_HANDOFF_ORACLE: CONTINUE_AGENT_CONVERSATION',"${esc(names.join('; '))}","${names.join('; ')}"],
  ['finished-stage-told-not-to-export','STAGE_HELP_LOCAL_ORACLE: finished stage line contradicts its re-export control',"action.completedStage?`Current action","false?`Current action"]
 ]){assert.equal(owner.split(before).length-1,1,'STAGE_HELP_FAULT_ANCHOR_ORACLE: '+id);assert.throws(()=>stageHelpFollowsAction(owner.replace(before,after)),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes(oracle),'STAGE_HELP_INTENDED_FAULT_ORACLE: '+id);}
}
// Conditional independent review is selected by the production route owner,
// even though the registered operation has the generic execution name. Use the
// admitted archived fixture at its declared clock; these are presentation
// assertions, not fresh external review or predecessor-stage acceptance.
{
 const r=projectStoreRuntime(),fixture=await deferredDefinitionRestorationFixture(r,{family:'failureTests',executionStage:8}),p=fixture.p;
 const policy=r.prompts.deferredExecutionContextPolicy(p,8,'EXECUTE_FAILURE_TEST');
 assert.equal(policy.executionMode,'INDEPENDENT_AGENT_REVIEW','INDEPENDENT_REVIEW_GUIDANCE_FIXTURE_ORACLE');
 assert.equal(policy.requiresFreshConversation,true);assert.equal(policy.priorExportMayHaveExposedReviewContent,false);
 const html=appMarkup(r.runtime,p,{source,operations:{8:'EXECUTE_FAILURE_TEST'}}),start=html.indexOf('id="next-required-action"'),notice=html.indexOf('id="independent-review-context-guidance"'),button=html.indexOf('id="next-export-prompt-file"');
 assert.ok(start>=0&&notice>start&&button>notice,'INDEPENDENT_REVIEW_GUIDANCE_ORACLE: the selected conditional reviewer needs recovery guidance before the primary export control.');
 const warning=html.slice(notice,button);
 assert.match(warning,/Start a fresh independent reviewer conversation/,'INDEPENDENT_REVIEW_GUIDANCE_ORACLE');
 assert.match(warning,/has not received prior verifier conclusions, proposed corrections, or rejected response content/,'INDEPENDENT_REVIEW_GUIDANCE_ORACLE');
 assert.match(warning,/Prior responses and valid work remain in project History/,'INDEPENDENT_REVIEW_GUIDANCE_ORACLE');
 assert.doesNotMatch(warning,/earlier exported package may have included/,'INDEPENDENT_REVIEW_UNEXPORTED_GUIDANCE_ORACLE');
 const ordinary=appMarkup(r.runtime,p,{source,operations:{8:'COMPLETE'}});
 assert.doesNotMatch(ordinary,/id="independent-review-context-guidance"/,'INDEPENDENT_REVIEW_ORDINARY_CONTROL_ORACLE');
 cases.push({caseId:'UI-CONDITIONAL-INDEPENDENT-REVIEW-GUIDANCE',stage:8,operation:'EXECUTE_FAILURE_TEST',actualSelectedMode:policy.executionMode,freshConversationVisibleBeforeExport:true,unexportedExposureNeverClaimed:true,ordinaryAuthorControl:true,archivedFixtureClockUtc:fixture.archivedFixtureClockUtc,synthetic:true,actualBrowser:false,result:'PASS'});
}
// Replay the browser gate's actual selected-file setup through the production
// binding, filename policy, recovery artifact custody and import owner. The
// transport below is synthetic; layout and native worker delivery stay in CI.
{
 const browserSource=fs.readFileSync(process.env.BROWSER_EXTRA_SOURCE||'verify-browser-extra.mjs','utf8');
 const marker="console.log('extra:delayed-import-activity-preserves-layout');",start=browserSource.indexOf(marker),end=browserSource.indexOf("console.log('extra:native-worker-owned-inputs');",start);
 assert.ok(start>=0&&end>start,'The actual delayed-import browser case is required.');
 const setup=browserSource.slice(start,end).match(/await evalValue\(cdp,`([\s\S]*?)`\);/)?.[1];
 assert.ok(setup,'The delayed-import browser setup expression is required.');
 const observe=browserSource.slice(start,end).match(/const activityProof=await evalValue\(cdp,`([\s\S]*?)`\);/)?.[1];
 assert.ok(observe,'The actual delayed-import browser observation is required.');
 const r=projectStoreRuntime(),p=await r.store.writeProject(r.core.createBlankState('STARTUP-BROWSER-0'),{expectedProjectRevision:0,createOnly:true});
 const activityNodes=new Map(['app','app-operation-status','operation-label','app-live-status','operation-error','storage-status','import-file','project-picker','import-project'].map(id=>['#'+id,{...node(id),value:'',hasAttribute(key){return key in this.attrs;},getBoundingClientRect(){return {top:0,bottom:24,left:0,right:180,width:180,height:24};}}]));
 const delivered=[],requests=[],pending=new Map();let sequence=0,selected;
 class Worker{
  postMessage(message){
   requests.push(message);this.onmessage({data:{operationId:'UNRELATED',buildIdentity:message.buildIdentity,ok:true}});
   this.onmessage({data:{operationId:message.operationId,buildIdentity:message.buildIdentity,backupProgress:{schema:'closed-loop-backup-progress/1',sequence:1}}});
   void r.store.importPackage(...message.args).then(project=>this.onmessage({data:{...message,ok:true,project}}),error=>this.onmessage({data:{...message,ok:false,error}}));
  }
 }
 const worker=new Worker();worker.onmessage=event=>{delivered.push(event.data);const request=pending.get(event.data.operationId);if(!request||Object.hasOwn(event.data,'backupProgress'))return;pending.delete(event.data.operationId);event.data.ok?request.resolve(event.data.project):request.reject(event.data.error);};
 class DataTransfer{constructor(){this.files=[];this.items={add:file=>{assert.ok(file instanceof File,'DELAYED_IMPORT_VALID_SELECTION_ORACLE: a browser file selection requires a File.');this.files.push(file);}};}}
 const facade={...r.store,importPackage:async(blob,options)=>{const staged=await r.store.readPendingBackupImport(p.job.JOB_ID);selected=staged?{...staged,filename:staged.rawFilename}:null;return new Promise((resolve,reject)=>{const operationId='IMPORT-'+(++sequence);pending.set(operationId,{resolve,reject});worker.postMessage({method:'IMPORT_PACKAGE',operationId,buildIdentity:'ACTIVITY-TEST',args:[blob,options]});});}};
 Object.assign(r.runtime,{File,DataTransfer,Worker,history:{state:null},document:{currentScript:null,querySelector:s=>activityNodes.get(s)||null,querySelectorAll:s=>s==='button,input,select,textarea'?[activityNodes.get('#import-file')]:[]},getComputedStyle:()=>({display:'block',visibility:'visible'}),requestAnimationFrame:fn=>setTimeout(fn,0),scrollX:0,scrollY:0,scrollTo(){},closedLoopProjectStore:facade,__activityProject:p});r.runtime.window=r.runtime;
 vm.runInContext(source.slice(0,source.indexOf('globalThis.closedLoopAppReady=false;'))+`
  core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;projectStore=closedLoopProjectStore;current=__activityProject;projects=[current];
  captureCurrentView=async()=>{};refreshHistory=async()=>{historyState=await projectStore.historyList(current.job.JOB_ID);};writeBrowserEntry=()=>{};loadAcceptanceSession=async()=>{};refreshProjectStorage=async()=>{};recordCommittedBoundary=async()=>{};render=()=>wire();wire();
 })();`,r.runtime,{filename:'app-core.js:delayed-import-control'});
 try{
  await vm.runInContext(setup,r.runtime);
  for(let i=0;i<200&&typeof r.runtime.__releaseActivityReply!=='function'&&!r.runtime.__activityDone;i++)await new Promise(resolve=>setTimeout(resolve,5));
  const observation={requests:requests.length,held:typeof r.runtime.__releaseActivityReply==='function',done:r.runtime.__activityDone,notice:activityNodes.get('#app-live-status').textContent};
  if(requests.length)assert.ok(delivered.length===2&&delivered[0].operationId==='UNRELATED'&&delivered[1].operationId===requests[0].operationId&&delivered[1].backupProgress?.sequence===1,'DELAYED_IMPORT_CORRELATION_ORACLE: the delay must hold the selected successful import response and pass unrelated replies and import progress through.');
  assert.ok(observation.requests===1&&observation.held&&!observation.done,'DELAYED_IMPORT_VALID_SELECTION_ORACLE: the browser loading case must reach one valid pending import through its actual file binding: '+JSON.stringify(observation));
  assert.ok(selected&&selected.filename&&selected.byteSize===r.runtime.__activityPackage.size,'DELAYED_IMPORT_VALID_SELECTION_ORACLE: the selected backup must retain its filename and exact bytes.');
  assert.equal(selected.sha256,await r.runtime.closedLoopHash.sha256Bytes(r.runtime.__activityPackage));
  assert.deepEqual(new Uint8Array(await selected.blob.arrayBuffer()),new Uint8Array(await r.runtime.__activityPackage.arrayBuffer()),'DELAYED_IMPORT_EXACT_PENDING_BYTES_ORACLE');
  await new Promise(resolve=>setTimeout(resolve,1510));
  assert.equal(activityNodes.get('#storage-status').getAttribute('aria-busy'),'true','DELAYED_IMPORT_LOADING_ORACLE: a pending import past the threshold must show storage activity.');
  assert.equal(activityNodes.get('#app-operation-status').hidden,false,'DELAYED_IMPORT_LOADING_ORACLE: a pending import past the threshold must show operator progress.');
  assert.equal(activityNodes.get('#import-file').disabled,true,'DELAYED_IMPORT_LOADING_ORACLE: a pending import must retain its control lock.');
  assert.ok(Object.values(await vm.runInContext(observe,r.runtime)).every(Boolean),'DELAYED_IMPORT_LAYOUT_ORACLE: settled valid progress must pass the actual browser observation.');
  const status=activityNodes.get('#storage-status'),originalBox=status.getBoundingClientRect;let samples=0;
  status.getBoundingClientRect=()=>({...originalBox(),width:++samples<2?180:200});
  const shifted=await vm.runInContext(observe,r.runtime);
  assert.equal(shifted.width,false,'DELAYED_IMPORT_LAYOUT_ORACLE: the observation must reject a layout shift on a later frame.');
  status.getBoundingClientRect=originalBox;
  r.runtime.__restoreActivityWorker();r.runtime.__releaseActivityReply();r.runtime.__releaseActivityReply();await r.runtime.__activityImport;
  assert.equal(activityNodes.get('#storage-status').hasAttribute('aria-busy'),false,'Completed import must clear storage progress.');
  assert.equal(activityNodes.get('#app-operation-status').hidden,true,'Completed import must clear operator progress.');
  assert.equal(activityNodes.get('#import-file').disabled,false,'Completed import must release its control.');
  assert.equal(activityNodes.get('#import-file').value,'','Completed import must clear the selected control.');
  assert.match(activityNodes.get('#app-live-status').textContent,/project package imported and reloaded/,'Import must explicitly report completion.');
  assert.equal(await r.store.pendingBackupImportIdentity(p.job.JOB_ID),null,'DELAYED_IMPORT_PENDING_CONSUMED_ORACLE');
  assert.equal(delivered.filter(message=>message.operationId===requests[0].operationId&&message.ok===true).length,1,'DELAYED_IMPORT_RELEASE_ORACLE: a held import response must be delivered exactly once.');
  cases.push({caseId:'UI-DELAYED-IMPORT-BROWSER-SELECTION',result:'PASS',actualBrowser:false,requests:requests.length,selectedFilename:selected.filename,selectedByteSize:selected.byteSize,selectedSha256:selected.sha256,importReplies:1,unrelatedReplies:1,lateLayoutShiftRejected:true});
 }finally{r.runtime.__restoreActivityWorker?.();r.runtime.__releaseActivityReply?.();if(r.runtime.__activityImport)await r.runtime.__activityImport;}
}
// A preserved failed migration is not a healthy storage-success message.
context.ui.health(async()=>({persistent:false,migrationStatus:{status:'FAILED',message:'Unsupported project schema: future-project/9',originalPreserved:true}}));
await context.ui.refreshHealth();assert.match(nodes.get('#storage-status').textContent,/migration needs recovery.*has not removed the original browser data/i,'MIGRATION_FAILURE_VISIBLE_ORACLE');
cases.push({caseId:'UI-MIGRATION-FAILURE-STATUS',result:'PASS',actualBrowser:false,rawExportVerified:false});

// Sibling labels must name their controls, including the reported-human-answer
// confirmation route. Stages 10, 20 and 28 record their human decisions through
// their own registered controls (candidate freeze, baseline freeze, delivery
// intent; specification 36 Stage 10/20 "through the RECORD_HUMAN_DECISION command",
// Stage 28 "only from the exact current DELIVERY_CANDIDATE_SET_ID"). The generic
// free-text editor, which no gate reads and whose saving reopens a completed
// stage, is therefore not offered there; any control it did offer keeps its label.
// Actual fallback typing, native control behavior and persistence have their browser owner.
const genericHumanStageControls=render=>{const rows=[];for(const stage of [10,20,28]){
 const html=render(stage),controls=[...html.matchAll(/<input\b[^>]*id="([^"]+)"[^>]*data-human-stage-field="([^"]+)"/g)];
 assert.ok(context.closedLoopWorkflowSchema.humanStageFields(stage).length>0,'HUMAN_STAGE_CONTROL_FIXTURE_ORACLE: '+stage);
 assert.equal(controls.length,0,'HUMAN_STAGE_CONTROL_POPULATION_ORACLE: '+stage);
 assert.ok(!html.includes('data-human-stage-field')&&!html.includes('id="save-human-stage"'),'HUMAN_STAGE_CONTROL_POPULATION_ORACLE: '+stage);
 for(const [,id]of controls)assert.ok(html.includes('<label for="'+id+'">'),'HUMAN_STAGE_CONTROL_LABEL_ORACLE: '+stage);
 rows.push({caseId:'UI-HUMAN-STAGE-CONTROL-LABEL',stage,controls:controls.length,result:'PASS',actualBrowser:false});
}return rows;};
cases.push(...genericHumanStageControls(stage=>context.ui.humanControls(stage)));
// Stage 01 keeps its intake panel, and the former generic editor is rejected by the population oracle.
assert.match(context.ui.humanControls(1),/Human job intake/,'HUMAN_STAGE_INTAKE_RETAINED_ORACLE');
assert.throws(()=>genericHumanStageControls(stage=>'<div class="panel"><div class="field"><label for="human-stage-'+stage+'-SYNTHETIC">Synthetic</label><input id="human-stage-'+stage+'-SYNTHETIC" data-human-stage-field="SYNTHETIC" value=""></div><button id="save-human-stage">Save human decision/input</button></div>'),/HUMAN_STAGE_CONTROL_POPULATION_ORACLE: 10/,'HUMAN_STAGE_CONTROL_INTENDED_FAULT_ORACLE');
{
 const html=context.ui.authorityControls(),match=html.match(/<textarea\b[^>]*id="([^"]+)"[^>]*data-human-authority-confirmation="synthetic-human-answer"/);
 assert.ok(match,'HUMAN_AUTHORITY_CONTROL_ID_ORACLE');assert.ok(html.includes('<label for="'+match[1]+'">Reported audience</label>'),'HUMAN_AUTHORITY_CONTROL_LABEL_ORACLE');
 cases.push({caseId:'UI-HUMAN-AUTHORITY-CONTROL-LABEL',result:'PASS',actualBrowser:false});
}
if(recoveryScope){console.log(JSON.stringify(assertRecoveryScopeReport(recoveryScopeReport(cases)),null,2));process.exit(0);}
}

async function runLifecycleControls(){
// Each helper owns its VM/storage fixtures. Run independent controls in bounded
// processes while retaining the shared UI sequence and real threshold waits above.
// Positive helpers receive the exact in-memory source, including local fault modes.
const positiveControls=[
 ['backupImportStaging','test-backup-import-staging.mjs','verifyBackupImportStaging',{appSource:source}],
 ['backupStagingStore','test-backup-staging-store.mjs','verifyBackupStagingStore',{}],
 ['backupExtensionByteRetention','test-backup-extension-byte-retention.mjs','verifyBackupExtensionByteRetention',{}],
 ['backupExtensionBindingControls','test-backup-extension-binding-controls.mjs','verifyBackupExtensionBindingControls',{}],
 ['responseStagingRecoveryUI','test-response-staging-recovery-ui.mjs','verifyResponseStagingRecoveryUI',{appSource:source}],
 ['operatorSafetyFeedback','test-operator-safety-feedback.mjs','verifyOperatorSafetyFeedback',{appSource:source,withPanelFaults:true}]
];
const controlJobs=positiveControls.map(([name,script,entry,options])=>({name,script,entry,options}));
// Record and result panel presentations (the fault table is in test-operator-safety-feedback.mjs). They run inside the
// positive operator safety control, in the runtime its unfaulted panels just passed in; each fault must end in an
// assertion failure carrying its own oracle below.
controlJobs[positiveControls.findIndex(([name])=>name==='operatorSafetyFeedback')].panelFaults=[
 ['top-level-intent-count','STAGE01_PROPOSAL_INTENT_COUNT_ORACLE'],
 ['diff-records-behind-toggles','PROPOSAL_DIFF_INLINE_VALUES_ORACLE'],
 ['long-diff-starts-closed','PROPOSAL_DIFF_OPEN_ORACLE'],
 ['regression-trusts-result-word','REGRESSION_PANEL_ENGINE_DETERMINATION_ORACLE'],
 ['regression-definition-always-complete','REGRESSION_PANEL_DEFINITION_ORACLE'],
 ['regression-panel-stage15-only','REGRESSION_PANEL_STAGE_ORACLE'],
 ['agent-statement-unlabelled','AGENT_STATEMENT_LABEL_ORACLE'],
 ['native-results-not-shown','NATIVE_RESULT_PANEL_ORACLE'],
 ['native-result-trusts-runtime-claim','NATIVE_RESULT_DETERMINATION_ORACLE'],
 ['error-not-linked-to-control','ERROR_RELATIONSHIP_ORACLE'],
 ['error-link-never-released','ERROR_RELATIONSHIP_RELEASE_ORACLE'],
 ['view-tabs-without-role','VIEW_TAB_ROLE_ORACLE']
];
for(const [script,fault,oracle]of [
 ['test-backup-import-staging.mjs','permanent-backup-history','BACKUP_UI_CAPACITY_ORACLE'],
 ['test-backup-import-staging.mjs','empty-staging-identity','BACKUP_EMPTY_STAGING_ID_RECOVERY_ORACLE'],
 ['test-backup-staging-store.mjs','retain-consumed-input','BACKUP_STAGE_ATOMIC_CONSUME_ORACLE'],
 ['test-backup-staging-store.mjs','trust-staging-digest','BACKUP_STAGE_REHASH_ORACLE']
])controlJobs.push({group:'backup',script,fault,oracle});
for(const [fault,oracle]of [['missing-diagnostics','RESPONSE_RECOVERY_RENDER_ORACLE'],['stale-project','RESPONSE_RECOVERY_STALE_PROJECT_ORACLE'],['all-files-as-response','RESPONSE_RECOVERY_TYPED_ROUTE_ORACLE:RETURNED_FILE'],['repeat-stale-response','RESPONSE_RECOVERY_STALE_ROUTE_ORACLE:RESPONSE_STAGE_PROMPT_IDENTITY_MISMATCH']])controlJobs.push({group:'response',script:'test-response-staging-recovery-ui.mjs',fault,oracle});
for(const [fault,oracle]of [['generic-attachment-feedback','ATTACHMENT_LIVE_REGION_ORACLE'],['trust-release-label','RELEASE_RENDER_CONTRADICTION_ORACLE'],['untyped-independence-error','INDEPENDENCE_LIVE_REGION_ORACLE']])controlJobs.push({group:'safety',script:'test-operator-safety-feedback.mjs',fault,oracle});
const controlResults=new Array(controlJobs.length),controlErrors=new Array(controlJobs.length),controlRuns=new Array(controlJobs.length),panelFaultResults=[];
// Reduce lifecycle concurrency when running alongside the other file-first components.
const controlWorkerCount=process.argv.includes('--file-first-lifecycle-two-workers')?2:4;
let nextControl=0;
await Promise.all(Array.from({length:controlWorkerCount},async()=>{
 while(!controlController.signal.aborted&&nextControl<controlJobs.length){
  const index=nextControl++,job=controlJobs[index];
  try{
   const args=job.entry?['test-lifecycle-control-worker.mjs',job.script,job.entry]:[job.script,'--fault='+job.fault];
   const run=await runVerifier(process.execPath,args,{encoding:'utf8',timeout:60000,maxBuffer:1024*1024,signal:controlController.signal,...(job.entry?{input:JSON.stringify(job.options)}:{})});
   controlRuns[index]=run;
   if(job.entry){
    assert.equal(run.error,null,'Lifecycle positive control must execute: '+job.name);
    assert.equal(run.signal,null,'Lifecycle positive control must complete: '+job.name);
    assert.equal(run.status,0,'Lifecycle positive control must pass: '+job.name+'\n'+run.stderr);
    controlResults[index]=JSON.parse(run.stdout);
    if(job.panelFaults){
     const reported=controlResults[index].panelFaults;
     assert.deepEqual(reported.map(row=>row.fault),job.panelFaults.map(([fault])=>fault),'Operator safety panel faults must run exactly the listed faults');
     panelFaultResults.push(...job.panelFaults.map(([fault,oracle],at)=>{const row=reported[at];assert.ok(row.detected&&row.code==='ERR_ASSERTION'&&String(row.message).includes(oracle),'FAULT_RESULT_CLASSIFICATION_ORACLE: Operator safety feedback fault '+fault+' must end in an assertion failure with its specific oracle. '+JSON.stringify({oracle,...row}));return {fault,oracle,result:'DETECTED',errorCode:row.code,evidencePath:run.evidencePath};}));
    }
   }else{
    const label=job.group==='backup'?'Backup import staging fault ':job.group==='response'?'Response staging recovery UI fault ':'Operator safety feedback fault ';
    assertDetectedFault(run,job.oracle,label+job.fault);
    controlResults[index]={fault:job.fault,oracle:job.oracle,result:'DETECTED',exitCode:run.status,evidencePath:run.evidencePath};
   }
  }catch(error){controlErrors[index]=error;}
 }
}));
if(controlController.signal.aborted)throw new VerifierInfrastructureError('LIFECYCLE_CONTROL_CANCELLED');
const infrastructureRun=controlRuns.find(run=>run&&isComponentInfrastructureFailure(run));
if(infrastructureRun)throw fileFirstComponentFailure(infrastructureRun);
if(controlErrors.some((error,index)=>isComponentProcessingFailure(error,controlRuns[index])))throw new VerifierInfrastructureError('LIFECYCLE_CONTROL_PROCESSING_FAILED');
// Do not abandon live fault controls on the first assertion failure. All raw
// child evidence is settled before the original-order failure is propagated.
const controlError=controlErrors.find(Boolean);if(controlError)throw controlError;
return {controlResults,controlJobs,panelFaultResults};
}

// Independent child fixtures can execute during the real UI threshold waits.
// Both branches settle before cancellation, infrastructure or assertion failure escapes.
const controlController=new AbortController(),cancelControls=signal=>controlController.abort(signal),onControlTerm=()=>cancelControls('SIGTERM'),onControlInt=()=>cancelControls('SIGINT');
let controlResults,controlJobs,panelFaultResults;
if(recoveryScope){await runLifecycleUI();}
else{
 process.on('SIGTERM',onControlTerm);process.on('SIGINT',onControlInt);
 let settled;
 try{settled=await Promise.allSettled([runLifecycleUI(),runLifecycleControls()]);}
 finally{process.removeListener('SIGTERM',onControlTerm);process.removeListener('SIGINT',onControlInt);}
 if(controlController.signal.aborted)throw new VerifierInfrastructureError('LIFECYCLE_CONTROL_CANCELLED');
 const [ui,controls]=settled;
 if(controls.status==='rejected'&&controls.reason instanceof VerifierInfrastructureError)throw controls.reason;
 if(ui.status==='rejected')throw ui.reason;
 if(controls.status==='rejected')throw controls.reason;
 ({controlResults,controlJobs,panelFaultResults}=controls.value);
}
const [backupImportStaging,backupStagingStore,backupExtensionByteRetention,backupExtensionBindingControls,responseStagingRecoveryUI,operatorSafetyFeedback]=controlResults;
const resultsFor=group=>controlResults.filter((_,index)=>controlJobs[index].group===group);
const backupStagingFaults=resultsFor('backup'),responseStagingUIFaults=resultsFor('response'),operatorSafetyFeedbackFaults=[...resultsFor('safety'),...panelFaultResults];
cases.push(...backupImportStaging.cases,...backupStagingStore.cases.map(row=>({...row,caseId:'STORE-BACKUP-STAGING-'+row.caseId,result:row.passed?'PASS':'FAIL'})),...responseStagingRecoveryUI.cases,...operatorSafetyFeedback.cases);
console.log(JSON.stringify({schema:'closed-loop-executed-cases/1',synthetic:true,environment:'Node VM with delayed operation and frame boundary',scope:'Shared action binding and production workflow markup ownership; not browser layout or stage-by-stage file-transport acceptance.',backupImportStaging,backupStagingStore,backupExtensionByteRetention,backupExtensionBindingControls,backupStagingFaults,responseStagingRecoveryUI,responseStagingUIFaults,operatorSafetyFeedback,operatorSafetyFeedbackFaults,cases},null,2));
