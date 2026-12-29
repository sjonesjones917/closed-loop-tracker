import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
const originalSource=fs.readFileSync('project-store.js','utf8'),sha=value=>createHash('sha256').update(value).digest('hex'),start=performance.now(),cases=[];
const fault=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8)||null;
const faultEdits={
 'namespace-body-only':["return key.startsWith('privatePage:v2:');","return /^privatePage:v2:body:[0-9a-f]{32}$/.test(key)&&!key.endsWith(':00000000000000000000000000000000');"],
 'commit-history':["current=await transactionHistoryForPublication(tx,state.jobId,state);","current=await request(meta.get(historyKey(state.jobId)));"],
 'export-receipt':["history=(await assertLegacyHistoryForJob(tx,jobId))?.value||null;","history=(await request(tx.objectStore(META).get(historyKey(jobId))))?.value||null;"],
 'generic-read':["   assertLegacyHistoryCarrier(root);",""],
 'body-delete':["binding=assertLegacyHistoryCarrier(await request(meta.get(historyKey(row.jobId))));","binding=await request(meta.get(historyKey(row.jobId)));"],
 'marker-truthiness':["typeof row==='object'&&Object.hasOwn(row,'historyStorage')","typeof row==='object'&&Boolean(row.historyStorage)"]
};
let source=originalSource;if(fault){const edit=faultEdits[fault];assert.ok(edit,'KNOWN_FAULT');assert.equal(source.split(edit[0]).length,2,'EXACT_FAULT_ANCHOR');source=source.replace(...edit);}
const epoch=Date.parse('2026-11-30T20:00:00Z');class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[epoch]));}static now(){return epoch;}}
const r=projectStoreRuntime({environment:{Date:FixtureDate},sourceOverrides:{'project-store.js':source}}),jobId='PRIVATE-HISTORY-REFUSAL',key='recovery:'+jobId,code='PRIVATE_HISTORY_STORAGE_UNSUPPORTED';
function snapshot(){return new Map([...r.rows].map(([store,rows])=>[store,new Map([...rows].map(([id,row])=>[id,r.copy(row)]))]));}
function restore(saved){for(const [store,rows]of saved)r.rows.set(store,new Map([...rows].map(([id,row])=>[id,r.copy(row)])));}
async function fingerprint(){
 async function value(item){if(item===undefined)return ['undefined'];if(item instanceof Blob)return ['blob',item.size,item.type,sha(Buffer.from(await item.arrayBuffer()))];if(ArrayBuffer.isView(item))return ['view',Object.prototype.toString.call(item),Buffer.from(item.buffer,item.byteOffset,item.byteLength).toString('hex')];if(item instanceof ArrayBuffer)return ['buffer',Buffer.from(item).toString('hex')];if(Array.isArray(item))return ['array',await Promise.all(item.map(value))];if(item&&typeof item==='object')return ['object',await Promise.all(Object.keys(item).sort().map(async name=>[name,await value(item[name])]))];return [typeof item,typeof item==='number'&&Object.is(item,-0)?'-0':item];}
 const stores=[];for(const [name,rows]of r.rows){const entries=[];for(const [id,row]of [...rows].sort(([a],[b])=>String(a).localeCompare(String(b))))entries.push([id,await value(row)]);stores.push([name,entries]);}return sha(JSON.stringify(stores));
}
function mark(marker,keepValue=true){if(arguments.length===0)marker={schema:'closed-loop-private-history/999'};const row=r.copy(r.rows.get('meta').get(key));if(!keepValue)delete row.value;row.historyStorage=r.copy(marker);r.rows.get('meta').set(key,row);}
async function refusal(operation,expected=code){let error;try{await operation();}catch(caught){error=caught;}assert.equal(error?.code,expected,'EXPLICIT_REFUSAL_REQUIRED');return {code:error.code,message:error.message};}
async function check(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{name:error.name,message:error.message,code:error.code,stack:error.stack}});}}
let project=r.core.createBlankState(jobId);project.job.JOB_ID=jobId;r.engine.ensureShape(project);r.engine.recalculate(project);project=await r.store.writeProject(project,{expectedProjectRevision:project.revision||0});
const originalBytes=new Uint8Array([1,2,3,4,5,6,7]);await r.store.putArtifact({artifactId:'RETAINED-BODY',jobId,blob:new Blob([originalBytes]),filename:'original.bin',mediaType:'application/octet-stream'});
await r.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256,label:'Retained bytes',view:r.copy({activeView:'Workflow',activeStage:1,scrollX:0,scrollY:0,drafts:{}})});
const backup=await r.store.exportPackage(jobId),backupBytes=Buffer.from(await backup.arrayBuffer()),base=snapshot(),baseFingerprint=await fingerprint(),checkpointId=r.rows.get('meta').get(key).value.activeId;
const changed=()=>{const next=r.copy(project);next.job.JOB_TITLE='Changed title';r.engine.recalculate(next);return next;};
await check('valid-legacy-setup-and-exact-wire-control',async()=>{assert.ok(backupBytes.length>0);assert.ok(r.rows.get('meta').get(key).value.entries.length>0);assert.equal(await fingerprint(),baseFingerprint);assert.deepEqual(Buffer.from(await(await r.store.exportPackage(jobId)).arrayBuffer()),backupBytes);return {backupBytes:backupBytes.length,backupSha256:sha(backupBytes),coherentCanonicalProject:true};});
await check('generic-read-write-own-marker-refusals-including-malformed-future',async()=>{
 const outcomes=[];for(const marker of [undefined,null,false,{}, {schema:'closed-loop-private-history/999'}]){restore(base);mark(marker,false);const before=await fingerprint();outcomes.push(await refusal(()=>r.store.metaGet(key)));outcomes.push(await refusal(()=>r.store.metaPut(key,{entries:[]})));outcomes.push(await refusal(()=>r.store.historyList(jobId)));outcomes.push(await refusal(()=>r.store.readHistoryView(jobId)));assert.equal(await fingerprint(),before,'EXACT_MARKED_ROWS_PRESERVED');}
 restore(base);return {outcomes,ownPresenceNotTruthiness:true};
});
await check('nested-user-data-marker-and-private-body-prefix-boundary',async()=>{
 restore(base);await r.store.metaPut('ordinary-user-metadata',{historyStorage:{unknown:'ordinary value'}});assert.deepEqual(JSON.parse(JSON.stringify(await r.store.metaGet('ordinary-user-metadata'))),{historyStorage:{unknown:'ordinary value'}});
 const valid='privatePage:v2:body:'+'0'.repeat(31)+'1',reserved=[valid,valid+':suffix','privatePage:v2:body:'+'0'.repeat(32),'privatePage:v2:body:'+'A'.repeat(32),'privatePage:v2:','privatePage:v2:control:allocator','privatePage:v2:pin:'+'1'.repeat(32),'privatePage:v2:stage-pin:'+'1'.repeat(32)+':'+'2'.repeat(32),'privatePage:v2:future:unrecognized'];
 for(const name of reserved){const before=await fingerprint();await refusal(()=>r.store.metaPut(name,new Uint8Array([1])),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED');assert.equal(await fingerprint(),before,'NO_PRIVATE_NAMESPACE_CREATION');r.rows.get('meta').set(name,r.copy({key:name,value:{legacy:'preserved collision'},updatedAt:'original'}));const existing=await fingerprint();await refusal(()=>r.store.metaPut(name,{replacement:true}),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED');assert.equal(await fingerprint(),existing,'NO_PRIVATE_NAMESPACE_REBINDING');assert.equal((await r.store.metaGet(name)).legacy,'preserved collision');}
 for(const name of ['prefix:'+valid,'privatePage:v20:body:'+'1'.repeat(32),'privatePage:v2','privatePage:v2x:control:allocator']){await r.store.metaPut(name,{legacy:'preserved'});assert.equal((await r.store.metaGet(name)).legacy,'preserved');}
 const before=await fingerprint(),tx=await r.runtime.openStorageTransaction('meta','readwrite');tx.objectStore('meta').put(r.copy({key:'tentative-before-private-refusal',value:1}));await refusal(()=>r.store.metaPut('privatePage:v2:control:lifetime',{},tx),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED');assert.throws(()=>tx.commit(),/Transaction aborted/);assert.equal(await fingerprint(),before,'PRIVATE_NAMESPACE_SUPPLIED_TRANSACTION_ABORT');
 restore(base);return {exactReservedNamespace:true,lookalikesRemainLegacy:true,reservedForms:reserved.length,existingCollisionsPreserved:true,suppliedTransactionAborted:true};
});
await check('old-public-mutation-and-backup-owners-refuse-exactly',async()=>{
 const operations=[['write',()=>r.store.writeProject(changed(),{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256})],['checkpoint',()=>r.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,label:'Must refuse'})],['restore',()=>r.store.restoreCheckpoint(jobId,checkpointId,{expectedProjectRevision:project.revision})],['import',()=>r.store.importPackage(backup)],['export',()=>r.store.exportPackage(jobId)],['recovery-evidence',()=>r.store.exportHistoryRecoveryEvidence(jobId,{passphrase:'synthetic-only-password'})],['remove-project',()=>r.store.removeProject(jobId,{expectedProjectRevision:project.revision})],['duplicate',()=>r.store.createProject({commandId:'REFUSED-COPY',sourceJobId:jobId,expectedSourceSha256:project.projectSha256})],['delete-artifact',()=>r.store.deleteArtifact('RETAINED-BODY',jobId)],['put-artifact',()=>r.store.putArtifact({artifactId:'NEW-BODY',jobId,blob:new Blob(['new']),filename:'new.bin',mediaType:'application/octet-stream'})]];
 const outcomes=[];for(const [owner,operation]of operations){restore(base);mark();const before=await fingerprint();outcomes.push({owner,...await refusal(operation)});assert.equal(await fingerprint(),before,'EXACT_DURABLE_STATE_'+owner);}
 restore(base);return {outcomes,priorReceiptAndActualBlobHashesPreserved:true};
});
await check('quarantine-trigger-preserves-corrupt-source-and-marker',async()=>{
 restore(base);mark();r.rows.get('projects').get(jobId).project.job.JOB_TITLE='Hash-mismatched original';const before=await fingerprint(),outcome=await refusal(()=>r.store.readProject(jobId));assert.equal(await fingerprint(),before);assert.ok(![...r.rows.get('meta').keys()].some(name=>name.startsWith('quarantine:')));restore(base);return {...outcome,sourceNotMovedOrDeleted:true};
});
async function late(operation,{exportOnly=false}={}){
 restore(base);const original=r.runtime.openStorageTransaction;let inserted=false,expected;
 r.runtime.openStorageTransaction=async(names,mode)=>{const stores=Array.isArray(names)?names:[names];if(!inserted&&mode==='readwrite'&&stores.includes('projects')&&stores.includes('meta')&&(!exportOnly||!stores.includes('artifacts'))){mark(undefined);inserted=true;expected=await fingerprint();}return original(names,mode);};
 try{const outcome=await refusal(operation);assert.equal(inserted,true,'LATE_MARKER_WAS_INSERTED');assert.equal(await fingerprint(),expected,'LATE_MARKER_AND_PRIOR_ROWS_PRESERVED');return {...outcome,insertedBeforeOwningTransaction:true};}finally{r.runtime.openStorageTransaction=original;restore(base);}
}
await check('late-carrier-insertion-refuses-final-canonical-checkpoint-restore-import',async()=>{
 const outcomes=[];
 for(const [owner,operation]of [['write',()=>r.store.writeProject(changed(),{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256})],['checkpoint',()=>r.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,label:'Different view',view:r.copy({activeView:'Project',activeStage:1,scrollX:0,scrollY:0,drafts:{}})})],['restore',()=>r.store.restoreCheckpoint(jobId,checkpointId,{expectedProjectRevision:project.revision})],['import',()=>r.store.importPackage(backup)],['delete',()=>r.store.removeProject(jobId,{expectedProjectRevision:project.revision})]])outcomes.push({owner,...await late(operation)});
 return {outcomes,notNativeConcurrency:true};
});
await check('late-carrier-insertion-blocks-export-receipt',async()=>{const outcome=await late(()=>r.store.exportPackage(jobId),{exportOnly:true});return {...outcome,noNewExportReceipt:true};});
await check('valid-legacy-retry-after-all-refusals',async()=>{
 restore(base);assert.deepEqual(Buffer.from(await(await r.store.exportPackage(jobId)).arrayBuffer()),backupBytes);const committed=await r.store.writeProject(changed(),{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256});assert.equal(committed.job.JOB_TITLE,'Changed title');assert.equal(committed.revision,project.revision+1);assert.ok((await r.store.historyList(jobId)).entries.length>0);return {validExportExact:true,validCanonicalWriteCommitted:true};
});
assert.equal(fs.readFileSync('project-store.js','utf8'),originalSource,'SOURCE_UNCHANGED_DURING_TEST');
const report={status:cases.every(x=>x.status==='PASS')?'PASS':'FAIL',scope:'Actual project-store public owners through explicit Map transaction adapter; no native IndexedDB/worker proof, carrier creation or migration',sourceSha256:sha(originalSource),executedStoreSha256:sha(source),fault,testSha256:sha(fs.readFileSync('test-private-history-refusals.mjs','utf8')),elapsedMs:performance.now()-start,maxRssBytes:process.resourceUsage().maxRSS*1024,cases};console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
