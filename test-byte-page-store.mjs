import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex'),cases=[],started=performance.now();
const instant=Date.parse('2026-11-30T18:00:00Z');
class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[instant]));}static now(){return instant;}}
const storeSource=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8');
const mixedWriteGuard="if(existing&&Object.hasOwn(existing,'byteStorage'))throw storageError('This reader-only build cannot change a paged byte binding. Original bytes were preserved.','PRIVATE_BYTE_STORAGE_WRITE_DISABLED');";
const mixedWriteFault=process.argv.includes('--fault=mixed-write');assert.equal(storeSource.split(mixedWriteGuard).length,2,'UNIQUE_MIXED_WRITE_GUARD');
const executedStore=mixedWriteFault?storeSource.replace(mixedWriteGuard,''):storeSource;
const r=projectStoreRuntime({environment:{Date:FixtureDate},sourceOverrides:{'project-store.js':executedStore}}),codec=r.runtime.closedLoopBytePages,hash=r.runtime.closedLoopHash,jobId='BYTE-READER-FIXTURE';
const bodyKey=sha256=>`recovery:${jobId}:bytes:${sha256}`,pageKey=sha256=>'bytePage:v1:'+JSON.stringify([jobId,sha256]);
const writes=[],reads=[],open=r.runtime.openStorageTransaction;
r.runtime.openStorageTransaction=async(names,mode)=>{const tx=await open(names,mode),objectStore=tx.objectStore;tx.objectStore=name=>{const store=objectStore(name),get=store.get,put=store.put,remove=store.delete;store.get=key=>{reads.push({name,key,mode});return get(key);};store.put=row=>{writes.push({name,key:row.key??row.artifactId??row.jobId,mode});return put(row);};store.delete=key=>{writes.push({name,key,mode,delete:true});return remove(key);};return store;};return tx;};
async function check(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{message:error.message,stack:error.stack,code:error.code}});}}
async function collect(iterable){const chunks=[];for await(const chunk of iterable){assert.ok(chunk.length<=65536,'STORE_CHUNK_BOUND');chunks.push(Buffer.from(chunk));}return Buffer.concat(chunks);}
async function refusal(operation,expected){let error;try{await operation();}catch(caught){error=caught;}assert.ok(error,'EXPECTED_REFUSAL');if(expected)assert.equal(error.code,expected);return {code:error.code,message:error.message};}
async function fingerprint(){
 async function visit(item){if(item instanceof Blob)return {blobSha:sha(Buffer.from(await item.arrayBuffer())),size:item.size,type:item.type};if(ArrayBuffer.isView(item))return {typed:Object.prototype.toString.call(item),bytes:Buffer.from(item.buffer,item.byteOffset,item.byteLength).toString('hex')};if(item instanceof ArrayBuffer)return {bytes:Buffer.from(item).toString('hex')};if(Array.isArray(item))return Promise.all(item.map(visit));if(item&&typeof item==='object'){const out={};for(const key of Object.keys(item).sort())out[key]=await visit(item[key]);return out;}return item;}
 const out=[];for(const [name,rows]of r.rows)out.push([name,await Promise.all([...rows].map(async([key,value])=>[key,await visit(value)]))]);return sha(JSON.stringify(out));
}
async function seedPaged(id,bytes,{mediaType='application/octet-stream',extra={},owner=r}={}){
 const digest=sha(bytes),pages=[];
 const root=await codec.encodeBytePages({byteLength:bytes.length,read:async(offset,count)=>new Uint8Array(bytes.buffer,bytes.byteOffset+offset,count)},{createDigest:hash.createSha256,emit:event=>{pages.push(event);const key=pageKey(event.sha256);owner.rows.get('meta').set(key,owner.copy({key,value:event.bytes,updatedAt:new FixtureDate().toISOString()}));}});
 const occurrence={artifactId:id,jobId,filename:id+'.bin',mediaType,byteSize:bytes.length,sha256:digest,lineage:{fixture:'original'},createdAt:new FixtureDate().toISOString(),byteReference:{schema:'closed-loop-artifact-byte-reference/1',jobId,sha256:digest,byteSize:bytes.length}};
 const row={key:bodyKey(digest),value:{sha256:digest,...extra},updatedAt:new FixtureDate().toISOString(),byteStorage:{schema:'closed-loop-private-byte-carrier/1',jobId,bindingGeneration:1,mediaType,root}};
 owner.rows.get('artifacts').set(id,owner.copy(occurrence));owner.rows.get('meta').set(row.key,owner.copy(row));return {root,pages,occurrence,row};
}
const input=Buffer.alloc(65537);for(let i=0;i<input.length;i++)input[i]=(i*29+7)%251;

await check('shared-adapter-native-structured-clone-byte-alias-differential',async()=>{
 const buffer=new ArrayBuffer(32),bytes=new Uint8Array(buffer);bytes.set(Array.from({length:32},(_,index)=>index));
 const a=new Uint8Array(buffer,3,9),b=new Uint16Array(buffer,4,5),view=new DataView(buffer,7,11),original={buffer,a,b,view,repeated:a};
 const copy=r.copy(original),native=structuredClone(original);
 for(const cloned of [copy,native]){
  assert.notEqual(cloned.buffer,buffer);assert.equal(cloned.a.buffer,cloned.buffer);assert.equal(cloned.b.buffer,cloned.buffer);assert.equal(cloned.view.buffer,cloned.buffer);assert.equal(cloned.repeated,cloned.a);
  assert.equal(cloned.a.byteOffset,3);assert.equal(cloned.a.byteLength,9);assert.equal(cloned.b.byteOffset,4);assert.equal(cloned.view.byteOffset,7);assert.equal(cloned.view.byteLength,11);assert.deepEqual(Buffer.from(cloned.buffer),Buffer.from(buffer));
 }
 new Uint8Array(copy.buffer)[7]=255;assert.equal(copy.view.getUint8(0),255);assert.equal(bytes[7],7);assert.equal(native.view.getUint8(0),7);
 return {normalNativeByteCarrierDifferential:true,sharedBackingWithinClone:true,repeatedViewIdentity:true,independentBackingAcrossClones:true,nativeIndexedDB:false};
});

await check('legacy-full-and-range-stream-do-not-migrate',async()=>{
 const row={artifactId:'LEGACY',jobId,filename:'old.bin',mediaType:'application/old',blob:new Blob([input],{type:'application/old'}),byteSize:input.length,sha256:sha(input)};
 r.rows.get('artifacts').set(row.artifactId,r.copy(row));const before=await fingerprint(),at=writes.length;
 assert.deepEqual(await collect(r.store.streamArtifactBytes('LEGACY',{jobId})),input);
 assert.deepEqual(await collect(r.store.streamArtifactBytes('LEGACY',{jobId,offset:65535,length:2})),input.subarray(65535));
 assert.equal(writes.length,at);assert.equal(await fingerprint(),before);assert.ok(r.rows.get('artifacts').get('LEGACY').blob instanceof Blob);
 await refusal(()=>collect(r.store.streamArtifactBytes('LEGACY',{jobId:'OTHER'})),'ARTIFACT_BYTES_UNAVAILABLE');
 const legacyKey='recovery:legacy:bytePage:v1:'+sha(input)+':bytes:'+sha(input);await r.store.metaPut(legacyKey,{sha256:sha(input),blob:new Blob([input])});assert.ok(r.rows.get('meta').get(legacyKey).value.blob instanceof Blob,'LEGACY_JOB_ID_SUBSTRING_NOT_PRIVATE_NAMESPACE');r.rows.get('meta').delete(legacyKey);
 r.rows.get('artifacts').delete('LEGACY');return {exactFullBytes:true,rangeExact:true,bodyWrites:0,legacyRemainsInline:true};
});

let fixture;
await check('actual-store-stream-and-compatibility-read-new-carrier',async()=>{
 fixture=await seedPaged('PAGED',input,{mediaType:'application/x-original',extra:{unknownPreserved:'yes'}});const before=await fingerprint(),at=writes.length;
 assert.deepEqual(await collect(r.store.streamArtifactBytes('PAGED',{jobId})),input);
 assert.deepEqual(await collect(r.store.streamArtifactBytes('PAGED',{offset:65535,length:2})),input.subarray(65535));
 const artifact=await r.store.getArtifact('PAGED'),body=await r.store.metaGet(fixture.row.key),listed=await r.store.listArtifacts(jobId);
 assert.deepEqual(Buffer.from(await artifact.blob.arrayBuffer()),input);assert.equal(artifact.blob.type,'application/x-original');assert.equal(artifact.byteReference,undefined);assert.equal(artifact.byteStorage,undefined);
 assert.deepEqual(Buffer.from(await body.blob.arrayBuffer()),input);assert.equal(body.unknownPreserved,'yes');assert.equal(listed.length,1);
 assert.equal(writes.length,at);assert.equal(await fingerprint(),before);return {exactFullAndRange:true,existingGetListMetaReadersReachCodec:true,optionalConversionWrites:0,compatibilityBlobMaterializationIsNotBounded:true};
});

await check('actual-same-label-page-corruption-refuses-and-valid-retry',async()=>{
 const page=fixture.pages.find(page=>page.kind==='data'),key=pageKey(page.sha256),old=r.copy(r.rows.get('meta').get(key));r.rows.get('meta').get(key).value[0]^=255;
 const before=await fingerprint(),at=writes.length,errors=[];
 for(const operation of [()=>collect(r.store.streamArtifactBytes('PAGED',{offset:0,length:1})),()=>r.store.getArtifact('PAGED'),()=>r.store.metaGet(fixture.row.key)])errors.push(await refusal(operation,'BYTE_PAGE_INVALID'));
 assert.equal(writes.length,at);assert.equal(await fingerprint(),before);r.rows.get('meta').set(key,old);assert.deepEqual(await collect(r.store.streamArtifactBytes('PAGED')),input);
 return {errors,exactStatePreserved:true,subsequentValidRead:true};
});

await check('unknown-future-and-mixed-carriers-refuse-without-repair',async()=>{
 const original=r.copy(r.rows.get('meta').get(fixture.row.key)),errors=[];
 for(const mutate of [row=>{row.byteStorage.schema='closed-loop-private-byte-carrier/999';},row=>{row.byteStorage.extra=true;},row=>{row.value.blob=new Blob([input]);},row=>{row.byteStorage.jobId='OTHER';},row=>{row.byteStorage.root.sha256='0'.repeat(64);}]){
  const altered=r.copy(original);mutate(altered);r.rows.get('meta').set(altered.key,altered);const before=await fingerprint(),at=writes.length;
  errors.push(await refusal(()=>r.store.getArtifact('PAGED')));await refusal(()=>collect(r.store.streamArtifactBytes('PAGED')));assert.equal(writes.length,at);assert.equal(await fingerprint(),before);
 }
 r.rows.get('meta').set(original.key,original);return {cases:errors.length,errors,exactOriginalRowsPreserved:true};
});

await check('ordinary-write-and-delete-refuse-paged-binding-atomically',async()=>{
 const before=await fingerprint(),errors=[];
 let writeError;try{await r.store.putArtifact({artifactId:'NEW-OCCURRENCE',jobId,blob:new Blob([input]),filename:'new.bin',mediaType:'application/new'});}catch(error){writeError=error;}
 assert.equal(await fingerprint(),before,'NO_MIXED_CARRIER_AFTER_WRITE');
 assert.equal(writeError?.code,'PRIVATE_BYTE_STORAGE_WRITE_DISABLED');errors.push({code:writeError.code,message:writeError.message});
 errors.push(await refusal(()=>r.store.deleteArtifact('PAGED',jobId),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED'));assert.equal(await fingerprint(),before);
 errors.push(await refusal(()=>r.store.metaPut(fixture.row.key,{sha256:sha(input),blob:new Blob([input])}),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED'));assert.equal(await fingerprint(),before);
 errors.push(await refusal(()=>r.store.metaPut(pageKey(fixture.pages[0].sha256),new Uint8Array([1])),'PRIVATE_BYTE_STORAGE_WRITE_DISABLED'));assert.equal(await fingerprint(),before);
 assert.deepEqual(await collect(r.store.streamArtifactBytes('PAGED')),input);return {errors,existingOccurrencesAndPhysicalRowsPreserved:true};
});

await check('raw-data-can-equal-directory-bytes-without-type-collision',async()=>{
 const directory=fixture.pages.find(page=>page.kind==='directory'),second=await seedPaged('DIRECTORY-AS-DATA',Buffer.from(directory.bytes));
 assert.equal(second.root.root.sha256,directory.sha256);assert.equal(second.root.root.level,0);
 assert.deepEqual(await collect(r.store.streamArtifactBytes('DIRECTORY-AS-DATA')),Buffer.from(directory.bytes));assert.deepEqual(await collect(r.store.streamArtifactBytes('PAGED')),input);
 return {samePhysicalPageDigest:directory.sha256,dataAndDirectoryRolesBothRead:true};
});

await check('private-range-and-cancellation-do-not-publish-custody',async()=>{
 const row=fixture.occurrence,identity={jobId,artifactId:row.artifactId,filename:row.filename,byteSize:row.byteSize,sha256:row.sha256};
 // A prior full compatibility read may have custody; same-label fault removes
 // it through the existing read owner, then a valid range must not restore it.
 const page=fixture.pages.find(page=>page.kind==='data'),key=pageKey(page.sha256),old=r.copy(r.rows.get('meta').get(key));r.rows.get('meta').get(key).value[0]^=255;await refusal(()=>r.store.getArtifact('PAGED'));r.rows.get('meta').set(key,old);
 assert.equal(r.store.artifactCustodyState(identity),'UNKNOWN');await collect(r.store.streamArtifactBytes('PAGED',{offset:1,length:1}));assert.equal(r.store.artifactCustodyState(identity),'UNKNOWN');
 const abort=new AbortController();abort.abort();const at=writes.length;await refusal(()=>collect(r.store.streamArtifactBytes('PAGED',{signal:abort.signal})),'BYTE_PAGE_ABORTED');assert.equal(writes.length,at);
 await refusal(()=>collect(r.store.streamArtifactBytes('PAGED',{offset:input.length,length:1})),'ARTIFACT_BYTE_RANGE_INVALID');return {rangeDoesNotConferCurrentCustody:true,cancelledReadNoWrites:true};
});

await check('ordinary-export-exact-legacy-bytes-and-required-bookkeeping',async()=>{
 const e=projectStoreRuntime({environment:{Date:FixtureDate}});let project=e.core.createBlankState('BYTE-EXPORT');project.job.JOB_ID=jobId;e.engine.ensureShape(project);e.engine.recalculate(project);project=await e.store.writeProject(project,{expectedProjectRevision:Number(project.revision||0)});
 await e.store.putArtifact({artifactId:'EXPORT-BODY',jobId,blob:new Blob([input]),filename:'original.bin',mediaType:'application/octet-stream'});
 const originalOccurrence=e.copy(e.rows.get('artifacts').get('EXPORT-BODY')),legacyBody=e.copy(e.rows.get('meta').get(bodyKey(sha(input))));
 const legacy=Buffer.from(await (await e.store.exportPackage(jobId)).arrayBuffer());
 const converted=await seedPaged('EXPORT-BODY',input,{owner:e});e.rows.get('artifacts').set('EXPORT-BODY',originalOccurrence);
 const beforePages=converted.pages.map(page=>[pageKey(page.sha256),sha(e.rows.get('meta').get(pageKey(page.sha256)).value)]),events=[],ownerOpen=e.runtime.openStorageTransaction;
 e.runtime.openStorageTransaction=async(names,mode)=>{const tx=await ownerOpen(names,mode),getStore=tx.objectStore;tx.objectStore=name=>{const store=getStore(name),put=store.put;store.put=row=>{events.push({name,key:row.key??row.artifactId??row.jobId});return put(row);};return store;};return tx;};
 const paged=Buffer.from(await (await e.store.exportPackage(jobId)).arrayBuffer());assert.deepEqual(paged,legacy,'ORIGINAL_BACKUP_WIRE_BYTES');
 assert.ok(events.some(event=>event.key==='lastVerifiedExport:'+jobId),'MANDATORY_EXPORT_BOOKKEEPING_RETAINED');assert.ok(!events.some(event=>String(event.key).startsWith('recovery:')||event.name==='artifacts'),'NO_OPTIONAL_BODY_CONVERSION');
 for(const [key,digest]of beforePages)assert.equal(sha(e.rows.get('meta').get(key).value),digest);
 assert.ok(e.rows.get('meta').get(converted.row.key).byteStorage);assert.ok(!Object.hasOwn(e.rows.get('meta').get(converted.row.key).value,'blob'));
 // Future/malformed carrier refuses export and leaves the last success receipt
 // exact; no normalization or hidden conversion manufactures a valid package.
 const receipt=e.copy(e.rows.get('meta').get('lastVerifiedExport:'+jobId)),body=e.rows.get('meta').get(converted.row.key);body.byteStorage.schema='unsupported/future';const eventCount=events.length;
 const error=await refusal(()=>e.store.exportPackage(jobId),'PRIVATE_BYTE_STORAGE_INVALID');assert.deepEqual(e.rows.get('meta').get('lastVerifiedExport:'+jobId),receipt);assert.equal(events.length,eventCount);
 // Quarantine transaction owners are intentionally reader-incomplete. A
 // damaged canonical row with a future carrier must remain preserved in place
 // rather than deleting it after a partial evidence capture.
 const storedProject=e.rows.get('projects').get(jobId),originalProject=e.copy(storedProject);storedProject.project.job.JOB_TITLE+=' corrupt';
 const projectRead=await refusal(()=>e.store.readProject(jobId));assert.ok(e.rows.get('projects').has(jobId));assert.equal(e.rows.get('projects').get(jobId).project.job.JOB_TITLE,storedProject.project.job.JOB_TITLE);assert.ok(![...e.rows.get('meta').keys()].some(key=>String(key).startsWith('quarantine:')));
 e.rows.get('projects').set(jobId,originalProject);e.rows.get('meta').set(legacyBody.key,legacyBody);assert.deepEqual(Buffer.from(await (await e.store.exportPackage(jobId)).arrayBuffer()),legacy);
 return {wireSha256:sha(legacy),wireBytes:legacy.length,exactBackupBytes:true,requiredExportBookkeeping:true,optionalConversionWrites:0,futureCarrierExportRefusal:error,quarantineRefusalPreservesOriginalRows:projectRead,subsequentLegacyExportExact:true};
});

const report={schema:'clrt-byte-page-store-reader-test/1',status:cases.every(row=>row.status==='PASS')?'PASS':'FAIL',elapsedMs:performance.now()-started,sourceSha256:sha(storeSource),executedStoreSha256:sha(executedStore),fault:mixedWriteFault?'mixed-write':null,codecSha256:sha(fs.readFileSync(new URL('./byte-page-codec.js',import.meta.url))),actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,cases,limitations:['Explicit Map transaction adapter; native IDB/worker lifetime not established.','Seeded new physical rows are test-only; production writers emit legacy Blobs.','Complete-Blob compatibility readers retain all chunks and are not bounded-memory claims.','Canonical commit/restore/quarantine transaction owners still refuse paged carriers; writer activation remains blocked.']};
console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
