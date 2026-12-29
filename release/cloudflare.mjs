// Repository release tooling only. Upload the sealed site's exact assets, no Worker code.
// https://developers.cloudflare.com/workers/static-assets/direct-upload/
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const repository = 'sjonesjones917/closed-loop-tracker';
const worker = 'closed-loop-tracker';
const subdomain = 'sjones-jones917';
const host = worker+'.'+subdomain+'.workers.dev';
const basePath = '/closed-loop-tracker/';
export const pageURL = 'https://'+host+basePath;
const manifestName = 'closed-loop-deployment-manifest.json';
const compatibility = '2026-11-01';
const redirects = basePath+' '+basePath+'index.html 200\n'+basePath.slice(0,-1)+' '+basePath+' 302\n/ '+basePath+' 302\n';
const sha = data => createHash('sha256').update(data).digest('hex');
const stopUnless = (ok,reason) => {if (!ok) throw new Error('CLRT release: '+reason);};
const validID = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const json = data => ({body:JSON.stringify(data),headers:{'content-type':'application/json'}});
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();

export function requireMain(env) {
  stopUnless(env.GITHUB_REPOSITORY===repository && env.GITHUB_EVENT_NAME==='push' &&
    env.GITHUB_REF==='refs/heads/main' && /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) &&
    /^[1-9]\d*$/.test(env.GITHUB_RUN_ID) && /^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT),
    'only this repository’s main push may deploy');
}

export function checkSeal(receipt,manifest,env,tree,workflowDigest) {
  requireMain(env);
  stopUnless(receipt.schema==='closed-loop-verified-site/1' && receipt.repository===repository &&
    receipt.event==='push' && receipt.headSha===env.GITHUB_SHA && receipt.sourceCommit===env.GITHUB_SHA &&
    receipt.sourceTree===tree && receipt.runId===env.GITHUB_RUN_ID && receipt.runAttempt===Number(env.GITHUB_RUN_ATTEMPT) &&
    receipt.workflowFileSha256===workflowDigest && receipt.workflowFileSha256===manifest.workflowFileSha256 &&
    receipt.manifestDigest===manifest.manifestDigest.digest && receipt.buildIdentity===manifest.buildIdentity &&
    receipt.executedEvidence?.sourceCommit===env.GITHUB_SHA && receipt.executedEvidence?.receiptCount>0,
    'site was not sealed for this exact source, workflow, run and attempt');
}

// This runs without Cloudflare credentials. Reproduce the artifact against the checkout,
// but only upload bytes read from the test job's sealed artifact.
async function prepare(env,directory) {
  requireMain(env);
  stopUnless(git('rev-parse','HEAD')===env.GITHUB_SHA,'wrong checkout');
  const receipt=JSON.parse(fs.readFileSync(path.join(directory,'../receipt.json'),'utf8'));
  const {verifyPreparedSite,executedProofFileHashes}=await import('../verified-site.mjs');
  const {isDeepStrictEqual}=await import('node:util');
  const {sha:evidenceSha}=await import('../verification-evidence.mjs');
  fs.copyFileSync(path.join(directory,'TEST_PROJECT.json'),'TEST_PROJECT.json');
  const manifest=await verifyPreparedSite({cwd:process.cwd(),directory,context:{commit:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID}});
  checkSeal(receipt,manifest,env,git('rev-parse','HEAD^{tree}'),sha(fs.readFileSync('.github/workflows/pages.yml')));
  const proofFiles=executedProofFileHashes(path.join(directory,'../proofs'));
  stopUnless(Object.keys(proofFiles).length && isDeepStrictEqual(proofFiles,receipt.executedEvidence.proofFiles) &&
    evidenceSha(proofFiles)===receipt.executedEvidence.proofBundleSha256,
    'execution proof files differ from their sealed inventory');
  const response=await fetch('https://api.github.com/repos/'+repository+'/git/ref/heads/main',{
    headers:{Authorization:'Bearer '+env.GH_TOKEN,Accept:'application/vnd.github+json'},
    redirect:'error',signal:AbortSignal.timeout(30000)
  });
  stopUnless(response.ok && (await response.json()).object?.sha===env.GITHUB_SHA,'not the current main tip');
  fs.appendFileSync(env.GITHUB_OUTPUT,'manifest_sha256='+sha(fs.readFileSync(path.join(directory,manifestName)))+'\n');
}

// Take an immutable in-memory snapshot before the first upload request. Never walk
// an arbitrary project directory, follow links, execute artifacts or upload proofs.
export function readAssets(directory,env) {
  requireMain(env);
  stopUnless(fs.lstatSync(directory).isDirectory(),'site directory required');
  const read=name=>{
    const file=path.join(directory,name);
    stopUnless(fs.lstatSync(file).isFile(),'expected a regular file');
    return fs.readFileSync(file);
  };
  const bytes=read(manifestName);
  stopUnless(sha(bytes)===env.CLRT_MANIFEST_SHA256,'manifest changed after preflight');
  const m=JSON.parse(bytes);
  stopUnless(m.schema==='closed-loop-deployment-manifest/1' && m.canonicalOrigin==='https://'+host &&
    m.canonicalHost===host && m.canonicalBasePath===basePath && m.deploymentEnvironment==='cloudflare-workers-static-assets' &&
    m.noCrossOriginRedirect===true && m.permittedRuntimeOrigin==='SAME_ORIGIN_ONLY' &&
    m.sourceCommit===env.GITHUB_SHA && m.workflowRunIdentity===env.GITHUB_RUN_ID &&
    /^[0-9a-f]{64}$/.test(m.manifestDigest?.digest) && /^build-sha256-[a-f0-9]{64}$/.test(m.buildIdentity),
    'incorrect deployment identity');
  const inventory={}, files=new Map();
  function add(name,data,type) {
    const key=basePath+name;
    stopUnless(/^(?:[a-zA-Z0-9_-]+\.(?:js|html|json)|\.nojekyll)$/.test(name) && !Object.hasOwn(inventory,key),'unexpected asset name');
    // The API accepts 32 hex characters for storage IDs. Full SHA-256 remains
    // authoritative for local and served bytes. MIME types are part of identity.
    const hash=createHash('sha256').update(type+'\0').update(data).digest('hex').slice(0,32);
    const prior=files.get(hash);
    stopUnless(!prior || (prior.type===type && prior.data.equals(data)),'ambiguous upload identifier');
    inventory[key]={hash,size:data.length};
    files.set(hash,{data,type});
  }
  add(manifestName,bytes,'application/json');
  for (const entry of m.runtimeResources) {
    stopUnless(path.basename(entry.path)===entry.path && !entry.path.includes('\\'),'invalid asset path');
    const data=read(entry.path);
    stopUnless(entry.buildIdentity===m.buildIdentity && entry.hashAlgorithm==='SHA-256' &&
      entry.byteSize===data.length && entry.digest===sha(data),'asset differs from verified bytes: '+entry.path);
    add(entry.path,data,entry.mediaType);
  }
  stopUnless(inventory[basePath+'index.html'] && fs.readdirSync(directory).length===Object.keys(inventory).length,'unexpected file set');
  return {inventory,files,manifest:m};
}

export async function publish(assets,env,request=fetch) {
  requireMain(env);
  const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=env;
  stopUnless(/^[0-9a-f]{32}$/.test(account) && token && !/\s/.test(token),'Cloudflare environment unavailable');
  const api='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers';
  const script='/scripts/'+worker;
  const call=async (suffix,options={},auth=token)=>{
    const response=await request(api+suffix,{...options,redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{...options.headers,Authorization:'Bearer '+auth}});
    stopUnless(response.ok,'Cloudflare request failed, status '+response.status);
    const result=await response.json();
    stopUnless(result.success===true && result.result && !result.errors?.length,'Cloudflare rejected the request');
    return result.result;
  };
  const active=async()=>{
    const current=(await call(script+'/deployments')).deployments?.[0];
    stopUnless(validID(current?.id) && current.versions?.length===1 && current.versions[0].percentage===100 &&
      validID(current.versions[0].version_id),'expected one active deployment');
    return current;
  };
  async function checkVersion(id){
    const version=await call(script+'/versions/'+id);
    const runtime=version.resources?.script_runtime, config=runtime?.assets;
    stopUnless(version.id===id && runtime?.compatibility_date===compatibility && !runtime.compatibility_flags?.length &&
      version.resources.bindings?.length===0 && !version.resources.script?.handlers?.length &&
      config?.html_handling==='none' && config.not_found_handling==='none' &&
      config.base_path==='/' && config.raw_redirects===redirects && !config.raw_headers &&
      config.raw_run_worker_first===false && config.serve_directly===true,'unexpected Worker or routing configuration');
  }
  stopUnless((await call('/subdomain')).subdomain===subdomain && (await call(script+'/subdomain')).enabled===true,
    'wrong account subdomain or disabled Worker');
  const before=await active();
  await checkVersion(before.versions[0].version_id);

  const session=await call(script+'/assets-upload-session',{method:'POST',...json({manifest:assets.inventory})});
  const isToken=t=>typeof t==='string' && t.length>0 && !/\s/.test(t);
  stopUnless(isToken(session.jwt) && Array.isArray(session.buckets),'missing upload session');
  const seen=new Set();
  let completion=session.buckets.length===0 ? session.jwt : null;
  for (const bucket of session.buckets) {
    stopUnless(!completion && Array.isArray(bucket) && bucket.length,'invalid bucket sequence');
    const form=new FormData();
    for(const hash of bucket){
      const file=assets.files.get(hash);
      stopUnless(file && !seen.has(hash),'unexpected upload bucket member');
      seen.add(hash);
      form.append(hash,new Blob([file.data.toString('base64')],{type:file.type}),hash);
    }
    const result=await call('/assets/upload?base64=true',{method:'POST',body:form},session.jwt);
    completion=result.jwt;
  }
  stopUnless(isToken(completion),'asset upload was not completed');
  // Create an undeployed, assets-only version. Never update routes or account settings.
  const body=new FormData();
  body.append('metadata',JSON.stringify({compatibility_date:compatibility,assets:{jwt:completion,
    config:{html_handling:'none',not_found_handling:'none',run_worker_first:false,_redirects:redirects}}}));
  const version=await call(script+'/versions',{method:'POST',body});
  stopUnless(validID(version.id),'invalid staged version');
  await checkVersion(version.id);
  stopUnless((await active()).id===before.id,'active deployment changed during upload');
  const result=await call(script+'/deployments',{method:'POST',...json({strategy:'percentage',
    versions:[{version_id:version.id,percentage:100}],annotations:{'workers/message':'CLRT '+env.GITHUB_SHA+' run '+env.GITHUB_RUN_ID}})});
  const after=await active();
  stopUnless(result.id===after.id && after.versions[0].version_id===version.id,'deployment not confirmed');
  return {page_url:pageURL,version_id:version.id,deployment_id:after.id,previous_version_id:before.versions[0].version_id,
    manifest_digest:assets.manifest.manifestDigest.digest};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const directory=path.resolve('_verified-site/site'), env=process.env;
  if (process.argv[2]==='prepare') await prepare(env,directory);
  else if (process.argv[2]==='deploy') {
    const published=await publish(readAssets(directory,env),env);
    fs.appendFileSync(env.GITHUB_OUTPUT,Object.entries(published).map(([k,v])=>k+'='+v+'\n').join(''));
    console.log(JSON.stringify(published));
  } else throw new Error('Expected prepare or deploy');
}
