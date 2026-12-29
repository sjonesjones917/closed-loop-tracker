import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {instrumentRetainedRootNativeSources,assertRetainedRootNativeReport} from './test-retained-root-native.mjs';
export const CHECKPOINT_NATIVE_ADAPTER_INPUTS=Object.freeze(['workbook.js','hash.js','byte-page-codec.js','byte-page-codec-v2.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js','test-retained-root-native.mjs','test-retained-root-native.html','test-checkpoint-progress-native-adapter.mjs']);
export function verifyCheckpointNativeAdapter(){
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),inputs=new Map(CHECKPOINT_NATIVE_ADAPTER_INPUTS.map(file=>[file,fs.readFileSync(file)])),inputSha256=Object.fromEntries([...inputs].map(([file,bytes])=>[file,sha(bytes)]));
 const runtime=new Map([...inputs].filter(([file])=>file.endsWith('.js'))),observed=instrumentRetainedRootNativeSources(runtime);
 assert.equal(observed.observerAnchors.length,14,'CHECKPOINT_NATIVE_ADAPTER_ANCHOR_COUNT');
 for(const [file,bytes]of observed.served)new vm.Script(bytes.toString('utf8'),{filename:file});
 for(const [file,bytes]of observed.originals){assert.deepEqual(bytes,runtime.get(file),'CHECKPOINT_NATIVE_ADAPTER_ORIGINAL_UNCHANGED');if(!['project-store.js','hash.js'].includes(file))assert.deepEqual(observed.served.get(file),bytes,'CHECKPOINT_NATIVE_ADAPTER_UNTOUCHED_RUNTIME');}
 const fixture=inputs.get('test-retained-root-native.html').toString('utf8');
 assert(fixture.includes("deadlinePolicy:'completed-work-idle-with-native-terminal-confirmation'"),'CHECKPOINT_NATIVE_ADAPTER_CURRENT_POLICY');assert(!fixture.includes('__rootTransactionTimeout'),'CHECKPOINT_NATIVE_ADAPTER_NO_OLD_TOTAL_FAULT');
 const requireCaseLocalOwner=text=>{assert(text.includes('const publications=__rootObservation.publish,owners=__rootObservation.owner;delete globalThis.__rootOwnerCleanup;let returned,error;'),'CHECKPOINT_NATIVE_ADAPTER_CASE_LOCAL_CLEANUP');assert(text.includes("assert(__rootObservation.owner===owners+1,'Exactly one new owner reached the tested negative save');"),'CHECKPOINT_NATIVE_ADAPTER_CASE_LOCAL_OWNER_COUNT');};requireCaseLocalOwner(fixture);
 const controls=[];
 for(const [id,before,oracle]of [['missing-case-cleanup-reset','delete globalThis.__rootOwnerCleanup;','CHECKPOINT_NATIVE_ADAPTER_CASE_LOCAL_CLEANUP'],['missing-case-owner-count',"assert(__rootObservation.owner===owners+1,'Exactly one new owner reached the tested negative save');",'CHECKPOINT_NATIVE_ADAPTER_CASE_LOCAL_OWNER_COUNT']]){assert.equal(fixture.split(before).length,2);let failure;try{requireCaseLocalOwner(fixture.replace(before,''));}catch(error){failure=error;}assert(failure?.code==='ERR_ASSERTION'&&failure.message.includes(oracle));controls.push({id,oracle,detected:true,failure:{code:failure.code,message:failure.message}});}

 for(const [id,file,before,after,oracle]of [
  ['old-checkpoint-signature','project-store.js','checkpointId,checkpointProgress=null){','checkpointId){','Independent exact observer anchor owner'],
  ['old-hash-signature','hash.js','async function sha256Bytes(bytes,{onProgress=null}={}){','async function sha256Bytes(bytes){','Required observer anchor count 0: async function sha256Bytes'],
  ['missing-terminal-observation','project-store.js',';ok?resolveCompletion(value):rejectCompletion(value);};',';if(ok)resolveCompletion(value);else rejectCompletion(value);};','Required observer anchor count 0: ;ok?resolveCompletion']
 ]){const changed=new Map(runtime),source=changed.get(file).toString('utf8');assert.equal(source.split(before).length,2,'CHECKPOINT_NATIVE_ADAPTER_SINGLE_FAULT_ANCHOR');changed.set(file,Buffer.from(source.replace(before,after)));let failure;try{instrumentRetainedRootNativeSources(changed);}catch(error){failure=error;}assert(failure?.message.includes(oracle),'CHECKPOINT_NATIVE_ADAPTER_INTENDED_REFUSAL '+id);controls.push({id,oracle,detected:true,failure:{message:failure.message}});}
 let failure;try{assertRetainedRootNativeReport({status:'PASS',checks:[]});}catch(error){failure=error;}assert(failure?.code==='ERR_ASSERTION'&&failure.message.includes('RETAINED_ROOT_NATIVE_PROGRESS_POLICY_ORACLE'),'CHECKPOINT_NATIVE_ADAPTER_OLD_POLICY_REFUSED');controls.push({id:'old-policy-report',oracle:'RETAINED_ROOT_NATIVE_PROGRESS_POLICY_ORACLE',detected:true,failure:{code:failure.code,message:failure.message}});
 const inputSha256After=Object.fromEntries(CHECKPOINT_NATIVE_ADAPTER_INPUTS.map(file=>[file,sha(fs.readFileSync(file))]));assert.deepEqual(inputSha256After,inputSha256,'CHECKPOINT_NATIVE_ADAPTER_INPUTS_UNCHANGED');
 return {status:'PASS',actualBrowser:false,actualWorker:false,executedRuntime:false,staticAnchorCoverage:true,observerAnchors:observed.observerAnchors,inputSha256,inputSha256After,servedSha256:Object.fromEntries([...observed.served].map(([file,bytes])=>[file,sha(bytes)])),controls};
}
