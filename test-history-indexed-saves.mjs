import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function measure(count){
  const h=projectStoreRuntime({storageWorker:false}),id='INDEXED-HISTORY-'+count,key='recovery:'+id;
  let p=h.core.createBlankState(id);h.engine.ensureShape(p);h.engine.recalculate(p);
  p=await h.store.writeProject(p,{expectedProjectRevision:0});
  const options={expectedProjectRevision:p.revision},view=n=>h.copy({activeStage:1,activeView:'Workflow',scrollY:n});
  const firstId=await h.store.saveCheckpoint(id,{...options,view:view(1)}),rows=h.rows.get('meta'),state=rows.get(key).value;
  const first=rows.get(key+':snapshot:'+firstId).value,template=JSON.parse(gunzipSync(Buffer.from(await first.blob.arrayBuffer())));
  for(let i=2;i<count;i++){
    const checkpoint='point-'+i,parentId=state.activeId,body={...template,id:checkpoint,parentId,view:view(i)};
    delete body.packageSha256;body.packageSha256=h.runtime.closedLoopHash.sha256Value(h.copy(body));
    const compressed=gzipSync(JSON.stringify(body)),blob=new Blob([compressed],{type:'application/gzip'});
    const {blob:discard,...descriptor}=first;
    const entry=h.copy({...descriptor,id:checkpoint,parentId,viewSha256:h.runtime.closedLoopHash.sha256Value(body.view),byteSize:blob.size,sha256:digest(compressed)});
    state.entries.push(entry);state.activeId=checkpoint;state.compressedProjectBytes+=blob.size;
    rows.set(key+':snapshot:'+checkpoint,{key:key+':snapshot:'+checkpoint,value:{...entry,blob},updatedAt:first.createdAt});
    const file=Buffer.from('exact file '+i),sha=digest(file),fileKey=key+':bytes:'+sha;
    state.files[sha]={byteSize:file.length};state.retainedFileBytes+=file.length;
    rows.set(fileKey,{key:fileKey,value:{sha256:sha,blob:new Blob([file])},updatedAt:first.createdAt});
    state.sessions['session-'+i]={checkpointId:checkpoint,startedAt:first.createdAt};
  }
  if(count===128){
    const directory={schema:'closed-loop-history-entries/1',count,activeIndex:count-1,undoId:null,digests:[]};
    for(let start=0;start<count;start+=64){
      const batch=state.entries.slice(start,start+64),page='historyEntries:v1:'+id.length+':'+id+':'+start/64;
      directory.digests.push(digest(JSON.stringify(batch)));rows.set(page,{key:page,value:batch});
    }
    const header=rows.get(key);rows.set(key,{...header,value:{...state,entries:null},historyPages:directory});
  }
  await h.store.saveCheckpoint(id,{...options,view:view(count)});
  const raw=h.rows.get('meta').get(key);assert.equal(raw.value.entries,null);assert.equal(raw.value.sessions,null);assert.equal(raw.value.files,null);
  // Inspect the migrated index before measuring the next save. This
  // catches a full initial leaf even when random checkpoint IDs happen
  // to land in other buckets on this particular run.
  const prefix='historyIndex:v1:'+id.length+':'+id+':';
  let leafCount=0;
  for(const [name,row] of h.rows.get('meta')){
    if(!name.startsWith(prefix)||!row.value.leaf||name.length>=prefix.length+64)continue;
    leafCount++;
    assert.ok(row.value.items.length<=24,'History bulk load did not reserve room for append: '+row.value.items.length);
  }
  assert.ok(leafCount>0,'No History index leaves inspected');
  const open=h.runtime.openStorageTransaction,stats={entryReads:0,indexReads:0,entryWrites:0,indexWrites:0,maxNodeBytes:0,rootBytes:0};
  h.runtime.openStorageTransaction=async(names,mode)=>{
    const tx=await open(names,mode),objectStore=tx.objectStore.bind(tx);
    tx.objectStore=name=>{
      const store=objectStore(name);if(name!=='meta')return store;
      const get=store.get.bind(store),put=store.put.bind(store);
      store.get=k=>{
        const req=get(k);
        if(typeof k==='string'&&k.startsWith('historyEntries:v1:'))stats.entryReads++;
        if(typeof k==='string'&&k.startsWith('historyIndex:v1:')){stats.indexReads++;if(req.result)stats.maxNodeBytes=Math.max(stats.maxNodeBytes,JSON.stringify(req.result).length);}
        if(k===key&&req.result)stats.rootBytes=Math.max(stats.rootBytes,JSON.stringify(req.result).length);
        return req;
      };
      store.put=row=>{if(row.key.startsWith('historyEntries:v1:'))stats.entryWrites++;if(row.key.startsWith('historyIndex:v1:'))stats.indexWrites++;return put(row);};
      return store;
    };
    return tx;
  };
  const checkpoint=await h.store.saveCheckpoint(id,{...options,view:view(count+1),sessionId:'new-session'});
  const viewStats={...stats};
  for(const field of Object.keys(stats))stats[field]=0;
  const candidate=h.copy(p);candidate.job.JOB_TITLE='New work after '+count+' retained versions';
  const changed=await h.store.writeProject(candidate,{expectedProjectRevision:p.revision});
  const editStats={...stats};
  h.runtime.openStorageTransaction=open;
  Object.assign(stats,viewStats);
  assert.equal(changed.job.JOB_TITLE,candidate.job.JOB_TITLE);
  assert.ok(editStats.entryReads<=7,'A project edit read all the History pages: '+JSON.stringify(editStats));
  assert.equal(editStats.entryWrites,1);
  assert.ok(editStats.indexReads<110&&editStats.indexWrites<36,'Project edit index cost: '+JSON.stringify(editStats));
  assert.ok(stats.entryReads<=6,'An ordinary save read '+stats.entryReads+' entry pages at '+count);
  assert.equal(stats.entryWrites,1);assert.ok(stats.indexReads<110,'Index read cost: '+JSON.stringify(stats));assert.ok(stats.indexWrites<30,'Ordinary save index cost: '+JSON.stringify(stats));
  assert.ok(stats.rootBytes<2500);assert.ok(stats.maxNodeBytes<16500);
  const restored=await h.store.metaGet(key);
  assert.equal(restored.entries.length,count+3);assert.equal(restored.entries.at(-2).id,checkpoint);
  for(const [sha,descriptor]of Object.entries(state.files))assert.equal(restored.files[sha]?.byteSize,descriptor.byteSize);
  assert.equal(Object.values(restored.files).reduce((n,file)=>n+file.byteSize,0),restored.retainedFileBytes);
  assert.equal(Object.keys(restored.sessions).length,Object.keys(state.sessions).length+1);
  const nodeKey='historyIndex:v1:'+id.length+':'+id+':',node=h.rows.get('meta').get(nodeKey),original=h.copy(node.value);
  node.value.items[0][1]='0'.repeat(64);
  await assert.rejects(()=>h.store.historyList(id),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
  await assert.rejects(()=>h.store.saveCheckpoint(id,{expectedProjectRevision:changed.revision,view:view(count+2)}),e=>e.code==='HISTORY_PAGE_STORAGE_INVALID');
  assert.equal(h.rows.get('meta').get(key).historyPages.count,count+3);
  node.value=original;
  await assert.rejects(()=>h.store.metaPut(nodeKey,{}),e=>e.code==='HISTORY_PAGE_WRITE_RESERVED');
  assert.equal((await h.store.historyList(id)).entries.length,count+3);
  return {count,...stats,projectEdit:editStats};
}
const cases=[await measure(128),await measure(2048)];
console.log(JSON.stringify({result:'PASS',environment:'Node transaction adapter',cases},null,2));
