import {runVerifier,assertDetectedFault} from './verify-conformance-regressions.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {storedArtifactBody,projectStoreRuntime} from './test-project-store-runtime.mjs';
const sourceHead='working candidate';
const sourceOverrides={};
const selectedCase=process.argv.find(value=>value.startsWith('--case='))?.slice(7)||null;
const selectedFault=process.argv.find(value=>value.startsWith('--fault='))?.slice(8)||null;
const restorationFaults=[
 ['unchecked-pending-browser-reference','COMMITTED-VIEW-CHECKPOINT-REUSE','next&&hash(next)===reference.sha256&&saved.pendingMutation.baseProjectSha256','next&&saved.pendingMutation.baseProjectSha256'],
 ['browser-draft-selector','RESTORATION-BROWSER-DRAFT-LOOKUP',null,null],
 ['pending-feedback','RESTORATION-WAIT-FEEDBACK','historyRestoreVisible=true;paintOperatorAction();', 'historyRestoreVisible=false;paintOperatorAction();'],
 ['swallowed-checkpoint','RESTORATION-FAILED-DEPARTURE-CHECKPOINT','if(captureError)throw captureError;','void captureError;'],
 ['owned-checkpoint','RESTORATION-OWNED-FIRST-FRAME-CHECKPOINT-FAILURE','if(pendingOwner?.captureFailure)throw pendingOwner.captureFailure;','void pendingOwner;'],
 ['early-capture-suppression','RESTORATION-OWNED-ACTION-BEFORE-FIRST-FRAME','await preceding;await pendingUi;','if(pendingUi)restoringHistory=true;await preceding;await pendingUi;'],
 ['native-path-mutation','RESTORATION-OWNED-NAVIGATION-BEFORE-FIRST-FRAME','if(historyRestoreController&&!restored)return null;','if(false)return null;'],
 ['pending-view-event','RESTORATION-PENDING-DESTINATION-VIEW','const canPreserveView=()=>Boolean(current&&!operatorActionInFlight&&!historyRestoreController&&!restoringHistory);','const canPreserveView=()=>Boolean(current&&!operatorActionInFlight&&!restoringHistory);'],
 ['separate-action','RESTORATION-EXCLUSIVE-UI-AUTHORITY','if(historyRestoreController)return historyRestoreTail;','void historyRestoreController;'],
 ['latest-draft-dropped','RESTORATION-ADMITTED-LATEST-DRAFT','const snapshot={jobId:current.job.JOB_ID,revision:current.revision,view:captureView(),entryId:displayedHistoryEntryId}', 'if(capturingViewPromise)return capturingViewPromise;const snapshot={jobId:current.job.JOB_ID,revision:current.revision,view:captureView(),entryId:displayedHistoryEntryId}'],
 ['popstate-departure-drop','RESTORATION-POPSTATE-DEPARTURE-DRAFT','const pendingCapture=captureCurrentView();void restoreHistoryVersion(', 'const pendingCapture=Promise.resolve();void restoreHistoryVersion('],
 ['wrong-native-owner','RESTORATION-FAILED-DESTINATION-PRESERVATION','entry?.closedLoopHistory&&entry.entryId===displayedHistoryEntryId?entry:null','entry?.closedLoopHistory?entry:null'],
 ['omitted-committed-view','RESTORATION-RAPID-FAILED-DESTINATION-COHERENCE','if(pendingRestoredPresentation?.project===current){','if(false){'],
 ['background-feedback','VIEW-CAPTURE-PENDING-FEEDBACK',"const capture=withStorageActivity('Saving draft and view',async()=>{","const capture=((label,work)=>work())('Saving draft and view',async()=>{"],
 ['startup-reload-restores','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','presented?.entryId&&presented.entryId!==entry.entryId&&','presented?.entryId&&'],
 ['startup-stale-view-drafts','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','if(stale&&!(work(facts.source)&&work(facts.source)===work(facts.active))){','if(false){'],
 ['startup-same-work-foreign-view','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','if(stale&&!(work(facts.source)&&work(facts.source)===work(facts.active))){','if(stale){'],
 ['startup-foreign-position','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','savedView={...active,...position,...(active&&','savedView={...active,...(active&&'],
 ['startup-unsaved-view-dropped','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','if(source&&!facts.hasSourceView){','if(false&&!facts.hasSourceView){'],
 ['startup-entry-unrecorded','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','displayedHistoryEntryId=entry.entryId;rememberPresentedEntry();return entry;','displayedHistoryEntryId=entry.entryId;return entry;'],
 ['startup-stale-record-kept','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','}catch{try{sessionStorage.removeItem(PRESENTED_ENTRY_KEY);}catch{}}}','}catch{}}'],
 ['startup-foreign-storage','STARTUP-RELOAD-KEEPS-ACTIVE-VERSION','await refreshHistory();await refreshProjectStorage();}','await refreshHistory();}'],
 ['startup-restored-entry-unrecorded','STARTUP-TRAVERSAL-KEEPS-PRESENTED-HEAD',' rememberPresentedEntry();finish();',' finish();'],
 ['startup-traversal-foreign-head','STARTUP-TRAVERSAL-KEEPS-PRESENTED-HEAD','presented.projectSha256&&presented.projectSha256===current.projectSha256','presented.projectSha256'],
 ['startup-damaged-project-unrecovered','STARTUP-RELOAD-RECOVERS-DAMAGED-PROJECT','if(!DAMAGED_PROJECT_CODES.has(error.code))throw error;damaged=true;','throw error;'],
 ['startup-unkept-input-silent','STARTUP-RELOAD-REPORTS-UNSTORED-PROJECT','if(unkept)reportActionFailure(','if(false)reportActionFailure('],
 ['statement-captured','PERFORMER-STATEMENT-NEVER-SAVED','&&!PERFORMER_STATEMENT_CONTROL_IDS.has(node.id);}',';}'],
 ['statement-applied','PERFORMER-STATEMENT-NEVER-SAVED','||PERFORMER_STATEMENT_CONTROL_IDS.has(node.id))continue;',')continue;'],
 ['view-version-per-capture','VIEW-HISTORY-HEADROOM','void captureCurrentView({coalesce,typed}).catch(reportActionFailure);','void captureCurrentView({typed}).catch(reportActionFailure);'],
 ['typed-control-not-named','VIEW-HISTORY-HEADROOM','isWorkflowDraftControl(event.target))preserveView(event.target);','isWorkflowDraftControl(event.target))preserveView();'],
 ['rewritten-form-named-as-typed','VIEW-HISTORY-HEADROOM',"await captureCurrentView({coalesce:true});}\n      catch(error){","await captureCurrentView({coalesce:true,typed:document.querySelector('#response-note')});}\n      catch(error){"],
 ['committed-view-not-named','VIEW-HISTORY-HEADROOM',' savedDraftView=committedView;\n',''],
 ['left-view-not-retained','VIEW-HISTORY-HEADROOM',"if(signature===savedViewSignature||inPlace&&'current:'+signature===savedViewSignature)continue;","if(signature===savedViewSignature||'current:'+signature===savedViewSignature)continue;"],
 ['stage-departure-coalesced','VIEW-HISTORY-HEADROOM','await captureCurrentView();const nextView=views.includes(activeView)','await captureCurrentView({coalesce:true});const nextView=views.includes(activeView)'],
 ['arrival-coalesced','VIEW-HISTORY-HEADROOM','const coalesced=inPlace&&viewKeepsPlace(savedDraftView,view),','const coalesced=inPlace,']
];
const r=projectStoreRuntime({sourceOverrides}),{runtime,store,core,engine,copy}=r,jobId='NAVIGATION-CONTROLLER';let project=core.createBlankState(jobId);engine.ensureShape(project);engine.recalculate(project);project=await store.writeProject(project,{expectedProjectRevision:0});await store.beginHistorySession('NAV-SESSION');
const entries=[],positions=[],errors=[];let cursor=-1;
runtime.AbortController=AbortController;runtime.structuredClone=copy;runtime.URL=URL;runtime.CSS={escape:String};runtime.location={href:'https://disposable.test/'};runtime.sessionStorage={getItem:()=>null,setItem(){}};
runtime.history={get state(){return entries[cursor]?.state||null;},pushState(state,_title,url){entries.splice(cursor+1);entries.push({state:structuredClone(state),url:String(url)});cursor=entries.length-1;runtime.location.href=String(url);},replaceState(state,_title,url){if(cursor<0){entries.push({});cursor=0;}entries[cursor]={state:structuredClone(state),url:String(url)};runtime.location.href=String(url);}};
const windowListeners=new Map(),documentListeners=new Map();runtime.window={scrollX:0,scrollY:0,scrollTo(x,y){positions.push([x,y]);this.scrollX=x;this.scrollY=y;},addEventListener(type,listener){windowListeners.set(type,listener);}};
const node={value:'',textContent:'',disabled:false,hidden:true,isConnected:true,focus(){},click(){},scrollIntoView(){},setAttribute(key,value){(this.attrs??={})[key]=String(value);},removeAttribute(key){if(this.attrs)delete this.attrs[key];},getAttribute(key){return this.attrs?.[key]??null;},classList:{add(){},remove(){}}};const nodes=new Map();runtime.document={currentScript:null,querySelector:selector=>{if(!nodes.has(selector))nodes.set(selector,{...node});return nodes.get(selector);},querySelectorAll:()=>[],addEventListener(type,listener){documentListeners.set(type,listener);},dispatchEvent(){}};runtime.requestAnimationFrame=callback=>queueMicrotask(callback);runtime.selected=project;runtime.navigationErrors=errors;
let source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');if(selectedFault&&selectedFault!=='browser-draft-selector'){const fault=restorationFaults.find(row=>row[0]===selectedFault);assert.ok(fault,'Unknown restoration fault');assert.equal(source.split(fault[2]).length-1,1,'Restoration fault must match exactly once');source=source.replace(fault[2],fault[3]);}if(process.env.CLOSED_LOOP_STARTUP_DRAFT_FAULT==='1'){const anchor='render();applySavedView(startupView);';assert.ok(source.includes(anchor),'Startup draft fault anchor missing');source=source.replace(anchor,'render();');}vm.runInContext(source.slice(0,source.indexOf('globalThis.closedLoopAppReady=false;'))+`
 core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;ingestion=closedLoopResponseIngestion;projectStore=closedLoopProjectStore;current=selected;projects=[current];
 render=()=>{};const realReportActionFailure=reportActionFailure;reportActionFailure=error=>{navigationErrors.push(error.code||error.message);realReportActionFailure(error);};loadAcceptanceSession=async()=>{};unloadInactiveProjects=()=>{};
 globalThis.navigationTest={resolveEntryView:materializeBrowserEntryView,rememberEntry:writeBrowserEntry,rememberRetained:writeRetainedBrowserEntry,initialize:initializeHistoryNavigation,navigate:navigateWithinVersion,restore:restoreHistoryVersion,restoreTail:()=>historyRestoreTail,save: persistReplacement,capture:captureView,capturePersist:captureCurrentView,clear:clearUnsavedResponse,saveFiles:saveFileSelection,readFiles:readFileSelection,current:()=>current,run:work=>runOperatorAction('Test operation',work),storeOverride:value=>{projectStore=value;},renderOverride:value=>{render=value;},committedBoundary:recordCommittedBoundary,replacementReviewOverride:value=>{replacementReview=value;},
  // A new document in the same tab: nothing in memory survives. The stored
  // projects are read again; selected is the project another tab opened last,
  // whose stored files startup totals before it reads the browser entry.
  storage:()=>projectStorage,
  reload:async(selected=current.job.JOB_ID)=>{current=await projectStore.readProject(selected);projects=[current,...(await projectStore.listProjectSummaries()).filter(project=>project.job.JOB_ID!==selected)];displayedHistoryEntryId=null;savedDraftView=null;savedViewSignature=null;pendingRestoredPresentation=null;if(typeof retainedBrowserView!=='undefined')retainedBrowserView=null;await refreshProjectStorage();await initializeHistoryNavigation();}};
})();`,runtime);
const ui=runtime.navigationTest,cases=[],note=name=>cases.push({name,result:'PASS'});
// A new document is handed its own copy of the browser entry it is loaded on.
const loadDocument=async selected=>{if(entries[cursor]?.state)entries[cursor].state=copy(entries[cursor].state);await ui.reload(selected);};
const formNodes=[{id:'review-choice',type:'select-one',value:'2',dataset:{}},{id:'response-note',type:'textarea',value:'Unsaved response note',dataset:{}},{id:'approved-check',type:'checkbox',value:'on',checked:false,dataset:{}},{id:'mobile-physical-device-assertion',type:'checkbox',value:'on',checked:false,dataset:{}}];
for(const form of formNodes){Object.setPrototypeOf(form,node);nodes.set('#'+form.id,form);}
const actionControl={...node,id:'test-action',hidden:false},controls=[actionControl,...formNodes];
runtime.document.querySelectorAll=selector=>selector==='#screen input,#screen textarea,#screen select'?formNodes:selector==='button,input,select,textarea'?controls:[];
runtime.window.scrollY=127.5;assert.doesNotThrow(()=>runtime.closedLoopHash.sha256Value(ui.capture()),'Ordinary select/textarea controls and subpixel scroll positions must produce a valid durable view');
assert.equal(ui.capture().drafts['#response-note'].value,'Unsaved response note');assert.equal(ui.capture().drafts['#approved-check'].checked,false);note('View capture accepts ordinary form controls and preserves subpixel scroll position');runtime.window.scrollY=0;
await ui.initialize();const startId=(await store.historyList(jobId)).activeId;
for(const stage of Object.keys(runtime.closedLoopWorkflowSchema.STAGE_CONTRACTS).map(Number)){const before=await store.readProject(jobId);await ui.navigate({activeStage:stage,activeView:'Workflow'});assert.equal(ui.current().activeStage,stage);assert.deepEqual(await store.readProject(jobId),before);}note('All registered stage selections preserve active project data');
let next=copy(ui.current());next.job.JOB_TITLE='First retained data';await ui.save(next);const firstId=(await store.historyList(jobId)).activeId;
next=copy(ui.current());next.job.JOB_TITLE='Second retained data';await ui.save(next);const secondId=(await store.historyList(jobId)).activeId,count=entries.length;
if(selectedCase){
 const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
 const outcome=promise=>promise.then(()=>({outcome:'RESTORED'}),error=>({outcome:'FAILED',code:error.code,message:error.message}));
 const settle=async()=>{for(let turn=0;turn<32;turn++)await Promise.resolve();};
 const thresholdMs=runtime.closedLoopOperationLatencyEvidence().thresholdMs;
 const state=()=>({busy:nodes.get('#app')?.getAttribute('aria-busy')||null,loadingVisible:nodes.get('#app-operation-status')?.hidden===false,controlsDisabled:controls.every(control=>control.disabled),title:ui.current().job.JOB_TITLE,errorVisible:nodes.get('#operation-error')?.hidden===false,errorText:nodes.get('#operation-error')?.textContent||''});
 const moveTo=checkpointId=>{const index=entries.findIndex(entry=>entry.state?.checkpointId===checkpointId);assert.ok(index>=0,'Recorded native destination exists');cursor=index;runtime.location.href=entries[cursor].url;return copy(entries[cursor]);};
 const retainViews=async()=>{const retained=[];for(const entry of (await store.historyList(jobId)).entries)retained.push({checkpointId:entry.id,view:await store.readHistoryView(jobId,entry.id)});return retained;};
 const holdCapture=({fail=false}={})=>{const entered=deferred(),held=deferred(),captures=[];let first=true;ui.storeOverride({...store,saveCheckpoint:async(...args)=>{if(first){first=false;entered.resolve();await held.promise;}if(fail)throw Object.assign(new Error('Unable to save the departing view'),{code:'CONTROLLED_CHECKPOINT_FAILURE'});const id=await store.saveCheckpoint(...args);captures.push({id,view:copy(args[1]?.view)});return id;}});return {entered:entered.promise,release:held.resolve,captures};};
 // One tab's session storage, kept across the reloads these startup cases model.
 // Its writes can be made to fail, as a full or blocked browser store does.
 const keepTabStorage=()=>{const values=new Map(),tab={failWrites:false};runtime.sessionStorage={getItem:key=>values.has(key)?values.get(key):null,setItem(key,value){if(tab.failWrites)throw new Error('Controlled session storage write failure');values.set(key,String(value));},removeItem(key){values.delete(key);}};return tab;};
 // The active version is what a reload must keep: its project, the version
 // History names active, and Redo. Recovery entries may only be appended.
 const storedVersion=async()=>{const stored=await store.readProject(jobId),history=await store.historyList(jobId);return {active:{title:stored.job.JOB_TITLE,revision:stored.revision,projectSha256:stored.projectSha256,activeId:history.activeId,redo:copy(history.redo)},generation:history.generation,retained:history.entries.map(row=>row.id)};};
 // Reloads the entry the tab presents and reports what the reload changed.
 const reloadEntry=async selected=>{const entry=copy(entries[cursor].state),before=await storedVersion(),reported=errors.length;formNodes[1].value='';runtime.document.querySelector('#app-live-status').textContent='';await loadDocument(selected);const after=await storedVersion();return {title:after.active.title,staleEntry:entry.checkpointId!==before.active.activeId,activeUnchanged:JSON.stringify(after.active)===JSON.stringify(before.active),appended:after.retained.filter(id=>!before.retained.includes(id)),removed:before.retained.filter(id=>!after.retained.includes(id)).length,generations:after.generation-before.generation,currentJob:ui.current().job.JOB_ID,currentIsActive:ui.current().projectSha256===after.active.projectSha256,sameEntry:entries[cursor].state.entryId===entry.entryId,entryNamesActive:entries[cursor].state.checkpointId===after.active.activeId,entryStage:entry.view.activeStage,stage:ui.current().activeStage,view:ui.current().activeView,linkStage:new URL(entries[cursor].url).searchParams.get('stage'),errors:errors.slice(reported),announced:nodes.get('#app-live-status')?.textContent||'',draft:formNodes[1].value};};
 const kept=(row,appended=0)=>row.activeUnchanged&&row.appended.length===appended&&row.removed===0&&row.generations===appended&&row.currentJob===jobId&&row.currentIsActive&&row.sameEntry&&row.entryNamesActive&&row.stage===row.entryStage&&row.linkStage===String(row.entryStage)&&row.view==='Workflow'&&row.errors.length===0&&row.announced!=='Saved version restored.';
 // Another writer: newer work, or only a view, saved while this tab is open.
 const savedElsewhere=async title=>{const external=copy(await store.readProject(jobId));external.job.JOB_TITLE=title;return store.writeProject(external,{expectedProjectRevision:external.revision});};
 const viewedElsewhere=async(change={})=>{const view=copy({...(await store.readHistoryView(jobId)),...change});return store.saveCheckpoint(jobId,{expectedProjectRevision:(await store.readProject(jobId)).revision,view});};
 const noteDraft=value=>({'#response-note':{value}});
 let expected,actual,passed=false;
 if(selectedCase==='COMMITTED-VIEW-CHECKPOINT-REUSE'){
  expected='An exact view already committed with the current project needs no second checkpoint; changed drafts, changed state, a failed refresh, and an uncommitted replacement still require draft persistence.';
  const captures=[],countedStore={...store,saveCheckpoint:async(...args)=>{captures.push(copy(args[1]));return store.saveCheckpoint(...args);}};ui.storeOverride(countedStore);
  await ui.capturePersist();const matchingViewWrites=captures.length;
  formNodes[1].value='A changed draft remains recoverable';await ui.capturePersist();const changedDraftWrites=captures.length-matchingViewWrites,changedDraft=(await store.readHistoryView(jobId)).drafts['#response-note'].value;
  let candidate=copy(ui.current());candidate.job.JOB_TITLE='A committed view with fresh identity';await ui.save(candidate);const afterCommit=captures.length;await ui.capturePersist();const repeatedCommittedViewWrites=captures.length-afterCommit;
  const validSha=ui.current().projectSha256;ui.current().projectSha256='f'.repeat(64);const beforeStale=captures.length;let staleError;try{await ui.capturePersist();}catch(error){staleError=error.code;}ui.current().projectSha256=validSha;const changedStateWrites=captures.length-beforeStale;
  ui.storeOverride({...countedStore,readHistoryPage:async()=>{throw Object.assign(new Error('Controlled committed History refresh failure'),{code:'CONTROLLED_HISTORY_REFRESH_FAILURE'});}});candidate=copy(ui.current());candidate.job.JOB_TITLE='Commit survived unavailable History refresh';await ui.save(candidate);ui.storeOverride(countedStore);const beforeRefreshRecovery=captures.length;await ui.capturePersist();const failedRefreshRecoveryWrites=captures.length-beforeRefreshRecovery,committedTitle=(await store.readProject(jobId)).job.JOB_TITLE;
  const pending=copy(ui.current());pending.job.JOB_TITLE='Unaccepted replacement must remain a draft';pending.projectData.userEntered.reviewDraftText='Large saved replacement '.repeat(12000);ui.replacementReviewOverride(copy({next:pending,impact:{requiresConfirmation:true,replaces:[],affected:[]},expectedProjectRevision:ui.current().revision}));const beforePendingCapture=captures.length;await ui.capturePersist();const pendingReplacementWrites=captures.length-beforePendingCapture,pendingReplacementTitle=(await store.readHistoryView(jobId)).pendingMutation?.next?.job?.JOB_TITLE;
  // Browsers may cap one pushState/replaceState payload. Only the committed
  // candidate moves out of the entry; typed screen values still travel with it.
  const compact=copy(runtime.history.state),entryBytes=Buffer.byteLength(JSON.stringify(compact)),candidateBytes=Buffer.byteLength(JSON.stringify(pending));
  assert.equal(compact.view.pendingMutation.next,null,'DURABLE_REVIEW_BROWSER_STATE_ORACLE');
  assert.equal(compact.pendingProject.checkpointId,compact.checkpointId);
  assert(entryBytes<10000&&candidateBytes>250000);
  const reopened=await ui.resolveEntryView(compact);
  assert.deepEqual(reopened.pendingMutation.next,pending);
  const inline={...compact,view:reopened};delete inline.pendingProject;assert.deepEqual(await ui.resolveEntryView(inline),reopened);
  const invalidReference=copy(compact);invalidReference.pendingProject.sha256='0'.repeat(64);
  await assert.rejects(ui.resolveEntryView(invalidReference),/could not be verified/,selectedCase+'_ORACLE: corrupted browser references must be refused');
  const changed=copy(reopened);changed.pendingMutation.next.job.JOB_TITLE='A genuinely unsaved change';
  ui.rememberEntry(compact.checkpointId,changed,{replace:true});
  assert.equal(runtime.history.state.view.pendingMutation.next.job.JOB_TITLE,changed.pendingMutation.next.job.JOB_TITLE);
  assert.equal(runtime.history.state.pendingProject,undefined);
  const previousWriter=runtime.history.replaceState;
  const sizeLimitedWriter=runtime.history.replaceState=function(entry,...args){
   if(JSON.stringify(entry).length>10000)throw Object.assign(new Error('Browser history state is too large.'),{name:'DataCloneError'});
   return previousWriter.call(this,entry,...args);
  };
  const originalNote=formNodes[1].value,largeNote='abcdefgh'.repeat(8192);
  formNodes[1].closest=selector=>selector==='#screen'?formNodes[1]:null;
  formNodes[1].value=largeNote;documentListeners.get('input')({target:formNodes[1]});
  // Joining the admitted capture must retain the exact field against an immutable checkpoint.
  await ui.capturePersist();const smallHeader=copy(runtime.history.state);
  const exactView=await store.readHistoryView(jobId,smallHeader.checkpointId,{originalCheckpoint:true});
  assert.equal(exactView.drafts['#response-note'].value,largeNote);
  assert.equal(smallHeader.view.drafts,undefined);
  assert.deepEqual(await ui.resolveEntryView(smallHeader),exactView);
  await assert.rejects(ui.resolveEntryView({...smallHeader,storedViewSha256:'0'.repeat(64)}),/does not match/);
  formNodes[1].value='';await loadDocument(jobId);
  assert.equal(formNodes[1].value,largeNote,'Native size fallback must restore the entire draft on reload');
  formNodes[1].value=originalNote;
  runtime.history.replaceState=previousWriter;
  // Undo a real canonical change back to a checkpoint that holds a proposed replacement.
  formNodes[1].value=largeNote;
  const beforeAccept=copy(ui.current()),accepted=copy(beforeAccept);accepted.job.JOB_TITLE='Accepted change before Undo';
  await ui.save(accepted);
  const prior=(await store.historyList(jobId)).undoId;assert(prior);
  await ui.restore(prior,{mode:'UNDO'});
  const afterUndo=ui.capture(),redo=(await store.historyList(jobId)).redo;assert(redo.length>0);
  assert(afterUndo.pendingMutation?.next,'UNDO_REBASED_REVIEW_FIXTURE_ORACLE');
  const immutable=await store.readHistoryView(jobId,prior,{originalCheckpoint:true});
  assert.notEqual(immutable.pendingMutation.baseProjectSha256,afterUndo.pendingMutation.baseProjectSha256);
  assert.notEqual(immutable.pendingMutation.next.revision,afterUndo.pendingMutation.next.revision);
  const hash=runtime.closedLoopHash.sha256Value,immediate=copy(runtime.history.state);
  assert.equal(immediate.pendingProject?.sha256,hash(immutable.pendingMutation.next),'UNDO_REBASED_REVIEW_SOURCE_ORACLE');
  const legacy=copy({...immediate,pendingProject:{jobId,checkpointId:prior,sha256:hash(afterUndo.pendingMutation.next)},view:{...afterUndo,pendingMutation:{...afterUndo.pendingMutation,next:null}}});
  assert.deepEqual(copy(await ui.resolveEntryView(legacy)),copy(afterUndo),'UNDO_LEGACY_OVERLAY_EXACT_ORACLE');
  const forged=copy(legacy);forged.view.pendingMutation.expectedProjectRevision--;
  await assert.rejects(ui.resolveEntryView(forged),/could not be verified/);
  let sourceReads=0;
  ui.storeOverride({...countedStore,readHistoryView:(...args)=>{sourceReads++;return store.readHistoryView(...args);}});
  const amended=copy(afterUndo);
  for(const value of ['typed first','typed again']){
   amended.drafts['#response-note'].value=value;
   await ui.rememberRetained(prior,amended,{replace:true},()=>true);
   assert.equal(runtime.history.state.view.drafts['#response-note'].value,value);
  }
  assert.equal(sourceReads,0,'UNDO_REBASED_REVIEW_REUSE_IMMUTABLE_SOURCE_ORACLE');
  runtime.history.replaceState=sizeLimitedWriter;
  amended.drafts['#response-note'].value='unsaved'.repeat(12000);
  await assert.rejects(ui.rememberRetained(prior,amended,{replace:true},()=>true),{name:'DataCloneError'});
  assert(sourceReads>0,'UNDO_CHANGED_DRAFT_CANNOT_REUSE_WHOLE_VIEW_ORACLE');
  ui.storeOverride(countedStore);
  await ui.capturePersist();const undoEntry=copy(runtime.history.state),beforeReloadErrors=errors.length;
  assert.equal(undoEntry.storedViewSha256,hash(immutable),'UNDO_REBASED_FULL_VIEW_SOURCE_ORACLE');
  await loadDocument(jobId);
  assert.deepEqual(errors.slice(beforeReloadErrors),[],'UNDO_REBASED_REVIEW_RELOAD_ORACLE');
  assert.deepEqual(copy(ui.capture().pendingMutation),copy(afterUndo.pendingMutation),'UNDO_REBASED_REVIEW_EXACT_ORACLE');
  assert.deepEqual(copy((await store.historyList(jobId)).redo),copy(redo),'UNDO_REBASED_REVIEW_REDO_ORACLE');
  assert(JSON.stringify(undoEntry).length<10000,'UNDO_REBASED_REVIEW_BOUNDED_ORACLE');
  assert.equal(formNodes[1].value,largeNote);
  runtime.history.replaceState=previousWriter;
  await ui.restore(redo.at(-1),{mode:'REDO'});
  assert.equal(ui.current().job.JOB_TITLE,accepted.job.JOB_TITLE,'UNDO_REBASED_REVIEW_REDO_RESTORE_ORACLE');
  await assert.rejects(ui.resolveEntryView(legacy),/could not be verified/);
  assert.deepEqual(copy(await ui.resolveEntryView(undoEntry)),copy(immutable));
  formNodes[1].value=originalNote;
  actual={entryBytes,candidateBytes,sizeLimitedEntryBytes:JSON.stringify(smallHeader).length,restoredDraftLength:largeNote.length,matchingViewWrites,changedDraftWrites,changedDraft,repeatedCommittedViewWrites,changedStateWrites,staleError,failedRefreshRecoveryWrites,committedTitle,pendingReplacementWrites,pendingReplacementTitle};
  passed=matchingViewWrites===0&&changedDraftWrites===1&&changedDraft===formNodes[1].value&&repeatedCommittedViewWrites===0&&changedStateWrites===1&&staleError==='STALE_PROJECT_REVISION'&&failedRefreshRecoveryWrites===1&&committedTitle==='Commit survived unavailable History refresh'&&pendingReplacementWrites===1&&pendingReplacementTitle==='Unaccepted replacement must remain a draft';
 }else if(selectedCase==='VIEW-SCROLL-COALESCING'){
  expected='A typed draft is saved at once. A continuous scroll then saves only its final view, as the current view of the active version; the explicit capture that follows retains that same view once; page departure flushes a pending position and draft immediately.';
  const captures=[],currentViewSaves=[],inFlight=new Set();ui.storeOverride({...store,saveCheckpoint:(...args)=>{captures.push(copy(args[1]?.view));currentViewSaves.push(args[1]?.coalesceView===true);const saving=store.saveCheckpoint(...args);inFlight.add(saving);const done=()=>inFlight.delete(saving);saving.then(done,done);return saving;}});
  const idle=async()=>{for(let quiet=0;quiet<4;){await new Promise(resolve=>setTimeout(resolve,5));quiet=inFlight.size?0:quiet+1;}};
  // The operator types the draft: the control's input event, as a browser sends it.
  formNodes[1].closest=selector=>selector==='#screen'?formNodes[1]:null;formNodes[1].value='Draft retained through scrolling';documentListeners.get('input')({target:formNodes[1]});await idle();
  const typedWrites=captures.length,typedDraft=copy(await store.readHistoryView(jobId)).drafts['#response-note'].value;
  for(let i=1;i<=120;i++){runtime.window.scrollY=i;windowListeners.get('scroll')();}
  const writesDuringGesture=captures.length-typedWrites;await new Promise(resolve=>setTimeout(resolve,230));await ui.capturePersist();
  const writesAfterGesture=currentViewSaves.slice(typedWrites).filter(Boolean).length,retainingWrites=captures.length-typedWrites-writesAfterGesture,savedPositions=captures.slice(typedWrites).map(view=>view.scrollY),first=copy(await store.readHistoryView(jobId));
  runtime.window.scrollY=999;windowListeners.get('scroll')();windowListeners.get('pagehide')();await ui.capturePersist();
  const departed=copy(await store.readHistoryView(jobId));
  actual={typedWrites,typedDraft,writesDuringGesture,writesAfterGesture,retainingWrites,savedPositions,first,departed};
  passed=typedWrites===1&&typedDraft===formNodes[1].value&&writesDuringGesture===0&&writesAfterGesture===1&&retainingWrites===1&&savedPositions.every(position=>position==='120')&&first.scrollY==='120'&&departed.scrollY==='999'&&departed.drafts['#response-note'].value===formNodes[1].value;
 }else if(selectedCase==='RESTORATION-WAIT-FEEDBACK'){
  expected='Restoration claims controls immediately, shows loading beyond the configured threshold, retains the admitted departing draft and activates the exact destination before releasing controls.';
  const hold=holdCapture();formNodes[1].value='Preserve this departing draft';const write=ui.capturePersist();await hold.entered;const destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));await settle();const immediate=state();await new Promise(resolve=>setTimeout(resolve,thresholdMs+50));const waiting=state();hold.release();await write;const result=await restore,finished=state(),retained=await retainViews(),latency=runtime.closedLoopOperationLatencyEvidence().samples.filter(sample=>sample.kind==='restoration').at(-1);
  actual={immediate,waiting,finished,result,latency,retainedDraft:retained.some(row=>row.view?.drafts?.['#response-note']?.value==='Preserve this departing draft')};
  passed=immediate.busy==='true'&&immediate.controlsDisabled&&waiting.loadingVisible&&waiting.controlsDisabled&&finished.busy===null&&!finished.loadingVisible&&!actionControl.disabled&&finished.title==='First retained data'&&actual.retainedDraft&&latency?.durationMs>=thresholdMs&&latency?.outcome==='COMPLETED';
 }else if(selectedCase==='RESTORATION-FAILED-DEPARTURE-CHECKPOINT'){
  expected='Failure to save a required departing checkpoint prevents activation and preserves the current project, draft and recovery history; an explicit failure releases loading and permits a successful retry.';
  const before=copy(await store.readProject(jobId)),historyBefore=copy(await store.historyList(jobId)),hold=holdCapture({fail:true});formNodes[1].value='This draft must remain reachable';const write=outcome(ui.capturePersist());await hold.entered;const destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));hold.release();const failedSave=await write,result=await restore,finished=state(),after=copy(await store.readProject(jobId)),historyAfter=copy(await store.historyList(jobId)),draft=formNodes[1].value;
  ui.storeOverride(store);await ui.capturePersist();const retry=await outcome(ui.restore(firstId,{view:destination.state.view}));
  actual={failedSave,result,finished,currentPreserved:JSON.stringify(before)===JSON.stringify(after),historyPreserved:JSON.stringify(historyBefore)===JSON.stringify(historyAfter),draft,retry,retriedTitle:ui.current().job.JOB_TITLE};
  passed=result.code==='CONTROLLED_CHECKPOINT_FAILURE'&&actual.currentPreserved&&actual.historyPreserved&&draft==='This draft must remain reachable'&&finished.errorVisible&&Boolean(finished.errorText)&&finished.busy===null&&!finished.loadingVisible&&!actionControl.disabled&&retry.outcome==='RESTORED'&&actual.retriedTitle==='First retained data';
 }else if(selectedCase==='RESTORATION-OWNED-ACTION-CHECKPOINT-FAILURE'){
  expected='A failed required draft checkpoint owned by an already pending action still prevents native restoration; handling the action error cannot turn that failed save into permission to discard the draft.';
  const before=copy(await store.readProject(jobId)),historyBefore=copy(await store.historyList(jobId)),hold=holdCapture({fail:true});let executions=0;formNodes[1].value='Unsaved draft before the owned action';const action=ui.run(async()=>{executions++;});await hold.entered;const destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view,pendingAction:action}));hold.release();await action;const result=await restore;
  actual={executions,result,currentPreserved:JSON.stringify(before)===JSON.stringify(await store.readProject(jobId)),historyPreserved:JSON.stringify(historyBefore)===JSON.stringify(await store.historyList(jobId)),draft:formNodes[1].value,finished:state()};passed=executions===0&&result.outcome==='FAILED'&&actual.currentPreserved&&actual.historyPreserved&&actual.draft==='Unsaved draft before the owned action'&&actual.finished.errorVisible&&actual.finished.busy===null;
 }else if(selectedCase==='RESTORATION-OWNED-ACTION-BEFORE-FIRST-FRAME'){
  expected='Native traversal arriving before an owned action reaches its first frame still preserves the departing draft, completes the owned action once, and activates the recorded destination without replacing the native forward path.';
  const frames=[];let held=true,executions=0;runtime.requestAnimationFrame=callback=>held?frames.push(callback):queueMicrotask(callback);formNodes[1].value='Draft present before the owned action first frame';const action=ui.run(async()=>{executions++;}),destination=moveTo(firstId),pathBefore=entries.map(entry=>entry.state.entryId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view,pendingAction:action}));held=false;for(const callback of frames.splice(0))queueMicrotask(callback);await action;const result=await restore,retained=await retainViews();
  actual={executions,result,retainedDraft:retained.some(row=>row.view?.drafts?.['#response-note']?.value==='Draft present before the owned action first frame'),nativePathPreserved:JSON.stringify(pathBefore)===JSON.stringify(entries.map(entry=>entry.state.entryId)),finished:state()};passed=executions===1&&result.outcome==='RESTORED'&&actual.retainedDraft&&actual.nativePathPreserved&&actual.finished.title==='First retained data'&&actual.finished.busy===null;
 }else if(selectedCase==='RESTORATION-OWNED-NAVIGATION-BEFORE-FIRST-FRAME'){
  expected='An already owned stage navigation completes once while native restoration preserves its complete Back/Forward path and all admitted drafts.';
  const frames=[];let held=true;runtime.requestAnimationFrame=callback=>held?frames.push(callback):queueMicrotask(callback);formNodes[1].value='Draft before pending stage navigation';const action=ui.run(()=>ui.navigate({activeStage:2})),destination=moveTo(firstId),pathBefore=entries.map(entry=>entry.state.entryId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view,pendingAction:action}));held=false;for(const callback of frames.splice(0))queueMicrotask(callback);await action;const result=await restore,retained=await retainViews();
  actual={result,retainedDraft:retained.some(row=>row.view?.drafts?.['#response-note']?.value==='Draft before pending stage navigation'),nativePathPreserved:JSON.stringify(pathBefore)===JSON.stringify(entries.map(entry=>entry.state.entryId)),finished:state()};passed=result.outcome==='RESTORED'&&actual.retainedDraft&&actual.nativePathPreserved&&actual.finished.title==='First retained data';
 }else if(selectedCase==='RESTORATION-OWNED-FIRST-FRAME-CHECKPOINT-FAILURE'){
  expected='Native restoration waits for required owned-action capture even before that capture begins; a failed save cannot discard the still-visible draft or activate the destination.';
  const frames=[];let held=true,executions=0;runtime.requestAnimationFrame=callback=>held?frames.push(callback):queueMicrotask(callback);const before=copy(await store.readProject(jobId)),historyBefore=copy(await store.historyList(jobId));ui.storeOverride({...store,saveCheckpoint:async()=>{throw Object.assign(new Error('Unable to save the departing view'),{code:'CONTROLLED_CHECKPOINT_FAILURE'});}});formNodes[1].value='Uncommitted first-frame draft';const action=ui.run(async()=>{executions++;}),destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view,pendingAction:action}));held=false;for(const callback of frames.splice(0))queueMicrotask(callback);await action;const result=await restore;
  actual={executions,result,currentPreserved:JSON.stringify(before)===JSON.stringify(await store.readProject(jobId)),historyPreserved:JSON.stringify(historyBefore)===JSON.stringify(await store.historyList(jobId)),draft:formNodes[1].value,finished:state()};passed=executions===0&&result.outcome==='FAILED'&&actual.currentPreserved&&actual.historyPreserved&&actual.draft==='Uncommitted first-frame draft'&&actual.finished.errorVisible;
 }else if(selectedCase==='RESTORATION-PENDING-DESTINATION-VIEW'){
  expected='Scroll events during pending restoration cannot change the recorded destination or admit a later departing view after the restoration owns navigation.';
  const hold=holdCapture();formNodes[1].value='A departing draft is not the destination view';const write=ui.capturePersist();await hold.entered;const destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));await settle();runtime.window.scrollY=17;windowListeners.get('scroll')();await new Promise(resolve=>setTimeout(resolve,230));const during=copy(entries[cursor]);hold.release();await write;const result=await restore,retained=await retainViews();
  actual={destination,during,after:copy(entries[cursor]),result,title:ui.current().job.JOB_TITLE,lateDepartureRetained:retained.some(row=>row.view?.drafts?.['#response-note']?.value==='A departing draft is not the destination view'&&row.view.scrollY==='17')};
  passed=JSON.stringify(destination)===JSON.stringify(during)&&JSON.stringify(destination)===JSON.stringify(actual.after)&&result.outcome==='RESTORED'&&actual.title==='First retained data'&&!actual.lateDepartureRetained;
 }else if(selectedCase==='RESTORATION-EXCLUSIVE-UI-AUTHORITY'){
  expected='A pending restoration owns UI operations; later activations cannot execute or enqueue separate work before or after it.';
  const hold=holdCapture();formNodes[1].value='Departing draft before queued restoration';const write=ui.capturePersist();await hold.entered;const destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));let executions=0;const later=ui.run(async()=>{executions++;});await settle();const during=executions;hold.release();await write;const result=await restore;await later;actual={during,executions,result,finished:state()};passed=executions===0&&result.outcome==='RESTORED'&&actual.finished.busy===null;
 }else if(selectedCase==='RESTORATION-ADMITTED-LATEST-DRAFT'){
  expected='The latest draft admitted behind an earlier checkpoint is durably retained before native navigation activates another version, and backup restoration retains its exact content.';
  const hold=holdCapture();formNodes[1].value='First admitted draft';const firstWrite=ui.capturePersist();await hold.entered;formNodes[1].value='Latest admitted draft before native Back';const latestWrite=ui.capturePersist(),destination=moveTo(firstId),restore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));hold.release();await Promise.all([firstWrite,latestWrite]);const result=await restore,retained=await retainViews(),latest=retained.find(row=>row.view?.drafts?.['#response-note']?.value==='Latest admitted draft before native Back');
  const fresh=projectStoreRuntime({sourceOverrides});await fresh.store.importPackage(await store.exportPackage(jobId));const imported=latest?await fresh.store.readHistoryView(jobId,latest.checkpointId):null;
  actual={result,captures:hold.captures,latest:latest||null,restoredBackupView:imported};passed=result.outcome==='RESTORED'&&Boolean(latest)&&JSON.stringify(imported)===JSON.stringify(latest.view);
 }else if(selectedCase==='RESTORATION-POPSTATE-DEPARTURE-DRAFT'){
  expected='Native Back/Forward captures the currently displayed draft at popstate before restoration takes ownership, then activates the recorded destination without replacing that destination entry.';
  formNodes[1].value='Draft present at native Back';const destination=moveTo(firstId),destinationBefore=copy(destination);windowListeners.get('popstate')({state:destination.state});await ui.restoreTail();const retained=await retainViews(),latest=retained.find(row=>row.view?.drafts?.['#response-note']?.value==='Draft present at native Back');
  actual={destinationBefore,destinationAfter:copy(entries[cursor]),latest:latest||null,currentTitle:ui.current().job.JOB_TITLE,finished:state()};passed=Boolean(latest)&&actual.currentTitle==='First retained data'&&JSON.stringify(destinationBefore)===JSON.stringify(actual.destinationAfter)&&actual.finished.busy===null;
 }else if(selectedCase==='RESTORATION-BROWSER-DRAFT-LOOKUP'){
  expected='The browser recovery oracle finds the exact retained draft of the real Project control, even when the operator selector differs from its durable ID selector.';
  const titleDraftSelector='#job-JOB_TITLE',latestDraft='Latest project title retained before Back';
  const titleControl={...node,id:'job-JOB_TITLE',type:'text',dataset:{job:'JOB_TITLE'},value:latestDraft};formNodes.push(titleControl);nodes.set(titleDraftSelector,titleControl);await ui.capturePersist();
  const destination=moveTo(firstId);await ui.restore(firstId,{view:destination.state.view,traversal:true});
  // Execute the actual browser gate's retained-view query against the production
  // store, not a parallel oracle or a source-text assertion.
  const verifier=fs.readFileSync('verify-browser-recovery.mjs','utf8'),query=verifier.match(/const retained=await browser\.evaluate\(`([\s\S]*?)`\);assert\.ok\(retained,'RESTORATION_BROWSER_LATEST_DRAFT_ORACLE'\)/)?.[1];
  assert.ok(query,'The browser retained-draft query is unavailable');
  const testedQuery=selectedFault==='browser-draft-selector'?query.replace('view?.drafts?.[${JSON.stringify(titleDraftSelector)}]',`view?.drafts?.['[data-job="JOB_TITLE"]']`):query;
  Object.assign(runtime,{jobId,latestDraft,titleDraftSelector});const expression=vm.runInContext('`'+testedQuery+'`',runtime);
  const retained=await vm.runInContext(expression,runtime);actual={retained:retained||null,titleDraftSelector,latestDraft};passed=retained?.view?.drafts?.[titleDraftSelector]?.value===latestDraft;
 }else if(selectedCase==='RESTORATION-FAILED-DESTINATION-PRESERVATION'){
  expected='After failed native restoration, edits remain durably bound to the still-displayed version; the rejected destination entry and its retained view stay intact.';
  const destination=moveTo(firstId),retainedBefore=await store.readHistoryView(jobId,firstId);ui.storeOverride({...store,restoreCheckpoint:async()=>{throw Object.assign(new Error('A controlled unavailable restoration read'),{code:'CONTROLLED_RESTORE_READ_FAILURE'});}});const result=await outcome(ui.restore(firstId,{view:destination.state.view,traversal:true}));ui.storeOverride(store);formNodes[1].value='Current draft edited after failed Back';runtime.window.scrollY=19;windowListeners.get('scroll')();await new Promise(resolve=>setTimeout(resolve,230));await ui.capturePersist();
  actual={result,currentTitle:ui.current().job.JOB_TITLE,destinationBefore:destination,destinationAfter:copy(entries[cursor]),retainedView:await store.readHistoryView(jobId),targetViewUnchanged:JSON.stringify(retainedBefore)===JSON.stringify(await store.readHistoryView(jobId,firstId)),finished:state()};
  passed=result.code==='CONTROLLED_RESTORE_READ_FAILURE'&&actual.currentTitle==='Second retained data'&&JSON.stringify(destination)===JSON.stringify(actual.destinationAfter)&&actual.targetViewUnchanged&&actual.retainedView?.drafts?.['#response-note']?.value===formNodes[1].value&&actual.finished.errorVisible;
 }else if(selectedCase==='RESTORATION-RAPID-FAILED-DESTINATION-COHERENCE'){
  expected='When an earlier restore committed and a newer requested destination fails, visible data and view match the committed active version and the final failure is explicit.';
  let renderedTitle=ui.current().job.JOB_TITLE;ui.renderOverride(()=>{renderedTitle=ui.current().job.JOB_TITLE;});const committed=deferred(),held=deferred();ui.storeOverride({...store,restoreCheckpoint:async(...args)=>{const result=await store.restoreCheckpoint(...args);if(args[1]===firstId){committed.resolve();await held.promise;}return result;}});const destination=moveTo(firstId),firstRestore=outcome(ui.restore(firstId,{traversal:true,view:destination.state.view}));await committed.promise;
  entries.push({state:{...copy(destination.state),entryId:'unavailable-native-entry',checkpointId:'unavailable-retained-version'},url:'https://disposable.test/?project='+jobId+'&version=unavailable-retained-version'});cursor=entries.length-1;runtime.location.href=entries[cursor].url;const failedEntry=copy(entries[cursor]),lastRestore=outcome(ui.restore('unavailable-retained-version',{traversal:true}));held.resolve();const restorations=await Promise.all([firstRestore,lastRestore]),stored=await store.readProject(jobId);
  actual={restorations,activeTitle:stored.job.JOB_TITLE,currentTitle:ui.current().job.JOB_TITLE,renderedTitle,restoredDraft:formNodes[1].value,expectedDraft:destination.state.view.drafts['#response-note'].value,failedEntryUnchanged:JSON.stringify(failedEntry)===JSON.stringify(entries[cursor]),finished:state(),latency:runtime.closedLoopOperationLatencyEvidence().samples.filter(sample=>sample.kind==='restoration')};
  passed=stored.job.JOB_TITLE==='First retained data'&&actual.currentTitle===stored.job.JOB_TITLE&&renderedTitle===stored.job.JOB_TITLE&&actual.restoredDraft===actual.expectedDraft&&restorations[1].outcome==='FAILED'&&actual.failedEntryUnchanged&&actual.finished.errorVisible&&actual.latency.at(-2)?.outcome==='COMPLETED'&&actual.latency.at(-1)?.outcome==='FAILED';
 }else if(selectedCase==='VIEW-CAPTURE-PENDING-FEEDBACK'){
  expected='A background durable draft save exceeding the configured threshold displays loading, records its measured duration, and clears its indicator after completion without disabling typing.';
  const hold=holdCapture();formNodes[1].value='A pending background draft';const capture=ui.capturePersist();await hold.entered;await new Promise(resolve=>setTimeout(resolve,thresholdMs+50));const visible={busy:nodes.get('#storage-status')?.getAttribute('aria-busy')||null,label:nodes.get('#storage-status')?.getAttribute('data-operation')||null,typingEnabled:!formNodes[1].disabled};hold.release();await capture;
  actual={visible,finishedBusy:nodes.get('#storage-status')?.getAttribute('aria-busy')||null,latency:runtime.closedLoopOperationLatencyEvidence().samples.filter(sample=>sample.kind==='storage'&&sample.label==='Saving draft and view').at(-1)||null};passed=visible.busy==='true'&&Boolean(visible.label)&&visible.typingEnabled&&actual.finishedBusy===null&&actual.latency?.durationMs>=thresholdMs&&actual.latency?.outcome==='COMPLETED';
 }else if(selectedCase==='STARTUP-RELOAD-KEEPS-ACTIVE-VERSION'){
  expected='Reloading the entry this tab already presents keeps the stored active version: its project, the version History names active and Redo are unchanged whether newer work or only a view was saved elsewhere, this tab committed without writing its entry, the entry was pushed after the last startup, the session record could not be written, or another project was selected elsewhere. The tab keeps its own stage. Drafts are shown only with the work, stage and view they were saved on, and a view the page had not finished saving is retained in History against its own version.';
  const tab=keepTabStorage();await loadDocument();
  const ownStage=ui.current().activeStage,otherStage=ownStage===3?4:3;
  // Another tab commits newer work and moves to another stage after this tab saved a draft on the older work.
  formNodes[1].value='Draft typed against the older work';await ui.capturePersist();
  await savedElsewhere('Independent tab work');await viewedElsewhere({activeView:'Workflow',activeStage:otherStage,scrollY:'55',drafts:noteDraft('Draft of the other writer')});
  const foreignCommit=await reloadEntry();
  // The other tab commits again and leaves a draft on the stage this tab shows.
  formNodes[1].value='Second draft typed against the older work';await ui.capturePersist();
  await savedElsewhere('Independent work on the same stage');await viewedElsewhere({activeView:'Workflow',activeStage:ownStage,drafts:noteDraft('Draft of the other writer on this stage')});
  const foreignCommitSameStage=await reloadEntry();
  // This tab commits, and the History refresh that writes its browser entry fails.
  formNodes[1].value='Draft committed with this tab\'s own work';await ui.capturePersist();ui.storeOverride({...store,readHistoryPage:async()=>{throw Object.assign(new Error('Controlled committed History refresh failure'),{code:'CONTROLLED_HISTORY_REFRESH_FAILURE'});}});
  const candidate=copy(ui.current());candidate.job.JOB_TITLE='Committed before its entry was written';await ui.save(candidate);ui.storeOverride(store);
  const unrecordedCommit=await reloadEntry();
  // Another tab saves only a view of the same work, with its own draft; the project head is unchanged.
  formNodes[1].value='Draft kept with the same work';await ui.capturePersist();
  await viewedElsewhere({scrollY:'321',drafts:noteDraft('Draft saved elsewhere')});
  const foreignView=await reloadEntry();
  // A stage selection pushes a new entry against the same head; a view is then saved elsewhere.
  await loadDocument();await ui.navigate({activeStage:otherStage,activeView:'Workflow'});
  await viewedElsewhere({scrollY:'654'});
  const pushedEntry=await reloadEntry();
  // The session record cannot be written when the next entry is pushed.
  await loadDocument();tab.failWrites=true;await ui.navigate({activeStage:ownStage,activeView:'Workflow'});tab.failWrites=false;
  await viewedElsewhere({scrollY:'987'});
  const unwrittenRecord=await reloadEntry();
  // The page wrote typing to its entry but had not finished saving it when newer work was saved elsewhere.
  const typedOn=(await store.readProject(jobId)).projectSha256;entries[cursor].state.view.drafts=noteDraft('Typed after the last checkpoint');
  await savedElsewhere('Work saved elsewhere after typing');
  const unsavedTyping=await reloadEntry(),recovered=[];
  for(const id of unsavedTyping.appended)recovered.push({projectSha256:(await store.historyList(jobId)).entries.find(row=>row.id===id).projectSha256,draft:(await store.readHistoryView(jobId,id))?.drafts?.['#response-note']?.value});
  // Another tab opens a different project; this tab's entry still names its own, whose stored file the panel totals.
  await store.putArtifact({artifactId:'STARTUP-RELOAD-STORED-FILE',jobId,blob:new Blob(['Stored with the reloaded project']),filename:'reloaded.txt',mediaType:'text/plain',lineage:{role:'FILE_SELECTION_RECOVERY',selectionKind:'response',stage:1}});
  let other=core.createBlankState('NAVIGATION-OTHER-TAB');engine.ensureShape(other);engine.recalculate(other);other=await store.writeProject(other,{expectedProjectRevision:0});
  const foreignSelection=await reloadEntry(other.job.JOB_ID),storedFiles=ui.storage().artifactCount;
  actual={ownStage,otherStage,foreignCommit,foreignCommitSameStage,unrecordedCommit,foreignView,pushedEntry,unwrittenRecord,unsavedTyping,typedOn,recovered,foreignSelection,storedFiles};
  passed=kept(foreignCommit)&&foreignCommit.staleEntry&&foreignCommit.title==='Independent tab work'&&foreignCommit.draft===''
   &&kept(foreignCommitSameStage)&&foreignCommitSameStage.staleEntry&&foreignCommitSameStage.draft==='Draft of the other writer on this stage'
   &&kept(unrecordedCommit)&&unrecordedCommit.staleEntry&&unrecordedCommit.title==='Committed before its entry was written'&&unrecordedCommit.draft==='Draft committed with this tab\'s own work'
   &&kept(foreignView)&&foreignView.staleEntry&&foreignView.draft==='Draft kept with the same work'
   &&kept(pushedEntry)&&pushedEntry.staleEntry&&pushedEntry.entryStage===otherStage
   &&kept(unwrittenRecord)&&unwrittenRecord.staleEntry&&unwrittenRecord.entryStage===ownStage
   &&kept(unsavedTyping,1)&&unsavedTyping.staleEntry&&unsavedTyping.title==='Work saved elsewhere after typing'&&unsavedTyping.draft===''&&recovered.length===1&&recovered[0].projectSha256===typedOn&&recovered[0].draft==='Typed after the last checkpoint'
   &&kept(foreignSelection)&&storedFiles===1;
 }else if(selectedCase==='STARTUP-TRAVERSAL-KEEPS-PRESENTED-HEAD'){
  expected='A document loaded on a retained entry other than the one this tab presented restores that entry only against the project head this tab last presented. The restored entry is then the presented one, so a second such traversal restores too. After independent work is saved elsewhere the same traversal restores nothing: the newer work stays active and the visited entry is bound to it.';
  keepTabStorage();await loadDocument();
  const traverse=async checkpointId=>{const destination=moveTo(checkpointId);runtime.document.querySelector('#app-live-status').textContent='';await loadDocument();const stored=await storedVersion();return {title:stored.active.title,currentTitle:ui.current().job.JOB_TITLE,activeId:stored.active.activeId,entryUnchanged:JSON.stringify(entries[cursor])===JSON.stringify(destination),announced:nodes.get('#app-live-status')?.textContent||''};};
  const restored=(row,title,checkpointId)=>row.title===title&&row.currentTitle===title&&row.activeId===checkpointId&&row.entryUnchanged&&row.announced==='Saved version restored.';
  const ownTraversal=await traverse(firstId),secondTraversal=await traverse(secondId);
  await savedElsewhere('Independent tab work');moveTo(firstId);
  const foreignHead=await reloadEntry();
  actual={ownTraversal,secondTraversal,foreignHead};
  passed=restored(ownTraversal,'First retained data',firstId)&&restored(secondTraversal,'Second retained data',secondId)&&kept(foreignHead)&&foreignHead.staleEntry&&foreignHead.title==='Independent tab work';
 }else if(selectedCase==='STARTUP-RELOAD-REPORTS-UNSTORED-PROJECT'){
  expected='Reloading an entry whose saved version History no longer retains keeps the active version. It reports nothing when the entry holds no input. When the entry holds input that was never saved, or the recovery save of unsaved input fails, the active version is still shown, nothing is laid over it, and exactly one report says the input could not be kept and why. Reloading an entry whose project was removed elsewhere leaves that project removed and its History unchanged, shows the selected project, binds the entry to it and reports exactly once that the project is no longer stored.';
  keepTabStorage();await loadDocument();
  const wrapper='The saved view could not be restored. Your current project is preserved and History is available. ',unkeptReport=reason=>wrapper+'What was entered on an earlier version in this tab could not be kept. '+reason;
  const keptReporting=(row,report)=>kept({...row,errors:[]})&&JSON.stringify(row.errors)===JSON.stringify([report]);
  entries[cursor].state.checkpointId='NO-LONGER-RETAINED';entries[cursor].state.view.drafts={};
  const unavailableVersion=await reloadEntry();
  // The same entry holds input the page never finished saving; no retained version can hold it.
  const lostInput='Entered on a version History no longer retains';
  entries[cursor].state.checkpointId='NO-LONGER-RETAINED';entries[cursor].state.view.drafts=noteDraft(lostInput);
  const unavailableInput=await reloadEntry();
  // Newer work is saved elsewhere and the recovery save of this tab's unsaved input fails.
  const unsavedInput='Entered before a failed recovery save';
  entries[cursor].state.view.drafts=noteDraft(unsavedInput);await savedElsewhere('Work saved elsewhere before a failed recovery save');
  ui.storeOverride({...store,saveCheckpoint:async()=>{throw Object.assign(new Error('Controlled recovery checkpoint failure'),{code:'CONTROLLED_CHECKPOINT_FAILURE'});}});
  const failedSave=await reloadEntry();ui.storeOverride(store);
  // Another tab removes this tab's project and selects another one.
  let other=core.createBlankState('NAVIGATION-OTHER-TAB');engine.ensureShape(other);engine.recalculate(other);other=await store.writeProject(other,{expectedProjectRevision:0});
  await store.removeProject(jobId);
  const removedHistory=JSON.stringify(await store.historyList(jobId)),entry=copy(entries[cursor].state),reported=errors.length;
  await loadDocument(other.job.JOB_ID);
  const removedProject={stored:await store.readProject(jobId),historyUnchanged:JSON.stringify(await store.historyList(jobId))===removedHistory,currentJob:ui.current().job.JOB_ID,sameEntry:entries[cursor].state.entryId===entry.entryId,entryJob:entries[cursor].state.jobId,entryNamesActive:entries[cursor].state.checkpointId===(await store.historyList(other.job.JOB_ID)).activeId,errors:errors.slice(reported),shown:nodes.get('#operation-error')?.textContent||''};
  const report='The saved view could not be restored. Your current project is preserved and History is available. Project '+jobId+' is no longer stored.';
  actual={unavailableVersion,unavailableInput,failedSave,removedProject,report};
  passed=kept(unavailableVersion)&&unavailableVersion.staleEntry
   &&keptReporting(unavailableInput,unkeptReport('That version is no longer retained in History.'))&&unavailableInput.staleEntry&&unavailableInput.draft!==lostInput
   &&keptReporting(failedSave,unkeptReport('Controlled recovery checkpoint failure'))&&failedSave.staleEntry&&failedSave.title==='Work saved elsewhere before a failed recovery save'&&failedSave.draft!==unsavedInput
   &&removedProject.stored===null&&removedProject.historyUnchanged&&removedProject.currentJob===other.job.JOB_ID&&removedProject.sameEntry&&removedProject.entryJob===other.job.JOB_ID&&removedProject.entryNamesActive&&JSON.stringify(removedProject.errors)===JSON.stringify([report])&&removedProject.shown===report;
 }else if(selectedCase==='STARTUP-RELOAD-RECOVERS-DAMAGED-PROJECT'){
  expected='Reloading an entry whose own project can no longer be read as stored, while another project is selected, restores the version the entry names from History, shows that project again and reports no failure. The recovery a reload gave a damaged project before reloads kept the active version is unchanged.';
  keepTabStorage();await loadDocument();
  let other=core.createBlankState('NAVIGATION-OTHER-TAB');engine.ensureShape(other);engine.recalculate(other);other=await store.writeProject(other,{expectedProjectRevision:0});
  const entry=copy(entries[cursor].state),reported=errors.length;let refusedReads=0;
  // The application's read of the stored copy fails its integrity check; History still retains the versions.
  ui.storeOverride({...store,readProject:async(id,...rest)=>{if(id===jobId){refusedReads++;throw Object.assign(new Error('Controlled stored project integrity failure'),{code:'PROJECT_INTEGRITY_FAILED'});}return store.readProject(id,...rest);}});
  runtime.document.querySelector('#app-live-status').textContent='';
  await loadDocument(other.job.JOB_ID);ui.storeOverride(store);
  const stored=await store.readProject(jobId);
  actual={refusedReads,currentJob:ui.current().job.JOB_ID,currentTitle:ui.current().job.JOB_TITLE,storedTitle:stored?.job.JOB_TITLE,currentIsStored:ui.current().projectSha256===stored?.projectSha256,sameEntry:entries[cursor].state.entryId===entry.entryId,entryJob:entries[cursor].state.jobId,errors:errors.slice(reported),announced:nodes.get('#app-live-status')?.textContent||''};
  passed=refusedReads>0&&actual.currentJob===jobId&&actual.currentTitle==='Second retained data'&&actual.storedTitle==='Second retained data'&&actual.currentIsStored&&actual.sameEntry&&actual.entryJob===jobId&&actual.errors.length===0&&actual.announced==='Saved version restored.';
 }else if(selectedCase==='PERFORMER-STATEMENT-NEVER-SAVED'){
  expected='The physical performer statement is never part of a captured view, ticked or not, while the other controls of the page are. A saved view that carries a ticked statement, as an imported or older view could, does not tick it when a document is loaded on it; the ordinary draft saved beside it is shown again.';
  keepTabStorage();await loadDocument();
  const statement=formNodes[3];statement.checked=true;formNodes[1].value='Entered beside the statement';
  const captured=Object.keys(ui.capture().drafts).sort();
  entries[cursor].state.view.drafts={...noteDraft('Shown again after the reload'),'#mobile-physical-device-assertion':{value:'on',checked:true}};
  statement.checked=false;formNodes[1].value='';const reported=errors.length;
  await loadDocument();
  actual={captured,tickedAfterReload:statement.checked,draftAfterReload:formNodes[1].value,errors:errors.slice(reported)};
  passed=JSON.stringify(captured)===JSON.stringify(['#approved-check','#response-note','#review-choice'])&&statement.checked===false&&formNodes[1].value==='Shown again after the reload'&&actual.errors.length===0;
 }else if(selectedCase==='VIEW-HISTORY-HEADROOM'){
  expected='Scroll stops, typing in a control and page departure are saved as the current view of the active version and add no History entry; so is the form as a project change leaves it, while it keeps every draft the change committed. The view is retained as one entry when it is left: by a project change (Undo returns to it), by opening another stage (the entry it leaves names the version that holds it, and the arrival is retained under its own), by a command that clears what it held, or by a render that rewrites what was typed or committed; the form as rendered is then its own entry, so History still shows the retained view for its entry. A view another tab saved as current is retained, never overwritten.';
  const saves=[],saveStages=[],inFlight=new Set(),tracked={...store,saveCheckpoint:(...args)=>{saves.push(args[1]?.coalesceView===true);saveStages.push(Number(args[1]?.view?.activeStage));const saving=store.saveCheckpoint(...args);inFlight.add(saving);const done=()=>inFlight.delete(saving);saving.then(done,done);return saving;}};ui.storeOverride(tracked);
  // Page events do not return their capture: wait until no save is running or queued.
  const idle=async()=>{for(let quiet=0;quiet<4;){await new Promise(resolve=>setTimeout(resolve,5));quiet=inFlight.size?0:quiet+1;}};
  const size=async()=>(await store.historyList(jobId)).entries.length;
  // The view a retained entry itself stores, read from its snapshot bytes.
  const storedView=async id=>JSON.parse(await new Response(r.rows.get('meta').get('recovery:'+jobId+':snapshot:'+id).value.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()).view;
  const holders=async(selector,value)=>{const held=[];for(const entry of (await store.historyList(jobId)).entries)if((await storedView(entry.id))?.drafts?.[selector]?.value===value)held.push(entry.id);return held;};
  const baseline=await size();
  // The operator types (the control's input event, as a browser sends it), scrolls and hides the page: forty captures.
  const type=(form,value)=>{form.closest=selector=>selector==='#screen'?form:null;form.value=value;documentListeners.get('input')({target:form});};
  for(let index=1;index<=40;index++){if(index%2)type(formNodes[1],'Draft '+index);else{runtime.window.scrollY=1000+index;windowListeners.get(index%4?'scroll':'pagehide')();if(index%4)await new Promise(resolve=>setTimeout(resolve,200));}await idle();}
  const captured={added:await size()-baseline,saves:saves.length,allCurrent:saves.every(Boolean),durable:copy(await store.readHistoryView(jobId))};
  // A project change retains the view it leaves, then its own version.
  const candidate=copy(ui.current());candidate.job.JOB_TITLE='Change after forty captures';await ui.save(candidate);
  let history=await store.historyList(jobId);const departing=history.entries.at(-2),departingView=await storedView(departing.id);
  const change={added:history.entries.length-baseline,undoIsLeftView:history.undoId===departing.id,leftDraft:departingView.drafts['#response-note'].value,leftPosition:departingView.scrollY,title:(await store.readProject(jobId)).job.JOB_TITLE};
  // The form as a change leaves it (a render after the write that keeps every draft) is a capture of the
  // same place: it becomes the current view of the new version and adds no entry.
  const beforeSecond=await size(),keptDraft=formNodes[1].value;ui.storeOverride({...tracked,replaceProject:async(...args)=>{const saved=await store.replaceProject(...args);runtime.window.scrollY=2024;return saved;}});
  const second=copy(ui.current());second.job.JOB_TITLE='Second change';await ui.save(second);ui.storeOverride(tracked);windowListeners.get('pagehide')();await idle();
  const shownAfterView=copy(await store.readHistoryView(jobId)),shownAfter={added:await size()-beforeSecond,current:shownAfterView.drafts['#response-note'].value===keptDraft&&shownAfterView.scrollY==='2024',currentViewPending:Boolean((await store.historyList(jobId)).activeViewOverride)};
  // A render after the write that rewrites a draft the committed view held does not replace that view:
  // the form as shown becomes its own entry, and History still shows the committed view for its version.
  type(formNodes[1],'Draft committed with a change');await idle();const third=copy(ui.current());third.job.JOB_TITLE='Third change';
  ui.storeOverride({...tracked,replaceProject:async(...args)=>{const saved=await store.replaceProject(...args);formNodes[1].value='Shown after the change';return saved;}});await ui.save(third);ui.storeOverride(tracked);
  const committedId=(await store.historyList(jobId)).activeId,afterThird=await size();windowListeners.get('pagehide')();await idle();
  const shownRewritten={added:await size()-afterThird,committedShown:copy(await store.readHistoryView(jobId,committedId)).drafts['#response-note'].value,current:copy(await store.readHistoryView(jobId)).drafts['#response-note'].value};
  // Opening another stage retains the draft it leaves; the arrival is retained under its own entry.
  type(formNodes[1],'Draft left behind on its stage');await idle();
  const beforeNavigation=await size(),navigationSaves=saves.length,leftEntry=cursor,leftStage=ui.current().activeStage,nextStage=leftStage===2?3:2;
  await ui.run(()=>ui.navigate({activeStage:nextStage,activeView:'Workflow'}));history=await store.historyList(jobId);
  const leftView=await storedView(entries[leftEntry].state.checkpointId),arrivalView=await storedView(entries[cursor].state.checkpointId);
  const navigation={added:history.entries.length-beforeNavigation,arrivalSentAsCurrent:saves.slice(navigationSaves).some((current,index)=>current&&saveStages[navigationSaves+index]===nextStage),pushed:cursor===leftEntry+1,leftEntryHoldsDraft:leftView.drafts['#response-note'].value==='Draft left behind on its stage'&&Number(leftView.activeStage)===leftStage,arrivalNamesActive:entries[cursor].state.checkpointId===history.activeId,arrivalStage:Number(arrivalView.activeStage),currentViewPending:Boolean(history.activeViewOverride)};
  // A command that clears what the current view held keeps that view in History.
  const response={id:'stage-output',type:'textarea',value:'Typed response to be cleared',dataset:{}};Object.setPrototypeOf(response,node);nodes.set('#stage-output',response);formNodes.push(response);
  type(response,'Typed response to be cleared');await idle();const beforeClear=await size();ui.clear();await idle();
  const cleared={added:await size()-beforeClear,clearedNow:response.value===''&&(await store.readHistoryView(jobId)).drafts['#stage-output'].value==='',typedKept:(await holders('#stage-output','Typed response to be cleared')).length};
  // A render that shows stored values again (here inside an operator action) is not typing: the capture
  // after it keeps the typed view in History before the rewritten form becomes the current view.
  type(formNodes[1],'Typed before a render');await idle();const beforeRender=await size();
  await ui.run(async()=>{formNodes[1].value='Stored value shown again';});await idle();
  const renderedHistory=await store.historyList(jobId),typedEntries=await holders('#response-note','Typed before a render');
  const rendered={added:renderedHistory.entries.length-beforeRender,typedKept:typedEntries.length,typedShown:typedEntries.length===1&&typedEntries[0]!==renderedHistory.activeId&&copy(await store.readHistoryView(jobId,typedEntries[0])).drafts['#response-note'].value==='Typed before a render',current:copy(await store.readHistoryView(jobId)).drafts['#response-note'].value};
  // Another tab saves its own current view; this tab's next capture retains it.
  type(formNodes[1],'Draft of this tab');await idle();
  const elsewhere=copy({...(await store.readHistoryView(jobId)),scrollY:'5',drafts:{'#response-note':{value:'Typed in another tab'}}});
  await store.saveCheckpoint(jobId,{expectedProjectRevision:ui.current().revision,view:elsewhere,coalesceView:true});
  const thisTabKept=(await holders('#response-note','Draft of this tab')).length;
  runtime.window.scrollY=4242;windowListeners.get('pagehide')();await idle();const shown=copy(await store.readHistoryView(jobId));
  const tabs={thisTabKept,otherTabKept:(await holders('#response-note','Typed in another tab')).length,currentDraft:shown.drafts['#response-note'].value,currentPosition:shown.scrollY};
  actual={captured,change,shownAfter,shownRewritten,navigation,cleared,rendered,tabs};
  passed=captured.added===0&&captured.saves>=20&&captured.allCurrent&&captured.durable.drafts['#response-note'].value==='Draft 39'&&captured.durable.scrollY==='1040'
   &&change.added===2&&change.undoIsLeftView&&change.leftDraft==='Draft 39'&&change.leftPosition==='1040'&&change.title==='Change after forty captures'
   &&shownAfter.added===1&&shownAfter.current&&shownAfter.currentViewPending
   &&shownRewritten.added===1&&shownRewritten.committedShown==='Draft committed with a change'&&shownRewritten.current==='Shown after the change'
   &&navigation.added===2&&!navigation.arrivalSentAsCurrent&&navigation.pushed&&navigation.leftEntryHoldsDraft&&navigation.arrivalNamesActive&&navigation.arrivalStage===nextStage&&!navigation.currentViewPending
   &&cleared.added===2&&cleared.clearedNow&&cleared.typedKept===1
   &&rendered.added===2&&rendered.typedKept===1&&rendered.typedShown&&rendered.current==='Stored value shown again'
   &&tabs.thisTabKept===1&&tabs.otherTabKept===1&&tabs.currentDraft==='Draft of this tab'&&tabs.currentPosition==='4242';
 }else throw new Error('Unknown restoration case '+selectedCase);
 ui.storeOverride(store);console.log(JSON.stringify({sourceHead,synthetic:true,actualBrowser:false,caseId:selectedCase,expected,actual,errors,status:passed?'PASS':'FAIL'},null,2));assert.ok(passed,selectedCase+'_ORACLE');process.exit(0);
}

for(const id of [firstId,startId,secondId,firstId,secondId])await ui.restore(id,{traversal:true});assert.equal(entries.length,count,'Traversal added or removed native browser entries');assert.equal(ui.current().job.JOB_TITLE,'Second retained data');note('Destination-based restoration preserves native path across multi-entry jumps');
await ui.navigate({activeStage:1,activeView:'Workflow'});await nodes.get('#history-undo').onclick();assert.equal(ui.current().job.JOB_TITLE,'First retained data','Undo was consumed by a view-only checkpoint instead of reversing the last project change');await nodes.get('#history-redo').onclick();assert.equal(ui.current().job.JOB_TITLE,'Second retained data');note('Undo and Redo cross view-only checkpoints to reverse the last project change');
let releaseFirst,enteredFirst;const entered=new Promise(resolve=>enteredFirst=resolve),held=new Promise(resolve=>releaseFirst=resolve);
ui.storeOverride({...store,restoreCheckpoint:async(id,target,options)=>{if(target===firstId){enteredFirst();await held;}return store.restoreCheckpoint(id,target,options);}});
const first=ui.restore(firstId,{traversal:true}).catch(error=>error);await entered;const second=ui.restore(secondId,{traversal:true});releaseFirst();const abandoned=await first;assert.equal(abandoned.code,'RESTORE_INTERRUPTED');await second;assert.equal(ui.current().job.JOB_TITLE,'Second retained data');assert.equal((await store.readProject(jobId)).job.JOB_TITLE,'Second retained data');note('Rapid traversal aborts abandoned restore and activates the final destination');ui.storeOverride(store);
let releaseAction,enteredAction;const actionEntered=new Promise(resolve=>enteredAction=resolve),actionHeld=new Promise(resolve=>releaseAction=resolve);
const action=ui.run(async()=>{enteredAction();await actionHeld;const candidate=copy(ui.current());candidate.job.JOB_TITLE='Completed owned pending action';await ui.save(candidate);});await actionEntered;const beforePath=entries.length,restore=ui.restore(firstId,{traversal:true,pendingAction:action});releaseAction();await action;await restore;assert.equal(ui.current().job.JOB_TITLE,'First retained data');assert.equal(entries.length,beforePath,'Delayed owned action replaced the browser forward path');note('Native traversal reconciles an owned pending commit before restoring without adding history entries');
let releaseDraft,enteredDraft;const draftEntered=new Promise(resolve=>enteredDraft=resolve),draftHeld=new Promise(resolve=>releaseDraft=resolve);let captures=0;
ui.storeOverride({...store,saveCheckpoint:async(...args)=>{if(++captures===1){enteredDraft();await draftHeld;}return store.saveCheckpoint(...args);}});formNodes[1].value='First draft';const saveFirst=ui.capturePersist();await draftEntered;formNodes[1].value='Latest draft before leaving';const saveLatest=ui.capturePersist();releaseDraft();await Promise.all([saveFirst,saveLatest]);ui.storeOverride(store);
const latestHistory=await store.historyList(jobId),latestSnapshot=r.rows.get('meta').get('recovery:'+jobId+':snapshot:'+latestHistory.activeId).value;
const savedDraft=JSON.parse(await new Response(latestSnapshot.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());assert.equal(savedDraft.view.drafts['#response-note'].value,'Latest draft before leaving');note('A later draft arriving during a pending checkpoint is saved before navigation continues');
const exactBytes=new Uint8Array([0,255,13,10,195,169]),namedFile=new Blob([exactBytes],{type:'application/octet-stream'});Object.defineProperty(namedFile,'name',{value:'exact-selection.bin'});
await ui.navigate({activeStage:1,activeView:'Workflow'});const beforeSelection=copy(ui.current().projectData);
for(const kind of ['response','audited','delivery'])await ui.saveFiles(kind,[namedFile],kind==='response'?1:runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS.artifactIdentities.stage);
assert.deepEqual(ui.current().projectData,beforeSelection,'File selection accepted or changed project work');const selectedVersion=(await store.historyList(jobId)).activeId;
await ui.navigate({activeStage:runtime.closedLoopWorkflowSchema.STAGE_COUNT});await ui.restore(selectedVersion,{traversal:true});const [retainedFile]=await ui.readFiles('response');assert.equal(retainedFile.name,'exact-selection.bin');assert.deepEqual(new Uint8Array(await retainedFile.arrayBuffer()),exactBytes);note('Response, audited and delivery selections retain exact bytes through navigation and full restoration without acceptance');
const selectedView=await store.readHistoryView(jobId),fileId=Object.values(selectedView.fileSelections).find(selection=>selection.kind==='response').files[0].artifactId,retainedBody=storedArtifactBody(r,fileId),retainedBlob=retainedBody.blob;retainedBody.blob=new Blob(['corrupted']);await assert.rejects(ui.readFiles('response'),/missing or corrupt/);retainedBody.blob=retainedBlob;assert.deepEqual(new Uint8Array(await (await ui.readFiles('response'))[0].arrayBuffer()),exactBytes);note('Corrupt selected bytes are rejected and restored bytes progress');
const backup=await store.exportPackage(jobId),fresh=projectStoreRuntime();await fresh.store.importPackage(backup);const importedView=await fresh.store.readHistoryView(jobId);assert.deepEqual(copy(importedView.fileSelections),selectedView.fileSelections);for(const selection of Object.values(importedView.fileSelections))for(const file of selection.files)assert.deepEqual(new Uint8Array(await (await fresh.store.getArtifact(file.artifactId)).blob.arrayBuffer()),exactBytes);note('Exported backup bytes recover unvalidated selections and their exact files in fresh persistence');
const priorSelection=copy(ui.capture().fileSelections);runtime.__closedLoopStorageFault='before-history-checkpoint';await assert.rejects(ui.saveFiles('response',[namedFile],1),error=>error.code==='INJECTED_STORAGE_FAILURE'&&error.message==='Injected storage failure at before-history-checkpoint.','FILE_CHECKPOINT_FAILURE_ORACLE: rejection must identify the injected checkpoint failure');delete runtime.__closedLoopStorageFault;assert.deepEqual(ui.capture().fileSelections,priorSelection);note('Checkpoint failure preserves the prior selected files and accepted work');
const beforeBrokenLink=copy(await store.readProject(jobId));entries.push({state:null,url:'https://disposable.test/?project='+jobId+'&version=missing-version'});cursor=entries.length-1;runtime.location.href=entries[cursor].url;await ui.run(()=>ui.initialize());assert.deepEqual(await store.readProject(jobId),beforeBrokenLink);assert.ok(errors.some(message=>message.includes('History is available')));assert.notEqual(runtime.history.state.checkpointId,'missing-version');note('An unavailable saved-version link keeps current data and usable History');
entries.push({state:null,url:'https://disposable.test/?project='+jobId+'&version='+selectedVersion});cursor=entries.length-1;runtime.location.href=entries[cursor].url;let startupTimeout;try{await Promise.race([ui.run(()=>ui.initialize()),new Promise((_,reject)=>{startupTimeout=setTimeout(()=>reject(new Error('Saved-version startup waited for its own pending action')),5000);})]);}finally{clearTimeout(startupTimeout);}assert.equal((await store.historyList(jobId)).activeId,selectedVersion);note('Saved-version startup completes within its existing loading action without self-wait');
// Model render replacing controls: a no-op renderer cannot detect startup draft loss.
for(const form of formNodes)nodes.set('#'+form.id,form);
const startupView=copy({activeStage:1,activeView:'Workflow',scrollX:0,scrollY:75,drafts:{'#response-note':{value:'Retained unaccepted startup draft'},'#approved-check':{value:'on',checked:true}}});
await store.saveCheckpoint(jobId,{expectedProjectRevision:ui.current().revision,view:startupView});
entries.push({state:null,url:'https://disposable.test/?project='+jobId});cursor=entries.length-1;runtime.location.href=entries[cursor].url;
ui.renderOverride(()=>{formNodes[1].value='';formNodes[2].checked=false;});
await ui.initialize();
assert.equal(formNodes[1].value,startupView.drafts['#response-note'].value,'STARTUP_DRAFT_ORACLE: final startup render discarded the retained draft');
assert.equal(formNodes[2].checked,true,'STARTUP_DRAFT_ORACLE: final startup render discarded the retained checkbox');
assert.equal(runtime.history.state.view.drafts['#response-note'].value,formNodes[1].value,'Visible and retained startup drafts disagree');
ui.renderOverride(()=>{});note('Ordinary project-link startup restores drafts after the final control render');
const stale=copy(ui.current()),external=copy(await store.readProject(jobId));external.job.JOB_TITLE='Independent tab work';await store.writeProject(external,{expectedProjectRevision:external.revision});await assert.rejects(ui.restore(startId,{traversal:true}),error=>error.code==='STALE_PROJECT_REVISION');assert.equal((await store.readProject(jobId)).job.JOB_TITLE,'Independent tab work');assert.equal(ui.current().revision,stale.revision);note('Stale tab cannot restore over independent work');
// This tab has no session record. Its entry holds typing the page never finished saving.
const unsavedTyping='Typed in a tab without a session record',reportedBeforeReload=errors.length;entries[cursor].state.view.drafts['#response-note']={value:unsavedTyping};formNodes[1].value='';
await loadDocument();assert.equal((await store.readProject(jobId)).job.JOB_TITLE,'Independent tab work','STARTUP_STALE_ENTRY_ORACLE: reloading the stale tab activated its older version');assert.equal(ui.current().job.JOB_TITLE,'Independent tab work');assert.equal(runtime.history.state.checkpointId,(await store.historyList(jobId)).activeId);
assert.deepEqual(errors.slice(reportedBeforeReload),[],'STARTUP_STALE_ENTRY_ORACLE: reloading the stale tab reported a failure');assert.notEqual(formNodes[1].value,unsavedTyping,'STARTUP_STALE_ENTRY_ORACLE: typing against the older version was laid over independent work');
const retainedTyping=[];for(const entry of (await store.historyList(jobId)).entries)if((await store.readHistoryView(jobId,entry.id))?.drafts?.['#response-note']?.value===unsavedTyping)retainedTyping.push(entry.projectSha256);
assert.deepEqual(retainedTyping,[stale.projectSha256],'STARTUP_STALE_ENTRY_ORACLE: unsaved typing must stay in History against the version it was typed on');note('Reloading the stale tab keeps independent work active and its unsaved typing recoverable');
if(process.env.CLOSED_LOOP_STARTUP_DRAFT_FAULT!=='1'){
 const fault=(await runVerifier(process.execPath,[import.meta.filename],{encoding:'utf8',env:{...process.env,CLOSED_LOOP_STARTUP_DRAFT_FAULT:'1'},timeout:120000,killSignal:'SIGKILL',maxBuffer:8*1024*1024}));
 assertDetectedFault(fault,'STARTUP_DRAFT_ORACLE','Bypassed final draft restoration was not detected');assert.match(fault.stderr,/STARTUP_DRAFT_ORACLE/,'Fault failed for an unrelated reason');note('Deliberately skipped final draft restoration is detected by the navigation regression');
}
if(process.env.CLOSED_LOOP_STARTUP_DRAFT_FAULT!=='1'){
 const namedCases=[...new Set([...fs.readFileSync(import.meta.filename,'utf8').matchAll(/selectedCase==='([A-Z][A-Z0-9-]+)'/g)].map(match=>match[1]))];
 for(const caseId of namedCases){const result=(await runVerifier(process.execPath,[import.meta.filename,'--case='+caseId],{encoding:'utf8',timeout:120000,killSignal:'SIGKILL',maxBuffer:8*1024*1024}));assert.equal(result.status,0,result.stderr);cases.push({caseId,result:'PASS',raw:{command:['node','verify-history-navigation.mjs','--case='+caseId],exitCode:result.status,stdout:result.stdout,stderr:result.stderr}});}
 for(const [fault,caseId] of restorationFaults){const result=(await runVerifier(process.execPath,[import.meta.filename,'--case='+caseId,'--fault='+fault],{encoding:'utf8',timeout:120000,killSignal:'SIGKILL',maxBuffer:8*1024*1024}));assertDetectedFault(result,caseId+'_ORACLE','Undetected restoration fault '+fault);assert.ok(result.stderr.includes(caseId+'_ORACLE'),'Restoration fault failed for an unrelated reason: '+result.stderr);cases.push({caseId,fault,result:'DETECTED',restoredImplementation:'PASS',raw:{command:['node','verify-history-navigation.mjs','--case='+caseId,'--fault='+fault],exitCode:result.status,stdout:result.stdout,stderr:result.stderr}});}
}
console.log(JSON.stringify({synthetic:true,environment:'Real application navigation functions and production persistence with lifecycle adapter; minimal view/history boundary doubles',actualBrowser:false,cases},null,2));
