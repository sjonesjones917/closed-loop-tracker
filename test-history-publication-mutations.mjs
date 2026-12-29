import assert from 'node:assert/strict';
import {setup,fingerprint,blank,view,nativeValues,original,candidate,sha,inputHashes} from './test-history-publication.mjs';
const report={schema:'clrt-history-publication-source-faults/1',synthetic:true,actualIndexedDB:false,counterfactualKind:'CANDIDATE_LOCAL_LEGACY_PUBLICATION',baselineSha256:sha(original),candidateSha256:sha(candidate),sourceBefore:inputHashes(),cases:[],failures:[]};
function mutate(before,after){assert.equal(candidate.split(before).length,2,'INTENDED_SOURCE_FAULT_SINGLE_ANCHOR');return candidate.replace(before,after);}
async function root(source,{numeric=false}={}){
 const r=setup(source),p=await blank(r,numeric?'42':'ROOT-INSTALL'),key='recovery:'+p.job.JOB_ID;
 const id=await r.store.saveCheckpoint(numeric?42:p.job.JOB_ID,{view:view(r,'root installation'),expectedProjectRevision:p.revision});
 const state=await r.store.metaGet(key),catalog=(await r.store.listRecoverableProjects()).find(x=>String(x.jobId)===p.job.JOB_ID);
 assert.equal(state.activeId,id,'ROOT_STATE_INSTALL_ORACLE');assert.equal(catalog.activeId,id,'ROOT_CATALOG_INSTALL_ORACLE');
 assert.equal(typeof catalog.jobId,numeric?'number':'string','ROOT_ARGUMENT_JOB_ID_ORACLE');
 return {rowsSha256:await fingerprint(r),jobId:catalog.jobId,witnesses:r.witnesses};
}
async function restore(source){
 const r=setup(source),p=await blank(r,'RESTORE-INSTALL'),start=(await r.store.historyList(p.job.JOB_ID)).activeId;
 const changed=r.copy(p);changed.job.JOB_TITLE='New head';const saved=await r.store.writeProject(changed,{expectedProjectRevision:p.revision});
 const result=await r.store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:saved.revision}),state=await r.store.metaGet('recovery:'+p.job.JOB_ID);
 assert.equal(state.activeProjectSha256,result.project.projectSha256,'RESTORE_STATE_INSTALL_ORACLE');assert.equal(state.activeId,start,'RESTORE_STATE_INSTALL_ORACLE');
 return {rowsSha256:await fingerprint(r),witnesses:r.witnesses};
}
async function catalog(source){
 const r=setup(source);let p=r.core.createBlankState('CATALOG-INSTALL');r.engine.ensureShape(p);p.job.JOB_TITLE='';r.engine.recalculate(p);p=await r.store.writeProject(p,{expectedProjectRevision:0});const state=await r.store.metaGet('recovery:'+p.job.JOB_ID),rows=await r.store.listRecoverableProjects();
 assert.equal(rows.find(x=>x.jobId===p.job.JOB_ID)?.activeId,state.activeId,'EXACT_CATALOG_INSTALL_ORACLE');assert.equal(rows[0].title,'Saved project','CATALOG_FALLBACK_ORACLE');return {rowsSha256:await fingerprint(r)};
}
async function concurrentGuard(source,kind){
 const r=setup(source),p=await blank(r,'CONCURRENT-GUARD'),key='recovery:'+p.job.JOB_ID,start=(await r.store.historyList(p.job.JOB_ID)).activeId;
 const originalOpen=r.runtime.openStorageTransaction;let expected,armed=false,snapshotKey,originalSnapshot;
 r.runtime.openStorageTransaction=async(names,mode)=>{
  if(!armed&&mode==='readwrite'){
   armed=true;
   if(kind==='root-byte'){
    snapshotKey=key+':snapshot:'+start;originalSnapshot=r.rows.get('meta').get(snapshotKey);const changed=r.copy(originalSnapshot);changed.value.blob=new Blob([new Uint8Array(changed.value.blob.size)],{type:changed.value.blob.type});r.rows.get('meta').set(snapshotKey,changed);
   }else{const changed=r.copy(r.rows.get('meta').get(key));if(kind==='root-exact-state')changed.value.title='Concurrent same-generation metadata';else changed.value.generation++;r.rows.get('meta').set(key,changed);}
   expected=await fingerprint(r);
  }
  return originalOpen(names,mode);
 };
 const call=()=>kind==='ordinary'?r.store.writeProject(Object.assign(r.copy(p),{activeView:'Records'}),{expectedProjectRevision:p.revision}):kind==='restore'?r.store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:p.revision}):r.store.saveCheckpoint(p.job.JOB_ID,{view:view(r,'guard'),expectedProjectRevision:p.revision});
 let error;try{await call();}catch(e){error={name:e?.name,code:e?.code,message:e?.message};}
 assert.equal(armed,true,'ACTUAL_FINAL_TRANSACTION_GUARD_REACHED');const expectedCode=kind==='restore'?'STALE_PROJECT_REVISION':kind==='root-byte'?'HISTORY_SNAPSHOT_INTEGRITY_FAILED':'STALE_HISTORY_REVISION';assert.equal(error?.code,expectedCode,'EXISTING_OWNER_GUARD_ORACLE '+kind);assert.equal(await fingerprint(r),expected,'CONCURRENT_STATE_PRESERVED_ORACLE');
 if(kind==='root-byte'){r.rows.get('meta').set(snapshotKey,originalSnapshot);await call();}
 return {error,concurrentSha256:expected,afterSha256:await fingerprint(r)};
}
async function detect(id,subject,exercise,oracle){let rejection;try{await exercise(subject);}catch(error){rejection={name:error?.name,code:error?.code,message:error?.message};}assert.equal(rejection?.code,'ERR_ASSERTION','INTENDED_MUTANT_ASSERTION '+id);assert.ok(rejection.message.includes(oracle),'INTENDED_MUTANT_ORACLE '+id+': '+rejection.message);report.cases.push({id,status:'DETECTED',oracle,error:rejection,mutantSha256:sha(subject)});}
const start=performance.now();
try{
 for(const [id,exercise]of [['root',root],['restore',restore],['catalog',catalog],['numeric-root-key',source=>root(source,{numeric:true})]]){const a=await exercise(original),b=await exercise(candidate);assert.deepEqual(b,a,'ACTUAL_INSTALL_HEALTHY_DIFFERENTIAL '+id);report.cases.push({id:'healthy-'+id,status:'PASS',rowsSha256:b.rowsSha256});}
 for(const kind of ['ordinary','restore','root-exact-state','root-byte']){const a=await concurrentGuard(original,kind),b=await concurrentGuard(candidate,kind);assert.deepEqual(b,a,'EXACT_EXISTING_OWNER_GUARD_DIFFERENTIAL '+kind);report.cases.push({id:'existing-guard-'+kind,status:'PASS',...b});}
 await detect('drop-root-state',mutate('    installHistoryState(meta,prepared,jobId,prepared.state,historyRow);','    /* deliberate missing root state */'),root,'ROOT_STATE_INSTALL_ORACLE');
 await detect('drop-restored-state',mutate('    historyPublicationBackend(publication).installState(meta,jobId,updated,priorHistoryLayout);','    /* deliberate missing restored state */'),restore,'RESTORE_STATE_INSTALL_ORACLE');
 await detect('drop-catalog-put',mutate("    meta.put({key:'recoveryCatalog',value:catalog,updatedAt:now()});","    /* deliberate missing catalog */"),catalog,'EXACT_CATALOG_INSTALL_ORACLE');
 await detect('normalize-root-argument-job-id',mutate('    installHistoryCatalog(meta,prepared,jobId,prepared.state,catalog);','    installHistoryCatalog(meta,prepared,prepared.state.jobId,prepared.state,catalog);'),source=>root(source,{numeric:true}),'ROOT_ARGUMENT_JOB_ID_ORACLE');
 await detect('json-clone-native-history',mutate('installState(meta,jobId,state,prior){storeHistoryEntries(meta,jobId,state,prior);}', 'installState(meta,jobId,state,prior){storeHistoryEntries(meta,jobId,JSON.parse(JSON.stringify(state)),prior);}'),nativeValues,'SPARSE_HOLES_PRESERVED');
}catch(error){report.failures.push({name:error?.name,code:error?.code,message:error?.message,stack:error?.stack});process.exitCode=1;}
report.elapsedMs=performance.now()-start;report.maxRSSBytes=process.resourceUsage().maxRSS*1024;report.sourceAfter=inputHashes();report.sourcesStable=JSON.stringify(report.sourceBefore)===JSON.stringify(report.sourceAfter);report.status=!report.failures.length&&report.sourcesStable?'PASS':'FAIL';console.log(JSON.stringify(report,null,2));
