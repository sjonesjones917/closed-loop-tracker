import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {rebuildHistoryProject,historyListFiles,historyValueEntries} from './test-history-part-files.mjs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
// Fixture values use ASCII keys/finite JSON data. This independent canonical
// encoder and literal omission list do not ask production for expected work.
// Independent state-form encoder: the History state names a complete version's
// inline parts by the SHA-256 of their canonical JSON; the record keeps them.
const stateForm=d=>{if(!d?.projectParts)return d;const {projectParts,...rest}=d;return {...rest,projectPartsSha256:sha(canonical(projectParts))};};
const canonical=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
const omit=['projectSha256','projectHash','revision','historyActivationId','restoredCandidates','activeView','activeStage'];
const names=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'];
const exact=(source,before,after)=>{assert.equal(source.split(before).length,2,'IMPORT_PURE_OBSERVER_ANCHOR_ORACLE '+before.slice(0,80));return source.replace(before,after);};
const counts=()=>({inside:false,archiveHashing:false,importing:false,inspections:0,partParses:0,blobHashes:0,archiveHashCalls:0,otherArchiveHashCalls:0,digests:0,static:0,derived:0,records:[],archiveBlobs:[]});
async function exactStorage(r){async function visit(value){if(value instanceof Blob)return {size:value.size,type:value.type,sha256:sha(new Uint8Array(await value.arrayBuffer()))};if(value===undefined)return {undefined:true};if(value===null||typeof value!=='object')return value;if(Array.isArray(value))return Promise.all(value.map(visit));const out={};for(const key of Object.keys(value))out[key]=await visit(value[key]);return out;}return canonical(await visit([...r.rows].map(([name,rows])=>[name,[...rows]])));}

export async function verifyImportInspectionPureWork({sourceOverrides={},baseline=false,caseFilter=null,onCase=null}={}){
 const frozen=Object.fromEntries(names.map(name=>[name,sourceOverrides[name]??fs.readFileSync(name,'utf8')]));
 const source=frozen['project-store.js'],cases=[];
 const recordCase=detail=>{cases.push(detail);onCase?.(detail);};
 function measured(){
  const m=counts();let storeSource=source,hashSource=frozen['hash.js'];
  const start='  const readers=await retainedCheckpointReaders(jobId,checkpointId,state),readSnapshot=snapshotReader||readers.readSnapshot,entry=await readSnapshot(checkpointId);';
  storeSource=exact(storeSource,start,"  globalThis.__importPure.inside=true;globalThis.__importPure.inspections++;const __start={partParses:globalThis.__importPure.partParses,blobHashes:globalThis.__importPure.blobHashes,digests:globalThis.__importPure.digests,static:globalThis.__importPure.static,derived:globalThis.__importPure.derived};\n"+start);
  const end='  return {checkpointId:entry.id,activationPermitted:false,integrityValid:inspection.issues.length===0,';
  storeSource=exact(storeSource,end,"  globalThis.__importPure.records.push({checkpointId:entry.id,issues:inspection.issues.map(x=>({...x})),...Object.fromEntries(Object.keys(__start).map(key=>[key,globalThis.__importPure[key]-__start[key]]))});globalThis.__importPure.inside=false;\n"+end);
  const parse='async function readPackageJson(blob,{compressed=true,spoolArtifacts=true,capturePackageExtensions=false,spoolCiphertext=false,reportBackupProgress=null}={}){';
  storeSource=exact(storeSource,parse,parse+"if(globalThis.__importPure.inside&&!compressed)globalThis.__importPure.partParses++;");
  const parts='async function restoreHistoryProject(body,readFile,verifiedParts=new Map(),verifiedByteDigests=null){';
  storeSource=exact(storeSource,parts,parts+'globalThis.__importPureParts=verifiedParts;');
  for(const [key,anchor]of[['digests','function historyProjectDigests(project){'],['static','function assertProjectIntegrity(project,options){'],['derived','function derivedProjectIntegrityIssues(project,{verifyCachedProjection=true,projectionObservedAt=null,verifyProjection=true}={}){']])storeSource=exact(storeSource,anchor,anchor+`if(globalThis.__importPure.inside)globalThis.__importPure.${key}++;`);
  const archive='const digest=await hash.sha256Bytes(artifactBlob,{onProgress:reportBackupProgress});verifiedByteDigests.set(artifactBlob,digest);';
  storeSource=exact(storeSource,archive,"globalThis.__importPure.archiveBlobs.push({blob:artifactBlob,sha256:a.sha256,archiveKind:a.archiveKind||null});globalThis.__importPure.archiveHashing=true;"+archive+'globalThis.__importPure.archiveHashing=false;');
  const exports='globalThis.closedLoopProjectStore=Object.freeze({STORAGE_IO_TIMEOUT_MS';
  storeSource=exact(storeSource,exports,"globalThis.__importPureInspect=inspectRetainedCheckpoint;globalThis.__importPureAfterHydration=async()=>{};const __pureHydrate=hydrateLegacyRunPromptContexts;hydrateLegacyRunPromptContexts=async(...args)=>{await __pureHydrate(...args);if(globalThis.__importPure.inside)await globalThis.__importPureAfterHydration(...args);};"+exports);
  hashSource=exact(hashSource,'async function sha256Bytes(bytes,{onProgress=null}={}){','async function sha256Bytes(bytes,{onProgress=null}={}){if(bytes instanceof Blob&&globalThis.__importPure){if(globalThis.__importPure.inside)globalThis.__importPure.blobHashes++;else if(globalThis.__importPure.archiveHashing)globalThis.__importPure.archiveHashCalls++;else if(globalThis.__importPure.archiveBlobs.some(row=>row.blob===bytes))globalThis.__importPure.otherArchiveHashCalls++;}');
  if(hashSource.includes('function disposeCanonicalDigestScope(scope){'))hashSource=exact(hashSource,'function disposeCanonicalDigestScope(scope){','function disposeCanonicalDigestScope(scope){const __scopeBucket=globalThis.__importPure.importing?"memoScopes":"outsideImportMemoScopes";(globalThis.__importPure[__scopeBucket]??=[]).push(canonicalDigestScopeStats(scope));');
  if(storeSource.includes('function historyProjectDigestsCold(project){')){storeSource=exact(storeSource,'function historyProjectDigestsCold(project){','function historyProjectDigestsCold(project){if(globalThis.__importPure.inside)globalThis.__importPure.pairCold=(globalThis.__importPure.pairCold||0)+1;');storeSource=exact(storeSource,'return {...prior.digests};','{globalThis.__importPure.pairHits=(globalThis.__importPure.pairHits||0)+1;return {...prior.digests};}');}
  const r=projectStoreRuntime({storageWorker:false,sourceOverrides:{...frozen,'project-store.js':storeSource,'hash.js':hashSource},environment:{__importPure:m}});return {r,m};
 }
 // Observe every scope disposed by the actual import, including callbacks.
 // Fixture setup and independent inspection scopes remain separately visible.
 async function measuredImport(r,m,input,options){
  assert.equal(m.importing,false,'IMPORT_PURE_MEASUREMENT_BOUNDARY_ORACLE');m.importing=true;
  try{return await r.store.importPackage(input,options);}finally{m.importing=false;}
 }
 const seed=projectStoreRuntime({storageWorker:false,sourceOverrides:frozen});let project=await seed.store.createProject({commandId:'IMPORT-PURE-WORK-OWNING-FIXTURE'});
 const selected=await seed.store.putArtifact({artifactId:artifactFixtureId(seed.engine,project,'IMPORT-PURE-SELECTION'),jobId:project.job.JOB_ID,blob:new Blob(['Independent selected file bytes\r\n🙂']),filename:'selected-response.json',mediaType:'application/json',lineage:{stage:1,role:'FILE_SELECTION_RECOVERY',selectionKind:'response'}});
 project.job.JOB_TITLE='Exact parsed part '+'independent retained title '.repeat(220);seed.engine.recalculate(project);project=await seed.store.writeProject(project,{expectedProjectRevision:project.revision});
 const jobId=project.job.JOB_ID;for(const name of['Workflow','Records'])await seed.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256,view:seed.copy({activeStage:1,activeView:name,drafts:{'#stage-output':{value:'Still unaccepted '+name}},fileSelections:{response:{jobId,stage:1,kind:'response',promptId:null,files:[{artifactId:selected.artifactId,filename:selected.filename,mediaType:selected.mediaType,byteSize:selected.byteSize,sha256:selected.sha256}]}},scrollX:'0',scrollY:'17'})});
 const state=seed.rows.get('meta').get('recovery:'+jobId).value,child=state.entries.findLast(e=>!!e.projectReference),root=state.entries.find(e=>e.id===child.projectReference.checkpointId);
 const recordOf=id=>seed.rows.get('meta').get('recovery:'+jobId+':snapshot:'+id).value;
 assert.ok(recordOf(root.id).projectParts?.entries?.length,'IMPORT_PURE_PARSED_PART_FIXTURE_ORACLE');
 const distinctParts=new Set(state.entries.flatMap(entry=>historyListFiles(recordOf(entry.id).projectParts).map(part=>part.sha256)));
 async function rootValue(){const b=JSON.parse(gunzipSync(new Uint8Array(await seed.rows.get('meta').get('recovery:'+jobId+':snapshot:'+root.id).value.blob.arrayBuffer())).toString());return rebuildHistoryProject(JSON.parse(JSON.stringify(b.project)),b.projectParts,async digest=>new Uint8Array(await seed.rows.get('meta').get('recovery:'+jobId+':bytes:'+digest).value.blob.arrayBuffer()),{label:'IMPORT_PURE_INDEPENDENT_PART_BYTES_ORACLE'});}
 const expectedProject=await rootValue(),work={...expectedProject};for(const key of omit)delete work[key];const expected={projectSha256:sha(canonical(expectedProject)),workSha256:sha(canonical(work))};
 assert.equal(root.projectSha256,expected.projectSha256);assert.equal(root.workSha256,expected.workSha256);
 const passphrase='isolated tiny owning regression';
 const validBackup=await seed.store.exportPackage(jobId,{historyRecovery:true,passphrase});
 const validRows=new Map([...seed.rows].map(([name,rows])=>[name,new Map([...rows].map(([key,value])=>[key,seed.copy(value)]))]));
 async function invalidBackup(){const before=seed.copy(state.entries);for(const id of[root.id,...state.entries.filter(e=>e.projectReference?.checkpointId===root.id).map(e=>e.id)]){
   const stored=seed.rows.get('meta').get('recovery:'+jobId+':snapshot:'+id).value,e=state.entries.find(e=>e.id===id),b=JSON.parse(gunzipSync(new Uint8Array(await stored.blob.arrayBuffer())).toString());const prior=e.byteSize;delete b.packageSha256;b.workSha256='0'.repeat(64);b.packageSha256=sha(canonical(b));const bytes=gzipSync(Buffer.from(canonical(b)));for(const x of[e,stored]){x.workSha256=b.workSha256;x.sha256=sha(bytes);x.byteSize=bytes.length;}stored.blob=new Blob([bytes]);state.compressedProjectBytes+=bytes.length-prior;
  }for(const e of state.entries){if(e.projectReference){const parent=state.entries.find(x=>x.id===e.projectReference.checkpointId);e.projectReference.snapshotSha256=parent.sha256;const stored=seed.rows.get('meta').get('recovery:'+jobId+':snapshot:'+e.id).value,b=JSON.parse(gunzipSync(new Uint8Array(await stored.blob.arrayBuffer())).toString()),old=e.byteSize;b.projectReference.snapshotSha256=parent.sha256;delete b.packageSha256;b.packageSha256=sha(canonical(b));const bytes=gzipSync(Buffer.from(canonical(b)));e.sha256=sha(bytes);e.byteSize=bytes.length;stored.sha256=e.sha256;stored.byteSize=e.byteSize;stored.projectReference=seed.copy(e.projectReference);stored.blob=new Blob([bytes]);state.compressedProjectBytes+=bytes.length-old;}}
  const backup=await seed.store.exportPackage(jobId,{historyRecovery:true,passphrase});return {backup,originals:seed.copy(state.entries),prior:before};
 }
 const bad=await invalidBackup();
 for(const mode of['valid-import-pure-reuse','invalid-root-child-observations','mutable-static-after-await','mutable-derived-after-await','mutable-definition-after-await','injected-write-failure-last-valid']){
  if(caseFilter&&!caseFilter.includes(mode))continue;
  const {r,m}=measured();const owner=await r.store.createProject({commandId:'LAST-VALID-'+mode});const before=await exactStorage(r);let reached=false;
  if(mode.startsWith('mutable-'))r.runtime.__importPureAfterHydration=async p=>{if(reached)return;reached=true;if(mode==='mutable-static-after-await')p.stageCount=29;if(mode==='mutable-derived-after-await')p.stages[1].gate.complete=true;if(mode==='mutable-definition-after-await')p.projectData.applicationProjection.receipt.derivationId='UNKNOWN-INSTALLED-DEFINITION';};
  if(mode==='injected-write-failure-last-valid')r.runtime.__closedLoopStorageFault='during-import-project-write';
  const input=mode==='invalid-root-child-observations'?bad.backup:validBackup;
  if(mode.startsWith('mutable-')||mode==='injected-write-failure-last-valid'){
   await assert.rejects(()=>measuredImport(r,m,input,{passphrase}),e=>mode==='injected-write-failure-last-valid'?e.code==='INJECTED_STORAGE_FAILURE':e.code==='HISTORY_VERSION_INCOMPATIBLE','IMPORT_PURE_CURRENT_VALIDATION_REFUSAL_ORACLE '+mode);
   if(mode.startsWith('mutable-'))assert.equal(reached,true,'IMPORT_PURE_MUTATION_REACHED_ORACLE');assert.equal(await exactStorage(r),before,'IMPORT_PURE_LAST_VALID_STATE_ORACLE');assert.equal(r.rows.get('meta').get('lastVerifiedImport'),undefined,'IMPORT_PURE_NO_FAILED_IMPORT_RECEIPT_ORACLE');recordCase({mode,result:'PASS',lastValidOwner:owner.job.JOB_ID,exactStatePreserved:true,counts:{...m,records:m.records,archiveBlobs:undefined}});continue;
  }
  await measuredImport(r,m,input,{passphrase});assert.ok(m.inspections>=2,'IMPORT_PURE_ACTUAL_IMPORT_INSPECTOR_ORACLE');assert.equal(m.digests,m.inspections,'IMPORT_PURE_FRESH_DUAL_DIGEST_ORACLE');assert.ok(m.records.every(x=>x.digests===1&&x.static>=2&&x.derived>=1),'IMPORT_PURE_CURRENT_SEMANTIC_VALIDATION_ORACLE');
  assert.equal(m.archiveHashCalls,m.archiveBlobs.length,'IMPORT_PURE_UPFRONT_EACH_ACTUAL_ARCHIVE_BLOB_ONCE_ORACLE');
  const countsDetail={inspections:m.inspections,partParses:m.partParses,blobHashes:m.blobHashes,upfrontArchiveHashes:m.archiveHashCalls,otherArchiveHashes:m.otherArchiveHashCalls,actualArchiveBlobs:m.archiveBlobs.length,digests:m.digests,static:m.static,derived:m.derived,records:m.records};
  if(!baseline){assert.equal(m.blobHashes,0,'IMPORT_PURE_PREVERIFIED_ACTUAL_BLOB_HASH_ORACLE');assert.equal(m.partParses,distinctParts.size,'IMPORT_PURE_SHARED_PART_PARSE_ORACLE');}
  if(mode==='invalid-root-child-observations'){
   const imported=await r.store.metaGet('recovery:'+jobId);
   for(const original of bad.originals){
    const {blob:_,...recorded}=recordOf(original.id),actual=imported.entries.find(e=>e.id===original.id);
    const observed=imported.compatibility.observations.some(x=>x.checkpointId===original.id);
    assert.equal(canonical(stateForm(actual)),canonical(stateForm(recorded)),'IMPORT_PURE_INVALID_ORIGINAL_DESCRIPTOR_ORACLE');
    assert.equal(canonical(stateForm(original)),canonical(stateForm(recorded)),'IMPORT_PURE_INVALID_ORIGINAL_DESCRIPTOR_ORACLE');
    if(observed)assert.equal(canonical(actual),canonical(recorded),'IMPORT_PURE_INVALID_ORIGINAL_DESCRIPTOR_ORACLE: an observed version keeps its inline descriptor');
    const snapshot=r.rows.get('meta').get('recovery:'+jobId+':snapshot:'+original.id).value;
    assert.equal(sha(new Uint8Array(await snapshot.blob.arrayBuffer())),original.sha256,'IMPORT_PURE_INVALID_ORIGINAL_SNAPSHOT_BYTES_ORACLE');
    for(const part of historyListFiles(recorded.projectParts)){
     const file=r.rows.get('meta').get('recovery:'+jobId+':bytes:'+part.sha256).value;
     assert.equal(sha(new Uint8Array(await file.blob.arrayBuffer())),part.sha256,'IMPORT_PURE_ORIGINAL_PART_BYTES_ORACLE');
    }
   }
   const invalid=bad.originals.filter(e=>e.id===root.id||e.projectReference?.checkpointId===root.id);assert.equal(imported.compatibility.observations.length,invalid.length,'IMPORT_PURE_EXACT_INVALID_OBSERVATION_COUNT_ORACLE');for(const original of invalid){const observation=imported.compatibility.observations.find(x=>x.checkpointId===original.id);assert.ok(observation,'IMPORT_PURE_INVALID_OBSERVATION_PRESENT_ORACLE');assert.equal(canonical(observation.issues.map(x=>x.checkpointId).sort()),canonical([...new Set([root.id,original.id])].sort()),'IMPORT_PURE_ROOT_CHILD_ISSUE_IDENTITIES_ORACLE');for(const issue of observation.issues){assert.equal(issue.declaredWorkSha256,'0'.repeat(64));assert.equal(issue.measuredWorkSha256,expected.workSha256);}}}
  if(!baseline){assert.equal(m.memoScopes?.length,2,'IMPORT_DIGEST_MEMO_REUSE_ORACLE: each actual root group owns one bounded scope');assert.ok(m.memoScopes.every(row=>row.hits>0&&row.entries>0&&row.edges<=200000),'IMPORT_DIGEST_MEMO_REUSE_ORACLE: pure actual subtree reuse');assert.equal(m.pairCold,2,'IMPORT_DIGEST_MEMO_PAIR_ORACLE: one cold pair per full root');assert.ok(m.pairHits>=1,'IMPORT_DIGEST_MEMO_PAIR_ORACLE: complete exact project and work reuse');}
  recordCase({mode,result:'PASS',independentExpected:expected,counts:countsDetail,digestMemo:{scopes:m.memoScopes||[],outsideImportScopes:m.outsideImportMemoScopes||[],pairHits:m.pairHits||0,pairCold:m.pairCold||0}});
 }
 if(!baseline&&(!caseFilter||caseFilter.includes('concurrent-head-change-at-import-commit'))){
  const {r,m}=measured();for(const [name,rows]of validRows)r.rows.set(name,new Map([...rows].map(([key,value])=>[key,r.copy(value)])));
  let reached=false,expectedConcurrentState=null,concurrentRevision=null;
  r.runtime.__importPureAfterHydration=async()=>{if(reached)return;reached=true;const current=await r.store.readProject(jobId),next=r.copy(current);next.job.JOB_TITLE='Independent concurrent legitimate edit';r.engine.recalculate(next);const saved=await r.store.writeProject(next,{expectedProjectRevision:current.revision});concurrentRevision=saved.revision;expectedConcurrentState=await exactStorage(r);};
  await assert.rejects(()=>measuredImport(r,m,validBackup,{passphrase}),error=>error.code==='STALE_PROJECT_REVISION','IMPORT_DIGEST_FRESHNESS_AT_COMMIT_ORACLE');assert.equal(reached,true);assert.equal(await exactStorage(r),expectedConcurrentState,'IMPORT_DIGEST_CONCURRENT_LAST_VALID_STATE_ORACLE');assert.equal((await r.store.readProject(jobId)).revision,concurrentRevision);assert.equal(r.rows.get('meta').get('lastVerifiedImport'),undefined,'IMPORT_DIGEST_NO_STALE_SUCCESS_RECEIPT_ORACLE');recordCase({mode:'concurrent-head-change-at-import-commit',result:'PASS',currentHeadPreserved:true,concurrentRevision,commitCode:'STALE_PROJECT_REVISION',importReceiptAbsent:true});
 }
 // These private calls exercise precisely the same inspector and archive read
 // callbacks as import. They deliberately do not share root or semantic receipts.
 if(!baseline)for(const mode of['default-inspection-remains-cold','warm-inspection-current-semantics','same-label-part-byte-replacement','same-label-root-byte-replacement','wrong-snapshot-identity','wrong-project-scope','mutated-cached-contents-cold-fallback','mutated-cached-shape-cold-fallback','getter-cached-contents-cold-fallback','cached-source-never-exposed-to-prompt-hook','current-validator-after-warm','forwarding-encoder-after-warm','changed-encoder-after-warm']){
  if(caseFilter&&!caseFilter.includes(mode))continue;
  const {r,m}=measured();for(const [name,rows]of validRows)r.rows.set(name,new Map([...rows].map(([key,value])=>[key,r.copy(value)])));
  const manifest=await r.store.metaGet('recovery:'+jobId),parts=new Map(),byteDigests=new WeakMap();
  const readFile=digest=>r.rows.get('meta').get('recovery:'+jobId+':bytes:'+digest)?.value;
  const readSnapshot=id=>r.rows.get('meta').get('recovery:'+jobId+':snapshot:'+id)?.value;
  for(const row of r.rows.get('meta').values())if(row.value?.blob instanceof Blob)byteDigests.set(row.value.blob,sha(new Uint8Array(await row.value.blob.arrayBuffer())));
  const call=(owner=jobId)=>r.runtime.__importPureInspect(owner,child.id,manifest,readFile,readSnapshot,parts,mode==='default-inspection-remains-cold'?null:byteDigests);
  const first=await call();assert.equal(first.integrityValid,true);assert.equal(first.activationPermitted,false);assert.equal(first.measuredWorkSha256,expected.workSha256);
  const start={partParses:m.partParses,blobHashes:m.blobHashes,digests:m.digests,static:m.static,derived:m.derived};let expectedError=null,reached=0;
  if(mode==='same-label-part-byte-replacement'){const part=recordOf(root.id).projectParts.entries[0],file=readFile(part.sha256);file.blob=new Blob([new Uint8Array(part.byteSize).fill(88)]);expectedError=e=>e.code==='HISTORY_FILE_INTEGRITY_FAILED';}
  if(mode==='same-label-root-byte-replacement'){const row=readSnapshot(root.id);row.blob=new Blob([new Uint8Array(row.byteSize).fill(88)]);expectedError=e=>e.code==='HISTORY_SNAPSHOT_INTEGRITY_FAILED';}
  if(mode==='wrong-snapshot-identity'){readSnapshot(child.id).id='OTHER-CHECKPOINT';expectedError=e=>e.code==='HISTORY_VERSION_MISMATCH'&&e.message==='Saved project identity or contents do not match the checkpoint.';}
  if(mode==='wrong-project-scope')expectedError=e=>e.code==='HISTORY_VERSION_MISMATCH'&&e.message==='Saved project identity or contents do not match the checkpoint.';
  if(mode==='mutated-cached-contents-cold-fallback'){const cached=[...parts.values()].find(value=>value.contents&&typeof value.contents==='object');assert.ok(cached?.contents,'IMPORT_PURE_REAL_OBJECT_CACHE_ENTRY_ORACLE');cached.contents.__CONTROLLED_CACHE_POISON=true;}
  if(mode==='mutated-cached-shape-cold-fallback'){const cached=parts.get(recordOf(root.id).projectParts.entries[0].sha256);assert.ok(cached?.contents,'IMPORT_PURE_REAL_CACHE_ENTRY_ORACLE');cached.byteSize=0;}
  if(mode==='getter-cached-contents-cold-fallback'){const cached=parts.get(recordOf(root.id).projectParts.entries[0].sha256);assert.ok(cached?.contents,'IMPORT_PURE_REAL_CACHE_ENTRY_ORACLE');Object.defineProperty(cached,'contents',{enumerable:true,configurable:true,get(){reached++;throw Error('CONTROLLED_CACHE_GETTER_MUST_NOT_EXECUTE');}});}
  if(mode==='cached-source-never-exposed-to-prompt-hook'){r.runtime.closedLoopPromptEngine={...r.prompts,copyRetainedPromptContextFiles(value,copy){for(const cached of parts.values())if(value&&typeof value==='object'&&value===cached.contents){reached++;value.__CONTROLLED_CACHE_POISON=true;}return r.prompts.copyRetainedPromptContextFiles?.(value,copy);}};}
  if(mode==='current-validator-after-warm'){r.runtime.closedLoopResponseIngestion={...r.ingestion,validateValue(...args){reached++;const result=r.ingestion.validateValue(...args);args[3].push({message:'CONTROLLED_CURRENT_VALIDATOR_REJECTION'});return result;}};expectedError=e=>e.code==='PROJECT_INTEGRITY_FAILED'&&e.issues?.some(x=>x.includes('CONTROLLED_CURRENT_VALIDATOR_REJECTION'));}
  if(mode==='forwarding-encoder-after-warm'||mode==='changed-encoder-after-warm'){const Original=r.runtime.TextEncoder;r.runtime.TextEncoder=class extends Original{encode(value){reached++;const bytes=super.encode(value);if(mode==='changed-encoder-after-warm'&&bytes.length)bytes[0]^=1;return bytes;}};if(mode==='changed-encoder-after-warm')expectedError=e=>e.code==='HISTORY_VERSION_MISMATCH'&&e.message==='Saved project identity or contents do not match the checkpoint.';}
  const before=await exactStorage(r);
  if(expectedError){await assert.rejects(()=>call(mode==='wrong-project-scope'?'OTHER-JOB':jobId),expectedError,'IMPORT_PURE_WARM_INTEGRITY_REFUSAL_ORACLE '+mode);if(mode.includes('validator')||mode.includes('encoder'))assert.ok(reached>0,'IMPORT_PURE_CURRENT_INTERFACE_REACHED_ORACLE');}
  else{const result=await call();assert.equal(result.activationPermitted,false);assert.equal(result.integrityValid,true);assert.equal(result.projectSha256,expected.projectSha256);assert.equal(result.measuredWorkSha256,expected.workSha256);assert.equal(m.digests-start.digests,1,'IMPORT_PURE_WARM_FRESH_DUAL_DIGEST_ORACLE');assert.ok(m.static-start.static>=3&&m.derived-start.derived>=2,'IMPORT_PURE_WARM_CURRENT_VALIDATION_ORACLE');
   if(mode==='default-inspection-remains-cold')assert.ok(m.blobHashes-start.blobHashes>=4,'IMPORT_PURE_DEFAULT_COLD_BYTE_ORACLE');
   else assert.equal(m.blobHashes-start.blobHashes,0,'IMPORT_PURE_WARM_EXACT_IMMUTABLE_BYTE_ORACLE');
   if(mode.startsWith('mutated-cached-')||mode==='getter-cached-contents-cold-fallback')assert.ok(m.partParses-start.partParses>=1,'IMPORT_PURE_CHANGED_CACHE_RECONSTRUCTION_ORACLE');
   if(mode==='getter-cached-contents-cold-fallback')assert.equal(reached,0,'IMPORT_PURE_UNSUPPORTED_CACHE_GETTER_ORACLE');
   if(mode==='warm-inspection-current-semantics'||mode==='cached-source-never-exposed-to-prompt-hook'||mode==='forwarding-encoder-after-warm')assert.equal(m.partParses-start.partParses,0,'IMPORT_PURE_WARM_PARSED_PART_ORACLE');
   if(mode==='cached-source-never-exposed-to-prompt-hook')assert.equal(reached,0,'IMPORT_PURE_PRIVATE_SOURCE_EXPOSURE_ORACLE');if(mode==='forwarding-encoder-after-warm')assert.ok(reached>0,'IMPORT_PURE_CURRENT_INTERFACE_REACHED_ORACLE');
  }
  assert.equal(await exactStorage(r),before,'IMPORT_PURE_INSPECTION_NEVER_PUBLISHES_ORACLE');recordCase({mode,result:'PASS',activationPermitted:false,currentInterfaceCalls:reached,delta:Object.fromEntries(Object.keys(start).map(key=>[key,m[key]-start[key]]))});
 }
 return {schema:'import-inspection-pure-work-controls/1',status:'PASS',baseline,synthetic:true,actualBrowser:false,boundary:'Actual production importPackage compatibility inspection in isolated transaction adapter; no worker deadline/native lifetime or large saving proof',sourceSha256:Object.fromEntries(names.map(n=>[n,sha(frozen[n])])),fixture:{rootId:root.id,childId:child.id,partCount:recordOf(root.id).projectParts.entries.length,distinctPartCount:distinctParts.size,selectedFileSha256:selected.sha256,projectSha256:expected.projectSha256,workSha256:expected.workSha256},cases};
}
