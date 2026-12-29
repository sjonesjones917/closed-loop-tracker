// Run from the CLRT source root with node test-stage-address-navigation.mjs.
// Uses CLRT's actual controller and project store. The DOM, History and
// IndexedDB transaction boundary are simulated, as in verify-history-navigation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
const source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
const end=source.indexOf('globalThis.closedLoopAppReady=false;');
assert.ok(end>source.indexOf('async function navigateWithinVersion(')&&end!==-1);
const cases=[];
const pickerStart=source.indexOf("$('#stage-picker').onchange=");
const pickerEnd=source.indexOf(";if($('#operation-picker'))",pickerStart);
assert.ok(pickerStart>0&&pickerEnd>pickerStart,'The stage picker must use the existing navigation handler');
const picker=source.slice(pickerStart+"$('#stage-picker').onchange=".length,pickerEnd);
async function check(name,verify){
 try{await verify();cases.push({name,result:'PASS'});}
 catch(error){cases.push({name,result:'FAIL',error:error.stack});process.exitCode=1;}
}
async function fixture(){
 const {runtime:r,store,core,engine,copy}=projectStoreRuntime();
 const jobId='NAVIGATION-LINKS',entries=[],nodes=new Map(),errors=[],listeners=new Map();
 let cursor=-1,limit=Infinity;
 let project=core.createBlankState(jobId);engine.ensureShape(project);engine.recalculate(project);
 project=await store.writeProject(project,{expectedProjectRevision:0});
 await store.beginHistorySession('NAVIGATION-TEST');
 function element(){
  return {style:{},hidden:true,isConnected:true,dataset:{},value:'',textContent:'',
   focus(){},click(){},scrollIntoView(){},append(){},replaceChildren(){},querySelector(){return null;},
   getBoundingClientRect:()=>({top:0}),setAttribute(k,v){this[k]=String(v);},
   getAttribute(k){return this[k]??null;},removeAttribute(k){delete this[k];},classList:{add(){},remove(){}}};
 }
 const draft=Object.assign(element(),{type:'textarea',id:'response-note'});
 nodes.set('#response-note',draft);
 function write(state,url,push){
  if(JSON.stringify(state).length>limit)throw Object.assign(new Error('Browser History payload too large'),{name:'DataCloneError'});
  if(push){entries.splice(cursor+1);cursor++;}
  if(cursor<0)cursor=0;
  entries[cursor]={state:copy(state),url:String(url)};r.location.href=String(url);
 }
 Object.assign(r,{selected:project,errors,AbortController,URL,structuredClone:copy,CSS:{escape:String},
  location:{href:'https://disposable.test/'},requestAnimationFrame:fn=>queueMicrotask(fn),
  history:{get state(){return entries[cursor]?.state??null;},pushState:(s,t,u)=>write(s,u,true),replaceState:(s,t,u)=>write(s,u,false)},
  window:{scrollX:0,scrollY:0,scrollTo(x,y){this.scrollX=x;this.scrollY=y;},addEventListener(k,fn){listeners.set(k,fn);}},
  document:{currentScript:null,querySelector(key){if(!nodes.has(key))nodes.set(key,element());return nodes.get(key);},
   querySelectorAll:key=>key==='#screen input,#screen textarea,#screen select'?[draft]:[],
   createElement:element,addEventListener(){},dispatchEvent(){}},
  show(stage){draft.value='Rendered '+stage;r.window.scrollTo(0,0);}
 });
 vm.runInContext(source.slice(0,end)+`
  core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;
  ingestion=closedLoopResponseIngestion;projectStore=closedLoopProjectStore;current=selected;projects=[current];
  render=()=>show(current.activeStage);loadAcceptanceSession=async()=>{};
  const notify=reportActionFailure;
  reportActionFailure=error=>{errors.push(error.code||error.message);notify(error);};
  globalThis.nav={
   start:initializeHistoryNavigation,current:()=>current,save:captureCurrentView,
   picker:${picker},
   go:navigateWithinVersion,readEntry:materializeBrowserEntryView,
   browse:target=>runOperatorAction('Opening stage',()=>navigateWithinVersion(target),{lookOnly:true}),
   setStore:store=>{projectStore=store;},restored:()=>historyRestoreTail,
   reload:async()=>{
    current=await projectStore.readProject(current.job.JOB_ID);projects=[current];
    displayedHistoryEntryId=null;savedDraftView=null;savedViewSignature=null;
    pendingRestoredPresentation=null;retainedBrowserView=null;
    await initializeHistoryNavigation();
   }
  };
 })();`,r,{filename:'app-core.js'});
 const ui=r.nav,link=()=>new URL(r.location.href);
 await ui.start();await ui.save();
 return {ui,r,jobId,store,project,draft,errors,copy,entries,nodes,link,setSize:n=>{limit=n;},
  fresh:async url=>{entries.splice(0);cursor=-1;r.location.href=String(url);r.sessionStorage.clear?.();await ui.reload();},
  hop:async by=>{cursor+=by;const target=entries[cursor];r.location.href=target.url;listeners.get('popstate')({state:copy(target.state)});await ui.restored();}};
}
const workflow=activeStage=>({activeStage,activeView:'Workflow'});
await check('Copying the current version into another tab does not retire the original revision',async()=>{
 const {ui,jobId,store,link,errors,fresh,r}=await fixture();
 await ui.browse(workflow(8));
 const id=(await store.readProject(jobId)).projectSha256;
 for(const stage of [8,3,4,5,1,2,30]){
  await ui.browse(workflow(stage));
  const url=link();
  assert.equal(Number(url.searchParams.get('stage')),stage);
  await ui.reload();
  assert.equal(ui.current().activeStage,stage);
  await fresh(url);
  assert.equal(ui.current().activeStage,stage);
  assert.equal((await store.readProject(jobId)).projectSha256,id);
  assert.deepEqual(errors,[]);
 }
});
await check('A refused pre-navigation write keeps the picker aligned with the visible stage and unsaved draft',async()=>{
 const {ui,store,jobId,link,errors,draft}=await fixture();
 await ui.browse(workflow(3));
 const before=await store.readProject(jobId),url=link().href;
 draft.value='Keep this unsubmitted draft';
 ui.setStore({...store,saveCheckpoint:async()=>{throw Object.assign(new Error('Stale document'),{code:'STALE_PROJECT_REVISION'});}});
 const target={value:'4'};await ui.picker({target});
 assert.equal(target.value,'3');assert.equal(link().href,url);assert.equal(ui.current().activeStage,3);
 assert.equal(draft.value,'Keep this unsubmitted draft');assert.ok(errors.includes('STALE_PROJECT_REVISION'));
 assert.deepEqual(await store.readProject(jobId),before);
});
await check('Opening a saved link to older project contents still restores the verified project and its draft',async()=>{
 const {ui,store,jobId,link,errors,draft,fresh,copy}=await fixture();
 await ui.browse(workflow(8));draft.value='Original saved view';await ui.save();
 const url=link(),original=await store.readProject(jobId),newer=copy(original);
 newer.job.JOB_TITLE='Newer project';const latest=await store.writeProject(newer,{expectedProjectRevision:newer.revision});
 assert.notEqual(original.projectSha256,latest.projectSha256);
 await fresh(url);assert.deepEqual(errors,[]);
 const restored=await store.readProject(jobId);
 assert.equal(restored.job.JOB_TITLE,original.job.JOB_TITLE);assert.ok(restored.revision>latest.revision);
 assert.equal(ui.current().activeStage,8);assert.equal(draft.value,'Original saved view');
 assert.ok((await store.historyList(jobId)).entries.some(row=>row.projectSha256===latest.projectSha256));
});
await check('All 30 immediate URLs identify the saved destination, same-tab reload and fresh opening',async()=>{
 const {ui,jobId,store,link,errors,fresh,r}=await fixture();
 await ui.go(workflow(30));
 for(let stage=1;stage<=30;stage++){
  const before=await store.readProject(jobId),prior=link().searchParams.get('version');
  await ui.go(workflow(stage));
  const url=link(),id=url.searchParams.get('version'),view=await store.readHistoryView(jobId,id,{originalCheckpoint:true});
  assert.ok(id&&id!==prior,'Stage '+stage+' reused the departing checkpoint');
  assert.equal(id,r.history.state.checkpointId);assert.equal(url.searchParams.get('stage'),String(stage));
  assert.equal(view.activeStage,stage);assert.equal(view.activeView,'Workflow');
  assert.deepEqual(await store.readProject(jobId),before,'A view change must never update canonical work');
  await ui.reload();assert.equal(ui.current().activeStage,stage);
  await fresh(url);assert.equal(ui.current().activeStage,stage);assert.equal(ui.current().activeView,'Workflow');
  assert.deepEqual(errors,[]);
 }
});
await check('Operator action retains both drafts, no duplicate arrival, Back and Forward preserve the browser path',async()=>{
 const {ui,jobId,store,entries,draft,hop,errors,link}=await fixture();
 await ui.browse(workflow(30));draft.value='Draft on stage 30';await ui.save({coalesce:true,typed:draft});
 const initial=(await store.historyList(jobId)).entries.length;
 await ui.browse(workflow(8));
 const history=await store.historyList(jobId),left=entries.at(-2),arrived=entries.at(-1),path=entries.map(e=>e.state.entryId);
 assert.equal(history.entries.length-initial,2);assert.equal(history.activeId,arrived.state.checkpointId);
 assert.equal((await store.readHistoryView(jobId,left.state.checkpointId)).drafts['#response-note'].value,'Draft on stage 30');
 assert.equal((await store.readHistoryView(jobId,arrived.state.checkpointId)).drafts['#response-note'].value,'Rendered 8');
 assert.equal(history.activeViewOverride??null,null);
 const before=link().href;await ui.browse(workflow(8));assert.equal(link().href,before);
 await hop(-1);assert.equal(ui.current().activeStage,30);assert.equal(draft.value,'Draft on stage 30');
 await hop(1);assert.equal(ui.current().activeStage,8);assert.equal(draft.value,'Rendered 8');
 assert.deepEqual(path,entries.map(e=>e.state.entryId));assert.deepEqual(errors,[]);
});
await check('Failed destination checkpoints preserve the departing URL, saved project and visible draft',async()=>{
 const {ui,jobId,store,errors,draft,link}=await fixture();await ui.go(workflow(30));
 draft.value='Must survive failed arrival';await ui.save();
 const before=await store.readProject(jobId),href=link().href;
 for(const name of ['QuotaExceededError','InvalidStateError']){
  ui.setStore({...store,saveCheckpoint:async(id,opts)=>{
   if(opts.view?.activeStage===8)throw Object.assign(new Error('Refused'),{name});
   return store.saveCheckpoint(id,opts);
  }});
  await assert.rejects(ui.go(workflow(8)),e=>e.name===name);
  assert.equal(ui.current().activeStage,30);assert.equal(link().href,href);
  assert.equal(draft.value,'Must survive failed arrival');assert.deepEqual(await store.readProject(jobId),before);
 }
 assert.deepEqual(errors,[]);
});
await check('Quota permits look-only browsing without advertising the wrong saved version, then recovers',async()=>{
 const {ui,r,store,nodes,jobId,errors,link}=await fixture();
 await ui.browse(workflow(30));const before=await store.historyList(jobId);
 ui.setStore({...store,saveCheckpoint:async()=>{throw Object.assign(new Error('Quota exhausted'),{name:'QuotaExceededError',code:22});}});
 for(const target of [{activeView:'Files',activeStage:30},workflow(30),workflow(8)]){
  await ui.browse(target);assert.equal(ui.current().activeView,target.activeView);assert.equal(ui.current().activeStage,target.activeStage);
  assert.equal(link().searchParams.get('version'),null);assert.equal(link().searchParams.get('stage'),String(target.activeStage));
  assert.equal(link().searchParams.get('view'),target.activeView);assert.ok(r.closedLoopStoreFull);
  assert.equal(nodes.get('#storage-full-notice').hidden,false);assert.deepEqual(errors,[]);
 }
 assert.deepEqual(await store.historyList(jobId),before);
 ui.setStore(store);await ui.save();
 const id=link().searchParams.get('version');assert.ok(id);assert.equal((await store.readHistoryView(jobId,id)).activeStage,8);
 assert.deepEqual(errors,[]);
});
await check('Copying a quota position twice keeps the requested stage and does not borrow a saved version',async()=>{
 const {ui,store,jobId,link,errors,fresh,draft}=await fixture();
 await ui.browse(workflow(30));draft.value='Older stage draft';await ui.save();
 ui.setStore({...store,saveCheckpoint:async()=>{throw Object.assign(new Error('No room'),{name:'QuotaExceededError'});}});
 await ui.browse(workflow(8));
 for(const view of ['Workflow','Files']){
  await ui.browse({activeView:view,activeStage:8});
  for(let copy=0;copy<2;copy++){
   await fresh(link());assert.equal(ui.current().activeStage,8);assert.equal(ui.current().activeView,view);
   assert.equal(link().searchParams.get('version'),null);assert.notEqual(draft.value,'Older stage draft');
  }
 }
 assert.equal((await store.readHistoryView(jobId)).activeStage,30);
 assert.deepEqual(errors,[]);
});
for(const sameRevision of [false,true])await check('Stale view links stay on the old work and never move the other tab’s active checkpoint (same revision '+sameRevision+')',async()=>{
 const {ui,store,jobId,link,copy,errors}=await fixture();await ui.go(workflow(30));
 const old=await store.readProject(jobId),update=copy(old);update.job.JOB_TITLE='Other tab';
 const winner=await store.writeProject(update,{expectedProjectRevision:old.revision,incrementRevision:!sameRevision});
 assert.equal(old.revision===winner.revision,sameRevision);assert.notEqual(winner.projectSha256,old.projectSha256);
 const before=await store.historyList(jobId);await ui.browse(workflow(8));
 const after=await store.historyList(jobId),id=link().searchParams.get('version');
 assert.equal(after.activeId,before.activeId);assert.deepEqual(before.redo,after.redo);
 assert.equal(after.entries.find(e=>e.id===id)?.projectSha256,old.projectSha256);
 assert.equal((await store.readHistoryView(jobId,id)).activeStage,8);
 assert.deepEqual(await store.readProject(jobId),winner);assert.deepEqual(errors,[]);
});
await check('A second writer racing the destination transaction rejects the obsolete view and preserves the winner',async()=>{
 const {ui,r,store,jobId,link,copy,draft}=await fixture();
 await ui.go(workflow(30));draft.value='Visible before the race';await ui.save();
 const before=link().href,open=r.openStorageTransaction;let winner;
 r.openStorageTransaction=async(names,mode)=>{
  if(mode==='readwrite'&&Array.isArray(names)&&names.includes('projects')&&names.includes('meta')){
   r.openStorageTransaction=open;const other=copy(await store.readProject(jobId));other.job.JOB_TITLE='Concurrent edit';
   winner=await store.writeProject(other,{expectedProjectRevision:other.revision});
  }
  return open(names,mode);
 };
 await assert.rejects(ui.go(workflow(8)),e=>e.code==='STALE_PROJECT_REVISION');
 assert.ok(winner);assert.equal(link().href,before);assert.equal(ui.current().activeStage,30);assert.equal(draft.value,'Visible before the race');
 assert.deepEqual(await store.readProject(jobId),winner);
});
await check('Small browser entry limit uses the authenticated checkpoint instead of dropping a saved form',async()=>{
 const {ui,r,setSize,jobId,store,link,errors}=await fixture();await ui.go(workflow(30));
 const full='large'.repeat(4096),show=r.show;r.show=stage=>{show(stage);if(stage===8)r.document.querySelector('#response-note').value=full;};
 setSize(1000);await ui.browse(workflow(8));
 assert.equal(ui.current().activeStage,8);assert.deepEqual(errors,[]);
 const entry=r.history.state;assert.ok(entry.storedViewSha256);
 const saved=await store.readHistoryView(jobId,link().searchParams.get('version'),{originalCheckpoint:true});
 assert.equal(saved.activeStage,8);assert.equal(saved.drafts['#response-note'].value,full);
 assert.equal((await ui.readEntry(entry)).drafts['#response-note'].value,full);
 const tampered={...entry,storedViewSha256:'0'.repeat(64)};await assert.rejects(ui.readEntry(tampered),/does not match/);
});
console.log(JSON.stringify({synthetic:true,actualBrowser:false,cases},null,2));
