import assert from 'node:assert/strict';
import {createHash,createDecipheriv,pbkdf2Sync} from 'node:crypto';
import {serialize} from 'node:v8';
import {gunzipSync,gzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const runtime=()=>projectStoreRuntime({storageWorker:false});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.parse(JSON.stringify(value));
const password='synthetic recovery package password';
const schema4='closed-loop-history-entries/4';

async function seed(count,extraSources){
  // Take a genuine export through the original-source reader. Unknown JSON
  // members are valid retained evidence and are not part of the selected job.
  const author=runtime(),id='BOUNDED-HEADER',root='recovery:'+id;
  let p=author.core.createBlankState(id);author.engine.ensureShape(p);author.engine.recalculate(p);
  await author.store.writeProject(p,{expectedProjectRevision:0});
  const original=await author.store.exportPackage(id),payload=JSON.parse(gunzipSync(Buffer.from(await original.arrayBuffer())));
  delete payload.packageSha256;
  for(let i=0;i<extraSources;i++)payload['historicExtension'+i]={ordinal:i,literal:'Original source '+i+' / é'};
  const hash=author.runtime.closedLoopHash;
  payload.packageSha256=hash.sha256Value(author.copy(payload));
  const input=new Blob([gzipSync(hash.stableStringify(author.copy(payload)))],{type:'application/gzip'});
  const h=runtime(),store=h.store,project=await store.importPackage(input),snapshotKey=id=>root+':snapshot:'+id;
  const view=n=>h.copy({activeView:'Workflow',activeStage:1,scrollY:n,drafts:{}});
  const opts={expectedProjectRevision:project.revision};
  await store.saveCheckpoint(id,{...opts,view:view(0)});
  const activeId=await store.saveCheckpoint(id,{...opts,view:view(1)});
  const state=await store.metaGet(root),template=await store.metaGet(snapshotKey(activeId));
  assert.ok(state.sourceArchiveReferences&&Object.keys(state.sourceArchiveReferences).length>0,'The ordinary import must preserve a real canonical original source reference.');
  assert.ok(Object.keys(state.sourceArchives).length>=extraSources+1);
  const bodyTemplate=JSON.parse(gunzipSync(Buffer.from(await template.blob.arrayBuffer())));
  assert.ok(bodyTemplate.projectReference,'Seed projections share the actual retained project root.');
  const facts=[],redo=[];
  const rows=h.rows.get('meta');
  for(let i=state.entries.length;i<count;i++){
    const checkpoint='synthetic-old-'+i,parentId=redo.at(-1)||activeId;
    const body={...bodyTemplate,id:checkpoint,parentId,view:view(i)};
    const measured=body.workSha256,unavailable=i%16===0;
    if(unavailable)body.workSha256='0'.repeat(64);
    delete body.packageSha256;body.packageSha256=h.runtime.closedLoopHash.sha256Value(h.copy(body));
    const compressed=gzipSync(JSON.stringify(body)),blob=new Blob([compressed],{type:'application/gzip'});
    const {blob:ignore,...base}=template;
    const entry=h.copy({...base,id:checkpoint,parentId,workSha256:body.workSha256,viewSha256:h.runtime.closedLoopHash.sha256Value(body.view),byteSize:blob.size,sha256:sha(compressed)});
    state.entries.push(entry);state.compressedProjectBytes+=blob.size;redo.push(checkpoint);
    rows.set(snapshotKey(checkpoint),{key:snapshotKey(checkpoint),value:{...entry,blob},updatedAt:template.createdAt});
    if(unavailable)facts.push({checkpointId:checkpoint,snapshotSha256:entry.sha256,
      descriptorSha256:h.runtime.closedLoopHash.sha256Value(entry),issues:[{checkpointId:checkpoint,declaredWorkSha256:body.workSha256,measuredWorkSha256:measured}]});
  }
  assert.equal(state.activeId,activeId);state.redo=redo;
  state.compatibility={schema:h.runtime.closedLoopWorkflowSchema.RECOVERY_COMPATIBILITY_CONTRACT.schema,observations:facts};
  assert.ok(h.runtime.closedLoopWorkflowSchema.validateRecoveryCompatibility(state.compatibility).valid);
  const pending=h.copy(project);pending.job.JOB_TITLE='Correction awaiting a decision';
  const overlay=h.copy({...view(77),drafts:{'#stage-output':{value:'exact pending draft / é'}},
    pendingMutation:{baseProjectSha256:project.projectSha256,next:pending,impact:store.mutationImpact(project,pending),expectedProjectRevision:project.revision}});
  state.activeViewOverride=overlay;
  state.archivedHeaderExtension=Object.fromEntries([['__proto__',{literal:'Retained old header field / é'}],['constructor',false]]);
  state.transfers=Object.fromEntries(Array.from({length:count},(_,i)=>{
    const command='transfer-'+i;
    return [command,{commandId:command,deliveryId:'historical-delivery-'+i,intentId:'historical-intent-'+i,
      intentSha256:sha('intent '+i),artifactIds:['historical-file-'+i],byteHashes:[sha('artifact '+i)],
      destination:'Past synthetic destination '+i,channel:'FILE',result:i%2?'FAILED':'SUCCEEDED'}];
  }));
  // Seed a historical native-row carrier, independent of the new writer.
  // Preserve the genuine archive and snapshot bytes returned by public import.
  const prior=rows.get(root);
  for(const key of rows.keys())if(key.startsWith('historyEntries:v1:')||key.startsWith('historyIndex:v1:')||key.startsWith('historyMetadata:v1:'))rows.delete(key);
  rows.set(root,{key:root,value:h.copy(state),updatedAt:prior.updatedAt});
  return {h,store,id,root,project,activeId,overlay,initial:json(state),snapshotKey,opts};
}

function publicWriters(f){
 const opts=f.opts,store=f.store;
 return {
  coalesce:()=>store.saveCheckpoint(f.id,{...opts,view:f.h.copy(f.overlay),coalesceView:true}),
  edit:()=>{const next=f.h.copy(f.project);next.job.JOB_TITLE='New canonical title';return store.writeProject(next,opts);}
 };
}
function measure(f){
 const {h,root}=f,open=h.runtime.openStorageTransaction,inventory={gets:0,puts:0,deletes:0,keyScans:0,readBytes:0,writtenBytes:0,maxRoot:0,maxIndex:0,entryReads:0,entryWrites:0};
 const sizes=new Map();
 function track(row,write){
  if(!row)return;const key=row.key;
  if(!(key===root||key?.startsWith('historyIndex:v1:')||key?.startsWith('historyEntries:v1:')||key?.startsWith('historyMetadata:v1:')))return;
  const bytes=serialize(row).byteLength;
  if(write){inventory.puts++;inventory.writtenBytes+=bytes;}else{inventory.gets++;inventory.readBytes+=bytes;}
  if(key===root)inventory.maxRoot=Math.max(inventory.maxRoot,bytes);
  else if(key.startsWith('historyEntries:v1:'))inventory[write?'entryWrites':'entryReads']++;
  else{inventory.maxIndex=Math.max(inventory.maxIndex,bytes);sizes.set(key,(sizes.get(key)||0)+bytes);}
 }
 h.runtime.openStorageTransaction=async(names,mode)=>{
  const tx=await open(names,mode),original=tx.objectStore.bind(tx);
  tx.objectStore=name=>{
   const s=original(name);if(name!=='meta')return s;
   const get=s.get.bind(s),put=s.put.bind(s),del=s.delete.bind(s),getAll=s.getAll.bind(s),keys=s.getAllKeys.bind(s);
   s.get=key=>{const req=get(key);track(req.result,false);return req;};
   s.put=row=>{track(row,true);return put(row);};s.delete=key=>{if(typeof key==='string'&&key.startsWith('history'))inventory.deletes++;return del(key);};
   s.getAll=(...args)=>{inventory.keyScans++;const req=getAll(...args);for(const row of req.result)track(row,false);return req;};
   s.getAllKeys=(...args)=>{inventory.keyScans++;return keys(...args);};return s;
  };return tx;
 };
 return ()=>{h.runtime.openStorageTransaction=open;return {...inventory,uniqueIndexRecords:sizes.size};};
}

async function decryptEnvelope(blob){
 const e=JSON.parse(await blob.text()),key=pbkdf2Sync(password,Buffer.from(e.salt,'hex'),e.iterations,32,'sha256');
 const dec=createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'hex'));dec.setAAD(Buffer.from(e.manifestSha256,'hex'));dec.setAuthTag(Buffer.from(e.authenticationTag,'hex'));
 return JSON.parse(gunzipSync(Buffer.concat([dec.update(Buffer.from(e.ciphertext,'base64')),dec.final()])));
}
const historical=['redo','transfers','compatibility','sourceArchives','sourceArchiveReferences','activeViewOverride','archivedHeaderExtension'];
function assertHistorical(actual,reference,keys=historical){for(const name of keys)assert.deepEqual(json(actual[name]),reference[name],'logical '+name);}

// A prior /3 directory covered its full native residual header with this
// published digest. Prepare that format independently of the /4 codec.
async function previousIndexedCarrier(f){
 const {h,root,id,store,initial}=f,meta=h.rows.get('meta'),row=meta.get(root);
 const ordinary=h.copy(row.value);ordinary.transfers={};ordinary.redo=[];ordinary.activeViewOverride=null;delete ordinary.compatibility;
 meta.set(root,{...row,value:ordinary});
 await store.saveCheckpoint(id,{...f.opts,view:h.copy({activeView:'Workflow',activeStage:1,scrollY:1,drafts:{}}),coalesceView:true});
 const previous=h.rows.get('meta').get(root),d=previous.historyPages;
 assert.equal(d.schema,'closed-loop-history-entries/3','An actual indexed /3 predecessor is required.');
 for(const name of ['redo','activeViewOverride','compatibility','transfers'])previous.value[name]=h.copy(initial[name]);
 d.navigationSha256=h.runtime.closedLoopHash.sha256Value(h.copy([previous.value,d.schema,d.count,d.activeIndex,d.undoId,d.fileCount,d.sessionCount,d.indexRoot]));
 const logical=await store.metaGet(root);assertHistorical(logical,initial);
 return logical;
}
function physicalHistory(f){
 const digest=createHash('sha256');
 for(const [key,row]of [...f.h.rows.get('meta')].sort(([a],[b])=>a.localeCompare(b))){
  if(key===f.root||key.startsWith('historyIndex:v1:')||key.startsWith('historyEntries:v1:'))digest.update(serialize(row));
 }
 return digest.digest('hex');
}
async function damagedMetadata(f){
 const {h,store,root,id}=f,prefix='historyIndex:v1:'+id.length+':'+id+':';
 const before=physicalHistory(f),record=[...h.rows.get('meta').values()].find(row=>row.key.startsWith(prefix)&&row.value.leaf&&row.value.items.some(([key])=>key==='m:template:0'));
 assert.ok(record,'The full backup must authenticate an actual detached metadata leaf.');
 const pair=record.value.items.find(([key])=>key==='m:template:0'),original=pair[1],marker='CORRUPT-SYNTHETIC-ARCHIVED-HEADER';
 pair[1]=marker;
 try{
  const digest=physicalHistory(f),revision=(await store.readProject(id)).revision;
  await assert.rejects(()=>store.metaGet(root),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
  await assert.rejects(()=>store.exportPackage(id,{historyRecovery:true,passphrase:password}),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
  const evidence=await decryptEnvelope(await store.exportHistoryRecoveryEvidence(id,{passphrase:password}));
  const raw=evidence.artifacts.find(row=>row.path==='raw-project.json');assert.ok(raw);
  assert.ok(Buffer.from(raw.base64,'base64').toString().includes(marker),'Diagnostic export must preserve the damaged original.');
  assert.equal((await store.readProject(id)).revision,revision);assert.equal(physicalHistory(f),digest);
 }finally{pair[1]=original;}
 assert.equal(physicalHistory(f),before);
}
async function concurrentHeaderChange(f,write){
 const {h,root,id,store}=f,open=h.runtime.openStorageTransaction,old=h.copy(h.rows.get('meta').get(root)),revision=(await store.readProject(id)).revision;
 let changed=false;
 h.runtime.openStorageTransaction=async(names,mode)=>{
  if(!changed&&mode==='readwrite'&&Array.isArray(names)&&names.includes('projects')){
   // Between prepare and publication, change the actual authenticated header.
   // The prepared candidate cannot activate over this newer read.
   const current=h.rows.get('meta').get(root);current.value.generation++;
   const d=current.historyPages;
   d.navigationSha256=h.runtime.closedLoopHash.sha256Value(h.copy([current.value,d.schema,d.count,d.activeIndex,d.undoId,d.fileCount,d.sessionCount,d.indexRoot,d.metadata]));
   changed=true;
  }
  return open(names,mode);
 };
 try{
  await assert.rejects(write,e=>['STALE_HISTORY_REVISION','STALE_PROJECT_REVISION'].includes(e.code));
  assert.equal(changed,true);assert.equal((await store.readProject(id)).revision,revision);
  assert.equal((await store.metaGet(root)).generation,old.value.generation+1);
 }finally{h.runtime.openStorageTransaction=open;h.rows.get('meta').set(root,old);}
}
async function exercise(count,extraSources,withBackup){
 const f=await seed(count,extraSources),{h,store,id,root,initial,opts}=f,writers=publicWriters(f);
 // The legacy representation is readable before any new representation is written.
 const fullBefore=withBackup?await previousIndexedCarrier(f):await store.metaGet(root);
 const initialPage=await store.readHistoryPage(id);assert.deepEqual(json(initialPage.overview.activeViewOverride),initial.activeViewOverride);
 await writers.coalesce();
 const header=()=>h.rows.get('meta').get(root);
 assert.equal(header().historyPages?.schema,schema4,'Large residual metadata must migrate even when the active project is small.');
 const logical=await store.metaGet(root);assertHistorical(logical,initial);
 const before=json(fullBefore),after=json(logical);assert.equal(after.generation,before.generation+1);delete before.generation;delete after.generation;assert.deepEqual(after,before,'Conversion only advances the view operation generation.');
 assert.equal(logical.entries.length,count);assert.equal((await store.readHistoryPage(id)).overview.redoId,initialPage.overview.redoId);
 const stopPage=measure(f);try{const page=await store.readHistoryPage(id,{limit:5});assert.equal(page.overview.redoId,initialPage.overview.redoId);assert.deepEqual(json(page.overview.activeViewOverride),initial.activeViewOverride);}finally{f.pageCosts=stopPage();}
 const stopView=measure(f);try{await writers.coalesce();}finally{f.viewCosts=stopView();}
 assertHistorical(await store.metaGet(root),initial);
 let earlierPackage;
 if(withBackup){
  const saved=await store.exportPackage(id,{historyRecovery:true,passphrase:password}),body=await decryptEnvelope(saved);
  earlierPackage=saved;
  assertHistorical(body.recovery,initial);assert.equal(body.recovery.entries.length,count);
  const fresh=runtime(),imported=await fresh.store.importPackage(saved,{passphrase:password}),restored=await fresh.store.metaGet(root);
  assert.equal(imported.job.JOB_ID,id);assertHistorical(restored,initial,['transfers','compatibility']);
  const restoredView=await fresh.store.readHistoryView(id);
  assert.equal(restoredView.pendingMutation?.next.job.JOB_TITLE,initial.activeViewOverride.pendingMutation.next.job.JOB_TITLE);
  assert.deepEqual(json(restoredView.drafts),initial.activeViewOverride.drafts);
  for(const [key,descriptor]of Object.entries(initial.sourceArchives))assert.deepEqual(json(restored.sourceArchives[key]),descriptor);
  for(const [key,descriptor]of Object.entries(initial.sourceArchiveReferences))assert.deepEqual(json(restored.sourceArchiveReferences[key]),descriptor);
  const sha256=Object.keys(initial.sourceArchiveReferences)[0],source=await fresh.store.readOriginalSourceArchive(id,sha256);
  assert.equal(sha(Buffer.from(await source.blob.arrayBuffer())),sha256);
 }
 if(withBackup){await damagedMetadata(f);await concurrentHeaderChange(f,writers.edit);}
 const stablePhysical=physicalHistory(f);
 const beforeEdit=await store.metaGet(root),beforeProject=await store.readProject(id);
 h.runtime.__closedLoopStorageFault='before-transaction-commit';
 try{await assert.rejects(writers.edit,e=>e.code==='INJECTED_STORAGE_FAILURE');}finally{delete h.runtime.__closedLoopStorageFault;}
 assert.equal(physicalHistory(f),stablePhysical,'Failed publication must restore every prior metadata and index row.');
 assert.deepEqual(json(await store.metaGet(root)),json(beforeEdit));assert.equal((await store.readProject(id)).projectSha256,beforeProject.projectSha256);
 const stopEdit=measure(f);let changed;try{changed=await writers.edit();}finally{f.editCosts=stopEdit();}
 const latest=await store.metaGet(root);
 assert.equal(changed.job.JOB_TITLE,'New canonical title');assert.deepEqual(json(latest.redo),[]);
 assertHistorical(latest,initial,['transfers','compatibility','sourceArchives','sourceArchiveReferences']);
 assert.ok(latest.entries.length>initial.entries.length);
 assert.equal((await store.readProject(id)).revision,changed.revision);
 await assert.rejects(()=>store.writeProject(beforeProject,opts),e=>e.code==='STALE_PROJECT_REVISION');
 assert.equal((await store.readProject(id)).projectSha256,changed.projectSha256);
 // Give the newer selected project a real available Redo. An unconditional
 // redo reset by the departed tab would otherwise look correct after an edit.
 const next=h.copy(changed);next.job.JOB_TITLE='Later correction to undo';
 const corrected=await store.writeProject(next,{expectedProjectRevision:changed.revision});
 const back=await store.restoreCheckpoint(id,latest.activeId,{expectedProjectRevision:corrected.revision,mode:'UNDO',requireNavigationTarget:true});
 const current=await store.metaGet(root),currentView=json(await store.readHistoryView(id));
 assert.equal(back.project.job.JOB_TITLE,changed.job.JOB_TITLE);assert.ok(current.redo.length>0);
 const departed=h.copy({activeView:'Workflow',activeStage:3,scrollY:171,drafts:{'#stage-output':{value:'Late-tab unsubmitted draft / é'}}});
 const stopDeparted=measure(f);let inactiveId;
 try{inactiveId=await store.saveCheckpoint(id,{expectedProjectRevision:beforeProject.revision,expectedStateSha256:beforeProject.projectSha256,view:departed});}
 finally{f.departedCosts=stopDeparted();}
 assert.ok(inactiveId&&inactiveId!==current.activeId);
 assert.deepEqual(json(await store.readHistoryView(id,inactiveId)),json(departed));
 const withDeparted=await store.metaGet(root);
 assert.equal(withDeparted.entries.length,current.entries.length+1);assert.equal(withDeparted.entries.at(-1).id,inactiveId);
 assert.equal(withDeparted.activeId,current.activeId);assert.deepEqual(json(withDeparted.redo),json(current.redo));
 assert.deepEqual(json(await store.readHistoryView(id)),currentView);
 assert.equal((await store.readProject(id)).projectSha256,back.project.projectSha256);
 if(earlierPackage){
  // Reopen exactly the durable destination, without any prior operation's
  // in-process certificates. The older incoming package lacks the late draft.
  const reopened=runtime();
  for(const [name,rows]of h.rows)for(const [key,row]of rows)reopened.rows.get(name).set(key,reopened.copy(row));
  assert.equal(reopened.rows.get('meta').get(root).historyPages?.schema,schema4);
  await reopened.store.importPackage(earlierPackage,{passphrase:password});
  const merged=await reopened.store.metaGet(root),byId=new Map(merged.entries.map(row=>[row.id,row]));
  for(const local of withDeparted.entries)assert.deepEqual(json(byId.get(local.id)),json(local),'Cold import must retain local checkpoint '+local.id);
  assert.deepEqual(json(await reopened.store.readHistoryView(id,inactiveId)),json(departed));
 }
 return {count,extraSources,priorFormat:withBackup?'indexed /3':'legacy inline',initialRootBytes:serialize(initial).byteLength,pageCosts:f.pageCosts,viewCosts:f.viewCosts,editCosts:f.editCosts,departedCosts:f.departedCosts};
}

const short=await seed(20,0),shortWrites=publicWriters(short);
assert.ok(short.initial.entries.length<64);await shortWrites.coalesce();
const shortRow=short.h.rows.get('meta').get(short.root);
assert.equal(shortRow.historyPages?.schema,schema4,'A large pending correction must also detach in a short History.');
assert.ok(serialize(shortRow).byteLength<8192);assertHistorical(await short.store.metaGet(short.root),short.initial);
const small=await exercise(80,0,true),large=await exercise(768,32,false);
for(const result of [small,large])for(const costs of [result.pageCosts,result.viewCosts,result.editCosts,result.departedCosts]){
 assert.equal(costs.keyScans,0,'A scoped save or page must not enumerate the metadata store.');
 assert.ok(costs.maxRoot<8192,'Directory contains an unbounded logical header '+JSON.stringify(costs));
 assert.ok(costs.maxIndex<128*1024,'An individual index record contained an unbounded logical value '+JSON.stringify(costs));
 assert.ok(costs.entryReads<=16,'Unrelated checkpoint descriptor pages were read '+JSON.stringify(costs));
}
for(const result of [small,large]){
 assert.equal(result.viewCosts.entryWrites,0,'An unchanged saved view must preserve checkpoint descriptor pages.');
 assert.equal(result.editCosts.entryWrites,1,'One canonical edit should replace only its append page.');
}
for(const kind of ['pageCosts','viewCosts','editCosts','departedCosts']){
 assert.ok(large[kind].readBytes<=small[kind].readBytes*3+65536,'Retained metadata enlarged ordinary save reads '+JSON.stringify({small,large}));
 assert.ok(large[kind].writtenBytes<=small[kind].writtenBytes*3+65536,'Retained metadata enlarged ordinary save writes '+JSON.stringify({small,large}));
}
console.log(JSON.stringify({status:'PASS',environment:'Production store with Node transaction adapter, V8 serialized row bytes',shortHistoryCount:short.initial.entries.length,small,large}));
