import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {verificationCatalog} from './verification-evidence-catalog.mjs';

export function verifyCooperativeDigestPipeline({
 workflow=fs.readFileSync(new URL('./.github/workflows/pages.yml',import.meta.url),'utf8'),
 owner=fs.readFileSync(new URL('./verify-hash.mjs',import.meta.url),'utf8'),
 closure=fs.readFileSync(new URL('./verify-contract-closure.mjs',import.meta.url),'utf8'),
 registration=verificationCatalog['verify-hash.mjs'],
 faultControls=true
}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split('node verify-hash.mjs').length,2,'DIGEST_FOUNDATION_OWNER_ORACLE');
 assert.equal(owner.split("import {verifyCooperativeDigestWork} from './test-cooperative-digest-work.mjs';").length,2,'DIGEST_OWNER_IMPORT_ORACLE');
 const invocation='const cooperativeDigestWork=await verifyCooperativeDigestWork();';
 assert.equal(owner.split(invocation).length,2,'DIGEST_OWNER_INVOCATION_ORACLE');
 assert(owner.indexOf(invocation)<owner.indexOf('console.log(JSON.stringify({cooperativeDigestWork,'),'DIGEST_OWNER_REPORT_ORACLE');
 assert.equal(closure.split('verifyCooperativeDigestPipeline();').length,2,'DIGEST_CLOSURE_INVOCATION_ORACLE');
 assert.equal(registration?.checks.filter(check=>check.id==='canonical.cooperative-digest-yields').length,1,'DIGEST_CATALOG_CHECK_ORACLE');
 for(const path of ['hash.js','test-cooperative-digest-work.mjs','test-cooperative-digest-pipeline.mjs','verify-contract-closure.mjs','.github/workflows/pages.yml'])assert(registration.sourceInputs.includes(path),'DIGEST_CATALOG_SOURCE_ORACLE '+path);
 const negativeControls=[];
 if(faultControls){
  const variants=[
   ['removed-foundation-owner',{workflow:workflow.replace('node verify-hash.mjs','')},'DIGEST_FOUNDATION_OWNER_ORACLE'],
   ['removed-owner-invocation',{owner:owner.replace(invocation,'')},'DIGEST_OWNER_INVOCATION_ORACLE'],
   ['omitted-owner-result',{owner:owner.replace('console.log(JSON.stringify({cooperativeDigestWork,','console.log(JSON.stringify({')},'DIGEST_OWNER_REPORT_ORACLE'],
   ['removed-closure-guard',{closure:closure.replace('verifyCooperativeDigestPipeline();','')},'DIGEST_CLOSURE_INVOCATION_ORACLE'],
   ['removed-catalog-check',{registration:{...registration,checks:registration.checks.filter(check=>check.id!=='canonical.cooperative-digest-yields')}},'DIGEST_CATALOG_CHECK_ORACLE'],
   ['omitted-fixture-source',{registration:{...registration,sourceInputs:registration.sourceInputs.filter(path=>path!=='test-cooperative-digest-work.mjs')}},'DIGEST_CATALOG_SOURCE_ORACLE']
  ];
  for(const [fault,override,oracle] of variants){let caught;try{verifyCooperativeDigestPipeline({workflow,owner,closure,registration,...override,faultControls:false});}catch(error){caught=error;}assert(caught?.message.includes(oracle),'DIGEST_PIPELINE_MUTANT_ORACLE '+fault);negativeControls.push({fault,oracle,detected:true});}
 }
 return {status:'PASS',foundationOwner:true,ownerInvocation:true,reportedResult:true,catalogRegistration:true,sourceInventory:true,closureGuard:true,negativeControls,synthetic:true,actualBrowser:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(verifyCooperativeDigestPipeline()));
