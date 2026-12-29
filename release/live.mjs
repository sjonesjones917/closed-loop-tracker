import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import '../hash.js';
import {pageURL} from './cloudflare.mjs';

const manifestName='closed-loop-deployment-manifest.json';
const sha=data=>createHash('sha256').update(data).digest('hex');

// Dispatch verifies an existing deployment. It builds a fresh proof with its own
// run ID. Reproduce the exact original manifest with only that input changed.
function expectedDispatchManifest(local,remote) {
  const run=JSON.parse(remote).workflowRunIdentity;
  if(typeof run!=='string'||!/^[1-9]\d*$/.test(run))throw new Error('Invalid original deployment run');
  const unsigned={...local,workflowRunIdentity:run};
  delete unsigned.manifestDigest;
  const manifestDigest={hashAlgorithm:'SHA-256',digest:globalThis.closedLoopHash.sha256Value(unsigned)};
  return Buffer.from(JSON.stringify({...unsigned,manifestDigest},null,2)+'\n');
}

export async function verifyBytes({manifest,directory,base,env,request=fetch}) {
  if(base!==pageURL)throw new Error('Wrong Cloudflare endpoint');
  const dispatch=env.GITHUB_EVENT_NAME==='workflow_dispatch';
  if(dispatch && (env.GITHUB_REF!=='refs/heads/main'||!env.VERIFIED_SITE_DIR))throw new Error('Dispatch requires the sealed main build');
  const files=[...manifest.runtimeResources.map(row=>row.path),manifestName];
  let live;
  for(const file of [...files,'']){
    // Check the actual entry route as well as the literal index.html. Both
    // must return the verified document directly without a redirect.
    const url=new URL(file,pageURL);
    url.searchParams.set('live',randomUUID());
    const response=await request(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});
    if(response.redirected||response.url!==url.href||response.status!==200)throw new Error('Unexpected response at '+url.pathname);
    const remote=Buffer.from(await response.arrayBuffer());
    const local=dispatch && file===manifestName ? expectedDispatchManifest(manifest,remote) :
      fs.readFileSync(path.join(directory,file||'index.html'));
    if(!remote.equals(local))throw new Error((file||'entry page')+' deployed bytes differ from verified source: local='+sha(local)+' remote='+sha(remote));
    if(file===manifestName)live=JSON.parse(remote);
  }
  const digest=live.manifestDigest.digest;
  if(env.CLRT_EXPECTED_LIVE_DIGEST!==undefined && env.CLRT_EXPECTED_LIVE_DIGEST!==digest)
    throw new Error('Deployment changed between verification steps');
  return {filesCompared:files.length,entryRouteVerified:true,deploymentManifestDigest:digest,
    deploymentRunId:live.workflowRunIdentity};
}
