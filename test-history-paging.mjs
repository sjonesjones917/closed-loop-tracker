import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
const sources=Object.fromEntries(['project-store.js','app-core.js'].map(name=>[name,fs.readFileSync(name,'utf8')]));
const copy=value=>JSON.parse(JSON.stringify(value));
const cases=[];
async function check(name,fn){await fn();cases.push({name,result:'PASS'});}
function fixture(overrides={}){
 const r=projectStoreRuntime({sourceOverrides:{...sources,...overrides},storageWorker:false});
 const entries=Array.from({length:2507},(_,i)=>({id:'checkpoint-'+i,parentId:i?'checkpoint-'+(i-1):null,label:'label '+i,createdAt:'2026-01-01T00:00:00.000Z',stage:1,projectSha256:String(i).padStart(64,'0'),workSha256:String(i).padStart(64,'0'),viewSha256:String(i+1).padStart(64,'0'),projectParts:{largeUnreturnedDescriptor:'x'.repeat(100)}}));
 const state={schema:'closed-loop-recovery/1',jobId:'paging-job',entries,sessions:{session:{checkpointId:'checkpoint-17'}},activeId:'checkpoint-2506',activeProjectSha256:entries.at(-1).projectSha256,activeRevision:9,generation:41,redo:['checkpoint-16','checkpoint-15'],compatibility:{observations:[{checkpointId:'checkpoint-16'}]}};
 r.rows.get('meta').set('recovery:paging-job',{key:'recovery:paging-job',value:r.copy(state),updatedAt:'2026-01-01'});
 return {r,state,jobId:'paging-job',row:r.rows.get('meta').get('recovery:paging-job')};
}
function uiFor(f,appSource=sources['app-core.js']){
 const controls=new Map(),version={value:'',selectedIndex:0},host={innerHTML:'',insertAdjacentHTML(){}},announcements=[];
 Object.defineProperty(version,'selectedIndex',{get(){return this._selectedIndex??0;},set(value){this._selectedIndex=value;if(value===-1)this.value='';}});
 const context=vm.createContext({projectStore:f.r.store,current:{job:{JOB_ID:f.jobId}},historyState:null,historyBrowseState:null,historyDestination:null,recoveryProjects:[],quarantinedProjects:[],responseStagingRecovery:[],responseStagingRecoveryReadError:null,pendingBackupImports:{},APPLICATION_SESSION_ID:'session',console,
 document:{querySelectorAll:()=>[]},$:selector=>selector==='#project-history'?host:selector==='#history-version'?version:null,
 esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 quarantineMarkup:()=>'',responseStagingRecoveryMarkup:()=>'',bindAction:(selector,run,label,options)=>controls.set(selector,{run,options}),setControlDisabled(){},paintPendingBackupImport(){},announce:value=>announcements.push(value),restoreHistoryVersion:(id,options)=>({id,options}),exportHistoryRecoveryBackup(){},exportHistoryEvidence(){},runOperatorAction:async(label,fn)=>fn()});
 context.projectStore={...context.projectStore,listRecoverableProjects:async()=>[],listQuarantinedProjects:async()=>[],pendingBackupImportIdentity:async()=>null,listResponseStagingRecovery:async()=>[]};
 const source=appSource,extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
 vm.runInContext(extract('let historyPageState=null,','function responseStagingRecoveryMarkup(')+extract('function paintHistory(){','// A capture is saved as the current view'),context);
 vm.runInContext('globalThis.__page=()=>historyPageState;',context);
 return {context,controls,version,host,announcements};
}
await check('all rows exactly once, stable stored order despite equal timestamps',async()=>{
 const f=fixture(),before=copy([...f.r.rows.get('meta')]);let page=await f.r.store.readHistoryPage(f.jobId),ids=[];
 do{assert.ok(page.entries.length<=100,'VISIBLE_RETRIEVAL_BOUND');assert.equal(page.total,2507);ids.push(...page.entries.map(row=>row.id));page=page.older?await f.r.store.readHistoryPage(f.jobId,{cursor:page.older}):null;}while(page);
 assert.deepEqual(ids,[...f.state.entries].reverse().map(row=>row.id));assert.equal(new Set(ids).size,2507);assert.deepEqual(copy([...f.r.rows.get('meta')]),before,'NO_READ_WRITES');
});
await check('off-page selection, anchored refresh and no absence inference',async()=>{
 const f=fixture(),first=await f.r.store.readHistoryPage(f.jobId,{selectedId:'checkpoint-17',sessionId:'session'});
 assert.ok(first.entries.some(e=>e.id==='checkpoint-17'));assert.equal(first.selected.sessionStart,true);assert.equal(first.overview.redoId,'checkpoint-15');assert.equal(first.overview.undoId,'checkpoint-2505');assert.equal(first.overview.sessionStartId,'checkpoint-17');
 const other=await f.r.store.readHistoryPage(f.jobId,{cursor:{...first.cursor,offset:0},selectedId:first.selectedId});
 assert.equal(other.selected.id,'checkpoint-17');assert.ok(!other.entries.some(e=>e.id===other.selectedId));assert.equal(other.selectionMissing,false);
 const missing=await f.r.store.readHistoryPage(f.jobId,{selectedId:'deleted'});assert.equal(missing.selectedId,'deleted');assert.equal(missing.selectionMissing,true);assert.equal(missing.selected,null);
 assert.ok(!Object.hasOwn(other.overview,'entries'));assert.ok(!Object.hasOwn(other.overview,'sessions'));assert.ok(!Object.hasOwn(other.entries[0],'projectParts'));assert.equal(other.integrityReceipt,false);
});
await check('stale generation, same-count mutation, foreign cursor and invalid range refuse',async()=>{
 const f=fixture(),first=await f.r.store.readHistoryPage(f.jobId);f.row.value.generation++;
 await assert.rejects(()=>f.r.store.readHistoryPage(f.jobId,{cursor:first.older}),e=>e.code==='HISTORY_PAGE_STALE','GENERATION_STALENESS');
 await assert.rejects(()=>f.r.store.readHistoryPage('foreign',{cursor:first.older}),e=>e.code==='HISTORY_PAGE_SCOPE_CHANGED');
 for(const limit of [0,101,1.5,Infinity])await assert.rejects(()=>f.r.store.readHistoryPage(f.jobId,{limit}),e=>e.code==='HISTORY_PAGE_RANGE_INVALID','PAGE_BUDGET');
 const now=await f.r.store.readHistoryPage(f.jobId);await assert.rejects(()=>f.r.store.readHistoryPage(f.jobId,{cursor:{...now.cursor,offset:1}}),e=>e.code==='HISTORY_PAGE_RANGE_INVALID');
});
await check('pointed navigation facts see unrendered work and view, preserving blocked source',async()=>{
 const f=fixture(),facts=await f.r.store.historyNavigationFacts(f.jobId,{checkpointId:'checkpoint-16',viewSha256:f.state.entries[16].viewSha256,expectedGeneration:41});
 assert.equal(facts.source.id,'checkpoint-16');assert.equal(facts.source.unavailable,true);assert.equal(facts.hasView,true);assert.equal(facts.hasSourceView,true);assert.equal(facts.active.id,'checkpoint-2506');
 const missing=await f.r.store.historyNavigationFacts(f.jobId,{checkpointId:'absent',viewSha256:f.state.entries[0].viewSha256});assert.equal(missing.source,null);assert.equal(missing.hasView,true);assert.equal(missing.hasSourceView,false);
 await assert.rejects(()=>f.r.store.historyNavigationFacts(f.jobId,{expectedGeneration:40}),e=>e.code==='HISTORY_PAGE_STALE');
});
await check('empty History and arbitrary legacy text remain reachable without new cap',async()=>{
 const f=fixture(),empty=await f.r.store.readHistoryPage('empty');assert.equal(empty.total,0);assert.deepEqual(copy(empty.entries),[]);assert.equal(empty.older,null);
 const id='odd<&"\u{1f600}'+ 'i'.repeat(100000),label='l'.repeat(150000);f.row.value.entries[0].id=id;f.row.value.entries[0].label=label;
 const page=await f.r.store.readHistoryPage(f.jobId,{selectedId:id});assert.equal(page.selected.id,id);assert.equal(page.selected.label,label);assert.equal(page.readCost,'LEGACY_COMPLETE_HISTORY_ROW');
});
await check('actual UI renders at most100 options, total and persistent off-page selection',async()=>{
 const f=fixture(),u=uiFor(f);await u.context.refreshHistory();assert.equal((u.host.innerHTML.match(/<option /g)||[]).length,100);assert.match(u.host.innerHTML,/1–100 of 2507/);
 const selected=u.context.historyDestination.checkpointId;await u.controls.get('#history-older-page').run();assert.equal(u.context.historyDestination.checkpointId,selected);assert.equal(u.version.selectedIndex,-1);
 const capture=u.controls.get('#history-restore').options.capture();assert.equal(capture.checkpointId,selected,'RESTORE_SELECTED_NOT_DOM_DEFAULT');assert.match(u.host.innerHTML,/selected version is on another page/);assert.equal((u.host.innerHTML.match(/<option /g)||[]).length,100);
 u.version.value='checkpoint-2406';u.version.onchange();assert.equal(u.context.historyDestination.checkpointId,'checkpoint-2406');assert.equal(u.controls.get('#history-restore').options.capture().checkpointId,'checkpoint-2406');
});
await check('stale UI cursor refresh retains chosen identity, deletion remains explicit',async()=>{
 const f=fixture(),u=uiFor(f);await u.context.refreshHistory();const selected=u.context.historyDestination.checkpointId;f.row.value.generation++;
 await u.controls.get('#history-older-page').run();assert.equal(u.context.historyDestination.checkpointId,selected);assert.equal(u.context.historyState.generation,42);assert.equal(u.announcements.length,1);
 f.row.value.entries=f.row.value.entries.filter(e=>e.id!==selected);f.row.value.activeId='checkpoint-2505';f.row.value.generation++;
 await u.context.refreshHistory();assert.equal(u.context.historyDestination.checkpointId,selected);assert.match(u.host.innerHTML,/selected version is no longer available/);assert.throws(()=>u.controls.get('#history-restore').options.capture(),/available saved version/);
});
await check('late foreign project page cannot replace newer requested page',async()=>{
 const f=fixture(),u=uiFor(f);await u.context.refreshHistory();let release;
 const original=u.context.projectStore.readHistoryPage;u.context.projectStore.readHistoryPage=async(id,opts)=>{if(id==='delayed'){await new Promise(resolve=>{release=resolve;});}return original(id,opts);};
 const old=u.context.readShownHistoryPage('delayed');await u.context.readShownHistoryPage(f.jobId);release();assert.equal(await old,null);assert.equal(u.context.historyBrowseState,null);assert.equal(u.context.__page().jobId,f.jobId);
});
await check('late same-project page cannot roll back newer overview generation',async()=>{
 const f=fixture(),u=uiFor(f);await u.context.refreshHistory();let release,held=true;
 const original=u.context.projectStore.readHistoryPage;u.context.projectStore.readHistoryPage=async(id,opts)=>{const result=await original(id,opts);if(held){held=false;await new Promise(resolve=>{release=resolve;});}return result;};
 const old=u.context.readShownHistoryPage(f.jobId);while(!release)await new Promise(resolve=>setImmediate(resolve));f.row.value.generation++;
 await u.context.refreshHistory();assert.equal(u.context.historyState.generation,42);release();assert.equal(await old,null);assert.equal(u.context.historyState.generation,42,'NO_GENERATION_ROLLBACK');
});
await check('selection during a held refresh survives completion and restore capture',async()=>{
 const f=fixture(),u=uiFor(f);await u.context.refreshHistory();let release,held=true;
 const original=u.context.projectStore.readHistoryPage;u.context.projectStore.readHistoryPage=async(id,opts)=>{const result=await original(id,opts);if(held){held=false;await new Promise(resolve=>{release=resolve;});}return result;};
 const pending=u.context.refreshHistory();while(!release)await new Promise(resolve=>setImmediate(resolve));
 u.version.value='checkpoint-2499';u.version.onchange();release();await pending;
 assert.equal(u.context.historyDestination.checkpointId,'checkpoint-2499','SELECTION_DURING_REFRESH');assert.equal(u.controls.get('#history-restore').options.capture().checkpointId,'checkpoint-2499');
});
const faults=[];
for(const [name,before,after,oracle] of [
 ['ignore-generation','cursor.generation!==generation||cursor.entryCount!==total','cursor.entryCount!==total','GENERATION_STALENESS'],
 ['remove-page-budget','limit>HISTORY_PAGE_LIMIT','false','PAGE_BUDGET']]){
 assert.equal(sources['project-store.js'].split(before).length,2);const f=fixture({'project-store.js':sources['project-store.js'].replace(before,after)});let detected=false;
 try{if(name==='ignore-generation'){const first=await f.r.store.readHistoryPage(f.jobId);f.row.value.generation++;await assert.rejects(()=>f.r.store.readHistoryPage(f.jobId,{cursor:first.older}),e=>e.code==='HISTORY_PAGE_STALE',oracle);}else await assert.rejects(()=>f.r.store.readHistoryPage(f.jobId,{limit:101}),e=>e.code==='HISTORY_PAGE_RANGE_INVALID',oracle);}catch(error){detected=error.code==='ERR_ASSERTION'&&error.message.includes(oracle);}
 assert.equal(detected,true);faults.push({name,oracle,detected});
}
{
 const before='return {checkpointId:selected,jobId:targetJobId};',after="return {checkpointId:$('#history-version').value,jobId:targetJobId};";
 assert.equal(sources['app-core.js'].split(before).length,2);const f=fixture(),u=uiFor(f,sources['app-core.js'].replace(before,after));await u.context.refreshHistory();const selected=u.context.historyDestination.checkpointId;await u.controls.get('#history-older-page').run();let detected=false;
 try{assert.equal(u.controls.get('#history-restore').options.capture().checkpointId,selected,'RESTORE_SELECTED_NOT_DOM_DEFAULT');}catch(error){detected=error.code==='ERR_ASSERTION'&&error.message.includes('RESTORE_SELECTED_NOT_DOM_DEFAULT');}assert.equal(detected,true);faults.push({name:'restore-dom-default',oracle:'RESTORE_SELECTED_NOT_DOM_DEFAULT',detected});
}
{
 const before='destination.onchange=()=>{historyReadSequence++;historyDestination',after='destination.onchange=()=>{historyDestination';
 assert.equal(sources['app-core.js'].split(before).length,2);const f=fixture(),u=uiFor(f,sources['app-core.js'].replace(before,after));await u.context.refreshHistory();let release,held=true;
 const original=u.context.projectStore.readHistoryPage;u.context.projectStore.readHistoryPage=async(id,opts)=>{const result=await original(id,opts);if(held){held=false;await new Promise(resolve=>{release=resolve;});}return result;};
 const pending=u.context.refreshHistory();while(!release)await new Promise(resolve=>setImmediate(resolve));u.version.value='checkpoint-2499';u.version.onchange();release();await pending;let detected=false;
 try{assert.equal(u.context.historyDestination.checkpointId,'checkpoint-2499','SELECTION_DURING_REFRESH');}catch(error){detected=error.code==='ERR_ASSERTION'&&error.message.includes('SELECTION_DURING_REFRESH');}assert.equal(detected,true);faults.push({name:'ignore-new-selection',oracle:'SELECTION_DURING_REFRESH',detected});
}
const report={result:'PASS',synthetic:true,actualBrowser:false,boundedLegacyIO:false,scope:'Actual store and extracted UI owners in isolated transaction/DOM adapters; no native IndexedDB or bounded legacy byte-I/O claim',sourceSha256:Object.fromEntries(Object.entries(sources).map(([name,value])=>[name,createHash('sha256').update(value).digest('hex')])),caseCount:cases.length,cases,faults};
console.log(JSON.stringify(report,null,2));
