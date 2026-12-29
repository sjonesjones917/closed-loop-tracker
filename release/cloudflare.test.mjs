// Offline integration tests. No process credentials or live HTTP clients are used.
import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {manifestName,validateSite} from '../verified-site.mjs';
import {pageURL,checkSeal,requireMain,readAssets,publish} from './cloudflare.mjs';
import {verifyBytes} from './live.mjs';

const directory=fs.mkdtempSync(path.join(process.cwd(),'.release-check-'));
const site=path.join(directory,'site'), prior=path.join(directory,'prior');
const sha=data=>createHash('sha256').update(data).digest('hex');
const file=(root,name)=>fs.readFileSync(path.join(root,name));
const env={GITHUB_REPOSITORY:'sjonesjones917/closed-loop-tracker',GITHUB_EVENT_NAME:'push',
  GITHUB_REF:'refs/heads/main',GITHUB_SHA:'3'.repeat(40),GITHUB_RUN_ID:'1212',GITHUB_RUN_ATTEMPT:'2',
  CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32),CLOUDFLARE_API_TOKEN:randomUUID(),VERIFIED_SITE_DIR:site};
let manifest,original,assets;
before(()=>{
  for(const [out,run] of [[site,env.GITHUB_RUN_ID],[prior,'1188']]){
    execFileSync(process.execPath,['build-static-site.mjs','--out',out,'--source-commit',env.GITHUB_SHA,'--workflow-run',run]);
  }
  manifest=validateSite(site);
  original=validateSite(prior);
  env.CLRT_MANIFEST_SHA256=sha(file(site,manifestName));
  assets=readAssets(site,env);
});
after(()=>fs.rmSync(directory,{recursive:true,force:true}));

test('a sealed main push must match the checkout, proof, workflow, build and run attempt',()=>{
  const tree='c'.repeat(40), wf=sha(file('.github/workflows','pages.yml'));
  const receipt={schema:'closed-loop-verified-site/1',repository:env.GITHUB_REPOSITORY,event:'push',
    headSha:env.GITHUB_SHA,sourceCommit:env.GITHUB_SHA,sourceTree:tree,runId:env.GITHUB_RUN_ID,runAttempt:2,
    workflowFileSha256:wf,manifestDigest:manifest.manifestDigest.digest,buildIdentity:manifest.buildIdentity,
    executedEvidence:{sourceCommit:env.GITHUB_SHA,receiptCount:1}};
  checkSeal(receipt,manifest,env,tree,wf);
  for(const key of Object.keys(receipt))assert.throws(()=>checkSeal({...receipt,[key]:null},manifest,env,tree,wf),/not sealed/);
  for(const change of [{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_EVENT_NAME:'workflow_dispatch'},
    {GITHUB_REF:'refs/heads/other'},{GITHUB_REPOSITORY:'fork/closed-loop-tracker'},{GITHUB_RUN_ATTEMPT:'0'}]){
    assert.throws(()=>requireMain({...env,...change}),/only this repository/);
  }
});

test('the artifact snapshot refuses stale, extra, modified, or symlinked files',()=>{
  assert.throws(()=>readAssets(prior,env),/manifest changed/);
  assert.throws(()=>readAssets(site,{...env,GITHUB_SHA:'a'.repeat(40)}),/incorrect deployment identity/);
  const copy=path.join(directory,'broken-site');
  fs.cpSync(site,copy,{recursive:true});
  const extra=path.join(copy,'notes.txt'), html=path.join(copy,'index.html');
  fs.writeFileSync(extra,'must not ship');
  assert.throws(()=>readAssets(copy,env),/unexpected file set/);
  fs.unlinkSync(extra);
  fs.appendFileSync(html,' ');
  assert.throws(()=>readAssets(copy,env),/differs from verified bytes/);
  fs.unlinkSync(html);
  fs.symlinkSync(path.join(site,'index.html'),html);
  assert.throws(()=>readAssets(copy,env),/regular file/);
});

// Model two upload buckets, an undeployed candidate and an explicit activation.
// Assert the actual URL, authorization scope, multipart body and uploaded bytes.
function cloud(fault=''){
  const current=randomUUID(),candidate=randomUUID(),previous=randomUUID(),activated=randomUUID();
  const session=randomUUID(),completion=randomUUID();
  const endpoint='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/workers';
  const worker='/scripts/closed-loop-tracker';
  const redirects='/closed-loop-tracker/ /closed-loop-tracker/index.html 200\n/closed-loop-tracker /closed-loop-tracker/ 302\n/ /closed-loop-tracker/ 302\n';
  const ids=[...assets.files.keys()],buckets=[ids.slice(0,2),ids.slice(2)];
  const state={calls:0,activated:false,uploads:0,staged:false,preflights:0};
  const result=(value,status=200)=>({ok:true,status,json:async()=>({success:true,result:value,errors:[]})});
  async function request(url,options){
    state.calls++;
    assert.equal(options.redirect,'error');
    assert(options.signal instanceof AbortSignal);
    assert(url.startsWith(endpoint+'/'));
    const suffix=url.slice(endpoint.length),upload=suffix==='/assets/upload?base64=true';
    assert.equal(options.headers.Authorization,'Bearer '+(upload?session:env.CLOUDFLARE_API_TOKEN));
    if(fault==='denied')return {ok:false,status:403};
    if(!options.method){
      if(suffix==='/subdomain')return result({subdomain:fault==='account'?'other':'sjones-jones917'});
      if(suffix===worker+'/subdomain')return result({enabled:fault!=='disabled'});
      if(suffix===worker+'/deployments'){
        const changed=fault==='concurrent' && state.preflights>0;
        state.preflights++;
        return result({deployments:[{id:state.activated?activated:changed?randomUUID():previous,
          versions:[{percentage:fault==='split'?50:100,version_id:state.activated?candidate:current}]}]});
      }
      const version=state.staged?candidate:current;
      assert.equal(suffix,worker+'/versions/'+version);
      return result({id:version,resources:{bindings:fault==='binding'?[{}]:[],script:{handlers:null},
        script_runtime:{compatibility_date:'2026-11-01',compatibility_flags:[],assets:{
          html_handling:'none',not_found_handling:'none',base_path:'/',raw_run_worker_first:false,
          serve_directly:true,raw_redirects:fault==='routing'&&state.staged?'':redirects}}}});
    }
    assert.equal(options.method,'POST');
    if(suffix===worker+'/assets-upload-session'){
      const inventory=JSON.parse(options.body).manifest;
      assert.deepEqual(Object.keys(inventory).sort(),fs.readdirSync(site).map(name=>'/closed-loop-tracker/'+name).sort());
      for(const [name,{hash,size}] of Object.entries(inventory)){
        assert.match(hash,/^[a-f0-9]{32}$/);
        const bytes=file(site,path.basename(name));
        assert.equal(size,bytes.length);
        assert(assets.files.get(hash).data.equals(bytes));
      }
      return result({jwt:session,buckets:fault==='cached'?[]:fault==='foreign'?[['bad-id']]:fault==='duplicate'?[buckets[0],buckets[0]]:buckets});
    }
    if(upload){
      const form=options.body;
      assert.deepEqual([...form.keys()],buckets[state.uploads++]);
      for(const [hash,part] of form){
        assert.equal(part.name,hash);
        assert.equal(part.type,assets.files.get(hash).type);
        assert(assets.files.get(hash).data.equals(Buffer.from(await part.text(),'base64')));
      }
      return state.uploads===2 && fault!=='unfinished'?result({jwt:completion},201):result({},202);
    }
    if(suffix===worker+'/versions'){
      assert.deepEqual([...options.body.keys()],['metadata']);
      assert.deepEqual(JSON.parse(options.body.get('metadata')),{compatibility_date:'2026-11-01',
        assets:{jwt:fault==='cached'?session:completion,config:{html_handling:'none',not_found_handling:'none',run_worker_first:false,_redirects:redirects}}});
      state.staged=true;
      return result({id:candidate});
    }
    assert.equal(suffix,worker+'/deployments');
    assert(state.staged && !state.activated && state.preflights===2);
    assert.deepEqual(JSON.parse(options.body).versions,[{version_id:candidate,percentage:100}]);
    state.activated=true;
    return result({id:fault==='unconfirmed'?randomUUID():activated});
  }
  return {request,state,expected:{page_url:pageURL,version_id:candidate,deployment_id:activated,
    previous_version_id:current,manifest_digest:manifest.manifestDigest.digest}};
}

for(const mode of ['upload','cached'])test('exact assets-only version and confirmed activation, '+mode,async()=>{
  const {request,state,expected}=cloud(mode);
  assert.deepEqual(await publish(assets,env,request),expected);
  assert.equal(state.uploads,mode==='cached'?0:2);
  assert.equal(state.preflights,3);
});
test('no publication if credentials or event are unsuitable',async()=>{
  const {request,state}=cloud();
  for(const change of [{CLOUDFLARE_ACCOUNT_ID:''},{CLOUDFLARE_API_TOKEN:''},{GITHUB_EVENT_NAME:'workflow_dispatch'}])
    await assert.rejects(publish(assets,{...env,...change},request),/unavailable|only this repository/);
  assert.equal(state.calls,0);
});
for(const [fault,reason] of Object.entries({
  account:/subdomain/,disabled:/disabled/,denied:/status 403/,split:/one active/,binding:/configuration/,
  foreign:/bucket member/,duplicate:/bucket member/,unfinished:/not completed/,routing:/configuration/,concurrent:/changed during upload/
}))test('blocks activation on '+fault,async()=>{
  const {request,state}=cloud(fault);
  await assert.rejects(publish(assets,env,request),reason);
  assert.equal(state.activated,false);
});
test('an unconfirmed activation cannot count as a deployment success',async()=>{
  await assert.rejects(publish(assets,env,cloud('unconfirmed').request),/not confirmed/);
});

function checkLive({source=site,event='push',change={},base=pageURL,fault=''}={}){
  return verifyBytes({manifest,directory:site,base,env:{...env,GITHUB_EVENT_NAME:event,...change},request:async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert(url.searchParams.get('live'));
    assert(url.href.startsWith(pageURL));
    const name=url.pathname.slice(new URL(pageURL).pathname.length);
    let bytes=file(source,name||'index.html');
    if((name && fault===name) || (!name && fault==='entry'))bytes=Buffer.concat([bytes,Buffer.from(' ')]);
    if(name===manifestName&&fault==='forged'){
      const changed=JSON.parse(bytes);
      changed.sourceCommit='4'.repeat(40);
      delete changed.manifestDigest;
      changed.manifestDigest={hashAlgorithm:'SHA-256',digest:globalThis.closedLoopHash.sha256Value(changed)};
      bytes=Buffer.from(JSON.stringify(changed,null,2)+'\n');
    }
    return {status:fault==='missing'?404:200,redirected:fault==='redirect',url:url.href,arrayBuffer:async()=>bytes};
  }});
}
test('main push compares all resources plus manifest, literal index and entry route',async()=>{
  const proof=await checkLive({change:{CLRT_EXPECTED_LIVE_DIGEST:manifest.manifestDigest.digest}});
  assert.equal(proof.filesCompared,fs.readdirSync(site).length);
  assert.equal(proof.entryRouteVerified,true);
  assert.equal(proof.deploymentRunId,env.GITHUB_RUN_ID);
  await assert.rejects(checkLive({source:prior}),/deployed bytes differ/);
  await assert.rejects(checkLive({base:pageURL+'?other'}),/endpoint/);
});
const dispatch={source:prior,event:'workflow_dispatch'};
test('dispatch verifies the original deploying run without rewriting the local seal',async()=>{
  const proof=await checkLive({...dispatch,change:{CLRT_EXPECTED_LIVE_DIGEST:original.manifestDigest.digest}});
  assert.equal(proof.deploymentManifestDigest,original.manifestDigest.digest);
  assert.equal(proof.deploymentRunId,'1188');
  assert.notEqual(proof.deploymentManifestDigest,manifest.manifestDigest.digest);
  assert.equal(validateSite(site).workflowRunIdentity,env.GITHUB_RUN_ID);
});
test('dispatch rejects drift, malformed routes, non-main, and a changed deployment between steps',async()=>{
  for(const fault of ['entry','index.html','test-worker.js',manifestName,'forged','missing','redirect'])
    await assert.rejects(checkLive({...dispatch,fault}),/deployed bytes differ|Unexpected response/);
  for(const change of [{GITHUB_REF:'refs/heads/stale'},{VERIFIED_SITE_DIR:''}])
    await assert.rejects(checkLive({...dispatch,change}),/sealed main build/);
  await assert.rejects(checkLive({...dispatch,change:{CLRT_EXPECTED_LIVE_DIGEST:manifest.manifestDigest.digest}}),/changed between/);
});
