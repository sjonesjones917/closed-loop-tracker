import {checkedVerifier} from './verify-conformance-regressions.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verifyDeploymentContractIdentities} from './test-deployment-contract-identities.mjs';
import {validateSite} from './verified-site.mjs';
import * as mobileAcceptanceTarget from './generate-mobile-acceptance-target.mjs';
import * as mobileAcceptanceSubmission from './evaluate-mobile-acceptance-submission.mjs';
import * as mobileAcceptanceEvidence from './verify-mobile-acceptance-evidence.mjs';

await import('./verify-specification-governance.mjs');
await import('./verify-build-stage-ledger.mjs');
await import('./hash.js');
const hashAuthority=globalThis.closedLoopHash;
if(!hashAuthority||hashAuthority.canonicalizationVersion!=='closed-loop-canonical-json/1'||typeof hashAuthority.stableStringify!=='function'||typeof hashAuthority.sha256Value!=='function')throw new Error('Shared canonical hash authority is unavailable to deployment verification.');
const canonical=value=>hashAuthority.stableStringify(value);

const root=process.cwd();
const first=path.join(root,'.verify-deployment-a');
const second=path.join(root,'.verify-deployment-b');
const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const build=async out=>(await checkedVerifier(process.execPath,['build-static-site.mjs','--out',out,'--source-commit','TEST-COMMIT','--workflow-run','TEST-RUN'],{stdio:'pipe'}));
const runtimeScriptSources=html=>[...html.matchAll(/<script\s+defer\s+src="([^"]+)"\s*><\/script>/g)].map(match=>match[1]);
function verifyRuntimeUrlBindings(html,manifest){
  const sources=runtimeScriptSources(html);
  if(sources.length!==16)throw new Error(`Expected sixteen runtime scripts; found ${sources.length}.`);
  for(const source of sources){const query=source.split('?')[1]||'',params=new URLSearchParams(query);if(params.get('v')!==manifest.buildIdentity)throw new Error(`Runtime script ${source} is not bound to the deployment build identity.`);}
  for(const owner of ['test-runtime.js','project-store.js']){
    const source=sources.find(source=>source.split('?')[0]===owner);
    if(!source)throw new Error(owner+' is absent from the runtime graph.');
    if(new URLSearchParams(source.split('?')[1]||'').get('workerSha256')!==manifest.testWorkerSha256)throw new Error(owner+' URL does not bind the exact deployed test-worker.js SHA-256.');
  }
  return true;
}
try{
  const buildSource=fs.readFileSync(path.join(root,'build-static-site.mjs'),'utf8');
  if(!buildSource.includes("await import('./hash.js')"))throw new Error('Deployment build does not load the shared hash.js authority.');
  if(!buildSource.includes("hashAuthority.canonicalizationVersion"))throw new Error('Deployment build does not bind canonicalization to the shared hash.js identity.');
  if(!buildSource.includes('hashAuthority.sha256Value(manifestWithoutDigest)'))throw new Error('Deployment manifest digest is not produced by the shared hash.js authority.');
  if(/const\s+assertUnicodeScalars\s*=|const\s+compareUnicodeScalarSequence\s*=|const\s+canonical\s*=\s*value\s*=>\s*\{/.test(buildSource))throw new Error('Deployment build contains a parallel canonical JSON implementation instead of using hash.js.');

  const bmp='\uE000',astral='\u{10000}';
  if(canonical({[bmp]:1,[astral]:2})!==`{"${bmp}":1,"${astral}":2}`)throw new Error('Shared deployment-manifest canonicalizer does not order object keys by unsigned Unicode scalar sequence.');
  if(canonical({'2':'two','10':'ten',a:'aye'})!=='{"10":"ten","2":"two","a":"aye"}')throw new Error('Shared deployment-manifest canonicalizer allows JavaScript integer-like key enumeration to override canonical scalar ordering.');
  let rejectedSurrogate=false;try{canonical({'\uD800':1});}catch{rejectedSurrogate=true;}if(!rejectedSurrogate)throw new Error('Shared deployment-manifest canonicalizer accepted an unpaired surrogate key.');
  (await build(first));(await build(second));
  const manifestBytesA=fs.readFileSync(path.join(first,'closed-loop-deployment-manifest.json'));
  const manifestBytesB=fs.readFileSync(path.join(second,'closed-loop-deployment-manifest.json'));
  if(!manifestBytesA.equals(manifestBytesB))throw new Error('Two clean builds did not produce the same deployment manifest.');
  const manifest=JSON.parse(manifestBytesA);
  // A later run of the same commit may restate only the workflow run identity.
  // Physical acceptance joins the manifest deployed by one run to the site
  // verified by a later run through exactly this property.
  const otherRun=path.join(root,'.verify-deployment-other-run'),otherRunIdentity='987654321';
  try{
    (await checkedVerifier(process.execPath,['build-static-site.mjs','--out',otherRun,'--source-commit','TEST-COMMIT','--workflow-run',otherRunIdentity],{stdio:'pipe'}));
    const other=JSON.parse(fs.readFileSync(path.join(otherRun,'closed-loop-deployment-manifest.json'))),otherUnsigned={...other},restated={...manifest,workflowRunIdentity:otherRunIdentity};delete otherUnsigned.manifestDigest;delete restated.manifestDigest;
    if(manifest.workflowRunIdentity!=='TEST-RUN'||other.workflowRunIdentity!==otherRunIdentity||canonical(otherUnsigned)!==canonical(restated))throw new Error('A different workflow run changed deployment manifest members other than its run identity.');
    if(canonical(other.manifestDigest??null)!==canonical({hashAlgorithm:'SHA-256',digest:hashAuthority.sha256Value(restated)})||other.manifestDigest.digest===manifest.manifestDigest?.digest)throw new Error('Deployment manifest digest does not bind exactly the workflow run identity across runs.');
    for(const resource of manifest.runtimeResources)if(!fs.readFileSync(path.join(otherRun,resource.path)).equals(fs.readFileSync(path.join(first,resource.path))))throw new Error(`A different workflow run changed deployed runtime bytes: ${resource.path}`);
  }finally{fs.rmSync(otherRun,{recursive:true,force:true});}
  const registryIdentityRegression=await verifyDeploymentContractIdentities(first);
  if(manifest.schema!=='closed-loop-deployment-manifest/1')throw new Error('Wrong deployment manifest schema.');
  if(manifest.canonicalOrigin!=='https://closed-loop-tracker.sjones-jones917.workers.dev')throw new Error('Deployment manifest canonical origin is wrong.');
  if(manifest.canonicalHost!=='closed-loop-tracker.sjones-jones917.workers.dev')throw new Error('Deployment manifest canonical host is wrong.');
  if(manifest.canonicalBasePath!=='/closed-loop-tracker/')throw new Error('Deployment manifest canonical base path is wrong.');
  if(manifest.deploymentEnvironment!=='cloudflare-workers-static-assets')throw new Error('Deployment environment identity is wrong.');
  // The owner's dated decision of 2026-11-23 that moved the canonical deployment
  // identity binds these values. The record must keep its pinned bytes, the
  // owner's words as a line of their own, and every identity value it governs.
  const OWNER_PUBLISHING_AMENDMENT={amendmentId:'OWNER-PUBLISHING-20261123-1',recordPath:'specification/owner-publishing-amendment-20261123.txt',recordSha256:'e062c78dc551e75c8014dbeb9a087aadc96e208a59eb4769272e8a235e357bf7'};
  const OWNER_PUBLISHING_WORDS='"I give you the ok. As long as you tell me regularly what I\'ve spent on ubicloud. Use cloudflare for publishing."';
  const verifyOwnerPublishingAmendment=(bytes,identity)=>{
    const text=bytes.toString('utf8');
    if(!text.split('\n').includes(OWNER_PUBLISHING_WORDS))throw new Error('Owner publishing amendment record does not carry the owner\'s words as a line of their own.');
    for(const field of ['canonicalOrigin','canonicalHost','canonicalBasePath','deploymentEnvironment'])if(typeof identity[field]!=='string'||!identity[field]||!text.includes(identity[field]))throw new Error(`Owner publishing amendment record does not state the deployment manifest ${field}.`);
    if(sha256(bytes)!==OWNER_PUBLISHING_AMENDMENT.recordSha256)throw new Error('Owner publishing amendment record digest differs from its pinned SHA-256.');
    return true;
  };
  const ownerPublishingRecord=fs.readFileSync(path.join(root,OWNER_PUBLISHING_AMENDMENT.recordPath));
  verifyOwnerPublishingAmendment(ownerPublishingRecord,manifest);
  {
    const changedCharacter=Buffer.from(ownerPublishingRecord);changedCharacter[0]^=0x20;
    const withoutWords=Buffer.from(ownerPublishingRecord.toString('utf8').replace(OWNER_PUBLISHING_WORDS+'\n',''),'utf8');
    const withoutOrigin=Buffer.from(ownerPublishingRecord.toString('utf8').split(manifest.canonicalOrigin).join(''),'utf8');
    let changedCharacterDetected=false,missingWordsDetected=false,missingOriginDetected=false;
    try{verifyOwnerPublishingAmendment(changedCharacter,manifest);}catch(error){changedCharacterDetected=/amendment record digest differs/.test(String(error.message));}
    try{verifyOwnerPublishingAmendment(withoutWords,manifest);}catch(error){missingWordsDetected=/carry the owner's words/.test(String(error.message));}
    try{verifyOwnerPublishingAmendment(withoutOrigin,manifest);}catch(error){missingOriginDetected=/state the deployment manifest canonicalOrigin/.test(String(error.message));}
    if(!changedCharacterDetected||!missingWordsDetected||!missingOriginDetected)throw new Error('Mutation proof failed: a changed, wordless or origin-less owner publishing amendment record was not detected.');
  }
  // The former GitHub Pages deployment identity must be refused by the
  // verified-site consumer even when its manifest digest is self-consistent.
  const oldIdentitySite=path.join(root,'.verify-deployment-old-identity');
  try{
    fs.cpSync(first,oldIdentitySite,{recursive:true});
    validateSite(oldIdentitySite);
    const oldIdentity={...manifest,canonicalOrigin:'https://sjonesjones917.github.io',canonicalHost:'sjonesjones917.github.io',deploymentEnvironment:'github-pages'};delete oldIdentity.manifestDigest;
    oldIdentity.manifestDigest={hashAlgorithm:'SHA-256',digest:hashAuthority.sha256Value(oldIdentity)};
    fs.writeFileSync(path.join(oldIdentitySite,'closed-loop-deployment-manifest.json'),JSON.stringify(oldIdentity,null,2)+'\n');
    let oldIdentityRefused=false;try{validateSite(oldIdentitySite);}catch(error){oldIdentityRefused=error.message==='Wrong deployment origin or environment.';}
    if(!oldIdentityRefused)throw new Error('The former GitHub Pages deployment identity was not refused with "Wrong deployment origin or environment.".');
  }finally{fs.rmSync(oldIdentitySite,{recursive:true,force:true});}
  // Every module that makes, evaluates or validates a mobile acceptance target
  // must name the deployment manifest's origin and base path.
  for(const [owner,module] of [['generate-mobile-acceptance-target.mjs',mobileAcceptanceTarget],['evaluate-mobile-acceptance-submission.mjs',mobileAcceptanceSubmission],['verify-mobile-acceptance-evidence.mjs',mobileAcceptanceEvidence]]){
    if(module.MOBILE_ACCEPTANCE_ORIGIN!==manifest.canonicalOrigin||module.MOBILE_ACCEPTANCE_BASE_PATH!==manifest.canonicalBasePath)throw new Error(`Mobile acceptance origin or base path in ${owner} differs from the deployment manifest.`);
  }
  if(manifest.noCrossOriginRedirect!==true||manifest.permittedRuntimeOrigin!=='SAME_ORIGIN_ONLY')throw new Error('Deployment origin/redirect policy is not closed.');
  if(manifest.workflowIdentity!=='mobile-closed-loop/30')throw new Error('Deployment manifest workflow identity is wrong.');
  if(manifest.projectSchema!=='closed-loop-project/3'||manifest.responseSchema!=='closed-loop-stage-response/3')throw new Error('Deployment manifest runtime schema identity is wrong.');
  if(manifest.testIrSchema!=='closed-loop-test-spec/1'||manifest.verificationPackageSchema!=='closed-loop-verification-package/1')throw new Error('Deployment manifest verification contract identity is wrong.');
  if(manifest.contractProfileId!=='closed-loop-completion-profile/1')throw new Error('Deployment manifest contract profile is missing or wrong.');
  if(manifest.testWorkerProtocolVersion!=='closed-loop-test-worker-protocol/1')throw new Error('Deployment manifest worker protocol identity is missing or wrong.');
  const verifyUnicodeContract=candidate=>{
    if(canonical(candidate.unicodeDataContract)!==canonical(hashAuthority.assertPinnedUnicodeHost()))throw new Error('Deployment Unicode data identity does not match its runtime.');
    for(const file of candidate.unicodeDataContract.dataFiles)if(sha256(fs.readFileSync(path.join('unicode-data/15.1.0',file.path)))!==file.sha256)throw new Error('Deployment Unicode source digest differs from the pinned bytes.');
  };
  verifyUnicodeContract(manifest);
  const alteredUnicode=structuredClone(manifest);alteredUnicode.unicodeDataContract.tableSha256='0'.repeat(64);let unicodeMismatchDetected=false;try{verifyUnicodeContract(alteredUnicode);}catch(error){unicodeMismatchDetected=/Unicode data identity/.test(error.message);}if(!unicodeMismatchDetected)throw new Error('A changed Unicode table identity was accepted.');
  const withoutDigest={...manifest};delete withoutDigest.manifestDigest;
  if(manifest.manifestDigest?.hashAlgorithm!=='SHA-256'||manifest.manifestDigest?.digest!==hashAuthority.sha256Value(withoutDigest))throw new Error('Deployment manifest digest mismatch.');
  if(!Array.isArray(manifest.runtimeResources)||manifest.runtimeResources.length!==20)throw new Error('Deployment resource closure is incomplete.');
  const paths=new Set();
  for(const resource of manifest.runtimeResources){
    if(paths.has(resource.path))throw new Error(`Duplicate deployment path: ${resource.path}`);paths.add(resource.path);
    const bytes=fs.readFileSync(path.join(first,resource.path));
    if(resource.byteSize!==bytes.length||resource.hashAlgorithm!=='SHA-256'||resource.digest!==sha256(bytes))throw new Error(`Deployment digest mismatch: ${resource.path}`);
    if(resource.buildIdentity!==manifest.buildIdentity)throw new Error(`Mixed build identity: ${resource.path}`);
  }
  for(const prohibited of ['specification/closed-loop-reliability-controlling-implementation-specification.txt','specification/closed-loop-specification-manifest.json','specification/closed-loop-normative-requirements.json','generate-specification-governance.mjs','verify-specification-governance.mjs']){
    if(paths.has(prohibited)||fs.existsSync(path.join(first,prohibited)))throw new Error(`Repository-only governance content leaked into deployed runtime: ${prohibited}`);
  }
  const workerResource=manifest.runtimeResources.find(resource=>resource.path==='test-worker.js');
  if(!workerResource||manifest.testWorkerSha256!==workerResource.digest)throw new Error('Deployment manifest does not bind testWorkerSha256 to the exact deployed worker bytes.');
  const workerSource=fs.readFileSync(path.join(first,'test-worker.js'),'utf8');
  if(!workerSource.includes("const WORKER_PROTOCOL_VERSION='closed-loop-test-worker-protocol/1'"))throw new Error('Worker source is not bound to the declared worker protocol.');
  if(!workerSource.includes('workerProtocolVersion:WORKER_PROTOCOL_VERSION'))throw new Error('Worker success/failure results do not expose the worker protocol identity.');
  if(!workerSource.includes('testWorkerSha256:EXPECTED_WORKER_SHA256'))throw new Error('Worker results do not carry the manifest-bound worker-byte identity.');
  if(workerSource.includes('message.metadata?.testWorkerSha256'))throw new Error('Worker byte identity must not come from the execution caller.');
  if(!workerSource.includes('WORKER_DIGEST_IDENTITY_MISSING'))throw new Error('Deployed worker does not fail closed when its manifest-bound digest is missing.');
  if(!workerSource.includes('runtimeBuildIdentity:WORKER_BUILD_ID'))throw new Error('Worker results do not bind the runtime build identity to the exact worker URL build identity.');
  if(workerSource.includes('runtimeBuildIdentity:result.runtimeBuildIdentity||WORKER_BUILD_ID'))throw new Error('Worker results may not prefer an unmanifested runtime sentinel over the authoritative worker build identity.');
  if(!workerSource.includes('RUNTIME_BUILD_IDENTITY_MISMATCH'))throw new Error('Worker does not fail closed when a meaningful runtime build identity disagrees with the worker build identity.');
  const workerHashIndex=workerSource.indexOf('`hash.js${query}`');
  const workerRuntimeIndex=workerSource.indexOf('`test-runtime.js${query}`');
  if(workerHashIndex<0||workerRuntimeIndex<0||workerHashIndex>workerRuntimeIndex)throw new Error('Test IR worker must load hash.js before test-runtime.js so the shared canonical hash authority exists in the worker global.');
  const html=fs.readFileSync(path.join(first,'index.html'),'utf8');
  verifyRuntimeUrlBindings(html,manifest);
  if(!html.includes(`<meta name="closed-loop-build-identity" content="${manifest.buildIdentity}">`))throw new Error('Executed build identity meta is missing.');
  let missingWorkerDigestDetected=true,changedWorkerDigestDetected=true;const workerDigestBindings=[];
  const changedDigest=manifest.testWorkerSha256[0]==='0'?`1${manifest.testWorkerSha256.slice(1)}`:`0${manifest.testWorkerSha256.slice(1)}`;
  for(const owner of ['test-runtime.js','project-store.js']){
    const target=`${owner}?v=${manifest.buildIdentity}&workerSha256=${manifest.testWorkerSha256}`;
    let missingDetected=false,changedDetected=false;
    try{verifyRuntimeUrlBindings(html.replace(target,`${owner}?v=${manifest.buildIdentity}`),manifest);}catch(error){missingDetected=/worker.*SHA-256/i.test(String(error.message));}
    try{verifyRuntimeUrlBindings(html.replace(target,`${owner}?v=${manifest.buildIdentity}&workerSha256=${changedDigest}`),manifest);}catch(error){changedDetected=/worker.*SHA-256/i.test(String(error.message));}
    if(!missingDetected||!changedDetected)throw new Error('Mutation proof failed: missing/changed worker digest was not detected for '+owner);
    workerDigestBindings.push({owner,missingDetected,changedDetected});missingWorkerDigestDetected&&=missingDetected;changedWorkerDigestDetected&&=changedDetected;
  }
  const active=manifest.runtimeResources.filter(item=>/\.(?:html|js)$/.test(item.path)).map(item=>fs.readFileSync(path.join(first,item.path),'utf8')).join('\n');
  if(/serviceWorker\s*\.\s*register|navigator\s*\.\s*serviceWorker/.test(active))throw new Error('An unmanifested controlling service worker is present.');
  if(!fs.readFileSync(path.join(first,'test-runtime.js'),'utf8').includes("url.search=new URL(source).search"))throw new Error('Worker does not inherit the runtime build and worker-byte identity.');
  console.log(JSON.stringify({deploymentManifest:'PASS',registryIdentityRegression,schema:manifest.schema,canonicalOrigin:manifest.canonicalOrigin,canonicalBasePath:manifest.canonicalBasePath,contractProfileId:manifest.contractProfileId,testWorkerProtocolVersion:manifest.testWorkerProtocolVersion,testWorkerSha256:manifest.testWorkerSha256,resources:manifest.runtimeResources.length,buildIdentity:manifest.buildIdentity,manifestDigest:manifest.manifestDigest.digest,reproducible:true,sharedCanonicalHashAuthority:true,canonicalUnicodeScalarOrdering:true,integerLikeKeyOrdering:true,unpairedSurrogateRejected:true,workerCanonicalHashDependency:true,workerResultBuildIdentityBound:true,workerResultByteIdentityBound:true,missingWorkerDigestMutationDetected:true,changedWorkerDigestMutationDetected:true,workerDigestBindings,noControllingServiceWorker:true,repositoryGovernanceExcludedFromRuntime:true},null,2));
}finally{
  fs.rmSync(first,{recursive:true,force:true});fs.rmSync(second,{recursive:true,force:true});
}
