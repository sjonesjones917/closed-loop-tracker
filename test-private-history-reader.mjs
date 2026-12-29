import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {seedPrivateHistory} from './test-private-history-fixture.mjs';
const names=['project-store.js','app-core.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','byte-page-codec-v2.js'],sources=Object.fromEntries(names.map(name=>[name,fs.readFileSync(name,'utf8')])),sha=bytes=>createHash('sha256').update(bytes).digest('hex'),cases=[];
const fault=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8)||null,selectedCase=process.argv.find(arg=>arg.startsWith('--case='))?.slice(7)||null;
const edits={
 'late-entry-capture':['history-catalog-reader.js',"  const captured=fields(entryRef,['snapshot','ordinal']);captured.snapshot=captureSnapshot(captured.snapshot);\n  const opened=await open(jobId,signal),ordinal=","  const opened=await open(jobId,signal);const captured=fields(entryRef,['snapshot','ordinal']);captured.snapshot=captureSnapshot(captured.snapshot);const ordinal="],
 'ignore-abort-after-open':['project-store.js',"try{if(signal?.aborted){abort();throw storageError('History inspection was cancelled.','PRIVATE_HISTORY_READ_ABORTED');}const row=","try{const row="],
 'all-visible':['history-catalog-reader.js','entries.length<limit','true'],
 'skip-final-binding':['history-catalog-reader.js','await summary(opened,selectedOrdinal);await unchanged(opened);','await summary(opened,selectedOrdinal);void opened;'],
 'hide-truncation':['history-catalog-reader.js','complete=false;break;','break;'],
 'opaque-as-checkpoint':['app-core.js','historyDestination=page.selectedRef?{jobId,entryRef:page.selectedRef}:null;','historyDestination=page.selectedRef?{jobId,checkpointId:page.selected?.token}:null;']
};
let executed={...sources};if(fault){const [file,before,after]=edits[fault]||[];assert(file,'KNOWN_FAULT');assert.equal(sources[file].split(before).length,2,'EXACT_FAULT_ANCHOR');executed[file]=sources[file].replace(before,after);}
const faultCase={'late-entry-capture':'entry-reference-capture-and-abort-during-open','ignore-abort-after-open':'entry-reference-capture-and-abort-during-open','all-visible':'actual-store-every-ordinal-bounded-page-and-zero-writes','skip-final-binding':'binding-change-cursor-scope-and-current-activation-refuse','hide-truncation':'bounded-preview-full-disclosure-and-actual-ui-segments','opaque-as-checkpoint':'actual-ui-opaque-selection-paging-and-no-restore-export-binding'};
async function check(id,run){if(selectedCase&&selectedCase!==id||fault&&id!==faultCase[fault])return;try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{name:error.name,code:error.code,message:error.message,stack:error.stack}});}}
async function fixture(count=237,options={}){
 const seed=await seedPrivateHistory(count,options),r=projectStoreRuntime({sourceOverrides:executed,storageWorker:false}),key='recovery:'+seed.jobId,meta=r.rows.get('meta');let reads=0,maxPage=0,writes=0,bindingReads=0,onBinding=null;
 for(const [id,bytes]of seed.pages)meta.set('privatePage:v2:body:'+id,{key:'privatePage:v2:body:'+id,value:r.copy(bytes),updatedAt:'2026-01-01'});
 meta.set(key,{key,historyStorage:r.copy(seed.binding),updatedAt:'2026-01-01'});
 const open=r.runtime.openStorageTransaction;r.runtime.openStorageTransaction=async(names,mode)=>{
  if(mode==='readwrite')writes++;const tx=await open(names,mode),objectStore=tx.objectStore;tx.objectStore=name=>{const store=objectStore(name),get=store.get;store.get=id=>{reads++;if(id===key){bindingReads++;onBinding?.(bindingReads);}const result=get(id);if(String(id).startsWith('privatePage:v2:body:'))maxPage=Math.max(maxPage,result.result?.value?.byteLength||0);return result;};return store;};return tx;
 };
 const fingerprint=()=>sha(JSON.stringify([...meta].map(([id,row])=>[id,row.value instanceof Uint8Array?['bytes',sha(row.value)]:row])));
 return {r,seed,key,meta,fingerprint,stats:()=>({reads,maxPage,writes,bindingReads}),set onBinding(value){onBinding=value;}};
}
function uiFor(f){
 const controls=new Map(),version={value:'',selectedIndex:0},host={innerHTML:''},errors=[];Object.defineProperty(version,'selectedIndex',{get(){return this._selectedIndex??0;},set(value){this._selectedIndex=value;if(value===-1)this.value='';}});
 const context=vm.createContext({projectStore:f.r.store,current:{job:{JOB_ID:'CURRENT-LEGACY'}},historyState:{jobId:'CURRENT-LEGACY',generation:1},historyBrowseState:null,historyDestination:null,recoveryProjects:[],quarantinedProjects:[],responseStagingRecovery:[],responseStagingRecoveryReadError:null,pendingBackupImports:{},APPLICATION_SESSION_ID:'session',console,
 document:{querySelectorAll:()=>[]},$:selector=>selector==='#project-history'?host:selector==='#history-version'?version:null,esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 quarantineMarkup:()=>'',responseStagingRecoveryMarkup:()=>'',bindAction:(selector,run,label,options)=>controls.set(selector,{run,options}),setControlDisabled(){},paintPendingBackupImport(){},announce(){},restoreHistoryVersion(){throw Error('OPAQUE_RESTORE_CALLED');},exportHistoryRecoveryBackup(){throw Error('UNSUPPORTED_EXPORT_CALLED');},exportHistoryEvidence(){throw Error('UNSUPPORTED_EXPORT_CALLED');},reportActionFailure:error=>errors.push(error),runOperatorAction:async(_label,run)=>run()});
 const source=executed['app-core.js'],extract=(a,b)=>{const begin=source.indexOf(a),end=source.indexOf(b,begin+a.length);assert(begin>=0&&end>begin);return source.slice(begin,end);};
 vm.runInContext(extract('let historyPageState=null,','function responseStagingRecoveryMarkup(')+extract('// The seeded carrier has no restore lifecycle yet.','// A capture is saved as the current view'),context);
 return {context,controls,version,host,errors};
}
await check('actual-store-every-ordinal-bounded-page-and-zero-writes',async()=>{
 const f=await fixture(),before=f.fingerprint();let page=await f.r.store.readHistoryPage(f.seed.jobId),all=[],selected=page.selectedRef;
 do{assert(page.entries.length<=100,'PRIVATE_HISTORY_VISIBLE_BOUND');assert.equal(page.total,237,'PRIVATE_HISTORY_EXACT_TOTAL');assert.equal(page.inspectionOnly,true);assert.equal(page.pinAcquired,false);all.push(...page.entries.map(row=>row.ordinal));assert.deepEqual(page.selectedRef,selected);page=page.older?await f.r.store.readHistoryPage(f.seed.jobId,{cursor:page.older,selectedRef:selected}):null;}while(page);
 assert.deepEqual(all,Array.from({length:237},(_,i)=>236-i));assert.equal(f.fingerprint(),before,'PRIVATE_HISTORY_NO_READ_WRITES');assert.equal(f.stats().writes,0);assert(f.stats().maxPage<=65536);return {total:all.length,...f.stats()};
});
await check('actual-ui-opaque-selection-paging-and-no-restore-export-binding',async()=>{
 const f=await fixture(),u=uiFor(f);await u.context.readShownHistoryPage(f.seed.jobId);assert.equal((u.host.innerHTML.match(/<option /g)||[]).length,100);assert.match(u.host.innerHTML,/1–100 of 237/);assert.equal(u.context.historyDestination.checkpointId,undefined,'OPAQUE_SELECTION_NOT_CHECKPOINT_ID');assert(u.context.historyDestination.entryRef);
 assert(!u.controls.has('#history-restore'),'NO_UNSUPPORTED_RESTORE_BINDING');assert(!u.controls.has('#history-export-evidence'));assert(!u.controls.has('#history-export-recovery-backup'));assert.match(u.host.innerHTML,/Restore unavailable/);assert.match(u.host.innerHTML,/Original data is preserved/);
 const selected=JSON.stringify(u.context.historyDestination.entryRef);await u.controls.get('#history-older-page').run();assert.equal(JSON.stringify(u.context.historyDestination.entryRef),selected);assert.equal(u.version.selectedIndex,-1);u.version.value=u.context.historyBrowseState.entries[1].token;u.version.onchange();assert.equal(u.context.historyDestination.entryRef.ordinal,135);assert.equal(u.context.historyDestination.checkpointId,undefined,'OPAQUE_SELECTION_NOT_CHECKPOINT_ID');return {visible:100,offPagePreserved:true,noCheckpointCoercion:true};
});
await check('bounded-preview-full-disclosure-and-actual-ui-segments',async()=>{
 const f=await fixture(2,{long:true}),u=uiFor(f);await u.context.readShownHistoryPage(f.seed.jobId);const page=u.context.historyBrowseState;assert.equal(page.selected.label.truncated,true,'LONG_PREVIEW_EXPLICIT');assert(page.selected.label.text.length<=160);let chunks=0,actual='';for await(const chunk of f.r.store.streamHistoryEntryField(f.seed.jobId,page.selectedRef,'label')){assert(chunk.length<=16384);actual+=chunk;chunks++;}assert.equal(actual,f.seed.actual[1].label);
 let disclosed='',segments=0;for(;;){await u.controls.get('#history-inspect-label').run();const state=vm.runInContext('privateHistoryDisclosure',u.context);assert(state.text.length<=16384,'UI_SEGMENT_BOUND');if(state.done)break;disclosed+=state.text;segments++;}assert.equal(disclosed,actual);assert(segments>1);assert.equal(f.stats().writes,0);return {chunks,segments,utf16Units:actual.length,zeroOptionalConversion:true};
});
await check('binding-change-cursor-scope-and-current-activation-refuse',async()=>{
 const f=await fixture(3),page=await f.r.store.readHistoryPage(f.seed.jobId);await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId,{cursor:{...page.cursor,snapshot:{...page.snapshot,generation:99}}}),e=>e.code==='HISTORY_PAGE_STALE');
 // Modify the adapter snapshot exactly when the final binding read is made.
 const open=f.r.runtime.openStorageTransaction;let rootReads=0;f.r.runtime.openStorageTransaction=async(names,mode)=>{const tx=await open(names,mode),getStore=tx.objectStore;tx.objectStore=name=>{const store=getStore(name),get=store.get;store.get=id=>{const result=get(id);if(id===f.key&&++rootReads===3)result.result.historyStorage.generation++;return result;};return store;};return tx;};
 await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId),e=>e.code==='HISTORY_PAGE_STALE','FINAL_BINDING_STALENESS');
 const g=await fixture(1),u=uiFor(g);u.context.current.job.JOB_ID=g.seed.jobId;u.context.projectStore={...g.r.store,listRecoverableProjects:async()=>[],listQuarantinedProjects:async()=>[],pendingBackupImportIdentity:async()=>null,listResponseStagingRecovery:async()=>[]};await assert.rejects(()=>u.context.refreshHistory(),e=>e.code==='PRIVATE_HISTORY_STORAGE_UNSUPPORTED');assert.equal(u.context.historyState.jobId,'CURRENT-LEGACY');
 return {finalBindingChecked:true,currentActivationExplicitlyUnsupported:true};
});
await check('actual-page-byte-corruption-missing-mixed-and-future-refuse',async()=>{
 const f=await fixture(1),row=f.meta.get('privatePage:v2:body:'+f.seed.binding.logicalRoot.id),original=row.value;row.value=Uint8Array.from(original,x=>x^1);await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId),e=>e.code==='LOGICAL_NODE_INVALID');row.value=original;
 f.meta.get(f.key).value={entries:[]};await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId),e=>e.code==='PRIVATE_HISTORY_STORAGE_INVALID');delete f.meta.get(f.key).value;
 f.meta.get(f.key).historyStorage.schema='future';await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId),e=>e.code==='PRIVATE_HISTORY_STORAGE_UNSUPPORTED');f.meta.get(f.key).historyStorage.schema=f.seed.binding.schema;assert.equal((await f.r.store.readHistoryPage(f.seed.jobId)).total,1);return {noFakeEmpty:true,validRetry:true};
});
await check('aborted-inspection-no-writes-or-late-page',async()=>{
 const f=await fixture(1),controller=new AbortController();controller.abort();await assert.rejects(()=>f.r.store.readHistoryPage(f.seed.jobId,{signal:controller.signal}),e=>e.code==='PRIVATE_HISTORY_READ_ABORTED');assert.equal(f.stats().writes,0);return {abortRefused:true};
});
await check('entry-reference-capture-and-abort-during-open',async()=>{
 const f=await fixture(2),page=await f.r.store.readHistoryPage(f.seed.jobId),selected=f.r.copy(page.selectedRef);let enter,release,hold=true;
 const entered=new Promise(resolve=>enter=resolve),gate=new Promise(resolve=>release=resolve),open=f.r.runtime.openStorageTransaction;
 f.r.runtime.openStorageTransaction=async(...args)=>{if(hold){hold=false;enter();await gate;}return open(...args);};
 const stream=f.r.store.streamHistoryEntryField(f.seed.jobId,selected,'label'),pending=stream.next();await Promise.race([entered,pending.then(()=>{throw Error('Expected deferred binding read.');})]);selected.ordinal=0;selected.snapshot.generation=99;release();let item,error;try{item=await pending;}catch(caught){error=caught;}assert.equal(error,undefined,'ENTRY_REFERENCE_CAPTURE_BEFORE_AWAIT');assert.equal(item.value,'Version 1','ENTRY_REFERENCE_CAPTURE_BEFORE_AWAIT');await stream.return();
 const g=await fixture(1),controller=new AbortController(),openG=g.r.runtime.openStorageTransaction;let opened=0,getsAfterAbort=0,aborted=0;
 g.r.runtime.openStorageTransaction=async(...args)=>{const tx=await openG(...args);if(++opened===2){controller.abort();const getStore=tx.objectStore,abort=tx.abort;tx.abort=()=>{aborted++;return abort();};tx.objectStore=name=>{const store=getStore(name),get=store.get;store.get=key=>{getsAfterAbort++;return get(key);};return store;};}return tx;};
 await assert.rejects(()=>g.r.store.readHistoryPage(g.seed.jobId,{signal:controller.signal}),e=>e.code==='PRIVATE_HISTORY_READ_ABORTED');assert.equal(getsAfterAbort,0,'ABORT_AFTER_OPEN_BEFORE_GET');assert(aborted>=1);assert.equal(g.stats().writes,0);return {capturedBeforeAwait:true,abortedBeforeGet:true};
});
const report={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',fault,selectedCase,sourceSha256:Object.fromEntries(names.map(name=>[name,sha(sources[name])])),executedSha256:Object.fromEntries(names.map(name=>[name,sha(executed[name])])),actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,pinAcquired:false,boundedLegacyIO:false,cases};console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
