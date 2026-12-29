// Run from the CLRT repository root. Uses only the in-memory transaction adapter.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const load=name=>import(pathToFileURL(resolve(name)));
const {projectStoreRuntime}=await load('test-project-store-runtime.mjs');
const {artifactFixtureId}=await load('test-artifact-fixtures.mjs');
const {authorizeSyntheticHandoff}=await load('test-handoff-authorization.mjs');
const {readStoreArchive}=await load('test-zip.mjs');
async function fixture(large=false){
  const r=projectStoreRuntime({storageWorker:false}),{core,store,engine,prompts,copy}=r;
  // Same production-created Unicode artifact as verify-filename-transports.
  let p=core.createBlankState('FILENAME-TRANSPORT');p.job.EXACT_USER_OBJECTIVE_VERBATIM=large?'Synthetic context '.repeat(5000):'Use the supplied Unicode text.';engine.ensureShape(p);engine.recalculate(p);
  p=await store.writeProject(p,{expectedProjectRevision:0,incrementRevision:false,createOnly:true});
  const rawFilename='re\u0301sume\u0301-中文.txt',bytes=Buffer.from('Exact file bytes: é🙂\n'),blob=new Blob([bytes],{type:'text/plain'});
  const stored=await store.putArtifact({artifactId:artifactFixtureId(engine,p,'UNICODE-ARTIFACT'),jobId:p.job.JOB_ID,filename:rawFilename,blob});
  const next=copy(p);
  engine.registerArtifactBytes(next,copy({stage:1,artifactId:stored.artifactId,filename:rawFilename,mediaType:'text/plain',byteSize:bytes.length,sha256:stored.sha256}));
  next.stages[1].authorizedFiles.push(copy({artifactId:stored.artifactId,name:rawFilename,sha256:stored.sha256,size:bytes.length}));
  p=await store.writeProject(next,{expectedProjectRevision:p.revision});
  const prepared=copy(p),prompt=prompts.reserveAndBuildPromptRecord(prepared,1,{},{}).prompt;
  p=await store.writeProject(prepared,{expectedProjectRevision:p.revision});
  // Only the synthetic recipient values change. The real engine decides and
  // persists authorization for this fixture. Nothing is transferred.
  const testActor={...r,engine:{...engine,recordHandoffAuthorization(project,input){
    return engine.recordHandoffAuthorization(project,{...input,recipient:'OpenAI Responses API',provider:'OpenAI'});
  }}};
  const allowed=await authorizeSyntheticHandoff(testActor,{project:p,prompt});
  assert.equal(allowed.review.authorization.allowed,true);
  return store.createExecutionPackage(allowed.request);
}
const pkg=await fixture(),zip=new Uint8Array(await pkg.blob.arrayBuffer());
const real=readStoreArchive(zip),m=pkg.manifest;
import {readStagePackage} from './archive.mjs';
const {manifest,files}=await readStagePackage(zip);
assert.equal(manifest.packageManifestSha256,m.packageManifestSha256);
assert.equal(files.length,real.length);
for(const entry of real){
  const returned=files.find(file=>file.path===entry.canonicalPath);
  assert.deepEqual(returned.bytes,entry.bytes);
  assert.equal(returned.mediaType,m.members.find(member=>member.canonicalPath===entry.canonicalPath)?.mediaType??'application/json');
}
console.log('Current CLRT handoff accepted with all',files.length,'files');
const largePkg=await fixture(true);
const large=await readStagePackage(new Uint8Array(await largePkg.blob.arrayBuffer()));
assert.ok(large.files.some(file=>file.path==='context.json'));
assert.equal(large.files.length,4);

// Rebuild intentionally invalid documents with the original archive writer.
// Every mutation below the ZIP layer has fresh CRCs, and where appropriate
// the real CLRT canonical digest. A parse failure alone cannot pass controls.
const source=readFileSync('project-store.js','utf8');
const writer=projectStoreRuntime({storageWorker:false,sourceOverrides:{
  'project-store.js':source.replace('async function handoffArchive(members,crc32ByBlob){',
    'globalThis.writeFixtureZip=handoffArchive;async function handoffArchive(members,crc32ByBlob){')
}});
const canonical=value=>writer.runtime.closedLoopHash.stableStringify(writer.copy(value));
const digest=value=>writer.runtime.closedLoopHash.sha256Value(writer.copy(value));
async function repack({change=()=>{},rewrite=()=>{},edit=text=>text,rehash=true}={}){
  const doc=structuredClone(manifest);
  change(doc);
  if(rehash){
    delete doc.packageManifestSha256;
    doc.packageManifestSha256=digest(doc);
  }
  const rows=real.map(({canonicalPath,bytes})=>({canonicalPath,blob:new Blob([
    canonicalPath==='manifest.json'?edit(canonical(doc)+'\n'):bytes
  ])}));
  rewrite(rows);
  const blob=await writer.runtime.writeFixtureZip(rows);
  return new Uint8Array(await blob.arrayBuffer());
}
assert.deepEqual(await repack(),zip);
const rejected=[];
async function reject(name,value){
  const bytes=await value;
  await assert.rejects(readStagePackage(bytes),error=>error.code==='INVALID_STAGE_PACKAGE',name);
  rejected.push(name);
}
for(const [name,change] of [
  ['recipient',doc=>doc.handoff.recipient='Other'],
  ['provider',doc=>doc.handoff.provider='Other'],
  ['missing disclosure',doc=>doc.handoff.disclosureAuthorizationIds=[]],
  ['disallowed',doc=>doc.handoff.allowed=false],
  ['prior schema',doc=>doc.schema='closed-loop-project/2'],
  ['missing listed path',doc=>doc.members.pop()],
  ['repeated listed path',doc=>doc.members[1]=doc.members[0]],
  ['omitted send file',doc=>doc.handoff.filesToSend.pop()],
  ['omitted artifact',doc=>doc.artifacts.pop()],
  ['wrong size',doc=>doc.members[0].byteSize++],
  ['unbound scope',doc=>doc.scope.projectRevision++],
  ['wrong contract',doc=>doc.responseContract={wrong:true}],
  ['wrong slot',doc=>doc.attachmentSlots=[]],
  ['substituted prompt',doc=>doc.promptIdentity.bodySha256='0'.repeat(64)],
  ['forbidden classification',doc=>{doc.members[0].disclosureClassification=doc.artifacts[0].disclosureClassification=doc.handoff.filesToSend.find(f=>f.artifactId===doc.artifacts[0].artifactId).disclosureClassification='CREDENTIAL_SECRET';}]
])await reject(name,repack({change}));
await reject('manifest digest',repack({change:doc=>doc.packageManifestSha256='0'.repeat(64),rehash:false}));
await reject('noncanonical duplicate keys',repack({edit:text=>'{"jobId":"DUPLICATE",'+text.slice(1)}));
await reject('extra embedded file',repack({rewrite:rows=>rows.push({canonicalPath:'extra.txt',blob:new Blob(['unlisted'])})}));
await reject('removed embedded file',repack({rewrite:rows=>rows.shift()}));
await reject('wrong digest with recomputed CRC',repack({rewrite:rows=>{rows[0].blob=new Blob([new Uint8Array(rows[0].blob.size)]);}}));
const dir=new DataView(zip.buffer).getUint32(zip.length-6,true);
for(const [name,offset] of [
  ['compression',8],['flags',6],['local extras',28],['bad CRC',14],
  ['central size',dir+20],['central flags',dir+8],['central name',dir+46],['central offset',dir+42],
  ['comment',zip.length-2],['split disk',zip.length-18],['bad file count',zip.length-12],
  ['traversal',30],['malformed UTF-8',31]
]){
  const bad=zip.slice();
  if(name==='traversal'||name==='malformed UTF-8')bad[dir+46+(offset-30)]=bad[offset]=name==='traversal'?47:255;
  else bad[offset]^=1;
  await reject(name,bad);
}
await reject('over limit',new Uint8Array(8*1024*1024+1));
await reject('truncated',zip.subarray(0,-1));
await reject('trailing content',new Uint8Array([...zip,0]));
const buffered=new Uint8Array(zip.length+3);buffered.set(zip,2);
const pending=readStagePackage(buffered.subarray(2,-1));buffered.fill(1);
assert.equal((await pending).manifest.packageManifestSha256,manifest.packageManifestSha256);
console.log(JSON.stringify({result:'PASS',negativeControls:rejected.length,externalTransfer:false,contextRoundTrip:true,callerMutationIsolation:true}));

export {zip,largePkg};
