import {publicationAdapterDerivation} from './test-history-publication-runtime.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setup,graph,blank,original,candidate,sha,inputHashes} from './test-history-publication.mjs';
import {projectStoreRuntime as originalAdapter} from './test-project-store-runtime.mjs';
const report={schema:'clrt-publication-observation-controls/1',synthetic:true,actualIndexedDB:false,counterfactualKind:'CANDIDATE_LOCAL_LEGACY_PUBLICATION',baselineSha256:sha(original),sourceBefore:inputHashes(),candidateSha256:sha(candidate),cases:[],failures:[]};
async function clocked(source){const r=setup(source),before=r.clock();r.resetTrace();await blank(r,'CLOCK-ORACLE');return {calls:r.clock()-before,trace:r.trace()};}
const began=performance.now();
try{
 const a=await clocked(original),b=await clocked(candidate);assert.deepEqual(b,a,'CLOCK_CALL_ORDER_ORACLE');
 const anchor='installState(meta,jobId,state,prior){storeHistoryEntries(meta,jobId,state,prior);}';assert.equal(candidate.split(anchor).length,2);
 const changed=candidate.replace(anchor,'installState(meta,jobId,state,prior){now();storeHistoryEntries(meta,jobId,state,prior);}'),fault=await clocked(changed);
 assert.throws(()=>assert.deepEqual(fault,a,'CLOCK_CALL_ORDER_ORACLE'),e=>e.message.includes('CLOCK_CALL_ORDER_ORACLE'));assert.equal(fault.calls,a.calls+1);
 report.cases.push({id:'extra-clock-call-detected-with-fixed-timestamps',status:'PASS',calls:a.calls,mutantCalls:fault.calls,oracle:'CLOCK_CALL_ORDER_ORACLE',mutantSha256:sha(changed),traceSha256:sha(JSON.stringify(b.trace))});
 assert.notDeepEqual(await graph([]),await graph(new Array(3)),'ARRAY_LENGTH_FINGERPRINT_ORACLE');
 const functionSource=graph.toString(),needle="['array',id,v.length,...pairs]";assert.equal(functionSource.split(needle).length,2);const mutantGraph=Function('Buffer','Blob','return ('+functionSource.replace(needle,"['array',id,...pairs]")+')')(Buffer,Blob);
 const empty=await mutantGraph([]),sparse=await mutantGraph(new Array(3));assert.deepEqual(empty,sparse);
 assert.throws(()=>assert.notDeepEqual(empty,sparse,'ARRAY_LENGTH_FINGERPRINT_ORACLE'),e=>e.code==='ERR_ASSERTION'&&e.message.includes('ARRAY_LENGTH_FINGERPRINT_ORACLE'));
 report.cases.push({id:'omitted-array-length-fingerprint-detected',status:'PASS',oracle:'ARRAY_LENGTH_FINGERPRINT_ORACLE',mutantSha256:sha(functionSource.replace(needle,"['array',id,...pairs]"))});
}catch(error){report.failures.push({name:error?.name,code:error?.code,message:error?.message,stack:error?.stack});process.exitCode=1;}

try{
 const old=originalAdapter({storageWorker:false}),r=setup(candidate),sparse=Array(5);sparse[1]='one';const source={sparse,alias:sparse};
 assert.equal(old.copy(source).sparse.length,2,'ORIGINAL_ADAPTER_TRAILING_HOLE_LIMIT');
 const native=structuredClone(source),corrected=r.copy(source);assert.equal(corrected.sparse.length,5);assert.equal(corrected.sparse,corrected.alias);assert.deepEqual(Object.keys(corrected.sparse),['1']);assert.deepEqual(await graph(corrected),await graph(native),'DERIVED_ADAPTER_NATIVE_COPY_ORACLE');
 report.cases.push({id:'test-adapter-array-length-repair-matches-native-structured-clone',status:'PASS',originalLength:2,expectedLength:5,correctedLength:5,aliasPreserved:true,derivation:publicationAdapterDerivation});
}catch(error){report.failures.push({name:error?.name,code:error?.code,message:error?.message,stack:error?.stack});process.exitCode=1;}
report.elapsedMs=performance.now()-began;report.sourceAfter=inputHashes();report.sourcesStable=JSON.stringify(report.sourceBefore)===JSON.stringify(report.sourceAfter);report.status=!report.failures.length&&report.sourcesStable?'PASS':'FAIL';console.log(JSON.stringify(report,null,2));
