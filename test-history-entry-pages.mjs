import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const h=projectStoreRuntime({storageWorker:false}),id='PAGED-HISTORY-ACCEPTANCE',rootKey='recovery:'+id;
let current=h.core.createBlankState(id);
h.engine.ensureShape(current);h.engine.recalculate(current);
current=await h.store.writeProject(current,{expectedProjectRevision:0});
const options={expectedProjectRevision:current.revision},view=scrollY=>h.copy({activeView:'Workflow',activeStage:1,scrollY});
await h.store.beginHistorySession('initial');
const firstView=await h.store.saveCheckpoint(id,{...options,view:view(1)});
const records=h.rows.get('meta'),header=records.get(rootKey),state=header.value,first=records.get(rootKey+':snapshot:'+firstView).value;
const body=JSON.parse(gunzipSync(Buffer.from(await first.blob.arrayBuffer())).toString('utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const checkpointIds=Array.from(state.entries,entry=>entry.id);
// Populate a v3 fixture off the measured path. Each new view has a real gzip
// body, public envelope digest, descriptor digest and independently bound ID.
for(let i=2;i<2048;i++){
 const checkpoint='checkpoint-'+i,parentId=state.activeId,bodyView=view(i);
 const payload={...body,id:checkpoint,parentId,view:bodyView};
 delete payload.packageSha256;
 payload.packageSha256=h.runtime.closedLoopHash.sha256Value(h.copy(payload));
 const zipped=gzipSync(JSON.stringify(payload)),blob=new Blob([zipped],{type:'application/gzip'});
 const snapshot={...first,id:checkpoint,parentId,viewSha256:h.runtime.closedLoopHash.sha256Value(bodyView),sha256:sha(zipped),byteSize:blob.size,blob};
 const {blob:unused,...descriptor}=snapshot;
 state.entries.push(h.copy(descriptor));state.activeId=checkpoint;state.compressedProjectBytes+=blob.size;
 const key=rootKey+':snapshot:'+checkpoint;
 records.set(key,{key,value:h.copy(snapshot),updatedAt:header.updatedAt});
 checkpointIds.push(checkpoint);
}
assert.equal((await h.store.readHistoryView(id,'checkpoint-1024')).scrollY,1024);
const extra=await h.store.saveCheckpoint(id,{...options,view:view(2048)});
checkpointIds.push(extra);
const raw=h.rows.get('meta').get(rootKey);
assert.equal(raw.historyPages.count,2049);
assert.equal(raw.historyPages.schema,'closed-loop-history-entries/3');
assert.equal(typeof raw.historyPages.indexRoot,'string');
assert.equal(raw.value.entries,null);
assert.deepEqual(Array.from((await h.store.historyList(id)).entries,row=>row.id),checkpointIds);
const newest=await h.store.readHistoryPage(id,{limit:20});
assert.equal(newest.readCost,'PAGED_HISTORY_ENTRIES');assert.equal(newest.entries[0].id,extra);
const selected=await h.store.readHistoryPage(id,{selectedId:'checkpoint-1024',limit:50});
assert.equal(selected.selected.id,'checkpoint-1024');assert.ok(selected.entries.some(row=>row.id==='checkpoint-1024'));
const anchor='historyEntries:v1:'+id.length+':'+id+':',pageRows=()=>Array.from({length:33},(_,index)=>sha(JSON.stringify(h.rows.get('meta').get(anchor+index).value))),before=pageRows();
const second=await h.store.saveCheckpoint(id,{...options,view:view(2049)});
const after=h.rows.get('meta').get(rootKey).historyPages;
assert.equal(after.count,2050);assert.deepEqual(pageRows().slice(0,32),before.slice(0,32));assert.notEqual(pageRows()[32],before[32]);
await assert.rejects(()=>h.store.readHistoryPage(id,{cursor:newest.older}),e=>e.code==='HISTORY_PAGE_STALE');
await assert.rejects(()=>h.store.metaPut(anchor+'0',{}),e=>e.code==='HISTORY_PAGE_WRITE_RESERVED');
const broken=h.rows.get('meta').get(anchor+'32'),original=broken.value[0].label;
broken.value[0].label+=' damaged';
await assert.rejects(()=>h.store.historyList(id),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
await assert.rejects(()=>h.store.saveCheckpoint(id,{...options,view:view(2050)}),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
assert.equal(h.rows.get('meta').get(rootKey).historyPages.count,2050);
broken.value[0].label=original;
// Damage the actual tail page after preparation, before its read/write owner
// opens. The root and its directory retain their same generation and digests.
const open=h.runtime.openStorageTransaction,tamperedKey=anchor+'32';
let tamper=true,oldLabel;
h.runtime.openStorageTransaction=async(names,mode)=>{
 if(tamper&&mode==='readwrite'&&(Array.isArray(names)?names:[names]).includes('projects')){
   const tail=h.rows.get('meta').get(tamperedKey);oldLabel=tail.value[0].label;
   tail.value[0].label+=' altered between transactions';tamper=false;
 }
 return open(names,mode);
};
await assert.rejects(()=>h.store.saveCheckpoint(id,{...options,view:view(2050)}),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
assert.equal(tamper,false);assert.equal(h.rows.get('meta').get(rootKey).historyPages.count,2050);
h.rows.get('meta').get(tamperedKey).value[0].label=oldLabel;h.runtime.openStorageTransaction=open;
const retried=await h.store.saveCheckpoint(id,{...options,view:view(2050)});
assert.equal((await h.store.readHistoryView(id,retried)).scrollY,2050);
assert.equal((await h.store.readHistoryView(id,second)).scrollY,2049);
assert.equal((await h.store.readHistoryView(id,'checkpoint-1024')).scrollY,1024);
assert.equal((await h.store.restoreCheckpoint(id,checkpointIds[0],options)).project.job.JOB_ID,id);
const summaries=Object.fromEntries(Array.from({length:64},(_,index)=>{
 const jobId='existing-'+index;
 return [jobId,{jobId,title:'Existing project '+index,activeId:'saved-'+index,activeRevision:index,removed:index%5===0}];
}));
await h.store.metaPut('recoveryCatalog',h.copy(summaries));
const restoredProject=await h.store.readProject(id);
await h.store.saveCheckpoint(id,{expectedProjectRevision:restoredProject.revision,view:view(2051)});
const listing=await h.store.listRecoverableProjects();
assert.deepEqual(Array.from(listing,row=>row.jobId),[...Object.keys(summaries),id]);
assert.equal(h.rows.get('meta').get('recoveryCatalog').historyListings,65);
const retainedListing=h.rows.get('meta').get('historyListing:v1:existing-17');
await h.store.saveCheckpoint(id,{expectedProjectRevision:restoredProject.revision,view:view(2052)});
assert.deepEqual(h.rows.get('meta').get('historyListing:v1:existing-17'),retainedListing);
assert.equal((await h.store.metaGet('recoveryCatalog'))[id].activeId,(await h.store.historyList(id)).activeId);
await assert.rejects(()=>h.store.metaPut('historyListing:v1:'+id,{}),e=>e.code==='HISTORY_PAGE_WRITE_RESERVED');
await h.store.metaPut('recoveryCatalog',h.copy({reset:summaries['existing-0']}));
assert.deepEqual(Array.from(Object.keys(await h.store.metaGet('recoveryCatalog'))),['reset']);
assert.equal([...h.rows.get('meta').keys()].filter(key=>key.startsWith('historyListing:v1:')).length,0);
// Inline catalogs use string property keys and preserve the caller's job ID in
// the summary. Migration and subsequent writes must keep both behaviors.
let numericProject=h.core.createBlankState('42');
h.engine.ensureShape(numericProject);h.engine.recalculate(numericProject);
numericProject=await h.store.writeProject(numericProject,{expectedProjectRevision:0});
const mixedCatalog={...summaries,'42':{...summaries['existing-3'],jobId:'42'},'7':{...summaries['existing-4'],jobId:7}};
await h.store.metaPut('recoveryCatalog',h.copy(mixedCatalog));
const numericOptions={expectedProjectRevision:numericProject.revision};
for(const [index,requested] of [42,'42',42].entries()){
 const saved=await h.store.saveCheckpoint(requested,{...numericOptions,view:view(index+1)});
 assert.equal(h.rows.get('meta').get('recoveryCatalog').historyListings,Object.keys(mixedCatalog).length);
 const summariesAfter=await h.store.metaGet('recoveryCatalog');
 assert.equal(summariesAfter['42'].jobId,requested);
 assert.equal(summariesAfter['42'].activeId,saved);
 assert.equal(summariesAfter['7'].jobId,7);
 assert.deepEqual(Object.keys(summariesAfter),Object.keys(mixedCatalog));
}
const physicalSummary=h.rows.get('meta').get('historyListing:v1:42');
physicalSummary.value.jobId=43;
await assert.rejects(()=>h.store.listRecoverableProjects(),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
physicalSummary.value.jobId=42;

// The same two directional controls used by the application must recheck the
// selected ID against today's ancestor and redo stack before activation.
const stepOptions=(project,mode)=>({expectedProjectRevision:project.revision,mode,requireNavigationTarget:true});
const changeTitle=async title=>{
 const project=await h.store.readProject(id);project.job.JOB_TITLE=title;
 return h.store.writeProject(project,{expectedProjectRevision:project.revision});
};
const titleB=await changeTitle('Continuation B'),headB=(await h.store.historyList(id)).activeId;
const titleC=await changeTitle('Continuation C'),headC=(await h.store.historyList(id)).activeId;
assert.equal((await h.store.readHistoryPage(id)).overview.undoId,headB);
const wrongId=checkpointIds[0];
assert.notEqual(wrongId,headB);
const currentHeader=()=>h.rows.get('meta').get(rootKey);
const pagedHeader=currentHeader();
pagedHeader.historyPages.undoId=wrongId;
await assert.rejects(()=>h.store.readHistoryPage(id),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
await assert.rejects(()=>h.store.restoreCheckpoint(id,wrongId,stepOptions(titleC,'UNDO')),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
assert.equal((await h.store.readProject(id)).projectSha256,titleC.projectSha256);
currentHeader().historyPages.undoId=headB;
// An obsolete button can also refer to a perfectly intact but unrelated ID.
await assert.rejects(()=>h.store.restoreCheckpoint(id,wrongId,stepOptions(titleC,'UNDO')),e=>e.code==='HISTORY_NAVIGATION_CHANGED');
assert.equal((await h.store.historyList(id)).activeId,headC);
assert.equal((await h.store.readProject(id)).revision,titleC.revision);
const undone=await h.store.restoreCheckpoint(id,headB,stepOptions(titleC,'UNDO'));
assert.equal(undone.project.job.JOB_TITLE,titleB.job.JOB_TITLE);
assert.equal((await h.store.readHistoryPage(id)).overview.redoId,headC);
const originalRedo=currentHeader().value.redo;
currentHeader().value.redo=[wrongId,...originalRedo];
await assert.rejects(()=>h.store.readHistoryPage(id),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
currentHeader().value.redo=originalRedo;
await assert.rejects(()=>h.store.restoreCheckpoint(id,wrongId,stepOptions(undone.project,'REDO')),e=>e.code==='HISTORY_NAVIGATION_CHANGED');
assert.equal((await h.store.historyList(id)).activeId,headB);
assert.equal((await h.store.readProject(id)).revision,undone.project.revision);
const redone=await h.store.restoreCheckpoint(id,headC,stepOptions(undone.project,'REDO'));
assert.equal(redone.project.job.JOB_TITLE,titleC.job.JOB_TITLE);
assert.equal((await h.store.readHistoryPage(id)).overview.redoId,null);
console.log(JSON.stringify({result:'PASS',environment:'Node transaction adapter',migrated:2048,afterAppends:2050,pageWidth:64,readBack:[0,1024,2049],staleCursor:true,corruptPageRefused:true,sameGenerationTailTamperRejected:true,retryCount:2051,perProjectCatalog:true,verifiedNavigation:true},null,2));
