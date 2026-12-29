import {verifyHistorySmallPartAllocation} from './test-history-small-part-allocation.mjs';
import {verifyHistorySegmentedParts,verifyHistoryMeasuredSkeleton} from './test-history-segmented-parts.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {stage04AcceptanceFixture} from './test-fixtures.mjs';

// Scaled reproduction of the retained-version capacity failure from the real
// all-stage browser journey. This is not a production-capacity browser claim.
const source=fs.readFileSync(process.env.HISTORY_SOURCE||'project-store.js','utf8');
const smallPartAllocation=await verifyHistorySmallPartAllocation({source});
const faultMode=process.argv.find(value=>value.startsWith('--fault='))?.slice(8);
// Segmented (/2) roots: encoder differential and rule, custody sites, store
// round trip and refusals. Its oracles are its own; fault runs skip it.
const segmentedParts=faultMode?null:await verifyHistorySegmentedParts({source});
const faults={
 'duplicate-canonical-content':{before:'const contents=projectReference?null:await encodeHistoryProject(canonical,retainValue);',after:'const contents={project:canonical};'},
 'repeat-import-shared-content':{before:'const project=body.project; // verifiedParts belongs to this read/import only.',after:'const project=body.project;verifiedParts=new Map(); // disposable repeat-decoding fault'},
 // A part's promised size must match the retained-file manifest, the actual
 // import Blob and the decoded value. Remove only those import size checks:
 // any surviving consumer masks this fault's single conflicting-size input.
 // Keep file presence, Blob/hash/job identity, private cache-proof validation
 // and the non-import Blob/decoded-value size checks intact. The import also
 // converts each imported complete entry to the History state form through
 // the shared per-root retained-parts check, which observes the same size.
 'skip-import-shared-size':{changes:[
  {before:'entry.projectReference||historyPartFiles(entry.projectParts).some(part=>state.files[part.sha256]?.byteSize!==part.byteSize)',after:'entry.projectReference||historyPartFiles(entry.projectParts).some(part=>!state.files[part.sha256])'},
  {before:'if(historyPartFiles(parts).some(part=>state.files[part.sha256]?.byteSize!==part.byteSize))',after:'if(historyPartFiles(parts).some(part=>!state.files[part.sha256]))'},
  {before:'if(verifiedByteDigests){\n      const file=await readFile(part.sha256);\n      if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256)',after:'if(verifiedByteDigests){\n      const file=await readFile(part.sha256);\n      if(!(file?.blob instanceof Blob)||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256)'},
  {before:'if(value.byteSize!==part.byteSize)',after:'if(!verifiedByteDigests&&value.byteSize!==part.byteSize)'},
  // The declared sizes are also bound before any restore: a segments entry's
  // bytes are its segments' bytes, and the version's projectBytes is the
  // skeleton plus each entry's bytes.
  {before:"    if(segments&&part.segments.reduce((total,segment)=>total+segment.byteSize-1,1)!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');\n",after:''},
  {before:"if(historyEncodedProjectBytes(body,hashedSkeletonBytes(measured,body))!==body.projectBytes)throw storageError('Saved canonical project bytes do not match their checkpoint identity.','HISTORY_VERSION_MISMATCH');}",after:'}'}
 ]},
 // One per guard of the cold projectBytes check's reuse of the skeleton
 // length its read's preimage digest measured; each runs the measured
 // skeleton cases (test-history-segmented-parts.mjs) on the faulted source.
 'measured-skeleton-unchecked-use':{measuredSkeleton:true,before:"measure.skeleton===body.project&&typeof measure.bytes==='number'&&packageDigestNativesUnchanged(measure.baseline)?measure.bytes:undefined",after:"measure.skeleton===body.project&&typeof measure.bytes==='number'?measure.bytes:undefined"},
 'measured-skeleton-unchecked-start':{measuredSkeleton:true,changes:[
  {before:'try{baseline=hash.createCanonicalDigestScope(null);counting=packageDigestNativesUnchanged(baseline);if(counting)encoder=new TextEncoder();}catch{counting=false;}',after:'try{counting=true;encoder=new TextEncoder();}catch{counting=false;}'},
  {before:'try{if(counting&&packageDigestNativesUnchanged(baseline)){',after:'try{baseline=hash.createCanonicalDigestScope(null);if(counting&&packageDigestNativesUnchanged(baseline)){'}
 ]},
 'measured-skeleton-unchecked-end':{measuredSkeleton:true,before:'try{if(counting&&packageDigestNativesUnchanged(baseline)){measure.skeleton=value;',after:'try{if(counting){measure.skeleton=value;'},
 // Each confirmation moved off the walk's own step of the digest's stream
 // to the digest's first or last step, across the digest's awaits.
 'measured-skeleton-start-check-at-digest-entry':{measuredSkeleton:true,changes:[
  {before:"async function* packageJsonChunks(value,fileContents,measure=null){\n",after:"async function* packageJsonChunks(value,fileContents,measure=null){\n  let measureStart=null;if(measure)try{const baseline=hash.createCanonicalDigestScope(null);measureStart={baseline,ok:packageDigestNativesUnchanged(baseline)};}catch{measureStart={baseline:null,ok:false};}\n"},
  {before:"else if(measure&&key==='project')yield* measuredCanonicalChunks(value[key],measure);",after:"else if(measure&&key==='project')yield* measuredCanonicalChunks(value[key],measure,measureStart);"},
  {before:"function* measuredCanonicalChunks(value,measure){",after:"function* measuredCanonicalChunks(value,measure,start=null){"},
  {before:"try{baseline=hash.createCanonicalDigestScope(null);counting=packageDigestNativesUnchanged(baseline);if(counting)encoder=new TextEncoder();}catch{counting=false;}",after:"try{if(start){baseline=start.baseline;counting=start.ok;}else{baseline=hash.createCanonicalDigestScope(null);counting=packageDigestNativesUnchanged(baseline);}if(counting)encoder=new TextEncoder();}catch{counting=false;}"}
 ]},
 'measured-skeleton-end-check-at-digest-exit':{measuredSkeleton:true,changes:[
  {before:"try{if(counting&&packageDigestNativesUnchanged(baseline)){measure.skeleton=value;measure.bytes=bytes;measure.baseline=baseline;}}catch{/* The skeleton is walked at its check. */}",after:"try{if(counting)measure.pending={skeleton:value,bytes,baseline};}catch{/* The skeleton is walked at its check. */}"},
  {before:"    else yield* hash.canonicalChunks(value[key]);\n  }\n  yield '}';\n}\nasync function compressPackage(",after:"    else yield* hash.canonicalChunks(value[key]);\n  }\n  yield '}';\n  try{if(measure?.pending&&packageDigestNativesUnchanged(measure.pending.baseline)){measure.skeleton=measure.pending.skeleton;measure.bytes=measure.pending.bytes;measure.baseline=measure.pending.baseline;}}catch{}\n}\nasync function compressPackage("}
 ]},
 'measured-skeleton-any-skeleton':{measuredSkeleton:true,before:'try{return measure&&measure.skeleton===body.project&&typeof measure.bytes',after:'try{return measure&&typeof measure.bytes'},
 'measured-skeleton-continuation-read':{measuredSkeleton:true,before:"const hashedSkeleton=!rootContinuation&&!measuredPair&&Object.hasOwn(body,'projectBytes')",after:"const hashedSkeleton=!measuredPair&&Object.hasOwn(body,'projectBytes')"},
 'measured-skeleton-pair-read':{measuredSkeleton:true,before:"const hashedSkeleton=!rootContinuation&&!measuredPair&&Object.hasOwn(body,'projectBytes')",after:"const hashedSkeleton=!rootContinuation&&Object.hasOwn(body,'projectBytes')"},
 'measured-skeleton-cross-read-memo':{measuredSkeleton:true,before:"function hashedSkeletonBytes(measure,body){\n  try{return measure&&measure.skeleton===body.project&&typeof measure.bytes==='number'&&packageDigestNativesUnchanged(measure.baseline)?measure.bytes:undefined;}",after:"const hashedSkeletonMemo=new Map();\nfunction hashedSkeletonBytes(measure,body){\n  try{const key=body.projectSha256+':'+body.projectBytes;if(measure&&measure.skeleton===body.project&&typeof measure.bytes==='number'&&packageDigestNativesUnchanged(measure.baseline)){hashedSkeletonMemo.set(key,measure.bytes);return measure.bytes;}return hashedSkeletonMemo.get(key);}"}
};
const engineFaults={
 'share-custom-recalculation':{before:'const sharedProjection=evaluateGate===installed?.gate&&nextAction===installed?.operationalNextAction;',after:'const sharedProjection=true;'},
 'repeat-recalculation-adjudication':{before:'if(sharedProjection)withCompletedStageAdjudications(project,()=>withInputScopeEvaluation(projectStages));',after:'if(false)withCompletedStageAdjudications(project,()=>withInputScopeEvaluation(projectStages));'},
 'retain-failed-adjudication':{before:'try{return action();}finally{completedStageAdjudications.delete(project);}',after:'const result=action();completedStageAdjudications.delete(project);return result;'},
 'repeat-completed-adjudication':{before:'if(evaluation?.records){',after:'if(false){'},
 'retain-completed-adjudication':{before:'finally{completedStageAdjudications.delete(project);}',after:'finally{/* disposable retained-result fault */}'},
 'repeat-input-scope':{before:'if(byStage?.has(stage))return byStage.get(stage);',after:'if(false)return byStage.get(stage);'},
 'retain-input-scope':{before:'finally{inputScopeEvaluation=null;}',after:'finally{if(!globalThis.__retainInputScopeFault)inputScopeEvaluation=null;}'},
 'repeat-record-digest':{before:'if(current)for(let index=0;index<entry.kinds.length;index++)if(entry.kinds[index]===kind)return entry.digests[index];',after:'if(false)for(let index=0;index<entry.kinds.length;index++)if(entry.kinds[index]===kind)return entry.digests[index];'},
 'trust-record-digest':{before:'current=digestReuseUnchanged(n,entry.copy,subject);',after:'current=true;'},
 'retain-record-digest':{before:'try{return action();}finally{digestReuseScope=null;}',after:'try{return action();}finally{/* disposable retained-digest fault */}'},
 'ignore-record-digest-native-baseline':{before:'pristine=hash.canonicalDigestScopeMatches(n.baseline,null)===true;',after:'pristine=true;'},
 'unbounded-record-digest':{before:'if((scope.slots-=4+keys.length)<0)return DIGEST_REUSE_UNSUPPORTED;',after:''}
};
if(faultMode&&!faults[faultMode]&&!engineFaults[faultMode])throw new Error('Unknown implementation fault: '+faultMode);
// A fault in the measured skeleton reuse fails its own guard case first.
if(faults[faultMode]?.measuredSkeleton){let faulted=source;for(const fault of faults[faultMode].changes||[faults[faultMode]]){assert.equal(faulted.split(fault.before).length-1,1);faulted=faulted.replace(fault.before,fault.after);}await verifyHistoryMeasuredSkeleton({source:faulted});}
const capacity=2*1024*1024,changes=12;
const parseAnchor='const decoded=await readPackageJson(file.blob,{compressed:false,spoolArtifacts:false});';
const engineSource=fs.readFileSync(process.env.WORKFLOW_ENGINE_SOURCE||'workflow-engine.js','utf8');
const inputProbeAnchor='function inputPayloadAtStage(payload,stage){';
assert.equal(engineSource.split(inputProbeAnchor).length-1,1);
let observedEngineSource=engineSource.replace(inputProbeAnchor,inputProbeAnchor+'globalThis.__historyInputProjection?.(payload,Number(stage));');
if(engineFaults[faultMode]){const fault=engineFaults[faultMode];assert.equal(observedEngineSource.split(fault.before).length-1,1);observedEngineSource=observedEngineSource.replace(fault.before,fault.after);}
// Count the digests the remembered-digest owner actually computes, inside a scope (true) and outside one (false).
for(const [probeAnchor,probed] of [['const digest=compute();','globalThis.__historyRecordDigest?.(kind,true);const digest=compute();'],["typeof kind!=='string')return compute();","typeof kind!=='string'){globalThis.__historyRecordDigest?.(kind,false);return compute();}"]]){assert.equal(observedEngineSource.split(probeAnchor).length-1,1);observedEngineSource=observedEngineSource.replace(probeAnchor,probed);}
const adjudicationProbeAnchor='for(const collection of collections)copy.projectData[collection]=safe(project?.projectData?.[collection]).map(record=>clone(record));';
assert.equal(observedEngineSource.split(adjudicationProbeAnchor).length-1,1);
observedEngineSource=observedEngineSource.replace(adjudicationProbeAnchor,'globalThis.__historyAdjudication?.(project);'+adjudicationProbeAnchor);
const stageProbeAnchor='ensure(p);const supplemental=reasons(p,stage),';
assert.equal(observedEngineSource.split(stageProbeAnchor).length-1,1);
observedEngineSource=observedEngineSource.replace(stageProbeAnchor,'ensure(p);globalThis.__historyCompatibilityStage?.(stage,p);const supplemental=reasons(p,stage),');
// Expose the existing base projection only in this disposable verifier realm.
// Production's public wrapper deliberately owns its installed gate callbacks.
const projectionProbeAnchor='globalThis.closedLoopWorkflowEngine=Object.freeze({';
assert.equal(observedEngineSource.split(projectionProbeAnchor).length-1,1);
observedEngineSource=observedEngineSource.replace(projectionProbeAnchor,'globalThis.__historyRecalculateKernel=recalculate;'+projectionProbeAnchor);
const make=()=>{
 let implementation=source;
 if(faults[faultMode])for(const fault of faults[faultMode].changes||[faults[faultMode]]){assert.equal(implementation.split(fault.before).length-1,1);implementation=implementation.replace(fault.before,fault.after);}
 // Observe actual immutable-content decoding during an import, not a source
 // match or elapsed-time guess. No storage or return-value behavior changes.
 assert.equal(implementation.split(parseAnchor).length-1,2);
 implementation=implementation.replaceAll(parseAnchor,"globalThis.__historyDecodedParts?.push({sha256:part.sha256,byteSize:part.byteSize});"+parseAnchor);
 return projectStoreRuntime({sourceOverrides:{'project-store.js':implementation,'workflow-engine.js':observedEngineSource}});
};
const r=make(),{store,core,engine,copy}=r;
const content=Array.from({length:1024},(_,i)=>createHash('sha256').update('CANONICAL-HISTORY-'+i).digest('hex')).join('\n');
let p=core.createBlankState('HISTORY-CANONICAL-SHARING');
p.job.EXACT_USER_OBJECTIVE_VERBATIM=content;engine.ensureShape(p);engine.recalculate(p);
p=await store.writeProject(p,{expectedProjectRevision:0});
await store.beginHistorySession('CANONICAL-SHARING-SESSION');
const start=(await store.historyList(p.job.JOB_ID)).activeId,versions=[{id:start,project:copy(p)}],cases=[];
// Remembered record digests (workflow-engine.js rememberedDigest). One scope
// computes the digest of an unchanged record at most twice. A record changed
// inside the scope is digested again whatever the change: the engine withdraws
// delivery records and refreshes statuses and record hashes inside one
// recalculation. Nothing is remembered after the scope, under a changed hash
// native, or beyond the copy bound. Every answer is compared with the hash API.
{
 const hashApi=r.runtime.closedLoopHash,remembered=engine.rememberedDigests;
 const record=()=>copy({recordSha256:'',sha256:'',active:true,validity:'CURRENT',fields:{DELIVERY_ID:'DELIVERY-1',DELIVERY_STATE:'AUTHORIZED',STATUS:'PROPOSED',NOTE:'Aé中🙂 '.repeat(64),COUNT:3,PARTS:[1,'two',null,{deep:[true,false]}]},relationships:{ARTIFACT_IDS:['ART-1','ART-2']},evidenceRefs:['EV-1'],scope:{iterationId:'IT-1'}});
 const fresh=row=>{try{return hashApi.recordSha256(row);}catch(error){return 'REFUSED '+error.message;}},read=row=>{try{return remembered.record(row);}catch(error){return 'REFUSED '+error.message;}};
 let computed=0;r.runtime.__historyRecordDigest=()=>{computed++;};
 const unchanged=record(),expected=hashApi.recordSha256(unchanged),repeated=remembered.scope(()=>Array.from({length:8},()=>remembered.record(unchanged)));
 console.error(JSON.stringify({caseId:'HISTORY-RECORD-DIGEST-COST',digests:repeated.length,computed}));
 assert.ok(/^[a-f0-9]{64}$/.test(expected)&&repeated.every(value=>value===expected),'HISTORY_RECORD_DIGEST_EXACT_ORACLE: a remembered digest must equal the hash API digest of the same record');
 assert.equal(computed,2,'HISTORY_RECORD_DIGEST_COST_ORACLE: one scope must compute the digest of an unchanged record at most twice, not once per reader');
 cases.push({caseId:'HISTORY-RECORD-DIGEST-COST',result:'PASS',digests:repeated.length,computed});
 const changes={
  'delivery-withdrawal':row=>{row.fields.DELIVERY_STATE='WITHDRAWN_FOR_FUTURE_USE';row.active=false;row.validity='SUPERSEDED';},
  'status-refresh':row=>{row.fields.STATUS='RESOLVED';},
  'record-hash-refresh':row=>{row.fields.STATUS='UNRESOLVED';row.recordSha256=hashApi.recordSha256(row);row.sha256=row.recordSha256;},
  'nested-element':row=>{row.fields.PARTS[3].deep[1]=true;},
  'array-append':row=>{row.evidenceRefs.push('EV-2');},
  'key-added':row=>{row.fields.ADDED='x';},
  'key-removed':row=>{delete row.fields.COUNT;},
  'same-length-text':row=>{row.fields.DELIVERY_ID='DELIVERY-2';},
  'negative-zero':row=>{row.fields.COUNT=-0;},
  'undefined-value':row=>{row.fields.COUNT=undefined;},
  'accessor-with-the-same-value':row=>{Object.defineProperty(row.fields,'COUNT',{get(){return 3;},enumerable:true,configurable:true});},
  'symbol-key':row=>{row.fields[Symbol('hidden')]=1;},
  'sparse-array':row=>{row.relationships.ARTIFACT_IDS.length=3;},
  'prototype':row=>{Object.setPrototypeOf(row.fields,{});}
 };
 for(const [name,change] of Object.entries(changes)){
  const row=record(),[before,after,again]=remembered.scope(()=>{const first=[read(row),read(row),read(row)].at(-1);change(row);return [first,read(row),read(row)];});
  assert.equal(before,expected,'HISTORY_RECORD_DIGEST_EXACT_ORACLE: '+name+' before the change');
  assert.equal(after,fresh(row),'HISTORY_RECORD_DIGEST_FRESH_ORACLE: a record changed inside one scope ('+name+') must be digested again, not answered from its earlier digest');
  assert.equal(again,fresh(row),'HISTORY_RECORD_DIGEST_FRESH_ORACLE: '+name+' on the following read');
  if(!['negative-zero','undefined-value','accessor-with-the-same-value','symbol-key','sparse-array','prototype'].includes(name))assert.notEqual(after,before,'HISTORY_RECORD_DIGEST_FRESH_ORACLE: '+name+' must change the digest');else assert.ok(after.startsWith('REFUSED '),'HISTORY_RECORD_DIGEST_FRESH_ORACLE: '+name+' must be refused as the hash API refuses it');
 }
 cases.push({caseId:'HISTORY-RECORD-DIGEST-FRESH',result:'PASS',changes:Object.keys(changes)});
 computed=0;const outside=Array.from({length:4},()=>remembered.record(unchanged));
 assert.ok(outside.every(value=>value===expected),'HISTORY_RECORD_DIGEST_EXACT_ORACLE: outside a scope');
 assert.equal(computed,4,'HISTORY_RECORD_DIGEST_SCOPE_ORACLE: no digest is remembered once its scope has ended');
 cases.push({caseId:'HISTORY-RECORD-DIGEST-SCOPE',result:'PASS',computed});
 // A scope whose hash natives are not those of the load baseline remembers nothing.
 const nativeStringify=r.runtime.JSON.stringify;computed=0;let underChangedNative;
 try{r.runtime.JSON.stringify=function(...args){return Reflect.apply(nativeStringify,this,args);};underChangedNative=remembered.scope(()=>Array.from({length:5},()=>remembered.record(unchanged)));}finally{r.runtime.JSON.stringify=nativeStringify;}
 assert.ok(underChangedNative.every(value=>value===expected),'HISTORY_RECORD_DIGEST_EXACT_ORACLE: under a replaced native');
 assert.equal(computed,5,'HISTORY_RECORD_DIGEST_NATIVE_ORACLE: a scope under a replaced hash native must compute every digest');
 cases.push({caseId:'HISTORY-RECORD-DIGEST-NATIVE-BASELINE',result:'PASS',computed});
 // The private copies are bounded: a record beyond the bound is digested every time and nothing after it is copied.
 const large=copy({fields:{LIST:Array.from({length:600001},(_,index)=>index)}}),largeExpected=hashApi.recordSha256(large);computed=0;
 const bounded=remembered.scope(()=>[...Array.from({length:4},()=>remembered.record(large)),...Array.from({length:4},()=>remembered.record(unchanged))]);
 assert.ok(bounded.slice(0,4).every(value=>value===largeExpected)&&bounded.slice(4).every(value=>value===expected),'HISTORY_RECORD_DIGEST_EXACT_ORACLE: beyond the copy bound');
 assert.equal(computed,8,'HISTORY_RECORD_DIGEST_BOUND_ORACLE: a record beyond the copy bound, and every record after the bound is spent, must be digested every time');
 cases.push({caseId:'HISTORY-RECORD-DIGEST-COPY-BOUND',result:'PASS',computed});
 delete r.runtime.__historyRecordDigest;
}
for(let i=0;i<changes;i++){
 const next=copy(p);next.job.JOB_TITLE='Retained human correction '+i;
 engine.recordHumanInputVersion(next,['JOB_TITLE'],'SYNTHETIC_VERIFIER');engine.recalculate(next);
 try{p=await store.writeProject(next,{expectedProjectRevision:p.revision});}
 catch(error){console.error(JSON.stringify({caseId:'HISTORY-CANONICAL-PROGRESSION',result:'FAIL',sourceSha256:createHash('sha256').update(source).digest('hex'),completedChanges:i,expectedChanges:changes,errorCode:error.code,history:await store.historyList(p.job.JOB_ID)}));assert.fail('HISTORY_CANONICAL_PROGRESSION_ORACLE: valid checkpoint write failed before measuring the snapshot budget: '+error.code);}
 versions.push({id:(await store.historyList(p.job.JOB_ID)).activeId,project:copy(p)});
}
// Recovery's completed-stage checks must not multiply projection/hash work by
// the number of consumers reading the same immutable input during one gate.
// This fixed small fixture uses the preceding authoritative input-version builder.
const accepted=copy(stage04AcceptanceFixture({...r,schema:r.runtime.closedLoopWorkflowSchema},'HISTORY-INPUT-SCOPE'));
// These completed stages arise from the actual preceding acceptance controls.
// Recovery checks a fixed saved project; adjudicating that same project's whole
// result inventory again for every completed stage cannot improve its evidence.
const compatible=copy(accepted),beforeCompatibility=copy(compatible);
let adjudications=0;r.runtime.__historyAdjudication=()=>{adjudications++;};
assert.equal(engine.completedStageCompatibility(compatible),true);
console.error(JSON.stringify({caseId:'HISTORY-COMPLETED-ADJUDICATION-COST',adjudications,completedStages:Object.values(compatible.stages).filter(stage=>stage.status==='COMPLETE').length}));
assert.equal(adjudications,1,'HISTORY_ADJUDICATION_COST_ORACLE: a completed-version compatibility evaluation must adjudicate the same immutable result inventory once, not once per completed stage');
assert.deepEqual(compatible,beforeCompatibility,'Compatibility evaluation must preserve the accepted saved project.');
cases.push({caseId:'HISTORY-COMPLETED-ADJUDICATION-COST',result:'PASS',adjudications,acceptedProjectUnchanged:true});
// Same project object, IDs and revision: every separate check must start fresh,
// and failed evaluation must discard its partial adjudication before retry.
adjudications=0;assert.equal(engine.completedStageCompatibility(compatible),true);
assert.equal(adjudications,1,'HISTORY_ADJUDICATION_FRESH_ORACLE: a later compatibility evaluation must re-adjudicate the actual saved content');
compatible.projectData.stageConfirmations[0].confirmed=false;
adjudications=0;assert.equal(engine.completedStageCompatibility(compatible),false,'Changed saved acceptance cannot inherit compatibility from an earlier evaluation.');
assert.equal(adjudications,1,'HISTORY_ADJUDICATION_FRESH_ORACLE: unchanged IDs/revision are not an adjudication receipt');
cases.push({caseId:'HISTORY-COMPLETED-ADJUDICATION-FRESH',result:'PASS',changedAcceptedStateRejected:true});
compatible.projectData.stageConfirmations[0].confirmed=true;
r.runtime.__historyCompatibilityStage=stage=>{if(stage===2)throw new Error('INJECTED_HISTORY_ADJUDICATION_FAILURE');};
assert.throws(()=>engine.completedStageCompatibility(compatible),/INJECTED_HISTORY_ADJUDICATION_FAILURE/);
delete r.runtime.__historyCompatibilityStage;
adjudications=0;r.runtime.__historyAdjudication=()=>{adjudications++;};
assert.equal(engine.completedStageCompatibility(compatible),true);
assert.equal(adjudications,1,'HISTORY_ADJUDICATION_EXCEPTION_ORACLE: retry must recompute failed adjudication');
delete r.runtime.__historyAdjudication;
cases.push({caseId:'HISTORY-COMPLETED-ADJUDICATION-FAILED-EVALUATION',result:'PASS',freshSuccessfulRetry:true});
const scoped=copy(accepted),projectionCounts=new Map(),payloadIds=new WeakMap();let payloadSerial=0;
engine.recordHumanInputVersion(scoped,['JOB_TITLE'],'SYNTHETIC_VERIFIER');
r.runtime.__historyInputProjection=(payload,stage)=>{if(!payloadIds.has(payload))payloadIds.set(payload,++payloadSerial);const key=payloadIds.get(payload)+':'+stage;projectionCounts.set(key,(projectionCounts.get(key)||0)+1);};
engine.gate(scoped.activeStage,scoped);
const projectionCalls=[...projectionCounts.values()].reduce((sum,n)=>sum+n,0);
console.error(JSON.stringify({caseId:'HISTORY-INPUT-SCOPE-COST',projectionCalls,distinctProjections:projectionCounts.size,inputVersions:scoped.projectData.inputVersions.length}));
assert.ok(projectionCounts.size>0,'The gate must actually inspect recorded input payloads.');
assert.equal(projectionCalls,projectionCounts.size,'HISTORY_INPUT_SCOPE_COST_ORACLE: one synchronous gate must project each distinct immutable input/stage once, not once per scope consumer');
delete r.runtime.__historyInputProjection;
cases.push({caseId:'HISTORY-INPUT-SCOPE-COST',result:'PASS',projectionCalls,distinctProjections:projectionCounts.size});
// Same IDs/revision are deliberately retained here: cache validity cannot be
// inferred from declared metadata when a saved payload changed or was corrupted.
const freshProjections=[];
r.runtime.__historyInputProjection=(payload,stage)=>freshProjections.push({title:payload.JOB_TITLE,stage});
r.runtime.__retainInputScopeFault=faultMode==='retain-input-scope';
engine.gate(scoped.activeStage,scoped);
freshProjections.length=0;
const changedPayload=scoped.projectData.inputVersions.at(-1).payload;
changedPayload.JOB_TITLE='Changed retained input under unchanged declared version';
engine.gate(scoped.activeStage,scoped);
assert.ok(freshProjections.some(row=>row.title===changedPayload.JOB_TITLE),'HISTORY_INPUT_SCOPE_FRESH_ORACLE: a later validation must re-read changed payloads even when IDs, version and revision did not change');
delete r.runtime.__retainInputScopeFault;
cases.push({caseId:'HISTORY-INPUT-SCOPE-FRESH-EVALUATION',result:'PASS',recomputedProjections:freshProjections.length});
let projectionSteps=0;
r.runtime.__historyInputProjection=()=>{if(++projectionSteps===2)throw new Error('INJECTED_INPUT_PROJECTION_FAILURE');};
assert.throws(()=>engine.gate(scoped.activeStage,scoped),/INJECTED_INPUT_PROJECTION_FAILURE/);
freshProjections.length=0;
r.runtime.__historyInputProjection=(payload,stage)=>freshProjections.push({title:payload.JOB_TITLE,stage});
engine.gate(scoped.activeStage,scoped);
assert.equal(freshProjections.length,projectionCounts.size,'HISTORY_INPUT_SCOPE_EXCEPTION_ORACLE: a failed validation must discard all cached input projections before retry');
delete r.runtime.__historyInputProjection;
cases.push({caseId:'HISTORY-INPUT-SCOPE-FAILED-EVALUATION',result:'PASS',retryRecomputedAllProjections:true});
// Recalculation projects all reachable gates from the same canonical records.
// It must not repeat complete-inventory adjudication for every stage consumer.
const recalculated=copy(accepted);let recalculationAdjudications=0;
r.runtime.__historyAdjudication=()=>{recalculationAdjudications++;};
engine.recalculate(recalculated);
console.error(JSON.stringify({caseId:'HISTORY-RECALCULATION-ADJUDICATION-COST',adjudications:recalculationAdjudications,completedStages:Object.values(recalculated.stages).filter(stage=>stage.status==='COMPLETE').length}));
assert.equal(recalculationAdjudications,1,'HISTORY_RECALCULATION_ADJUDICATION_COST_ORACLE: one synchronous stage projection must adjudicate its immutable result inventory once, not once per gate');
cases.push({caseId:'HISTORY-RECALCULATION-ADJUDICATION-COST',result:'PASS',adjudications:recalculationAdjudications});
const inventoryNames=['verification','deterministicResults','meaningResults','adversarialResults','representationInspections','preflightRecords','confirmationRecords','processAudits','productAudits','regressionExecutions','products'];
const inventory=project=>Object.fromEntries(inventoryNames.map(name=>[name,copy(project.projectData[name]||[])]));
const stageProjection=project=>{const stages=copy(project.stages);for(const stage of Object.values(stages))if(stage.gate?.checkedAt){assert.ok(Number.isFinite(Date.parse(stage.gate.checkedAt)),'Gate checks require a real timestamp.');delete stage.gate.checkedAt;}return stages;};
const beforeRecalculationInventory=inventory(recalculated),beforeStageProjection=stageProjection(recalculated);
recalculationAdjudications=0;engine.recalculate(recalculated);
assert.equal(recalculationAdjudications,1,'HISTORY_RECALCULATION_FRESH_ORACLE: every separate recalculation must freshly adjudicate the actual canonical inventory');
assert.deepEqual(inventory(recalculated),beforeRecalculationInventory,'Projection must preserve canonical result records.');
assert.deepEqual(stageProjection(recalculated),beforeStageProjection,'Unchanged canonical inputs must preserve stage projection.');
recalculated.projectData.stageConfirmations[0].confirmed=false;
recalculationAdjudications=0;engine.recalculate(recalculated);
assert.equal(recalculationAdjudications,1,'HISTORY_RECALCULATION_FRESH_ORACLE: unchanged IDs/revision do not authorize a stale receipt');
assert.notEqual(recalculated.stages[1].status,'COMPLETE','Removing current confirmation must block downstream progression.');
recalculated.projectData.stageConfirmations[0].confirmed=true;
r.runtime.__historyCompatibilityStage=stage=>{if(stage===2)throw new Error('INJECTED_RECALCULATION_ADJUDICATION_FAILURE');};
assert.throws(()=>engine.recalculate(recalculated),/INJECTED_RECALCULATION_ADJUDICATION_FAILURE/);
delete r.runtime.__historyCompatibilityStage;
recalculationAdjudications=0;engine.recalculate(recalculated);
assert.equal(recalculationAdjudications,1,'HISTORY_RECALCULATION_EXCEPTION_ORACLE: retry must discard failed stage-projection adjudication');
assert.deepEqual(stageProjection(recalculated),beforeStageProjection,'Corrected confirmation and retry must restore the matching complete projection.');
assert.deepEqual(inventory(recalculated),beforeRecalculationInventory);
delete r.runtime.__historyAdjudication;
cases.push({caseId:'HISTORY-RECALCULATION-FRESH-AND-FAILED-EVALUATION',result:'PASS',unchangedIdentityFresh:true,changedConfirmationBlocks:true,exceptionRetryFresh:true,canonicalInventoryPreserved:true});
// A custom evaluator may change a payload between reads, unlike the installed
// synchronous projection. Neither unchanged IDs nor an outer calculation may
// authorize reusing its earlier digest. Exercise the actual existing kernel.
const custom=copy(accepted),customReads=[];
engine.recordHumanInputVersion(custom,['JOB_TITLE'],'SYNTHETIC_VERIFIER');
const customPayload=custom.projectData.inputVersions.at(-1).payload;
r.runtime.__historyInputProjection=payload=>customReads.push(payload.JOB_TITLE);
let customCalled=false;
r.runtime.__historyRecalculateKernel(custom,{
 evaluateGate:(stage,project)=>{
  customCalled=true;engine.inputVersionForStage(project,stage);
  customPayload.JOB_TITLE='Custom evaluator changed the actual retained payload';
  customReads.length=0;engine.inputVersionForStage(project,stage);
  assert.ok(customReads.includes(customPayload.JOB_TITLE),'HISTORY_RECALCULATION_CUSTOM_ORACLE: a custom evaluator must re-read changed payloads within its calculation');
  return {complete:false,blocked:true,reasons:['Controlled custom evaluation stops progression.']};
 },
 nextAction:()=>({actionType:'BLOCKED',heading:'Controlled custom evaluation'})
});
assert.equal(customCalled,true,'The custom evaluator must actually execute.');
delete r.runtime.__historyInputProjection;
const customContinuation=copy(accepted);let customAdjudications=0;
r.runtime.__historyAdjudication=()=>customAdjudications++;
r.runtime.__historyRecalculateKernel(customContinuation,{nextAction:(project,stage)=>engine.operationalNextAction(project,stage)});
assert.ok(customAdjudications>1,'HISTORY_RECALCULATION_CUSTOM_ORACLE: custom continuation callbacks remain outside the installed projection reuse contract');
delete r.runtime.__historyAdjudication;
cases.push({caseId:'HISTORY-RECALCULATION-CUSTOM-CALLBACKS',result:'PASS',changedPayloadRead:true,customContinuationAdjudications:customAdjudications});
const history=await store.historyList(p.job.JOB_ID);
assert.equal(history.retainedFileBytes,Object.values((await store.metaGet('recovery:'+p.job.JOB_ID)).files).reduce((n,file)=>n+file.byteSize,0),'The retained file accounting must match distinct file bytes.');
// Only a measured budget overrun should identify duplicate canonical content.
assert.ok(Number.isSafeInteger(history.compressedProjectBytes)&&history.compressedProjectBytes>0,'HISTORY_CANONICAL_MEASUREMENT_ORACLE: expected a positive snapshot byte count.');
assert.ok(history.compressedProjectBytes<=capacity,'HISTORY_CANONICAL_CAPACITY_ORACLE: canonical sharing used '+history.compressedProjectBytes+' snapshot bytes, exceeding the '+capacity+' byte budget.');
cases.push({caseId:'HISTORY-CANONICAL-PROGRESSION',result:'PASS',changes,checkpoints:history.entries.length,compressedProjectBytes:history.compressedProjectBytes,retainedFileBytes:history.retainedFileBytes});
for(const point of versions){const restored=await store.restoreCheckpoint(p.job.JOB_ID,point.id,{expectedProjectRevision:p.revision});p=restored.project;assert.deepEqual(p.job,point.project.job);assert.deepEqual(p.projectData,point.project.projectData);}
cases.push({caseId:'HISTORY-CANONICAL-EXACT-RESTORATION',result:'PASS',versions:versions.length});
const backup=await store.exportPackage(p.job.JOB_ID),fresh=make();fresh.runtime.__historyDecodedParts=[];
let imported=await fresh.store.importPackage(backup);
const observations=Array.from(fresh.runtime.__historyDecodedParts),unique=new Map(observations.map(part=>[part.sha256,part])),decodedBytes=observations.reduce((n,part)=>n+part.byteSize,0),distinctBytes=[...unique.values()].reduce((n,part)=>n+part.byteSize,0);
console.error(JSON.stringify({caseId:'HISTORY-IMPORT-SHARED-CONTENT-COST',decodings:observations.length,distinctContents:unique.size,decodedBytes,distinctBytes,versions:versions.length}));
assert.equal(observations.length,unique.size,'HISTORY_IMPORT_SHARED_CONTENT_ORACLE: complete backup restoration must decode each distinct immutable content once per import, rather than multiply decoding by retained version count');
assert.equal(decodedBytes,distinctBytes);
cases.push({caseId:'HISTORY-IMPORT-SHARED-CONTENT-COST',result:'PASS',decodings:observations.length,distinctContents:unique.size,decodedBytes,distinctBytes});
delete fresh.runtime.__historyDecodedParts;
for(const point of versions){const restored=await fresh.store.restoreCheckpoint(p.job.JOB_ID,point.id,{expectedProjectRevision:imported.revision});imported=restored.project;assert.deepEqual(copy(imported.job),point.project.job);assert.deepEqual(copy(imported.projectData),point.project.projectData);}
cases.push({caseId:'HISTORY-CANONICAL-EXPORTED-BYTES',result:'PASS',versions:versions.length,backupBytes:backup.size});
// A repeated part is reusable only with the exact promised size. Re-sign the
// enclosing checkpoint and archive consistently, leaving one size conflict as
// the sole violation. The importer must reject before any durable mutation.
const archive=JSON.parse(gunzipSync(Buffer.from(await backup.arrayBuffer())).toString('utf8'));
// The shared content is any retained file of a complete version: a value
// part, or one segment of a segmented (/2) array.
const partFiles=parts=>(parts?.entries||[]).flatMap(part=>part.segments?part.segments:[part]);
const referencedRoots=new Set(archive.recovery.entries.map(entry=>entry.projectReference?.checkpointId).filter(Boolean)),seenParts=new Set();let changedEntry,changedPart;
for(const entry of archive.recovery.entries){
 if(!entry.projectReference&&!referencedRoots.has(entry.id))for(const part of partFiles(entry.projectParts))if(seenParts.has(part.sha256)){changedEntry=entry;changedPart=part;break;}
 for(const part of partFiles(entry.projectParts))seenParts.add(part.sha256);
}
assert.ok(changedEntry&&changedPart,'The negative control needs a later complete version sharing earlier verified content.');
const archivedSnapshot=archive.artifacts.find(file=>file.archiveKind==='RECOVERY_SNAPSHOT'&&file.checkpointId===changedEntry.id);
const snapshot=JSON.parse(gunzipSync(Buffer.from(archivedSnapshot.base64,'base64')).toString('utf8'));
const snapshotPart=partFiles(snapshot.projectParts)[partFiles(changedEntry.projectParts).indexOf(changedPart)];
assert.equal(snapshotPart.sha256,changedPart.sha256);snapshotPart.byteSize++;changedPart.byteSize++;
const sign=value=>{delete value.packageSha256;value.packageSha256=r.runtime.closedLoopHash.sha256Value(copy(value));return gzipSync(Buffer.from(JSON.stringify(value)));};
const snapshotBytes=sign(snapshot),snapshotSha256=createHash('sha256').update(snapshotBytes).digest('hex');
changedEntry.byteSize=snapshotBytes.length;changedEntry.sha256=snapshotSha256;
archivedSnapshot.base64=snapshotBytes.toString('base64');archivedSnapshot.byteSize=snapshotBytes.length;archivedSnapshot.sha256=snapshotSha256;
const declaredSnapshot=archive.packageManifest.artifacts.find(file=>file.artifactId===archivedSnapshot.artifactId);
assert.ok(declaredSnapshot);declaredSnapshot.byteSize=snapshotBytes.length;declaredSnapshot.sha256=snapshotSha256;
archive.recovery.compressedProjectBytes=archive.recovery.entries.reduce((n,entry)=>n+entry.byteSize,0);
const invalidBackup=new Blob([sign(archive)],{type:'application/gzip'}),rejected=make();
const frozenRows=()=>new Map([...rejected.rows].map(([name,rows])=>[name,new Map([...rows].map(([key,row])=>[key,rejected.copy(row)]))]));
const beforeRejected=frozenRows();
await assert.rejects(()=>rejected.store.importPackage(invalidBackup),error=>['HISTORY_VERSION_MISMATCH','HISTORY_FILE_INTEGRITY_FAILED'].includes(error.code),'HISTORY_IMPORT_PART_SIZE_ORACLE: sharing cannot accept a conflicting retained-content size');
assert.deepEqual(frozenRows(),beforeRejected,'An invalid retained version cannot partially import project, history or files.');
const corrected=await rejected.store.importPackage(backup);assert.equal(corrected.job.JOB_ID,p.job.JOB_ID);
cases.push({caseId:'HISTORY-IMPORT-SHARED-SIZE-CONFLICT',result:'PASS',failedImportPreservesAllRows:true,correctedImport:'PASS'});

// The History state names each complete version's parts by digest; the
// immutable snapshot record keeps the parts themselves.
const state=await store.metaGet('recovery:'+p.job.JOB_ID),records=await Promise.all(state.entries.map(entry=>store.metaGet('recovery:'+p.job.JOB_ID+':snapshot:'+entry.id))),part=records.flatMap(record=>record?.projectParts?.entries||[]).find(part=>JSON.stringify(part.path)===JSON.stringify(['job','EXACT_USER_OBJECTIVE_VERBATIM']));
assert.ok(part,'The retained input must have exact-byte custody.');
const key='recovery:'+p.job.JOB_ID+':bytes:'+part.sha256,original=r.rows.get('meta').get(key),before=copy(await store.readProject(p.job.JOB_ID)),beforeHistory=copy(await store.historyList(p.job.JOB_ID));
for(const failure of ['missing','corrupt']){
 if(failure==='missing')r.rows.get('meta').delete(key);else {const altered=copy(original);const bytes=new Uint8Array(await original.value.blob.arrayBuffer());bytes[0]^=1;altered.value.blob=new Blob([bytes]);r.rows.get('meta').set(key,altered);}
 await assert.rejects(()=>store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:p.revision}),error=>error.code==='HISTORY_FILE_INTEGRITY_FAILED');
 await assert.rejects(()=>store.saveCheckpoint(p.job.JOB_ID,{expectedProjectRevision:p.revision,view:copy({activeStage:1,activeView:'Workflow',drafts:{note:{value:'Unsaved view'}}})}),error=>error.code==='HISTORY_FILE_INTEGRITY_FAILED');
 assert.deepEqual(await store.readProject(p.job.JOB_ID),before);assert.deepEqual(await store.historyList(p.job.JOB_ID),beforeHistory);
 r.rows.get('meta').set(key,original);
 assert.equal((await store.readHistoryView(p.job.JOB_ID,start)).activeStage,1);
 cases.push({caseId:'HISTORY-CANONICAL-'+failure.toUpperCase()+'-CONTENT',result:'PASS',failedRestorationAndSavePreserveState:true,correctedBytesAllowRead:true});
}
r.runtime.__closedLoopStorageFault='during-history-write';
const next=copy(p);next.job.JOB_TITLE='Interrupted correction';engine.recordHumanInputVersion(next,['JOB_TITLE'],'SYNTHETIC_VERIFIER');engine.recalculate(next);
await assert.rejects(()=>store.writeProject(next,{expectedProjectRevision:p.revision}),error=>error.code==='INJECTED_STORAGE_FAILURE');
r.runtime.__closedLoopStorageFault=null;assert.deepEqual(await store.readProject(p.job.JOB_ID),before);assert.deepEqual(await store.historyList(p.job.JOB_ID),beforeHistory);
cases.push({caseId:'HISTORY-CANONICAL-ATOMIC-FAILURE',result:'PASS'});
console.log(JSON.stringify({smallPartAllocation,segmentedParts,synthetic:true,actualBrowser:false,productionByteCapacityTested:false,implementationFault:faultMode||null,sourceSha256:createHash('sha256').update(source).digest('hex'),measuredSnapshotBudget:capacity,cases},null,2));
