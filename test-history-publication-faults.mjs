import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {setup,graph,fingerprint,blank,view,original,candidate,sha,inputHashes} from './test-history-publication.mjs';
const report={schema:'clrt-history-publication-request-faults/1',synthetic:true,actualIndexedDB:false,counterfactualKind:'CANDIDATE_LOCAL_LEGACY_PUBLICATION',baselineSha256:sha(original),candidateSha256:sha(candidate),sourceBefore:inputHashes(),cases:[],failures:[]};
async function fixture(source,kind){
 const r=setup(source);let p=await blank(r,'REQUEST-FAULT');const start=(await r.store.historyList(p.job.JOB_ID)).activeId;
 if(kind==='restore'){
  await r.store.putArtifact({jobId:p.job.JOB_ID,artifactId:'REQUEST-ARTIFACT',filename:'bytes.bin',blob:new Blob([new Uint8Array([9,0,255])]),mediaType:'application/octet-stream'});
  const n=r.copy(p);n.job.JOB_TITLE='After retained start';p=await r.store.writeProject(n,{expectedProjectRevision:p.revision});
 }
 let call;
 if(kind==='root')call=()=>r.store.saveCheckpoint(p.job.JOB_ID,{view:view(r,'request fixture'),expectedProjectRevision:p.revision,operationId:'request-root'});
 if(kind==='ordinary')call=()=>{const next=r.copy(p);next.job.JOB_TITLE='Request target';return r.store.writeProject(next,{expectedProjectRevision:p.revision,operationId:'request-ordinary'});};
 if(kind==='restore')call=()=>r.store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:p.revision,operationId:'request-restore'});
 r.resetTrace();return {r,p,call};
}
async function failedThenRetry(source,kind,position){
 const {r,p,call}=await fixture(source,kind),before=await fingerprint(r);r.faultAt(position);let failure;
 try{await call();}catch(error){failure={name:error?.name,code:error?.code,message:error?.message};}
 assert.equal(failure?.code,'PUBLICATION_REQUEST_FAULT','EXACT_REQUEST_FAULT_ORACLE '+kind+'/'+position);
 const trace=r.trace(),afterFailure=await fingerprint(r);assert.equal(afterFailure,before,'ALL_STORES_ROLLBACK_ORACLE '+kind+'/'+position);assert.ok(trace.some(x=>x[0]==='abort'),'ACTUAL_OWNER_ABORT_ORACLE');
 r.clearFault();r.resetTrace();await call();const retryTrace=r.trace(),afterRetry=await fingerprint(r);assert.notEqual(afterRetry,before,'VALID_RETRY_DURABLE_ORACLE');
 const read=await r.store.readProject(p.job.JOB_ID),history=await r.store.historyList(p.job.JOB_ID),catalog=await r.store.listRecoverableProjects();assert.equal(history.activeProjectSha256,read.projectSha256);assert.equal(catalog.find(x=>x.jobId===p.job.JOB_ID).activeId,history.activeId,'CATALOG_RETRY_BINDING_ORACLE');
 return {before,afterFailure,afterRetry,failure,trace,retryTrace};
}
async function batchFailure(source){
 const r=setup(source),a=await blank(r,'BATCH-A'),b=await blank(r,'BATCH-B');const before=await fingerprint(r),nextA=r.copy(a),nextB=r.copy(b);nextA.job.JOB_TITLE='A queued';nextB.job.JOB_TITLE='B fails';
 let canonicalCalls=0;r.runtime.__publicationHit=name=>{r.witnesses.push(name);if(name==='canonical-call'&&++canonicalCalls===2)throw Object.assign(new Error('Second batch publication fails.'),{code:'SECOND_BATCH_PUBLICATION_FAULT'});};r.resetTrace();
 await assert.rejects(()=>r.store.writeAll([nextA,nextB]),e=>e.code==='SECOND_BATCH_PUBLICATION_FAULT');const trace=r.trace();assert.equal(await fingerprint(r),before,'LATER_BATCH_MEMBER_ROLLBACK_ORACLE');
 assert.ok(trace.some(x=>x[0]==='request'&&x[4]==='put'&&x[5]==='recovery:BATCH-A'),'FIRST_BATCH_HISTORY_ACTUALLY_QUEUED');
 r.runtime.__publicationHit=name=>r.witnesses.push(name);r.resetTrace();await r.store.writeAll([nextA,nextB]);return{before,after:await fingerprint(r),trace,retryTrace:r.trace()};
}
function gateObserved(source){
 const before='    for(const file of prepared.newFiles)meta.put({key:historyFileKey(jobId,file.sha256),value:{sha256:file.sha256,blob:file.blob},updatedAt:now()});';
 const after='    owner.finish();await owner.completion;';
 assert.equal(source.split(before).length,2);assert.equal(source.split(after).length,2);
 return source.replace(before,"    globalThis.__finalInstall('enter');\n"+before).replace(after,"    globalThis.__finalInstall('exit');\n"+after);
}
async function finalGate(source,{poisonMap=false}={}){
 const r=setup(gateObserved(source)),p=await blank(r,'FINAL-GATE');let entered=0,exited=0,crossed=false;
 const native=vm.runInContext('WeakMap.prototype.get',r.runtime);
 r.runtime.__finalInstall=phase=>{if(phase==='enter'){entered++;queueMicrotask(()=>{crossed=true;});if(poisonMap)vm.runInContext('WeakMap.prototype.get=function(){throw Error("MUTABLE_WEAKMAP_CALLBACK");}',r.runtime);}else{exited++;if(poisonMap)vm.runInContext('WeakMap.prototype.get=globalThis.__savedWeakMapGet',r.runtime);assert.equal(crossed,false,'NO_AWAIT_AFTER_FINAL_GATE_ORACLE');}};
 r.runtime.__savedWeakMapGet=native;r.resetTrace();try{await r.store.saveCheckpoint(p.job.JOB_ID,{view:view(r,'final gate'),expectedProjectRevision:p.revision});}finally{vm.runInContext('WeakMap.prototype.get=globalThis.__savedWeakMapGet',r.runtime);}
 assert.equal(entered,1,'REAL_ROOT_FINAL_GATE_VISITED');assert.equal(exited,1);return{rowsSha256:await fingerprint(r),trace:r.trace(),entered,exited};
}
function replaceOnce(source,before,after){assert.equal(source.split(before).length,2,'INTENDED_SOURCE_FAULT_SINGLE_ANCHOR');return source.replace(before,after);}
const start=performance.now();
try{
 for(const kind of ['root','ordinary','restore']){
  const healthy=await fixture(candidate,kind);await healthy.call();const count=healthy.r.requestCount();assert.ok(count>0&&count<=80,'BOUNDED_SMALL_FAULT_POPULATION');
  const positions=[];
  for(let position=1;position<=count;position++){
   const a=await failedThenRetry(original,kind,position),b=await failedThenRetry(candidate,kind,position);assert.deepEqual(b,a,'EXACT_REQUEST_FAILURE_AND_RETRY_DIFFERENTIAL '+kind+'/'+position);
   positions.push({position,beforeSha256:b.before,failedSha256:b.afterFailure,retrySha256:b.afterRetry,traceSha256:sha(JSON.stringify(b.trace)),retryTraceSha256:sha(JSON.stringify(b.retryTrace)),error:b.failure});
  }
  report.cases.push({id:kind+'-every-request-abort-retry',status:'PASS',positions});process.stderr.write(kind+' '+count+' request positions PASS\n');
 }
 const a=await batchFailure(original),b=await batchFailure(candidate);assert.deepEqual(b,a,'EXACT_BATCH_ROLLBACK_DIFFERENTIAL');report.cases.push({id:'later-batch-member-rolls-back-earlier-publication',status:'PASS',beforeSha256:b.before,retrySha256:b.after,traceSha256:sha(JSON.stringify(b.trace))});
 const prior=await finalGate(original),next=await finalGate(candidate);assert.deepEqual(next,prior,'EXACT_FINAL_SYNCHRONOUS_WINDOW');const poisoned=await finalGate(candidate,{poisonMap:true});assert.deepEqual(poisoned,next,'BOUND_PRIVATE_MAP_IN_FINAL_WINDOW');report.cases.push({id:'root-final-gate-no-await-and-bound-private-dispatch',status:'PASS',rowsSha256:next.rowsSha256,traceSha256:sha(JSON.stringify(next.trace))});
 const asyncFault=replaceOnce(candidate,'    installHistoryState(meta,prepared,jobId,prepared.state,historyRow);','    await Promise.resolve();installHistoryState(meta,prepared,jobId,prepared.state,historyRow);');
 await assert.rejects(()=>finalGate(asyncFault),e=>e.code==='ERR_ASSERTION'&&e.message.includes('NO_AWAIT_AFTER_FINAL_GATE_ORACLE'),'ASYNC_FINAL_GATE_FAULT_DETECTED');
 const mapFault=replaceOnce(candidate,'const backend=readHistoryPublicationBackend(prepared);','const backend=historyPublicationBackends.get(prepared);');
 await assert.rejects(()=>finalGate(mapFault,{poisonMap:true}),e=>e.message==='MUTABLE_WEAKMAP_CALLBACK','UNBOUND_MAP_FAULT_DETECTED');
 report.cases.push({id:'intended-final-gate-source-faults',status:'PASS',faults:[{id:'insert-await-after-final-gate',oracle:'NO_AWAIT_AFTER_FINAL_GATE_ORACLE',detected:true},{id:'unbound-private-map-read',oracle:'MUTABLE_WEAKMAP_CALLBACK',detected:true}]});
}catch(error){report.failures.push({name:error?.name,code:error?.code,message:error?.message,stack:error?.stack});process.exitCode=1;}
report.elapsedMs=performance.now()-start;report.maxRSSBytes=process.resourceUsage().maxRSS*1024;report.sourceAfter=inputHashes();report.sourcesStable=JSON.stringify(report.sourceBefore)===JSON.stringify(report.sourceAfter);report.status=!report.failures.length&&report.sourcesStable?'PASS':'FAIL';console.log(JSON.stringify(report,null,2));
