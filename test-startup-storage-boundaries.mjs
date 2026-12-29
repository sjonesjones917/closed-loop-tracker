import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {projectStoreRuntime,storedArtifactBody} from './test-project-store-runtime.mjs';
import {createStageOneIngestionFixture as seed,stageOneResponseEnvelope} from './test-ingestion-context-reference.mjs';
const plain=value=>JSON.parse(JSON.stringify(value)),sha=value=>createHash('sha256').update(value).digest('hex');
// Use the production encoder and decoder in their own realm. A forced split
// exercises the native row format without allocating a 256 MiB fixture.
export function verifySharedPhysicalStrings(source=fs.readFileSync('project-store.js','utf8')){
  const anchor='globalThis.closedLoopProjectStore=Object.freeze({STORAGE_IO_TIMEOUT_MS,';
  assert.equal(source.split(anchor).length,2);
  const fixture=source.replace(anchor,`globalThis.checkPhysicalText=()=>{
    const repeated='ab'.repeat(5000);
    const row={jobId:'PHYSICAL-TEXT',project:{a:repeated,nested:{b:repeated},c:repeated}};
    const pack=value=>encodePhysicalRow(value,PROJECTS,'project',{force:true});
    const packed=pack(row);
    const read=(root,parts)=>decodePhysicalRow(root,PROJECTS,'project',parts).project;
    const commands=packed.parts.flatMap(part=>part.value.commands);
    const rejected=action=>{try{action();return false;}catch(error){return error.code==='PHYSICAL_RECORD_INVALID';}};
    const legacy=pack({jobId:'LEGACY',project:{a:repeated,b:'different'}});
    const corrupt=structuredClone(packed.parts);
    const shared=corrupt.flatMap(part=>part.value.commands).find(command=>command[3]?.[0]==='sharedStringRef');
    shared[3][1]=500;
    const restored=read(packed.root,packed.parts);
    return {
      definitions:commands.filter(command=>command[0]==='stringStart').length,
      exact:restored.a===repeated&&restored.c===repeated&&restored.nested.b===repeated,
      legacy:legacy.root.storageEncoding.schema==='closed-loop-record-parts/1'&&read(legacy.root,legacy.parts).a===repeated,
      missingReference:rejected(()=>read(packed.root,corrupt)),
      versionConfusion:rejected(()=>read({...packed.root,storageEncoding:{...packed.root.storageEncoding,schema:'closed-loop-record-parts/1'}},packed.parts)),
      logicalSize:rejected(()=>read({...packed.root,storageEncoding:{...packed.root.storageEncoding,stringCodeUnits:10}},packed.parts))
    };
  };`+anchor);
  const {runtime}=projectStoreRuntime({sourceOverrides:{'project-store.js':fixture},environment:{structuredClone}});
  const result=runtime.checkPhysicalText();
  assert.deepEqual(plain(result),{definitions:1,exact:true,legacy:true,missingReference:true,versionConfusion:true,logicalSize:true});
  return result;
}
export async function verifyStartupStorageBoundaries({ownerSource=null,fault=null}={}){
 let source=fs.readFileSync(ownerSource||'project-store.js','utf8');
 if(!fault)verifySharedPhysicalStrings(source);
 if(fault){const mutations={'omit-boundary-scan':[' await recoverStorageBoundaries(artifacts,stagedRows,retirements,recoveryReceipts,projects,recovered,readRecoveryProject);',''],'retain-canonical-blocker':["if(invalid||previous?.outcome==='BLOCKED')await record",'if(invalid)await record'],'trust-meta-source-digest':['else if(await hash.sha256Bytes(artifact.blob)!==descriptor.sha256)','else if(false)']},[before,after]=mutations[fault]||[];assert(before&&source.split(before).length===2,'STARTUP_BOUNDARY_FAULT_ANCHOR');source=source.replace(before,after);}
 const fresh=()=>projectStoreRuntime({sourceOverrides:{'project-store.js':source}}),cases=[];
 const scan=async r=>{await r.store.recoverResponseStaging();};
 for(const missing of ['archive','staged-blob']){
  const r=fresh(),p=await r.store.createProject({commandId:'SYNTHETIC-METADATA-ONLY-'+missing}),input={jobId:p.job.JOB_ID,stage:1,blob:new Blob(['exact original']),rawFilename:'original.json'},staged=await r.store.stageResponseFile(input),key=`responseStaging:${p.job.JOB_ID}:${staged.stagingId}`,artifactId='RAW-'+staged.stagingId,before=plain(await r.store.readProject(p.job.JOB_ID));
  const storedBody=storedArtifactBody(r,artifactId);r.rows.get('artifacts').delete(artifactId);if(missing==='staged-blob')delete storedBody.blob;
  await scan(r);const receipt=(await r.store.listResponseStagingRecovery(p.job.JOB_ID)).find(row=>row.artifactId===artifactId);
  assert.equal(receipt?.code,missing==='archive'?'RESPONSE_STAGE_ARCHIVE_RECOVERED':'RESPONSE_STAGE_BYTES_MISSING','STARTUP_METADATA_WITHOUT_BYTES_ORACLE: '+missing);assert.equal(receipt.kind,'RAW_RESPONSE');assert.equal(receipt.outcome,missing==='archive'?'METADATA_RECOVERED':'BLOCKED');assert.deepEqual(plain(await r.store.readProject(p.job.JOB_ID)),before);assert.equal(r.rows.get('artifacts').has(artifactId),missing==='archive','STARTUP_EXACT_ARCHIVE_REPAIR_ORACLE');if(missing==='archive'){assert.deepEqual(Buffer.from(await (await r.store.getArtifact(artifactId)).blob.arrayBuffer()),Buffer.from(await input.blob.arrayBuffer()));assert.equal((await r.store.stageResponseFile(input)).stagingId,staged.stagingId,'STARTUP_METADATA_ONLY_IDENTITY_REUSE_ORACLE');}assert(r.rows.get('meta').has(key));cases.push({caseId:'metadata-only-'+missing,passed:true});
 }
 {
  const r=fresh(),p=await r.store.createProject({commandId:'SYNTHETIC-REMOVED-STAGING'}),staged=await r.store.stageResponseFile({jobId:p.job.JOB_ID,stage:1,blob:new Blob(['retained original'])});await r.store.removeProject(p.job.JOB_ID,{expectedProjectRevision:p.revision});await scan(r);assert.equal(await r.store.readProject(p.job.JOB_ID),null,'STARTUP_REMOVAL_NEVER_REVIVED_ORACLE');assert.equal((await r.store.listResponseStagingRecovery(p.job.JOB_ID)).find(row=>row.stagingId===staged.stagingId)?.code,'RESPONSE_STAGE_PROJECT_REMOVED');assert.equal((await r.store.historyList(p.job.JOB_ID)).removed,true);cases.push({caseId:'removed-project-staging-is-diagnosed-without-revival',passed:true});
 }
 async function returnedFixture({commit=false}={}){
  const r=fresh(),f=await seed(r,{artifactStage:1}),slot=f.manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE'),bytes=Buffer.from('Exact interrupted returned file.'),envelope=stageOneResponseEnvelope(r,f.p,f.prompt);assert(slot);envelope.attachments=[{temporaryKey:'returned',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'returned.txt',mediaType:'text/plain',byteSize:bytes.length,sha256:sha(bytes),required:true}];envelope.evidence[0].attachmentRef={tempKey:'returned'};
  const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce}),captured=r.ingestion.captureRaw(f.p,{stage:1,text,promptRecord:f.prompt,transport:{...staged,authority:'AUTHORITATIVE_RESPONSE_FILE'}}),p=await r.store.writeProject(captured.project,{operational:true,expectedProjectRevision:f.p.revision,expectedStateSha256:f.p.projectSha256});
  const app=fs.readFileSync('app-core.js','utf8'),start=app.indexOf('function logicalFilePath('),end=app.indexOf('async function registerStageFiles(',start);assert(start>=0&&end>start);Object.assign(r.runtime,{current:p,clone:r.copy,engine:r.engine,core:r.core,projectStore:r.store});vm.runInContext(app.slice(start,end),r.runtime,{filename:'app-core.js:real-file-allocation-owner'});
  const file=new Blob([bytes],{type:'text/plain'});Object.defineProperty(file,'name',{value:'returned.txt'});const draft=r.copy(p),stored=await r.runtime.storeArtifactFile(file,1,r.copy({rawResponseId:captured.rawRecord.rawResponseId,attachmentSlotId:slot.attachmentSlotId}),draft),bound=r.ingestion.bindAttachmentSlots(draft,{rawResponseId:captured.rawRecord.rawResponseId,files:[r.copy({...stored.view,attachmentSlotId:slot.attachmentSlotId})]});
  const next=commit?await r.store.writeProject(bound.project,{operational:true,expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256}):p;
  return {r,p:next,prior:p,next:bound.project,artifactId:stored.stored.artifactId,canonicalId:f.artifactId,bytes,rawId:captured.rawRecord.rawResponseId};
 }
 {
  const f=await returnedFixture(),before=plain(await f.r.store.readProject(f.p.job.JOB_ID));await scan(f.r);const receipt=(await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.artifactId);assert.equal(receipt?.code,'RETURNED_FILE_BINDING_NOT_COMMITTED','STARTUP_RETURNED_ORPHAN_ORACLE');assert.equal(receipt.kind,'RETURNED_FILE');assert.deepEqual(plain(await f.r.store.readProject(f.p.job.JOB_ID)),before);assert.deepEqual(Buffer.from(await (await f.r.store.getArtifact(f.artifactId)).blob.arrayBuffer()),f.bytes);assert.equal(JSON.stringify(before.projectData.allocationReceipts).includes(f.artifactId),false);
  // A still-running writer may legitimately finish. The diagnostic never
  // removes its bytes or manufactures its lost private allocation authority.
  f.p=await f.r.store.writeProject(f.next,{operational:true,expectedProjectRevision:f.prior.revision,expectedStateSha256:f.prior.projectSha256});await scan(f.r);assert.equal((await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.artifactId)?.outcome,'ALREADY_RECORDED','STARTUP_LIVE_WRITER_RESOLUTION_ORACLE');cases.push({caseId:'legacy-returned-bytes-diagnosed-and-live-writer-may-finish',passed:true});
 }
 {
  const f=await returnedFixture({commit:true}),before=plain(await f.r.store.readProject(f.p.job.JOB_ID));await scan(f.r);assert.equal((await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).filter(row=>row.artifactId===f.artifactId&&row.outcome==='BLOCKED').length,0,'STARTUP_MAPPED_RETURNED_VALID_CONTROL');assert.deepEqual(plain(await f.r.store.readProject(f.p.job.JOB_ID)),before);
  f.r.rows.get('artifacts').delete(f.artifactId);await scan(f.r);const receipt=(await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.artifactId);assert.equal(receipt?.code,'RETURNED_FILE_BYTES_MISSING','STARTUP_RETURNED_METADATA_WITHOUT_BYTES_ORACLE');assert.equal(receipt.kind,'RETURNED_FILE');assert.deepEqual(plain(await f.r.store.readProject(f.p.job.JOB_ID)),before);cases.push({caseId:'mapped-noncanonical-returned-control-and-missing-byte-diagnosis',passed:true});
 }
 {
  const f=await returnedFixture({commit:true});f.r.rows.get('artifacts').delete(f.canonicalId);const before=plain(await f.r.store.readProject(f.p.job.JOB_ID));await scan(f.r);const receipt=(await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.canonicalId);assert.equal(receipt?.code,'CANONICAL_ARTIFACT_BYTES_MISSING_OR_MISMATCHED','STARTUP_CANONICAL_BYTES_MISSING_ORACLE');assert.equal(receipt.kind,'ARTIFACT');assert.deepEqual(plain(await f.r.store.readProject(f.p.job.JOB_ID)),before);cases.push({caseId:'canonical-metadata-without-byte-row-diagnosed',passed:true});
 }
 {
  const f=await returnedFixture();await f.r.store.saveCheckpoint(f.p.job.JOB_ID,{expectedProjectRevision:f.p.revision,label:'Explicitly retain selected bytes'});await scan(f.r);assert.equal((await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).filter(row=>row.artifactId===f.artifactId&&row.outcome==='BLOCKED').length,0,'STARTUP_RETAINED_HISTORY_REFERENCE_CONTROL');assert.deepEqual(Buffer.from(await (await f.r.store.getArtifact(f.artifactId)).blob.arrayBuffer()),f.bytes);cases.push({caseId:'retained-history-custody-prevents-unreferenced-claim',passed:true});
 }
 {
  const f=await returnedFixture(),before=plain([...f.r.rows.get('meta')]),project=plain(await f.r.store.readProject(f.p.job.JOB_ID));f.r.runtime.__closedLoopStorageFault='during-storage-boundary-recovery';await assert.rejects(scan(f.r),{code:'INJECTED_STORAGE_FAILURE'});delete f.r.runtime.__closedLoopStorageFault;assert.deepEqual(plain([...f.r.rows.get('meta')]),before,'STARTUP_DIAGNOSTIC_TRANSACTION_ROLLBACK_ORACLE');assert.deepEqual(plain(await f.r.store.readProject(f.p.job.JOB_ID)),project);assert.deepEqual(Buffer.from(await (await f.r.store.getArtifact(f.artifactId)).blob.arrayBuffer()),f.bytes);cases.push({caseId:'diagnostic-transaction-failure-preserves-project-and-bytes',passed:true});
 }
 {
  const r=fresh(),f=await seed(r),descriptor=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob(['exact still unsubmitted response']),rawFilename:'pending-response.json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce});await scan(r);assert.equal((await r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).filter(row=>row.stagingId===descriptor.stagingId&&row.outcome==='BLOCKED').length,0,'STARTUP_CURRENT_RESERVATION_CONTROL');
  const next=r.copy(f.p);next.job.EXACT_USER_OBJECTIVE_VERBATIM='A corrected actual objective invalidates the old pending request.';r.engine.recordHumanInputVersion(next,['EXACT_USER_OBJECTIVE_VERBATIM'],'SYNTHETIC_OPERATOR');const impact=r.store.mutationImpact(f.p,next),saved=await r.store.writeProject(next,{expectedProjectRevision:f.p.revision,expectedStateSha256:f.p.projectSha256,mutationConfirmation:{confirmationKey:impact.confirmationKey}}),before=plain(saved);await scan(r);const receipt=(await r.store.listResponseStagingRecovery(saved.job.JOB_ID)).find(row=>row.stagingId===descriptor.stagingId);assert.equal(receipt?.outcome,'BLOCKED','STARTUP_STALE_RESERVATION_ORACLE');assert(['RESPONSE_STAGE_PROMPT_IDENTITY_MISMATCH','RESPONSE_STAGE_TRANSPORT_BINDING_STALE','RESPONSE_STAGE_SCOPE_STALE'].includes(receipt.code));assert.equal(receipt.kind,'RAW_RESPONSE');assert.deepEqual(plain(await r.store.readProject(saved.job.JOB_ID)),before);assert.deepEqual(Buffer.from((await r.store.readStagedResponseFile({jobId:saved.job.JOB_ID,stagingId:descriptor.stagingId})).bytes),Buffer.from('exact still unsubmitted response'));cases.push({caseId:'actual-current-request-control-and-stale-reservation-diagnosis',passed:true});
 }
 {
  const f=await returnedFixture({commit:true}),original=f.r.copy(f.r.rows.get('artifacts').get(f.artifactId));
  for(const [label,patch]of [['foreign-owner',{jobId:'OTHER-PROJECT'}],['filename',{filename:'different-name.txt'}],['media-type',{mediaType:'application/json'}]]){f.r.rows.get('artifacts').set(f.artifactId,{...original,...patch});await scan(f.r);const receipt=(await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.artifactId);assert.equal(receipt?.code,'RETURNED_FILE_BINDING_MISMATCH','STARTUP_RETURNED_IDENTITY_ORACLE: '+label);assert.equal(f.r.rows.get('artifacts').get(f.artifactId).jobId,patch.jobId||original.jobId,'STARTUP_FOREIGN_BYTES_UNTOUCHED_ORACLE');}
  f.r.rows.get('artifacts').set(f.artifactId,original);await scan(f.r);assert.equal((await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.artifactId)?.outcome,'ALREADY_RECORDED','STARTUP_REPAIRED_RETURNED_STATUS_ORACLE');
  const canonical=f.r.copy(await f.r.store.getArtifact(f.canonicalId));f.r.rows.get('artifacts').delete(f.canonicalId);await scan(f.r);await f.r.store.putArtifact(canonical);await scan(f.r);assert.equal((await f.r.store.listResponseStagingRecovery(f.p.job.JOB_ID)).find(row=>row.artifactId===f.canonicalId)?.outcome,'ALREADY_RECORDED','STARTUP_REPAIRED_CANONICAL_STATUS_ORACLE');cases.push({caseId:'returned-owner-name-type-integrity-and-resolved-diagnostics',passed:true,negativeCases:3});
 }
 for(const condition of ['corrupt','retired']){
  const r=fresh(),p=await r.store.createProject({commandId:'SYNTHETIC-META-REPAIR-'+condition}),input={jobId:p.job.JOB_ID,stage:1,blob:new Blob(['original retained response'])},staged=await r.store.stageResponseFile(input),id='RAW-'+staged.stagingId,key=`responseStaging:${p.job.JOB_ID}:${staged.stagingId}`,storedBody=storedArtifactBody(r,id);r.rows.get('artifacts').delete(id);
  if(condition==='corrupt')storedBody.blob=new Blob([new Uint8Array(input.blob.size)]);else await r.store.removeStagedResponseFile({jobId:p.job.JOB_ID,stagingId:staged.stagingId});await scan(r);assert.equal(r.rows.get('artifacts').has(id),false,'STARTUP_ARCHIVE_REPAIR_INVALID_OR_RETIRED_ORACLE');const diagnostic=(await r.store.listResponseStagingRecovery(p.job.JOB_ID)).find(row=>row.artifactId===id);if(condition==='corrupt'){assert.equal(diagnostic?.code,'RESPONSE_STAGE_REHASH_MISMATCH','STARTUP_METADATA_SOURCE_BYTES_ORACLE');await r.store.removeStagedResponseFile({jobId:p.job.JOB_ID,stagingId:staged.stagingId});assert.equal((await r.store.listResponseStagingRecovery(p.job.JOB_ID)).some(row=>row.artifactId===id),false,'STARTUP_RETIRED_FAILURE_NO_ACTIVE_WARNING_ORACLE');assert(r.rows.get('meta').has(`responseStagingRecovery:${p.job.JOB_ID}:${id}`),'STARTUP_FAILURE_RECORD_PRESERVED_ORACLE');}else assert.equal(diagnostic,undefined);cases.push({caseId:'metadata-archive-repair-refuses-'+condition,passed:true});
 }
 return {synthetic:true,actualBrowser:false,boundary:'Actual byte/allocation owner, ingestion binder, production storage metadata diagnosis and transaction boundary under durable adapter; no external-agent result or canonical promotion inferred',cases};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await verifyStartupStorageBoundaries({ownerSource:process.argv.find(arg=>arg.startsWith('--owner-source='))?.slice(15)||null,fault:process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8)||null}),null,2));
