import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createOperatorBrowser} from './operator-browser-driver.mjs';

const directory=path.resolve('stale-view-browser-evidence');fs.mkdirSync(directory,{recursive:true});
const report={basis:'Controlled concurrent revision using production UI controls, IndexedDB and the storage worker in Chromium',complete:false,cases:[]};
const persist=()=>fs.writeFileSync(path.join(directory,'stale-view.json'),JSON.stringify(report,null,2)+'\n');
for(const [width,height] of [[320,568],[1280,800]]){
 let browser;
 try{
  browser=await createOperatorBrowser({directory:path.join(directory,String(width)),width,height});
  const original=await browser.evaluate(`(async()=>{const p=await closedLoopProjectStore.createProject();const url=new URL(location.href);url.searchParams.delete('version');url.searchParams.set('project',p.job.JOB_ID);url.searchParams.set('view','Project');return {id:p.job.JOB_ID,revision:p.revision,sha256:p.projectSha256,url:url.href};})()`);
  await browser.openUrl(original.url);
  await browser.click('[data-view="Project"]');
  const winner=await browser.evaluate(`(async()=>{const store=closedLoopProjectStore,p=await store.readProject(${JSON.stringify(original.id)});p.newerSavedWork='PRESERVE';const saved=await store.writeProject(p,{expectedProjectRevision:p.revision});return {sha256:saved.projectSha256,revision:saved.revision,activeId:(await store.historyList(p.job.JOB_ID)).activeId};})()`);
  const draft='Unsaved draft retained from the older tab';
  await browser.fill('#job-EXACT_USER_OBJECTIVE_VERBATIM',draft);
  await browser.click('#new-project');
  const observed=await browser.evaluate(`(async()=>{
   const store=closedLoopProjectStore,id=${JSON.stringify(original.id)},p=await store.readProject(id),history=await store.historyList(id),drafts=[];
   for(const entry of history.entries){const view=await store.readHistoryView(id,entry.id);if(view?.drafts?.['#job-EXACT_USER_OBJECTIVE_VERBATIM']?.value===${JSON.stringify(draft)})drafts.push({projectSha256:entry.projectSha256,checkpointId:entry.id});}
   const selected=document.querySelector('#current-project-summary')?.dataset?.projectId;
   return {selected,selectedStored:Boolean(await store.readProject(selected)),newerSavedWork:p.newerSavedWork,sha256:p.projectSha256,revision:p.revision,activeId:history.activeId,drafts,error:document.querySelector('#operation-error')?.hidden===false?document.querySelector('#operation-error').textContent:null};
  })()`);
  assert.notEqual(observed.selected,original.id,'New project must complete after another writer advances the source.');assert.equal(observed.selectedStored,true);
  assert.equal(observed.newerSavedWork,'PRESERVE');assert.equal(observed.sha256,winner.sha256);assert.equal(observed.revision,winner.revision);assert.equal(observed.activeId,winner.activeId);
  assert.ok(observed.drafts.length>0,'The unsaved draft must remain in History.');assert.ok(observed.drafts.every(row=>row.projectSha256===original.sha256),'The draft must remain bound to its original project bytes.');assert.equal(observed.error,null);
  await browser.reload();assert.equal(await browser.evaluate(`document.querySelector('#current-project-summary')?.dataset?.projectId`),observed.selected);
  // A reload re-displays the active version. Work another writer saved after
  // this tab last wrote its browser entry stays active, with its History. What
  // the page wrote to that entry but had not finished saving stays recoverable
  // against the version it was typed on and is not laid over the newer work.
  const typed='Typed before the page finished saving';
  await browser.click('[data-view="Project"]');
  const advanced=await browser.evaluate(`(async()=>{const store=closedLoopProjectStore,entry=structuredClone(history.state),typedOn=await store.readProject(entry.jobId);document.querySelector('#job-EXACT_USER_OBJECTIVE_VERBATIM').value=${JSON.stringify(typed)};entry.view.drafts={...entry.view.drafts,'#job-EXACT_USER_OBJECTIVE_VERBATIM':{value:${JSON.stringify(typed)}}};history.replaceState(entry,'',location.href);const p=structuredClone(typedOn);p.newerSavedWork='KEEP-ACTIVE';const saved=await store.writeProject(p,{expectedProjectRevision:p.revision}),retained=await store.historyList(entry.jobId);return {id:entry.jobId,entryId:entry.entryId,entryCheckpoint:entry.checkpointId,entryView:entry.view.activeView,entryStage:entry.view.activeStage,typedOn:typedOn.projectSha256,activeId:retained.activeId,redo:retained.redo,revision:saved.revision,sha256:saved.projectSha256};})()`);
  assert.equal(advanced.id,observed.selected);assert.notEqual(advanced.entryCheckpoint,advanced.activeId,'The reloaded entry must name the version this tab presented before the newer save.');
  await browser.reload();
  const reloaded=await browser.evaluate(`(async()=>{const store=closedLoopProjectStore,id=${JSON.stringify(advanced.id)},p=await store.readProject(id),retained=await store.historyList(id),entry=history.state,typed=[];for(const saved of retained.entries){const view=await store.readHistoryView(id,saved.id);if(view?.drafts?.['#job-EXACT_USER_OBJECTIVE_VERBATIM']?.value===${JSON.stringify(typed)})typed.push({projectSha256:saved.projectSha256,active:saved.id===retained.activeId});}return {selected:document.querySelector('#current-project-summary')?.dataset?.projectId,newerSavedWork:p.newerSavedWork,sha256:p.projectSha256,revision:p.revision,activeId:retained.activeId,activeProjectSha256:retained.activeProjectSha256,redo:retained.redo,entryId:entry?.entryId,entryView:entry?.view?.activeView,entryStage:entry?.view?.activeStage,entryProjectSha256:retained.entries.find(saved=>saved.id===entry?.checkpointId)?.projectSha256,typed,shownDraft:document.querySelector('#job-EXACT_USER_OBJECTIVE_VERBATIM')?.value??null,error:document.querySelector('#operation-error')?.hidden===false?document.querySelector('#operation-error').textContent:null};})()`);
  assert.equal(reloaded.newerSavedWork,'KEEP-ACTIVE','STALE_ENTRY_RELOAD_ORACLE: reloading the older tab activated its version over newer saved work');
  assert.equal(reloaded.sha256,advanced.sha256);assert.equal(reloaded.revision,advanced.revision);assert.equal(reloaded.activeId,advanced.activeId);assert.equal(reloaded.activeProjectSha256,advanced.sha256);assert.deepEqual(reloaded.redo,advanced.redo);
  assert.equal(reloaded.selected,advanced.id);assert.equal(reloaded.entryId,advanced.entryId);assert.equal(reloaded.entryProjectSha256,advanced.sha256,'The reloaded entry must name the active version.');assert.equal(reloaded.error,null);
  assert.equal(reloaded.entryView,advanced.entryView,'The reloaded tab must stay on its own view.');assert.equal(reloaded.entryStage,advanced.entryStage,'The reloaded tab must stay on its own stage.');
  assert.ok(reloaded.typed.length>0,'STALE_ENTRY_UNSAVED_VIEW_ORACLE: typing the page had not finished saving must remain in History.');assert.ok(reloaded.typed.every(row=>row.projectSha256===advanced.typedOn&&!row.active),'The unsaved typing must stay bound to the version it was typed on, inactive.');assert.notEqual(reloaded.shownDraft,typed,'Typing against the older version must not be laid over newer work.');
  const layout=await browser.inspect(1);assert.equal(browser.exceptions().length,0);
  report.cases.push({width,height,result:'PASS',observed,staleEntryReload:{advanced,reloaded},layout,events:browser.events});persist();
 }catch(error){report.cases.push({width,height,result:'FAIL',error:String(error.stack||error)});persist();throw error;}
 finally{await browser?.close();}
}
report.complete=true;persist();console.log(JSON.stringify({staleViewBrowser:'PASS',cases:report.cases.length,basis:report.basis}));
