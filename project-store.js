(()=>{
'use strict';

// The same store owns transactions in either execution context. The worker
// imports the existing authorities; it does not implement another data model.
const STORE_SCRIPT_URL=typeof document!=='undefined'?document.currentScript?.src:null;
const STORE_WORKER=typeof document==='undefined'&&typeof importScripts==='function'&&new URLSearchParams(globalThis.location?.search||'').get('storeWorker')==='1';
const ARCHIVE_PARSER_WORKER=STORE_WORKER&&new URLSearchParams(globalThis.location.search).get('archiveParser')==='1';
const STORE_BUILD_ID=(STORE_SCRIPT_URL?new URL(STORE_SCRIPT_URL).searchParams.get('v'):STORE_WORKER?new URLSearchParams(globalThis.location.search).get('v'):null)||'UNMANIFESTED_LOCAL_RUNTIME';
// The window and its storage worker are one writer. A delayed notification of
// that writer's own verified commit must not revoke its receiving-side proof.
const STORE_CONTEXT_ID=(STORE_WORKER?new URLSearchParams(globalThis.location.search).get('storeContext'):null)||crypto.randomUUID();
if(STORE_WORKER){const query=globalThis.location.search;importScripts(...['workbook.js','hash.js','byte-page-codec.js','byte-page-codec-v2.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'].map(file=>file+query));}

const DB_NAME='closed-loop-reliability';
const DB_VERSION=4;
const PROJECTS='projects';
const ARTIFACTS='artifacts';
const META='meta';
const LEGACY_KEYS=Object.freeze(['closed-loop-reliability-projects-v4','closed-loop-reliability-projects-v3','closed-loop-reliability-projects-v2','closed-loop-reliability-projects']);
const STORE_KEY=LEGACY_KEYS[0];
const hash=globalThis.closedLoopHash;
const clone=value=>{const copy=value===undefined?undefined:(typeof structuredClone==='function'?structuredClone(value):JSON.parse(JSON.stringify(value)));globalThis.closedLoopPromptEngine?.copyRetainedPromptContextFiles?.(value,copy);return copy;};
// Readiness uses verified bytes from this storage context, never a persisted
// success flag. Entries expire on observed byte changes and across tab changes.
let artifactCustody=new Map();
// Private observations belong to the exact returned row and immutable Blob.
// They are never persisted or accepted from caller-supplied metadata.
const artifactReadObservations=new WeakMap();
let custodyEpoch=0;
const custodyInvalidations=new Map();
const custodyKey=(jobId,artifactId)=>JSON.stringify([String(jobId),String(artifactId)]);
function forgetArtifactCustody(jobId,artifactId=null){custodyInvalidations.set(String(jobId),++custodyEpoch);for(const [key,value] of artifactCustody)if(value.jobId===String(jobId)&&(artifactId===null||value.artifactId===String(artifactId)))artifactCustody.delete(key);}
async function observeArtifactCustody(row,observedEpoch=custodyEpoch,publishCustody=true){
 const key=custodyKey(row.jobId,row.artifactId);if(publishCustody)artifactCustody.delete(key);
 if(!(row.blob instanceof Blob))return;
 const sha256=await hash.sha256Bytes(row.blob);
 if(row.blob.size!==row.byteSize||sha256!==row.sha256)return;
 artifactReadObservations.set(row,{blob:row.blob,sha256,byteSize:row.blob.size});
 if(!publishCustody||(custodyInvalidations.get(String(row.jobId))||0)>observedEpoch)return;
 artifactCustody.set(key,{jobId:String(row.jobId),artifactId:String(row.artifactId),filename:row.filename,byteSize:row.blob.size,sha256});
}
async function observedArtifactDigest(row){
 const observed=artifactReadObservations.get(row);
 if(observed&&observed.blob===row.blob&&observed.byteSize===row.blob.size&&observed.byteSize===row.byteSize&&observed.sha256===row.sha256)return observed.sha256;
 return hash.sha256Bytes(row.blob);
}
async function hydrateLegacyRunPromptContexts(project,recoveryArtifacts=null){
 const prompts=globalThis.closedLoopPromptEngine,jobId=projectIdentity(project),texts=new Map(),observedEpoch=custodyEpoch,recoveryFiles=recoveryArtifacts&&new Map(recoveryArtifacts.map(row=>[row.artifactId,row]));
 // Historical independence is assessed from the generation-time bytes. Read
 // only the legacy run carriers that need those bytes, once per exact digest
 // and length in this observation; never reconstruct them from today's state.
 for(const record of project.projectData?.generatedPrompts||[]){
  if(!prompts.requiresRetainedRunContext(record))continue;
  const files=[];let unavailable=false;
  for(const identity of record.contextManifest.promptContext.attachments){
   const key=JSON.stringify([identity.sha256,identity.byteSize]);
   if(!texts.has(key)){
    try{
     const file=recoveryFiles?await verifyPromptContextFile(identity,jobId,recoveryFiles.get(promptContextArtifactId(jobId,identity))):await readPromptContextFile(record,jobId,identity.path),bytes=await hash.readWithDeadline(file.blob.arrayBuffer(),'Reading saved instruction context');
     let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw storageError('Exact saved context bytes are not valid UTF-8.','PROMPT_CONTEXT_INTEGRITY_FAILED');}
     texts.set(key,text);
    }catch(error){if(!['PROMPT_CONTEXT_INTEGRITY_FAILED','PROMPT_CONTEXT_NOT_AUTHORIZED'].includes(error.code))throw error;texts.set(key,null);}
   }
   const text=texts.get(key);if(text===null){unavailable=true;break;}files.push({...identity,text});
  }
  if(!unavailable&&(custodyInvalidations.get(String(jobId))||0)<=observedEpoch){try{prompts.retainPromptContextFiles(record,files);}catch(error){if(error.code!=='PROMPT_CONTEXT_INTEGRITY_FAILED')throw error;}}
 }
}
async function observeProjectArtifactCustody(project){
 const engine=globalThis.closedLoopWorkflowEngine,jobId=projectIdentity(project);
 forgetArtifactCustody(jobId);
 // Reobserve current files and the exact retained attachments still used by
 // active canonical evidence. Historical failing executions keep their own
 // compatible scope; refreshing current custody must not erase that evidence.
 // Legacy run contexts use their exact saved reader below. Unrelated history
 // files remain verified only when their owning operation requests them.
 const artifactIds=projectCustodySelection(project,engine);
 for(const artifactId of artifactIds){try{await getArtifact(artifactId);}catch(error){if(!['ARTIFACT_BYTE_REFERENCE_INVALID','ARTIFACT_BYTES_UNAVAILABLE','ARTIFACT_LEGACY_BYTES_INVALID'].includes(error.code))throw error;/* Canonical metadata remains usable; missing/corrupt bytes confer no custody. Explicit reads and recovery diagnostics retain the precise failure. */}}
 observedCustodyArtifacts.set(project,[...artifactIds]);
 await hydrateLegacyRunPromptContexts(project);
}
// The artifact ids an observation of this project value rereads, in order and
// distinct. Synchronous: it reads only the value (its records, scopes and
// record digests, and the deferred states with requireBytes:false), never
// custody, bytes or the clock, and dispatches only through the root validator
// exports.
function projectCustodySelection(project,engine=globalThis.closedLoopWorkflowEngine){
 const artifactIds=new Set(engine.recordsForCurrentScope(project,'artifacts').map(record=>engine.recordId(record,'artifacts')));
 // Explicitly retained supplied input is still a current authorized input after
 // an objective correction. Reuse the intake owner rather than requiring its
 // immutable original input scope to change or a manual file read to restore it.
 for(const artifact of engine.currentAuthorizedInputArtifacts(project))artifactIds.add(engine.recordId(artifact,'artifacts'));
 // A withdrawn supplied original is retained privately by its exact typed
 // correction and owning history event. Reverify those bytes on both sides of
 // the save; observing the prior revision must not change next-state custody.
 for(const change of project.projectData?.userEntered?.suppliedInputChanges||[]){
  if(change?.schema!=='closed-loop-supplied-input-change/1'||change.action!=='WITHDRAW'||typeof change.artifactId!=='string'||!/^[a-f0-9]{64}$/.test(change.sha256||''))continue;
  const originals=(project.projectData.artifacts||[]).filter(row=>engine.recordId(row,'artifacts')===change.artifactId&&Number(row.stage)===1&&engine.recordValue(row,'FILENAME')===change.filename&&engine.recordValue(row,'SHA256')===change.sha256),events=(project.projectData.history||[]).filter(event=>event.eventId===change.historyEventId&&event.type==='STAGE_ONE_SUPPLIED_INPUT_WITHDRAWN'&&Number(event.stage)===1&&event.artifactId===change.artifactId&&event.replacementArtifactId===change.replacementArtifactId&&event.reason===change.reason&&event.operatorLabel===change.operatorLabel);
  if(originals.length===1&&events.length===1&&typeof change.reason==='string'&&change.reason.trim()&&typeof change.operatorLabel==='string'&&change.operatorLabel.trim())artifactIds.add(change.artifactId);
 }
 for(const evidence of engine.records(project,'evidenceRecords')){
   const scope=evidence.scope,evidenceId=engine.recordId(evidence,'evidenceRecords');
   if(!scope||!Object.keys(scope).length||engine.timingCurrentRecord(project,'evidenceRecords',evidenceId,scope).truth!=='TRUE')continue;
   const artifactId=String(engine.recordValue(evidence,'ATTACHMENT_ID')||evidence.relationships?.ATTACHMENT_ID||'');
   if(artifactId&&engine.timingCurrentRecord(project,'artifacts',artifactId,scope).truth==='TRUE')artifactIds.add(artifactId);
 }
 // A deferred receipt can remain authoritative for unchanged material work
 // after an unrelated candidate freeze. Resolve only its exact preserved
 // application-issued report attachment, then rehash the actual stored bytes.
 for(const receipt of engine.records(project,'regressionExecutions')){
  const reference=engine.deferredReceiptAttachmentState(project,receipt,{requireBytes:false});
  if(reference.allowed)artifactIds.add(reference.attachmentId);
 }
 // A confirmed exact definition correction can retain its original negative
 // fixture under the owner-published immutable input binding. Rehydrate only
 // those exact typed members; cached metadata never establishes byte custody.
 for(const family of ['failureTests','regressions'])for(const subject of engine.records(project,family)){
  const raw=(project.projectData.rawResponses||[]).find(row=>row.rawResponseId===subject.rawResponseId),prompt=raw&&(project.projectData.generatedPrompts||[]).find(row=>(row.instructionId||row.promptId)===raw.promptInstructionId);
  for(const entry of prompt?.contextManifest?.deferredDefinitionCorrectionInputs?.records||[])if(entry.family==='artifacts'&&engine.deferredDefinitionCorrectionInputState(project,prompt,'artifacts',entry.recordId,{subject,requireBytes:false}).allowed)artifactIds.add(entry.recordId);
 }
 return [...artifactIds];
}
// The artifacts each project value's custody observation reread, in order.
const observedCustodyArtifacts=new WeakMap(),CUSTODY_UNAVAILABLE_CODES=Object.freeze(['ARTIFACT_BYTE_REFERENCE_INVALID','ARTIFACT_BYTES_UNAVAILABLE','ARTIFACT_LEGACY_BYTES_INVALID']);
function artifactCustodyState(identity){
 const verified=artifactCustody.get(custodyKey(identity.jobId,identity.artifactId));
 const state=verified&&['jobId','artifactId','filename','byteSize','sha256'].every(key=>verified[key]===identity[key])?'TRUE':'UNKNOWN';
 for(const record of writeDerivationRecords)recordCustodyAnswer(record,identity,state);
 return state;
}
// A write's derivation records every custody answer it reads, in order, and
// whether it derived its subject strictly. A root certificate carries that
// derivation only while each answer is reproduced by the root's own
// byte-verified artifacts (see writeDerivationReproduced). Only a plain data
// identity with primitive fields can be asked again; any other voids it.
const writeDerivationRecords=[];
const CUSTODY_IDENTITY_FIELDS=Object.freeze(['jobId','artifactId','filename','byteSize','sha256']);
function recordCustodyAnswer(record,identity,state){
 if(!record.reproducible)return;
 if(!identity||typeof identity!=='object'||!verifiedGraphNodes(identity)){record.reproducible=false;return;}
 const answer={state};
 for(const key of CUSTODY_IDENTITY_FIELDS){const value=identity[key];if(value!==undefined&&value!==null&&!['string','number','boolean'].includes(typeof value)){record.reproducible=false;return;}answer[key]=value;}
 record.answers.push(Object.freeze(answer));
}
// Runs a write's synchronous validation with a custody record for subject.
function withWriteDerivationRecord(subject,validate){
 const record={subject,answers:[],reproducible:true,strict:false};writeDerivationRecords.push(record);
 try{validate();}finally{writeDerivationRecords.splice(writeDerivationRecords.indexOf(record),1);}
 return record;
}
// The derivation a write carries to its root: the strict default derivation of
// the exact subject, every custody answer it read, no retained run context and
// the time after it, under the validators that are unchanged on both sides.
function writeDerivationBinding(record,validators){
 if(!record?.reproducible||!record.strict||!validators||!rootValidatorsUnchanged(validators))return null;
 if((record.subject?.projectData?.generatedPrompts||[]).some(prompt=>globalThis.closedLoopPromptEngine.requiresRetainedRunContext(prompt)))return null;
 return Object.freeze({validators,answers:Object.freeze([...record.answers]),at:Date.now()});
}
// Each TRUE answer names one of these artifact descriptors exactly.
function writeDerivationArtifactsRetained(derivation,artifacts){
 return Array.isArray(artifacts)&&derivation.answers.every(answer=>answer.state!=='TRUE'||artifacts.some(row=>CUSTODY_IDENTITY_FIELDS.every(key=>row?.[key]===answer[key])));
}
// The custody a checkpoint derives a root under (live custody overlaid with the
// root's own byte-verified artifacts, or the commit's observation of the root
// chosen by recoveryDerivationCustody; for in-session History, observed, the
// same choice computed in the caller's turn by observedHistoryCustody) answers
// every recorded query identically, and every TRUE answer comes from one of
// those artifacts.
function writeDerivationReproduced(derivation,rootArtifacts,observed=null){
 if(!derivation||!writeDerivationArtifactsRetained(derivation,rootArtifacts))return false;
 const custody=observed||recoveryDerivationCustodies.get(rootArtifacts)||(action=>withVerifiedRecoveryCustody(rootArtifacts,action));
 return custody(()=>derivation.answers.every(answer=>artifactCustodyState(Object.fromEntries(CUSTODY_IDENTITY_FIELDS.map(key=>[key,answer[key]])))===answer.state));
}
function withVerifiedRecoveryCustody(artifacts,action){
 // Call only after every supplied immutable Blob has passed its size/hash check.
 const previous=artifactCustody;artifactCustody=new Map(previous);
 for(const row of artifacts)artifactCustody.set(custodyKey(row.jobId,row.artifactId),{jobId:String(row.jobId),artifactId:String(row.artifactId),filename:row.filename,byteSize:row.byteSize,sha256:row.sha256});
 try{return action();}finally{artifactCustody=previous;}
}
// The overlay of withVerifiedRecoveryCustody restricted, for this job, to the
// artifacts an observation of its value selects: every other answer for the
// job is forgotten, as observeProjectArtifactCustody forgets it.
function withObservedRecoveryCustody(jobId,selected,artifacts,action){
 // Call only after every supplied immutable Blob has passed its size/hash check.
 const previous=artifactCustody,job=String(jobId);artifactCustody=new Map([...previous].filter(([,value])=>value.jobId!==job||selected.has(value.artifactId)));
 for(const row of artifacts)if(String(row.jobId)===job&&selected.has(String(row.artifactId)))artifactCustody.set(custodyKey(row.jobId,row.artifactId),{jobId:String(row.jobId),artifactId:String(row.artifactId),filename:row.filename,byteSize:row.byteSize,sha256:row.sha256});
 try{return action();}finally{artifactCustody=previous;}
}
// A write derives its projection receipt under the application's observation
// of the value (observeProjectArtifactCustody forgets the job's custody, then
// rereads only the artifacts it selects), so a stored artifact outside that
// selection, such as a superseded file, is recorded UNKNOWN. The overlay of
// every root artifact then contradicts the receipt and no checkpoint of that
// root can derive it strictly. When the overlay contradicts the receipt's
// recorded custody answers and the same overlay restricted to the selection of
// this commit's own observation of the equal value reproduces every one of
// them, return a custody runner for that restricted overlay; otherwise null:
// the overlay applies, as before. Either way the complete derivation and every
// comparison run, and every TRUE answer is live or verified in this commit.
const recoveryDerivationCustodies=new WeakMap();
function recordedCustodyAnswerReproduced(entry){
 if(!entry||typeof entry!=='object'||Array.isArray(entry)||!['TRUE','UNKNOWN'].includes(entry.availability))return false;
 const identity={};
 for(const key of CUSTODY_IDENTITY_FIELDS){const value=entry[key];if(value!==undefined&&value!==null&&!['string','number','boolean'].includes(typeof value))return false;identity[key]=value;}
 return artifactCustodyState(identity)===entry.availability;
}
function recoveryDerivationCustody(project,observed,artifacts){
 const custody=observedRecoveryCustody(project,observedCustodyArtifacts.get(observed),artifacts);
 if(custody)recoveryDerivationCustodies.set(artifacts,custody);return custody;
}
// The same choice for a given selection, returned and never registered: its
// caller uses it in its own synchronous turn.
function observedRecoveryCustody(project,selection,artifacts){
 const recorded=project?.projectData?.applicationProjection?.inputObservations?.artifactCustody,jobId=projectIdentity(project);
 if(!Array.isArray(selection)||!Array.isArray(recorded)||!jobId||!Array.isArray(artifacts))return null;
 const selected=new Set(selection.map(String)),reproduced=()=>recorded.every(recordedCustodyAnswerReproduced);
 if(withVerifiedRecoveryCustody(artifacts,reproduced)||!withObservedRecoveryCustody(jobId,selected,artifacts,reproduced))return null;
 return action=>withObservedRecoveryCustody(jobId,selected,artifacts,action);
}
// In-session History pairs (the store worker's own writes and checkpoints,
// never an import). A History read decides with the overlay of every
// byte-verified artifact, exactly as before. A version whose receipt was
// derived under the application's observation of its value is then not strict
// under that overlay, so its pair would never serve an import. After that
// overlay check of the same value returned without refusing, in the same
// operation and synchronous turn, the pair alone may be derived again under
// the custody the version's first checkpoint commit derives it under: the
// overlay restricted to projectCustodySelection of the value, when that
// reproduces every recorded answer of the receipt (observedRecoveryCustody).
// Only a verdict {at} leaves these helpers; the mint re-checks the proof
// inputs and validators. Null here (validators changed, no such custody, any
// error) leaves the overlay's outcome.
function observedHistoryCustody(project,artifacts,validators){
 try{
  if(!(validators&&rootValidatorsUnchanged(validators)))return null;
  return observedRecoveryCustody(project,projectCustodySelection(project),artifacts);
 }catch{return null;/* The overlay outcome stands. */}
}
// The imported revision's projection (importPackage). It runs after the
// overlay steps, which are unchanged and first: the package project passed or
// was tolerated by the full-overlay recovery check (activeCompat), and the new
// revision was derived under the overlay of every package artifact and
// returned without refusing. A receipt derived under the application's
// observation of the value records a stored artifact outside that
// observation's selection, such as a superseded file, UNKNOWN; the overlay
// reads it TRUE, so the overlay's revision contradicts the page's own
// observation (projectCustodySelection) and the first read rewrites it as
// 'Readiness refreshed'. When the overlay contradicts the receipt's recorded
// custody answers and the overlay restricted to the selection of the imported
// value reproduces every one of them (observedRecoveryCustody, the commit
// path's chooser, returned and never registered), that value is derived again
// under the restricted overlay: the complete recalculation and
// assertProjectIntegrity, unchanged, in this one synchronous turn, from plain
// data (the value, its selection and the package artifacts the overlay
// holds); nothing is carried. Its TRUE answers are a subset of the overlay's.
// It is kept only when it leaves the saved projection exactly as imported
// (recalculateChangedProjection returns its input). Null (no such custody, a
// changed projection, or any error, refusal included) keeps the overlay's
// revision, exactly as before.
function importObservedProjection(next,artifacts,sourceProjectSha256){
 try{
  const custody=observedRecoveryCustody(next,projectCustodySelection(next),artifacts);
  if(!custody)return null;
  return custody(()=>{const value=recalculateChangedProjection(next,{sourceProjectSha256});if(value!==next)return null;assertProjectIntegrity(value);return value;});
 }catch{return null;/* The overlay path decides. */}
}
// The pair's verdict from one more derived check under that custody, with the
// static receipt the overlay check started from; strictlyCompatibleRoots and
// the static receipt are left as the overlay check left them.
function observedPairDerivation(value,artifacts,validators,staticReceipt){
 const observedCustody=observedHistoryCustody(value,artifacts,validators);if(!observedCustody)return null;
 const at=Date.now();if(staticReceipt)recoveryBodyStaticIntegrity.set(value,staticReceipt);
 try{observedCustody(()=>assertRecoveryCompatibility(value));}catch{/* The overlay outcome stands; nothing is minted strict. */}
 recoveryBodyStaticIntegrity.delete(value);
 return strictlyCompatibleRoots.delete(value)&&rootValidatorsUnchanged(validators)?{at}:null;
}
// The pair's verdict from a write's own strict derivation of the value, under
// the validators it ran under, carried as the root's first checkpoint commit
// would carry it: every recorded custody answer reproduced under that custody,
// every TRUE answer naming one of these byte-verified artifacts. No derived
// check runs.
function observedWriteDerivation(project,artifacts,validators,derivation){
 try{
  if(!derivation||derivation.validators!==validators||project?.projectData?.applicationProjection?.receipt?.derivationId!==globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id)return null;
  const observedCustody=observedHistoryCustody(project,artifacts,validators);
  return observedCustody&&writeDerivationReproduced(derivation,artifacts,observedCustody)&&rootValidatorsUnchanged(validators)?{at:derivation.at}:null;
 }catch{return null;/* The overlay outcome stands. */}
}
try{const changes=new BroadcastChannel('closed-loop-reliability');changes.addEventListener('message',event=>{if(event.data?.jobId&&event.data.contextId!==STORE_CONTEXT_ID)forgetArtifactCustody(event.data.jobId);});changes.unref?.();}catch{}

const projectIdentity=project=>String(project?.job?.JOB_ID||project?.jobId||'').trim();
const projectPickerKey=(project,revision=project?.revision,jobId=projectIdentity(project))=>[jobId,JSON.stringify({title:String(project?.job?.JOB_TITLE||''),revision:Number(revision||0),isRetainedTestProject:Boolean(project?.isRetainedTestProject),retainedSpecRevision:project?.retainedSpecRevision||null,activeView:project?.activeView,activeStage:project?.activeStage})];
const projectPickerSummary=key=>{const data=JSON.parse(key[1]);return {_unloaded:true,job:{JOB_ID:key[0],JOB_TITLE:data.title},revision:data.revision,isRetainedTestProject:data.isRetainedTestProject,retainedSpecRevision:data.retainedSpecRevision,activeView:data.activeView,activeStage:data.activeStage};};
const now=()=>new Date().toISOString();
const fault=phase=>{const configured=globalThis.__closedLoopStorageFault;if(configured===phase||configured?.phase===phase){const error=new Error(`Injected storage failure at ${phase}.`);error.code='INJECTED_STORAGE_FAILURE';throw error;}};
// These are native I/O deadlines, not the delayed UI indicator threshold.
const STORAGE_IO_TIMEOUT_MS=30000;
const STORAGE_WORKER_TIMEOUT_MS=600000;
// A checkpoint verifies dependencies serially inside one atomic transaction.
// Bound time without completed verification progress; native I/O stays bounded.
const STORAGE_CHECKPOINT_TIMEOUT_MS=120000;
// Deadline provenance is private and transaction-specific. Error code strings are public diagnostics,
// so they cannot prove that this exact transaction was already aborted by storageEvent.
const storageDeadlineTransactions=new WeakMap();
function storageEvent(kind,subscribe,transaction=null,timeoutMs=STORAGE_IO_TIMEOUT_MS){
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
    const timer=setTimeout(()=>{
      if(settled)return;
      // Aborting one transaction does not prove that every earlier operation
      // in the operator action was rolled back. Require read-back recovery.
      const error=Object.assign(new Error(`Storage ${kind.toLowerCase()} did not return within ${timeoutMs} ms. Reload and verify the saved project before retrying.`),{code:`STORAGE_${kind}_TIMEOUT`,existingProjectsUnchanged:false});
      if(transaction)storageDeadlineTransactions.set(error,transaction);
      finish(error);try{transaction?.abort();}catch{/* A commit may already have happened; its outcome remains unconfirmed. */}
    },timeoutMs);
    try{subscribe(value=>finish(null,value),error=>finish(error),()=>!settled);}catch(error){finish(error);}
  });
}
const request=req=>storageEvent('REQUEST',(resolve,reject,active)=>{req.onsuccess=()=>{if(active())resolve(req.result);};req.onerror=()=>{if(active())reject(req.error||new Error('IndexedDB request failed.'));};},req.transaction);
const complete=tx=>storageEvent('TRANSACTION',(resolve,reject,active)=>{tx.oncomplete=()=>{if(active())resolve();};tx.onerror=()=>{if(active())reject(tx.error||new Error('IndexedDB transaction failed.'));};tx.onabort=()=>{if(active())reject(tx.error||new Error('IndexedDB transaction aborted.'));};},tx);
const canonicalProject=project=>{const copy={...project};delete copy.projectSha256;return copy;};
// Only parser-owned import or single-checkpoint reconstructions receive a private computation scope.
const importDigestHolders=new WeakMap(),importProjectDigestScopes=new WeakMap(),importDigestPairs=new WeakMap();
function withImportDigestScope(project,callback){const scope=importProjectDigestScopes.get(project);return scope?hash.withCanonicalDigestScope(scope,callback):callback();}
function bindImportDigestScope(project,parts){const holder=importDigestHolders.get(parts);if(!holder)return project;if(holder.privateRead&&(!project||typeof project!=='object'))return project;if(!holder.attempted){holder.attempted=true;holder.scope=hash.createCanonicalDigestScope(canonicalProject(project));}if(holder.scope)importProjectDigestScopes.set(project,holder.scope);return project;}

const projectSha256=project=>hash.sha256Value(canonicalProject(project));
const storageError=(message,code)=>Object.assign(new Error(message),{code});
let operationWorker=null;
const workerRequests=new Map();
const CHECKPOINT_PROGRESS=Symbol('checkpointProgress');
const CHECKPOINT_PROGRESS_SCHEMA='closed-loop-checkpoint-progress/1';
const BACKUP_PROGRESS=Symbol('backupProgress');
const BACKUP_PROGRESS_SCHEMA='closed-loop-backup-progress/1';
function createCheckpointOperationProgress(operationId, backup=false){
  const field=backup?'backupProgress':'checkpointProgress';
  const schema=backup?BACKUP_PROGRESS_SCHEMA:CHECKPOINT_PROGRESS_SCHEMA;
  const send=globalThis.postMessage.bind(globalThis);let open=true,sequence=0,lastSent=null;
  return Object.freeze({
    advance(){
      if(!open)throw storageError('Checkpoint progress owner is closed.','HISTORY_PROGRESS_CLOSED');
      if(!Number.isSafeInteger(sequence+1))throw storageError('Checkpoint progress counter overflowed.','HISTORY_PROGRESS_INVALID');
      sequence++;const at=typeof globalThis.performance?.now==='function'?globalThis.performance.now():Date.now();
      // Coalesce only completed work. No heartbeat or delayed flush owns a timer.
      if(lastSent===null||at-lastSent>=250||at<lastSent){send({operationId,buildIdentity:STORE_BUILD_ID,[field]:{schema,sequence}});lastSent=at;}
    },
    close(){open=false;}
  });
}
function captureCheckpointProgressFrame(message, backup=false){
  const field=backup?'backupProgress':'checkpointProgress';
  const schema=backup?BACKUP_PROGRESS_SCHEMA:CHECKPOINT_PROGRESS_SCHEMA;
  const invalid=()=>{throw storageError('Storage worker returned invalid checkpoint progress.','INVALID_STORAGE_WORKER_PROGRESS');};
  if(!message||typeof message!=='object'||Array.isArray(message))invalid();
  const fields=Object.getOwnPropertyDescriptors(message),keys=Reflect.ownKeys(fields);
  if(keys.length!==3||keys.some(key=>typeof key!=='string'||!['operationId','buildIdentity',field].includes(key))||keys.some(key=>!Object.hasOwn(fields[key],'value')))invalid();
  const operationId=fields.operationId.value,buildIdentity=fields.buildIdentity.value,progress=fields[field].value;
  if(typeof operationId!=='string'||!operationId||typeof buildIdentity!=='string'||!progress||typeof progress!=='object'||Array.isArray(progress))invalid();
  const data=Object.getOwnPropertyDescriptors(progress),names=Reflect.ownKeys(data);
  if(names.length!==2||!names.includes('schema')||!names.includes('sequence')||names.some(key=>!Object.hasOwn(data[key],'value'))||data.schema.value!==schema||!Number.isSafeInteger(data.sequence.value)||data.sequence.value<1)invalid();
  return {operationId,buildIdentity,sequence:data.sequence.value};
}

function recordWorkerCommit(tx,operationId,project,digest,checkpointId=null){if(operationId)tx.objectStore(META).put({key:'storageOperation:'+operationId,value:{operationId,jobId:projectIdentity(project),revision:project.revision,projectSha256:digest,...(checkpointId?{checkpointId}:{})},updatedAt:now()});}
async function clearWorkerCommit(operationId){try{const tx=await openTransaction(META,'readwrite');tx.objectStore(META).delete('storageOperation:'+operationId);await complete(tx);}catch{/* An unacknowledged minimal receipt remains recoverable. */}}
async function recoverWorkerOperation(pending,error){
  // A backup export changes no project or History. Its only write is the final
  // verified-export record, committed with this operation's receipt. Without
  // that receipt nothing was written: the refusal keeps its code and message
  // and claims unchanged projects unless the worker reported its outcome
  // unconfirmed. With the receipt, or when it cannot be read, the record may
  // be committed although the package was never returned: unconfirmed.
  if(pending.method==='EXPORT_PACKAGE'){
    try{const receipt=await metaGet('storageOperation:'+pending.operationId);
      if(receipt===undefined){pending.reject(Object.assign(error,{existingProjectsUnchanged:error?.existingProjectsUnchanged!==false}));return;}
      await clearWorkerCommit(pending.operationId);pending.reject(Object.assign(error,{existingProjectsUnchanged:false}));
    }catch(recoveryError){pending.reject(Object.assign(storageError(`The storage outcome could not be confirmed. Reload and verify the stored project before retrying: ${recoveryError.message||recoveryError}`,'STORAGE_OUTCOME_UNCONFIRMED'),{existingProjectsUnchanged:false}));}
    return;
  }
  try{const receipt=await metaGet('storageOperation:'+pending.operationId);if(receipt!==undefined){
    if(!receipt||typeof receipt!=='object'||Array.isArray(receipt)||receipt.operationId!==pending.operationId||typeof receipt.jobId!=='string'||!receipt.jobId.trim()||!Number.isSafeInteger(receipt.revision)||receipt.revision<0||typeof receipt.projectSha256!=='string'||!/^[a-f0-9]{64}$/.test(receipt.projectSha256)||pending.jobId!==null&&receipt.jobId!==pending.jobId)throw storageError('The durable storage receipt does not match this operation.','INVALID_STORAGE_OPERATION_RECEIPT');
    if(pending.method==='SAVE_CHECKPOINT'){
      if(typeof receipt.checkpointId!=='string'||!receipt.checkpointId)throw storageError('The saved-view receipt does not match this operation.','HISTORY_VERSION_MISMATCH');
      const saved=await readRetainedCheckpoint(receipt.jobId,receipt.checkpointId);
      if(saved.projectSha256!==receipt.projectSha256||Number(saved.project.revision)!==Number(receipt.revision))throw storageError('The saved view does not match its committed project.','HISTORY_VERSION_MISMATCH');
      await clearWorkerCommit(pending.operationId);pending.resolve(receipt.checkpointId);return;
    }
    const project=await readProject(receipt.jobId);if(!project||projectIdentity(project)!==receipt.jobId||!Number.isSafeInteger(project.revision)||project.revision<receipt.revision||project.revision===receipt.revision&&project.projectSha256!==receipt.projectSha256)throw Object.assign(storageError('The operation committed, but its project is no longer available with the recorded revision and identity. Reload the current stored state.','COMMITTED_PROJECT_UNAVAILABLE'),{existingProjectsUnchanged:false});await clearWorkerCommit(pending.operationId);pending.resolve(project);return;}pending.reject(Object.assign(error,{existingProjectsUnchanged:error?.existingProjectsUnchanged!==false}));}
  catch(recoveryError){pending.reject(Object.assign(storageError(`The storage outcome could not be confirmed. Reload and verify the stored project before retrying: ${recoveryError.message||recoveryError}`,'STORAGE_OUTCOME_UNCONFIRMED'),{existingProjectsUnchanged:false}));}
}
// Structured serialization repeats primitive strings even when equal values
// occur throughout one project. Keep this transport-only sharing separate from
// canonical data: the receiver restores every exact value before using it.
const STORAGE_STRING_TABLE_SCHEMA='closed-loop-storage-string-table/1';
const STORAGE_SHARED_STRING_MIN=65536;
function storageWireObject(value){return value!==null&&typeof value==='object'&&(Array.isArray(value)||Object.prototype.toString.call(value)==='[object Object]');}
function packStorageWorkerValue(value) {
  if (!storageWireObject(value)) return {value};
  // A frame is an optional wire optimization. Cap its bookkeeping even when
  // a caller supplies many distinct large strings or very deeply nested keys.
  const maxStrings=4096, maxSlots=32768, maxPathKeys=65536, maxDepth=256;
  const visited=new WeakSet(), strings=new Map();
  let sharedNodes=false, slotCount=0, pathKeys=0;
  const root={source:value,parent:null,depth:0};
  const stack=[];
  function visit(node) {
    visited.add(node.source);
    stack.push({node,keys:Object.keys(node.source),index:0});
  }
  visit(root);
  while (stack.length) {
    const frame=stack[stack.length-1];
    if (frame.index===frame.keys.length) {stack.pop();continue;}
    const node=frame.node, key=frame.keys[frame.index++];
    const desc=Object.getOwnPropertyDescriptor(node.source,key);
    if (!desc||!Object.hasOwn(desc,'value')) return {value};
    const child=desc.value;
    if (storageWireObject(child)) {
      if (visited.has(child)) sharedNodes=true;
      else visit({source:child,key,parent:node,depth:node.depth+1});
    } else if (child!==null&&typeof child==='object'&&!(child instanceof Blob)&&
               !(child instanceof ArrayBuffer)&&!ArrayBuffer.isView(child)&&!(child instanceof Date)) {
      return {value}; // Native serialization owns opaque containers and their references.
    } else if (typeof child==='string'&&child.length>=STORAGE_SHARED_STRING_MIN&&
               node.depth<maxDepth&&slotCount<maxSlots&&pathKeys+node.depth+1<=maxPathKeys) {
      let matches=strings.get(child);
      if (!matches) {
        if (strings.size>=maxStrings) continue;
        matches=[];
        strings.set(child,matches);
      }
      matches.push({node,key});
      slotCount++;
      pathKeys+=node.depth+1;
    }
  }
  if (![...strings.values()].some(matches=>matches.length>1)) return {value};
  const copies=new WeakMap();
  const define=(target,key,child)=>Object.defineProperty(target,key,{value:child,writable:true,enumerable:true,configurable:true});
  function shallow(source) {
    const copy=Array.isArray(source)?new Array(source.length):{};
    for (const key of Object.keys(source)) define(copy,key,Object.getOwnPropertyDescriptor(source,key).value);
    copies.set(source,copy);
    return copy;
  }
  if (sharedNodes) {
    // A shared or cyclic child can lead back into a changed branch. Preserve
    // every such edge in the transport graph. Binary leaves retain native sharing.
    const pending=[value];
    shallow(value);
    while (pending.length) {
      const source=pending.pop(), copy=copies.get(source);
      for (const key of Object.keys(copy)) {
        const child=copy[key];
        if (!storageWireObject(child)) continue;
        if (!copies.has(child)) {shallow(child);pending.push(child);}
        define(copy,key,copies.get(child));
      }
    }
  }
  function changedContainer(node) {
    if (copies.has(node.source)) return copies.get(node.source);
    const copy=shallow(node.source);
    if (node.parent) define(changedContainer(node.parent),node.key,copy);
    return copy;
  }
  const values=[], slots=[];
  for (const [string,matches] of strings) {
    if (matches.length<2) continue;
    const index=values.length;
    values.push(string);
    for (const {node,key} of matches) {
      define(changedContainer(node),key,null);
      const path=new Array(node.depth+1);
      path[node.depth]=key;
      for (let edge=node;edge.parent;edge=edge.parent) path[edge.depth-1]=edge.key;
      slots.push([path,index]);
    }
  }
  return {value:copies.get(value),stringTable:{schema:STORAGE_STRING_TABLE_SCHEMA,values,slots}};
}
function unpackStorageWorkerValue(value,stringTable){
 if(stringTable===undefined)return value;
 const invalid=()=>{throw storageError('The storage worker string frame is invalid. Its outcome must be checked before retry.','INVALID_STORAGE_WORKER_FRAME');};
 if(!stringTable||typeof stringTable!=='object'||Array.isArray(stringTable)||Object.keys(stringTable).sort().join(',')!=='schema,slots,values'||stringTable.schema!==STORAGE_STRING_TABLE_SCHEMA||!Array.isArray(stringTable.values)||!stringTable.values.length||!Array.isArray(stringTable.slots))invalid();
 const {values,slots}=stringTable,counts=new Array(values.length).fill(0),seenStrings=new Set(),targets=new WeakMap(),assignments=[];
 for(const text of values){if(typeof text!=='string'||text.length<STORAGE_SHARED_STRING_MIN||seenStrings.has(text))invalid();seenStrings.add(text);}
 for(const slot of slots){
  if(!Array.isArray(slot)||slot.length!==2||!Array.isArray(slot[0])||!slot[0].length||!Array.from(slot[0]).every(key=>typeof key==='string')||!Number.isSafeInteger(slot[1])||slot[1]<0||slot[1]>=values.length)invalid();
  const [path,index]=slot;let target=value;
  for(const key of path.slice(0,-1)){if(!storageWireObject(target)||!Object.hasOwn(target,key))invalid();target=target[key];}
  const key=path.at(-1);if(!storageWireObject(target)||!Object.hasOwn(target,key)||target[key]!==null)invalid();
  let keys=targets.get(target);if(!keys){keys=new Set();targets.set(target,keys);}if(keys.has(key))invalid();keys.add(key);counts[index]++;assignments.push({target,key,index});
 }
 if(counts.some(count=>count<2))invalid();
 for(const {target,key,index} of assignments)Object.defineProperty(target,key,{value:values[index],writable:true,enumerable:true,configurable:true});
 return value;
}
async function requestStoreWorker(method,args){
  // The document owns the startup recovery sweep. Commands wait for that
  // boundary; their worker still reads and validates each actual transaction.
  await ready;
  if(!operationWorker){
    const url=new URL(STORE_SCRIPT_URL);url.searchParams.set('storeWorker','1');url.searchParams.set('storeContext',STORE_CONTEXT_ID);const worker=new Worker(url.href);operationWorker=worker;
    const lost=event=>{if(operationWorker!==worker)return;operationWorker=null;worker.terminate();const pending=[...workerRequests.values()];workerRequests.clear();for(const entry of pending){clearTimeout(entry.timer);void recoverWorkerOperation(entry,storageError(event?.message||'Storage worker stopped before returning its result.','STORAGE_WORKER_STOPPED'));}};
    worker.onerror=lost;worker.onmessageerror=lost;
    worker.onmessage=event=>{if(operationWorker!==worker)return;const message=event.data||{};
      const backup=Object.hasOwn(message,'backupProgress');
      if(backup||Object.hasOwn(message,'checkpointProgress')){
        try{const frame=captureCheckpointProgressFrame(message,backup),head=workerRequests.values().next().value;
          const belongs=backup?head?.method==='EXPORT_PACKAGE'||head?.method==='IMPORT_PACKAGE':head?.method==='SAVE_CHECKPOINT';
          if(!belongs||head.operationId!==frame.operationId||frame.buildIdentity!==STORE_BUILD_ID||frame.sequence<=(head.progressSequence||0))throw storageError('Checkpoint progress does not belong to the active command.','INVALID_STORAGE_WORKER_PROGRESS');
          head.progressSequence=frame.sequence;clearTimeout(head.timer);head.timer=null;armStoreWorkerWatchdog(worker);
        }catch(error){lost({message:error?.message||'Invalid checkpoint progress.'});}return;
      }
      const pending=workerRequests.get(message.operationId);if(!pending)return;if(message.buildIdentity!==STORE_BUILD_ID){lost({message:'Storage worker build identity mismatch.'});return;}if(message.ok&&pending.method!=='SAVE_CHECKPOINT'&&pending.method!=='EXPORT_PACKAGE')try{message.project=unpackStorageWorkerValue(message.project,message.projectStrings);}catch(error){lost({message:error.message});return;}workerRequests.delete(message.operationId);clearTimeout(pending.timer);armStoreWorkerWatchdog(worker);if(message.ok){
      if(pending.method==='SAVE_CHECKPOINT'){
        if(typeof message.checkpointId!=='string'||!message.checkpointId){void recoverWorkerOperation(pending,storageError('Storage worker returned an invalid saved-view identity.','INVALID_STORAGE_WORKER_RESULT'));return;}
        void clearWorkerCommit(message.operationId);pending.resolve(message.checkpointId);return;
      }
      // The verified backup is the worker's own Blob; it carries no project
      // value to unpack and changes no custody observation in this realm. Its
      // receipt, committed with the verified-export record, is then cleared.
      if(pending.method==='EXPORT_PACKAGE'){if(!(message.packageBlob instanceof Blob)){void recoverWorkerOperation(pending,storageError('Storage worker returned an invalid backup.','INVALID_STORAGE_WORKER_RESULT'));return;}void clearWorkerCommit(message.operationId);if(message.exportRecorded===false)unrecordedExports.add(message.packageBlob);pending.resolve(message.packageBlob);return;}
      void observeProjectArtifactCustody(message.project).then(()=>{void clearWorkerCommit(message.operationId);pending.resolve(message.project);},error=>recoverWorkerOperation(pending,error));}else void recoverWorkerOperation(pending,Object.assign(new Error(message.error?.message||'Storage operation failed.'),message.error));};
  }
  // Only the executing command has a deadline. Verified work in a backup or
  // checkpoint renews its own deadline, so total project size sets no timer.
  const operationId=crypto.randomUUID(),worker=operationWorker;return new Promise((resolve,reject)=>{const timeoutMs=method==='EXPORT_PACKAGE'||method==='IMPORT_PACKAGE'?STORAGE_WORKER_HISTORY_TIMEOUT_MS:STORAGE_WORKER_TIMEOUT_MS;workerRequests.set(operationId,{operationId,method,jobId:method==='SAVE_CHECKPOINT'||method==='EXPORT_PACKAGE'?String(args[0]):method==='WRITE_PROJECT'?projectIdentity(args[0]):method==='COMMIT_NATIVE_PRODUCT_RESULTS'?String(args[0]?.jobId||''):null,resolve,reject,timer:null,timeoutMs});try{const packed=packStorageWorkerValue(args);worker.postMessage({operationId,method,args:packed.value,...(packed.stringTable?{argumentStrings:packed.stringTable}:{}),buildIdentity:STORE_BUILD_ID,fault:globalThis.__closedLoopStorageFault||null});armStoreWorkerWatchdog(worker);}catch(error){workerRequests.delete(operationId);reject(Object.assign(error,{existingProjectsUnchanged:true}));}});
}
// The storage worker runs commands one at a time in the order they are posted
// (its message queue). A command's watchdog therefore starts only once every
// earlier command on that worker has settled: a command queued behind a long
// backup export or import is not timed while it waits, and the deadline that
// expires names its own command. Called after each post and each settlement.
function armStoreWorkerWatchdog(worker){
  if(operationWorker!==worker)return;
  const head=workerRequests.values().next().value;
  if(!head||head.timer!==null)return;
  const timer=setTimeout(()=>{if(head.timer===timer&&workerRequests.get(head.operationId)===head&&operationWorker===worker)worker.onerror({message:`Storage worker did not return ${head.method} within ${head.timeoutMs} ms. Its durable commit receipt is being checked before retry is permitted.`});},head.timeoutMs);head.timer=timer;
}
const useStoreWorker=()=>Boolean(STORE_SCRIPT_URL&&typeof Worker==='function');
const runSynchronousMutator=(mutator,next,before)=>{const result=mutator(next,before);if(result&&typeof result.then==='function')throw storageError('Project transaction mutators must be synchronous. Complete asynchronous work before opening the canonical IndexedDB transaction.','ASYNC_TRANSACTION_MUTATOR');return result;};
const PLACEHOLDER_REFERENCES=new Set(globalThis.closedLoopWorkflowSchema.CANONICAL_REFERENCE_PLACEHOLDERS);
const equivalent=(left,right)=>Object.is(left,right)||(!(left===undefined||right===undefined)&&hash.withCanonicalDigestScope(null,()=>hash.sha256Value(left)===hash.sha256Value(right)));
function projectCollectionShapeIssues(project){return globalThis.closedLoopWorkflowSchema.projectShapeIssues(project,globalThis.closedLoopWorkflowEngine.ALL_COLLECTIONS);}
function assertProjectCollectionShape(project){const issues=projectCollectionShapeIssues(project);if(issues.length){const error=storageError(`Canonical project integrity validation failed: ${issues.join(' | ')}`,'PROJECT_INTEGRITY_FAILED');error.issues=issues;throw error;}}
// Preserve incomplete work, but never reinterpret a present canonical value as
// a different type. Required-at-stage and actor authority remain separate rules.
function canonicalFieldValueIssues(project){
  const schema=globalThis.closedLoopWorkflowSchema,ingestion=globalThis.closedLoopResponseIngestion,issues=[];
  if(!schema||!ingestion?.validateValue)return ['Schema and response-ingestion value validator are required for canonical field validation.'];
  const check=(values,definitions,path)=>{for(const [name,definition]of Object.entries(definitions||{})){if(!Object.prototype.hasOwnProperty.call(values||{},name))continue;const found=[];ingestion.validateValue(definition,values[name],path+'/'+name,found,{maxTextFieldLength:Infinity,rejectPlaceholder:!['HUMAN','HUMAN_DECISION'].includes(definition.producer)});for(const issue of found)issues.push(path+'/'+name+': '+issue.message);}};
  check(project?.job,schema.JOB_FIELDS,'/job');
  for(const [stage,definitions]of Object.entries(schema.STAGE_FIELDS||{}))for(const carrier of ['agentData','humanData','acceptedData','derivedData'])check(project?.stages?.[stage]?.[carrier],definitions,'/stages/'+stage+'/'+carrier);
  return issues;
}
function assertCanonicalFieldValues(project){const issues=canonicalFieldValueIssues(project);if(issues.length)throw Object.assign(storageError('Canonical project field validation failed: '+issues.join(' | '),'PROJECT_INTEGRITY_FAILED'),{issues});}
function assertJobPointerIntegrity(project,prior=null){const issues=globalThis.closedLoopWorkflowEngine.jobPointerIntegrityIssues(project,{prior});if(issues.length)throw Object.assign(storageError('Canonical Job pointer validation failed: '+issues.join(' | '),'PROJECT_INTEGRITY_FAILED'),{issues});}
function derivedProjectIntegrityIssues(project,{verifyCachedProjection=true,projectionObservedAt=null,verifyProjection=true}={}){
  const issues=[],engine=globalThis.closedLoopWorkflowEngine,schemaApi=globalThis.closedLoopWorkflowSchema;
  const comparison=engine.compareApplicationProjection(project,{observedAt:projectionObservedAt}),expected=comparison.output;if(verifyCachedProjection){if(!equivalent(engine.applicationProjectionCanonicalOutput(project),expected.canonicalRecords))issues.push('Application-derived canonical proof fields do not match deterministic recalculation.');for(const name of schemaApi.PROJECT_PROJECTION_DERIVATION_CONTRACT.jobOutputFields)if(!equivalent(project.job?.[name],expected.job?.[name]))issues.push(`Application-derived job field ${name} does not match deterministic recalculation.`);for(let stage=1;stage<=Number(schemaApi.STAGE_COUNT);stage++){if(String(project.stages?.[stage]?.status||'')!==String(expected.stages?.[stage]?.status||''))issues.push(`Stage ${stage} status does not match deterministic recalculation.`);if(!equivalent(project.stages?.[stage]?.derivedData||{},expected.stages?.[stage]?.derivedData||{}))issues.push(`Stage ${stage} derivedData does not match deterministic recalculation.`);for(const field of ['decision','decisionEvidence'])if(!equivalent(project.stages?.[stage]?.[field],expected.stages?.[stage]?.[field]))issues.push(`Stage ${stage} ${field} does not match deterministic recalculation.`);const gateWithoutClock=value=>Object.fromEntries(Object.entries(value||{}).filter(([key])=>key!=='checkedAt'));if(!equivalent(gateWithoutClock(project.stages?.[stage]?.gate),gateWithoutClock(expected.stages?.[stage]?.gate)))issues.push(`Stage ${stage} gate does not match deterministic recalculation.`);}if(verifyProjection&&project.projectData.applicationProjection&&!equivalent(project.projectData.applicationProjection.inputObservations,comparison.inputObservations))issues.push('Application projection observations require a current refresh.');}const releaseRecords=(project.projectData?.releaseRecords||[]).filter(record=>record?.active!==false&&!record?.invalidatedBy),latestRelease=releaseRecords.at(-1);if(latestRelease){const actual=String(engine.recordValue(latestRelease,'DETERMINATION')||''),calculated=comparison.releaseDetermination;if(actual!==calculated)issues.push(`Current release determination ${actual||'UNKNOWN'} does not match deterministic release calculation ${calculated||'UNKNOWN'}.`);}
  if(!issues.length&&verifyCachedProjection===true&&projectionObservedAt===null&&verifyProjection===true)for(const record of writeDerivationRecords)if(record.subject===project)record.strict=true;
  return issues;
}
function validateProjectIntegrity(project,options){return withImportDigestScope(project,()=>validateProjectIntegrityCurrent(project,options));}
function validateProjectIntegrityCurrent(project,{verifyDerived=true,requireCurrentProjection=verifyDerived,verifyCachedProjection=true,verifyProjection=true,projectionObservedAt=null,prior=null}={}){
  const issues=[],schemaApi=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine;
  if(!project||typeof project!=='object')return {valid:false,issues:['Project is not an object.']};
  if(!schemaApi||!engine)return {valid:false,issues:['Workflow schema and engine are required for canonical project integrity validation.']};
  const collectionShapeIssues=projectCollectionShapeIssues(project);if(collectionShapeIssues.length)return {valid:false,issues:collectionShapeIssues};
  const fieldValueIssues=canonicalFieldValueIssues(project);if(fieldValueIssues.length)return {valid:false,issues:fieldValueIssues};
  const pointerIssues=engine.jobPointerIntegrityIssues(project,{prior});if(pointerIssues.length)return {valid:false,issues:pointerIssues};
  if(verifyProjection){
    const present=Object.hasOwn(project.projectData,'applicationProjection');
    if(present){
      const legacy=engine.validateLegacyApplicationProjection(project),checked=legacy||engine.validateApplicationProjection(project,project,{useRetainedObservations:true});
      if(legacy&&requireCurrentProjection)issues.push('Application projection algorithm requires explicit current activation.');
      for(const item of checked.issues)issues.push('Application projection receipt is invalid: '+item.code+' '+item.message);
      const observedAt=project.projectData.applicationProjection?.observedAt;
      for(const [number,state] of Object.entries(project.stages))if(Object.hasOwn(state.gate||{},'checkedAt')&&state.gate.checkedAt!==observedAt)issues.push('Stage '+number+' gate observation does not match its projection receipt.');
    }else if(requireCurrentProjection)issues.push('Application projection receipt is missing; explicit legacy projection activation is required.');
  }

  if(project.schema!==schemaApi.PROJECT_SCHEMA)issues.push(`Project schema ${project.schema||'UNKNOWN'} does not match ${schemaApi.PROJECT_SCHEMA}.`);
  if(project.workflow!==schemaApi.WORKFLOW_ID)issues.push(`Workflow ${project.workflow||'UNKNOWN'} does not match ${schemaApi.WORKFLOW_ID}.`);
  if(Number(project.stageCount)!==Number(schemaApi.STAGE_COUNT))issues.push(`Stage count ${project.stageCount} does not match ${schemaApi.STAGE_COUNT}.`);
  if(Object.keys(project.stages||{}).length!==Number(schemaApi.STAGE_COUNT))issues.push('Canonical project does not contain exactly the declared workflow stages.');
  if(!projectIdentity(project))issues.push('Canonical project has no JOB_ID.');
  const idsByCollection=new Map();
  for(const [collection,definition] of Object.entries(schemaApi.RECORD_SCHEMAS)){
    const list=project.projectData?.[collection];if(list!==undefined&&!Array.isArray(list)){issues.push(`${collection} is not an array.`);continue;}
    const seen=new Set();for(const record of Array.isArray(list)?list:[]){const id=engine.recordId(record,collection),fieldId=String(engine.recordValue(record,definition.idField)||'').trim();if(!id){issues.push(`${collection} contains a record without ${definition.idField}.`);continue;}if(seen.has(id))issues.push(`${collection} contains duplicate canonical ID ${id}.`);seen.add(id);if(record?.id&&fieldId&&String(record.id)!==fieldId)issues.push(`${collection} record ${id} contradicts its ${definition.idField}.`);if(record?.contentSha256&&String(record.contentSha256)!==String(hash.contentRecordSha256(record,definition.idField)))issues.push(`${collection} record ${id} contentSha256 does not match canonical content.`);if(record?.recordSha256&&String(record.recordSha256)!==String(hash.recordSha256(record)))issues.push(`${collection} record ${id} recordSha256 does not match the persisted canonical record.`);if(record?.recordSha256&&record?.sha256&&String(record.sha256)!==String(record.recordSha256))issues.push(`${collection} record ${id} sha256 does not mirror recordSha256.`);}
    idsByCollection.set(collection,seen);
  }
  const ingestion=globalThis.closedLoopResponseIngestion;
  if(!ingestion?.validateValue)issues.push('Response-ingestion value validator is required for canonical project integrity validation.');
  else for(const [collection,definition] of Object.entries(schemaApi.RECORD_SCHEMAS))for(const record of Array.isArray(project.projectData?.[collection])?project.projectData[collection]:[]){const id=engine.recordId(record,collection)||'UNKNOWN',nested=record?.fields&&typeof record.fields==='object'&&!Array.isArray(record.fields)?record.fields:null;for(const [fieldName,fieldDefinition] of Object.entries(definition.fieldDefinitions||{})){const nestedPresent=Boolean(nested&&Object.prototype.hasOwnProperty.call(nested,fieldName)),topPresent=Object.prototype.hasOwnProperty.call(record||{},fieldName);if(!nestedPresent&&!topPresent)continue;if(nestedPresent&&topPresent&&!equivalent(nested[fieldName],record[fieldName]))issues.push(`${collection} record ${id} has contradictory mirrored value for ${fieldName}.`);const value=engine.recordValue(record,fieldName),fieldIssues=[];if(fieldName==='EXECUTION_COMPATIBILITY'&&['failureTests','regressions'].includes(collection)&&engine.deferredDefinitionCompatibilityRecordPolicy(project,record,collection).retainedUnproven)continue;ingestion.validateValue(fieldDefinition,value,`/${collection}/${id}/${fieldName}`,fieldIssues);for(const item of fieldIssues)issues.push(`${collection} record ${id} field ${fieldName}: ${item.message}`);}}
  // The new contract does not reinterpret retained old extension data. Current
  // author contracts are strict; old or unproven definitions remain recoverable
  // and the shared planner reports UNKNOWN until a supported correction.
  for(const family of ['failureTests','regressions'])for(const record of engine.records(project,family,{active:false})){
    if(!engine.deferredDefinitionCompatibilityRecordPolicy(project,record,family).strict)continue;
    const value=engine.recordValue(record,'EXECUTION_COMPATIBILITY');if(value===undefined&&!schemaApi.deferredDefinitionCompatibilityRequired(record,family))continue;
    for(const detail of schemaApi.validateDeferredDefinitionCompatibility(value,family).issues)issues.push(`${family} record ${engine.recordId(record,family)} compatibility: ${detail.message}`);
  }
  for(const [collection,definition] of Object.entries(schemaApi.RECORD_SCHEMAS))for(const record of Array.isArray(project.projectData?.[collection])?project.projectData[collection]:[])for(const [fieldName,targetCollection] of Object.entries(definition.relationships||{})){const raw=record?.relationships?.[fieldName]??engine.recordValue(record,fieldName);for(const value of Array.isArray(raw)?raw:[raw]){const ref=String(value??'').trim();if(PLACEHOLDER_REFERENCES.has(ref.toUpperCase()))continue;if(!idsByCollection.get(targetCollection)?.has(ref))issues.push(`${collection}.${fieldName} references missing ${targetCollection} record ${ref}.`);}}
  const currentDecisionIds=new Set(engine.recordsForCurrentScope(project,'humanDecisions').map(row=>engine.recordId(row,'humanDecisions'))),scope=engine.currentScope(project);
  for(const [family,definition] of Object.entries(schemaApi.RECORD_SCHEMAS)){
    const references=Object.entries(definition.relationships||{}).filter(([,target])=>target==='humanDecisions');if(!references.length)continue;
    const owners=new Set(engine.recordsForCurrentScope(project,family));for(const [dimension,targetFamily] of Object.entries(schemaApi.SCOPE_REFERENCE_FAMILIES))if(targetFamily===family&&scope[dimension]){const selected=engine.records(project,family).find(row=>engine.recordId(row,family)===scope[dimension]);if(selected)owners.add(selected);}
    for(const owner of owners)for(const [field] of references)for(const id of [owner.relationships?.[field]??engine.recordValue(owner,field)].flat())if(id)currentDecisionIds.add(String(id));
  }
  for(const decision of engine.records(project,'humanDecisions')){
    const id=engine.recordId(decision,'humanDecisions');if(!currentDecisionIds.has(id)||!decision.fields?.HUMAN_DECISION_ID)continue;
    if(engine.recordValue(decision,'JOB_ID')!==projectIdentity(project))issues.push(`Human decision ${id} belongs to a different project.`);
    const target=engine.humanDecisionTargetState(project,{purpose:engine.recordValue(decision,'PURPOSE'),targetFamily:engine.recordValue(decision,'TARGET_FAMILY'),targetId:engine.recordValue(decision,'TARGET_ID'),value:engine.recordValue(decision,'VALUE')});if(!target.valid)issues.push(`Human decision ${id} target is invalid: ${target.reason}.`);
  }
  for(const receipt of project.projectData?.regressionExecutions||[]){const checked=schemaApi.validateDeferredReceiptShape(receipt);for(const reason of checked.reasons)issues.push('Deferred execution receipt '+engine.recordId(receipt,'regressionExecutions')+': '+reason);}
  let previousSequence=0;const eventIds=new Set();for(const event of Array.isArray(project.projectData?.history)?project.projectData.history:[]){const sequence=Number(event?.eventSequence);if(!Number.isInteger(sequence)||sequence<=previousSequence)issues.push('History eventSequence is missing, duplicated, or non-monotonic.');previousSequence=Math.max(previousSequence,Number.isFinite(sequence)?sequence:0);const eventId=String(event?.eventId||'');if(eventId&&eventIds.has(eventId))issues.push(`History contains duplicate event ID ${eventId}.`);if(eventId)eventIds.add(eventId);}if(Number(project.projectData?.eventSequence||0)<previousSequence)issues.push('Project eventSequence is behind committed history.');
  if(verifyDerived)issues.push(...derivedProjectIntegrityIssues(project,{verifyCachedProjection,projectionObservedAt,verifyProjection}));
  const artifacts=new Map((project.projectData?.artifacts||[]).map(record=>[engine.recordId(record,'artifacts'),record]));for(const identity of (project.projectData?.artifactIdentities||[]).filter(record=>record?.active!==false&&!record?.invalidatedBy)){const artifact=artifacts.get(String(engine.recordValue(identity,'ARTIFACT_ID')||''));const auditedHash=String(engine.recordValue(identity,'AUDITED_SHA256')||''),deliveryHash=String(engine.recordValue(identity,'PRE_DELIVERY_SHA256')||''),auditedSize=Number(engine.recordValue(identity,'AUDITED_BYTE_SIZE')),deliverySize=Number(engine.recordValue(identity,'RELEASE_BYTE_SIZE')),sameHash=Boolean(auditedHash&&deliveryHash&&auditedHash===deliveryHash),sameSize=Number.isFinite(auditedSize)&&Number.isFinite(deliverySize)&&auditedSize===deliverySize,sameName=String(engine.recordValue(identity,'AUDITED_FILENAME')||'')===String(engine.recordValue(identity,'RELEASE_FILENAME')||''),authorized=sameHash&&sameSize&&sameName;if(Boolean(engine.recordValue(identity,'EXACT_HASH_MATCH'))!==sameHash||Boolean(engine.recordValue(identity,'EXACT_SIZE_MATCH'))!==sameSize||String(engine.recordValue(identity,'AUTHORIZATION')||'')!==(authorized?'AUTHORIZED':'NOT AUTHORIZED'))issues.push(`Artifact identity ${engine.recordId(identity,'artifactIdentities')||'UNKNOWN'} contradicts its deterministic comparison.`);if(artifact){if(String(engine.recordValue(artifact,'SHA256')||'')!==auditedHash||Number(engine.recordValue(artifact,'BYTE_SIZE'))!==auditedSize||String(engine.recordValue(artifact,'FILENAME')||'')!==String(engine.recordValue(identity,'AUDITED_FILENAME')||''))issues.push(`Artifact identity ${engine.recordId(identity,'artifactIdentities')||'UNKNOWN'} does not match its canonical artifact.`);}}
  try{requiredProjectArtifactBytes(project);}catch(error){issues.push(String(error.message||error));}
  return {valid:issues.length===0,issues};
}
function assertProjectIntegrity(project,options){const result=validateProjectIntegrity(project,options);if(!result.valid){const error=storageError(`Canonical project integrity validation failed: ${result.issues.join(' | ')}`,'PROJECT_INTEGRITY_FAILED');error.issues=result.issues;throw error;}return result;}

let databasePromise=null;
let databaseHandle=null;
function resetDatabaseConnection(db=null){
  if(db&&databaseHandle&&db!==databaseHandle)return;
  databaseHandle=null;
  databasePromise=null;
}
// The v3 → v4 transition fences older writers without rebuilding existing data.
function existingV3Layout(db, transaction) {
  const stores = [
    [PROJECTS, 'jobId', 'picker', true],
    [ARTIFACTS, 'artifactId', 'jobId', false],
    [META, 'key', null, false]
  ];
  if (db.objectStoreNames.length !== stores.length) return false;
  for (const [name, keyPath, indexName, unique] of stores) {
    if (!db.objectStoreNames.contains(name)) return false;
    const store = transaction.objectStore(name);
    if (store.keyPath !== keyPath || store.autoIncrement !== false) return false;
    if (store.indexNames.length !== (indexName ? 1 : 0)) return false;
    if (indexName) {
      if (!store.indexNames.contains(indexName)) return false;
      const index = store.index(indexName);
      if (index.keyPath !== indexName || index.unique !== unique || index.multiEntry !== false) return false;
    }
  }
  return true;
}
function openDatabase(){
  if(!globalThis.indexedDB)return Promise.reject(Object.assign(new Error('IndexedDB is required by the supported browser contract.'),{code:'INDEXEDDB_REQUIRED'}));
  if(databasePromise)return databasePromise;
  let requestHandle=null,expired=false;
  const opening=storageEvent('OPEN',(resolve,reject,active)=>{
    const req=indexedDB.open(DB_NAME,DB_VERSION);requestHandle=req;
    req.onupgradeneeded=event=>{if(expired||!active()){try{req.transaction?.abort();}catch{}return;}const db=req.result;
      if(event.oldVersion===3){
        if(!existingV3Layout(db,req.transaction))req.transaction.abort();
        return;
      }
      if(!db.objectStoreNames.contains(PROJECTS))db.createObjectStore(PROJECTS,{keyPath:'jobId'});if(!db.objectStoreNames.contains(ARTIFACTS))db.createObjectStore(ARTIFACTS,{keyPath:'artifactId'});if(!db.objectStoreNames.contains(META))db.createObjectStore(META,{keyPath:'key'});const artifacts=req.transaction.objectStore(ARTIFACTS);if(!artifacts.indexNames.contains('jobId'))artifacts.createIndex('jobId','jobId',{unique:false});const projects=req.transaction.objectStore(PROJECTS);if(!projects.indexNames.contains('picker')){if(event.oldVersion>=2){req.transaction.abort();return;}projects.createIndex('picker','picker',{unique:true});const scan=projects.openCursor();scan.onsuccess=()=>{if(!active())return;const cursor=scan.result;if(!cursor)return;const row=cursor.value;if(Object.hasOwn(row,'storageEncoding')){req.transaction.abort();return;}row.picker=projectPickerKey(row.project,row.revision,String(row.jobId));cursor.update(row);cursor.continue();};}};
    req.onsuccess=()=>{const db=req.result;if(expired||!active()){try{db.close();}finally{if(databasePromise===opening)resetDatabaseConnection();}return;}databaseHandle=db;db.onclose=()=>resetDatabaseConnection(db);db.onversionchange=()=>{resetDatabaseConnection(db);try{db.close();}catch{}};resolve(db);};
    req.onerror=()=>{if(databasePromise===opening)resetDatabaseConnection();reject(req.error||new Error('IndexedDB open failed.'));};
    req.onblocked=()=>{expired=true;reject(Object.assign(new Error('IndexedDB upgrade is blocked by another tab. Close other application tabs, then reload.'),{code:'INDEXEDDB_BLOCKED'}));};
  },{abort(){expired=true;try{requestHandle?.transaction?.abort();}catch{}}});
  // Retain a rejected open until its native request terminates. Retrying an
  // unresolved open must not queue another request behind the same blocker.
  databasePromise=opening;
  void opening.catch(()=>{if(!requestHandle&&databasePromise===opening)resetDatabaseConnection();});
  return opening;
}
async function openTransaction(stores,mode='readonly'){
  for(let attempt=0;attempt<2;attempt++){
    const db=await openDatabase();
    try{return db.transaction(stores,mode);}
    catch(error){if(attempt===0&&error?.name==='InvalidStateError'){resetDatabaseConnection(db);continue;}throw error;}
  }
  throw storageError('IndexedDB connection could not be reopened for a transaction.','INDEXEDDB_CONNECTION_UNAVAILABLE');
}

// Exact project spans never include a sibling project in the same legacy value.
// Validation remains JSON.parse's responsibility; this scanner only records
// already-valid object boundaries without reserializing their contents.
const legacySourceSpans=new WeakMap();
function projectJsonSpans(text,array){
  const spans=[];let depth=0,quoted=false,escaped=false,start=null;
  for(let index=0;index<text.length;index++){
    const char=text[index];if(quoted){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quoted=false;continue;}
    if(char==='"'){quoted=true;continue;}
    if(char==='{'||char==='['){if(char==='{'&&depth===(array?1:0))start=index;depth++;}
    else if(char==='}'||char===']'){depth--;if(char==='}'&&depth===(array?1:0)&&start!==null){spans.push({start,end:index+1});start=null;}}
  }
  return spans;
}
function sourceStringBlob(text){
  // Web Storage provides UTF-16 code units, not original transport bytes.
  // Retain those units losslessly, including unpaired surrogate code units.
  const parts=[];for(let offset=0;offset<text.length;offset+=32768){const count=Math.min(32768,text.length-offset),bytes=new Uint8Array(count*2);for(let i=0;i<count;i++){const unit=text.charCodeAt(offset+i);bytes[i*2]=unit&255;bytes[i*2+1]=unit>>>8;}parts.push(bytes);}return new Blob(parts,{type:'application/octet-stream'});
}
function parseLegacy(storage=globalThis.localStorage){
  const out=[],seen=new Map();if(!storage)return out;
  for(const key of LEGACY_KEYS){
    let raw=null;try{raw=storage.getItem(key);}catch(error){throw storageError(`Legacy project storage could not be read from ${key}: ${error.message||error}`,'LEGACY_MIGRATION_READ_FAILED');}if(!raw)continue;
    let parsed;try{parsed=JSON.parse(raw);}catch(error){throw storageError(`Legacy project storage ${key} contains malformed JSON: ${error.message||error}`,'LEGACY_MIGRATION_PARSE_FAILED');}
    const items=Array.isArray(parsed)?parsed:[parsed],spans=projectJsonSpans(raw,Array.isArray(parsed)),container={blob:sourceStringBlob(raw),sourceEncoding:'UTF-16LE_CODE_UNITS',storageKey:key,value:raw};
    for(let index=0;index<items.length;index++){
      const item=items[index];if(!item||typeof item!=='object'||Array.isArray(item))throw storageError(`Legacy project storage ${key}[${index}] is not a project object.`,'LEGACY_MIGRATION_INVALID_PROJECT');
      const id=projectIdentity(item);if(!id)throw storageError(`Legacy project storage ${key}[${index}] has no JOB_ID.`,'LEGACY_MIGRATION_INVALID_PROJECT');
      const span=spans[index];if(!span)throw storageError('The original project source location is unavailable.','LEGACY_MIGRATION_INVALID_PROJECT');
      const owner=seen.get(id)||item;if(!seen.has(id)){seen.set(id,item);out.push(item);legacySourceSpans.set(item,[]);}
      legacySourceSpans.get(owner).push({container,blob:container.blob.slice(span.start*2,span.end*2),payload:item,sourceLocation:{storageKey:key,jsonPointer:Array.isArray(parsed)?'/'+index:'',codeUnitStart:span.start,codeUnitEnd:span.end}});
    }
  }
  return out;
}
const ORIGINAL_SOURCE_KIND='ORIGINAL_PROJECT_SOURCE',ORIGINAL_SOURCE_SCHEMA='closed-loop-original-project-source/1';
async function retainProjectSource(project,source,rows,options={}){
  const jobId=projectIdentity(project),identity=projectSourceIdentity(jobId,await hash.sha256Bytes(source.blob),source),{sha256,artifactId}=identity,existing=rows.find(row=>row.artifactId===artifactId);
  if(existing&&(existing.jobId!==jobId||existing.byteSize!==source.blob.size||existing.sha256!==sha256||await hash.sha256Bytes(existing.blob)!==sha256))throw storageError('Original project source bytes conflict with a retained identity.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  const container=source.container;if(container&&!container.sha256)container.sha256=await hash.sha256Bytes(container.blob);
  return describeProjectSource(project,source,rows,identity,existing,options);
}
function projectSourceIdentity(jobId,sha256,source){
  const artifactId='PROJECT-SOURCE-'+hash.sha256Value({jobId,sha256}),encoding=source.sourceEncoding||source.container?.sourceEncoding||'UTF-8';
  return {jobId,sha256,artifactId,encoding,filename:artifactId+(encoding==='UTF-8'?'.json':'.json.utf16le'),mediaType:encoding==='UTF-8'?'application/json':'application/octet-stream'};
}
// The rest of retainProjectSource once its bytes are hashed and a retained
// row of the same identity and the container are checked: it runs no await.
// payloadSha256 (importPackage only): the parsed payload's digest computed in
// this synchronous span, or null to digest it here.
function describeProjectSource(project,source,rows,{jobId,sha256,artifactId,encoding,filename,mediaType},existing,{recordProject=true,payloadSha256=null}={}){
  const container=source.container;
  const descriptor={kind:ORIGINAL_SOURCE_KIND,schema:ORIGINAL_SOURCE_SCHEMA,operational:false,artifactId,filename,mediaType,byteSize:source.blob.size,sha256,sourceEncoding:encoding,sourceSha256:source.sourceSha256||container.sha256,sourceLocation:clone(source.sourceLocation),parser:{identity:source.parserIdentity||'closed-loop-legacy-json-reader',version:source.parserVersion||'1'},parsedPayloadSha256:payloadSha256?.(source.payload)??hash.sha256Value(source.payload),disclosureClassification:containsCredentialSecret(source.payload)?'CREDENTIAL_SECRET':'UNKNOWN'};
  if(recordProject){const data=project.projectData;if(!Object.hasOwn(data,'migrationArchives'))data.migrationArchives=[];if(!Array.isArray(data.migrationArchives))throw storageError('Original source archives require an array.','PROJECT_INTEGRITY_FAILED');
    if(!data.migrationArchives.some(row=>row?.kind===ORIGINAL_SOURCE_KIND&&hash.sha256Value(row)===hash.sha256Value(descriptor)))data.migrationArchives.push(descriptor);}
  if(!existing)rows.push({artifactId,jobId,filename,mediaType,byteSize:source.blob.size,sha256,blob:source.blob,lineage:{originalProjectSource:{schema:ORIGINAL_SOURCE_SCHEMA,operational:false,sourceEncoding:encoding,parsedPayloadSha256:descriptor.parsedPayloadSha256},...(containsCredentialSecret(source.payload)?{disclosureClassification:'CREDENTIAL_SECRET'}:{})},createdAt:now()});
  return descriptor;
}

function readAllLegacy(storage){return parseLegacy(storage);}
function writeAllLegacy(projects,storage){if(!storage)throw new Error('Legacy test storage is unavailable.');const payload=JSON.stringify(projects),prior=storage.getItem(STORE_KEY);try{fault('before-final-write');storage.setItem(STORE_KEY,payload);fault('after-final-write');return {changed:prior!==payload};}catch(error){try{if(prior===null)storage.removeItem(STORE_KEY);else storage.setItem(STORE_KEY,prior);}catch{}throw error;}}

function assertMobileAcceptanceSessionWrite(key,value,prior){
 const owner=String(key).slice('stage30MobileAcceptance.v1:'.length);
 if(!value||typeof value!=='object'||Array.isArray(value))throw storageError('The mobile acceptance session has invalid project or preparation identity.','MOBILE_ACCEPTANCE_SESSION_INVALID');
 const immutable=globalThis.closedLoopWorkflowSchema.MOBILE_ACCEPTANCE_SESSION_ANCHOR_CONTRACT.protectedFields;
 if(prior!==undefined){
  if(!prior||typeof prior!=='object'||Array.isArray(prior))throw storageError('The existing mobile acceptance session is damaged and was preserved. Start a new pinned test project.','MOBILE_ACCEPTANCE_SESSION_CONFLICT');
  for(const field of immutable)if(Object.hasOwn(prior,field)&&(!Object.hasOwn(value,field)||!equivalent(prior[field],value[field])))throw storageError('The mobile acceptance target, initial package, or preparation changed in another operation. Reload the saved session; its original evidence was preserved.','MOBILE_ACCEPTANCE_SESSION_CONFLICT');
 }
 const checked=globalThis.closedLoopWorkflowSchema.validateMobileAcceptanceSessionAnchors(value);if(!owner||!checked.valid||value.jobId!==owner)throw storageError('The mobile acceptance session has invalid project or preparation identity.','MOBILE_ACCEPTANCE_SESSION_INVALID');
 if(value.initialProjectPackage&&(!prior||!Object.hasOwn(prior,'initialProjectPackage'))){
  const initial=value.initialProjectPackage;let bytes;
  try{const binary=atob(initial.base64);if(btoa(binary)!==initial.base64)throw new Error('Noncanonical base64');bytes=Uint8Array.from(binary,character=>character.charCodeAt(0));}catch{throw storageError('Initial mobile project package encoding is invalid.','MOBILE_ACCEPTANCE_INITIAL_PACKAGE_INVALID');}
  const digest=hash.createSha256();digest.update(bytes);
  if(bytes.byteLength!==initial.byteSize||digest.digest()!==initial.sha256)throw storageError('Initial mobile project package bytes differ from their captured identity.','MOBILE_ACCEPTANCE_INITIAL_PACKAGE_INVALID');
 }
}
function mergeMobileAcceptanceSession(prior,value){
 const schema=globalThis.closedLoopWorkflowSchema,policy=schema.MOBILE_ACCEPTANCE_SESSION_MERGE_CONTRACT;
 for(const session of [prior,value])if(session!==undefined&&!schema.validateMobileAcceptanceSessionMutable(session).valid)throw storageError('Mobile acceptance observations or runtime counters have invalid types.','MOBILE_ACCEPTANCE_SESSION_INVALID');
 const merged={...(prior||{}),...value};
 for(const field of policy.identityCollections){
  if(prior?.[field]===undefined&&value[field]===undefined)continue;
  const rows=[],byId=new Map();for(const row of [...(prior?.[field]||[]),...(value[field]||[])]){const saved=byId.get(row.receiptId);if(saved&&!equivalent(saved,row))throw storageError('A recorded mobile observation identity was reused for different content. Its original evidence was preserved.','MOBILE_ACCEPTANCE_OBSERVATION_CONFLICT');if(!saved){byId.set(row.receiptId,row);rows.push(clone(row));}}merged[field]=rows;
 }
 for(const field of policy.exactSetCollections){
  if(prior?.[field]===undefined&&value[field]===undefined)continue;
  const rows=[],seen=new Set();for(const row of [...(prior?.[field]||[]),...(value[field]||[])]){const digest=hash.sha256Value(row);if(!seen.has(digest)){seen.add(digest);rows.push(clone(row));}}merged[field]=rows;
 }
 for(const field of policy.keyedMapCollections){
  if(prior?.[field]===undefined&&value[field]===undefined)continue;
  merged[field]=Object.fromEntries([...Object.entries(prior?.[field]||{}),...Object.entries(value[field]||{})].map(([key,row])=>[key,clone(row)]));
 }
 const counterField=policy.counterMap;if(prior?.[counterField]!==undefined||value[counterField]!==undefined){const counters={};for(const tabId of new Set([...Object.keys(prior?.[counterField]||{}),...Object.keys(value[counterField]||{})])){const previous=Object.hasOwn(prior?.[counterField]||{},tabId)?prior[counterField][tabId]:null,incoming=Object.hasOwn(value[counterField]||{},tabId)?value[counterField][tabId]:null;Object.defineProperty(counters,tabId,{enumerable:true,writable:true,configurable:true,value:Object.fromEntries(policy.counterFields.map(field=>[field,Math.max(previous?.[field]??0,incoming?.[field]??0)]))});}merged[counterField]=counters;}
 // A successful explicit save clears its earlier transient write error. The
 // observation records and monotonic counters above remain retained.
 if(!Object.hasOwn(value,'receiptPersistenceError'))delete merged.receiptPersistenceError;
 return merged;
}
// The private History carrier is inspect-only until every lifecycle writer
// understands its closure. Own marker presence reserves the outer namespace,
// including malformed/future markers; legacy readers must not infer absence.
function hasPrivateHistoryCarrier(row){return Boolean(row&&typeof row==='object'&&Object.hasOwn(row,'historyStorage'));}
function assertLegacyHistoryCarrier(row){if(hasPrivateHistoryCarrier(row))throw storageError('This build can inspect private History but cannot use it through legacy storage operations. Original rows were preserved.','PRIVATE_HISTORY_STORAGE_UNSUPPORTED');return row;}
async function assertLegacyHistoryForJob(tx,jobId){
  const meta=tx.objectStore(META),row=assertLegacyHistoryCarrier(await request(meta.get(historyKey(jobId))));
  return hydrateHistoryPages(meta,row);
}
// Reserve the entire physical namespace, including ownership controls and
// malformed/future suffixes. Generic metadata cannot mint or rebind its rows.
function privatePageNamespace(key){return key.startsWith('privatePage:v2:');}
async function metaPut(key,value,tx=null){
 // The key is read once before the transaction is selected; every later read of
 // it happens while writing through the owned or supplied transaction, where a
 // failure aborts that transaction unless it is this transaction's own deadline.
 const name=String(key);
 if(name.startsWith(EXPORT_NONCE_PREFIX)||name.startsWith(EXPORT_TICKET_PREFIX))throw storageError('Backup protection reservations are managed by protected export.','BACKUP_NONCE_WRITE_RESERVED');
 if(name.startsWith('responseStaging:')&&value?.blob instanceof Blob&&(value.blob.size!==value.byteSize||await hash.sha256Bytes(value.blob)!==value.sha256))throw storageError('Response staging bytes failed identity verification.','RESPONSE_STAGE_REHASH_MISMATCH');
 const physicalKey=name.startsWith('responseOperations:')||name.startsWith('quarantine:'),own=tx||await openTransaction(physicalKey?[PROJECTS,META]:META,'readwrite'),store=own.objectStore(META);
 try{
  if(name.startsWith(HISTORY_ENTRY_NAMESPACE)||name.startsWith(HISTORY_INDEX_NAMESPACE)||name.startsWith(HISTORY_LISTING_NAMESPACE))throw storageError('History pages belong to their project transaction.','HISTORY_PAGE_WRITE_RESERVED');
  if(privateBytePageOwner(name)!==null||privatePageNamespace(name))throw storageError('This reader-only build cannot write private byte pages.','PRIVATE_BYTE_STORAGE_WRITE_DISABLED');
  const priorRow=assertLegacyHistoryCarrier(await request(store.get(key)));
  if(name==='recoveryCatalog'&&catalogSize(priorRow)!==null){for(const listing of await historyListingKeys(store))store.delete(listing);}
  if(priorRow?.historyPages){
    const directory=historyDirectory(priorRow);
    if(indexedSchema(directory)){
      const prefix=historyIndexPrefix(priorRow.value.jobId),range=IDBKeyRange.bound(prefix,prefix.slice(0,-1)+';',false,true);
      for(const indexKey of await request(store.getAllKeys(range)))store.delete(indexKey);
    }
    dropHistoryEntryPages(store,priorRow.value.jobId,directory);
  }
  if(/^recovery:.+:bytes:[a-f0-9]{64}$/s.test(name)){const existing=await request(store.get(key));if(existing&&Object.hasOwn(existing,'byteStorage'))throw storageError('This reader-only build cannot replace a paged byte binding.','PRIVATE_BYTE_STORAGE_WRITE_DISABLED');}
  let saved=value;if(String(key).startsWith('stage30MobileAcceptance.v1:')){const prior=(await request(store.get(key)))?.value;assertMobileAcceptanceSessionWrite(key,value,prior);saved=mergeMobileAcceptanceSession(prior,value);}
  const logicalRow={key,value:String(key).startsWith('responseStaging:')&&saved?.blob instanceof Blob?await sharedByteRecord(own,saved):saved,updatedAt:now()};if(physicalKey){const prepared=await preparePhysicalRowPut(own,logicalRow,META,'value');commitPhysicalRowPut(own,prepared,logicalRow);}else store.put(logicalRow);if(!tx)await complete(own);return saved;
 }catch(error){if(storageDeadlineTransactions.get(error)!==own){try{own.abort();}catch{}}throw error;}
}
async function metaGet(key){const tx=await openTransaction(META,'readonly');const source=await readPhysicalStoredSource(tx,META,key,'value'),row=source.logical,value=String(key).startsWith('responseStaging:')?await hydrateByteRecord(tx,row?.value,{deferPrivateBytes:true}):hydrateQuarantineValue(source);await complete(tx);if(row&&Object.hasOwn(row,'byteStorage'))return materializePrivateByteBody(row);return resolveDeferredByteRecord(value);}
// Operational response work is owned by META and bound to one canonical row.
// Its closed patch contains no accepted-work authority. Canonical commits fold
// the resulting audit records into their complete snapshot and retire the patch.
const operationalKey=jobId=>'responseOperations:'+String(jobId);
// Private patch copies may retain immutable strings when the native clone
// entry point is unchanged; replacement/accessor hosts keep the old path.
const operationalCloneDescriptor=Object.getOwnPropertyDescriptor,operationalClonePrototype=Object.getPrototypeOf;
function captureOperationalCloneBinding(){
  try{
    const chain=[];
    for(let owner=globalThis;owner;){
      const descriptor=operationalCloneDescriptor(owner,'structuredClone'),parent=operationalClonePrototype(owner);
      chain.push({owner,parent,descriptor});
      if(descriptor)return typeof descriptor.value==='function'?{chain,value:descriptor.value}:null;
      owner=parent;
    }
  }catch{}
  return null;
}
const initialOperationalCloneBinding=captureOperationalCloneBinding();
function operationalCloneBindingCurrent(){
  if(!initialOperationalCloneBinding)return false;
  try{
    for(const entry of initialOperationalCloneBinding.chain){
      if(operationalClonePrototype(entry.owner)!==entry.parent)return false;
      const before=entry.descriptor,after=operationalCloneDescriptor(entry.owner,'structuredClone');
      if(!before){if(after)return false;continue;}
      if(!after||before.value!==after.value||before.get!==after.get||before.set!==after.set||before.writable!==after.writable||before.enumerable!==after.enumerable||before.configurable!==after.configurable)return false;
    }
    return true;
  }catch{return false;}
}
const OPERATIONAL_COLLECTIONS=new Set(['applicationProjection','rawResponses','generatedOutputs','responseValidations','responseProposals','outputReceipts','responseDispositions','rejectedResponses','idCounters','eventSequence','history','allocationReceipts']);
const OPERATIONAL_JOB_FIELDS=new Set(['CURRENT_STAGE','CURRENT_STATE','CURRENT_BLOCKERS','NEXT_REQUIRED_ACTION','JOB_RECORD_STATUS','STATUS_EVIDENCE']);
const OPERATIONAL_STAGE_FIELDS=new Set(['gate','status','derivedData','decision','decisionEvidence','responseDraft']);
function operationalPatches(before,after,path=[]){
  // Traverse once; canonical validation and commit integrity checks remain authoritative.
  if(Object.is(before,after))return [];
  if(before&&after&&typeof before==='object'&&typeof after==='object'&&Array.isArray(before)===Array.isArray(after)){
    if(Array.isArray(before)&&after.length<before.length)return [{path,value:cloneOperationalPatchValue(after)}];
    return [...new Set([...Object.keys(before),...Object.keys(after)])].flatMap(key=>{
      if(!Object.hasOwn(after,key))return [{path:[...path,key],remove:true}];
      if(!Object.hasOwn(before,key))return [{path:[...path,key],value:cloneOperationalPatchValue(after[key])}];
      return operationalPatches(before[key],after[key],[...path,key]);
    });
  }
  return [{path,value:cloneOperationalPatchValue(after)}];
}
function operationalValuesEqual(before,after){
  if(Object.is(before,after))return true;
  // Preserve the existing hashing behavior for unusual graphs/accessors. The
  // fast path compares the exact ordinary canonical trees used by this owner.
  if(!operationalPatchTree(before)||!operationalPatchTree(after))return equivalent(before,after);
  const pending=[[before,after]];
  while(pending.length){
    const [left,right]=pending.pop();if(Object.is(left,right))continue;
    if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false;
    if(Array.isArray(left)&&left.length!==right.length)return false;
    const keys=Object.keys(left);if(keys.length!==Object.keys(right).length)return false;
    for(const key of keys){if(!Object.hasOwn(right,key))return false;pending.push([left[key],right[key]]);}
  }
  return true;
}
function assertOperationalChange(before,after){
  const engine=globalThis.closedLoopWorkflowEngine,patches=operationalPatches(canonicalProject(before),canonicalProject(after));
  for(const {path} of patches){
    const [root,key,field]=path;
    const allowed=root==='projectData'&&(OPERATIONAL_COLLECTIONS.has(key)||key==='operationReservations')||root==='job'&&OPERATIONAL_JOB_FIELDS.has(key)||root==='stages'&&OPERATIONAL_STAGE_FIELDS.has(field)||['activeView','activeStage'].includes(root);
    if(!allowed)throw storageError('An operational response event attempted to change canonical work: /'+path.join('/'),'OPERATIONAL_OWNERSHIP_VIOLATION');
  }
  const reservations=before.projectData?.operationReservations||[],nextReservations=after.projectData?.operationReservations||[];
  if(reservations.length!==nextReservations.length)throw storageError('An operational event cannot create or remove a reservation.','OPERATIONAL_OWNERSHIP_VIOLATION');
  const statusProjection=record=>{const copy=clone(record);for(const key of ['STATUS','status','updatedAt','recordSha256','contentSha256','sha256'])delete copy[key];if(copy.fields)delete copy.fields.STATUS;return copy;};
  for(let index=0;index<reservations.length;index++){
    const prior=reservations[index],next=nextReservations[index],from=String(engine.recordValue(prior,'STATUS')),to=String(engine.recordValue(next,'STATUS'));
    if(!operationalValuesEqual(statusProjection(prior),statusProjection(next)))throw storageError('An operational event changed a reservation binding.','OPERATIONAL_OWNERSHIP_VIOLATION');
    if(from!==to){
      const allowed=new Set(['EXPORTED','ORPHANED','RESUMED','RESPONSE_STAGED','REJECTED','CANCELLED']),seen=new Set([from]),queue=[from];
      for(const state of queue)for(const target of engine.RESERVATION_TRANSITIONS?.[state]||[])if(allowed.has(target)&&!seen.has(target)){seen.add(target);queue.push(target);}
      if(!allowed.has(to)||!seen.has(to))throw storageError('An operational event attempted an invalid reservation transition.','OPERATIONAL_TRANSITION_VIOLATION');
    }
  }
  for(const family of ['history','generatedOutputs']){const prior=before.projectData?.[family]||[],next=after.projectData?.[family]||[];if(next.length<prior.length||prior.some((row,index)=>!operationalValuesEqual(row,next[index])))throw storageError('An operational event changed retained audit history.','OPERATIONAL_OWNERSHIP_VIOLATION');}
  for(const family of ['rawResponses','responseProposals','outputReceipts'])for(const prior of before.projectData?.[family]||[]){
    const key=family==='rawResponses'?'rawResponseId':family==='responseProposals'?'proposalId':'receiptId',accepted=prior.acceptedChangeId||prior.acceptedCanonicalChangeId&&prior.acceptedCanonicalChangeId!=='NONE'||['ACCEPTED','ACCEPTED_DATA_CHANGE','BLOCKER_ACCEPTED','QUESTIONS_CREATED','EXECUTION_FAILURE_ACCEPTED'].includes(prior.status);
    if(accepted&&!operationalValuesEqual(prior,(after.projectData?.[family]||[]).find(row=>row[key]===prior[key])))throw storageError('An operational event changed an accepted response record.','OPERATIONAL_OWNERSHIP_VIOLATION');
  }
  for(const raw of before.projectData?.rawResponses||[]){const next=(after.projectData?.rawResponses||[]).find(item=>item.rawResponseId===raw.rawResponseId);if(!next||['completeRawResponse','sha256','promptInstructionId','promptScope','transport'].some(key=>!operationalValuesEqual(raw[key],next[key])))throw storageError('An operational event changed preserved response identity or bytes.','OPERATIONAL_OWNERSHIP_VIOLATION');}
  for(const proposal of after.projectData?.responseProposals||[]){const prior=(before.projectData?.responseProposals||[]).find(item=>item.proposalId===proposal.proposalId);if(['ACCEPTED','QUESTIONS_CREATED','BLOCKER_ACCEPTED','EXECUTION_FAILURE_ACCEPTED'].includes(proposal.status)&&!operationalValuesEqual(prior,proposal))throw storageError('Acceptance requires a canonical transaction.','OPERATIONAL_OWNERSHIP_VIOLATION');}
  return patches;
}
// Path-copy replay is limited to unshared trees. Canonical field mirrors can
// share arrays, so retain structured-clone behavior for shared graphs/accessors
// instead of changing their alias semantics while replaying a path patch.
function operationalPatchTree(value){
  const seen=new WeakSet(),pending=[value];
  while(pending.length){
    const item=pending.pop();if(!item||typeof item!=='object')continue;
    if(seen.has(item))return false;seen.add(item);
    if(!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)return false;
    if(Object.getOwnPropertySymbols(item).length)return false;
    for(const key of Object.getOwnPropertyNames(item)){
      if(Array.isArray(item)&&key==='length')continue;
      const descriptor=Object.getOwnPropertyDescriptor(item,key);
      if(!descriptor.enumerable||!Object.hasOwn(descriptor,'value'))return false;
      pending.push(descriptor.value);
    }
  }
  return true;
}
function copyOperationalAncestor(value){
  const copy=Array.isArray(value)?new Array(value.length):{};
  for(const key of Object.keys(value))Object.defineProperty(copy,key,{value:value[key],enumerable:true,writable:true,configurable:true});
  return copy;
}
// Private verification snapshots accept ordinary acyclic graphs: canonical
// field mirrors can share arrays. Compare values independently of alias topology,
// without copying immutable response strings or hashing them a second time.
function verifiedGraphNodes(value){
  if(arguments[1])return protectedGraphNodes(value,arguments[1]);
  const nodes=new Map(),active=new WeakSet(),pending=[value,false];
  while(pending.length){
    const finish=pending.pop(),item=pending.pop();if(!item||typeof item!=='object'){if(typeof item==='function'||typeof item==='symbol')return null;continue;}
    if(finish){active.delete(item);continue;}
    if(active.has(item))return null;if(nodes.has(item))continue;
    if(!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)return null;
    if(Object.getOwnPropertySymbols(item).length)return null;
    const entries=[];
    for(const key of Object.getOwnPropertyNames(item)){
      if(Array.isArray(item)&&key==='length')continue;
      const descriptor=Object.getOwnPropertyDescriptor(item,key);
      if(!descriptor.enumerable||!Object.hasOwn(descriptor,'value'))return null;
      entries.push(key,descriptor.value);
    }
    // Candidate descriptors can temporarily replace collection methods.
    // Keep their complete inspection ahead of the historical bookkeeping,
    // including primitive-only nodes; protected private discovery is separate.
    nodes.set(item,entries);active.add(item);pending.push(item,true);
    for(let index=1;index<entries.length;index+=2)pending.push(entries[index],false);
  }
  return nodes;
}
// Receipt discovery owns every intermediate container and only uses methods
// bound under the full native guard. Keep generic callers on their original
// reflection path, including live iterator and descriptor dispatch.
function protectedGraphNodes(value,ops){
  const nodes=ops.map(),active=ops.weakSet(),pending=ops.stack(value,false);
  while(pending.length){
    const finish=ops.pop(pending),item=ops.pop(pending);if(!item||typeof item!=='object'){if(typeof item==='function'||typeof item==='symbol')return null;continue;}
    if(finish){ops.setDelete(active,item);continue;}
    if(ops.setHas(active,item))return null;if(ops.mapHas(nodes,item))continue;
    if(!ops.array(item)&&ops.prototype(item)!==Object.prototype&&ops.prototype(item)!==null)return null;
    if(ops.symbols(item).length)return null;
    const names=ops.names(item),entries=ops.entries();let hasChildren=false;
    for(let index=0;index<names.length;index++){
      const key=names[index];
      if(ops.array(item)&&key==='length')continue;
      const descriptor=ops.descriptor(item,key);
      if(!descriptor.enumerable||!ops.hasOwn(descriptor,'value'))return null;
      const child=descriptor.value;
      ops.append(entries,key,child);
      // Only objects and unsupported leaves need a visit. Stack them in
      // insertion order so a later sibling's trap still runs first.
      const type=typeof child;
      if(child!==null&&(type==='object'||type==='function'||type==='symbol')){
        if(!hasChildren){ops.setAdd(active,item);ops.push(pending,item,true);hasChildren=true;}
        ops.push(pending,child,false);
      }
    }
    ops.mapSet(nodes,item,entries);
  }
  return nodes;
}
function copyVerifiedTree(value){
  const nodes=verifiedGraphNodes(value);if(!nodes)return clone(value);
  return copyVerifiedGraph(value,nodes);
}
function copyVerifiedGraph(value,sourceNodes,capturedNodes=null,arrayLengths=null){
  if(!value||typeof value!=='object')return value;
  const ops=capturedNodes?guardedGraphOperations():liveGraphOperations,copies=ops.map();
  const dataPrototype=capturedNodes&&ops.prototype({});
  const descriptor=capturedNodes&&(!ops.descriptor(dataPrototype,'get')&&!ops.descriptor(dataPrototype,'set')?
    {value:null,enumerable:true,writable:true,configurable:true}:
    {__proto__:null,value:null,enumerable:true,writable:true,configurable:true});
  ops.forEachNode(sourceNodes,(entries,source)=>{
    ops.mapSet(copies,source,ops.array(source)?ops.arrayOfLength(arrayLengths?ops.mapGet(arrayLengths,source):source.length):{});
  });
  ops.forEachNode(sourceNodes,(entries,source)=>{
    const target=ops.mapGet(copies,source),captured=capturedNodes?ops.entries():null;
    for(let index=0;index<entries.length;index+=2){
      const child=entries[index+1],copy=child&&typeof child==='object'?ops.mapGet(copies,child):child;
      if(captured){
        // All source callbacks finished before the private fill; this checked
        // descriptor cannot hand the child to an inherited accessor.
        descriptor.value=copy;ops.define(target,entries[index],descriptor);
        ops.append(captured,entries[index],copy);
      }else Object.defineProperty(target,entries[index],{value:copy,enumerable:true,writable:true,configurable:true});
    }
    if(captured)ops.mapSet(capturedNodes,target,captured);
  });
  return ops.mapGet(copies,value);
}
// Copy only private ordinary operational values, retaining string primitives
// without recopying their bytes. Preserve shared aliases and mutable-container
// isolation; accessors, symbols, cycles and exotic values use the native clone.
function cloneOperationalPatchValue(value){
  // A caller or a replaceable hook can supply an inspection trap. Its
  // qualification and copy are separate observations; the second walk owns
  // the values validated by the write.
  if(!operationalCloneBindingCurrent()||!verifiedGraphNodes(value))return clone(value);
  const copy=copyVerifiedTree(value);
  globalThis.closedLoopPromptEngine?.copyRetainedPromptContextFiles?.(value,copy);
  return copy;
}
function verifiedValuesEqual(before,after){
  const leftNodes=verifiedGraphNodes(before),rightNodes=verifiedGraphNodes(after);
  return verifiedNodeValuesEqual(before,after,leftNodes,rightNodes);
}
// General equality observes live reflection. An audited snapshot must never
// enter a replaced method: reading a candidate array's length can run a Proxy
// trap, replace a method, then restore it during that method's first call.
const liveGraphOperations={
  same:(left,right)=>Object.is(left,right),array:value=>Array.isArray(value),
  arrayOfLength:size=>new Array(size),
  forEachNode:(nodes,visit)=>Map.prototype.forEach.call(nodes,visit),
  stack:(left,right)=>[left,right],push:(stack,left,right)=>stack.push(left,right),pop:stack=>stack.pop(),
  map:()=>new Map(),weakMap:()=>new WeakMap(),weakSet:()=>new WeakSet(),
  mapGet:(map,key)=>map.get(key),mapSet:(map,key,value)=>map.set(key,value),mapHas:(map,key)=>map.has(key),
  weakGet:(map,key)=>map.get(key),weakSetValue:(map,key,value)=>map.set(key,value),
  setHas:(set,value)=>set.has(value),setAdd:(set,value)=>set.add(value)
};
let privateGraphOperations;
function guardedGraphOperations(){
  if(privateGraphOperations)return privateGraphOperations;
  // Called only after the full native-binding guard has admitted this realm.
  const bind=method=>Function.prototype.call.bind(method);
  const map=Map,weakMap=WeakMap,weakSet=WeakSet,array=Array,withoutPrototype=Object.setPrototypeOf;
  privateGraphOperations={
    same:Object.is,array:Array.isArray,
    prototype:Object.getPrototypeOf,symbols:Object.getOwnPropertySymbols,names:Object.getOwnPropertyNames,
    descriptor:Object.getOwnPropertyDescriptor,hasOwn:Object.hasOwn,
    entries:()=>withoutPrototype([],null),arrayOfLength:size=>new array(size),define:Object.defineProperty,
    forEachNode:bind(map.prototype.forEach),
    // No source trap can intercept a private pair through an inherited
    // array index or a collection method while length inspection runs.
    stack:(left,right)=>({length:2,tail:{left,right,parent:null}}),
    push:(stack,left,right)=>{stack.tail={left,right,parent:stack.tail};stack.length+=2;},
    pop:stack=>{const tail=stack.tail;if(--stack.length%2)return tail.right;stack.tail=tail.parent;return tail.left;},
    append:(items,key,value)=>{const i=items.length;items[i]=key;items[i+1]=value;},
    map:()=>new map(),weakMap:()=>new weakMap(),weakSet:()=>new weakSet(),
    mapGet:bind(map.prototype.get),mapSet:bind(map.prototype.set),mapHas:bind(map.prototype.has),
    weakGet:bind(weakMap.prototype.get),weakSetValue:bind(weakMap.prototype.set),
    setHas:bind(weakSet.prototype.has),setAdd:bind(weakSet.prototype.add),setDelete:bind(weakSet.prototype.delete)
  };
  return privateGraphOperations;
}
function verifiedNodeValuesEqual(before,after,leftNodes,rightNodes,ops=liveGraphOperations){
  if(!leftNodes||!rightNodes)return false;
  const pending=ops.stack(before,after),compared=ops.weakMap();let additionalPartners;
  while(pending.length){
    const right=ops.pop(pending),left=ops.pop(pending);if(ops.same(left,right))continue;
    if(!left||!right||typeof left!=='object'||typeof right!=='object'||ops.array(left)!==ops.array(right))return false;
    if(ops.array(left)&&left.length!==right.length)return false;
    const previous=ops.weakGet(compared,left);
    if(previous===right)continue;
    if(!previous)ops.weakSetValue(compared,left,right);
    else{
      additionalPartners||=ops.weakMap();
      let partners=ops.weakGet(additionalPartners,left);if(partners&&ops.setHas(partners,right))continue;
      if(!partners){partners=ops.weakSet();ops.weakSetValue(additionalPartners,left,partners);}ops.setAdd(partners,right);
    }
    const entries=ops.mapGet(leftNodes,left),otherEntries=ops.mapGet(rightNodes,right);if(entries.length!==otherEntries.length)return false;
    // Both graph inspections are complete. Equal key order can use their
    // captured descriptors directly without a lookup map.
    let sameOrder=true;for(let index=0;index<entries.length;index+=2)if(entries[index]!==otherEntries[index]){sameOrder=false;break;}
    if(sameOrder){for(let index=1;index<entries.length;index+=2){
      const item=entries[index],other=otherEntries[index];if(ops!==liveGraphOperations&&ops.same(item,other))continue;ops.push(pending,item,other);
    }}
    else{
      const other=ops.map();
      for(let index=0;index<otherEntries.length;index+=2)ops.mapSet(other,otherEntries[index],otherEntries[index+1]);
      for(let index=0;index<entries.length;index+=2){const key=entries[index];if(!ops.mapHas(other,key))return false;const item=entries[index+1],match=ops.mapGet(other,key);if(ops===liveGraphOperations||!ops.same(item,match))ops.push(pending,item,match);}
    }
  }
  return true;
}


// A single checkpoint owner may retain the graph description of its own
// detached ordinary snapshot. Current candidates are always rediscovered.
// The existing null-root hash scope supplies only its full primitive guard;
// no digest or validation result is cached or carried across a save.
function releaseCheckpointValueSnapshot(proof){
  const scope=proof.scope;proof.nodes=null;proof.scope=null;
  // Private cleanup must not replace a transaction or comparison error when
  // a diagnostic realm has replaced a primitive used by scope disposal.
  if(scope)try{hash.disposeCanonicalDigestScope(scope);}catch{}
}
function checkpointSnapshotPrimitivesCurrent(proof){
  if(!proof.scope)return false;
  try{return hash.canonicalDigestScopeMatches(proof.scope,null);}catch{return false;}
}
function copyCheckpointValueSnapshot(value){
  const proof={snapshot:undefined,nodes:null,scope:null};
  try{proof.scope=hash.createCanonicalDigestScope(null);}catch{}
  if(!checkpointSnapshotPrimitivesCurrent(proof)){releaseCheckpointValueSnapshot(proof);proof.snapshot=copyVerifiedTree(value);return proof;}
  let completed=false;
  try{
    // The input can replace a collection method during reflection. Discovery
    // must never hand its private map or entry arrays to that method; a later
    // native check cannot tell whether it already retained or modified them.
    const ops=guardedGraphOperations(),sourceNodes=verifiedGraphNodes(value,ops);
    if(!sourceNodes){proof.snapshot=clone(value);releaseCheckpointValueSnapshot(proof);completed=true;return proof;}
    // Array length reads can run user code. Finish those reads before any
    // private target exists and recheck the guard before populating it.
    const arrayLengths=ops.map();let numericLengths=true;
    ops.forEachNode(sourceNodes,(entries,source)=>{
      if(ops.array(source)){
        const size=source.length;ops.mapSet(arrayLengths,source,size);
        // new Array(object) inserts the caller's object as an element.
        // Preserve that unusual copy behavior without attesting its contents.
        if(typeof size!=='number')numericLengths=false;
      }
    });
    if(!numericLengths||!checkpointSnapshotPrimitivesCurrent(proof)){
      releaseCheckpointValueSnapshot(proof);proof.snapshot=copyVerifiedGraph(value,sourceNodes,null,arrayLengths);completed=true;return proof;
    }
    const nodes=ops.map();
    proof.snapshot=copyVerifiedGraph(value,sourceNodes,nodes,arrayLengths);proof.nodes=nodes;
    if(!checkpointSnapshotPrimitivesCurrent(proof))releaseCheckpointValueSnapshot(proof);
    completed=true;return proof;
  }finally{if(!completed)releaseCheckpointValueSnapshot(proof);}
}
function unchangedCheckpointValueSnapshot(proof,current){
  if(proof.nodes&&checkpointSnapshotPrimitivesCurrent(proof)){
    try{
      const currentNodes=verifiedGraphNodes(current,guardedGraphOperations());
      if(checkpointSnapshotPrimitivesCurrent(proof)){
        const equal=verifiedNodeValuesEqual(proof.snapshot,current,proof.nodes,currentNodes,guardedGraphOperations());
        if(checkpointSnapshotPrimitivesCurrent(proof))return equal;
      }
    }catch(error){releaseCheckpointValueSnapshot(proof);throw error;}
  }
  // Invalidate before the original path can expose the private snapshot to a
  // replaced reflection primitive. Restoring that primitive cannot revive it.
  releaseCheckpointValueSnapshot(proof);
  return verifiedValuesEqual(proof.snapshot,current);
}

const VERIFIED_PROJECT_INTEGRITY=Symbol('private verified project integrity');
// An audited private receipt or source copy may keep the graph description
// captured while its snapshot was copied (copyCheckpointValueSnapshot), so a
// comparison walks only the current value. Only sites whose snapshot is never
// handed to replaceable code or used as data opt in. A changed primitive
// releases the captured nodes for good and both sides are walked again.
const CAPTURED_PROJECT_INTEGRITY=Symbol('private captured project integrity'),capturedIntegrityProofs=new WeakMap(),capturedValueProofs=new WeakMap();
function verifiedProjectIntegrity(project,digest,capture=null){
  if(capture!==CAPTURED_PROJECT_INTEGRITY)return {kind:VERIFIED_PROJECT_INTEGRITY,project,digest,snapshot:copyVerifiedTree(project)};
  const proof=copyCheckpointValueSnapshot(project),receipt={kind:VERIFIED_PROJECT_INTEGRITY,project,digest,snapshot:proof.snapshot};
  if(proof.nodes)capturedIntegrityProofs.set(receipt,proof);return receipt;
}
// A private carrier spread from a captured receipt (a read or a commit proof)
// keeps the capture only while it carries that receipt's own snapshot.
function carryCapturedIntegrity(carrier,receipt){const proof=capturedIntegrityProofs.get(receipt);if(proof&&carrier.snapshot===proof.snapshot)capturedIntegrityProofs.set(carrier,proof);return carrier;}
function capturedSnapshotMatches(receipt,current){const proof=capturedIntegrityProofs.get(receipt);return proof&&proof.snapshot===receipt.snapshot?unchangedCheckpointValueSnapshot(proof,current):verifiedValuesEqual(receipt.snapshot,current);}
function unchangedVerifiedProject(receipt,project,digest){return receipt?.kind===VERIFIED_PROJECT_INTEGRITY&&receipt.project===project&&receipt.digest===digest&&capturedSnapshotMatches(receipt,project);}
// The same capture for a private copy of a stored source row or journal.
function capturedPrivateCopy(value){const proof=copyCheckpointValueSnapshot(value);if(proof.nodes&&proof.snapshot&&typeof proof.snapshot==='object')capturedValueProofs.set(proof.snapshot,proof);return proof.snapshot;}
function privateCopyMatches(copy,current){const proof=copy&&typeof copy==='object'?capturedValueProofs.get(copy):undefined;return proof?unchangedCheckpointValueSnapshot(proof,current):verifiedValuesEqual(copy,current);}
// Private physical storage only. Canonical values and their hash schemas do not change.
const PHYSICAL_SHARED_STRING_SCHEMA='closed-loop-record-parts/2';
const PHYSICAL_RECORD_SCHEMA='closed-loop-record-parts/1',PHYSICAL_PART_SCHEMA='closed-loop-record-part/1';
const QUARANTINE_RECORD_SCHEMA='closed-loop-quarantine-record-parts/1',QUARANTINE_OPAQUE_SCHEMA='closed-loop-quarantine-physical-json/1';
// Inline threshold on the weighted graph estimate (64 B per scalar, 128 B per object or field, 2 B per string code unit;
// about 2.3-3.1x the JSON byte length of real projects). Measured 2026-10-31 on stored projects: 5.2-8.8 MB of JSON at
// Stage 7-8 already exceeded a 16 MiB estimate, so every ordinary write from Stage 7 onward took the packed path and a
// single 6.3 MB transition write cost 12.2 s against 3.0 s inline (same adapter); a 64 MiB estimate was crossed again
// around Stage 12 of the deferred prefix lifecycle (33 MB of JSON by Stage 17, 70% of it retained instruction text),
// quadrupling each later step. The specification describes no packing threshold; packing exists for rows too large to
// store as one value. 256 MiB (about 100 MB of JSON) keeps every realistic project inline through Stage 30 and still
// packs genuinely oversized rows; the packed codec, its integrity checks and existing packed generations are unchanged,
// and the codec tests exercise packing below this threshold explicitly.
const PHYSICAL_INLINE_BYTES=256*1024*1024,PHYSICAL_PART_UNITS=262144,PHYSICAL_PART_COMMANDS=1024,PHYSICAL_STRING_FRAGMENT=65536,PHYSICAL_INLINE_STRING=4096;
const physicalPartPrefix=generation=>'recordPart:v1:'+generation+':';
const physicalPartKey=(generation,index)=>physicalPartPrefix(generation)+String(index);
const physicalInvalid=message=>storageError('Stored physical record is invalid: '+message,'PHYSICAL_RECORD_INVALID');
const physicalUnsupported=Symbol('unsupported physical graph');
function physicalOwnArray(value,length=null){
 if(!Array.isArray(value)||length!==null&&value.length!==length||Object.getOwnPropertyNames(value).length!==value.length+1||Object.keys(value).length!==value.length||Object.getOwnPropertySymbols(value).length)return false;
 for(let index=0;index<value.length;index++){const d=Object.getOwnPropertyDescriptor(value,String(index));if(!d||!d.enumerable||!Object.hasOwn(d,'value'))return false;}return true;
}
function physicalExactKeys(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getOwnPropertySymbols(value).length)return false;
 const actual=Object.getOwnPropertyNames(value);return actual.length===keys.length&&actual.every(key=>keys.includes(key))&&keys.every(key=>{const d=Object.getOwnPropertyDescriptor(value,key);return d&&d.enumerable&&Object.hasOwn(d,'value');});
}
function physicalGraphFields(value){
 const prototype=Object.getPrototypeOf(value);
 if(!Array.isArray(value)&&prototype!==Object.prototype&&prototype!==null||Array.isArray(value)&&prototype!==Array.prototype||Object.getOwnPropertySymbols(value).length)throw physicalUnsupported;
 const keys=Object.keys(value),entries=[];
 for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!Object.hasOwn(d,'value'))throw physicalUnsupported;entries.push([key,d.value]);}
 return entries;
}
function physicalBlobMetadataUnits(value){return value.type.length+(typeof File==='function'&&value instanceof File?value.name.length:0);}
function physicalGraphEstimate(value){
 const pending=[value],seen=new Set();let bytes=0;
 while(pending.length){const item=pending.pop(),type=typeof item;
  if(type==='string'){bytes+=item.length*2+64;}
  else if(item===null||type==='undefined'||type==='boolean'||type==='number')bytes+=64;
  else if(type!=='object')throw physicalUnsupported;
  else if(!seen.has(item)){seen.add(item);bytes+=128;if(item instanceof Blob)bytes+=physicalBlobMetadataUnits(item)*2;else{for(const [key,child]of physicalGraphFields(item)){bytes+=key.length*2+128;pending.push(child);}}}
  // Saturate the estimate, but finish eligibility discovery; unsupported values
  // retain the prior native path rather than being silently normalized.
  if(bytes>PHYSICAL_INLINE_BYTES)bytes=PHYSICAL_INLINE_BYTES+1;
 }return bytes;
}
function physicalStringUnits(value){
 const pending=[value],seen=new Set();let units=0;
 while(pending.length){const item=pending.pop();if(typeof item==='string')units+=item.length;
  else if(item instanceof Blob)units+=physicalBlobMetadataUnits(item);
  else if(item&&typeof item==='object'){if(seen.has(item))throw physicalInvalid('cyclic physical command');seen.add(item);if(!physicalOwnArray(item))throw physicalInvalid('non-array physical command');for(const child of item)pending.push(child);}
  if(!Number.isSafeInteger(units))throw physicalInvalid('physical string count overflow');
 }return units;
}
function physicalPartHeaderUnits(part){return part.key.length+part.value.schema.length+part.value.ownerStore.length+part.value.ownerKey.length+part.value.generation.length+String(part.updatedAt).length;}
function encodePhysicalRow(row,ownerStore,payloadField,{force=false,quarantineEncoding=false}={}){
 const ownerKey=ownerStore===PROJECTS?row.jobId:row.key;
 if(quarantineEncoding&&(ownerStore!==META||typeof ownerKey!=='string'||!ownerKey.startsWith('quarantine:')||payloadField!=='value'||!quarantineOwnMarker(row)||row.value?.schema!==QUARANTINE_OPAQUE_SCHEMA))throw physicalInvalid('quarantine write boundary');
 if(typeof ownerKey!=='string'||![PROJECTS,META].includes(ownerStore)||payloadField!==(ownerStore===PROJECTS?'project':'value')||!Object.hasOwn(row,payloadField)||Object.hasOwn(row,'storageEncoding'))throw physicalInvalid('write boundary');
 try{if(!force&&physicalGraphEstimate(row[payloadField])<=PHYSICAL_INLINE_BYTES)return {logical:row,root:row,parts:[],packed:false};}
 catch(error){if(error===physicalUnsupported)return {logical:row,root:row,parts:[],packed:false};throw error;}
 const generation=crypto.randomUUID();if(typeof generation!=='string'||!/^[-a-zA-Z0-9]{1,128}$/.test(generation))throw physicalInvalid('new generation');
 const parts=[],stamp=now();let part=null,partUnits=0,commandCount=0,stringCodeUnits=0,nextString=0;const nodes=new Map(),queue=[],blobs=new Map();
 const newPart=()=>{part={key:physicalPartKey(generation,parts.length),value:{schema:PHYSICAL_PART_SCHEMA,ownerStore,ownerKey,generation,index:parts.length,last:false,commands:[]},updatedAt:stamp};partUnits=physicalPartHeaderUnits(part);if(partUnits>PHYSICAL_PART_UNITS/2)throw physicalUnsupported;parts.push(part);};
 const emit=command=>{const units=physicalStringUnits(command);if(units>PHYSICAL_PART_UNITS/2)throw physicalInvalid('physical command is too large');if(!part||part.value.commands.length>=PHYSICAL_PART_COMMANDS||partUnits+units>PHYSICAL_PART_UNITS)newPart();part.value.commands.push(command);partUnits+=units;commandCount++;};
 // The public project and backup still contain ordinary strings. Native rows
 // share repeated long strings inside this generation, including after reload.
 const sharedStrings=new Map();let usesSharedStrings=false;
 const textToken=text=>{stringCodeUnits+=text.length;if(!Number.isSafeInteger(stringCodeUnits))throw physicalInvalid('logical string count overflow');if(text.length<=PHYSICAL_INLINE_STRING)return ['string',text];
  if(!quarantineEncoding&&sharedStrings.has(text)){
    usesSharedStrings=true;
    return ['sharedStringRef',sharedStrings.get(text)];
  }
  const id=nextString++;
  if(!quarantineEncoding&&sharedStrings.size<4096)sharedStrings.set(text,id);
  emit(['stringStart',id]);let index=0;for(let offset=0;offset<text.length;offset+=PHYSICAL_STRING_FRAGMENT)emit(['stringPart',id,index++,text.slice(offset,offset+PHYSICAL_STRING_FRAGMENT)]);emit(['stringEnd',id,text.length]);return ['stringRef',id];};
 const token=item=>{if(item===null)return ['null'];switch(typeof item){case 'undefined':return ['undefined'];case 'boolean':return ['boolean',item];case 'string':return textToken(item);case 'number':return ['number',Object.is(item,-0)?'-0':Number.isNaN(item)?'NaN':item===Infinity?'Infinity':item===-Infinity?'-Infinity':item];case 'object':break;default:throw physicalUnsupported;}
  if(item instanceof Blob){if(physicalBlobMetadataUnits(item)>PHYSICAL_PART_UNITS/4)throw physicalUnsupported;let id=blobs.get(item);if(id===undefined){id=blobs.size;blobs.set(item,id);emit(['blob',id,item]);}return ['blobRef',id];}
  let entry=nodes.get(item);if(!entry){entry={id:nodes.size,kind:Array.isArray(item)?'array':'object',value:item,entries:physicalGraphFields(item)};nodes.set(item,entry);queue.push(entry);}return ['objectRef',entry.id,entry.kind];};
 try{
  emit(['root',token(row[payloadField])]);
  for(let at=0;at<queue.length;at++){const entry=queue[at];emit(['node',entry.id,entry.kind]);for(const [key,value]of entry.entries){const keyToken=textToken(key),valueToken=token(value);emit(['property',entry.id,keyToken,valueToken]);}emit(['endNode',entry.id,entry.entries.length,entry.kind==='array'?entry.value.length:null]);}
 }catch(error){if(error===physicalUnsupported)return {logical:row,root:row,parts:[],packed:false};throw error;}
 parts.at(-1).value.last=true;
 const storageEncoding={schema:quarantineEncoding?QUARANTINE_RECORD_SCHEMA:usesSharedStrings?PHYSICAL_SHARED_STRING_SCHEMA:PHYSICAL_RECORD_SCHEMA,payloadField,ownerStore,ownerKey,generation,partCount:parts.length,commandCount,stringCodeUnits},root={...row,storageEncoding};delete root[payloadField];
 return {logical:row,root,parts,packed:true};
}
function physicalEnvelope(row,ownerStore,payloadField){
 if(!row||!Object.hasOwn(row,'storageEncoding'))return null;
 const e=row.storageEncoding,ownerKey=ownerStore===PROJECTS?row.jobId:row.key;
 if(!physicalExactKeys(e,['schema','payloadField','ownerStore','ownerKey','generation','partCount','commandCount','stringCodeUnits'])||!(e.schema===PHYSICAL_RECORD_SCHEMA||e.schema===PHYSICAL_SHARED_STRING_SCHEMA||e.schema===QUARANTINE_RECORD_SCHEMA&&ownerStore===META&&typeof ownerKey==='string'&&ownerKey.startsWith('quarantine:')&&payloadField==='value'&&quarantineOwnMarker(row))||e.payloadField!==payloadField||e.ownerStore!==ownerStore||e.ownerKey!==ownerKey||typeof ownerKey!=='string'||typeof e.generation!=='string'||!/^[-a-zA-Z0-9]{1,128}$/.test(e.generation)||Object.hasOwn(row,payloadField)||!Number.isSafeInteger(e.partCount)||e.partCount<1||!Number.isSafeInteger(e.commandCount)||e.commandCount<1||!Number.isSafeInteger(e.stringCodeUnits)||e.stringCodeUnits<0)throw physicalInvalid('root envelope');
 return e;
}
function decodePhysicalRow(row,ownerStore,payloadField,parts){
 const e=physicalEnvelope(row,ownerStore,payloadField);if(!e)return row;
 if(!Array.isArray(parts)||parts.length!==e.partCount)throw physicalInvalid('part inventory count');
 const nodes=new Map(),strings=new Map(),blobs=new Map(),usedBlobs=new Set();const canonicalPayload=ownerStore===PROJECTS||ownerStore===META&&e.ownerKey.startsWith('responseOperations:');let rootSeen=false,rootValue,commands=0,stringCodeUnits=0,activeNode=null,activeString=null;
 const integer=(value,label)=>{if(!Number.isSafeInteger(value)||value<0)throw physicalInvalid(label);return value;};
 const text=tok=>{if(!physicalOwnArray(tok,2))throw physicalInvalid('string token shape');let value;if(tok[0]==='string'){if(typeof tok[1]!=='string'||tok[1].length>PHYSICAL_INLINE_STRING)throw physicalInvalid('inline string');value=tok[1];}
  else if(tok[0]==='stringRef'){const s=strings.get(integer(tok[1],'string reference'));if(!s?.finished||s.used)throw physicalInvalid('unresolved or repeated string reference');s.used=true;value=s.value;}
  else if(tok[0]==='sharedStringRef'&&e.schema===PHYSICAL_SHARED_STRING_SCHEMA){
   const s=strings.get(integer(tok[1],'shared string reference'));
   if(!s?.finished||!s.used)throw physicalInvalid('unresolved shared string reference');
   value=s.value;
  }
  else throw physicalInvalid('expected string token');stringCodeUnits+=value.length;if(!Number.isSafeInteger(stringCodeUnits)||stringCodeUnits>e.stringCodeUnits)throw physicalInvalid('logical string overflow');return value;};
 const token=tok=>{if(!physicalOwnArray(tok)||typeof tok[0]!=='string')throw physicalInvalid('token shape');switch(tok[0]){
  case 'null':if(tok.length!==1)throw physicalInvalid('null token');return null;
  case 'undefined':if(tok.length!==1)throw physicalInvalid('undefined token');return undefined;
  case 'boolean':if(tok.length!==2||typeof tok[1]!=='boolean')throw physicalInvalid('boolean token');return tok[1];
  case 'number':if(tok.length!==2)throw physicalInvalid('number token');if(typeof tok[1]==='number'&&Number.isFinite(tok[1])&&!Object.is(tok[1],-0))return tok[1];if(tok[1]==='-0')return -0;if(tok[1]==='NaN')return NaN;if(tok[1]==='Infinity')return Infinity;if(tok[1]==='-Infinity')return -Infinity;throw physicalInvalid('number value');
  case 'string':case 'stringRef':case 'sharedStringRef':return text(tok);
  case 'blobRef':if(tok.length!==2||!blobs.has(integer(tok[1],'blob reference')))throw physicalInvalid('unresolved blob');usedBlobs.add(tok[1]);return blobs.get(tok[1]);
  case 'objectRef':{if(tok.length!==3||!['object','array'].includes(tok[2]))throw physicalInvalid('object reference');const id=integer(tok[1],'object id');let n=nodes.get(id);if(!n){if(id!==nodes.size)throw physicalInvalid('nonconsecutive object id');n={kind:tok[2],value:tok[2]==='array'?[]:{},keys:new Set(),started:false,finished:false};nodes.set(id,n);}if(n.kind!==tok[2])throw physicalInvalid('object kind mismatch');return n.value;}
  default:throw physicalInvalid('unknown token');
 }};
 for(let index=0;index<parts.length;index++){
  const p=parts[index],v=p?.value;
  if(!physicalExactKeys(p,['key','value','updatedAt'])||!physicalExactKeys(v,['schema','ownerStore','ownerKey','generation','index','last','commands'])||p.key!==physicalPartKey(e.generation,index)||v.schema!==PHYSICAL_PART_SCHEMA||v.ownerStore!==ownerStore||v.ownerKey!==e.ownerKey||v.generation!==e.generation||v.index!==index||v.last!==(index===parts.length-1)||typeof p.updatedAt!=='string'||!physicalOwnArray(v.commands)||v.commands.length<1||v.commands.length>PHYSICAL_PART_COMMANDS||physicalPartHeaderUnits(p)+physicalStringUnits(v.commands)>PHYSICAL_PART_UNITS)throw physicalInvalid('part identity or size');
  for(const c of v.commands){commands++;if(!physicalOwnArray(c)||typeof c[0]!=='string')throw physicalInvalid('command shape');
   switch(c[0]){
    case 'stringStart':{if(c.length!==2||activeString!==null||integer(c[1],'string id')!==strings.size)throw physicalInvalid('string start');strings.set(c[1],{pieces:[],units:0,next:0,finished:false,used:false});activeString=c[1];break;}
    case 'stringPart':{const s=strings.get(c[1]);if(c.length!==4||activeString!==c[1]||!s||c[2]!==s.next||typeof c[3]!=='string'||!c[3].length||c[3].length>PHYSICAL_STRING_FRAGMENT)throw physicalInvalid('string part');s.next++;s.units+=c[3].length;if(!Number.isSafeInteger(s.units))throw physicalInvalid('string length overflow');s.pieces.push(c[3]);break;}
    case 'stringEnd':{const s=strings.get(c[1]);if(c.length!==3||activeString!==c[1]||!s||c[2]!==s.units||s.units<=PHYSICAL_INLINE_STRING)throw physicalInvalid('string end');s.value=s.pieces.join('');s.pieces=null;s.finished=true;activeString=null;break;}
    case 'blob':if(c.length!==3||activeString!==null||integer(c[1],'blob id')!==blobs.size||!(c[2] instanceof Blob))throw physicalInvalid('blob command');blobs.set(c[1],c[2]);break;
    case 'root':if(c.length!==2||rootSeen||activeString!==null||activeNode!==null)throw physicalInvalid('root command');rootValue=token(c[1]);rootSeen=true;break;
    case 'node':{const n=nodes.get(c[1]);if(c.length!==3||!rootSeen||activeString!==null||activeNode!==null||!n||n.kind!==c[2]||n.started)throw physicalInvalid('node command');n.started=true;activeNode=c[1];break;}
    case 'property':{const n=nodes.get(c[1]);if(c.length!==4||activeString!==null||activeNode!==c[1]||!n||n.finished)throw physicalInvalid('property command');const key=text(c[2]);if(n.keys.has(key)||n.kind==='array'&&key==='length')throw physicalInvalid('duplicate property');const value=token(c[3]);Object.defineProperty(n.value,key,{value,enumerable:true,writable:true,configurable:true});n.keys.add(key);break;}
    case 'endNode':{const n=nodes.get(c[1]);if(c.length!==4||activeString!==null||activeNode!==c[1]||!n||c[2]!==n.keys.size)throw physicalInvalid('node end');if(n.kind==='array'){if(!Number.isInteger(c[3])||c[3]<0||c[3]>4294967295||n.value.length>c[3])throw physicalInvalid('array length');if(canonicalPayload&&(n.keys.size!==c[3]||[...n.keys].some(key=>!/^(?:0|[1-9]\d*)$/.test(key)||Number(key)>=c[3])))throw physicalInvalid('sparse canonical array');n.value.length=c[3];}else if(c[3]!==null)throw physicalInvalid('object length');n.finished=true;activeNode=null;break;}
    default:throw physicalInvalid('unknown command');
   }
  }
 }
 if(!rootSeen||activeNode!==null||activeString!==null||commands!==e.commandCount||stringCodeUnits!==e.stringCodeUnits||[...nodes.values()].some(n=>!n.finished)||[...strings.values()].some(s=>!s.finished||!s.used)||usedBlobs.size!==blobs.size)throw physicalInvalid('incomplete graph');
 const logical={...row,[payloadField]:rootValue};delete logical.storageEncoding;return logical;
}

// Captures only the codec's own ordinary graph domain. Blob/File leaves are
// immutable native carriers: retain identity, never infer byte equality from
// size/type. A separately read Blob is not an equal private snapshot leaf.
function copyPhysicalGraph(value){
 const copies=new Map(),queue=[];
 const take=item=>{if(item===null||typeof item!=='object'){if(!['undefined','boolean','number','string'].includes(typeof item)&&item!==null)throw physicalUnsupported;return item;}if(item instanceof Blob)return item;if(copies.has(item))return copies.get(item);const fields=physicalGraphFields(item),copy=Array.isArray(item)?new Array(item.length):{};copies.set(item,copy);queue.push([copy,fields]);return copy;};
 // Completed descriptors are no longer needed. Keep breadth-first discovery
 // and the alias map unchanged, without retaining every processed field pair.
 const result=take(value);for(let i=0;i<queue.length;i++){const [copy,fields]=queue[i];for(const [key,child]of fields)Object.defineProperty(copy,key,{value:take(child),enumerable:true,writable:true,configurable:true});queue[i]=null;}return result;
}
function physicalValuesEqual(before,after){
 const leftToRight=new Map(),rightToLeft=new Map(),pending=[[before,after]];
 try{while(pending.length){const [left,right]=pending.pop();if(Object.is(left,right))continue;if(!left||!right||typeof left!=='object'||typeof right!=='object'||left instanceof Blob||right instanceof Blob||Array.isArray(left)!==Array.isArray(right))return false;if(leftToRight.has(left)){if(leftToRight.get(left)!==right)return false;continue;}if(rightToLeft.has(right))return false;leftToRight.set(left,right);rightToLeft.set(right,left);if(Array.isArray(left)&&left.length!==right.length)return false;const a=physicalGraphFields(left),b=physicalGraphFields(right);if(a.length!==b.length)return false;const fields=new Map(b);for(const [key,value]of a){if(!fields.has(key))return false;pending.push([value,fields.get(key)]);}}return true;}catch(error){if(error===physicalUnsupported)return false;throw error;}
}
// Transaction adapters for the private physical format. No Blob/crypto await.
function physicalGeneration(value){return typeof value==='string'&&/^[-a-zA-Z0-9]{1,128}$/.test(value)?value:null;}
async function physicalGenerationRecords(tx,generation){
 if(!physicalGeneration(generation))return {keys:[],records:[],unavailable:true};
 // The trailing colon has a finite exclusive successor. Select this complete
 // generation in IndexedDB so unrelated metadata/page keys are never cloned.
 const meta=tx.objectStore(META),prefix=physicalPartPrefix(generation),range=IDBKeyRange.bound(prefix,prefix.slice(0,-1)+';',false,true),all=await request(meta.getAllKeys(range)),keys=all.filter(key=>typeof key==='string'&&key.startsWith(prefix)),records=[];
 // Count comes from actual storage, never the untrusted envelope. Preserve
 // actual keys separately from row.key so damaged identities remain evidence.
 for(let offset=0;offset<keys.length;offset+=32){const slice=keys.slice(offset,offset+32),values=await Promise.all(slice.map(key=>request(meta.get(key))));for(let i=0;i<slice.length;i++)records.push({key:slice[i],row:values[i]});}
 return {keys,records,unavailable:false};
}
function orderedPhysicalParts(root,ownerStore,payloadField,inventory){
 const e=physicalEnvelope(root,ownerStore,payloadField);
 if(!e)return [];
 if(inventory.unavailable||inventory.records.length!==e.partCount)throw physicalInvalid('actual generation inventory');
 const byKey=new Map();for(const entry of inventory.records){if(typeof entry.key!=='string'||byKey.has(entry.key)||entry.row?.key!==entry.key)throw physicalInvalid('physical key identity');byKey.set(entry.key,entry.row);}
 const parts=[];for(let index=0;index<inventory.records.length;index++){const row=byKey.get(physicalPartKey(e.generation,index));if(!row)throw physicalInvalid('missing, noncanonical or trailing part index');parts.push(row);}return parts;
}
async function readPhysicalStoredSource(tx,ownerStore,key,payloadField,providedRoot){
 const root=arguments.length>=5?providedRoot:await request(tx.objectStore(ownerStore).get(key));
 if(ownerStore===META){
   assertLegacyHistoryCarrier(root);
   if(key==='recoveryCatalog'&&catalogSize(root)!==null)return {logical:await readHistoryListings(tx.objectStore(META),root),root,records:[],identity:null,packed:false};
   if(root&&Object.hasOwn(root,'historyPages')){
     if(root.key!==key)throw invalidHistoryPages();
     return {logical:await hydrateHistoryPages(tx.objectStore(META),root),root,records:[],identity:null,packed:false};
   }
 }
 if(ownerStore===META&&typeof key==='string'&&key.startsWith('quarantine:')&&root&&Object.hasOwn(root,'quarantineEncoding')&&root.storageEncoding?.schema!==QUARANTINE_RECORD_SCHEMA)throw physicalInvalid('quarantine reserved marker without its version');
 if(!root||!Object.hasOwn(root,'storageEncoding'))return {logical:root,root,records:[],identity:null,packed:false};
 let inventory={keys:[],records:[],unavailable:true};
 try{
  // Capture available physical rows even when the envelope grammar is bad.
  inventory=await physicalGenerationRecords(tx,root.storageEncoding?.generation);
  if((ownerStore===PROJECTS?root.jobId:root.key)!==key)throw physicalInvalid('requested root identity');
  const parts=orderedPhysicalParts(root,ownerStore,payloadField,inventory),logical=decodePhysicalRow(root,ownerStore,payloadField,parts),records=parts.map(part=>({key:part.key,row:part}));
  // Native get detached these private part rows from storage. Decoding only
  // shares immutable leaves; keep a separate identity inventory, not a second
  // command graph. Outer root metadata is shared by the logical spread, so copy it.
  const identity={root:copyPhysicalGraph(root),records:records.map(({key,row})=>({key,row}))};
  return {logical,root,records,identity,packed:true};
 }catch(error){
  if(error?.code==='PHYSICAL_RECORD_INVALID')error.physicalCapture={ownerStore,key,payloadField,root,records:inventory.records,inventoryUnavailable:inventory.unavailable,claimed:root.storageEncoding||null};
  throw error;
 }
}
async function readPhysicalProjectSources(tx,jobId){
 const id=String(jobId),rowSource=await readPhysicalStoredSource(tx,PROJECTS,id,'project'),journalSource=await readPhysicalStoredSource(tx,META,operationalKey(id),'value');
 return {row:rowSource.logical,journal:journalSource.logical,rowSource,journalSource,storage:{row:rowSource.identity,journal:journalSource.identity}};
}
function physicalSourcesUnchanged(expected,actual){return physicalValuesEqual(expected||{row:null,journal:null},actual||{row:null,journal:null});}
async function readPhysicalProjectRows(tx){
 const roots=await request(tx.objectStore(PROJECTS).getAll()),rows=[];
 for(const root of roots)rows.push((await readPhysicalStoredSource(tx,PROJECTS,root.jobId,'project',root)).logical);return rows;
}
async function physicalGenerationReferencedElsewhere(tx,source){
 if(!source?.packed)return false;
 const e=source.root.storageEncoding,generation=e?.generation;
 // No shared generations are created by this writer. This additional scan
 // preserves a generation copied/referenced by another corrupt root instead of
 // turning source-format corruption into destructive cleanup authority.
 const roots=await request(tx.objectStore(PROJECTS).getAll());
 for(const row of roots)if(!(e.ownerStore===PROJECTS&&row.jobId===e.ownerKey)&&row?.storageEncoding?.generation===generation)return true;
 const meta=tx.objectStore(META),keys=await request(meta.getAllKeys());
 for(const key of keys){if(typeof key!=='string'||key.startsWith('recordPart:v1:')||e.ownerStore===META&&key===e.ownerKey)continue;
  // Only these root domains are written with the physical codec. Unknown
  // metadata remains untouched; a matching explicit outer marker is retention.
  const row=await request(meta.get(key));if(row?.storageEncoding?.generation===generation)return true;
 }
 return false;
}
async function preparePhysicalRowPut(tx,row,ownerStore,payloadField,oldSource=null,quarantineEncoding=false){
 let snapshot;try{snapshot=copyPhysicalGraph(row);}catch(error){if(error!==physicalUnsupported)throw error;snapshot=null;}const encoded=encodePhysicalRow(row,ownerStore,payloadField,{quarantineEncoding});
 const physicalSnapshot=encoded.packed?{root:copyPhysicalGraph(encoded.root),parts:copyPhysicalGraph(encoded.parts)}:null;
 const source=oldSource||await readPhysicalStoredSource(tx,ownerStore,ownerStore===PROJECTS?row.jobId:row.key,payloadField);
 if(encoded.packed){const present=await physicalGenerationRecords(tx,encoded.root.storageEncoding.generation);if(present.records.length)throw physicalInvalid('new generation already exists');
  if(!physicalValuesEqual(row,decodePhysicalRow(encoded.root,ownerStore,payloadField,encoded.parts)))throw physicalInvalid('encoded values differ from prepared logical row');
 }
 let removeKeys=[],retained=false;
 if(source.packed){
  // A malformed part can never become deletion authority. Read/decoding has
  // already authenticated this exact source inventory in the transaction.
  orderedPhysicalParts(source.root,ownerStore,payloadField,{records:source.records,unavailable:false});
  retained=await physicalGenerationReferencedElsewhere(tx,source);
  if(!retained)removeKeys=source.records.map(entry=>entry.key);
 }
 const prepared={...encoded,ownerStore,payloadField,snapshot,physicalSnapshot,removeKeys,retainedOldParts:retained};assertPreparedPhysicalRow(prepared,row);return prepared;
}
function assertPreparedPhysicalRow(prepared,row){
 if(prepared.snapshot&&!physicalValuesEqual(prepared.snapshot,row)||prepared.physicalSnapshot&&(!physicalValuesEqual(prepared.physicalSnapshot.root,prepared.root)||!physicalValuesEqual(prepared.physicalSnapshot.parts,prepared.parts)))throw storageError('Prepared storage values changed before commit. Refresh and retry.','STALE_PROJECT_REVISION');
}
function commitPhysicalRowPut(tx,prepared,row){
 assertPreparedPhysicalRow(prepared,row);
 const meta=tx.objectStore(META);
 for(let index=0;index<prepared.parts.length;index++){meta.put(prepared.parts[index]);fault('during-physical-part-write');}
 tx.objectStore(prepared.ownerStore).put(prepared.root);fault('during-physical-root-write');
 for(const key of prepared.removeKeys){meta.delete(key);fault('during-physical-old-part-delete');}
 assertPreparedPhysicalRow(prepared,row);
 // Transfer the detached private snapshot, never the mutable values passed to
 // native put. Its only retained consumers are private exact-source proofs.
 return prepared.packed?{root:prepared.physicalSnapshot.root,records:prepared.physicalSnapshot.parts.map(part=>({key:part.key,row:part}))}:null;
}
async function preparePhysicalRowRemoval(tx,ownerStore,key,payloadField,source=null){
 source=source||await readPhysicalStoredSource(tx,ownerStore,key,payloadField);
 if(!source?.root)return {ownerStore,key,removeKeys:[],retainedOldParts:false};
 if(!source.packed)return {ownerStore,key,removeKeys:[],retainedOldParts:false};
 const retained=await physicalGenerationReferencedElsewhere(tx,source);
 return {ownerStore,key,removeKeys:retained?[]:source.records.map(entry=>entry.key),retainedOldParts:retained};
}
function commitPhysicalRowRemoval(tx,prepared){
 tx.objectStore(prepared.ownerStore).delete(prepared.key);
 for(const key of prepared.removeKeys){tx.objectStore(META).delete(key);fault('during-physical-old-part-delete');}
}
function compactPhysicalMissingFacts(root,ownerStore,payloadField,inventory){
 const claim=root?.storageEncoding,declared=claim?.partCount,usableCount=Number.isSafeInteger(declared)&&declared>=0,indices=[];let valid=false,issue=null;
 try{const parts=orderedPhysicalParts(root,ownerStore,payloadField,inventory);decodePhysicalRow(root,ownerStore,payloadField,parts);valid=true;}catch(error){issue=String(error?.code||'PHYSICAL_RECORD_INVALID');}
 const prefix=physicalGeneration(claim?.generation)?physicalPartPrefix(claim.generation):null;
 if(prefix)for(const entry of inventory.records){const suffix=entry.key.startsWith(prefix)?entry.key.slice(prefix.length):'';if(/^(?:0|[1-9]\d*)$/.test(suffix)){const n=Number(suffix);if(Number.isSafeInteger(n)&&n>=0)indices.push(n);}}
 indices.sort((a,b)=>a-b);const unique=[...new Set(indices)],missingRanges=[];let next=0;
 if(usableCount){for(const index of unique){if(index>=declared)break;if(index>next)missingRanges.push([next,index]);next=index+1;}if(next<declared)missingRanges.push([next,declared]);}
 return {complete:valid&&!inventory.unavailable,declaredPartCount:declared??null,actualPartRecordCount:inventory.records.length,presentIndices:unique,missingRanges:usableCount?missingRanges:null,inventoryUnavailable:inventory.unavailable,issue};
}
async function capturePhysicalStoredEvidence(tx,ownerStore,key,payloadField){
 const root=await request(tx.objectStore(ownerStore).get(key));
 if(!root||!Object.hasOwn(root,'storageEncoding'))return {ownerStore,key,payloadField,root,records:[],facts:{complete:true,legacyInline:true},packed:false};
 const inventory=await physicalGenerationRecords(tx,root.storageEncoding?.generation),facts=compactPhysicalMissingFacts(root,ownerStore,payloadField,inventory);
 if((ownerStore===PROJECTS?root.jobId:root.key)!==key){facts.complete=false;facts.issue='PHYSICAL_ROOT_IDENTITY_MISMATCH';}
 return {ownerStore,key,payloadField,root,records:inventory.records,facts,packed:true};
}
async function preparePreservedPhysicalRemoval(tx,capture){
 const result={ownerStore:capture.ownerStore,key:capture.key,removeKeys:[],retainedOldParts:false};
 if(!capture.packed||!capture.root)return result;
 const e=capture.root.storageEncoding;
 // Corrupt ownership cannot designate data for removal. The preserved copy
 // records it, but the source parts stay in place rather than risk other work.
 if(!e||e.ownerStore!==capture.ownerStore||e.ownerKey!==capture.key||!physicalGeneration(e.generation)){result.retainedOldParts=true;return result;}
 const shared=await physicalGenerationReferencedElsewhere(tx,{packed:true,root:capture.root});
 if(shared){result.retainedOldParts=true;return result;}
 for(const entry of capture.records){const v=entry.row?.value,index=v?.index;
  if(Number.isSafeInteger(index)&&index>=0&&entry.key===physicalPartKey(e.generation,index)&&entry.row?.key===entry.key&&v?.schema===PHYSICAL_PART_SCHEMA&&v.ownerStore===capture.ownerStore&&v.ownerKey===capture.key&&v.generation===e.generation)result.removeKeys.push(entry.key);
  else result.retainedOldParts=true;
 }
 return result;
}

function replayOperationalPatches(project,patches){
  const copyPaths=operationalPatchTree(project)&&patches.every(patch=>patch.remove||operationalPatchTree(patch.value));
  const next=copyPaths?copyOperationalAncestor(project):cloneOperationalPatchValue(project);
  for(const patch of patches){
    if(!Array.isArray(patch.path)||!patch.path.length||patch.path.some(key=>typeof key!=='string'||['__proto__','constructor','prototype'].includes(key)))throw storageError('Saved response operation has an invalid field path.','OPERATIONAL_STATE_INTEGRITY_FAILED');
    let target=next;for(const key of patch.path.slice(0,-1)){if(!target||typeof target!=='object'||!Object.hasOwn(target,key))throw storageError('Saved response operation has an unavailable parent.','OPERATIONAL_STATE_INTEGRITY_FAILED');if(copyPaths&&target[key]&&typeof target[key]==='object')target[key]=copyOperationalAncestor(target[key]);target=target[key];}
    const key=patch.path.at(-1);if(patch.remove)delete target[key];else target[key]=cloneOperationalPatchValue(patch.value);
  }
  assertOperationalChange(project,next);
  return next;
}
function applyOperationalJournal(row,journal,checkpointRead=null){
  if(!row||!journal)return row;
  const {sha256,...body}=journal;
  if(sha256!==hash.sha256Value(body)||body.schema!=='closed-loop-response-operations/1'||body.jobId!==String(row.jobId)||body.baseProjectSha256!==row.projectSha256||body.projectRevision!==Number(row.revision)||!Array.isArray(body.patches))throw storageError('Saved response operations do not match their canonical project.','OPERATIONAL_STATE_INTEGRITY_FAILED');
  const next=replayOperationalPatches(row.project,body.patches);
  const primitive=checkpointRead&&rootDigestPrimitivesUnchanged(initialRootDigestPrimitives)?initialRootDigestPrimitives:null;
  const snapshot=primitive&&verifiedGraphNodes(next)?copyVerifiedTree(canonicalProject(next)):null;
  const pair=snapshot?historyProjectDigestsCold(next):null;
  if((pair?pair.projectSha256:projectSha256(next))!==body.projectSha256)throw storageError('Saved response operation contents are corrupt.','OPERATIONAL_STATE_INTEGRITY_FAILED');
  if(pair&&rootDigestPrimitivesUnchanged(primitive)&&verifiedValuesEqual(snapshot,canonicalProject(next))){
    const proof={primitive,snapshot,...pair};checkpointDigestPairs.add(proof);checkpointRead.checkpointDigestPair=proof;
  }
  return {...row,project:next,projectSha256:body.projectSha256};
}
// A successful canonical, operational or current-view checkpoint commit can supply the
// next transaction's private read proof. It is consumed once and only after complete source-value equality;
// ordinary reads/reloads still execute the full cold integrity path.
const ROOT_CERTIFICATE_WRITE=Symbol('private certifiable write'),STARTUP_REFRESH_READ=Symbol('private startup refresh read'),STARTUP_RECOVERY_CAPTURE=Symbol('private recovery capture'),CHECKPOINT_PAIR_READ=Symbol('private checkpoint pair read');
let recentOperationalCommitRead=null;
function takeOperationalCommitRead(row,journal,readPurpose=null,storage=null){
  const proof=recentOperationalCommitRead;recentOperationalCommitRead=null;
  if(!proof||proof.requiredReadPurpose&&proof.requiredReadPurpose!==readPurpose||!row||String(row.jobId)!==projectIdentity(proof.project)||!unchangedVerifiedProject(proof,proof.project,proof.digest)||!privateCopyMatches(proof.row,row)||!privateCopyMatches(proof.journal,journal)||!physicalSourcesUnchanged(proof.storage,storage))return null;
  return proof;
}
async function projectRowWithOperations(tx,jobId,verifiedRead=null,physicalCapture=null,sourceOutput=null){
 const sources=await readPhysicalProjectSources(tx,jobId),{row,journal}=sources;
 // Private same-transaction output only; every original source/CAS guard below
 // still runs before the caller can consume these freshly read physical rows.
 if(sourceOutput)Object.assign(sourceOutput,sources);
 if(physicalCapture&&!physicalSourcesUnchanged(physicalCapture.storage,sources.storage))throw storageError('Stored project parts changed after preparation. The current generation is preserved.','STALE_PROJECT_REVISION');
 if(verifiedRead){
  // Compare the complete freshly reread source, including all payload values.
  // Matching stored digest labels alone cannot establish unchanged bytes.
  if(!unchangedVerifiedProject(verifiedRead,verifiedRead.project,verifiedRead.digest)||!privateCopyMatches(verifiedRead.row,row)||!privateCopyMatches(verifiedRead.journal,journal)||!physicalSourcesUnchanged(verifiedRead.storage,sources.storage))throw storageError('Project or response data changed after verification. The newer state is preserved.','STALE_PROJECT_REVISION');
  return {...row,project:verifiedRead.project,projectSha256:verifiedRead.digest};
 }
 return applyOperationalJournal(row,journal?.value);
}
async function preparePendingReturnedArtifacts(project,prior,input){
 if(input===undefined)return [];if(!Array.isArray(input))throw storageError('Pending returned artifacts must be an array.','PENDING_ARTIFACTS_INVALID');
 const engine=globalThis.closedLoopWorkflowEngine,ingestion=globalThis.closedLoopResponseIngestion,owner=projectIdentity(project),seen=new Set(),checkedResponses=new Set(),rows=[];
 engine.validateAllocationReceipts(project,prior);
 for(const supplied of input){
  if(!supplied||typeof supplied!=='object'||!(supplied.blob instanceof Blob)||typeof supplied.artifactId!=='string'||!supplied.artifactId||supplied.jobId!==owner||seen.has(supplied.artifactId)||typeof supplied.filename!=='string'||typeof supplied.mediaType!=='string'||!Number.isSafeInteger(supplied.byteSize)||supplied.byteSize<0||supplied.blob.size!==supplied.byteSize||typeof supplied.sha256!=='string'||!/^[a-f0-9]{64}$/.test(supplied.sha256))throw storageError('Pending returned bytes have an invalid owner or identity.','PENDING_ARTIFACTS_INVALID');
  seen.add(supplied.artifactId);const receipt=engine.assertArtifactAllocation(project,supplied.artifactId),raw=(project.projectData.rawResponses||[]).find(row=>row.rawResponseId===supplied.lineage?.rawResponseId),file=Array.isArray(raw?.files)?raw.files.find(row=>row.artifactId===supplied.artifactId):null,original=(prior.projectData.rawResponses||[]).find(row=>row.rawResponseId===raw?.rawResponseId);
  if(!raw||!original||raw.jobId!==owner||!['PRESERVED','VALIDATION_FAILED'].includes(raw.status)||raw.sha256!==original.sha256||receipt.parentId!==raw.rawResponseId||receipt.targetSlot!==supplied.lineage?.attachmentSlotId||supplied.lineage.stage!==raw.stage||supplied.lineage.logicalPath!==supplied.filename||supplied.lineage.role!==globalThis.closedLoopCore.STAGES[raw.stage-1]?.role||!file||file.attachmentSlotId!==supplied.lineage.attachmentSlotId||file.name!==supplied.filename||file.type!==supplied.mediaType||file.size!==supplied.byteSize||file.sha256!==supplied.sha256||supplied.lineage.productId!==undefined&&supplied.lineage.productId!==raw.promptScope?.productId)throw storageError('Pending returned bytes are not bound to their exact allocated response slot.','PENDING_ARTIFACT_BINDING_INVALID');
  // Reuse admission's slot/response/allocation rules; this disposable binder
  // result grants no proposal acceptance and is never persisted as a new event.
  if(!checkedResponses.has(raw.rawResponseId)){ingestion.bindAttachmentSlots(project,{rawResponseId:raw.rawResponseId,files:raw.files});checkedResponses.add(raw.rawResponseId);}
  if(await hash.sha256Bytes(supplied.blob)!==supplied.sha256)throw storageError('Pending returned bytes differ from their captured digest.','PENDING_ARTIFACT_REHASH_MISMATCH');
  rows.push({artifactId:supplied.artifactId,jobId:owner,blob:supplied.blob,filename:supplied.filename,mediaType:supplied.mediaType,byteSize:supplied.byteSize,sha256:supplied.sha256,lineage:clone(supplied.lineage),createdAt:now()});
 }
 return rows;
}
async function writeOperationalProject(project,options={}){
  const id=projectIdentity(project),verifiedRead=await readProjectForTransaction(id),prior=verifiedRead?.project;if(!prior)throw storageError('Project is unavailable.','PROJECT_NOT_FOUND');
  if(Number(options.expectedProjectRevision)!==Number(prior.revision)||!options.expectedStateSha256||options.expectedStateSha256!==prior.projectSha256)throw storageError('Project or pending response changed. Refresh it before retrying.','STALE_PROJECT_REVISION');
  const next=cloneOperationalPatchValue(project);delete next.projectSha256;
  assertProjectCollectionShape(next);
  assertCanonicalFieldValues(next);
  assertJobPointerIntegrity(next,prior);
  if(Number(next.revision)!==Number(prior.revision))throw storageError('An operational event cannot advance the canonical revision.','OPERATIONAL_OWNERSHIP_VIOLATION');
  const pendingArtifacts=await preparePendingReturnedArtifacts(next,prior,options.pendingArtifacts);
  if(projectSha256(next)===prior.projectSha256){if(pendingArtifacts.length)throw storageError('Pending returned files require their response mapping transaction.','PENDING_ARTIFACTS_WITHOUT_CHANGE');return prior;}
  globalThis.closedLoopPromptEngine.copyRetainedPromptContextFiles(prior,next);
  // Every owner runs in order on the ordinary cold digest path during this
  // synchronous derivation/validation; no digest or result is reused here.
  const operationalBefore=options[ROOT_CERTIFICATE_WRITE]===true?captureRootValidators(initialRootDigestPrimitives):null;
  globalThis.closedLoopWorkflowEngine.recalculate(next);const operationalChangePatches=assertOperationalChange(prior,next),operationalDerivation=withWriteDerivationRecord(next,()=>assertProjectIntegrity(next));
  // The validators that just validated next, unchanged since before validation.
  const operationalValidators=operationalBefore&&rootValidatorsUnchanged(operationalBefore)?operationalBefore:null;
  const operationalDerived=writeDerivationBinding(operationalDerivation,operationalValidators);
  // Bind both measured labels to a private value snapshot before any await.
  // The ordinary context-copy hook may retain next, never this capture.
  const primitive=rootDigestPrimitivesUnchanged(initialRootDigestPrimitives)?initialRootDigestPrimitives:null,snapshot=primitive&&verifiedGraphNodes(next)?copyVerifiedTree(canonicalProject(next)):null,measured=snapshot?historyProjectDigests(next):null;
  const pair=measured&&rootDigestPrimitivesUnchanged(primitive)&&verifiedValuesEqual(snapshot,canonicalProject(next))?Object.freeze({primitive,snapshot,...measured}):null;if(pair)checkpointDigestPairs.add(pair);
  // With a bound pair or not, this receipt is never captured: its snapshot is
  // walked again to copy the context carrier and the returned project, so its
  // comparisons walk it too and see exactly the values those copies read.
  const digest=pair?pair.projectSha256:projectSha256(next),integrity=verifiedProjectIntegrity(next,digest);
  const retentionState=globalThis.closedLoopPromptEngine.promptContextRetentionState,retainedStates=(next.projectData.generatedPrompts||[]).map(record=>retentionState(record));
  const assertRetainedContexts=project=>{const records=project.projectData.generatedPrompts||[];for(let index=0;index<retainedStates.length;index++){const expected=retainedStates[index];if(expected.availability==='AVAILABLE'&&!verifiedValuesEqual(expected,retentionState(records[index])))throw storageError('Previously retained prompt context bytes are unavailable on the committed response.','PROMPT_CONTEXT_INTEGRITY_FAILED');}};
  // Context bytes need their own carrier: never expose the digest snapshot to
  // the replaceable hook, and never depend on next after an asynchronous wait.
  const contextCarrier=copyVerifiedTree(integrity.snapshot);
  globalThis.closedLoopPromptEngine.copyRetainedPromptContextFiles(next,contextCarrier);
  const assertOperationalCandidate=()=>{if(!unchangedVerifiedProject(integrity,next,digest)||!verifiedValuesEqual(integrity.snapshot,contextCarrier)||pair&&!checkpointPairMatches(pair,next))throw storageError('The prepared response candidate changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');};
  assertRetainedContexts(contextCarrier);assertOperationalCandidate();if(digest===prior.projectSha256){if(pendingArtifacts.length)throw storageError('Pending returned files require their response mapping transaction.','PENDING_ARTIFACTS_WITHOUT_CHANGE');return prior;}
  const retainedArtifacts=pendingArtifacts.length?await listArtifacts(id):null,byId=new Map((retainedArtifacts||[]).map(row=>[row.artifactId,row]));
  for(const row of pendingArtifacts){const existing=byId.get(row.artifactId);if(existing&&(existing.sha256!==row.sha256||existing.byteSize!==row.byteSize||existing.filename!==row.filename||existing.mediaType!==row.mediaType||!equivalent(existing.lineage,row.lineage)))throw storageError('A pending returned artifact conflicts with stored bytes.','ARTIFACT_ID_REUSE');if(existing)row.createdAt=existing.createdAt;byId.set(row.artifactId,row);}
  // Without pending files nothing above awaits or calls a replaceable owner
  // since the identical check, so it is repeated only after the listing await.
  if(pendingArtifacts.length)assertOperationalCandidate();
  // Every asynchronous History check, including original-source binding,
  // consumes the unexposed capture rather than hook-retained mutable values.
  // A bound pair encodes its own snapshot, so only an unbound candidate needs
  // a receipt of its own.
  const historyCandidate=pair?pair.snapshot:integrity.snapshot,historyIntegrity=pair?null:verifiedProjectIntegrity(historyCandidate,digest);
  const prepared=await prepareHistoryCommit(historyCandidate,prior,{label:options.historyLabel||'Response work saved',view:options.historyView,artifactRows:pendingArtifacts.length?[...byId.values()]:null,verifiedDigests:[[prior,prior.projectSha256],[historyCandidate,digest,pair?.workSha256]],verifiedIntegrity:[verifiedRead,...(historyIntegrity?[historyIntegrity]:[])],verifiedDigestPair:pair,[IN_SESSION_HISTORY_PAIRS]:true});
  assertOperationalCandidate();prepareHistoryPublication(prepared);fault('before-project-transaction');const tx=await openTransaction(pendingArtifacts.length?[PROJECTS,ARTIFACTS,META]:[PROJECTS,META],'readwrite');
  try{
    const meta=tx.objectStore(META),sources={},current=await projectRowWithOperations(tx,id,verifiedRead,null,sources),baseSource=sources.rowSource,base=baseSource.logical;
    if(current?.projectSha256!==prior.projectSha256)throw storageError('Another session changed the pending response.','STALE_PROJECT_REVISION');
    globalThis.closedLoopWorkflowEngine.validateAllocationReceipts(next,current?.project);
    if(pendingArtifacts.length){const artifacts=tx.objectStore(ARTIFACTS);for(const row of pendingArtifacts){const existing=await request(artifacts.get(row.artifactId));if(existing&&(existing.jobId!==id||existing.sha256!==row.sha256||existing.byteSize!==row.byteSize||existing.filename!==row.filename||existing.mediaType!==row.mediaType||existing.createdAt!==row.createdAt||!equivalent(existing.lineage,row.lineage)))throw storageError('Another operation changed the pending returned artifact identity.','ARTIFACT_ID_REUSE');fault('during-pending-artifact-write');await storeArtifactRow(tx,row);}}
    const existingSource=pendingArtifacts.length?await readPhysicalStoredSource(tx,META,operationalKey(id),'value'):sources.journalSource,existing=existingSource.logical?.value;
    // With no stored journal the verified prior is the reread canonical row
    // (the source comparison above), so the patches diffed from prior before
    // any await are the diff from base. They are used only if the replay proof
    // below reconstructs the current candidate from base; replay re-runs the
    // ownership checks against base. Any other outcome regenerates them here.
    const reusablePatches=!sources.journal?.value&&!existing&&Array.isArray(operationalChangePatches)?operationalChangePatches:null;
    const body={schema:'closed-loop-response-operations/1',jobId:id,baseProjectSha256:base.projectSha256,projectRevision:Number(base.revision),sequence:Number(existing?.sequence||0)+1,patches:reusablePatches||assertOperationalChange(base.project,next),projectSha256:digest};
    try{
    // Prove the generated journal itself reconstructs the validated candidate.
    // This exact comparison reuses the known candidate digest; a faulty patch
    // generator cannot mint an integrity receipt for different stored values.
    if(!verifiedValuesEqual(replayOperationalPatches(base.project,body.patches),next))throw storageError('Generated response operations do not reconstruct the validated project.','OPERATIONAL_STATE_INTEGRITY_FAILED');
    }catch(error){
      // Reused patches that fail the proof (a changed candidate or prior) take
      // the original path: diff base against the candidate, then the same proof.
      if(!reusablePatches||body.patches!==reusablePatches||!['OPERATIONAL_STATE_INTEGRITY_FAILED','OPERATIONAL_OWNERSHIP_VIOLATION','OPERATIONAL_TRANSITION_VIOLATION'].includes(error?.code))throw error;
      const regenerated=assertOperationalChange(base.project,next);
      if(!verifiedValuesEqual(replayOperationalPatches(base.project,regenerated),next))throw storageError('Generated response operations do not reconstruct the validated project.','OPERATIONAL_STATE_INTEGRITY_FAILED');
      body.patches=regenerated;
    }
    const savedJournal={key:operationalKey(id),value:{...body,sha256:hash.sha256Value(body)},updatedAt:now()},journalSnapshot=copyVerifiedTree(savedJournal);
    const journalWrite=await preparePhysicalRowPut(tx,savedJournal,META,'value',existingSource);
    const assertOperationalCommit=()=>{assertPreparedPhysicalRow(journalWrite,savedJournal);assertOperationalCandidate();if(!verifiedValuesEqual(journalSnapshot,savedJournal))throw storageError('The prepared response journal changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');};
    // History may await native requests. Abort the same transaction if either
    // the actual candidate or the journal changed before their durable put.
    // From this check to completion only store-owned synchronous code runs
    // (the puts, which recheck the prepared rows, the fault probes and the
    // receipt put), so the check is not repeated before complete().
    await commitHistory(tx,prepared);assertOperationalCommit();const committedJournalStorage=commitPhysicalRowPut(tx,journalWrite,savedJournal);fault('during-operational-write');recordWorkerCommit(tx,options.operationId,next,digest);fault('before-transaction-commit');await complete(tx);
    // Native completion already committed the checked journal. A late hook
    // mutation of next cannot change the success result or its warm proof.
    try{
      const committed={...copyVerifiedTree(integrity.snapshot),projectSha256:digest},returnedIntegrity=verifiedProjectIntegrity(committed,digest);
      // Preserve exact prompt-context bytes on the trusted return carrier,
      // while binding its canonical values before the replaceable transfer.
      if(!verifiedValuesEqual(integrity.snapshot,contextCarrier))throw storageError('Captured prompt context values changed during transaction completion.','STALE_PROJECT_REVISION');
      globalThis.closedLoopPromptEngine.copyRetainedPromptContextFiles(contextCarrier,committed);
      if(!unchangedVerifiedProject(returnedIntegrity,committed,digest))throw storageError('Returned response values changed during context restoration.','STALE_PROJECT_REVISION');
      assertRetainedContexts(committed);
      const privateCommitted=copyVerifiedTree(committed),committedIntegrity=verifiedProjectIntegrity(privateCommitted,digest,CAPTURED_PROJECT_INTEGRITY);
      // Capture first so the existing consumption guard rejects hook mutations.
      globalThis.closedLoopPromptEngine.copyRetainedPromptContextFiles(committed,privateCommitted);
      if(!unchangedVerifiedProject(returnedIntegrity,committed,digest))throw storageError('Returned response values changed during context restoration.','STALE_PROJECT_REVISION');
      assertRetainedContexts(committed);if(unchangedVerifiedProject(committedIntegrity,privateCommitted,digest))assertRetainedContexts(privateCommitted);
      recentOperationalCommitRead=carryCapturedIntegrity({row:capturedPrivateCopy(base),journal:capturedPrivateCopy(journalSnapshot),storage:{row:baseSource.identity,journal:committedJournalStorage},...committedIntegrity,checkpointDigestPair:checkpointPairMatches(pair,privateCommitted)?pair:null,retainedRoot:mintWriteRootCertificate(prepared,digest,primitive,operationalValidators,operationalDerived)},committedIntegrity);
      // A 'Previous project' reference this write committed gains its proof.
      if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(id,prepared);
      notifyProjectChange(committed,{operational:true});return committed;
    }catch(error){
      recentOperationalCommitRead=null;
      throw Object.assign(storageError('The response was committed, but its returned context could not be restored. Reload and verify the saved response before continuing.','COMMITTED_PROJECT_UNAVAILABLE'),{committed:true,existingProjectsUnchanged:false,cause:error});
    }
  }catch(error){try{tx.abort();}catch{}throw error;}
}
// null means a genuine native structured leaf has no synchronous cross-read
// equality operation here. It is NOT equal. Any known difference wins, even if
// another leaf is uncomparable, so generation replacement remains stale.
function forensicGraphRelation(before,after){
 const pairs=new Map(),reverse=new Map(),pending=[[before,after]];let unknown=false;
 while(pending.length){const [left,right]=pending.pop();if(Object.is(left,right))continue;if(!left||!right||typeof left!=='object'||typeof right!=='object')return false;
  if(Array.isArray(left)!==Array.isArray(right))return false;
  let a,b;try{a=physicalGraphFields(left);b=physicalGraphFields(right);}catch(error){if(error!==physicalUnsupported)throw error;const tag=Object.prototype.toString;if(tag.call(left)!==tag.call(right))return false;unknown=true;continue;}
  if(pairs.has(left)){if(pairs.get(left)!==right)return false;continue;}if(reverse.has(right))return false;pairs.set(left,right);reverse.set(right,left);
  if(Array.isArray(left)&&left.length!==right.length||a.length!==b.length)return false;
  const fields=new Map(b);for(const [key,value]of a){if(!fields.has(key))return false;pending.push([value,fields.get(key)]);}
 }return unknown?null:true;
}
function physicalEvidenceRelation(expected,actual){
 if(!expected||expected.records.length!==actual.records.length)return false;
 let result=forensicGraphRelation(expected.root,actual.root);if(result===false)return false;
 const rows=new Map(actual.records.map(entry=>[entry.key,entry.row]));
 for(const entry of expected.records){if(!rows.has(entry.key))return false;const same=forensicGraphRelation(entry.row,rows.get(entry.key));if(same===false)return false;if(same===null)result=null;}return result;
}
function forensicHasNonPlainLeaf(value){
 const seen=new Set(),pending=[value];while(pending.length){const item=pending.pop();if(!item||typeof item!=='object'||seen.has(item))continue;seen.add(item);if(!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)return true;for(const key of Object.keys(item)){const d=Object.getOwnPropertyDescriptor(item,key);if(d&&Object.hasOwn(d,'value'))pending.push(d.value);}}return false;
}
function forensicHasOwnUndefined(value){
 const seen=new Set(),pending=[value];while(pending.length){const item=pending.pop();if(!item||typeof item!=='object'||seen.has(item))continue;seen.add(item);if(!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)continue;for(const key of Object.keys(item)){const d=Object.getOwnPropertyDescriptor(item,key);if(!d||!Object.hasOwn(d,'value'))continue;if(d.value===undefined)return true;pending.push(d.value);}}return false;
}
function isNativeDomainCanonicalRefusal(error,value,omittedDigest){
 if(!(error instanceof TypeError)||typeof error.message!=='string'||!/^Cannot canonically hash (?:non-plain object|undefined) at \$.*\.$/s.test(error.message))return false;
 // Match the actual hash preimage, not an excluded digest label or a value
 // hidden inside a native leaf. Re-derive the exact refusal with the pinned
 // canonical encoder; an unrelated/infrastructure TypeError is not evidence.
 if(value&&typeof value==='object'){value={...value};delete value[omittedDigest];}
 if(!forensicHasNonPlainLeaf(value)||error.message.startsWith('Cannot canonically hash undefined at ')&&!forensicHasOwnUndefined(value))return false;
 try{for(const chunk of hash.canonicalChunks(value))void chunk;}catch(current){return current instanceof TypeError&&current.message===error.message;}return false;
}
function currentPhysicalCorruptionReason(rowCapture,journalCapture){
 const logical=capture=>capture.packed?decodePhysicalRow(capture.root,capture.ownerStore,capture.payloadField,orderedPhysicalParts(capture.root,capture.ownerStore,capture.payloadField,{records:capture.records,unavailable:capture.facts.inventoryUnavailable})):capture.root===undefined?undefined:structuredClone(capture.root);
 let row,journal;try{row=logical(rowCapture);journal=logical(journalCapture);}catch(error){if(error?.code==='PHYSICAL_RECORD_INVALID')return 'PHYSICAL_RECORD_INVALID: '+error.message;throw error;}
 if(!row)return null;
 let computed;try{computed=projectSha256(row.project);}catch(error){if(isNativeDomainCanonicalRefusal(error,row.project,'projectSha256'))return 'PROJECT_ENCODING_INVALID: '+error.message;throw error;}
 if(computed!==row.projectSha256)return 'PROJECT_HASH_MISMATCH';
 if(Number(row.revision)!==Number(row.project?.revision))return 'PROJECT_REVISION_MISMATCH';
 const staticIssue=project=>{try{assertProjectIntegrity(project,{verifyDerived:false});return null;}catch(error){if(error?.code!=='PROJECT_INTEGRITY_FAILED'||!Array.isArray(error.issues))throw error;if(legacyJobPointerProjection(project,{verifyDerived:false}))return null;return error.message;}};
 const issue=staticIssue(row.project);if(issue)return 'PROJECT_CANONICAL_INTEGRITY_FAILED: '+issue;
 try{const active=applyOperationalJournal(row,journal?.value);if(active!==row){const activeIssue=staticIssue(active.project);if(activeIssue)return 'OPERATIONAL_STATE_INTEGRITY_FAILED: '+activeIssue;}}
 catch(error){if(error?.code==='OPERATIONAL_STATE_INTEGRITY_FAILED'||isNativeDomainCanonicalRefusal(error,journal?.value,'sha256'))return 'OPERATIONAL_STATE_INTEGRITY_FAILED: '+error.message;throw error;}
 return null;
}
// This is a storage-only carrier for already encoded physical part rows, not
// a canonical project or an activation format. Unsupported forensic graphs
// retain the original physical/native path in their entirety.
const QUARANTINE_OPAQUE_TEXT_UNITS=PHYSICAL_PART_UNITS*8;
const quarantineJSONOwner=JSON,quarantineJSONParse=JSON.parse;
const quarantineDescriptor=Object.getOwnPropertyDescriptor;
function quarantineOwnMarker(row){const descriptor=quarantineDescriptor(row,'quarantineEncoding');return descriptor&&descriptor.enumerable&&Object.hasOwn(descriptor,'value')&&descriptor.value===QUARANTINE_OPAQUE_SCHEMA;}
function quarantineJSONCurrent(){
 const owner=quarantineDescriptor(globalThis,'JSON'),parse=quarantineDescriptor(quarantineJSONOwner,'parse');
 return owner?.value===quarantineJSONOwner&&parse?.value===quarantineJSONParse&&!quarantineDescriptor(Object.prototype,'toJSON')&&!quarantineDescriptor(Array.prototype,'toJSON');
}
function quarantineOpaqueFields(value,strict){
 const prototype=Object.getPrototypeOf(value),array=Array.isArray(value);
 if(prototype!==(array?Array.prototype:Object.prototype)&&!(prototype===null&&!strict&&!array)||Object.getOwnPropertySymbols(value).length)return null;
 const names=Object.getOwnPropertyNames(value),keys=Object.keys(value);
 if(names.length!==keys.length+(array?1:0)||array&&!names.includes('length'))return null;
 if(strict&&array&&(keys.length!==value.length||keys.some((key,index)=>key!==String(index))))return null;
 const fields=[];for(const key of keys){const descriptor=Object.getOwnPropertyDescriptor(value,key);if(!descriptor||!descriptor.enumerable||!Object.hasOwn(descriptor,'value')||strict&&key==='toJSON')return null;fields.push([key,descriptor.value]);}return fields;
}
function quarantineOpaqueScalar(value){return value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&value===value&&value!==Infinity&&value!==-Infinity&&(value!==0||1/value===Infinity);}
function quarantineOpaqueTreeEqual(left,right,separate=true){
 const seenLeft=new Set(),seenRight=new Set(),pending=[[left,right]];
 while(pending.length){const [a,b]=pending.pop();if(a===null||typeof a!=='object'){if(!quarantineOpaqueScalar(a)||!Object.is(a,b))return false;continue;}
  if(!b||typeof b!=='object'||separate&&(a===b||seenRight.has(a)||seenLeft.has(b))||a instanceof Blob||b instanceof Blob||Array.isArray(a)!==Array.isArray(b)||seenLeft.has(a)||seenRight.has(b))return false;seenLeft.add(a);seenRight.add(b);
  const af=quarantineOpaqueFields(a,true),bf=quarantineOpaqueFields(b,true);if(!af||!bf||af.length!==bf.length||Array.isArray(a)&&a.length!==b.length)return false;
  for(let index=0;index<af.length;index++){if(af[index][0]!==bf[index][0])return false;pending.push([af[index][1],bf[index][1]]);}
 }return true;
}
const quarantineOpaqueUnsupported=Symbol('unsupported opaque physical row');
const quarantineOpaqueEscapes={__proto__:null,"\u0000":"\\u0000", "\u0001":"\\u0001", "\u0002":"\\u0002", "\u0003":"\\u0003", "\u0004":"\\u0004", "\u0005":"\\u0005", "\u0006":"\\u0006", "\u0007":"\\u0007", "\b":"\\b", "\t":"\\t", "\n":"\\n", "\u000b":"\\u000b", "\f":"\\f", "\r":"\\r", "\u000e":"\\u000e", "\u000f":"\\u000f", "\u0010":"\\u0010", "\u0011":"\\u0011", "\u0012":"\\u0012", "\u0013":"\\u0013", "\u0014":"\\u0014", "\u0015":"\\u0015", "\u0016":"\\u0016", "\u0017":"\\u0017", "\u0018":"\\u0018", "\u0019":"\\u0019", "\u001a":"\\u001a", "\u001b":"\\u001b", "\u001c":"\\u001c", "\u001d":"\\u001d", "\u001e":"\\u001e", "\u001f":"\\u001f", "\"":"\\\"", "\\":"\\\\"};
function quarantineOpaqueText(value){
 const bounded=text=>{if(text.length>QUARANTINE_OPAQUE_TEXT_UNITS)throw quarantineOpaqueUnsupported;return text;};
 const quoted=text=>{if(text.length>QUARANTINE_OPAQUE_TEXT_UNITS)throw quarantineOpaqueUnsupported;let output='"';for(let index=0;index<text.length;index++){const character=text[index];
   if(character>='\ud800'&&character<='\udbff'){const next=text[index+1];if(!(next>='\udc00'&&next<='\udfff'))throw quarantineOpaqueUnsupported;output+=character+next;index++;}
   else if(character>='\udc00'&&character<='\udfff')throw quarantineOpaqueUnsupported;
   else output+=quarantineOpaqueEscapes[character]??character;bounded(output);
  }return bounded(output+'"');};
 const encode=(item,depth)=>{if(depth>16)throw quarantineOpaqueUnsupported;if(item===null)return 'null';if(typeof item==='string')return quoted(item);if(typeof item==='boolean')return item?'true':'false';if(typeof item==='number'&&quarantineOpaqueScalar(item))return ''+item;
  if(!item||typeof item!=='object'||item instanceof Blob)throw quarantineOpaqueUnsupported;const fields=quarantineOpaqueFields(item,true);if(!fields)throw quarantineOpaqueUnsupported;
  const array=Array.isArray(item);let output=array?'[':'{';for(let index=0;index<fields.length;index++){if(index)output+=',';if(!array)output+=quoted(fields[index][0])+':';output+=encode(fields[index][1],depth+1);bounded(output);}return bounded(output+(array?']':'}'));
 };return encode(value,0);
}
function quarantineOpaqueDisjoint(saved,roots,shells){
 const owners=new Map(),pending=[[saved,-1]];
 while(pending.length){let [value,owner]=pending.pop();if(value===null||typeof value!=='object'){if(owner>=0&&!quarantineOpaqueScalar(value))return false;continue;}
  if(roots.has(value)){if(owner>=0)return false;owner=roots.get(value);}
  if(owners.has(value)){if(owner>=0||owners.get(value)>=0||shells.has(value))return false;continue;}owners.set(value,owner);
  if(value instanceof Blob){if(owner>=0)return false;continue;}
  const fields=quarantineOpaqueFields(value,owner>=0);if(!fields)return false;for(const [,child]of fields)pending.push([child,owner]);
 }return true;
}
function quarantineMappedFields(target,original,exceptA=null,exceptB=null){
 const left=quarantineOpaqueFields(target,false),right=quarantineOpaqueFields(original,false);if(!left||!right||left.length!==right.length)return false;
 for(let index=0;index<left.length;index++){const [key,value]=left[index];if(key!==right[index][0]||key!==exceptA&&key!==exceptB&&!Object.is(value,right[index][1]))return false;}return true;
}
function quarantineBindingInvalid(){return storageError('Prepared quarantine evidence changed before commit. Refresh and retry.','STALE_PROJECT_REVISION');}
function compactQuarantineRow(saved){
 if(!quarantineJSONCurrent())return null;
 const value=saved.value,evidence=value?.physicalEvidence;
 if(!physicalExactKeys(value,['schema','reason','row','operationalJournal','artifacts','capturedAt','physicalEvidence','completeSnapshot'])||value.schema!=='closed-loop-quarantine/1'||!physicalExactKeys(evidence,['schema','project','journal'])||evidence.schema!=='closed-loop-physical-evidence/1')return null;
 const roots=new Map(),shells=new Set([saved,value,evidence]);
 for(let index=0;index<2;index++){const capture=index===0?evidence.project:evidence.journal;if(!physicalExactKeys(capture,['ownerStore','key','payloadField','root','records','facts','packed'])||capture.ownerStore!==(index===0?PROJECTS:META)||capture.payloadField!==(index===0?'project':'value')||typeof capture.key!=='string'||typeof capture.packed!=='boolean'||!physicalOwnArray(capture.records))return null;shells.add(capture);shells.add(capture.records);for(const entry of capture.records){shells.add(entry);if(!physicalExactKeys(entry,['key','row'])||typeof entry.key!=='string'||!entry.row||typeof entry.row!=='object'||Array.isArray(entry.row)||roots.has(entry.row))return null;roots.set(entry.row,roots.size);}}
 if(!roots.size||value.row!==evidence.project.root||value.operationalJournal!==(evidence.journal.packed?evidence.journal.root:evidence.journal.root?.value||null)||!quarantineOpaqueDisjoint(saved,roots,shells))return null;
 // Neither this indexed container nor its comparators is passed to observers.
 // Expected primitive text/key/digest bindings live only in lexical closures.
 const bindings={__proto__:null},captures={__proto__:null};let bindingCount=0;
 for(let group=0;group<2;group++){const capture=group===0?evidence.project:evidence.journal,sourceRecords=capture.records,records=[],count=sourceRecords.length;
  for(let index=0;index<count;index++){const entry=sourceRecords[index],sourceRow=entry.row,key=entry.key;if(!quarantineJSONCurrent())return null;let text;try{text=quarantineOpaqueText(sourceRow);}catch(error){if(error===quarantineOpaqueUnsupported)return null;throw error;}
   const decoded=quarantineJSONParse(text);let reencoded;try{reencoded=quarantineOpaqueText(decoded);}catch(error){if(error===quarantineOpaqueUnsupported)return null;throw error;}
   if(reencoded!==text||!quarantineOpaqueTreeEqual(sourceRow,decoded)||!quarantineJSONCurrent())return null;
   const codeUnits=text.length,sha256=hash.sha256Text(text);if(typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256))return null;const record={key,text,codeUnits,sha256};
   bindings[bindingCount++]=recheck=>{if(sourceRecords[index]!==entry||entry.row!==sourceRow||entry.key!==key||records[index]!==record||!physicalExactKeys(record,['key','text','codeUnits','sha256'])||record.key!==key||record.text!==text||record.codeUnits!==codeUnits||record.sha256!==sha256)throw quarantineBindingInvalid();if(recheck){let current;try{current=quarantineOpaqueText(sourceRow);}catch(error){if(error!==quarantineOpaqueUnsupported)throw error;throw quarantineBindingInvalid();}if(current!==text)throw quarantineBindingInvalid();}};
   records.push(record);
  }
  const compact={...capture,records};captures[group]=compact;
  bindings[bindingCount++]=()=>{if(capture.records!==sourceRecords||compact.records!==records||!physicalOwnArray(records,count)||!quarantineMappedFields(compact,capture,'records'))throw quarantineBindingInvalid();};
 }
 const mappedEvidence={...evidence,project:captures[0],journal:captures[1]},body={...value,physicalEvidence:mappedEvidence},wrapper={schema:QUARANTINE_OPAQUE_SCHEMA,evidence:body},stored={...saved,quarantineEncoding:QUARANTINE_OPAQUE_SCHEMA,value:wrapper};
 const assertCurrent=(recheck=false)=>{if(!physicalExactKeys(stored,['key','value','updatedAt','quarantineEncoding'])||stored.key!==saved.key||stored.updatedAt!==saved.updatedAt||stored.quarantineEncoding!==QUARANTINE_OPAQUE_SCHEMA||stored.value!==wrapper||!physicalExactKeys(wrapper,['schema','evidence'])||wrapper.schema!==QUARANTINE_OPAQUE_SCHEMA||wrapper.evidence!==body||body.physicalEvidence!==mappedEvidence||!quarantineMappedFields(body,value,'physicalEvidence')||!quarantineMappedFields(mappedEvidence,evidence,'project','journal')||mappedEvidence.project!==captures[0]||mappedEvidence.journal!==captures[1])throw quarantineBindingInvalid();for(let index=0;index<bindingCount;index++)bindings[index](recheck);};
 // No forced mode: naturally small or unsupported carriers stay on old storage.
 try{if(physicalGraphEstimate(stored.value)<=PHYSICAL_INLINE_BYTES)return null;}catch(error){if(error===physicalUnsupported)return null;throw error;}
 if(!quarantineJSONCurrent())return null;assertCurrent(true);return {row:stored,assertCurrent};
}
function hydrateQuarantineValue(source){
 const opaque=source.root?.storageEncoding?.schema===QUARANTINE_RECORD_SCHEMA;
 if(!opaque){if(typeof source.root?.key==='string'&&source.root.key.startsWith('quarantine:')&&Object.hasOwn(source.root,'quarantineEncoding'))throw physicalInvalid('quarantine reserved marker without its version');return source.logical?.value;}
 let row;try{row=copyPhysicalGraph(source.logical);}catch(error){if(error!==physicalUnsupported)throw error;throw physicalInvalid('quarantine compact domain');}
 const wrapper=row?.value,value=wrapper?.evidence,evidence=value?.physicalEvidence;
 if(!quarantineOwnMarker(row)||!quarantineJSONCurrent()||!physicalExactKeys(wrapper,['schema','evidence'])||wrapper.schema!==QUARANTINE_OPAQUE_SCHEMA||!physicalExactKeys(value,['schema','reason','row','operationalJournal','artifacts','capturedAt','physicalEvidence','completeSnapshot'])||value.schema!=='closed-loop-quarantine/1'||!physicalExactKeys(evidence,['schema','project','journal'])||evidence.schema!=='closed-loop-physical-evidence/1')throw physicalInvalid('quarantine opaque envelope');
 const captures=[],shells=new Set([row,wrapper,value,evidence]),decodedRoots=new Map(),bindings={__proto__:null};let bindingCount=0;
 for(let index=0;index<2;index++){const capture=index===0?evidence.project:evidence.journal;
  if(!physicalExactKeys(capture,['ownerStore','key','payloadField','root','records','facts','packed'])||capture.ownerStore!==(index===0?PROJECTS:META)||capture.payloadField!==(index===0?'project':'value')||typeof capture.key!=='string'||typeof capture.packed!=='boolean'||!physicalOwnArray(capture.records))throw physicalInvalid('quarantine capture envelope');shells.add(capture);shells.add(capture.records);
  const records=[];for(const entry of capture.records){shells.add(entry);
   if(!physicalExactKeys(entry,['key','text','codeUnits','sha256'])||typeof entry.key!=='string'||typeof entry.text!=='string'||entry.text.length>QUARANTINE_OPAQUE_TEXT_UNITS||entry.codeUnits!==entry.text.length||typeof entry.sha256!=='string'||!/^[0-9a-f]{64}$/.test(entry.sha256)||hash.sha256Text(entry.text)!==entry.sha256||!quarantineJSONCurrent())throw physicalInvalid('quarantine opaque row identity');
   const text=entry.text,key=entry.key,parsed=quarantineJSONParse(text);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!quarantineOpaqueTreeEqual(parsed,parsed,false))throw physicalInvalid('quarantine opaque row domain');
   // A parse observer may retain its result or queue a mutation. Detach each
   // bounded result before retaining it, using the existing physical copier.
   const decoded=copyPhysicalGraph(parsed);let reencoded;try{reencoded=quarantineOpaqueText(decoded);}catch(error){if(error!==quarantineOpaqueUnsupported)throw error;throw physicalInvalid('quarantine opaque row domain');}
   if(reencoded!==text||!quarantineOpaqueTreeEqual(parsed,decoded)||!quarantineJSONCurrent())throw physicalInvalid('quarantine opaque row domain');
   const record={key,row:decoded},position=records.length;bindings[bindingCount++]=()=>{let current;try{current=quarantineOpaqueText(decoded);}catch(error){if(error!==quarantineOpaqueUnsupported)throw error;throw physicalInvalid('quarantine decoded row changed');}if(records[position]!==record||!physicalExactKeys(record,['key','row'])||record.key!==key||record.row!==decoded||current!==text)throw physicalInvalid('quarantine decoded row changed');};
   decodedRoots.set(decoded,decodedRoots.size);records.push(record);
  }const outputCapture={...capture,records},count=records.length;bindings[bindingCount++]=()=>{if(captures[index]!==outputCapture||outputCapture.records!==records||!physicalOwnArray(records,count)||!quarantineMappedFields(outputCapture,capture,'records'))throw physicalInvalid('quarantine decoded capture changed');};captures.push(outputCapture);
 }
 if(!quarantineOpaqueDisjoint(row,new Map(),shells)||value.row!==evidence.project.root||value.operationalJournal!==(evidence.journal.packed?evidence.journal.root:evidence.journal.root?.value||null))throw physicalInvalid('quarantine alias boundary');
 const mappedEvidence={...evidence,project:captures[0],journal:captures[1]},hydrated={...value,physicalEvidence:mappedEvidence};if(!decodedRoots.size||!quarantineMappedFields(hydrated,value,'physicalEvidence')||!quarantineMappedFields(mappedEvidence,evidence,'project','journal')||!quarantineOpaqueDisjoint(hydrated,decodedRoots,new Set())||!quarantineJSONCurrent())throw physicalInvalid('quarantine decoded row alias');
 for(let index=0;index<bindingCount;index++)bindings[index]();if(!physicalValuesEqual(source.logical,row))throw physicalInvalid('quarantine compact evidence changed');return hydrated;
}
function assertOriginalQuarantineRow(snapshot,row){if(snapshot&&!physicalValuesEqual(snapshot,row))throw storageError('Prepared quarantine evidence changed before commit. Refresh and retry.','STALE_PROJECT_REVISION');}
async function prepareQuarantineRowPut(tx,row){
 if(!row.value?.physicalEvidence)return {prepared:await preparePhysicalRowPut(tx,row,META,'value'),row,snapshot:null};
 let snapshot;try{snapshot=copyPhysicalGraph(row);}catch(error){if(error!==physicalUnsupported)throw error;return {prepared:await preparePhysicalRowPut(tx,row,META,'value'),row,snapshot:null};}
 let plan=compactQuarantineRow(row);assertOriginalQuarantineRow(snapshot,row);
 if(!plan){snapshot=null;return {prepared:await preparePhysicalRowPut(tx,row,META,'value'),row,snapshot:null};}
 let prepared=await preparePhysicalRowPut(tx,plan.row,META,'value',null,true);plan.assertCurrent();assertOriginalQuarantineRow(snapshot,row);
 if(!prepared.packed){prepared=null;plan=null;snapshot=null;return {prepared:await preparePhysicalRowPut(tx,row,META,'value'),row,snapshot:null};}
 return {prepared,row:plan.row,snapshot,assertCompact:plan.assertCurrent};
}
function commitQuarantineRowPut(tx,write,original){write.assertCompact?.();assertOriginalQuarantineRow(write.snapshot,original);commitPhysicalRowPut(tx,write.prepared,write.row);write.assertCompact?.();assertOriginalQuarantineRow(write.snapshot,original);}

async function preservePhysicalQuarantine(tx,rowCapture,journalCapture,reason,title){
 const meta=tx.objectStore(META),id=String(rowCapture.key);await assertLegacyHistoryForJob(tx,id);const artifacts=await hydrateArtifactRows(tx,await request(tx.objectStore(ARTIFACTS).index('jobId').getAll(id)),{diagnostic:true,preserveDamagedBytes:true}),key=`quarantine:${id||'UNKNOWN'}:${crypto.randomUUID()}`,capturedAt=now(),catalog=clone((await request(meta.get('quarantineCatalog')))?.value||{});
 const packed=rowCapture.packed||journalCapture.packed,completeSnapshot=Boolean(rowCapture.facts.complete&&journalCapture.facts.complete);
 // Never reconstruct corrupt canonical values for preservation. The new owned
 // graph contains original physical roots/rows and compact inventory facts.
 const value={schema:'closed-loop-quarantine/1',reason,row:rowCapture.root,operationalJournal:journalCapture.packed?journalCapture.root:journalCapture.root?.value||null,artifacts,capturedAt,...(packed?{physicalEvidence:{schema:'closed-loop-physical-evidence/1',project:rowCapture,journal:journalCapture},completeSnapshot}:{})};
 const saved={key,value,updatedAt:capturedAt},write=await prepareQuarantineRowPut(tx,saved),projectRemoval=await preparePreservedPhysicalRemoval(tx,rowCapture),journalRemoval=await preparePreservedPhysicalRemoval(tx,journalCapture);
 const entry={key,jobId:id,title:String(title||'Project needing recovery'),reason,capturedAt,artifactCount:artifacts.length,completeSnapshot,...(projectRemoval.retainedOldParts||journalRemoval.retainedOldParts?{retainedPhysicalParts:true}:{})};catalog[key]=entry;
 fault('during-quarantine-write');commitQuarantineRowPut(tx,write,saved);meta.put({key:'quarantineCatalog',value:catalog,updatedAt:capturedAt});commitPhysicalRowRemoval(tx,projectRemoval);commitPhysicalRowRemoval(tx,journalRemoval);
}
async function quarantine(row,reason,{operationalSha256,physicalSources}={}){
 const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite');
 try{const id=String(row?.jobId||''),current=await capturePhysicalStoredEvidence(tx,PROJECTS,id,'project'),journal=await capturePhysicalStoredEvidence(tx,META,operationalKey(id),'value');
  if(!current.root||String(current.root.projectSha256||'')!==String(row?.projectSha256||''))throw storageError('Project evidence changed before preservation. Retry the current state.','STALE_PROJECT_REVISION');
  if(physicalSources){const rowRelation=physicalEvidenceRelation(physicalSources.rowSource,current),journalRelation=physicalEvidenceRelation(physicalSources.journalSource,journal);if(rowRelation===false||journalRelation===false)throw storageError('Project evidence changed before preservation. Retry the current state.','STALE_PROJECT_REVISION');if(rowRelation===null||journalRelation===null){const currentReason=currentPhysicalCorruptionReason(current,journal);if(!currentReason)throw storageError('The current project is no longer invalid. It was not quarantined.','STALE_PROJECT_REVISION');reason=currentReason;}}
  else if(operationalSha256!==undefined){const logical=(await readPhysicalStoredSource(tx,META,operationalKey(id),'value',journal.root)).logical;if(logical?.value?.sha256!==operationalSha256)throw storageError('Response evidence changed before preservation. Retry the current state.','STALE_PROJECT_REVISION');}
  await preservePhysicalQuarantine(tx,current,journal,reason,row?.project?.job?.JOB_TITLE);await complete(tx);return true;
 }catch(error){try{tx.abort();}catch{}throw error;}
}
async function quarantinePhysicalProject(jobId,reason,observed){
 const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite');
 try{const id=String(jobId),current=await capturePhysicalStoredEvidence(tx,PROJECTS,id,'project'),journal=await capturePhysicalStoredEvidence(tx,META,operationalKey(id),'value'),selected=observed?.ownerStore===PROJECTS?current:journal;
  if(!current.root||!observed)throw storageError('Stored physical data changed before it could be preserved. Retry from the current state.','STALE_PROJECT_REVISION');
  const relation=physicalEvidenceRelation(observed,selected);if(relation===false)throw storageError('Stored physical data changed before it could be preserved. Retry from the current state.','STALE_PROJECT_REVISION');if(relation===null){const currentReason=currentPhysicalCorruptionReason(current,journal);if(!currentReason)throw storageError('The current project is no longer invalid. It was not quarantined.','STALE_PROJECT_REVISION');reason=currentReason;}
  await preservePhysicalQuarantine(tx,current,journal,reason,current.root?.project?.job?.JOB_TITLE);await complete(tx);return true;
 }catch(error){try{tx.abort();}catch{}throw error;}
}

async function listQuarantinedProjects(){
  const catalog=await metaGet('quarantineCatalog');if(catalog)return Object.values(catalog);
  // Discover older preserved rows once. Normal startup reads the small catalog.
  const tx=await openTransaction(META,'readwrite'),store=tx.objectStore(META),current=await request(store.get('quarantineCatalog'));if(current){await complete(tx);return Object.values(current.value);}const keys=store.getAllKeys?await request(store.getAllKeys()):(await request(store.getAll())).map(row=>row.key),result={};
  for(const key of keys.filter(key=>String(key).startsWith('quarantine:'))){const source=await readPhysicalStoredSource(tx,META,key,'value'),saved=source.logical,value=hydrateQuarantineValue(source);result[key]={key,jobId:String(value.row?.jobId||''),title:String(value.row?.project?.job?.JOB_TITLE||'Project needing recovery'),reason:String(value.reason||'Integrity validation failed'),capturedAt:value.capturedAt||saved.updatedAt,artifactCount:value.artifacts?.length??null,completeSnapshot:value.completeSnapshot===false?false:Array.isArray(value.artifacts)};}
  // The catalog is a cache of the rows just read. A quota refusal while
  // indexing must not make the preserved evidence inaccessible. Return the
  // completed scan only, without treating a failed write as durable.
  try{store.put({key:'quarantineCatalog',value:result,updatedAt:now()});await complete(tx);}
  catch(error){try{tx.abort();}catch{}if(!isStoreFullError(error))throw error;}
  return Object.values(result);
}

// Structured-clone encoding is confined to recovery evidence. It is
// never a project import format or agent-facing context. Even values prohibited
// by canonical JSON, including cycles and lone surrogates, remain inspectable.
async function quarantineEvidenceGraph(value){
  const seen=new Map(),nodes=[],files=[];
  async function encode(item){
    if(item===null)return {kind:'null'};
    const type=typeof item;if(type==='string'||type==='boolean')return {kind:type,value:item};
    if(type==='number')return {kind:type,value:Object.is(item,-0)?'-0':String(item)};
    if(type==='undefined')return {kind:type};if(type==='bigint')return {kind:type,value:String(item)};
    if(type!=='object')throw storageError('The preserved row contains a value that cannot be exported losslessly.','QUARANTINE_VALUE_UNSUPPORTED');
    if(seen.has(item))return {ref:seen.get(item)};const id=nodes.length,node={};seen.set(item,id);nodes.push(node);
    const tag=Object.prototype.toString.call(item);
    if(ArrayBuffer.isView(item))Object.assign(node,{kind:tag.slice(8,-1),buffer:await encode(item.buffer),byteOffset:item.byteOffset,byteLength:item.byteLength});
    else if(item instanceof Blob||tag==='[object ArrayBuffer]'){
      const blob=item instanceof Blob?item:new Blob([new Uint8Array(item)]),path=`blobs/${files.length}.bin`,sha256=await hash.sha256Bytes(blob);Object.assign(node,{kind:tag==='[object File]'?'File':item instanceof Blob?'Blob':'ArrayBuffer',path,mediaType:item instanceof Blob?item.type:'application/octet-stream',byteSize:blob.size,sha256});if(node.kind==='File')Object.assign(node,{name:item.name,lastModified:item.lastModified});files.push({path,blob,byteSize:blob.size,sha256});
    }else if(tag==='[object Date]')Object.assign(node,{kind:'Date',value:String(item.getTime())});
    else if(tag==='[object RegExp]')Object.assign(node,{kind:'RegExp',source:item.source,flags:item.flags,lastIndex:item.lastIndex});
    else if(tag==='[object Map]'){node.kind='Map';node.entries=[];for(const [key,value] of item)node.entries.push([await encode(key),await encode(value)]);}
    else if(tag==='[object Set]'){node.kind='Set';node.values=[];for(const value of item)node.values.push(await encode(value));}
    else if(Array.isArray(item)||tag==='[object Object]'){node.kind=Array.isArray(item)?'Array':'Object';if(node.kind==='Array')node.length=item.length;node.entries=[];for(const key of Object.keys(item))node.entries.push([key,await encode(item[key])]);}
    else throw storageError('The preserved row contains an unsupported structured value.','QUARANTINE_VALUE_UNSUPPORTED');
    return {ref:id};
  }
  return {graph:{schema:'closed-loop-quarantine-values/1',root:await encode(value),nodes},files};
}
async function exportProtectedRecoveryEvidence(saved,identity,passphrase){
  if(!passphrase)throw storageError('Enter a backup password to protect the preserved recovery evidence.','BACKUP_PASSPHRASE_REQUIRED');
  const {graph,files}=await quarantineEvidenceGraph(saved),raw=new Blob([JSON.stringify(graph)],{type:'application/json'});files.unshift({path:'raw-project.json',blob:raw,byteSize:raw.size,sha256:await hash.sha256Bytes(raw)});
  const packageManifest={schema:'closed-loop-quarantine-manifest/1',...identity,activationPermitted:false,members:files.map(({blob,...member})=>member)},fileContents=new WeakMap(),members=files.map(file=>{const entry={path:file.path,base64:''};fileContents.set(entry,{property:'base64',encoding:'base64',blob:file.blob});return entry;}),packed=await compressPackage({schema:'closed-loop-quarantine-package/1',packageManifest,artifacts:members},fileContents);
  return encryptedPackage(packed.blob,hash.sha256Value(packageManifest),passphrase);
}
async function exportQuarantinedProject(key,{passphrase=null}={}){
  if(!String(key).startsWith('quarantine:'))throw storageError('Select preserved recovery evidence.','QUARANTINE_NOT_FOUND');const saved=await metaGet(key);if(!saved)throw storageError('The preserved recovery evidence is unavailable.','QUARANTINE_NOT_FOUND');
  return exportProtectedRecoveryEvidence(saved,{quarantineKey:key,completeSnapshot:saved.completeSnapshot===false?false:Array.isArray(saved.artifacts)},passphrase);
}
async function exportHistoryRecoveryEvidence(jobId,{passphrase=null}={}){
  if(!passphrase)throw storageError('Enter a backup password to protect the preserved recovery evidence.','BACKUP_PASSPHRASE_REQUIRED');
  const owner=String(jobId||'');if(!owner)throw storageError('Select a project with retained recovery evidence.','HISTORY_PROJECT_MISSING');
  // Capture original rows and available byte carriers in one read-only
  // transaction. Invalid declared identities remain original claims; only the
  // diagnostic container's member digests describe the actual captured bytes.
  // No project loader, normalization, migration or checkpoint repair runs here.
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readonly'),finished=complete(tx);
  let saved;
  try{
    const meta=tx.objectStore(META),prefix=historyKey(owner),[row,operationalJournal,artifacts,keys]=await Promise.all([
      capturePhysicalStoredEvidence(tx,PROJECTS,owner,'project'),capturePhysicalStoredEvidence(tx,META,operationalKey(owner),'value'),
      request(tx.objectStore(ARTIFACTS).index('jobId').getAll(owner)),request(meta.getAllKeys())
    ]);
    assertLegacyHistoryCarrier(await request(meta.get(prefix)));
    const selected=keys.filter(key=>typeof key==='string'&&(key===prefix||key.startsWith(prefix+':')||key.startsWith(historyPagePrefix(owner))||key.startsWith(historyIndexPrefix(owner))||privateBytePageOwner(key)===owner)),metadata=[];
    for(let offset=0;offset<selected.length;offset+=64)metadata.push(...await Promise.all(selected.slice(offset,offset+64).map(key=>request(meta.get(key)))));
    await finished;
    if(!row.root&&!metadata.length)throw storageError('The retained project evidence is unavailable.','HISTORY_PROJECT_MISSING');
    saved={capturedAt:now(),row:row.root||null,operationalJournal:operationalJournal.root||null,artifacts,metadata,...(row.packed||operationalJournal.packed?{physicalEvidence:{schema:'closed-loop-physical-evidence/1',project:row,journal:operationalJournal},completeSnapshot:Boolean(row.facts.complete&&operationalJournal.facts.complete)}:{})};
  }catch(error){try{tx.abort();}catch{}await finished.catch(()=>{});throw error;}
  return exportProtectedRecoveryEvidence(saved,{recoveryKind:'RETAINED_HISTORY',jobId:owner,...(saved.completeSnapshot===false?{completeSnapshot:false}:{})},passphrase);
}
async function exportLegacyMigrationData({passphrase=null}={}){
  if(!passphrase)throw storageError('Enter a backup password to protect the preserved recovery evidence.','BACKUP_PASSPHRASE_REQUIRED');
  if(!globalThis.localStorage)throw storageError('Original legacy migration data is available only in its browser document.','LEGACY_MIGRATION_UNAVAILABLE');
  const entries=[];for(const key of LEGACY_KEYS){let value;try{value=globalThis.localStorage.getItem(key);}catch(error){throw storageError(`Legacy project storage could not be read from ${key}: ${error.message||error}`,'LEGACY_MIGRATION_READ_FAILED');}if(value!==null)entries.push({key,value});}
  if(!entries.length)throw storageError('No original legacy migration data is retained in this browser.','NO_LEGACY_MIGRATION_DATA');
  return exportProtectedRecoveryEvidence({kind:'LEGACY_LOCAL_STORAGE',entries,migrationStatus:await metaGet('migrationStatus')},{recoveryKind:'LEGACY_LOCAL_STORAGE',completeSnapshot:false},passphrase);
}
async function removeQuarantinedProject(key,{idempotencyKey=key}={}){
  if(!String(key).startsWith('quarantine:'))throw storageError('Select preserved recovery evidence.','QUARANTINE_NOT_FOUND');const receiptKey='quarantineDelete:'+hash.sha256Value({idempotencyKey:String(idempotencyKey)}),payloadSha256=hash.sha256Value({key}),tx=await openTransaction([PROJECTS,META],'readwrite'),meta=tx.objectStore(META);
  try{const receipt=(await request(meta.get(receiptKey)))?.value;if(receipt){if(receipt.payloadSha256!==payloadSha256)throw storageError('This deletion was already used for different recovery evidence.','COMMAND_RETRY_CONFLICT');await complete(tx);return receipt;}
    const existing=await request(meta.get(key)),catalog=clone((await request(meta.get('quarantineCatalog')))?.value||{});if(!existing)throw storageError('The preserved recovery evidence is unavailable.','QUARANTINE_NOT_FOUND');delete catalog[key];const result={quarantineKey:key,payloadSha256,removed:true,at:now()};const removal=await preparePreservedPhysicalRemoval(tx,await capturePhysicalStoredEvidence(tx,META,key,'value'));if(removal.retainedOldParts)result.retainedPhysicalParts=true;fault('during-quarantine-delete');commitPhysicalRowRemoval(tx,removal);meta.put({key:'quarantineCatalog',value:catalog,updatedAt:now()});meta.put({key:receiptKey,value:result,updatedAt:now()});await complete(tx);return result;
  }catch(error){try{tx.abort();}catch{}throw error;}
}

async function migrateLegacy(){
  // Legacy localStorage belongs to the document. A storage worker must not
  // overwrite its migration receipt merely because it cannot access that input.
  if(!globalThis.localStorage)return {migrated:0};
  const countTx=await openTransaction(PROJECTS,'readonly'),count=await request(countTx.objectStore(PROJECTS).count());await complete(countTx);if(count)return {migrated:0};
  let legacy;try{legacy=parseLegacy();}catch(error){await metaPut('migrationStatus',{status:'FAILED',message:String(error.message||error),originalPreserved:true,at:now()});throw error;}if(!legacy.length){await metaPut('migrationStatus',{status:'NONE',at:now()});return {migrated:0};}
  const prepared=[];let tx,migrated=0;
  try{
    fault('before-legacy-migration');const core=globalThis.closedLoopCore,engine=globalThis.closedLoopWorkflowEngine;if(!core?.migrateState||!engine)throw storageError('Canonical workflow migration logic is unavailable.','LEGACY_MIGRATION_UNAVAILABLE');
    for(const source of legacy){
      if(source.schema===globalThis.closedLoopWorkflowSchema?.PROJECT_SCHEMA)assertProjectCollectionShape(source);
      if(source?.schema===globalThis.closedLoopWorkflowSchema.PROJECT_SCHEMA)try{assertJobPointerIntegrity(source);}catch(error){if(!legacyJobPointerProjection(source,{verifyDerived:false}))throw error;}
      const project=core.migrateState(clone(source));assertProjectCollectionShape(project);engine.ensureShape(project);
      const artifacts=[];for(const original of legacySourceSpans.get(source)||[])await retainProjectSource(project,original,artifacts);
      archiveUnacceptedAgentJobDefaults(project);engine.recalculate(project);assertProjectIntegrity(project,{verifyDerived:true});assertPackageArtifactCustody(project,artifacts);
      const id=projectIdentity(project);if(!id)throw storageError('Migrated legacy project has no JOB_ID.','LEGACY_MIGRATION_INVALID_PROJECT');
      prepared.push({project,artifacts,id});
    }
    const inputs=new Map();for(const source of legacy)for(const span of legacySourceSpans.get(source)||[])inputs.set(span.container.storageKey,span.container.value);
    for(const [key,value]of inputs)if(localStorage.getItem(key)!==value)throw storageError('Legacy browser data changed during migration. The original input was not removed.','STALE_PROJECT_REVISION');
    tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite');
    if(await request(tx.objectStore(PROJECTS).count()))throw storageError('A project was created while legacy migration was prepared. Original browser data is preserved.','STALE_PROJECT_REVISION');
    for(const {project,artifacts,id}of prepared){const revision=Number(project.revision||0);for(const artifact of artifacts)await storeArtifactRow(tx,artifact);const logicalRow={jobId:id,revision,picker:projectPickerKey(project,revision),project,projectSha256:projectSha256(project),updatedAt:now()},physicalWrite=await preparePhysicalRowPut(tx,logicalRow,PROJECTS,'project');commitPhysicalRowPut(tx,physicalWrite,logicalRow);migrated++;}
    tx.objectStore(META).put({key:'migrationStatus',value:{status:'COMPLETE',migrated,at:now()},updatedAt:now()});fault('during-legacy-migration');await complete(tx);
    for(const [key,value]of inputs)try{if(localStorage.getItem(key)===value)localStorage.removeItem(key);}catch{}return {migrated};
  }catch(error){try{tx?.abort();}catch{}await metaPut('migrationStatus',{status:'FAILED',message:String(error.message||error),originalPreserved:true,at:now()});throw error;}

}

async function readAllIndexed(){
  try{await migrateLegacy();globalThis.closedLoopLegacyMigrationError=null;}catch(error){globalThis.closedLoopLegacyMigrationError=String(error?.stack||error);console.error('Legacy migration failed without deleting its original payload.',error);}
  const summaries=await listProjectSummaries(),valid=[];for(const summary of summaries){try{const project=await readProject(projectIdentity(summary));if(project)valid.push(project);}catch(error){if(!['PROJECT_HASH_MISMATCH','PROJECT_REVISION_MISMATCH','PROJECT_INTEGRITY_FAILED','OPERATIONAL_STATE_INTEGRITY_FAILED'].includes(error.code))throw error;}}return valid;
}
async function listProjectSummaries(){
  const tx=await openTransaction(PROJECTS,'readonly'),finished=complete(tx),summaries=[];
  const cursorRead=storageEvent('CURSOR',(resolve,reject,active)=>{const req=tx.objectStore(PROJECTS).index('picker').openKeyCursor();req.onerror=()=>{if(active())reject(req.error||new Error('Project picker could not be read.'));};req.onsuccess=()=>{if(!active())return;const cursor=req.result;if(!cursor){resolve();return;}summaries.push(projectPickerSummary(cursor.key));cursor.continue();};},tx);
  await Promise.all([cursorRead,finished]);return summaries;
}
// A package hashes its own detached values in bounded slices. Verify the
// hash natives before copying and on every resume, before the generator or
// digest can observe another byte. An ineligible source or swap takes the
// cooperative cold digest and the independent byte check before release.
function ordinaryPackageRowNodes(row,ops){
  const nodes=verifiedGraphNodes(row,ops);if(!nodes)return null;
  let ordinary=true;
  ops.forEachNode(nodes,(_entries,item)=>{if(ops.array(item)&&ops.prototype(item)!==Array.prototype)ordinary=false;});
  return ordinary?nodes:null;
}
function packagePrimitivesCurrent(scope){
  return Boolean(scope&&hash.canonicalDigestScopeMatches(scope,null)&&rootDigestPrimitivesUnchanged(initialRootDigestPrimitives));
}
function packageRowMatches(scope,privateRow,row){
  try{
    if(!packagePrimitivesCurrent(scope))return false;
    const ops=guardedGraphOperations(),nodes=ordinaryPackageRowNodes(row,ops);
    if(!nodes||!packagePrimitivesCurrent(scope))return false;
    return verifiedNodeValuesEqual(privateRow,row,verifiedGraphNodes(privateRow,ops),nodes,ops)&&packagePrimitivesCurrent(scope);
  }catch{return false;}
}
function capturePackageSources(source,{storage,row,journal}){
  // Only a guarded copy that constructed every node privately keeps a scope.
  // A structured-clone fallback may invoke hooks and must never be frozen.
  const capture=copyCheckpointValueSnapshot(row);
  source.current=false;source.validators=null;source.storage=storage;source.journal=copyVerifiedTree(journal);
  rememberPackageBase(source,{row:capture.snapshot,digest:null});
  return capture;
}
const measuredPackageBases=new WeakMap();
const rememberPackageBase=measuredPackageBases.set.bind(measuredPackageBases),packageBaseFor=measuredPackageBases.get.bind(measuredPackageBases);
async function guardedPackageRowDigest(scope,privateRow){
  const current=()=>packagePrimitivesCurrent(scope);
  try{
    if(!current())return null;
    const ops=guardedGraphOperations(),nodes=ordinaryPackageRowNodes(privateRow,ops);if(!nodes)return null;
    // The generator resumes in later turns. No retained reference can change
    // the preimage between its first and last chunk.
    ops.forEachNode(nodes,(_entries,item)=>Object.freeze(item));
    if(!current())return null;
    const digest=hash.createSha256(),chunks=hash.canonicalChunks(canonicalProject(privateRow.project));
    let units=0;
    for(const chunk of chunks){
      digest.updateText(chunk);units+=chunk.length;
      if(units>=1024*1024){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!current())return null;
        units=0;
      }
    }
    const measured=digest.digest();
    return current()?measured:null;
  }catch{return null;}
}
// A root certificate survives plain public reads of its own job: they verify
// their own fresh row cold, return fresh objects and never consume it, and every
// later consumer rereads and compares the stored row, journal and bytes against
// its private copies before trusting it. Reads of another job and the reads of
// restore and removal release it; startup one-use proofs and certificate-less
// commit proofs keep their cold semantics.
function durableCommitRead(jobId){const proof=recentOperationalCommitRead;return Boolean(proof?.retainedRoot&&!proof.requiredReadPurpose&&rootCertificates.has(proof.retainedRoot)&&projectIdentity(proof.project)===String(jobId));}
// A successful package staleness read may lend its measured base-row digest
// to one public read. The private row was frozen before hashing. The next
// read still fetches storage, authenticates and replays the current journal,
// validates the active project, handles migrations and observes artifact bytes.
let lastPackageBaseRead=null;
function takePackageBaseDigest(proof,sources){
  try{
    if(!proof||!packagePrimitivesCurrent(proof.validators.scope)||!rootValidatorsUnchanged(proof.validators))return null;
    if(!physicalSourcesUnchanged(proof.storage,sources.storage)||!verifiedValuesEqual(proof.journal,sources.journal))return null;
    return packageRowMatches(proof.validators.scope,proof.row,sources.row)?proof.digest:null;
  }catch{return null;}
}
async function readProjectMetadata(jobId,sourceProof=null,physicalCapture=null,packageSource=null){
  // A public/cold reader cannot consume a proof. Release a one-use proof before
  // loading another full physical graph; the later clear covers interleaving writes.
  if(sourceProof?.readPurpose===STARTUP_RECOVERY_CAPTURE||!sourceProof&&!(!physicalCapture&&durableCommitRead(jobId)))recentOperationalCommitRead=null;
  const tx=await openTransaction([PROJECTS,META],'readonly');let sources;
  try{sources=await readPhysicalProjectSources(tx,jobId);await complete(tx);}catch(error){try{tx.abort();}catch{}if(error?.code!=='PHYSICAL_RECORD_INVALID')throw error;await quarantinePhysicalProject(jobId,'PHYSICAL_RECORD_INVALID: '+error.message,error.physicalCapture);throw storageError('Stored physical project data failed integrity verification. Available original evidence was preserved in quarantine.','PROJECT_INTEGRITY_FAILED');}
  const {row,journal,storage}=sources;if(physicalCapture)physicalCapture.storage=storage;
  const publicBase=!sourceProof&&!physicalCapture&&!packageSource?lastPackageBaseRead:null;
  if(!sourceProof)lastPackageBaseRead=null;
  // A package read keeps private copies of the exact sources it verifies below.
  const packageCapture=packageSource&&row?capturePackageSources(packageSource,sources):null,digestScope=packageCapture?.scope;
  const committedRead=sourceProof&&sourceProof.readPurpose!==STARTUP_RECOVERY_CAPTURE?takeOperationalCommitRead(row,journal,sourceProof.readPurpose,storage):null;if(sourceProof?.readPurpose===STARTUP_RECOVERY_CAPTURE||!sourceProof&&!(!physicalCapture&&durableCommitRead(jobId)))recentOperationalCommitRead=null;
  if(!row)return null;
  if(sourceProof&&committedRead){
    Object.assign(sourceProof,{row:committedRead.row,journal:committedRead.journal,current:true,storage:committedRead.storage,retainedRoot:committedRead.retainedRoot,snapshot:committedRead.snapshot});
    carryCapturedIntegrity(sourceProof,committedRead);
    // Carry computation across this consumed exact-source proof. Validation is
    // carried only by a root certificate, under its recorded validators, inside
    // the checkpoint transaction; public reads still verify their own row cold.
    if(sourceProof.readPurpose===CHECKPOINT_PAIR_READ&&checkpointPairMatches(committedRead.checkpointDigestPair,committedRead.project))sourceProof.checkpointDigestPair=committedRead.checkpointDigestPair;
    recoveryProjectionBounds.set(committedRead.project,journal?.updatedAt||row.updatedAt);return committedRead.project;
  }
  if(sourceProof){sourceProof.row=copyVerifiedTree(row);sourceProof.journal=copyVerifiedTree(journal);sourceProof.storage=storage;sourceProof.current=true;}
  const privateRow=packageCapture?.snapshot;
  let computed;try{
    computed=digestScope?await guardedPackageRowDigest(digestScope,privateRow):takePackageBaseDigest(publicBase,sources);
    // The verifier validates the live row, so bind it to the hashed snapshot
    // in this turn, after the digest's last await.
    if(digestScope&&computed!==null){
      if(packageRowMatches(digestScope,privateRow,row))rememberPackageBase(packageSource,Object.freeze({row:privateRow,digest:computed}));
      else computed=null;
    }
    if(computed===null)computed=await hash.sha256Chunks(hash.canonicalChunks(canonicalProject(row.project)));
  }catch(error){await quarantine(row,'PROJECT_ENCODING_INVALID: '+error.message,{physicalSources:sources});throw storageError('The stored project contains invalid canonical data. Its original state was preserved in quarantine.','PROJECT_INTEGRITY_FAILED');}finally{if(digestScope)releaseCheckpointValueSnapshot({scope:digestScope});}
  // A package read carries only the synchronous checks below, under validators
  // captured after its last await. Only the guarded digest can also be carried.
  if(packageSource)packageSource.before=captureRootValidators(initialRootDigestPrimitives);
  if(computed!==row.projectSha256){await quarantine(row,'PROJECT_HASH_MISMATCH',{physicalSources:sources});throw storageError('Project hash mismatch. The original row was preserved in quarantine.','PROJECT_HASH_MISMATCH');}
  if(Number(row.revision)!==Number(row.project?.revision)){await quarantine(row,'PROJECT_REVISION_MISMATCH',{physicalSources:sources});throw storageError('Stored revision does not match the canonical project. The original row was preserved in quarantine.','PROJECT_REVISION_MISMATCH');}
  try{assertProjectIntegrity(row.project,{verifyDerived:false});}catch(error){if(!legacyJobPointerProjection(row.project,{verifyDerived:false})){await quarantine(row,'PROJECT_CANONICAL_INTEGRITY_FAILED: '+error.message,{physicalSources:sources});throw storageError('The stored project failed canonical integrity validation. Its original state was preserved in quarantine.','PROJECT_INTEGRITY_FAILED');}}
  let active;try{active=applyOperationalJournal(row,journal?.value,sourceProof?.readPurpose===CHECKPOINT_PAIR_READ?sourceProof:null);if(active!==row){try{assertProjectIntegrity(active.project,{verifyDerived:false});}catch(error){if(!legacyJobPointerProjection(active.project,{verifyDerived:false}))throw error;}}}catch(error){if(!journal?.value)throw error;await quarantine(row,'OPERATIONAL_STATE_INTEGRITY_FAILED: '+error.message,{operationalSha256:journal.value.sha256,physicalSources:sources});throw storageError('Saved response operations failed integrity verification. Their exact state was preserved in quarantine.','OPERATIONAL_STATE_INTEGRITY_FAILED');}const verifiedSourceRow=sourceProof?.row||null,storedLabels=!verifiedSourceRow&&active.project===row.project?{revision:row.project.revision,digestPresent:Object.hasOwn(row.project,'projectSha256'),projectSha256:row.project.projectSha256}:null;active.project.revision=Number(active.revision||0);active.project.projectSha256=active.projectSha256;recoveryProjectionBounds.set(active.project,active===row?row.updatedAt:journal.updatedAt);
  const repaired=legacyJobPointerProjection(active.project,{verifyDerived:false});
  const projectionActivation=projectionActivationRequired(active.project),varianceActivation=legacyExpectedVarianceSources(active.project).length>0;
  if(repaired||unacceptedAgentJobDefaults(active.project).length||projectionActivation||varianceActivation){
    // Bind the migration to this complete cold-verified source. Its candidate
    // and History reuse only private unchanged-value proofs; the transaction
    // still rereads both canonical row and operational journal before commit.
    const verifiedRead={row:verifiedSourceRow||storedSourceRowCopy(row,storedLabels),storage,journal:sourceProof?.journal||copyVerifiedTree(journal),...verifiedProjectIntegrity(active.project,active.projectSha256)};
    const sourceWasCurrent=sourceProof?.current===true;
    if(sourceProof){sourceProof.current=false;delete sourceProof.checkpointDigestPair;}
    // Opening never needs the activation write. Only readProject (both branches) passes the fifth argument: when the
    // browser refuses the commit of an activation alone, the verified project opens as read and the refused transaction
    // left every stored row as it was. Every other caller, and every other error, behaves as before.
    const deferrable=arguments[4]===DEFER_PROJECTION_ACTIVATION&&projectionActivation&&!repaired&&!unacceptedAgentJobDefaults(active.project).length&&!varianceActivation;
    let migrated;try{migrated=await migrateJobPointerProjection(active.project,{...(repaired||{project:clone(active.project),repairs:[]}),projectionActivation,varianceActivation},verifiedRead);}catch(error){if(!deferrable||!browserRefusedWrite(error))throw error;if(sourceProof)sourceProof.current=sourceWasCurrent;deferredProjectionActivations.add(active.project);return active.project;}
    return physicalCapture?readProjectMetadata(jobId,null,physicalCapture):migrated;
  }if(sourceProof?.checkpointDigestPair&&!checkpointPairMatches(sourceProof.checkpointDigestPair,active.project))delete sourceProof.checkpointDigestPair;if(packageSource){packageSource.current=true;packageSource.validators=packageSource.before&&rootValidatorsUnchanged(packageSource.before)?packageSource.before:null;}return active.project;
}
// A public read labels its own active project (revision and digest) after
// verification. Only a migration needs the stored source row: copy it then,
// with any labels written on the stored project returned to their read values.
function storedSourceRowCopy(row,labels){const copy=copyVerifiedTree(row);if(labels){copy.project.revision=labels.revision;if(labels.digestPresent)copy.project.projectSha256=labels.projectSha256;else delete copy.project.projectSha256;}return copy;}
function unacceptedAgentJobDefaults(project){
  const schema=globalThis.closedLoopWorkflowSchema,stage=project?.stages?.[1],data=project?.projectData;
  if(project?.schema!==schema.PROJECT_SCHEMA||project?.job?.CONTRACT_PROFILE_ID!==schema.CONTRACT_PROFILE_ID||!stage||!data)return [];
  const fields=Object.entries(schema.JOB_FIELDS).filter(([,definition])=>definition.producer===schema.PRODUCER.AGENT&&definition.requiredAtStage===1).map(([name])=>name);
  // Recognize the previous constructor's complete signature only. An accepted
  // empty string, a nonempty value or ambiguous retained authority is not a
  // fabricated default and must never be erased by a compatibility repair.
  if(!fields.length||!fields.every(name=>Object.hasOwn(project.job,name)&&project.job[name]===''&&!Object.hasOwn(stage.agentData||{},name)&&!Object.hasOwn(stage.acceptedData||{},name)))return [];
  if(stage.status==='COMPLETE'||['acceptedDataChangeIds','acceptedResponseIds'].some(key=>(stage[key]||[]).length))return [];
  if((data.acceptedChanges||[]).some(change=>Number(change.stage)===1)||(data.stageConfirmations||[]).some(row=>Number(row.stage)===1)||(data.responseProposals||[]).some(row=>Number(row.stage)===1&&row.status==='ACCEPTED')||(data.history||[]).some(row=>Number(row.stage)===1&&row.type==='CANONICAL_RESPONSE_COMMITTED'))return [];
  return fields;
}
function archiveUnacceptedAgentJobDefaults(project,{sourceProjectSha256=projectSha256(project)}={}){
  const fields=unacceptedAgentJobDefaults(project);if(!fields.length)return false;
  const payload={job:Object.fromEntries(fields.map(name=>[name,project.job[name]]))};
  archiveMigrationPayload(project,{kind:'LEGACY_UNACCEPTED_AGENT_JOB_DEFAULTS',schema:project.schema,sourceProjectSha256,payload});
  for(const name of fields)delete project.job[name];
  globalThis.closedLoopWorkflowEngine.addHistory(project,'UNACCEPTED_AGENT_JOB_DEFAULTS_ARCHIVED',{sourceProjectSha256,fields});
  return true;
}
function legacyJobPointerProjection(project,{verifyDerived=true,verifyProjection=true}={}){
  const engine=globalThis.closedLoopWorkflowEngine,changed=new Map(engine.jobPointerProjectionRepairs(project).map(repair=>[repair.field,repair]));
  // Earlier human-project/30 seed mapping wrote placeholder prose into nullable
  // identity fields. Recognize only that retained original source and its exact
  // mapped values; arbitrary non-null current-schema identities still reject.
  const legacySource=project.isRetainedTestProject===true?(project.projectData?.migrationArchives||[]).find(row=>row.kind==='ORIGINAL_IMPORT_PAYLOAD'&&row.operational===false&&row.payload?.schema==='human-project/30'&&!row.payload.stages&&row.payload.jobId===projectIdentity(project))?.payload:null;
  if(legacySource){const oldValues={CURRENT_SOURCE_SET_VERSION:legacySource.currentVersions?.sources||'NOT APPLICABLE',CURRENT_REQUIREMENTS_VERSION:legacySource.currentVersions?.requirements||'NOT APPLICABLE',CURRENT_TEST_SUITE_VERSION:legacySource.currentVersions?.tests||'NOT APPLICABLE',CURRENT_INSTRUCTION_VERSION:legacySource.currentVersions?.instruction||'NOT APPLICABLE',CURRENT_BASELINE_ID:legacySource.baseline?.baselineId||'NONE',CURRENT_PRODUCT_ID:legacySource.product?.productId||'NONE'};for(const [field,value]of Object.entries(oldValues))if(['NONE','NOT APPLICABLE'].includes(value)&&project.job?.[field]===value)changed.set(field,{field,from:value,to:null});}
  if(!changed.size)return null;
  const corrected=clone(project);for(const {field,to}of changed.values())corrected.job[field]=to;
  for(const {field,to}of engine.jobPointerProjectionRepairs(corrected)){changed.set(field,{field,from:project.job[field]??null,to});corrected.job[field]=to;}
  const repairs=[...changed.values()];
  const bound=recoveryProjectionBounds.get(project);if(bound)recoveryProjectionBounds.set(corrected,bound);
  let checked;try{checked=validateProjectIntegrity(corrected,{verifyDerived,verifyProjection});}catch{return null;}
  let requiresProjectionActivation=false;
  if(!checked.valid&&(!verifyDerived||!historicalProjectionConsistent(corrected,{code:'PROJECT_INTEGRITY_FAILED',issues:checked.issues}))){
    // Authenticate the registered historical output BEFORE pointer repair.
    // The existing atomic activation, never a receipt restamp, owns new output.
    // Reject malformed canonical data before walking its historical proof.
    let canonical,legacyProjection;
    try{
      canonical=validateProjectIntegrity(corrected,{verifyDerived,verifyProjection:false});
      if(!canonical.valid)return null;
      legacyProjection=verifyProjection&&projectionActivationRequired(project)?engine.validateLegacyApplicationProjection(project):null;
    }catch{return null;}
    const observationsMatch=legacyProjection?.valid&&Object.values(project.stages||{}).every(state=>!Object.hasOwn(state?.gate||{},'checkedAt')||state.gate.checkedAt===project.projectData.applicationProjection.observedAt);
    // Only projection proof is deferred: raw legacy proof was authenticated and
    // all corrected canonical structure/pointer checks passed above.
    if(!observationsMatch)return null;
    requiresProjectionActivation=true;
  }
  return {project:corrected,repairs,requiresProjectionActivation};
}
async function migrateJobPointerProjection(prior,{project:next,repairs,projectionActivation=false,requiresProjectionActivation=false,varianceActivation=false,historyLabel=null},verifiedRead){
  if(requiresProjectionActivation&&!projectionActivation)throw storageError('Authenticated historical pointer repair requires explicit current projection activation.','PROJECT_INTEGRITY_FAILED');
  const engine=globalThis.closedLoopWorkflowEngine,archivedDefaults=archiveUnacceptedAgentJobDefaults(next,{sourceProjectSha256:prior.projectSha256});delete next.projectSha256;next.revision=Number(prior.revision)+1;
  await observeProjectArtifactCustody(next);
  // An activation alone (the projection contract changing on open, nothing else) keeps each instruction that was exported,
  // or whose reply was staged, at the prior revision current, and records that on its activation event; every other write
  // expires it as before.
  const keptOperationReservationIds=projectionActivation&&!repairs.length&&!archivedDefaults&&!varianceActivation?(next.projectData.operationReservations||[]).filter(row=>!row.invalidatedBy&&['EXPORTED','RESPONSE_STAGED'].includes(String(engine.recordValue(row,'STATUS')))&&Number(engine.recordValue(row,'RESERVATION_REVISION'))===Number(prior.revision)).map(row=>engine.recordId(row,'operationReservations')):[];
  engine.reconcileReservationRevisions(next,{keep:new Set(keptOperationReservationIds)});if(repairs.length)engine.addHistory(next,'JOB_POINTER_PROJECTION_REPAIRED',{sourceProjectSha256:prior.projectSha256,repairs});if(projectionActivation)recordProjectionActivation(next,prior.projectSha256,keptOperationReservationIds.length?{previousRevision:Number(prior.revision),revision:next.revision,keptOperationReservationIds}:null);if(varianceActivation)activateLegacyExpectedVarianceContracts(next,prior.projectSha256);engine.recalculate(next);assertProjectIntegrity(next,{prior});
  const {projectSha256:digest,workSha256}=historyProjectDigests(next),integrity=verifiedProjectIntegrity(next,digest),preparedProof={read:verifiedRead,integrity,digest};
  const preparedHistory=await prepareHistoryCommit(next,prior,{label:historyLabel||(repairs.length?'Application identities repaired':varianceActivation?'Expected variance contracts established':projectionActivation?'Current projection provenance established':'Unaccepted Job defaults archived'),preserveActiveView:true,verifiedRead,verifiedDigests:[[next,digest,workSha256]],verifiedIntegrity:[verifiedRead,integrity]});
  prepareHistoryPublication(preparedHistory);fault('before-project-transaction');const tx=await openTransaction([PROJECTS,META],'readwrite');
  try{const saved=await writeProjectRow(next,tx,{expectedProjectRevision:prior.revision,expectedStateSha256:prior.projectSha256,preparedHistory,incrementRevision:true,selectProject:false,[VERIFIED_CANONICAL_WRITE]:preparedProof});fault('before-transaction-commit');await complete(tx);notifyProjectChange(saved);return saved;}catch(error){try{tx.abort();}catch{}throw error;}
}
const PHYSICAL_SOURCE_CAPTURE=Symbol('private physical source capture');
// A browser's refusal of a write (a full or failing store), never a store refusal (string code) or a programming fault.
const DEFER_PROJECTION_ACTIVATION=Symbol('private deferred projection activation'),deferredProjectionActivations=new WeakSet();
function browserRefusedWrite(error){if(typeof error?.code==='string')return false;if(['QuotaExceededError','NS_ERROR_DOM_QUOTA_REACHED','AbortError','UnknownError','InvalidStateError'].includes(error?.name)||error?.code===22)return true;return error?.name==='Error'&&['IndexedDB transaction failed.','IndexedDB transaction aborted.','IndexedDB request failed.'].includes(error.message);}
async function readProject(jobId,{refreshProjection=false,[PHYSICAL_SOURCE_CAPTURE]:physicalCapture=null}={}){if(refreshProjection){const verifiedRead=await readProjectForTransaction(jobId,STARTUP_REFRESH_READ);return verifiedRead?refreshStoredProjectProjection(verifiedRead.project,verifiedRead.canonicalReadIntegrity):null;}const project=await readProjectMetadata(jobId,null,physicalCapture,null,physicalCapture?null:DEFER_PROJECTION_ACTIVATION);if(project)await observeProjectArtifactCustody(project);return project;}
async function readProjectForTransaction(jobId,readPurpose=null){
 const sourceProof={readPurpose},defer=readPurpose===STARTUP_REFRESH_READ?DEFER_PROJECTION_ACTIVATION:null;let project=await readProjectMetadata(jobId,sourceProof,null,null,defer);if(!project)return null;
 // A named migration has committed a different source. Verify its new read;
 // never reuse the pre-migration row or invent an unchanged-source receipt.
 if(!sourceProof.current)project=await readProjectMetadata(jobId,sourceProof,null,null,defer);
 if(!project)return null;
 // A checkpoint read whose fresh source matched a root certificate's private
 // copies adopts the snapshot compared in that same read instead of copying the
 // project again. Custody observers still run and the complete values are
 // compared again afterwards, exactly as for every other private read.
 if(readPurpose===CHECKPOINT_PAIR_READ&&sourceProof.current&&sourceProof.snapshot&&sourceProof.retainedRoot&&rootCertificates.has(sourceProof.retainedRoot)){
  const integrity=carryCapturedIntegrity({kind:VERIFIED_PROJECT_INTEGRITY,project,digest:project.projectSha256,snapshot:sourceProof.snapshot},sourceProof);
  await observeProjectArtifactCustody(project);
  if(!unchangedVerifiedProject(integrity,project,integrity.digest))throw storageError('Project or response data changed after verification. The newer state is preserved.','STALE_PROJECT_REVISION');
  return carryCapturedIntegrity({...sourceProof,...integrity,canonicalReadIntegrity:null},integrity);
 }
 const canonicalReadIntegrity=readPurpose===STARTUP_REFRESH_READ&&sourceProof.current?verifiedProjectIntegrity(project,project.projectSha256):null;
 // Custody/context observers may retain this project. Bind the verified source
 // before invoking them; side-channel hydration cannot change canonical data.
 const integrity=verifiedProjectIntegrity(project,project.projectSha256,CAPTURED_PROJECT_INTEGRITY);
 await observeProjectArtifactCustody(project);
 if(sourceProof.checkpointDigestPair&&!checkpointPairMatches(sourceProof.checkpointDigestPair,project))delete sourceProof.checkpointDigestPair;
 if(readPurpose!==STARTUP_REFRESH_READ&&!unchangedVerifiedProject(integrity,project,integrity.digest))throw storageError('Project or response data changed after verification. The newer state is preserved.','STALE_PROJECT_REVISION');
 return carryCapturedIntegrity({...sourceProof,...integrity,canonicalReadIntegrity},integrity);
}
function cachedReadinessProjection(project){
 const job=Object.fromEntries(['CURRENT_STAGE','CURRENT_STATE','CURRENT_BLOCKERS','NEXT_REQUIRED_ACTION','JOB_RECORD_STATUS','STATUS_EVIDENCE',...Object.keys(globalThis.closedLoopWorkflowSchema.JOB_POINTER_TARGETS)].map(key=>[key,project.job?.[key]]));
 return {job,canonicalRecords:globalThis.closedLoopWorkflowEngine.applicationProjectionCanonicalOutput(project),stages:Object.fromEntries(Object.entries(project.stages||{}).map(([number,stage])=>[number,{status:stage.status,derivedData:stage.derivedData||{},decision:stage.decision,decisionEvidence:stage.decisionEvidence,gate:Object.fromEntries(Object.entries(stage.gate||{}).filter(([key])=>key!=='checkedAt'))}])),projection:project.projectData.applicationProjection?{derivationId:project.projectData.applicationProjection.receipt?.derivationId,registryEntrySha256:project.projectData.applicationProjection.receipt?.registryEntrySha256,inputObservations:project.projectData.applicationProjection.inputObservations}:null};
}
function projectionActivationRequired(project){
 const schema=globalThis.closedLoopWorkflowSchema,id=project.projectData.applicationProjection?.receipt?.derivationId;
 return !Object.hasOwn(project.projectData||{},'applicationProjection')||[schema.LEGACY_PROJECT_PROJECTION_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION2_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION3_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION4_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION5_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION6_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION7_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION8_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION9_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION10_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION11_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION12_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION13_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION14_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION15_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION16_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION17_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION18_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION19_DERIVATION_CONTRACT.id,schema.LEGACY_PROJECT_PROJECTION20_DERIVATION_CONTRACT.id].includes(id);
}
function archiveLegacySourceApplicability(project,sourceProjectSha256){
 const field='SOURCE_APPLICABILITY_DETERMINATION',stage=project.stages?.[2],values=[];
 for(const carrier of ['agentData','acceptedData'])if(Object.hasOwn(stage?.[carrier]||{},field))values.push({sourcePointer:'/stages/2/'+carrier+'/'+field,value:clone(stage[carrier][field])});
 if(!values.length)return false;
 archiveMigrationPayload(project,{kind:'LEGACY_SOURCE_APPLICABILITY_AGENT_SUMMARY',schema:'closed-loop-source-applicability-activation/1',sourceProjectSha256,previousDerivationId:project.projectData.applicationProjection?.receipt?.derivationId||null,derivationId:globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id,values});
 for(const carrier of ['agentData','acceptedData'])if(stage?.[carrier])delete stage[carrier][field];
 return true;
}
function recordProjectionActivation(project,sourceProjectSha256,keptReservations=null){
 archiveLegacySourceApplicability(project,sourceProjectSha256);
 globalThis.closedLoopWorkflowEngine.addHistory(project,'APPLICATION_PROJECTION_DERIVATION_ACTIVATED',{sourceProjectSha256,previousDerivationId:project.projectData.applicationProjection?.receipt?.derivationId||null,derivationId:globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id,historicalProvenanceClaimed:false,...(keptReservations||{})});
}
function legacyExpectedVarianceSources(project){return globalThis.closedLoopWorkflowEngine.legacyExpectedVarianceSources(project);}
function activateLegacyExpectedVarianceContracts(project,sourceProjectSha256){
 const engine=globalThis.closedLoopWorkflowEngine,sources=legacyExpectedVarianceSources(project);if(!sources.length)return false;
 const prepared=sources.map(source=>({source,id:engine.allocateId(project,'expectedVarianceContracts',{commandId:'ACTIVATE_EXPECTED_VARIANCE_CONTRACTS:'+sourceProjectSha256,targetSlot:engine.recordId(source.test,'tests'),parentId:source.rawResponseId,payload:{sourceProjectSha256,testId:engine.recordId(source.test,'tests'),sourceValue:source.sourceValue,sourceAcceptedChangeId:source.sourceAcceptedChangeId}})}));
 const event=engine.addHistory(project,'EXPECTED_VARIANCE_CONTRACTS_ACTIVATED',{sourceProjectSha256,records:prepared.map(({source,id})=>({testId:engine.recordId(source.test,'tests'),contractId:id,sourceAcceptedChangeId:source.sourceAcceptedChangeId})),historicalFreezeClaimed:false});
 for(const {source,id}of prepared){
  const testId=engine.recordId(source.test,'tests'),fields={VARIANCE_CONTRACT_ID:id},record={id,stage:6,createdAt:event.deviceTimestamp,active:true,scope:clone(source.test.scope),fields,...fields,relationships:{TEST_ID:testId},evidenceRefs:clone(source.test.evidenceRefs||[]),source:'APPLICATION_VARIANCE_MATERIALIZATION',sourceProposalId:source.sourceProposalId,rawResponseId:source.rawResponseId,temporaryKey:null,targetId:null,updateTargetId:null};
  engine.finalizeExpectedVarianceContract(record,source.test,{form:'EMBEDDED',sourceValue:source.sourceValue,sourcePointer:source.sourcePointer,validationId:source.validationId,frozenAt:event.deviceTimestamp,activation:{schema:'closed-loop-expected-variance-activation/1',eventId:event.eventId,sourceProjectSha256,sourceAcceptedChangeId:source.sourceAcceptedChangeId,historicalFreezeClaimed:false}});
  engine.refreshRecordHashes(record,'expectedVarianceContracts');project.projectData.expectedVarianceContracts.push(record);
 }
 return true;
}
function recalculateChangedProjection(project,{sourceProjectSha256=projectSha256(project)}={}){
 const projectionActivation=projectionActivationRequired(project);
 const next=legacyJobPointerProjection(project,{verifyDerived:false,verifyProjection:!projectionActivation})?.project||clone(project),archivedDefaults=archiveUnacceptedAgentJobDefaults(next,{sourceProjectSha256});if(projectionActivation)recordProjectionActivation(next,sourceProjectSha256);const varianceActivation=activateLegacyExpectedVarianceContracts(next,sourceProjectSha256);globalThis.closedLoopWorkflowEngine.recalculate(next);
 // Preserve the exact saved audit timestamps when authority is unchanged.
 // A changed current determination receives the fully recalculated projection.
 return !projectionActivation&&!varianceActivation&&!archivedDefaults&&equivalent(cachedReadinessProjection(project),cachedReadinessProjection(next))?project:next;
}
async function refreshProjectProjection(jobId,{expectedProjectRevision,expectedStateSha256}={}){
 const project=await readProject(jobId);if(!project)throw storageError('The project is unavailable.','PROJECT_NOT_FOUND');
 if(Number(project.revision)!==Number(expectedProjectRevision)||project.projectSha256!==expectedStateSha256)throw storageError('The project changed before its readiness could be refreshed. Reload the current project.','STALE_PROJECT_REVISION');
 return refreshStoredProjectProjection(project);
}
async function refreshStoredProjectProjection(project,canonicalReadIntegrity=null){
 // Initial activation can inspect current readiness on the same freshly
 // verified cold read. A changed projection still commits against that exact
 // revision and digest; ordinary reads and explicit refresh checks are intact.
 const expectedProjectRevision=Number(project.revision),expectedStateSha256=project.projectSha256;
 // This private receipt covers the static checks on the exact metadata read.
 // Custody can change across the await; readiness always recalculates now.
 const currentDefinition=project.projectData?.applicationProjection?.receipt?.derivationId===globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id;
 const issues=currentDefinition&&unchangedVerifiedProject(canonicalReadIntegrity,project,expectedStateSha256)?derivedProjectIntegrityIssues(project):null;
 const checked=issues?{valid:issues.length===0,issues}:validateProjectIntegrity(project);
 // Preserve startup's full-validation/error owner while binding every value,
 // including draft fields that structural/projection checks do not consume.
 const assertCanonicalRead=()=>{if(canonicalReadIntegrity&&!unchangedVerifiedProject(canonicalReadIntegrity,project,expectedStateSha256))throw Object.assign(storageError('Saved readiness does not agree with its canonical records.','PROJECT_INTEGRITY_FAILED'),{issues:['Project changed during custody observation.']});};
 if(!checked.valid&&deferredProjectionActivations.has(project)&&globalThis.closedLoopWorkflowEngine.validateLegacyApplicationProjection(project).valid===true&&validateProjectIntegrity(project,{verifyDerived:false,verifyProjection:true}).valid===true)return assertCanonicalRead(),project;
 if(checked.valid){assertCanonicalRead();return project;}
 const error=Object.assign(storageError('Saved readiness does not agree with its canonical records.','PROJECT_INTEGRITY_FAILED'),{issues:checked.issues});
 if(!historicalProjectionConsistent(project,error))throw error;
 assertCanonicalRead();
 // Keep the exact prior checkpoint. Only a new normal revision receives the
 // current-clock projection; expired readiness remains blocked.
 const next=clone(project);globalThis.closedLoopWorkflowEngine.recalculate(next);
 // Automatic readiness changes share the migration transaction owner. Its
 // private view preservation cannot be transported as a public worker option.
 const verifiedRead=await readProjectForTransaction(projectIdentity(project));
 if(!verifiedRead||Number(verifiedRead.project.revision)!==expectedProjectRevision||verifiedRead.digest!==expectedStateSha256)throw storageError('Project changed before its readiness could be refreshed. Reload the current project.','STALE_PROJECT_REVISION');
 return migrateJobPointerProjection(verifiedRead.project,{project:next,repairs:[],historyLabel:'Readiness refreshed'},verifiedRead);
}
function readAll(storage){return storage?readAllLegacy(storage):readAllIndexed();}

// Full immutable checkpoints share the existing IndexedDB transaction owner.
// Artifact occurrences and History share these content-addressed bodies. Agent
// exports still resolve only their authorized canonical artifact identities.
const HISTORY_SCHEMA='closed-loop-recovery/1';
const HISTORY_PROJECT_REFERENCE='closed-loop-recovery-project-reference/1';
const HISTORY_PROJECT_PARTS='closed-loop-recovery-project-parts/1';
// A complete version whose record arrays are stored as content-defined
// segments (encodeHistoryProject); a version without such an array stays /1.
const HISTORY_PROJECT_PARTS_SEGMENTED='closed-loop-recovery-project-parts/2';
// The most segments one segments entry holds: the encoder's last segment then
// holds every remaining item, and a longer list is refused.
const HISTORY_SEGMENTS_MAX=65536;
const HISTORY_SOURCE_REFERENCE=globalThis.closedLoopWorkflowSchema.RECOVERY_SOURCE_REFERENCE_CONTRACT.schema;
const HISTORY_ACTIVATION_FIELDS=globalThis.closedLoopWorkflowSchema.RECOVERY_SOURCE_REFERENCE_CONTRACT.activationFields;
// Null denotes device-limited storage in the public History API.
const HISTORY_LIMITS=Object.freeze({maxCheckpoints:null,maxCompressedProjectBytes:null,maxRetainedFileBytes:null,maxRestoredProjectBytes:null});
const HISTORY_PROOFS_PER_JOB=2048;
// Backup verification reports completed work. This bounds inactivity even
// when an archive contains more checkpoints or bytes than earlier releases allowed.
const STORAGE_WORKER_HISTORY_TIMEOUT_MS=600000;
const historyKey=jobId=>'recovery:'+String(jobId);
const snapshotKey=(jobId,id)=>historyKey(jobId)+':snapshot:'+id;
const historyFileKey=(jobId,sha256)=>historyKey(jobId)+':bytes:'+sha256;
const historyView=project=>({activeView:project.activeView||'Workflow',activeStage:Number(project.activeStage||1),scrollX:0,scrollY:0,drafts:{}});
const historyDescriptor=row=>{const lineage=clone(row.lineage||{});if(lineage.stagedResponse&&lineage.stagedResponse.blob===undefined)delete lineage.stagedResponse.blob;return {artifactId:String(row.artifactId),jobId:String(row.jobId),filename:String(row.filename),mediaType:String(row.mediaType||'application/octet-stream'),byteSize:Number(row.byteSize),sha256:String(row.sha256),lineage,createdAt:row.createdAt||null};};
function historyLabel(project,prior){
  if(!prior)return 'Starting project';
  const latest=project.projectData?.history?.at(-1),changed=latest?.eventId!==prior.projectData?.history?.at(-1)?.eventId;
  if(changed&&latest?.type==='CANONICAL_RESPONSE_COMMITTED')return `Accepted stage ${Number(latest.stage||project.activeStage)}`;
  if(changed&&String(latest?.type||'').includes('INVALIDAT'))return 'Corrected project';
  if(project.job?.CURRENT_INPUT_VERSION!==prior.job?.CURRENT_INPUT_VERSION)return 'Saved project information';
  return `Saved stage ${Number(project.activeStage||1)}`;
}
function reconcileRecoveryTransfers(state,project){
  const engine=globalThis.closedLoopWorkflowEngine,latest=new Map();state.transfers=state.transfers||{};
  for(const row of project.projectData?.deliveryAttempts||[]){const command=String(engine.recordValue(row,'COMMAND_ID')||'');if(command)latest.set(command,row);}
  for(const [command,row] of latest){
    const transfer={commandId:command,deliveryId:engine.recordValue(row,'DELIVERY_ID'),intentId:engine.recordValue(row,'HUMAN_DELIVERY_AUTHORIZATION_ID'),intentSha256:engine.recordValue(row,'DELIVERY_INTENT_SHA256'),artifactIds:engine.recordValue(row,'ARTIFACT_IDS'),byteHashes:engine.recordValue(row,'BYTE_HASHES'),destination:engine.recordValue(row,'INTENDED_RECIPIENT_OR_DESTINATION'),channel:engine.recordValue(row,'CHANNEL'),result:engine.recordValue(row,'RESULT')},prior=state.transfers[command];
    if(prior){const identity=({result,...value})=>value;if(hash.sha256Value(identity(prior))!==hash.sha256Value(identity(transfer)))throw storageError('An external operation identity conflicts with retained History.','EXTERNAL_OPERATION_CONFLICT');if(['SUCCEEDED','FAILED'].includes(prior.result))continue;}
    state.transfers[command]=transfer;
  }
}
function sourceReferenceProject(project,reference){
  const result={...project};for(const key of HISTORY_ACTIVATION_FIELDS)delete result[key];
  for(const [key,value]of Object.entries(reference.activation))Object.defineProperty(result,key,{value:clone(value),enumerable:true,writable:true,configurable:true});
  return result;
}
async function readHistorySourceFile(state,source,readFile=sha=>metaGet(historyFileKey(state.jobId,sha)),readSnapshot=id=>metaGet(snapshotKey(state.jobId,id)),verifiedByteDigests=null,decodedSources=null){
  const reference=state.sourceArchiveReferences?.[source.sha256];let file;
  // Exact retained raw bytes control when present. Their indexed metadata and
  // actual byte identity must verify; a failed raw read never falls through to
  // a reference. The original reference remains preserved as historical data.
  if(Object.hasOwn(state.files||{},source.sha256)){
    if(state.files[source.sha256]?.byteSize!==source.byteSize)throw storageError('Original source recovery bytes are missing or corrupt.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    file=await readFile(source.sha256);
  }else if(reference){
    if(source.kind===PACKAGE_EXTENSION_KIND)throw storageError('Package extension bytes cannot be reconstructed from a project snapshot.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    // Every complete version this reconstruction decodes, whether the
    // reference names it or one of its views, is resolved here. A state-form
    // version's parts are its record's parts, bound by the entry's digest, and
    // must be retained files before its body is decoded.
    const checkedSnapshot=async id=>{const expected=state.entries.find(entry=>entry.id===id),stored=await readSnapshot(id);if(!expected||!stored?.blob)throw storageError('Original source depends on a missing saved project.','SOURCE_ARCHIVE_INTEGRITY_FAILED');if(Object.hasOwn(expected,'projectPartsSha256'))assertHistoryRecordPartsRetained(state,expected,stored);return {...expected,blob:stored.blob};};
    const entry=await checkedSnapshot(reference.checkpointId);
    if(entry.sha256!==reference.snapshotSha256)throw storageError('Original source identifies a different saved project.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    const cached=decodedSources?.get(reference.checkpointId);let body=cached?.blob===entry.blob?cached.body:null;
    if(!body){body=await readCheckpointBody(state.jobId,entry,checkedSnapshot,new Map(),false,readFile,new Map(),verifiedByteDigests);if(decodedSources){decodedSources.clear();decodedSources.set(reference.checkpointId,{blob:entry.blob,body});}}
    const project=sourceReferenceProject(body.project,reference),blob=new Blob([...hash.canonicalChunks(project)],{type:source.mediaType});
    file={sha256:source.sha256,blob};
  }else file=await readFile(source.sha256);
  if(!(file?.blob instanceof Blob)||file.blob.size!==source.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==source.sha256)throw storageError('Original source recovery bytes are missing or corrupt.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  return file;
}

const PACKAGE_EXTENSION_KIND='ORIGINAL_PACKAGE_EXTENSION_SOURCE';
function packageExtensionIdentity(jobId,source){
 const keys=['kind','schema','retentionRole','sha256','sourceSha256','containerPayloadSha256','bindingAnchorSha256','sourceLocation','parser','parsedPayloadSha256','disclosureClassification'];
 return 'PACKAGE-EXTENSION-SOURCE-'+hash.sha256Value({jobId:String(jobId),...Object.fromEntries(keys.map(key=>[key,source[key]]))});
}
function validatePackageExtensionGroups(state){
 const groups=new Map(),contract=globalThis.closedLoopWorkflowSchema.ORIGINAL_PACKAGE_EXTENSION_SOURCE_CONTRACT;
 const fail=()=>{throw storageError('Package extension source identities or occurrence bindings are invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');};
 for(const source of Object.values(state.sourceArchives||{}))if(source?.kind===PACKAGE_EXTENSION_KIND){
  const validationInput=clone(source),validationIdentity=hash.sha256Value(validationInput);
  const validation=globalThis.closedLoopWorkflowSchema.validatePackageExtensionSourceDescriptor(validationInput);
  if(!validation.valid||hash.sha256Value(validationInput)!==validationIdentity||source.artifactId!==packageExtensionIdentity(state.jobId,source)||source.filename!==source.artifactId+'.json-member.utf8'||state.files[source.sha256]?.byteSize!==source.byteSize)fail();
  const groupId=source.sourceSha256+':'+source.containerPayloadSha256;
  if(!groups.has(groupId))groups.set(groupId,[]);groups.get(groupId).push(source);
 }
 for(const sources of groups.values()){
  const anchors=sources.filter(source=>source.retentionRole==='PACKAGE_BINDING_ANCHOR');if(anchors.length!==1)fail();const anchor=anchors[0],a=anchor.sourceLocation;
  if(a.jsonPointer!=='/packageManifest'||a.rootMemberOccurrence!==a.rootMemberOccurrenceCount-1||anchor.bindingAnchorSha256!==anchor.sha256)fail();
  const locations=new Map();
  for(const source of sources){
   const loc=source.sourceLocation,key=loc.jsonPointer.slice(1).replace(/~1/g,'/').replace(/~0/g,'~');
   if('/'+key.replace(/~/g,'~0').replace(/\//g,'~1')!==loc.jsonPointer||source.bindingAnchorSha256!==anchor.sha256)fail();
   if(source.retentionRole==='ROOT_EXTENSION'){if(contract.rootKeys.includes(key))fail();}
   else if(key!=='packageManifest'||loc.rootMemberOccurrenceCount!==a.rootMemberOccurrenceCount||(source.retentionRole==='SUPERSEDED_EXTENSION'&&loc.rootMemberOccurrence>=a.rootMemberOccurrence))fail();
   if(!locations.has(key))locations.set(key,[]);locations.get(key).push(source);
  }
  for(const [key,rows]of locations){
   const count=rows[0].sourceLocation.rootMemberOccurrenceCount,ordinals=rows.map(row=>row.sourceLocation.rootMemberOccurrence);
   if(rows.some(row=>row.sourceLocation.rootMemberOccurrenceCount!==count)||new Set(ordinals).size!==rows.length)fail();
   if(key!=='packageManifest'&&(rows.length!==count||ordinals.some(ordinal=>ordinal>=count)))fail();
  }
 }
 return groups;
}
async function verifyPackageExtensionArchives(state,readFile,verifiedByteDigests=null,selectedGroup=null){
 for(const [groupId,sources]of validatePackageExtensionGroups(state)){
  if(selectedGroup&&groupId!==selectedGroup)continue;
  for(const source of sources){
   const file=await readHistorySourceFile(state,source,readFile,undefined,verifiedByteDigests);
   let parsed;
   try{parsed=await readPackageJson(new Blob(['{',file.blob,'}']),{compressed:false,spoolArtifacts:false,capturePackageExtensions:true});}
   catch(error){if(error?.code==='IO_READ_TIMEOUT')throw error;throw storageError('Package extension bytes are not one original UTF-8 JSON member.','SOURCE_ARCHIVE_INTEGRITY_FAILED');}
   const keys=Object.keys(parsed.payload),key=keys[0],pointer='/'+String(key).replace(/~/g,'~0').replace(/\//g,'~1');
   if(keys.length!==1||parsed.rootMemberCounts.get(key)!==1||pointer!==source.sourceLocation.jsonPointer||hash.sha256Value(parsed.payload)!==source.parsedPayloadSha256)throw storageError('Package extension bytes differ from the retained member binding.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
   const value=parsed.payload[key];
   // The effective manifest was reconciled at import. Historical reads bind
   // its original job, not the destination's later revision/artifact inventory.
   if(source.retentionRole==='PACKAGE_BINDING_ANCHOR'&&(!value||typeof value!=='object'||Array.isArray(value)||value.jobId!==state.jobId)||source.retentionRole==='SUPERSEDED_EXTENSION'&&parsed.packageMembers[0]?.hasUnknown!==true)throw storageError('Package extension source role does not match its original member.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
   if(sources.length===1&&source.retentionRole==='PACKAGE_BINDING_ANCHOR'&&parsed.packageMembers[0]?.hasUnknown!==true)throw storageError('Package extension anchor has no retained extension.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
   const expectedDisclosure=containsCredentialSecret(parsed.payload)?'CREDENTIAL_SECRET':'UNKNOWN';
   if(source.disclosureClassification!==expectedDisclosure)throw storageError('Package extension disclosure metadata differs from its retained source data.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  }
 }
}
async function preparePackageExtensionSources(jobId,packageMembers,rootMemberCounts,sourceSha256,containerPayloadSha256){
 const manifests=packageMembers.filter(member=>member.key==='packageManifest'),anchor=manifests.at(-1);
 const selected=packageMembers.filter(member=>member.key!=='packageManifest'||member.hasUnknown);
 if(!selected.length)return [];
 if(!anchor)throw storageError('Package extension source has no effective manifest binding.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
 if(!selected.includes(anchor))selected.push(anchor);
 const bindingAnchorSha256=await hash.sha256Bytes(anchor.blob),result=[];
 for(const member of selected){
  const sha256=member===anchor?bindingAnchorSha256:await hash.sha256Bytes(member.blob),payload=Object.fromEntries([[member.key,member.payload]]),sourceLocation={jsonPointer:'/'+member.key.replace(/~/g,'~0').replace(/\//g,'~1'),containerEncoding:'gzip',rootMemberOccurrence:member.occurrence,rootMemberOccurrenceCount:rootMemberCounts.get(member.key)};
  const source={kind:PACKAGE_EXTENSION_KIND,schema:globalThis.closedLoopWorkflowSchema.ORIGINAL_PACKAGE_EXTENSION_SOURCE_CONTRACT.schema,operational:false,retentionRole:member===anchor?'PACKAGE_BINDING_ANCHOR':member.key==='packageManifest'?'SUPERSEDED_EXTENSION':'ROOT_EXTENSION',artifactId:'',filename:'',mediaType:'application/octet-stream',byteSize:member.blob.size,sha256,sourceEncoding:'UTF-8',rawSourceFormat:'UTF8_JSON_OBJECT_MEMBER',sourceSha256,containerPayloadSha256,bindingAnchorSha256,sourceLocation,parser:{identity:'closed-loop-project-package-extension-reader',version:'1'},parsedPayloadSha256:hash.sha256Value(payload),disclosureClassification:containsCredentialSecret(payload)?'CREDENTIAL_SECRET':'UNKNOWN'};
  source.artifactId=packageExtensionIdentity(jobId,source);source.filename=source.artifactId+'.json-member.utf8';result.push({source,blob:member.blob});
 }
 return result;
}

async function readOriginalSourceArchive(jobId,sha256){
  const state=await metaGet(historyKey(jobId));if(!state)throw storageError('Original source recovery history is unavailable.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  validateRecoveryManifest(state);const source=Object.values(state.sourceArchives||{}).find(row=>row.sha256===sha256);
  if(!source)throw storageError('Original source recovery identity is unavailable.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  const file=await readHistorySourceFile(state,source),row={...source,jobId:String(jobId),blob:file.blob};
  if(source.kind===PACKAGE_EXTENSION_KIND)await verifyPackageExtensionArchives(state,sha=>metaGet(historyFileKey(state.jobId,sha)),null,source.sourceSha256+':'+source.containerPayloadSha256);
  else await verifyOriginalSourceBindings({job:{JOB_ID:String(jobId)},projectData:{migrationArchives:[source]}},[row]);return row;
}
async function verifyHistorySourceArchives(state,readFile=sha=>metaGet(historyFileKey(state.jobId,sha)),verifiedSources=null,verifiedByteDigests=null,readSnapshot=id=>metaGet(snapshotKey(state.jobId,id))){
  if(!state?.sourceArchives)return;
  // Retain one decoded root and one reconstructed source at a time. Several
  // provenance descriptors may identify the same original bytes; verify that
  // blob once without materializing every retained project in memory together.
  const groups=new Map(),decodedSources=new Map();
  for(const source of Object.values(state.sourceArchives)){if(source.kind===PACKAGE_EXTENSION_KIND)continue;if(!groups.has(source.sha256))groups.set(source.sha256,[]);groups.get(source.sha256).push(source);}
  for(const sources of groups.values()){
    const file=await readHistorySourceFile(state,sources[0],readFile,readSnapshot,verifiedByteDigests,decodedSources),files=sources.map(source=>({...source,jobId:String(state.jobId),blob:file.blob}));
    for(const source of sources)if(source.byteSize!==file.blob.size)throw storageError('Original source recovery descriptors disagree about their exact bytes.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    await verifyOriginalSourceBindings({job:{JOB_ID:state.jobId},projectData:{migrationArchives:sources}},files,verifiedSources);
  }
  await verifyPackageExtensionArchives(state,readFile,verifiedByteDigests);
}
async function assertRecoveryTransfer(project){
  const state=await metaGet(historyKey(projectIdentity(project))),engine=globalThis.closedLoopWorkflowEngine,checked=engine.deliveryTransferPrecondition(project),intentId=engine.recordId(checked.intentRecord,'humanDecisions');
  const consumed=Object.values(state?.transfers||{}).filter(transfer=>(transfer.intentId===intentId||transfer.deliveryId===checked.deliveryId)&&transfer.result!=='FAILED');
  if(checked.scope.permittedTransferCount>0&&consumed.length>=checked.scope.permittedTransferCount)throw storageError('This authorization already has a completed or uncertain transfer in retained History. Restore that version to inspect its outcome. Restoration does not undo an external transfer.','RETAINED_TRANSFER_LIMIT_REACHED');
  return checked;
}
function validateRecoveryManifest(state){
  if(!Array.isArray(state.entries)||!state.files||typeof state.files!=='object')throw storageError('Recovery manifest is incomplete.','HISTORY_VERSION_MISMATCH');
  validateHistoryCommandReceipts(state.commandReceipts,state.jobId);
  const byId=new Map(state.entries.map(entry=>[entry.id,entry]));if(byId.size!==state.entries.length||!byId.has(state.activeId))throw storageError('Recovery version identities are inconsistent.','HISTORY_VERSION_MISMATCH');
  // This synchronous pass owns no cross-read validation result. A completed
  // path has already reached a root without a missing parent or cycle; later
  // entries can stop there while retaining first-failure traversal order.
  const mutationScope=scopedHistory(state);
  if(mutationScope&&!verifiedValuesEqual(state.entries.slice(0,mutationScope.size),mutationScope.state.entries))throw invalidHistoryPages();
  const completedParents=mutationScope?new Set(mutationScope.positions.keys()):new Set();
  for(const entry of state.entries){
    const seen=new Set();let current=entry;
    while(current){
      if(seen.has(current.id))throw storageError('Recovery history contains a cycle.','HISTORY_VERSION_MISMATCH');
      if(completedParents.has(current.id))break;
      seen.add(current.id);
      if(current.parentId&&!byId.has(current.parentId))throw storageError('Recovery history is missing a parent.','HISTORY_VERSION_MISMATCH');
      current=byId.get(current.parentId);
    }
    for(const id of seen)completedParents.add(id);
  }
  for(const entry of state.entries)if(entry.projectReference){
    const reference=entry.projectReference,base=byId.get(reference.checkpointId);
    if(reference.schema!==HISTORY_PROJECT_REFERENCE||Object.keys(reference).some(key=>!['schema','checkpointId','snapshotSha256'].includes(key))||!base||base.id===entry.id||base.projectReference||base.sha256!==reference.snapshotSha256||base.projectSha256!==entry.projectSha256)throw storageError('Recovery project references do not identify a retained complete version.','HISTORY_VERSION_MISMATCH');
  }
  for(const entry of state.entries)if(entry.projectParts){
    assertHistoryProjectParts(entry.projectParts);
    if(entry.projectReference||historyPartFiles(entry.projectParts).some(part=>state.files[part.sha256]?.byteSize!==part.byteSize))throw storageError('Recovery project contents are not retained in this complete history.','HISTORY_VERSION_MISMATCH');
  }
  // A complete version written by this build declares its canonical project's
  // UTF-8 length; its snapshot body carries the same value, which a cold
  // decode measures. Every /2 version carries it (assertHistoryVersionProjectBytes).
  for(const entry of state.entries){
    if(Object.hasOwn(entry,'projectBytes')&&(entry.projectReference||!Number.isSafeInteger(entry.projectBytes)||entry.projectBytes<=0))throw storageError('Recovery storage accounting does not match its retained contents.','HISTORY_VERSION_MISMATCH');
    assertHistoryVersionProjectBytes(entry);
  }
  // State-form entries name their parts by digest; each per-root use reads the
  // parts from the immutable record and checks them against these files.
  for(const entry of state.entries)if(Object.hasOwn(entry,'projectPartsSha256'))assertHistoryStateFormEntry(entry);
  if(state.sourceArchives!==undefined){
    if(!state.sourceArchives||typeof state.sourceArchives!=='object'||Array.isArray(state.sourceArchives))throw storageError('Original-source recovery metadata is invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    for(const [key,source]of Object.entries(state.sourceArchives)){
      if(source?.kind===PACKAGE_EXTENSION_KIND){if(key!==hash.sha256Value(source))throw storageError('Package extension descriptor identity is invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');continue;}
      if(source?.schema!==ORIGINAL_SOURCE_SCHEMA||source.kind!==ORIGINAL_SOURCE_KIND||key!==hash.sha256Value(source)||(!state.sourceArchiveReferences?.[source.sha256]&&state.files[source.sha256]?.byteSize!==source.byteSize))throw storageError('Original-source recovery bytes do not match their descriptor.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
      requiredProjectArtifactBytes({job:{JOB_ID:state.jobId},projectData:{migrationArchives:[source]}});
    }
    validatePackageExtensionGroups(state);
  }
  if(state.sourceArchiveReferences!==undefined){
    if(!state.sourceArchiveReferences||typeof state.sourceArchiveReferences!=='object'||Array.isArray(state.sourceArchiveReferences))throw storageError('Original-source recovery references are invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    for(const [sha256,reference]of Object.entries(state.sourceArchiveReferences)){
      const sources=Object.values(state.sourceArchives||{}).filter(source=>source.sha256===sha256),entry=byId.get(reference?.checkpointId);
      if(!globalThis.closedLoopWorkflowSchema.validateRecoverySourceReference(reference).valid||!sources.length||sources.some(source=>source.kind!==ORIGINAL_SOURCE_KIND||source.sourceEncoding!=='UTF-8'||source.parsedPayloadSha256!==sha256)||!entry||entry.sha256!==reference.snapshotSha256)throw storageError('Original-source recovery reference is not an exact canonical source binding.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    }
  }
  validateHistoryCompatibility(state);
  const additions=mutationScope?state.entries.slice(mutationScope.size):state.entries;
  const newFiles=mutationScope?Object.entries(state.files).filter(([key])=>!Object.hasOwn(mutationScope.state.files,key)).map(([,file])=>file):Object.values(state.files);
  const snapshotBytes=additions.reduce((n,entry)=>n+Number(entry.byteSize),mutationScope?.row.value.compressedProjectBytes||0),fileBytes=newFiles.reduce((n,file)=>n+Number(file.byteSize),mutationScope?.row.value.retainedFileBytes||0);
  if(!Number.isSafeInteger(snapshotBytes)||!Number.isSafeInteger(fileBytes)||snapshotBytes<0||fileBytes<0||snapshotBytes!==state.compressedProjectBytes||fileBytes!==state.retainedFileBytes)throw storageError('Recovery storage accounting does not match its retained contents.','HISTORY_VERSION_MISMATCH');
}
function checkpointCompatibilityObservation(facts){
 return {checkpointId:facts.checkpointId,snapshotSha256:facts.snapshotSha256,descriptorSha256:facts.descriptorSha256,issues:facts.issues.map(({checkpointId,declaredWorkSha256,measuredWorkSha256})=>({checkpointId,declaredWorkSha256,measuredWorkSha256}))};
}
function validateHistoryCompatibility(state){
 if(state.compatibility===undefined)return;
 if(!globalThis.closedLoopWorkflowSchema.validateRecoveryCompatibility(state.compatibility).valid)throw storageError('Recovery compatibility observations are invalid.','HISTORY_VERSION_MISMATCH');
 for(const row of state.compatibility.observations){
  const entry=state.entries.find(item=>item.id===row.checkpointId);
  if(!entry||entry.sha256!==row.snapshotSha256||hash.sha256Value(entry)!==row.descriptorSha256)throw storageError('Recovery observation does not identify its original checkpoint.','HISTORY_VERSION_MISMATCH');
  for(const issue of row.issues){const source=state.entries.find(item=>item.id===issue.checkpointId);if(!source||source.workSha256!==issue.declaredWorkSha256||(source.id!==entry.id&&source.id!==entry.projectReference?.checkpointId))throw storageError('Recovery observation does not identify its original work dependency.','HISTORY_VERSION_MISMATCH');}
 }
}
function nonactivatableHistoryEntry(state,id){return scopedHistory(state)?.unavailable?.has(id)===true||state.compatibility?.observations.some(row=>row.checkpointId===id)===true;}
// Segmented versions bind their canonical byte length in both the descriptor and body.
function assertHistoryVersionProjectBytes(descriptor,message='Recovery storage accounting does not match its retained contents.'){
  if(descriptor?.projectParts?.schema===HISTORY_PROJECT_PARTS_SEGMENTED&&!(Number.isSafeInteger(descriptor.projectBytes)&&descriptor.projectBytes>0))throw storageError(message,'HISTORY_VERSION_MISMATCH');
}
// The active version's current view (saveCheckpoint coalesceView) while no
// retained entry holds it. A restored or imported version's view is its
// entry's own, so it is never one. It is one checkpoint to be: the checkpoint
// limit counts it, and it is appended as its own entry before anything
// supersedes it.
function historyPendingView(state){
  const view=state?.activeViewOverride;if(!view||view.pendingMutation)return null;
  const active=state.entries?.find(entry=>entry.id===state.activeId);
  return active?.viewSha256&&hash.sha256Value(view)!==active.viewSha256?view:null;
}
// A later capture restates an earlier one when only its position differs.
function historyViewRestates(earlier,later){const placed=view=>hash.sha256Value({...view,scrollX:null,scrollY:null});return placed(earlier)===placed(later);}
// A later capture continues an earlier one when it shows the same place,
// review and selections and its drafts are the earlier one's, except the one
// control its writer names as being typed in (typedDraft), which still holds
// something if it did. Any other draft that differs was not typed (a render
// rewrote the form), so the earlier view is not continued.
function historyViewContinues(earlier,later,typedDraft){
  const same=key=>hash.sha256Value(earlier[key]??null)===hash.sha256Value(later[key]??null),held=draft=>Boolean(draft)&&(Object.hasOwn(draft,'checked')?draft.checked===true:Array.isArray(draft.value)?draft.value.length>0:String(draft.value??'')!=='');
  const before=earlier.drafts||{},after=later.drafts||{},unchanged=selector=>selector===typedDraft||hash.sha256Value(before[selector]??null)===hash.sha256Value(after[selector]??null);
  return !earlier.pendingMutation&&!later.pendingMutation&&['activeView','activeStage','operationSelection','runSelection','handoffReview','fileSelections'].every(same)&&[...Object.keys(before),...Object.keys(after)].every(unchanged)&&(!held(before[typedDraft])||held(after[typedDraft]));
}
// A view-only capture may be the active version's current view only when its
// writer names the view it replaces and that is the version's current view
// (so no other tab's or session's view is replaced unseen, and a current view
// stays in the place of the entry it belongs to), only while that version
// records exactly this project, and only while the entry it becomes later
// (its view, the file list and fixed identities) still fits.
function historyCurrentViewAdmitted(state,active,projectDigest,view,files,supersedesViewSha256){
  if(view.pendingMutation||!active?.viewSha256||active.projectSha256!==projectDigest||state.activeProjectSha256!==projectDigest||supersedesViewSha256!==(overriddenViewDigest(state)||active.viewSha256))return false;
  return true;
}
function assertHistoryAccounting(state){
  for(const value of [state.compressedProjectBytes,state.retainedFileBytes]){
    if(!Number.isSafeInteger(value)||value<0)throw storageError('Recovery byte totals cannot be represented exactly.','HISTORY_VERSION_MISMATCH');
  }
}
function historyArtifactsSha256(rows){return hash.sha256Value(rows.map(historyDescriptor).sort((a,b)=>hash.compareUnicodeScalarSequence(a.artifactId,b.artifactId)));}
function historyWorkSha256(project){const work={...project};for(const key of HISTORY_ACTIVATION_FIELDS)delete work[key];return hash.sha256Value(work);}
// Both identities retain their existing canonical preimages. Encode each
// shared root value once; feed identical UTF-8 bytes to independent SHA states.
function historyProjectDigests(project){
 const scope=importProjectDigestScopes.get(project);
 if(!scope)return historyProjectDigestsCold(project);
 const canonical=canonicalProject(project);
 // Establish the bootstrap-safe hash/graph guard before invoking older store
 // helpers. A changed primitive or full preimage takes the ordinary cold route.
 if(!hash.canonicalDigestScopeMatches(scope,canonical))return historyProjectDigestsCold(project);
 const prior=importDigestPairs.get(scope);
 if(prior&&rootDigestPrimitivesUnchanged(prior.primitive)&&verifiedValuesEqual(prior.activationFields,HISTORY_ACTIVATION_FIELDS)){if(prior.projectBytes!==undefined)canonicalProjectByteCounts.set(project,prior.projectBytes);return {...prior.digests};}
 const primitive=captureRootDigestPrimitives(),digests=hash.withCanonicalDigestScope(scope,()=>historyProjectDigestsCold(project));
 if(primitive&&rootDigestPrimitivesUnchanged(primitive)&&hash.canonicalDigestScopeMatches(scope,canonical))importDigestPairs.set(scope,{digests:{...digests},projectBytes:canonicalProjectByteCounts.get(project),primitive,activationFields:copyVerifiedTree(HISTORY_ACTIVATION_FIELDS)});
 return digests;
}
// The UTF-8 length of the canonical project each digest pass encoded, keyed
// by the project it was given: the size a complete version's projectBytes
// declares. Set only by the passes below; read in the same synchronous turn.
const canonicalProjectByteCounts=new WeakMap();
function historyProjectDigestsCold(project){
  const canonical=canonicalProject(project),projectDigest=hash.createSha256(),workDigest=hash.createSha256();let projectBytes=0;
  const omitted=new Set(HISTORY_ACTIVATION_FIELDS);
  if(Object.getOwnPropertySymbols(canonical).length)throw new TypeError('Cannot canonically hash symbol-keyed project properties.');
  const encoder=new TextEncoder(),keys=Object.keys(canonical).sort(hash.compareUnicodeScalarSequence);
  const write=(text,includeWork=true)=>{const bytes=encoder.encode(text);projectBytes+=bytes.length;projectDigest.update(bytes);if(includeWork)workDigest.update(bytes);};
  write('{');let projectCount=0,workCount=0;
  for(const key of keys){
    const includeWork=!omitted.has(key);
    if(projectCount++){projectDigest.updateText(',');projectBytes++;}
    if(includeWork&&workCount++)workDigest.updateText(',');
    for(const chunk of hash.canonicalChunks(key))write(chunk,includeWork);
    write(':',includeWork);
    for(const chunk of hash.canonicalChunks(canonical[key]))write(chunk,includeWork);
  }
  write('}');canonicalProjectByteCounts.set(project,projectBytes);
  return {projectSha256:projectDigest.digest(),workSha256:workDigest.digest()};
}
// sha256Value(value) equals projectSha256(value): canonicalProject leaves
// its canonical bytes unchanged for a plain object without its own
// projectSha256, symbol keys or accessor properties.
function projectDigestCoversValue(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.hasOwn(value,'projectSha256')||Object.getOwnPropertySymbols(value).length)return false;
  const prototype=Object.getPrototypeOf(value);if(prototype!==Object.prototype&&prototype!==null)return false;
  for(const key of Object.keys(value))if(!Object.hasOwn(Object.getOwnPropertyDescriptor(value,key),'value'))return false;
  return true;
}
// Every native a canonical digest pass dispatches through is the one this
// realm loaded with: the digest-scope native baseline (hash.js: the Object,
// Array, String, Number, Boolean, Math, JSON, Reflect, Map, WeakMap, Set,
// WeakSet, RegExp, typed-array, ArrayBuffer, DataView and TextEncoder
// globals, their prototypes and methods, the array, string and collection
// iterators and canonicalChunks' generator chain, each descriptor compared as
// an own field) and the initial digest primitives (hash's canonicalChunks,
// createSha256 and compareUnicodeScalarSequence, TextEncoder and its encode,
// the activation fields). baseline is a null-root digest scope
// (hash.createCanonicalDigestScope(null)), null when the baseline did not
// hold at its creation.
function packageDigestNativesUnchanged(baseline){return Boolean(baseline)&&hash.canonicalDigestScopeMatches(baseline,null)&&rootDigestPrimitivesUnchanged(initialRootDigestPrimitives);}
// A parsed package project's project and work digests from one canonical
// pass, only under those natives, confirmed in this synchronous turn before
// and after it. The parsed project is ordinary JSON data, so with them
// unchanged before it the pass runs no other code: it hashes exactly the
// canonical bytes projectSha256 and historyWorkSha256 hash, and a change that
// would undo itself within the pass is seen before it. null leaves each digest
// to its site, whose own refusal then stands. No byte count is kept.
function packageProjectDigestPair(project,baseline){
  if(!packageDigestNativesUnchanged(baseline))return null;
  const counted=canonicalProjectByteCounts.has(project);
  try{const digests=historyProjectDigestsCold(project);return packageDigestNativesUnchanged(baseline)?digests:null;}
  catch{return null;}
  finally{if(!counted)canonicalProjectByteCounts.delete(project);}
}
// One-use retained computations, never a validation-success cache — with one
// exception: a History root proof (with the pair proof of its project and
// files). A root proof records that this store worker fully decoded and
// verified one immutable stored root (or view reference) in this worker
// session. It is module-private to the store worker, never persisted,
// exported, posted or exposed, and dies with the worker. It is used only by
// exportPackage and importPackage, and only after the using operation re-binds
// every input of the cold check: the stored snapshot bytes and every part's
// bytes are re-hashed, the History entry/record descriptor is compared field
// by field, and the captured digest primitives, decode natives and validator
// graph are confirmed unchanged. Its uses, each inside one of those two
// operations and nowhere else:
// - exportPackage's entry loop: a proven entry skips its decode (Tier 1);
// - importPackage's History loop: an archived version whose pair proof also
//   holds skips its decode (Tier 2, provenImportEntry); a proven root that no
//   pair serves, and the active version's root, is still restored from its
//   re-hashed bytes and digested as cold, and only when those digests equal
//   its proof's, under natives and validators confirmed in the turn of that
//   digest pass, is its static check not repeated; its pair check runs as
//   cold (Tier 1.5, provenImportRoot);
// - importPackage's preparation of its prior project: the local active
//   checkpoint, whose cold read would only be discarded, is re-bound instead
//   (provenRetainedCheckpoint, reachable only through IMPORT_HISTORY_PROOFS).
// Any mismatch takes the unchanged cold path, so its refusal code, message and
// order stand. Ordinary History reads, restores, Undo/Redo and Back/Forward
// never consult it. An operation's own computations (such as the parts-list
// digests of historyPartsDigest) remain one-use: they die with the operation.
const rootCertificates=new WeakSet(),checkpointDigestPairs=new WeakSet();
// A write's root certificate holds the value the write validated, never proof
// of the stored bytes: its encode runs through replaceable natives across
// awaits. Its first use decodes the authenticated stored root and compares it
// with the certified snapshot; only then does it serve as a continuation.
const unverifiedWriteRoots=new WeakSet();
async function writeRootBytesVerified(proof,body,readFile,verifiedParts,verifiedByteDigests){
  if(!unverifiedWriteRoots.has(proof))return true;
  // A missing or corrupt part refuses with its own code, as a cold read does.
  const decoded=await restoreHistoryProject({...body,project:copyVerifiedTree(body.project)},readFile,verifiedParts,verifiedByteDigests);
  // The module-private snapshot is walked fresh once for both comparisons;
  // no replaceable code can reach it between them.
  let snapshotNodes=null;
  if(rootCertificates.has(proof)&&verifiedValueMatchesNodes(proof.snapshot,snapshotNodes=verifiedGraphNodes(proof.snapshot),decoded)&&verifiedValueMatchesNodes(proof.snapshot,snapshotNodes,proof.project)){unverifiedWriteRoots.delete(proof);const derivation=writeDerivations.get(proof);if(derivation&&!writeDerivationArtifactsRetained(derivation,body.artifacts))writeDerivations.delete(proof);return true;}
  // A certificate whose stored bytes differ is never used again; the cold
  // decode below authenticates and validates those bytes and refuses them.
  rootCertificates.delete(proof);return false;
}
// The History root proof ledger, the one exception to the rule above. Only
// the store worker mints or consults it; in the page realm and in adapter
// runtimes without a worker it stays empty. A proof is keyed by its job and
// the SHA-256 of the stored snapshot bytes. It holds frozen primitives and
// references to this module's own digest-primitive, validator and native
// captures; no project graph is retained.
const HISTORY_ROOT_PROOFS=STORE_WORKER&&!ARCHIVE_PARSER_WORKER;
// An option no caller can supply (structured clone drops symbol keys): the
// operation redone cold after an input of its proofs changed while it ran.
const COLD_HISTORY_VERIFICATION=Symbol('private cold History verification');
// The private option by which importPackage, and only importPackage, hands
// its proof operation to the preparation of its prior project.
const IMPORT_HISTORY_PROOFS=Symbol('private import History proofs');
// The private option by which the store worker's own writes and checkpoints,
// never an import, ask their History reads for in-session pairs
// (observedHistoryCustody). Structured clone drops symbol keys, so no command
// argument can carry it.
const IN_SESSION_HISTORY_PAIRS=Symbol('private in-session History pairs');
const HISTORY_PROOF_JOBS=16;
const historyRootProofs=new Map(),historyPairProofs=new Map();
function retainHistoryProof(ledger,jobId,key,record){
  const job=String(jobId);let bucket=ledger.get(job);
  if(bucket)ledger.delete(job);else bucket=new Map();
  ledger.set(job,bucket);while(ledger.size>HISTORY_PROOF_JOBS)ledger.delete(ledger.keys().next().value);
  // Eviction drops reusable proofs only. Every checkpoint remains in storage.
  bucket.delete(key);bucket.set(key,record);while(bucket.size>HISTORY_PROOFS_PER_JOB)bucket.delete(bucket.keys().next().value);
}
function historyRootProof(jobId,sha256){return HISTORY_ROOT_PROOFS?historyRootProofs.get(String(jobId))?.get(String(sha256))||null:null;}
// A pair is keyed by its project digest and the digest of the exact descriptor
// rows it was checked with, in their order (each row's blob aside), never by
// their normalized historyDescriptor form: the custody and source checks a
// pair carries read each row's own fields (an original source's mediaType).
const historyDescriptorRowsSha256=rows=>hash.sha256Value(rows.map(({blob,...descriptor})=>descriptor));
const historyPairKey=(projectSha256,descriptorsSha256)=>JSON.stringify([String(projectSha256),String(descriptorsSha256)]);
function historyPairProof(jobId,projectSha256,descriptorsSha256){return HISTORY_ROOT_PROOFS?historyPairProofs.get(String(jobId))?.get(historyPairKey(projectSha256,descriptorsSha256))||null:null;}
// A version its own artifact checks refused keeps no proof: neither the root
// proof its readCheckpointBody minted before those checks nor its pair serves
// Tier 2, so the same bytes take the cold path and its refusal again.
function withdrawHistoryProofs(jobId,entry,body){
  if(!HISTORY_ROOT_PROOFS)return;
  try{historyRootProofs.get(String(jobId))?.delete(String(entry?.sha256));}catch{/* Nothing is retained for it. */}
  try{if(Array.isArray(body?.artifacts))historyPairProofs.get(String(jobId))?.delete(historyPairKey(body.projectSha256,historyDescriptorRowsSha256(body.artifacts)));}catch{/* Nothing is retained for it. */}
}
// The decode and byte natives a cold check runs through that the digest
// primitives do not pin: the package decoder's stream, decompression, text
// and JSON natives, and the byte hash's Blob, buffer and crypto natives.
// Recorded as checkpointBytePrimitives records them: every global's
// descriptor and every own descriptor of each native and its prototype.
const HISTORY_PROOF_NATIVE_GLOBALS=Object.freeze(['JSON','DecompressionStream','TextDecoder','TextEncoder','Blob','Response','ReadableStream','Uint8Array','Uint16Array','Uint32Array','ArrayBuffer','DataView','Promise','crypto']);
// Stream and reader prototypes are reachable only through instances.
const historyProofInstancePrototypes=(()=>{try{const stream=new Blob([]).stream(),reader=stream.getReader();reader.releaseLock?.();return [Object.getPrototypeOf(stream),Object.getPrototypeOf(reader),Object.getPrototypeOf(Uint8Array.prototype)];}catch{return [Object.getPrototypeOf(Uint8Array.prototype)];}})();
// A current property descriptor equals a captured one: the same own field
// names in the same order (a descriptor reader reports value and writable,
// or get and set, then enumerable and configurable), and each captured field
// the same value. The names are compared before any field is read, so every
// field read is an own data read: a field the current descriptor lacks never
// resolves through its prototype chain (a data property made an accessor
// whose captured value and writable a realm's Object.prototype supplies is
// refused). fields is Reflect.ownKeys(before), read once: a captured
// descriptor is a private copy no code changes afterwards, so its field names
// are read when it is captured (a capture compared many times) or once in its
// comparison (a capture compared once).
function capturedDescriptorMatches(before,fields,after){
  const current=Reflect.ownKeys(after);
  if(fields.length!==current.length)return false;
  for(let index=0;index<fields.length;index++)if(current[index]!==fields[index])return false;
  for(let index=0;index<fields.length;index++)if(!Object.is(before[fields[index]],after[fields[index]]))return false;
  return true;
}
function capturedDescriptorFields(descriptors){return descriptors.map(([,descriptor])=>Reflect.ownKeys(descriptor));}
function captureHistoryProofNatives(){
  try{
    if(globalThis.closedLoopHash!==hash)return null;
    const globals=HISTORY_PROOF_NATIVE_GLOBALS.map(name=>Object.getOwnPropertyDescriptor(globalThis,name)||null),targets=[hash,...historyProofInstancePrototypes];
    for(const descriptor of globals){
      const value=descriptor&&Object.hasOwn(descriptor,'value')?descriptor.value:null;
      if(!value||typeof value!=='object'&&typeof value!=='function')continue;
      targets.push(value);if(typeof value==='function'&&value.prototype)targets.push(value.prototype);
      if(value===globalThis.crypto&&value.subtle){targets.push(value.subtle);const prototype=Object.getPrototypeOf(value.subtle);if(prototype)targets.push(prototype);}
    }
    const records=[...new Set(targets)].map(target=>{const descriptors=Reflect.ownKeys(target).map(key=>[key,Object.getOwnPropertyDescriptor(target,key)]);return {target,prototype:Object.getPrototypeOf(target),descriptors,fields:capturedDescriptorFields(descriptors)};});
    return Object.freeze({globals,globalFields:globals.map(descriptor=>descriptor&&Reflect.ownKeys(descriptor)),records});
  }catch{return null;}
}
function historyProofNativesUnchanged(natives){
  try{
    if(!natives||globalThis.closedLoopHash!==hash)return false;
    for(let index=0;index<HISTORY_PROOF_NATIVE_GLOBALS.length;index++){
      const before=natives.globals[index],after=Object.getOwnPropertyDescriptor(globalThis,HISTORY_PROOF_NATIVE_GLOBALS[index])||null;
      if(!before!==!after)return false;
      if(before&&!capturedDescriptorMatches(before,natives.globalFields[index],after))return false;
    }
    return natives.records.every(({target,prototype,descriptors,fields})=>{
      const keys=Reflect.ownKeys(target);if(Object.getPrototypeOf(target)!==prototype||keys.length!==descriptors.length)return false;
      return descriptors.every(([key,before],index)=>{const after=Object.getOwnPropertyDescriptor(target,key);return keys[index]===key&&after&&capturedDescriptorMatches(before,fields[index],after);});
    });
  }catch{return false;}
}
// The inputs a cold check runs under besides its validators: the unchanged
// initial digest primitives and the decode and byte natives. An unchanged
// earlier capture describes exactly the current natives, so proofs share it.
let lastHistoryProofInputs=null;
function captureHistoryProofInputs(){
  if(!HISTORY_ROOT_PROOFS||!rootDigestPrimitivesUnchanged(initialRootDigestPrimitives))return null;
  if(lastHistoryProofInputs&&historyProofNativesUnchanged(lastHistoryProofInputs.natives))return lastHistoryProofInputs;
  const natives=captureHistoryProofNatives();if(!natives)return null;
  lastHistoryProofInputs=Object.freeze({primitive:initialRootDigestPrimitives,natives});return lastHistoryProofInputs;
}
function historyProofInputsCurrent(inputs){return Boolean(inputs)&&rootDigestPrimitivesUnchanged(inputs.primitive)&&historyProofNativesUnchanged(inputs.natives);}
// The credential classification of a decoded snapshot (containsCredentialSecret,
// which dispatches through Object.entries, Array.prototype.some and includes
// and the array iterator: the digest-scope native baseline), computed on the
// value as decoded, plain JSON data no replaceable code has received a part
// of, under that baseline and the digest primitives confirmed in this
// synchronous turn immediately before and after it; null otherwise, and a
// snapshot whose classification is null mints no proof. It never throws: it
// runs before the read's own checks, in the store worker only, so a value the
// recursive scan cannot classify (nested deeper than its stack allows) is null,
// and the read's own checks decide its outcome as in a realm without proofs.
function decodedCredentialFact(payload){
  try{
    if(!packageDigestNativesUnchanged(nullRootDigestScope))return null;
    const credential=containsCredentialSecret(payload);
    return packageDigestNativesUnchanged(nullRootDigestScope)?credential:null;
  }catch{return null;}
}
// Mint (readCheckpointBody, after its last check): the facts the cold path
// checks of one snapshot whose stored bytes this worker decoded and verified.
// A root mints only after both digests and the strict static check of its
// decoded value passed (never the legacy job-pointer tolerance); for a write
// certificate, after its byte-verified first use and the same checks of the
// certified value. A view reference mints only when its root's proof holds
// the same verified digests. credential: decodedCredentialFact of these bytes.
function mintHistorySnapshotProof(jobId,entry,body,credential,basis,inputs,verifiedProjectSha256,verifiedWorkSha256){
  try{
    if(!HISTORY_ROOT_PROOFS||!basis||!inputs||typeof credential!=='boolean'||!historyProofInputsCurrent(inputs))return;
    const scalar=value=>value===null||value===undefined||['string','number','boolean'].includes(typeof value);
    if(![body.schema,body.id,body.jobId,body.parentId,body.label,body.createdAt,body.projectSha256,body.workSha256,body.artifactManifestSha256,entry.sha256].every(scalar))return;
    // The inventory digest the record carries is the one readCheckpointBody's
    // own inventory check established, in this synchronous run, for these
    // artifacts (historyArtifactsSha256, which clones each lineage through the
    // replaceable prompt-context hook): a version without one mints nothing,
    // so that the mint runs no hook.
    if(typeof body.artifactManifestSha256!=='string'||!body.artifactManifestSha256)return;
    let validators=basis.validators||null,rootSnapshotSha256=null;
    if(basis.kind==='reference'){
      // A reference's own checks read no validator. It is used only after its
      // root, under that root proof's validators, which the using operation
      // checks once; its mint walks no validator graph.
      rootSnapshotSha256=body.projectReference.snapshotSha256;
      const root=historyRootProof(jobId,rootSnapshotSha256);
      if(!root||root.kind!=='root'||root.verifiedProjectSha256!==verifiedProjectSha256||root.verifiedWorkSha256!==verifiedWorkSha256)return;
      validators=root.validators;
    }
    if(!validators)return;
    // The same proof under the same captures needs no second mint.
    const existing=historyRootProof(jobId,entry.sha256);
    if(existing&&existing.kind===basis.kind&&existing.verifiedProjectSha256===verifiedProjectSha256&&existing.verifiedWorkSha256===verifiedWorkSha256&&existing.validators===validators&&existing.primitive===inputs.primitive&&historyProofInputsCurrent(existing))return;
    // Replaceable code can run in a mint only before its record: a getter on a
    // captured validator node in a root's rootValidatorsUnchanged walk, and the
    // captured schema's STAGE_CONTRACTS read by assertRecoveryViewFiles below.
    // Code that ran earlier in this read (the inventory check's prompt-context
    // hook, which receives the decoded lineage) can also have left a native
    // changed. The record is therefore built in one synchronous span that calls
    // no replaceable code, under the digest-scope native baseline and the digest
    // primitives (packageDigestNativesUnchanged) confirmed immediately before
    // and after it, from plain decoded data; a change seen at either point mints
    // nothing. The credential fact was classified at decode.
    if(basis.kind==='root'&&!rootValidatorsUnchanged(validators))return;
    // The checks validateCheckpointArtifacts makes that read only these bytes.
    let viewChecked=false;const artifactBytes=[];
    try{
      const ids=new Set();
      for(const descriptor of body.artifacts){if(!descriptor||typeof descriptor!=='object'||ids.has(descriptor.artifactId)||descriptor.jobId!==String(jobId)||typeof descriptor.sha256!=='string'||!scalar(descriptor.byteSize))throw new Error();ids.add(descriptor.artifactId);artifactBytes.push(descriptor.sha256,descriptor.byteSize);}
      assertRecoveryViewFiles(jobId,body.view,body.artifacts);
      if(body.view?.pendingMutation&&body.view.pendingMutation.baseProjectSha256!==body.projectSha256)throw new Error();
      viewChecked=true;
    }catch{artifactBytes.length=0;}
    if(!packageDigestNativesUnchanged(nullRootDigestScope))return;
    const record=Object.freeze({kind:basis.kind,jobId:String(jobId),snapshotSha256:entry.sha256,schema:body.schema,projectBytes:body.projectBytes,id:body.id,bodyJobId:body.jobId,parentId:body.parentId,label:body.label,createdAt:body.createdAt,activeStage:Number(body.view?.activeStage),artifactsArray:Array.isArray(body.artifacts),projectReferenceSha256:hash.sha256Value(body.projectReference||null),rootSnapshotSha256,hasProjectParts:Boolean(body.projectParts),projectPartsSha256:hash.sha256Value(body.projectParts||null),projectSha256:body.projectSha256,workSha256:body.workSha256,verifiedProjectSha256,verifiedWorkSha256,viewSha256:hash.sha256Value(body.view),artifactManifestSha256:body.artifactManifestSha256,artifactsSha256:body.artifactManifestSha256,descriptorsSha256:historyDescriptorRowsSha256(body.artifacts),credential,viewChecked,artifactBytes:Object.freeze(artifactBytes),primitive:inputs.primitive,natives:inputs.natives,validators});
    // Every fact above was computed in this synchronous span.
    if(!packageDigestNativesUnchanged(nullRootDigestScope)||!historyProofInputsCurrent(inputs))return;
    retainHistoryProof(historyRootProofs,jobId,entry.sha256,record);
  }catch{/* An unproven snapshot keeps the cold path. */}
}
// Mint a pair proof: for one project (by digest) and one byte-verified
// artifact inventory (by its exact descriptor rows), assertPackageArtifactCustody and
// verifyOriginalSourceBindings passed, and, when derived is a time, the
// recovery compatibility (derived) check passed strictly at that time under
// these validators. A later non-strict outcome withdraws the carried time.
function mintHistoryPairProof(jobId,projectSha256,artifacts,{derived='NOT_CHECKED',derivedAt=null,validators=null,inputs=null}={}){
  try{
    // rootValidatorsUnchanged confirms the digest-scope native baseline and the
    // digest primitives after its walk; the record below runs no replaceable
    // code on the plain descriptor rows, and the baseline is confirmed again
    // after it.
    if(!HISTORY_ROOT_PROOFS||!inputs||!validators||!historyProofInputsCurrent(inputs)||!rootValidatorsUnchanged(validators))return;
    const descriptorsSha256=historyDescriptorRowsSha256(artifacts),key=historyPairKey(projectSha256,descriptorsSha256),prior=historyPairProof(jobId,projectSha256,descriptorsSha256);
    const carried=derived==='STRICT'&&Number.isFinite(derivedAt)?derivedAt:derived==='NOT_STRICT'?null:prior&&prior.validators===validators?prior.derivedAt:null;
    if(!packageDigestNativesUnchanged(nullRootDigestScope))return;
    retainHistoryProof(historyPairProofs,jobId,key,Object.freeze({projectSha256:String(projectSha256),descriptorsSha256,derivedAt:carried,validators,primitive:inputs.primitive,natives:inputs.natives}));
  }catch{/* An unproven pair keeps the cold path. */}
}
// One export or import: each distinct validator capture is checked once
// (rootValidatorsUnchanged walks the whole validator graph), and before the
// operation commits every capture and input it relied on is checked again.
// partsDigests holds, for this operation only, the canonical digest of each
// History parts list it parsed itself (historyPartsDigest).
// retainedValidators holds the captures the prior's preparation relied on
// (provenRetainedCheckpoint): rechecked before commit, never read as the
// validators memo, so the first History entry walks the graph again.
function historyProofOperation(){return HISTORY_ROOT_PROOFS?{validators:new Map(),natives:new Set(),primitives:new Set(),hashedParts:new Map(),partsDigests:new WeakMap(),retainedValidators:new Set(),used:false}:null;}
// Freeze a parsed parts list (plain JSON: objects, arrays, strings, numbers)
// and everything it reaches, so its content cannot change after it is digested.
// Dispatches only through Object, which the caller confirmed unchanged.
function freezePartsListTree(list){
  const stack=[list];
  while(stack.length){const node=stack.pop();if(!node||typeof node!=='object'||Object.isFrozen(node))continue;Object.freeze(node);for(const key of Object.keys(node))stack.push(node[key]);}
}
// The canonical digest of a parts list, computed once per proof operation, as
// verifiedByteDigests holds one Blob's digest per import. hash.sha256Value
// dispatches through the digest-scope native baseline (hash.js: Object, Array,
// String, Number, Set, Map, their prototypes, iterators and the canonicalChunks
// generator chain) and the digest primitives. A list's digest is stored for
// reuse only when packageDigestNativesUnchanged confirms all of those in this
// synchronous turn immediately before and after it, so the digest equals an
// independent one at this moment, and the list is frozen, so no later code
// (this module's own, or one that captured the list through a replaced native)
// can change its content across the awaits before a reuse: the list is then
// bound to every reuse site by identity and immutability. Otherwise it is
// digested afresh here and at each later site. Without an operation the digest
// is computed afresh. inputs is recorded for callers that still read it.
function historyPartsDigest(parts,operation=null,inputs=null){
  const digests=operation&&operation.partsDigests;
  if(!digests||!parts||typeof parts!=='object')return hash.sha256Value(parts);
  const held=digests.get(parts);
  if(held!==undefined)return held.baselineConfirmed&&Object.isFrozen(parts)?held.digest:hash.sha256Value(parts);
  const before=packageDigestNativesUnchanged(nullRootDigestScope);
  if(before)freezePartsListTree(parts);
  const digest=hash.sha256Value(parts);
  digests.set(parts,{digest,inputs,baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});
  return digest;
}
// The IMMUTABLE_HISTORY_CONFLICT check runs as cold: it digests the parts list
// under the natives of its own turn. A digest the operation holds stands in for
// that only when it was stored under the digest-scope native baseline confirmed
// around its computation (so it equals the list's true digest at that moment),
// the list is still frozen (so no code changed its content since), and those
// same natives are still unchanged in this check's turn (so a change made at
// this use digests the list afresh, exactly as a cold check would); otherwise
// the list is digested afresh here.
function historyConflictPartsDigest(parts,digests){
  const held=digests&&parts&&typeof parts==='object'?digests.get(parts):undefined;
  return held?.baselineConfirmed&&Object.isFrozen(parts)&&packageDigestNativesUnchanged(nullRootDigestScope)?held.digest:hash.sha256Value(parts);
}
function historyProofUsed(operation,proof){operation.used=true;operation.natives.add(proof.natives);operation.primitives.add(proof.primitive);}
function historyProofValidatorsCurrent(operation,validators){
  if(!validators)return false;
  if(!operation.validators.has(validators))operation.validators.set(validators,rootValidatorsUnchanged(validators));
  return operation.validators.get(validators);
}
function historyProofOperationCurrent(operation){
  if(!operation?.used)return true;
  for(const [validators,current] of operation.validators)if(current&&!rootValidatorsUnchanged(validators))return false;
  for(const validators of operation.retainedValidators)if(!rootValidatorsUnchanged(validators))return false;
  for(const primitive of operation.primitives)if(!rootDigestPrimitivesUnchanged(primitive))return false;
  for(const natives of operation.natives)if(!historyProofNativesUnchanged(natives))return false;
  return true;
}
// The checks readCheckpointBody, and export's identity step before it, make
// of a stored snapshot against its History entry, evaluated on a proof's
// facts. True only when each of them would pass with these exact bytes.
// operation: an import's proof operation, passed only by the callers that
// confirmed proof's primitives and natives just before, in this same turn.
function historyProofFactsMatch(proof,jobId,entry,operation=null){
  if(!proof||proof.jobId!==String(jobId)||proof.snapshotSha256!==entry.sha256)return false;
  if(proof.schema!==HISTORY_SCHEMA||proof.id!==entry.id||proof.bodyJobId!==String(jobId)||proof.projectSha256!==entry.projectSha256||proof.parentId!==entry.parentId||proof.label!==entry.label||proof.createdAt!==entry.createdAt||proof.activeStage!==Number(entry.stage)||!proof.artifactsArray)return false;
  if(proof.projectReferenceSha256!==hash.sha256Value(entry.projectReference||null)||Boolean(entry.projectReference)!==(proof.kind==='reference'))return false;
  if(Object.hasOwn(entry,'projectPartsSha256')?Object.hasOwn(entry,'projectParts')||!proof.hasProjectParts||proof.projectPartsSha256!==entry.projectPartsSha256:proof.projectPartsSha256!==historyPartsDigest(entry.projectParts||null,operation,proof))return false;
  if(entry.viewSha256&&entry.viewSha256!==proof.viewSha256)return false;
  if(proof.projectBytes!==entry.projectBytes)return false;
  if(proof.workSha256!==entry.workSha256||proof.artifactManifestSha256!==entry.artifactManifestSha256||proof.artifactManifestSha256&&proof.artifactManifestSha256!==proof.artifactsSha256)return false;
  return true;
}
// The part list of a complete version: a legacy entry's own, or the stored
// record's for a state-form entry. The proof binds this list by its digest;
// the files it rereads are historyPartFiles(list), every value part and every
// segment, exactly as the cold decoder reads them.
function historyProofPartList(entry,record){return Object.hasOwn(entry,'projectPartsSha256')?record?.projectParts:entry.projectParts;}
// The parts of a proven root, reread and rehashed in this operation in the
// cold decoder's order; the list is bound to the proven bytes by its digest.
// Every miss returns false, and the cold path then raises its own refusal at
// this same entry.
async function historyProofPartsRetained(proof,parts,readFile,operation,jobId,verifiedByteDigests=null,coldParts=null){
  if(!proof.hasProjectParts)return !parts;
  if(!parts||historyPartsDigest(parts,operation)!==proof.projectPartsSha256)return false;
  assertHistoryProjectParts(parts);
  for(const part of historyPartFiles(parts)){
    const hashed=operation.hashedParts.get(part.sha256)??coldParts?.get(part.sha256)?.byteSize;
    if(hashed!==undefined){if(hashed!==part.byteSize)return false;continue;}
    const file=await readFile(part.sha256),bytePrimitive=checkpointBytePrimitives(file?.blob);
    if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256||!checkpointBytePrimitivesMatch(bytePrimitive))return false;
    if(verifiedByteDigests&&file.jobId!==undefined&&String(file.jobId)!==String(jobId))return false;
    operation.hashedParts.set(part.sha256,part.byteSize);
  }
  return true;
}
// Export (Tier 1): a retained entry whose stored snapshot this worker proved.
// member() has just hashed saved.blob as entry.sha256 under bytePrimitive.
// Returns the identity, parts and credential facts the export reads from the
// decoded checkpoint, or null for the unchanged cold path.
async function provenExportEntry(jobId,entry,saved,validatedRoots,bytePrimitive,operation,coldParts){
  try{
    const proof=historyRootProof(jobId,entry.sha256);
    if(!proof||!bytePrimitive||!checkpointBytePrimitivesMatch(bytePrimitive)||!(saved.blob instanceof Blob)||saved.blob.size!==Number(entry.byteSize)||saved.sha256!==entry.sha256)return null;
    if(!historyProofInputsCurrent(proof)||!historyProofFactsMatch(proof,jobId,entry)||!historyProofValidatorsCurrent(operation,proof.validators))return null;
    const record=(({blob,...descriptor})=>descriptor)(saved),parts=historyProofPartList(entry,record);
    let verifiedProjectSha256=proof.verifiedProjectSha256,verifiedWorkSha256=proof.verifiedWorkSha256;
    if(proof.kind==='reference'){
      // Its root was verified earlier in this export, cold or proven, and is current.
      const base=validatedRoots.get(entry.projectReference.checkpointId);
      if(!base||!(base.project||base.proven)||base.snapshotSha256!==proof.rootSnapshotSha256||base.projectSha256!==entry.projectSha256||proof.workSha256&&proof.workSha256!==base.workSha256)return null;
      verifiedProjectSha256=base.projectSha256;verifiedWorkSha256=base.workSha256;
    }else if(!await historyProofPartsRetained(proof,parts,sha=>metaGet(historyFileKey(jobId,sha)),operation,jobId,null,coldParts))return null;
    if(!historyProofInputsCurrent(proof)||!checkpointBytePrimitivesMatch(bytePrimitive))return null;
    historyProofUsed(operation,proof);
    return {payload:{schema:proof.schema,id:proof.id,jobId:proof.bodyJobId,projectSha256:proof.projectSha256,...(proof.hasProjectParts?{projectParts:parts}:{})},credential:proof.credential,verifiedProjectSha256,verifiedWorkSha256};
  }catch{return null;}
}
// Import (Tier 2): a non-active archived entry whose snapshot this worker
// proved, every byte of which (snapshot, parts, files) the archive holds, and
// whose project/file pair carries its custody and derived checks. Returns the
// verified digests, or null for the unchanged cold decode.
async function provenImportEntry(jobId,entry,snapshot,readFile,validatedRoots,provenRoots,verifiedByteDigests,validatedProjections,operation){
  try{
    const proof=historyRootProof(jobId,entry.sha256);
    if(!proof?.viewChecked||!historyProofInputsCurrent(proof)||!historyProofFactsMatch(proof,jobId,entry,operation)||!historyProofValidatorsCurrent(operation,proof.validators))return null;
    if(!(snapshot.blob instanceof Blob)||snapshot.blob.size!==Number(entry.byteSize)||await historyBlobSha256(snapshot.blob,verifiedByteDigests)!==entry.sha256)return null;
    let verifiedProjectSha256=proof.verifiedProjectSha256,verifiedWorkSha256=proof.verifiedWorkSha256;
    if(proof.kind==='reference'){
      const id=entry.projectReference.checkpointId,cold=validatedRoots.get(id),base=cold?.project?cold:provenRoots.get(id);
      if(!base||base.snapshotSha256!==proof.rootSnapshotSha256||base.projectSha256!==entry.projectSha256||proof.workSha256&&proof.workSha256!==base.workSha256)return null;
      verifiedProjectSha256=base.projectSha256;verifiedWorkSha256=base.workSha256;
    }else if(!await historyProofPartsRetained(proof,entry.projectParts,readFile,operation,jobId,verifiedByteDigests))return null;
    for(let index=0;index<proof.artifactBytes.length;index+=2){const file=await readFile(proof.artifactBytes[index]);if(!(file?.blob instanceof Blob)||file.blob.size!==proof.artifactBytes[index+1]||await historyBlobSha256(file.blob,verifiedByteDigests)!==proof.artifactBytes[index])return null;}
    // The pair must have been checked with this snapshot's own descriptor rows.
    const projectionKey=JSON.stringify([proof.projectSha256,proof.artifactsSha256]),pair=historyPairProof(jobId,proof.projectSha256,proof.descriptorsSha256);
    if(!pair||!historyProofInputsCurrent(pair)||!historyProofValidatorsCurrent(operation,pair.validators))return null;
    // Derived compatibility is carried under the rule carriedDerived applies
    // at a checkpoint commit: it passed strictly, never in the future, under
    // unchanged validators; or this import already validated the pair.
    if(!validatedProjections.has(projectionKey)&&!(pair.derivedAt!==null&&Date.now()>=pair.derivedAt))return null;
    // The pair's inputs were checked above in this same synchronous turn; a
    // pair that shares the proof's captures needs no second check of them.
    if(!(pair.natives===proof.natives&&pair.primitive===proof.primitive)&&!historyProofInputsCurrent(proof))return null;
    historyProofUsed(operation,proof);historyProofUsed(operation,pair);validatedProjections.add(projectionKey);
    return {verifiedProjectSha256,verifiedWorkSha256};
  }catch{return null;}
}
// Import (Tier 1.5): a root whose proof matches its History entry under
// unchanged primitives, natives and validators, though no pair proof serves
// it (a version proven by an export, or a pair derived in the future or
// under earlier validators). readCheckpointBody then restores it from its
// re-hashed bytes and runs its digest pass as cold; only when both digests of
// that restored value equal the proof's is the static check not repeated. The
// pair check runs exactly as cold. null keeps the cold read.
function provenImportRoot(jobId,entry,operation){
  try{
    if(!HISTORY_ROOT_PROOFS||!operation)return null;
    const proof=historyRootProof(jobId,entry.sha256);
    if(proof?.kind!=='root'||!historyProofInputsCurrent(proof)||!historyProofFactsMatch(proof,jobId,entry,operation)||!historyProofValidatorsCurrent(operation,proof.validators))return null;
    return proof;
  }catch{return null;}
}
// A committed checkpoint's view references gain their proofs at once: the
// stored bytes of each are read back and decoded by readCheckpointBody's own
// reference branch, against its root's proof in place of the root's bytes (as
// an export does after re-binding a proven root). The commit is already final;
// a reference that does not verify here stays unproven and is decoded cold.
async function proveCommittedReferences(jobId,prepared){
  if(!HISTORY_ROOT_PROOFS)return;
  try{
    for(const snapshot of prepared?.snapshots||[]){
      try{
        const reference=snapshot?.projectReference,root=reference?historyRootProof(jobId,reference.snapshotSha256):null;
        if(!root||root.kind!=='root'||!historyProofInputsCurrent(root))continue;
        const entry=prepared.state.entries.find(row=>row.id===snapshot.id),stored=entry?await metaGet(snapshotKey(jobId,entry.id)):null;
        if(!(stored?.blob instanceof Blob)||stored.sha256!==entry.sha256)continue;
        await readCheckpointBody(jobId,{...entry,blob:stored.blob},async()=>null,new Map([[reference.checkpointId,{snapshotSha256:root.snapshotSha256,proven:true,projectSha256:root.verifiedProjectSha256,workSha256:root.verifiedWorkSha256}]]));
      }catch{/* This reference stays unproven. */}
    }
  }catch{/* No reference is proven. */}
}
// Lazy first use: a write's root certificate that no checkpoint consumed is
// first-used before the next root-creating write, by the same decode-and-
// compare a checkpoint makes (writeRootBytesVerified), so the superseded root
// gains its proof. A failure mints nothing and raises nothing: the later
// checkpoint, export or import refuses exactly as before. pendingFirstUseRoot
// is set only where proofs are minted (the storage worker, whose command
// arguments are its own copies); callers await it only when it is set, so no
// other realm yields there and no caller value is read across that await.
let pendingFirstUseRoot=null;
async function firstUsePendingWriteRoot(){
  const root=pendingFirstUseRoot;pendingFirstUseRoot=null;
  if(!HISTORY_ROOT_PROOFS||!root||!rootCertificates.has(root)||!unverifiedWriteRoots.has(root))return;
  try{
    const jobId=projectIdentity(root.project),{manifest,readSnapshot}=await retainedCheckpointReaders(jobId,root.descriptor.id),stored=await readSnapshot(root.descriptor.id);
    if(!stored||!manifest.entries.some(row=>row.id===root.descriptor.id))return;
    const inputs=captureHistoryProofInputs(),saved=await decodeCheckpoint(jobId,stored,undefined,readSnapshot,new Map(),new Map(),null,null,null,root);
    // The write's own strict derivation, reproduced by the root's byte-verified
    // artifacts, is what its first checkpoint commit would carry.
    const derivation=writeDerivations.get(root);
    const carried=saved.project===root.project&&derivation&&derivation.validators===root.validators&&root.project?.projectData?.applicationProjection?.receipt?.derivationId===globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id;
    if(carried&&writeDerivationReproduced(derivation,saved.artifacts))mintHistoryPairProof(jobId,root.projectSha256,saved.artifacts,{derived:'STRICT',derivedAt:derivation.at,validators:root.validators,inputs});
    else if(carried)firstUseDerivedPair(jobId,root,saved,derivation,inputs);
  }catch{/* The stored root stays unproven. */}
}
// A first use whose write derivation that overlay does not reproduce (its
// receipt was derived under the application's observation of the value): the
// derived check a cold read of the root makes, under the overlay of its
// byte-verified artifacts, from the static validation the certificate carries
// (as readRetainedCheckpoint carries it). A refusal throws to the caller and
// mints nothing, so an import restores the root and refuses as cold. A strict
// pass mints as a cold read's pair check does; otherwise the write's own
// derivation is carried under the observation-restricted custody. Either pair
// is minted only under the certificate's validators, captured before this
// first use's decode (whose custody and source-binding checks the pair
// attests ran across its awaits) and confirmed unchanged in this turn before
// the check; the mint confirms them again. Changed validators mint nothing.
function firstUseDerivedPair(jobId,root,saved,derivation,inputs){
  const validators=root.validators;if(!inputs||!validators||!rootValidatorsUnchanged(validators))return;
  recoveryBodyStaticIntegrity.set(saved.project,{kind:VERIFIED_PROJECT_INTEGRITY,project:root.project,digest:root.projectSha256,snapshot:root.snapshot});
  const checkedAt=Date.now();strictlyCompatibleRoots.delete(saved.project);
  withVerifiedRecoveryCustody(saved.artifacts,()=>assertRecoveryCompatibility(saved.project));
  if(strictlyCompatibleRoots.delete(saved.project)){mintHistoryPairProof(jobId,root.projectSha256,saved.artifacts,{derived:'STRICT',derivedAt:checkedAt,validators,inputs});return;}
  const observed=observedWriteDerivation(saved.project,saved.artifacts,root.validators,derivation);
  if(observed)mintHistoryPairProof(jobId,root.projectSha256,saved.artifacts,{derived:'STRICT',derivedAt:observed.at,validators:root.validators,inputs});
}
// A 'Previous project' reference pairs a retained root with the current
// files, a pair the normal flow never validates. Validate it once here.
async function proveHistoryPair(jobId,decoded,files,observedPairs=false){
  if(!HISTORY_ROOT_PROOFS)return;
  try{
    // The descriptor rows the reference snapshot stores (encodeCheckpoint).
    const artifacts=files.map(row=>({...historyDescriptor(row),blob:row.blob}));
    if(historyPairProof(jobId,decoded.projectSha256,historyDescriptorRowsSha256(artifacts))?.derivedAt!=null)return;
    // Legacy run contexts are hydrated per artifact inventory; a commit that
    // follows must observe only its own, so such a project is left unproven.
    if((decoded.project?.projectData?.generatedPrompts||[]).some(record=>globalThis.closedLoopPromptEngine.requiresRetainedRunContext(record)))return;
    const inputs=captureHistoryProofInputs(),validators=inputs&&captureRootValidators(inputs.primitive);if(!validators)return;
    assertPackageArtifactCustody(decoded.project,artifacts);await verifyOriginalSourceBindings(decoded.project,artifacts);
    const checkedAt=Date.now();strictlyCompatibleRoots.delete(decoded.project);
    const staticReceipt=observedPairs?recoveryBodyStaticIntegrity.get(decoded.project):undefined;
    withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(decoded.project));
    // In-session History only: after that overlay check returned non-strict,
    // the pair's verdict may come from the observation-restricted custody.
    const strict=strictlyCompatibleRoots.has(decoded.project),observed=observedPairs&&!strict?observedPairDerivation(decoded.project,artifacts,validators,staticReceipt):null;
    mintHistoryPairProof(jobId,decoded.projectSha256,artifacts,observed?{derived:'STRICT',derivedAt:observed.at,validators,inputs}:{derived:strict?'STRICT':'NOT_STRICT',derivedAt:checkedAt,validators,inputs});
  }catch{/* The pair stays unproven; export and import check it cold. */}
}
// Private computation only: this never certifies static/current compatibility.
function checkpointPairMatches(proof,project){
  return checkpointDigestPairs.has(proof)&&rootDigestPrimitivesUnchanged(proof.primitive)&&verifiedValuesEqual(proof.snapshot,canonicalProject(project));
}
// checkpointPairMatches(proof,proof.snapshot) in one walk. The canonical copy
// is a shallow copy of the snapshot: when its own values are exactly the
// snapshot's walked values, both sides have the same graph, so the result is
// the snapshot's own validity and the absence of a projectSha256 field. Any
// other root uses the original two-walk comparison; a refused snapshot still
// has its copy walked, as the original comparison does.
function checkpointPairSnapshotMatches(proof){
  if(!checkpointDigestPairs.has(proof)||!rootDigestPrimitivesUnchanged(proof.primitive))return false;
  const snapshot=proof.snapshot,canonical=canonicalProject(snapshot),nodes=verifiedGraphNodes(snapshot);if(!nodes){verifiedGraphNodes(canonical);return false;}
  const entries=nodes.get(snapshot),keys=Object.keys(canonical);
  if(!entries)return verifiedValuesEqual(snapshot,canonical);if(entries.length!==keys.length*2)return false;
  for(let index=0;index<keys.length;index++)if(entries[index*2]!==keys[index]||!Object.is(entries[index*2+1],canonical[keys[index]]))return verifiedValuesEqual(snapshot,canonical);
  return true;
}
// Compares a private value whose graph was just walked with a current value,
// which is walked fresh here.
function verifiedValueMatchesNodes(before,beforeNodes,after){return verifiedNodeValuesEqual(before,after,beforeNodes,verifiedGraphNodes(after));}
function captureRootDigestPrimitives(){
  if(globalThis.closedLoopHash!==hash||!verifiedGraphNodes(HISTORY_ACTIVATION_FIELDS))return null;
  const encoderDescriptor=Object.getOwnPropertyDescriptor(globalThis,'TextEncoder'),encoder=encoderDescriptor?.value,encoderPrototype=encoder?.prototype,encodeDescriptor=encoderPrototype&&Object.getOwnPropertyDescriptor(encoderPrototype,'encode');
  if(typeof encoder!=='function'||typeof encodeDescriptor?.value!=='function')return null;
  const functions=[hash.canonicalChunks,hash.createSha256,hash.compareUnicodeScalarSequence,encoder,encodeDescriptor.value];
  if(functions.some(value=>typeof value!=='function'))return null;
  const targets=[...functions,HISTORY_ACTIVATION_FIELDS,encoderPrototype];
  // canonicalChunks dispatches through its generator's prototype chain.
  let prototype=Object.getPrototypeOf(hash.canonicalChunks(null));
  while(prototype&&prototype!==Object.prototype){targets.push(prototype);prototype=Object.getPrototypeOf(prototype);}
  const records=[];
  for(const target of new Set(targets)){
    const descriptors=Reflect.ownKeys(target).map(key=>[key,Object.getOwnPropertyDescriptor(target,key)]);
    // Exported primitive metadata with accessors or additional object graphs is
    // unsupported. Native generator metadata and TextEncoder.encoding accessors
    // are descriptor-bound but never consumed by canonical digest encoding.
    if(descriptors.some(([key,entry])=>!Object.hasOwn(entry,'value')&&(functions.includes(target)||target===HISTORY_ACTIVATION_FIELDS||(target===encoderPrototype?key!=='encoding':key!=='constructor'&&key!==Symbol.toStringTag))))return null;
    records.push({target,prototype:Object.getPrototypeOf(target),descriptors,fields:capturedDescriptorFields(descriptors)});
  }
  return {hash,functions,records,encoderDescriptor,encoderFields:Reflect.ownKeys(encoderDescriptor),activation:[...HISTORY_ACTIVATION_FIELDS]};
}
const initialRootDigestPrimitives=captureRootDigestPrimitives();
// A null-root digest scope held for this realm: canonicalDigestScopeMatches(it,
// null) re-checks the hash.js digest-scope native baseline in the calling turn,
// and packageDigestNativesUnchanged pairs it with the initial digest primitives.
// A null-root scope holds no graph; created once. The parts-digest memo and the
// proof mints confirm this exact coverage around each digest they store.
const nullRootDigestScope=hash.createCanonicalDigestScope(null);
function rootDigestPrimitivesUnchanged(proof){
  const encoderDescriptor=Object.getOwnPropertyDescriptor(globalThis,'TextEncoder');
  if(!proof||!encoderDescriptor||!capturedDescriptorMatches(proof.encoderDescriptor,proof.encoderFields,encoderDescriptor)||proof.hash!==hash||globalThis.closedLoopHash!==hash||proof.functions.some((fn,index)=>fn!==[hash.canonicalChunks,hash.createSha256,hash.compareUnicodeScalarSequence,encoderDescriptor.value,Object.getOwnPropertyDescriptor(encoderDescriptor.value?.prototype||{},'encode')?.value][index])||!verifiedValuesEqual(proof.activation,HISTORY_ACTIVATION_FIELDS))return false;
  for(const {target,prototype,descriptors,fields} of proof.records){
    const keys=Reflect.ownKeys(target);if(Object.getPrototypeOf(target)!==prototype||keys.length!==descriptors.length)return false;
    for(let index=0;index<keys.length;index++){
      const [key,before]=descriptors[index],after=Object.getOwnPropertyDescriptor(target,key);
      if(keys[index]!==key||!after||!capturedDescriptorMatches(before,fields[index],after))return false;
    }
  }
  return true;
}
// Static validity is a function of a root value, the validator definitions and
// the digest primitives; derived validity also reads the clock. A certificate
// records a fingerprint of every object and function reachable from the
// validator globals (including the test runtime, this store's export and Date)
// taken in the same synchronous turn as its validation: own property
// descriptors, prototypes, and Map and Set entries (read with the methods
// captured here, never through iterators). A replaced global, a changed
// definition or registry entry, a changed primitive or a replaced native
// reflection function returns that root to full validation before any write.
const ROOT_VALIDATOR_EXPORTS=Object.freeze(['closedLoopWorkflowEngine','closedLoopWorkflowSchema','closedLoopResponseIngestion','closedLoopPromptEngine','closedLoopHash','closedLoopCore','closedLoopTestRuntime','closedLoopProjectStore','Date']);
// Natives the validators may call that the digest-scope guard does not pin;
// each is recorded present or absent, and walked when present.
const ROOT_VALIDATOR_NATIVE_GLOBALS=Object.freeze(['BigInt','Symbol','Error','TypeError','RangeError','SyntaxError','ReferenceError','EvalError','URIError','AggregateError','Promise','Intl','parseInt','parseFloat','isNaN','isFinite','encodeURIComponent','decodeURIComponent','encodeURI','decodeURI','Int8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','TextDecoder','URL','URLSearchParams','crypto']);
// Iterator dispatch the validators use is not pinned by the digest-scope guard.
const rootValidatorIterators=[Object.getPrototypeOf(new Map().entries()),Object.getPrototypeOf(new Set().values()),Object.getPrototypeOf([][Symbol.iterator]()),Object.getPrototypeOf(''[Symbol.iterator]()),Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()))];
const rootValidatorIntrinsics=[Object.prototype,Array.prototype,Function.prototype],rootValidatorMapPrototype=Map.prototype,rootValidatorSetPrototype=Set.prototype,rootValidatorMapForEach=Map.prototype.forEach,rootValidatorSetForEach=Set.prototype.forEach;
const rootValidatorToString=Object.prototype.toString,rootValidatorRegExpSource=Object.getOwnPropertyDescriptor(RegExp.prototype,'source').get,rootValidatorRegExpFlags=Object.getOwnPropertyDescriptor(RegExp.prototype,'flags').get,rootValidatorDateTime=Date.prototype.getTime;
// Internal slots no property descriptor shows: RegExp patterns and Date values
// are recorded; binary views and weak collections, whose contents validators
// could read but a walk cannot, stop the carry. A Promise's settlement is never
// observable synchronously, so it is recorded by identity only.
function rootValidatorInternalState(node){
  if(typeof node!=='object')return null;
  const tag=Reflect.apply(rootValidatorToString,node,[]);
  if(tag==='[object RegExp]'){try{return ['RegExp',Reflect.apply(rootValidatorRegExpSource,node,[]),Reflect.apply(rootValidatorRegExpFlags,node,[])];}catch{return null;}}
  if(tag==='[object Date]'){try{return ['Date',Reflect.apply(rootValidatorDateTime,node,[])];}catch{return null;}}
  if(ArrayBuffer.isView(node)||['[object ArrayBuffer]','[object SharedArrayBuffer]','[object WeakMap]','[object WeakSet]','[object WeakRef]'].includes(tag))throw new TypeError('Validator state with unreadable internal slots.');
  return null;
}
function rootValidatorCollectionEntries(node,prototype){
  for(let current=prototype;current;current=Object.getPrototypeOf(current)){
    if(current===rootValidatorMapPrototype){const entries=[];Reflect.apply(rootValidatorMapForEach,node,[(value,key)=>{entries.push(key,value);}]);return entries;}
    if(current===rootValidatorSetPrototype){const entries=[];Reflect.apply(rootValidatorSetForEach,node,[value=>{entries.push(value);}]);return entries;}
  }
  return null;
}
// One deterministic depth-first walk; an unchanged graph yields the identical
// record sequence, so the first changed node is met at the same position. A
// node captured as deeply frozen (frozen, not a Map or Set, and every reachable
// object below it deeply frozen) can never change, so later walks record only
// its identity and do not descend into it.
function rootValidatorGraph(deepFrozen=null,children=null){
  const roots=ROOT_VALIDATOR_EXPORTS.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
  if(roots.some(descriptor=>!descriptor||!Object.hasOwn(descriptor,'value')||!descriptor.value||typeof descriptor.value!=='object'&&typeof descriptor.value!=='function'))return null;
  const natives=ROOT_VALIDATOR_NATIVE_GLOBALS.map(name=>Object.getOwnPropertyDescriptor(globalThis,name)||null);
  const records=[{natives}],seen=new Set(rootValidatorIntrinsics),pending=[...roots.map(descriptor=>descriptor.value),...natives.flatMap(descriptor=>descriptor?Object.hasOwn(descriptor,'value')?[descriptor.value]:[descriptor.get,descriptor.set]:[]),...rootValidatorIterators].reverse();
  while(pending.length){
    const node=pending.pop();
    if(!node||typeof node!=='object'&&typeof node!=='function'||seen.has(node))continue;
    seen.add(node);
    if(deepFrozen?.has(node)){records.push({node,deep:true});continue;}
    const frozen=Object.isFrozen(node),prototype=Object.getPrototypeOf(node),descriptors=Reflect.ownKeys(node).map(key=>[key,Object.getOwnPropertyDescriptor(node,key)]);
    // Freezing never fixes collection contents; record them for every Map/Set.
    const entries=rootValidatorCollectionEntries(node,prototype),internal=rootValidatorInternalState(node);
    records.push({node,deep:false,frozen,prototype,descriptors:frozen?null:descriptors,entries,internal});
    const next=[prototype];
    for(const [,descriptor] of descriptors){if(Object.hasOwn(descriptor,'value'))next.push(descriptor.value);else next.push(descriptor.get,descriptor.set);}
    if(entries)next.push(...entries);
    children?.set(node,next.filter(value=>value&&(typeof value==='object'||typeof value==='function')&&!rootValidatorIntrinsics.includes(value)));
    for(let index=next.length-1;index>=0;index--)pending.push(next[index]);
  }
  return records;
}
// The greatest set of frozen nodes whose reachable objects are all in the set.
function deeplyFrozenValidatorNodes(records,children){
  const deep=new Set(records.filter(record=>record.node&&record.frozen&&!record.entries&&!record.internal).map(record=>record.node));
  for(let changed=true;changed;){changed=false;for(const node of deep)if(children.get(node).some(child=>!deep.has(child))){deep.delete(node);changed=true;}}
  return deep;
}
let lastRootValidators=null;
function captureRootValidators(primitive){
  try{
    if(!primitive||!rootDigestPrimitivesUnchanged(primitive))return null;
    // An unchanged earlier capture describes exactly the current validators.
    if(lastRootValidators?.primitive===primitive&&rootValidatorsUnchanged(lastRootValidators))return lastRootValidators;
    // The null-root digest scope pins the native reflection functions the walk uses.
    const scope=hash.createCanonicalDigestScope(null);if(!scope)return null;
    const children=new Map(),full=rootValidatorGraph(null,children);if(!full)return null;
    const deepFrozen=deeplyFrozenValidatorNodes(full,children),graph=rootValidatorGraph(deepFrozen);if(!graph)return null;
    // Each captured descriptor's field names, read once (capturedDescriptorMatches).
    const fields=graph.map((record,index)=>index?record.descriptors&&capturedDescriptorFields(record.descriptors):record.natives.map(descriptor=>descriptor&&Reflect.ownKeys(descriptor)));
    const validators={primitive,scope,deepFrozen,graph,fields,structuredClone:globalThis.structuredClone};
    if(!rootValidatorsUnchanged(validators))return null;
    lastRootValidators=validators;return validators;
  }catch{return null;}
}
function rootValidatorsUnchanged(validators){
  try{
    if(!validators||!rootDigestPrimitivesUnchanged(validators.primitive)||globalThis.structuredClone!==validators.structuredClone||!hash.canonicalDigestScopeMatches(validators.scope,null))return false;
    // Building the current graph reads @@toStringTag on every non-frozen node
    // (rootValidatorInternalState), which runs any getter a node or its
    // prototype carries. Such a getter is itself part of the captured graph, so
    // it runs on every walk; if it changed a digest primitive or a digest-scope
    // native and left it changed, a value a using site computes right after this
    // walk would run under the change. The primitives, structuredClone and the
    // baseline are therefore confirmed again after the walk, before the verdict:
    // a change the walk left standing returns false, so the using site digests
    // cold instead of reusing the proof under it.
    const before=validators.graph,fields=validators.fields,after=rootValidatorGraph(validators.deepFrozen);
    if(!after||after.length!==before.length)return false;
    // Each optional native is still absent, or present with the same descriptor.
    const nativesBefore=before[0].natives,nativesAfter=after[0].natives;
    for(let index=0;index<nativesBefore.length;index++){const left=nativesBefore[index],right=nativesAfter[index];if(!left!==!right)return false;if(left&&!capturedDescriptorMatches(left,fields[0][index],right))return false;}
    for(let index=1;index<before.length;index++){
      const left=before[index],right=after[index];
      if(left.node!==right.node||left.deep!==right.deep)return false;
      if(left.deep)continue;
      if(left.frozen!==right.frozen||left.prototype!==right.prototype)return false;
      if(left.entries||right.entries){if(!left.entries||!right.entries||left.entries.length!==right.entries.length||left.entries.some((value,position)=>!Object.is(value,right.entries[position])))return false;}
      if(left.internal||right.internal){if(!left.internal||!right.internal||left.internal.length!==right.internal.length||left.internal.some((value,position)=>!Object.is(value,right.internal[position])))return false;}
      if(left.frozen)continue;
      if(left.descriptors.length!==right.descriptors.length)return false;
      for(let position=0;position<left.descriptors.length;position++){
        const [key,descriptor]=left.descriptors[position],[otherKey,other]=right.descriptors[position];
        if(key!==otherKey||!capturedDescriptorMatches(descriptor,fields[index][position],other))return false;
      }
    }
    // The walk's own code did not change a digest primitive or a digest-scope
    // native and leave it changed.
    if(!rootDigestPrimitivesUnchanged(validators.primitive)||globalThis.structuredClone!==validators.structuredClone||!hash.canonicalDigestScopeMatches(validators.scope,null))return false;
    return true;
  }catch{return false;}
}
function usableRootContinuation(proof,read,descriptor){
  // The module-private snapshot is walked fresh once for both comparisons, in
  // their original order; no replaceable code can reach it between them.
  let snapshotNodes=null;
  return rootCertificates.has(proof)&&rootDigestPrimitivesUnchanged(proof.primitive)&&historyDescriptorMatches(proof.descriptor,descriptor)&&proof.projectSha256===read.digest&&proof.workSha256===descriptor.workSha256&&read?.kind===VERIFIED_PROJECT_INTEGRITY&&verifiedValueMatchesNodes(proof.snapshot,snapshotNodes=verifiedGraphNodes(proof.snapshot),proof.project)&&verifiedValueMatchesNodes(proof.snapshot,snapshotNodes,canonicalProject(read.project));
}
// External Blob work resumes in a live IndexedDB request event. A request-only
// pump does not make an arbitrary promise continuation transaction-active.
function checkpointTransactionOwner(tx,jobId,operationProgress=null){
  const meta=tx.objectStore(META),gates=new Set(),ready=[];
  let phase='VERIFYING',settled=false,primary,outcome,timer=null,byteLease=null,abortRequested=false,resolveCompletion,rejectCompletion;
  const completion=new Promise((resolve,reject)=>{resolveCompletion=resolve;rejectCompletion=reject;});completion.catch(()=>{});
  const closedError=()=>primary===undefined?storageError('Checkpoint transaction is closed.','HISTORY_TRANSACTION_INACTIVE'):primary.error;
  const closeGates=error=>{for(const gate of gates)gate.reject(error);gates.clear();ready.length=0;if(byteLease)byteLease.open=false;byteLease=null;};
  const clearDeadline=()=>{if(timer!==null)clearTimeout(timer);timer=null;};
  const settle=(ok,value,nativeTerminal=true,uncertainOutcome=false)=>{if(settled)return;settled=true;outcome={uncertain:uncertainOutcome,value};phase=nativeTerminal?'TERMINAL':'UNCONFIRMED';clearDeadline();closeGates(ok?storageError('Checkpoint transaction completed before verification.','HISTORY_TRANSACTION_INACTIVE'):value);ok?resolveCompletion(value):rejectCompletion(value);};
  const uncertain=message=>{const error=Object.assign(storageError(message,'STORAGE_OUTCOME_UNCONFIRMED'),{existingProjectsUnchanged:false});if(primary!==undefined)error.cause=primary.error;return error;};
  const requestAbort=()=>{if(abortRequested)return;abortRequested=true;try{tx.abort();}catch{/* Only a native terminal event or receipt read can confirm the outcome. */}};
  const armTerminal=()=>{clearDeadline();timer=setTimeout(()=>{if(settled)return;const error=uncertain('Checkpoint transaction did not report its terminal outcome. Reload and verify the saved project before retrying.');storageDeadlineTransactions.set(error,tx);requestAbort();settle(false,error,false,true);},STORAGE_IO_TIMEOUT_MS);};
  const abort=error=>{
    if(primary===undefined)primary={error};
    if(settled)return primary.error;
    if(phase!=='ABORTING'){phase='ABORTING';clearDeadline();closeGates(primary.error);requestAbort();if(!settled)armTerminal();}
    return primary.error;
  };
  const armVerification=()=>{clearDeadline();timer=setTimeout(()=>{if(phase!=='VERIFYING'||settled)return;const error=Object.assign(storageError('Checkpoint dependency verification stopped making progress.','HISTORY_TRANSACTION_TIMEOUT'),{existingProjectsUnchanged:false});storageDeadlineTransactions.set(error,tx);abort(error);},STORAGE_CHECKPOINT_TIMEOUT_MS);};
  const progress=()=>{if(phase!=='VERIFYING'||settled)throw closedError();armVerification();operationProgress?.advance();};
  tx.oncomplete=()=>{if(settled)return;if(phase==='FINISHING'&&primary===undefined)settle(true);else settle(false,uncertain('Checkpoint transaction completed without its confirmed publication boundary. Reload and verify the saved project before retrying.'),true,true);};
  tx.onerror=()=>{};
  tx.onabort=()=>{if(settled)return;settle(false,primary===undefined?(tx.error||storageError('Checkpoint transaction aborted.','HISTORY_TRANSACTION_ABORTED')):primary.error);};
  const external=promise=>{
    // Observe even a callback whose result arrives after ownership has closed.
    const observed=Promise.resolve(promise);observed.catch(()=>{});
    return new Promise((resolve,reject)=>{
      if(phase!=='VERIFYING'||settled){reject(closedError());return;}
      const gate={resolve,reject};gates.add(gate);
      observed.then(value=>{if(gates.has(gate))ready.push(()=>{if(!gates.has(gate))return;gates.delete(gate);try{progress();resolve(value);}catch(error){reject(error);abort(error);}});},error=>{if(gates.has(gate))ready.push(()=>{if(!gates.has(gate))return;gates.delete(gate);reject(error);});});
    });
  };
  const hashBytes=async blob=>{
    if(phase!=='VERIFYING'||settled)throw closedError();
    if(!(blob instanceof Blob)||byteLease)throw storageError('Checkpoint byte progress requires one owned Blob.','HISTORY_PROGRESS_INVALID');
    const lease={size:blob.size,offset:0,open:true};byteLease=lease;
    try{return await external(hash.sha256Bytes(blob,{onProgress(completed,total){
      if(phase!=='VERIFYING'||settled||!lease.open||byteLease!==lease)throw closedError();
      if(total!==lease.size||!Number.isSafeInteger(completed)||completed<=lease.offset||completed>lease.size||completed-lease.offset>65536)throw storageError('Checkpoint byte progress did not advance through its owned Blob.','HISTORY_PROGRESS_INVALID');
      lease.offset=completed;progress();
    }}));}finally{lease.open=false;if(byteLease===lease)byteLease=null;}
  };
  const pump=()=>{
    if(phase!=='VERIFYING'||settled)return;
    let pending;try{pending=meta.count(historyKey(jobId));}catch(error){abort(error);return;}
    pending.onsuccess=()=>{if(phase!=='VERIFYING'||settled)return;const callbacks=ready.splice(0);for(const callback of callbacks)callback();if(phase==='VERIFYING'&&!settled)pump();};
    pending.onerror=event=>{event.preventDefault();abort(pending.error||storageError('Checkpoint verification request failed.','HISTORY_TRANSACTION_FAILED'));};
  };
  armVerification();pump();
  return Object.freeze({external,hashBytes,completion,abort,selectedFailure(){return outcome?.uncertain?outcome.value:primary===undefined?outcome?.value:primary.error;},finish(){if(phase!=='VERIFYING'||settled)throw closedError();if(gates.size||byteLease)throw storageError('Checkpoint publication still has pending verification.','HISTORY_TRANSACTION_INACTIVE');phase='FINISHING';clearDeadline();armTerminal();}});
}
async function commitRootCheckpoint(jobId,project,verifiedRead,prepared,operationId,checkpointId,checkpointProgress=null){
  const root=prepared.retainedRoot,primitive=root.primitive,rootValueCapture=copyCheckpointValueSnapshot(root.snapshot);let stateCapture=null;
  const pairInputs=captureHistoryProofInputs();
  try{
  const rootDescriptorSnapshot=copyVerifiedTree(root.descriptor),rootDigests={projectSha256:root.projectSha256,workSha256:root.workSha256},rootBodySnapshot=copyVerifiedTree({...root.body,project:undefined,artifacts:root.body.artifacts.map(historyDescriptor)});
  stateCapture=copyCheckpointValueSnapshot(prepared.state);
  const snapshotSources=prepared.snapshots.map(snapshot=>({blob:snapshot.blob,descriptor:copyVerifiedTree((({blob,...descriptor})=>descriptor)(snapshot))}));
  const newFileSources=prepared.newFiles.map(file=>({sha256:file.sha256,blob:file.blob,byteSize:file.blob?.size}));
  const gateUnchanged=()=>root.primitive===primitive&&rootDigestPrimitivesUnchanged(primitive)&&verifiedRead.project===project&&project.projectSha256===verifiedRead.digest&&verifiedRead.digest===root.projectSha256&&verifiedValuesEqual(rootDigests,{projectSha256:root.projectSha256,workSha256:root.workSha256})&&verifiedValuesEqual(rootDescriptorSnapshot,root.descriptor)&&unchangedCheckpointValueSnapshot(rootValueCapture,root.project)&&unchangedCheckpointValueSnapshot(rootValueCapture,canonicalProject(project))&&unchangedCheckpointValueSnapshot(stateCapture,prepared.state)&&verifiedValuesEqual(rootBodySnapshot,{...root.body,project:undefined,artifacts:root.body.artifacts.map(historyDescriptor)})&&snapshotSources.length===prepared.snapshots.length&&!snapshotSources.some((source,index)=>source.blob!==prepared.snapshots[index]?.blob||!verifiedValuesEqual(source.descriptor,(({blob,...descriptor})=>descriptor)(prepared.snapshots[index])))&&newFileSources.length===prepared.newFiles.length&&!newFileSources.some((source,index)=>source.blob!==prepared.newFiles[index]?.blob||source.sha256!==prepared.newFiles[index]?.sha256||source.byteSize!==prepared.newFiles[index]?.blob?.size);
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite'),owner=checkpointTransactionOwner(tx,jobId,checkpointProgress),meta=tx.objectStore(META);
  try{
    const row=await projectRowWithOperations(tx,jobId,verifiedRead),historyRow=await transactionHistoryForPublication(tx,jobId,prepared.state),current=historyRow?.value;
    if(row?.projectSha256!==project.projectSha256)throw storageError('Project changed after checkpoint preparation.','STALE_PROJECT_REVISION');
    if(Number(current?.generation||0)!==prepared.expectedGeneration||!verifiedValuesEqual(current,root.baseState))throw storageError('Project History changed in another tab.','STALE_HISTORY_REVISION');
    validateRecoveryManifest(current);
    const storedRoot=(await request(meta.get(snapshotKey(jobId,root.descriptor.id))))?.value;
    if(nonactivatableHistoryEntry(current,root.descriptor.id)||!verifiedValuesEqual((({blob,...descriptor})=>descriptor)(storedRoot||{}),root.descriptor)||!(storedRoot?.blob instanceof Blob)||storedRoot.blob.size!==root.descriptor.byteSize||await owner.hashBytes(storedRoot.blob)!==root.descriptor.sha256)throw storageError('The retained root changed before checkpoint commit.','HISTORY_SNAPSHOT_INTEGRITY_FAILED');
    const bytes=new Map();
    const byteObservations=new WeakMap();
    async function retainedBytes(sha256,byteSize){
      const found=bytes.get(sha256);if(found){if(found.blob.size!==byteSize)throw storageError('Retained content sizes conflict.','HISTORY_VERSION_MISMATCH');return found;}
      const body=(await request(meta.get(historyFileKey(jobId,sha256))))?.value;
      const bytePrimitive=checkpointBytePrimitives(body?.blob);
      if(body?.sha256!==sha256||!(body.blob instanceof Blob)||body.blob.size!==byteSize||await owner.hashBytes(body.blob)!==sha256)throw storageError('Retained bytes changed before checkpoint commit.','HISTORY_FILE_INTEGRITY_FAILED');
      if(checkpointBytePrimitivesMatch(bytePrimitive)){const observation={blob:body.blob,byteSize,sha256,primitive:bytePrimitive};checkpointByteObservations.add(observation);byteObservations.set(body.blob,observation);}
      bytes.set(sha256,body);return body;
    }
    if(root.descriptor.projectParts){assertHistoryProjectParts(root.descriptor.projectParts);for(const part of historyPartFiles(root.descriptor.projectParts)){if(current.files[part.sha256]?.byteSize!==part.byteSize)throw storageError('A retained project part is unavailable.','HISTORY_VERSION_MISMATCH');await retainedBytes(part.sha256,part.byteSize);}}
    const rootArtifacts=[];
    for(const descriptor of root.body.artifacts){const body=await retainedBytes(descriptor.sha256,descriptor.byteSize);rootArtifacts.push({...historyDescriptor(descriptor),blob:body.blob});}
    const currentRows=await request(tx.objectStore(ARTIFACTS).index('jobId').getAll(String(jobId))),files=await hydrateArtifactRows(tx,currentRows,{backingBodies:{jobId:String(jobId),rows:bytes}});
    if(!verifiedValuesEqual(files.map(historyDescriptor),root.files))throw storageError('Artifact relationships changed before checkpoint commit.','HISTORY_FILE_INTEGRITY_FAILED');
    for(const file of files)if(!(file.blob instanceof Blob)||file.blob.size!==file.byteSize||(consumeCheckpointByteObservation(file,byteObservations.get(file.blob))||await owner.hashBytes(file.blob))!==file.sha256)throw storageError('Artifact bytes changed before checkpoint commit.','HISTORY_FILE_INTEGRITY_FAILED');
    await owner.external(hydrateLegacyRunPromptContexts(root.project,rootArtifacts));
    await owner.external(verifyOriginalSourceBindings(root.project,rootArtifacts));
    await owner.external(verifyOriginalSourceBindings(project,files));
    for(const snapshot of prepared.snapshots)if(await request(meta.get(snapshotKey(jobId,snapshot.id))))throw storageError('A retained version cannot be overwritten.','IMMUTABLE_HISTORY_CONFLICT');
    for(const file of newFileSources)if(!(file.blob instanceof Blob)||prepared.state.files[file.sha256]?.byteSize!==file.byteSize||await owner.hashBytes(file.blob)!==file.sha256)throw storageError('New retained bytes changed before checkpoint commit.','HISTORY_FILE_INTEGRITY_FAILED');
    const checkpointViews=[];
    for(const snapshot of prepared.snapshots){const {payload}=await owner.external(readPackageJson(snapshot.blob,{spoolArtifacts:false}));checkpointViews.push(payload.view);}
    const catalog=clone((await readHistoryCatalog(meta,jobId))?.value||{});
    // Final synchronous gate: no await can intervene between these decisions
    // and every dependent write. Validation is carried only below, for this
    // gated root, under its unchanged recorded validators.
    if(!gateUnchanged())throw storageError('Checkpoint values or digest primitives changed during verification.','HISTORY_VERSION_MISMATCH');
    validateRecoveryManifest(prepared.state);
    // The certificate carries this root's validation only while the validators
    // it ran under are unchanged; the final gate above proved the root value,
    // bytes and primitives unchanged. Otherwise validate NOW: no await or
    // cross-save static outcome intervenes before compatibility. Derived
    // validation is carried only when it ran under this root's own verified
    // artifacts (a cold decode or an earlier checkpoint commit); a write-minted
    // root carries its static validation and is derived-validated here once.
    // A carried derivation must have passed strictly and never runs backwards in time.
    // A write-minted root carries its write's strict derivation once, when every
    // custody answer it read is reproduced here by this root's byte-verified
    // artifacts under the current projection definition; the validator and
    // clock guards below then apply to the write's derivation time.
    const writeDerivation=writeDerivations.get(root);writeDerivations.delete(root);
    // The custody both derivation checks below read: the overlay of every root
    // artifact, or, when the root's receipt was derived under the application's
    // observation of the value, that overlay restricted to this commit's own
    // observation of the equal value (recoveryDerivationCustody).
    const observedCustody=recoveryDerivationCustody(root.project,project,rootArtifacts);
    if(writeDerivation&&!root.derivedVerified&&writeDerivation.validators===root.validators&&root.project?.projectData?.applicationProjection?.receipt?.derivationId===globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id&&writeDerivationReproduced(writeDerivation,rootArtifacts)){root.derivedVerified=true;root.derivedAt=writeDerivation.at;}
    const carriedValidators=root.validators&&rootValidatorsUnchanged(root.validators)?root.validators:null,validators=carriedValidators||captureRootValidators(primitive),carriedDerived=Boolean(carriedValidators&&root.derivedVerified&&Date.now()>=root.derivedAt);
    let staticVerified=Boolean(carriedValidators),derivedStrict=carriedDerived;
    if(!carriedValidators){
      recoveryBodyStaticIntegrity.delete(root.project);
      try{assertProjectIntegrity(root.project,{verifyDerived:false});recoveryBodyStaticIntegrity.set(root.project,verifiedProjectIntegrity(root.project,root.projectSha256));staticVerified=true;}catch(error){if(!legacyJobPointerProjection(root.project,{verifyDerived:false}))throw error;}
    }else if(!carriedDerived)recoveryBodyStaticIntegrity.set(root.project,{kind:VERIFIED_PROJECT_INTEGRITY,project:root.project,digest:root.projectSha256,snapshot:root.snapshot});
    // Under the observation a derivation counts only when it passes strictly;
    // every other outcome takes the overlay path, whose tolerances and
    // refusals are exactly as before, from the same static receipt.
    if(!carriedDerived){strictlyCompatibleRoots.delete(root.project);
      if(observedCustody){const staticReceipt=recoveryBodyStaticIntegrity.get(root.project);try{observedCustody(()=>assertRecoveryCompatibility(root.project));}catch{/* The overlay path below decides. */}if(!strictlyCompatibleRoots.has(root.project)&&staticReceipt)recoveryBodyStaticIntegrity.set(root.project,staticReceipt);}
      if(!strictlyCompatibleRoots.has(root.project))withVerifiedRecoveryCustody(rootArtifacts,()=>assertRecoveryCompatibility(root.project));derivedStrict=strictlyCompatibleRoots.delete(root.project);}
    root.validators=staticVerified&&validators&&(carriedDerived||rootValidatorsUnchanged(validators))?validators:null;root.derivedVerified=Boolean(root.validators&&derivedStrict);if(root.derivedVerified&&!carriedDerived)root.derivedAt=Date.now();
    assertPackageArtifactCustody(root.project,rootArtifacts);assertPackageArtifactCustody(project,files);
    assertRecoveryViewFiles(jobId,root.body.view,rootArtifacts);
    for(const view of checkpointViews){assertRecoveryViewFiles(jobId,view,files);if(view?.pendingMutation&&view.pendingMutation.baseProjectSha256!==root.projectSha256)throw storageError('Saved draft correction belongs to another version.','HISTORY_VERSION_MISMATCH');}
    for(const snapshot of prepared.snapshots){if(snapshot.projectSha256!==root.projectSha256||snapshot.workSha256!==root.workSha256||snapshot.projectReference?.checkpointId!==root.descriptor.id||snapshot.projectReference?.snapshotSha256!==root.descriptor.sha256)throw storageError('The checkpoint does not reference its exact verified root.','HISTORY_VERSION_MISMATCH');}
    // Validators can be replaced in a diagnostic realm; do not publish their
    // synchronous mutation of an owned candidate or primitive interface.
    if(!gateUnchanged())throw storageError('Checkpoint validation changed its source or write inputs.','HISTORY_VERSION_MISMATCH');
    for(const file of prepared.newFiles)meta.put({key:historyFileKey(jobId,file.sha256),value:{sha256:file.sha256,blob:file.blob},updatedAt:now()});
    for(const snapshot of prepared.snapshots)meta.put({key:snapshotKey(jobId,snapshot.id),value:snapshot,updatedAt:now()});
    installHistoryState(meta,prepared,jobId,prepared.state,historyRow);
    installHistoryCatalog(meta,prepared,jobId,prepared.state,catalog);fault('during-history-write');recordWorkerCommit(tx,operationId,project,project.projectSha256,checkpointId);
    owner.finish();await owner.completion;
    rootCertificates.add(root);recentOperationalCommitRead=carryCapturedIntegrity({...verifiedRead,retainedRoot:root},verifiedRead);
    // The committed root's own artifact pair: its custody and source checks
    // passed above, and its derivation is the one this commit carries.
    if(pairInputs&&root.validators)mintHistoryPairProof(jobId,root.projectSha256,rootArtifacts,root.derivedVerified?{derived:'STRICT',derivedAt:root.derivedAt,validators:root.validators,inputs:pairInputs}:{derived:carriedDerived?'NOT_CHECKED':'NOT_STRICT',validators:root.validators,inputs:pairInputs});
    if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(jobId,prepared);
    return checkpointId;
  }catch(error){owner.abort(error);await owner.completion.catch(()=>{});throw owner.selectedFailure();}
  }finally{releaseCheckpointValueSnapshot(rootValueCapture);if(stateCapture)releaseCheckpointValueSnapshot(stateCapture);}
}

function historyRedoId(state){return (state.redo||[]).find(id=>!nonactivatableHistoryEntry(state,id))||null;}
function historyUndoId(state){
  const byId=new Map(state.entries.map(entry=>[entry.id,entry])),active=byId.get(state.activeId);
  if(!active)return null;
  const same=active.workSha256||active.projectSha256;
  let prior=byId.get(active.parentId),remaining=byId.size;
  while(prior&&(nonactivatableHistoryEntry(state,prior.id)||(prior.workSha256||prior.projectSha256)===same)){
    if(!remaining--)throw storageError('Recovery history contains a cycle.','HISTORY_VERSION_MISMATCH');
    prior=byId.get(prior.parentId);
  }
  return prior?.id||null;
}
function assertRecoveryViewFiles(jobId,view,artifacts){
 const byId=new Map(artifacts.map(row=>[row.artifactId,row]));
 for(const selection of Object.values(view?.fileSelections||{})){
  if(selection.jobId!==String(jobId)||!globalThis.closedLoopWorkflowSchema.STAGE_CONTRACTS[selection.stage]||!Array.isArray(selection.files))throw storageError('Saved file selections belong to an incompatible project view.','HISTORY_VERSION_MISMATCH');
  for(const file of selection.files){const row=byId.get(file.artifactId);if(!row||row.lineage?.role!=='FILE_SELECTION_RECOVERY'||row.lineage?.selectionKind!==selection.kind||Number(row.lineage?.stage)!==Number(selection.stage)||row.filename!==file.filename||row.mediaType!==file.mediaType||row.byteSize!==file.byteSize||row.sha256!==file.sha256)throw storageError('A saved file selection is missing or incompatible.','HISTORY_FILE_INTEGRITY_FAILED');}
 }
}
async function readHistoryView(jobId,checkpointId=null,{originalCheckpoint=false}={}){const state=await readHistoryForMutation(jobId,{digests:[],sessionId:null,checkpointId,includeView:!originalCheckpoint}),id=checkpointId||state?.activeId;if(!id)return null;const saved=await readRetainedCheckpoint(jobId,id,state);return clone(!originalCheckpoint&&id===state.activeId&&state.activeViewOverride?state.activeViewOverride:saved.view);}
function assertHistoryProjectParts(parts){
  if(parts?.schema===HISTORY_PROJECT_PARTS_SEGMENTED)return assertSegmentedHistoryProjectParts(parts);
  const seen=new Set();
  if(parts?.schema!==HISTORY_PROJECT_PARTS||Object.keys(parts).some(key=>!['schema','entries'].includes(key))||!Array.isArray(parts.entries)||!parts.entries.length)throw storageError('Saved project content references are unsupported.','HISTORY_VERSION_MISMATCH');
  for(const part of parts.entries){
    if(!part||Object.keys(part).some(key=>!['path','sha256','byteSize'].includes(key))||!Array.isArray(part.path)||!part.path.length||part.path.some(key=>typeof key!=='string'&&(!Number.isSafeInteger(key)||key<0))||!/^[a-f0-9]{64}$/.test(part.sha256||'')||!Number.isSafeInteger(part.byteSize)||part.byteSize<=0)throw storageError('Saved project content identity is invalid.','HISTORY_VERSION_MISMATCH');
    const path=JSON.stringify(part.path);if(seen.has(path))throw storageError('Saved project content has duplicate destinations.','HISTORY_VERSION_MISMATCH');seen.add(path);
  }
}
// A /2 list: /1 value entries {path,sha256,byteSize} and segments entries
// {path,sha256,byteSize,segments:[{sha256,byteSize,count}]}, at least one of
// them, with at most HISTORY_SEGMENTS_MAX segments each and byteSize equal to
// its segments' bytes joined as one array. A segments entry never lies under
// another entry, and a value entry that descends into a segmented array
// follows that array's entry.
function assertSegmentedHistoryProjectParts(parts){
  if(Object.keys(parts).some(key=>!['schema','entries'].includes(key))||!Array.isArray(parts.entries)||!parts.entries.length)throw storageError('Saved project content references are unsupported.','HISTORY_VERSION_MISMATCH');
  const invalid=()=>storageError('Saved project content identity is invalid.','HISTORY_VERSION_MISMATCH'),digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),size=value=>Number.isSafeInteger(value)&&value>0;
  const destinations=new Map(),segmented=new Map();
  parts.entries.forEach((part,index)=>{
    const segments=part&&typeof part==='object'&&Object.hasOwn(part,'segments');
    if(!part||typeof part!=='object'||Array.isArray(part)||Object.keys(part).some(key=>!(segments?['path','sha256','byteSize','segments']:['path','sha256','byteSize']).includes(key))||!Array.isArray(part.path)||!part.path.length||part.path.some(key=>typeof key!=='string'&&(!Number.isSafeInteger(key)||key<0))||!digest(part.sha256)||!size(part.byteSize))throw invalid();
    if(segments&&(!Array.isArray(part.segments)||!part.segments.length||part.segments.length>HISTORY_SEGMENTS_MAX||part.segments.some(segment=>!segment||typeof segment!=='object'||Array.isArray(segment)||Object.keys(segment).length!==3||Object.keys(segment).some(key=>!['sha256','byteSize','count'].includes(key))||!digest(segment.sha256)||!size(segment.byteSize)||!size(segment.count))))throw invalid();
    const path=JSON.stringify(part.path);if(destinations.has(path))throw storageError('Saved project content has duplicate destinations.','HISTORY_VERSION_MISMATCH');destinations.set(path,index);
    // The whole array's bytes are its segments' bytes, one bracket pair and
    // the separating commas: the declared sizes bound what a restore reads.
    if(segments&&part.segments.reduce((total,segment)=>total+segment.byteSize-1,1)!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');
    if(segments)segmented.set(path,index);
  });
  if(!segmented.size)throw invalid();
  parts.entries.forEach((part,index)=>{
    let prefix='';
    for(let depth=0;depth<part.path.length-1;depth++){
      prefix+=(depth?',':'')+JSON.stringify(part.path[depth]);const key='['+prefix+']';
      if(Object.hasOwn(part,'segments')?destinations.has(key):segmented.has(key)&&segmented.get(key)>index)throw invalid();
    }
  });
}
// The History state names a complete version's inline project parts by the
// canonical digest of that exact list. The immutable per-snapshot record keeps
// the complete descriptor and its parts; records, bodies and backups never
// change. A state entry carries projectParts (legacy inline), projectPartsSha256
// (state form) or neither; carrying both is never a state form (null).
// partsDigests: an import's proof operation's digests, used for the conflict
// check only under its own confirmation (historyConflictPartsDigest).
function historyStateForm(descriptor,partsDigests=null){
  if(!descriptor?.projectParts)return descriptor;
  if(Object.hasOwn(descriptor,'projectPartsSha256'))return null;
  const entry={};
  for(const key of Object.keys(descriptor))Object.defineProperty(entry,key==='projectParts'?'projectPartsSha256':key,{value:key==='projectParts'?(partsDigests?historyConflictPartsDigest(descriptor.projectParts,partsDigests):hash.sha256Value(descriptor.projectParts)):descriptor[key],enumerable:true,writable:true,configurable:true});
  return entry;
}
// An immutable snapshot record always keeps its complete descriptor. A record
// that names its parts by digest is never a stored record (null), so it can
// never compare equal to a state entry in state form.
function historyRecordForm(record){
  if(record&&typeof record==='object'&&Object.hasOwn(record,'projectPartsSha256'))return null;
  return historyStateForm(record);
}
function historyStateEntry(descriptor){
  const entry=historyStateForm(descriptor);
  if(!entry||Object.hasOwn(entry,'projectPartsSha256')&&!/^[a-f0-9]{64}$/.test(entry.projectPartsSha256))throw storageError('Saved project content references are unsupported.','HISTORY_VERSION_MISMATCH');
  return entry;
}
// A record-shaped descriptor (snapshot record, certificate) and a state entry
// of either form identify the same immutable version.
function historyDescriptorMatches(record,entry){
  if(!entry||typeof entry!=='object'||!Object.hasOwn(entry,'projectPartsSha256'))return verifiedValuesEqual(record,entry);
  if(!record?.projectParts||Object.hasOwn(record,'projectPartsSha256'))return false;
  return verifiedValuesEqual(historyStateForm(record),entry);
}
// A state-form entry is a complete version that names its parts by digest only.
function assertHistoryStateFormEntry(entry){
  if(Object.hasOwn(entry,'projectParts')||entry.projectReference||typeof entry.projectPartsSha256!=='string'||!/^[a-f0-9]{64}$/.test(entry.projectPartsSha256))throw storageError('Saved project content references are unsupported.','HISTORY_VERSION_MISMATCH');
}
// The History files one complete version's part list depends on, in restore
// order: each value entry's file and each segment of each segments entry. A
// segments entry's own sha256/byteSize, its whole array's canonical identity,
// is never a file here. Every part-custody site (manifest validation, the
// root checkpoint commit, the append's base root, the certified-root reread,
// retained-part checks, History proofs and backup export) reads this list
// and no other; a site that read each entry's sha256/byteSize instead would
// find no retained file for a segments entry and refuse.
function historyPartFiles(parts){
  const files=[];
  for(const part of parts.entries){
    if(Object.hasOwn(part,'segments'))for(const segment of part.segments)files.push({sha256:segment.sha256,byteSize:segment.byteSize});
    else files.push({sha256:part.sha256,byteSize:part.byteSize});
  }
  return files;
}
// Each part of one retained complete version is a retained History file of
// exactly its promised size.
function assertHistoryPartsRetained(state,parts){
  assertHistoryProjectParts(parts);
  if(historyPartFiles(parts).some(part=>state.files[part.sha256]?.byteSize!==part.byteSize))throw storageError('Recovery project contents are not retained in this complete history.','HISTORY_VERSION_MISMATCH');
}
// A state-form entry's parts are its stored record's complete list, bound by
// the entry's digest before use; each part is a retained file.
function assertHistoryRecordPartsRetained(state,entry,record){
  const parts=record&&typeof record==='object'&&!Object.hasOwn(record,'projectPartsSha256')?record.projectParts:null;
  if(!parts)throw storageError('Saved project contents do not match their checkpoint.','HISTORY_VERSION_MISMATCH');
  assertHistoryProjectParts(parts);
  if(hash.sha256Value(parts)!==entry.projectPartsSha256)throw storageError('Saved project contents do not match their checkpoint.','HISTORY_VERSION_MISMATCH');
  assertHistoryPartsRetained(state,parts);assertHistoryVersionProjectBytes(record);
}
// Convert inline entries to the state form once, at the first preparation of a
// write. A corrupted inline or state-form entry is refused, never converted or
// carried forward. Entries named by a compatibility observation stay inline:
// descriptorSha256 binds that shape.
// Version 4 fences older database writers. Existing state-form and inline
// entries remain readable. A pre-v4 build cannot open the upgraded database.
// Segmented roots (closed-loop-recovery-project-parts/2) are one-way in the
// same way: a build without /2 refuses every version written as /2 (reads,
// restore, checkpoints from it, export and import of a backup holding it) in
// assertHistoryProjectParts with 'Saved project content references are
// unsupported.' (HISTORY_VERSION_MISMATCH). /1 versions keep their bytes and
// stay readable there; nothing is rewritten or discarded, and this build
// reads both. A rollback past this build needs /2 roots re-encoded first.
function slimHistoryStateEntries(state){
  for(let index=0;index<state.entries.length;index++){
    const entry=state.entries[index];
    if(entry&&typeof entry==='object'&&Object.hasOwn(entry,'projectPartsSha256'))assertHistoryStateFormEntry(entry);
    if(!entry?.projectParts||nonactivatableHistoryEntry(state,entry.id))continue;
    assertHistoryProjectParts(entry.projectParts);
    if(entry.projectReference)throw storageError('Recovery project contents are not retained in this complete history.','HISTORY_VERSION_MISMATCH');
    assertHistoryPartsRetained(state,entry.projectParts);
    state.entries[index]=historyStateEntry(entry);
  }
}
async function encodeHistoryProject(project,retainValue){
  const entries=[],retainedStrings=new Map();
  // The cold canonical value digest's 16 KiB text batches over the same
  // chunks give the same SHA-256 input bytes. Null for any non-text chunk.
  function retainedChunksSha256(chunks){
    const digest=hash.createSha256();let text='';
    for(const chunk of chunks){if(typeof chunk!=='string')return null;if(text.length+chunk.length>16384){digest.updateText(text);text='';}text+=chunk;}
    if(text)digest.updateText(text);return digest.digest();
  }
  async function visit(value,path=[],arrayItem=false){
    // Stable records and large text are shared across complete versions. The
    // references are disjoint values, never patches against another version.
    // Use the existing recovery byte store and canonical JSON codec only.
    async function retain(){
      // Strings are immutable values. Within this one encoding pass an exact
      // repeated value shares its already encoded and retained byte identity.
      const prior=typeof value==='string'?retainedStrings.get(value):null;
      if(prior){entries.push({path,...prior});return true;}
      const chunks=[...hash.canonicalChunks(value)];
      // UTF-8 uses at most three bytes per UTF-16 code unit. Avoid allocating
      // a Blob for a canonical value that cannot reach the existing threshold.
      // Ambiguous/non-string chunks still take the exact Blob-size path.
      let upperBytes=0;for(const chunk of chunks){if(typeof chunk!=='string'){upperBytes=Infinity;break;}upperBytes+=chunk.length*3;}
      if(upperBytes<4096)return false;
      const blob=new Blob(chunks,{type:'application/json'});if(blob.size<4096)return false;
      // Hash the exact canonical chunks placed in the Blob instead of
      // canonicalizing the value a second time; a non-text chunk keeps the
      // value digest.
      const sha256=retainedChunksSha256(chunks)??hash.sha256Value(value);await retainValue(sha256,blob);const identity={sha256,byteSize:blob.size};entries.push({path,...identity});
      if(typeof value==='string')retainedStrings.set(value,identity);return true;
    }
    if(typeof value==='string'&&value.length>=4096&&await retain())return null;
    if(!value||typeof value!=='object')return value;
    const start=entries.length;
    const result=Array.isArray(value)?[]:{};
    for(const key of Object.keys(value)){const segment=Array.isArray(value)?Number(key):key;Object.defineProperty(result,key,{value:await visit(value[key],[...path,segment],Array.isArray(value)),enumerable:true,writable:true,configurable:true});}
    // Preserve sharing inside changing records first. Never place references
    // inside another stored part or copy their large contents into its parent.
    if(entries.length===start&&!Array.isArray(value)&&(arrayItem||path.length===2)&&await retain())return null;
    return result;
  }
  // closed-loop-recovery-project-parts/2. An array of 4096 or more canonical
  // bytes in the skeleton (never one inside a stored part) is stored as
  // content-defined segments: a segments entry
  // {path,sha256,byteSize,segments:[{sha256,byteSize,count}]} with null at its
  // destination. A segment is the canonical JSON array of consecutive items,
  // '['+items.join(',')+']', retained by the SHA-256 of those bytes like a
  // part. An item of SEGMENT_TARGET bytes or more is a segment of its own;
  // otherwise a segment closes after an item whose FNV-1a32 over its canonical
  // UTF-8 bytes, read as a fraction of 2^32, is below itemBytes/SEGMENT_TARGET
  // once the segment holds SEGMENT_MINIMUM (SEGMENT_TARGET/4) bytes, or once
  // it holds 4*SEGMENT_TARGET bytes. A boundary depends only on the items since
  // the previous boundary: appending items keeps every closed segment, and an
  // edited item rewrites only the segments up to the next boundary. Every
  // segment but an array's last, and one closed before an item of
  // SEGMENT_TARGET bytes or more (which is followed by that item's own
  // segment), holds SEGMENT_MINIMUM bytes or more, so an array of B canonical
  // bytes has at most B/(SEGMENT_MINIMUM-1)+1 segments: the segment references
  // a version holds follow its declared projectBytes, whatever its items. An
  // array that would need more than HISTORY_SEGMENTS_MAX segments (over
  // 268 MB) keeps every item after the last closed boundary in its final
  // segment, so the encoder never writes a list the readers refuse.
  // The entry's sha256 and byteSize are the canonical identity of the whole
  // array as its segments hold it: every extracted string (below) is null
  // there and is bound by its own value entry and by the version's
  // projectSha256. For an array without extracted strings this is the identity
  // a /1 value part of that array would have; with them it is the identity of
  // that packed array, not of the array value (a recorded deviation from the
  // segment format's first amendment, which avoids canonicalizing a long string
  // again). Restore requires the concatenated segments to reproduce it. No
  // History file is retained under that identity for a segmented array of two
  // or more segments or with extracted strings, so a custody check reading
  // only each entry's sha256/byteSize finds no file and refuses. A one-segment
  // array without extracted strings is the exception: its one segment is
  // exactly that file, so such a check would find it and pass with the very
  // bytes historyPartFiles names; for it the custody-site scan of
  // test-history-segmented-parts.mjs is the guard.
  // A string of 4096 or more code units inside an item is a value part as in
  // the skeleton: null in the segment and a value entry with its absolute path
  // after the segments entry. A non-array object at depth two or more is a
  // value part from 4096 bytes up to OBJECT_PART_CAP when it holds no such
  // string (as in /1); a larger one, or one that holds such a string, is
  // visited. Everything else is copied inline. A project without a segmented
  // array is encoded as /1 by visit() alone, byte for byte; a /2 encode retains
  // its parts and segments after it has finished, in visit order. A string of
  // 4096 or more code units is canonicalized only for its own retained part.
  const SEGMENT_TARGET=16384,SEGMENT_MINIMUM=SEGMENT_TARGET/4,OBJECT_PART_CAP=65536,utf8=new TextEncoder(),OPEN=utf8.encode('['),COMMA=utf8.encode(','),CLOSE=utf8.encode(']');
  const chunkBytes=chunk=>typeof chunk==='string'?utf8.encode(chunk):new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength);
  function canonicalBytes(value){
    const pieces=[];let size=0;for(const chunk of hash.canonicalChunks(value)){const bytes=chunkBytes(chunk);pieces.push(bytes);size+=bytes.length;}
    if(pieces.length===1)return pieces[0];
    const bytes=new Uint8Array(size);let offset=0;for(const piece of pieces){bytes.set(piece,offset);offset+=piece.length;}return bytes;
  }
  function canonicalAtLeast(value,limit){let size=0;for(const chunk of hash.canonicalChunks(value)){size+=chunkBytes(chunk).length;if(size>=limit)return true;}return false;}
  function fnv1a32(bytes){let state=0x811c9dc5;for(let index=0;index<bytes.length;index++)state=Math.imul(state^bytes[index],0x01000193);return state>>>0;}
  const arrays=new WeakMap();
  function holdsArray(value){
    if(!value||typeof value!=='object')return false;
    if(Array.isArray(value))return true;
    let held=arrays.get(value);
    if(held===undefined){held=false;for(const key of Object.keys(value))if(holdsArray(value[key])){held=true;break;}arrays.set(value,held);}
    return held;
  }
  // Whether a value holds a string of 4096 or more code units, known once per
  // object in this encode. Such a value is never sized: a long string is
  // canonicalized only for its own retained part.
  const longStrings=new WeakMap();
  function holdsLongString(value){
    if(typeof value==='string')return value.length>=4096;
    if(!value||typeof value!=='object')return false;
    let held=longStrings.get(value);
    if(held===undefined){held=false;for(const key of Object.keys(value))if(holdsLongString(value[key])){held=true;break;}longStrings.set(value,held);}
    return held;
  }
  // Whether the /2 encoding of a value would segment an array: the same
  // decisions as visitSegmented below, made without retaining or encoding
  // anything for a stored part, so a project without such an array is encoded
  // by visit() alone.
  function holdsSegmentedArray(value,depth){
    if(!value||typeof value!=='object')return false;
    if(Array.isArray(value))return holdsLongString(value)||canonicalAtLeast(value,4096);
    if(!holdsArray(value))return false;
    if(depth>=2&&!holdsLongString(value)){let size=0;for(const chunk of hash.canonicalChunks(value)){size+=chunkBytes(chunk).length;if(size>OBJECT_PART_CAP)break;}if(size<=OBJECT_PART_CAP)return false;}
    for(const key of Object.keys(value))if(holdsSegmentedArray(value[key],depth+1))return true;
    return false;
  }
  function encodeSegmented(root){
    const result={entries:[],retained:[],strings:new Map(),segments:0};
    function retainChunks(value,path,chunks,target){
      const blob=new Blob(chunks,{type:'application/json'}),sha256=retainedChunksSha256(chunks)??hash.sha256Value(value),identity={sha256,byteSize:blob.size};
      result.retained.push([sha256,blob]);target.push({path,...identity});return identity;
    }
    function retainString(value,path,target){
      const prior=result.strings.get(value);
      if(prior){target.push({path,...prior});return;}
      result.strings.set(value,retainChunks(value,path,[...hash.canonicalChunks(value)],target));
    }
    // A copy of a value kept inline or inside a segment.
    function pack(value,path,target){
      if(typeof value==='string'&&value.length>=4096){retainString(value,[...path],target);return null;}
      if(!value||typeof value!=='object')return value;
      const array=Array.isArray(value),copy=array?[]:{};
      for(const key of Object.keys(value)){path.push(array?Number(key):key);Object.defineProperty(copy,key,{value:pack(value[key],path,target),enumerable:true,writable:true,configurable:true});path.pop();}
      return copy;
    }
    function segmentArray(value,path){
      const local=[],segments=[],whole=hash.createSha256();let wholeBytes=2,open=[],openBytes=0;
      whole.update(OPEN);
      const close=()=>{
        if(!open.length)return;
        const pieces=[OPEN],digest=hash.createSha256();for(let index=0;index<open.length;index++){if(index)pieces.push(COMMA);pieces.push(open[index]);}pieces.push(CLOSE);
        for(const piece of pieces)digest.update(piece);
        const blob=new Blob(pieces,{type:'application/json'}),sha256=digest.digest();
        result.retained.push([sha256,blob]);segments.push({sha256,byteSize:blob.size,count:open.length});open=[];openBytes=0;
      };
      // The last of HISTORY_SEGMENTS_MAX segments holds every remaining item.
      const closable=()=>segments.length<HISTORY_SEGMENTS_MAX-1;
      for(let index=0;index<value.length;index++){
        path.push(index);const bytes=canonicalBytes(pack(value[index],path,local));path.pop();
        if(index){whole.update(COMMA);wholeBytes++;}whole.update(bytes);wholeBytes+=bytes.length;
        if(bytes.length>=SEGMENT_TARGET&&closable()){close();if(closable()){open.push(bytes);close();continue;}}
        openBytes+=bytes.length+(open.length?1:0);open.push(bytes);
        if(closable()&&(openBytes+2>=SEGMENT_MINIMUM&&fnv1a32(bytes)/4294967296<bytes.length/SEGMENT_TARGET||openBytes+2>=4*SEGMENT_TARGET))close();
      }
      close();whole.update(CLOSE);
      result.segments+=segments.length;result.entries.push({path:[...path],sha256:whole.digest(),byteSize:wholeBytes,segments});
      for(const entry of local)result.entries.push(entry);
    }
    function visitSegmented(value,path){
      if(typeof value==='string'&&value.length>=4096){retainString(value,[...path],result.entries);return null;}
      if(!value||typeof value!=='object')return value;
      // An array holding a long string has 4096 or more canonical bytes.
      if(Array.isArray(value)){if(!holdsLongString(value)&&!canonicalAtLeast(value,4096))return pack(value,path,result.entries);segmentArray(value,path);return null;}
      if(path.length>=2&&!holdsLongString(value)){
        const chunks=[];let size=0,storage=null;
        for(const chunk of hash.canonicalChunks(value)){size+=chunkBytes(chunk).length;if(size>OBJECT_PART_CAP){storage='visit';break;}chunks.push(chunk);}
        if(!storage&&size<4096)return pack(value,path,result.entries);
        if(!storage){retainChunks(value,[...path],chunks,result.entries);return null;}
      }
      const copy={};
      for(const key of Object.keys(value)){path.push(key);Object.defineProperty(copy,key,{value:visitSegmented(value[key],path),enumerable:true,writable:true,configurable:true});path.pop();}
      return copy;
    }
    const packed=visitSegmented(root,[]);
    return result.segments?{project:packed,entries:result.entries,retained:result.retained}:null;
  }
  const segmented=holdsSegmentedArray(project,0)?encodeSegmented(project):null;
  if(segmented){for(const [sha256,blob] of segmented.retained)await retainValue(sha256,blob);return {project:segmented.project,projectParts:{schema:HISTORY_PROJECT_PARTS_SEGMENTED,entries:segmented.entries}};}
  const packed=await visit(project);
  return {project:packed,...(entries.length?{projectParts:{schema:HISTORY_PROJECT_PARTS,entries}}:{})};
}
// Receipt keys are actual immutable Blob objects, not caller-declared hashes.
// Only importPackage creates this map; ordinary saved-version reads verify anew.
// A private one-use observation of the same immutable root bytes in this decode.
// It never covers parts, artifacts, parser validation, or a later transaction.
const checkpointByteObservations=new WeakSet();
function checkpointBytePrimitives(blob){
 try{
  if(!blob||Object.getPrototypeOf(blob)!==Blob.prototype||['slice','arrayBuffer','size'].some(key=>Object.hasOwn(blob,key)))return null;
  const globals=[Blob,Uint8Array,Uint32Array,ArrayBuffer,DataView,TextEncoder],functions=[hash.sha256Bytes];
  const targets=[blob,...globals,...globals.map(value=>value.prototype),Object.getPrototypeOf(Uint8Array.prototype)];
  const records=targets.map(target=>({target,prototype:Object.getPrototypeOf(target),descriptors:Reflect.ownKeys(target).map(key=>[key,Object.getOwnPropertyDescriptor(target,key)])}));
  return {globals,functions,records};
 }catch{return null;}
}
function checkpointBytePrimitivesMatch(proof){
 try{
  if(!proof||proof.globals.some((value,index)=>value!==[Blob,Uint8Array,Uint32Array,ArrayBuffer,DataView,TextEncoder][index])||proof.functions[0]!==hash.sha256Bytes)return false;
  return proof.records.every(({target,prototype,descriptors})=>{
    const keys=Reflect.ownKeys(target);if(Object.getPrototypeOf(target)!==prototype||keys.length!==descriptors.length)return false;
    return descriptors.every(([key,before],index)=>{const after=Object.getOwnPropertyDescriptor(target,key);return keys[index]===key&&after&&capturedDescriptorMatches(before,Reflect.ownKeys(before),after);});
  });
 }catch{return false;}
}
function consumeCheckpointByteObservation(entry,proof){
  if(!proof||!checkpointByteObservations.delete(proof))return null;
  return proof.blob===entry.blob&&proof.byteSize===entry.byteSize&&proof.sha256===entry.sha256&&checkpointBytePrimitivesMatch(proof.primitive)?proof.sha256:null;
}
async function historyBlobSha256(blob,verifiedByteDigests=null){
  if(!verifiedByteDigests)return hash.sha256Bytes(blob);
  let digest=verifiedByteDigests.get(blob);
  if(!digest){digest=hash.sha256Bytes(blob);verifiedByteDigests.set(blob,digest);}
  return digest;
}
// The SHA-256 and UTF-8 byte length of a value's canonical encoding.
function historyCanonicalIdentity(value){
  const digest=hash.createSha256(),encoder=new TextEncoder();let byteSize=0;
  for(const chunk of hash.canonicalChunks(value)){const bytes=encoder.encode(chunk);byteSize+=bytes.length;digest.update(bytes);}
  return {sha256:digest.digest(),byteSize};
}
// Import-only decoded-data proof. Never a root/validator/activation receipt:
// every use reads the current archived row and binds its actual immutable Blob.
// The private snapshot also detects mutation of the operation's parsed-part map.
const importedPartProofs=new WeakMap();
// Bound only the decoded values retained for reuse across a complete History
// scan. This is an encoded-byte charge, not a JS heap measurement or a project
// admission limit. Import also retains a private decoded snapshot, so charges
// two copies. An oversized value is still decoded and checked by its reader;
// it simply receives no cache entry. Restored projects and a current segmented
// array's local values remain owned by their existing readers.
const HISTORY_DECODED_PART_CACHE_BYTES=8*1024*1024,HISTORY_DECODED_PART_CACHE_ENTRIES=128;
function decodedHistoryPartCache(copies=1){
  const entries=new Map();let byteSize=0;
  return Object.freeze({
    get size(){return entries.size;},
    get byteSize(){return byteSize;},
    get(key){const entry=entries.get(key);if(!entry)return undefined;entries.delete(key);entries.set(key,entry);return entry.value;},
    set(key,value){
      const prior=entries.get(key);if(prior){entries.delete(key);byteSize-=prior.charge;}
      const descriptor=value&&Object.getOwnPropertyDescriptor(value,'byteSize'),size=descriptor&&Object.hasOwn(descriptor,'value')?descriptor.value:null;
      if(!Number.isSafeInteger(size)||size<0||size>HISTORY_DECODED_PART_CACHE_BYTES/copies)return this;
      const charge=size*copies;
      while(entries.size&&(entries.size>=HISTORY_DECODED_PART_CACHE_ENTRIES||byteSize+charge>HISTORY_DECODED_PART_CACHE_BYTES)){
        const oldest=entries.keys().next().value;byteSize-=entries.get(oldest).charge;entries.delete(oldest);
      }
      entries.set(key,{value,charge});byteSize+=charge;return this;
    }
  });
}
async function restoreHistoryProject(body,readFile,verifiedParts=new Map(),verifiedByteDigests=null){
  if(!body.projectParts)return bindImportDigestScope(body.project,verifiedParts);
  assertHistoryProjectParts(body.projectParts);
  // Reuse only content verified against this operation's immutable input.
  // Each destination still receives its own clone; retained versions cannot alias.
  const project=body.project; // verifiedParts belongs to this read/import only.
  // One History file of this version, a value part or one segment of a
  // segmented array: the same byte, size, job and proof checks for both.
  async function verifiedPart(part){
    let value=verifiedParts.get(part.sha256);
    if(verifiedByteDigests){
      const file=await readFile(part.sha256);
      if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256)throw storageError('Saved project contents are missing or corrupt. The current version is preserved.','HISTORY_FILE_INTEGRITY_FAILED');
      if(file.jobId!==undefined&&String(file.jobId)!==String(body.jobId))throw storageError('Saved project contents belong to another job.','HISTORY_VERSION_MISMATCH');
      const contents=value&&Object.getOwnPropertyDescriptor(value,'contents'),size=value&&Object.getOwnPropertyDescriptor(value,'byteSize'),proof=value&&importedPartProofs.get(value);
      if(!proof||proof.blob!==file.blob||proof.sha256!==part.sha256||proof.byteSize!==part.byteSize||!contents||!Object.hasOwn(contents,'value')||!size||!Object.hasOwn(size,'value')||size.value!==part.byteSize||!verifiedValuesEqual(proof.snapshot,contents.value)){
        const decoded=await readPackageJson(file.blob,{compressed:false,spoolArtifacts:false});
        // Parsed JSON has only data properties; do not expose its retained source
        // to the mutable prompt-context copying hook used by ordinary clone().
        if(!verifiedGraphNodes(decoded.payload))throw storageError('Saved project contents are not ordinary JSON data.','HISTORY_FILE_INTEGRITY_FAILED');
        value={contents:decoded.payload,byteSize:file.blob.size};
        importedPartProofs.set(value,{blob:file.blob,sha256:part.sha256,byteSize:file.blob.size,snapshot:copyVerifiedTree(decoded.payload)});
        verifiedParts.set(part.sha256,value);
      }
    }else if(!value){
      const file=await readFile(part.sha256);
      if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256)throw storageError('Saved project contents are missing or corrupt. The current version is preserved.','HISTORY_FILE_INTEGRITY_FAILED');
      const decoded=await readPackageJson(file.blob,{compressed:false,spoolArtifacts:false});value={contents:decoded.payload,byteSize:file.blob.size};verifiedParts.set(part.sha256,value);
    }
    if(value.byteSize!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');
    return value;
  }
  for(const part of body.projectParts.entries){
    // A segmented array: every segment is a verified array of its declared
    // count, and their concatenation is the array the entry identifies.
    const segments=Object.hasOwn(part,'segments')?[]:null;let value;
    if(segments)for(const segment of part.segments){const verified=await verifiedPart(segment);if(!Array.isArray(verified.contents)||verified.contents.length!==segment.count)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');segments.push(verified);}
    else value=await verifiedPart(part);
    let parent=project;
    for(const key of part.path.slice(0,-1)){if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,key)||Array.isArray(parent)!==(typeof key==='number'))throw storageError('Saved project content destination is unavailable.','HISTORY_VERSION_MISMATCH');parent=parent[key];}
    const key=part.path.at(-1);
    if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,key)||parent[key]!==null||Array.isArray(parent)!==(typeof key==='number'))throw storageError('Saved project contents overlap or replace authored data.','HISTORY_VERSION_MISMATCH');
    const privateRead=importDigestHolders.get(verifiedParts)?.privateRead;
    // Newly decoded JSON has no retained prompt-context side channel. Keep it
    // private rather than exposing it to the mutable ordinary clone hook.
    if(privateRead&&(segments?segments.some(segment=>!verifiedGraphNodes(segment.contents)):!verifiedGraphNodes(value.contents)))throw storageError('Saved project contents are not ordinary JSON data.','HISTORY_FILE_INTEGRITY_FAILED');
    // Each segment is copied on its own: equal segments share one verified
    // file, and the restored items must never alias each other.
    let restored;
    if(segments){
      restored=[];for(const segment of segments)for(const item of verifiedByteDigests||privateRead?copyVerifiedTree(segment.contents):clone(segment.contents))restored.push(item);
      const identity=historyCanonicalIdentity(restored);if(identity.sha256!==part.sha256||identity.byteSize!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');
    }else restored=verifiedByteDigests||privateRead?copyVerifiedTree(value.contents):clone(value.contents);
    Object.defineProperty(parent,key,{value:restored,enumerable:true,writable:true,configurable:true});
  }
  return bindImportDigestScope(project,verifiedParts);
}
// The UTF-8 length of an encoded complete version's canonical project: the
// skeleton's canonical bytes with each entry's canonical bytes in place of its
// null. Exact for this encoder's canonical parts, segments and arrays.
// skeletonBytes is the skeleton's canonical length as a cold read's preimage
// digest measured it (hashedSkeletonBytes); without it the skeleton is walked.
function historyEncodedProjectBytes(contents,skeletonBytes){
  const encoder=new TextEncoder();let size=0;
  if(typeof skeletonBytes==='number')size=skeletonBytes;
  else for(const chunk of hash.canonicalChunks(contents.project))size+=encoder.encode(chunk).length;
  for(const part of contents.projectParts?.entries||[])size+=part.byteSize-4;
  return size;
}
// The project member of a History body as its read's preimage digest hashes
// it (packageJsonChunks): exactly the chunks hash.canonicalChunks yields, in
// order, with their UTF-8 length counted, so the count is the length of the
// bytes that digest compares with packageSha256. It is recorded in measure
// only when the walk completed and the digest-scope native baseline and the
// initial digest primitives (packageDigestNativesUnchanged, which cover every
// native canonicalChunks and TextEncoder's encode dispatch through) held in
// the synchronous turn of the walk's first step, immediately before it, and of
// its last step, immediately after it; as for the digest itself, a native
// replaced and restored between two steps is not seen. Counting never changes
// what is yielded or thrown: a failed confirmation or count leaves measure
// empty, and the check then walks the skeleton.
function* measuredCanonicalChunks(value,measure){
  let baseline=null,encoder=null,counting=false,bytes=0;
  try{baseline=hash.createCanonicalDigestScope(null);counting=packageDigestNativesUnchanged(baseline);if(counting)encoder=new TextEncoder();}catch{counting=false;}
  for(const chunk of hash.canonicalChunks(value)){
    if(counting)try{bytes+=encoder.encode(chunk).length;}catch{counting=false;}
    yield chunk;
  }
  try{if(counting&&packageDigestNativesUnchanged(baseline)){measure.skeleton=value;measure.bytes=bytes;measure.baseline=baseline;}}catch{/* The skeleton is walked at its check. */}
}
// The measured skeleton length (measuredCanonicalChunks) for the declared
// projectBytes check of the same cold read, only for that read's own decoded
// skeleton and with the same natives and primitives confirmed again in the
// synchronous turn of the check; undefined otherwise.
function hashedSkeletonBytes(measure,body){
  try{return measure&&measure.skeleton===body.project&&typeof measure.bytes==='number'&&packageDigestNativesUnchanged(measure.baseline)?measure.bytes:undefined;}
  catch{return undefined;}
}
async function encodeCheckpoint(project,artifactRows,{id=crypto.randomUUID(),parentId=null,label='Saved project',view=historyView(project),workSha256=historyWorkSha256(project),projectDigest=projectSha256(project),artifactManifestSha256=historyArtifactsSha256(artifactRows),projectReference=null,retainValue=null,verifiedIntegrity=null,integrityComparedSynchronously=false,privateSource=false}={}){
  const jobId=projectIdentity(project),exposedCanonical=canonicalProject(project),artifacts=artifactRows.map(historyDescriptor);
  // The caller may have compared this exact receipt with the project in the
  // same synchronous turn; otherwise compare the complete values again here.
  const receiptCurrent=integrityComparedSynchronously&&verifiedIntegrity?.kind===VERIFIED_PROJECT_INTEGRITY&&verifiedIntegrity.project===project&&verifiedIntegrity.digest===projectDigest;
  if(!receiptCurrent&&!unchangedVerifiedProject(verifiedIntegrity,project,projectDigest))assertProjectIntegrity(exposedCanonical,{verifyDerived:false});assertPackageArtifactCustody(exposedCanonical,artifactRows);assertRecoveryViewFiles(jobId,view,artifactRows);if(view?.pendingMutation&&view.pendingMutation.baseProjectSha256!==projectDigest)throw storageError('The draft correction belongs to another project version.','HISTORY_VERSION_MISMATCH');
  // A write's own root is encoded from a private copy taken after every check
  // that hands values to replaceable globals, so no hook holding the prepared
  // value can change the encoded bytes. Replaceable natives still run during the
  // encode; the certificate's first use therefore decodes and compares these bytes.
  const canonical=privateSource&&!projectReference?copyVerifiedTree(exposedCanonical):exposedCanonical;
  // A saved view changes its own immutable checkpoint, not its canonical
  // project bytes. Bind repeated project data to a retained inline checkpoint;
  // all views, drafts, artifact inventories, parents, and identities stay local
  // to their own checkpoint. This is a versioned internal storage encoding.
  const contents=projectReference?null:await encodeHistoryProject(canonical,retainValue);
  // A write never commits a part list its own readers refuse.
  if(contents?.projectParts)assertHistoryProjectParts(contents.projectParts);
  // A complete version declares its canonical project's UTF-8 length, the
  // decode work of this version, measured on
  // the encoding before its envelope is assembled.
  const projectBytes=contents?historyEncodedProjectBytes(contents):undefined;
  const body={schema:HISTORY_SCHEMA,id,jobId,parentId,label,workSha256,artifactManifestSha256,createdAt:now(),...(projectReference?{projectReference:clone(projectReference)}:contents),projectSha256:projectDigest,...(contents?{projectBytes}:{}),artifacts,view:clone(view)};
  fault('before-history-checkpoint');const encoded=await compressPackage(body);
  const sha256=await hash.sha256Bytes(encoded.blob);
  const snapshot={id,parentId,label,workSha256,viewSha256:hash.sha256Value(body.view),artifactManifestSha256:body.artifactManifestSha256,createdAt:body.createdAt,stage:Number(view.activeStage||project.activeStage||1),projectSha256:body.projectSha256,...(projectReference?{projectReference:clone(projectReference)}:{}),...(body.projectParts?{projectParts:clone(body.projectParts)}:{}),...(Object.hasOwn(body,'projectBytes')?{projectBytes:body.projectBytes}:{}),sha256,byteSize:encoded.blob.size,blob:encoded.blob};
  if(!projectReference&&privateSource)encodedCheckpointBodies.set(snapshot,{body,source:canonical});
  return snapshot;
}
// The envelope a write encoded for its own root and the private copy it
// encoded, keyed by the retained snapshot it returned. Only
// mintWriteRootCertificate consumes it, in the same write.
const encodedCheckpointBodies=new WeakMap();
// A write-minted root's carried derivation (writeDerivationBinding), consumed by
// the root's first checkpoint commit and never published as validation.
const writeDerivations=new WeakMap();
// A write that validated its committed value under captured validators,
// measured its digest pair under unchanged primitives and encoded that same
// value as its root body from a private capture certifies the root's value for
// the next checkpoint: the certificate's value is the private copy that was
// encoded, its snapshot an independent copy. Its first use decodes the stored
// root bytes and compares them with that snapshot before relying on it
// (writeRootBytesVerified). It carries the static validation only: the
// write's derived check ran under live custody, so the first checkpoint
// validates the root's derivation once under the root's own byte-verified
// artifacts. Every checkpoint still rereads and compares the stored row and
// journal, rehashes the stored root blob, every part and every artifact inside
// its own transaction, and re-proves the root value against the current source.
function mintWriteRootCertificate(preparedHistory,digest,primitive,validators,derivation=null){
  try{
    // Every consumer re-checks the recorded validators before carrying anything.
    if(!preparedHistory||!primitive||!validators||!rootDigestPrimitivesUnchanged(primitive))return undefined;
    const state=preparedHistory.state,entry=state.entries.find(row=>row.id===state.activeId);
    if(!entry||entry.projectReference||entry.projectSha256!==digest||state.activeProjectSha256!==digest)return undefined;
    const snapshot=preparedHistory.snapshots.find(row=>row.id===entry.id),encoded=snapshot&&encodedCheckpointBodies.get(snapshot);
    if(!encoded||encoded.body.projectSha256!==digest||snapshot.sha256!==entry.sha256||encoded.body.workSha256!==entry.workSha256||!historyDescriptorMatches((({blob,...descriptor})=>descriptor)(snapshot),entry))return undefined;
    const project=encoded.source,root={descriptor:copyVerifiedTree((({blob,...descriptor})=>descriptor)(snapshot)),project,snapshot:copyVerifiedTree(project),body:{...encoded.body,project},primitive,projectSha256:digest,workSha256:entry.workSha256,validators,derivedVerified:false,derivedAt:0};
    recoveryProjectionBounds.set(project,encoded.body.createdAt);
    // The write's own derivation, under these validators, of exactly this value
    // with custody answers that the root's artifacts reproduce byte for byte.
    if(derivation&&derivation.validators===validators&&writeDerivationArtifactsRetained(derivation,encoded.body.artifacts))writeDerivations.set(root,derivation);
    if(HISTORY_ROOT_PROOFS)pendingFirstUseRoot=root;rootCertificates.add(root);unverifiedWriteRoots.add(root);return root;
  }catch{return undefined;}
}
// Import only: importPackage prepares its prior project, and that no-op
// preparation proves the local active checkpoint still restorable with
// readRetainedCheckpoint, whose decoded value it discards. In the store worker
// holding that checkpoint's proofs, the import re-binds every input of that
// cold read instead, as it re-binds an archived version (Tier 2):
// - the manifest, as validateRecoveryManifest checks it;
// - for a view reference its root first, then the checkpoint: the stored
//   record's id and descriptor against its History entry, its parts
//   retained and its declared projectBytes (the reader's checks), the stored
//   snapshot bytes re-hashed, and the proof facts, every part re-read and
//   re-hashed (provenExportEntry, in a parts map of this check's own);
// - the checkpoint's own files re-read and re-hashed, its view and file checks
//   (viewChecked), and its project/file pair, whose derived check passed
//   strictly and never in the future (the rule carriedDerived applies);
// - the captured digest primitives, decode natives and validators, checked
//   (the validators walked) again in the synchronous turn of the verdict, and
//   registered with the import's proof operation only when every check
//   passed, so that a change before the import commits redoes it cold. Its
//   validator checks use a map of their own: what they found never answers
//   the History loop's Tier 2 checks, whose first walk therefore follows the
//   prior's preparation as cold; its captures are registered for the
//   operation's last check only (retainedValidators).
// Any miss returns false and the unchanged readRetainedCheckpoint runs, so its
// refusal, code, message and order stand. A hit mints nothing.
async function provenRetainedCheckpoint(jobId,state,checkpointId,operation){
  if(!HISTORY_ROOT_PROOFS||!operation)return false;
  try{
    validateRecoveryManifest(state);
    const byId=new Map(state.entries.map(entry=>[entry.id,entry])),entry=byId.get(checkpointId);if(!entry)return false;
    const chain=entry.projectReference?[byId.get(entry.projectReference.checkpointId),entry]:[entry],roots=new Map();
    // Local parts are hashed, and validators checked, in this check's own
    // maps: no archived part counts as re-read here, and no validator walk
    // made here serves the History loop.
    const local={validators:new Map(),natives:new Set(),primitives:new Set(),hashedParts:new Map(),used:false};
    for(const item of chain){
      if(!item)return false;
      const saved=await metaGet(snapshotKey(jobId,item.id));
      if(!(saved?.blob instanceof Blob)||saved.id!==item.id)return false;
      const {blob,...record}=saved;
      if(hash.sha256Value(historyRecordForm(record))!==hash.sha256Value(historyStateForm(item)))return false;
      if(Object.hasOwn(item,'projectPartsSha256'))assertHistoryPartsRetained(state,record.projectParts);
      if(Object.hasOwn(item,'projectPartsSha256'))assertHistoryVersionProjectBytes(record);
      const bytePrimitive=checkpointBytePrimitives(blob);
      if(blob.size!==Number(item.byteSize)||saved.sha256!==item.sha256||await hash.sha256Bytes(blob)!==item.sha256)return false;
      const proven=await provenExportEntry(jobId,item,saved,roots,bytePrimitive,local,null);
      if(!proven)return false;
      if(!item.projectReference)roots.set(item.id,{snapshotSha256:item.sha256,proven:true,projectSha256:proven.verifiedProjectSha256,workSha256:proven.verifiedWorkSha256});
    }
    const proof=historyRootProof(jobId,entry.sha256);
    if(!proof?.viewChecked)return false;
    for(let index=0;index<proof.artifactBytes.length;index+=2){const file=await metaGet(historyFileKey(jobId,proof.artifactBytes[index]));if(!(file?.blob instanceof Blob)||file.blob.size!==proof.artifactBytes[index+1]||await hash.sha256Bytes(file.blob)!==proof.artifactBytes[index])return false;}
    const pair=historyPairProof(jobId,proof.projectSha256,proof.descriptorsSha256);
    if(!pair||!historyProofInputsCurrent(pair)||!historyProofValidatorsCurrent(local,pair.validators)||pair.derivedAt===null||!(Date.now()>=pair.derivedAt))return false;
    // In the synchronous turn of the verdict the natives are checked and the
    // validators walked again: a change at any point before it reads the
    // checkpoint cold, as the cold read would run under it.
    const validators=new Set([proof.validators,pair.validators,...chain.map(item=>historyRootProof(jobId,item.sha256)?.validators)]);
    if(!historyProofInputsCurrent(proof)||[...validators].some(capture=>!rootValidatorsUnchanged(capture)))return false;
    historyProofUsed(local,proof);historyProofUsed(local,pair);
    for(const natives of local.natives)operation.natives.add(natives);for(const primitive of local.primitives)operation.primitives.add(primitive);operation.used=true;
    for(const capture of validators)operation.retainedValidators.add(capture);
    return true;
  }catch{return false;}
}
// A current view that no entry holds yet is retained as a view of the active
// version's own retained project, in the caller's transaction, before another
// version or a backup takes that version's place. Nothing else changes.
async function prepareCurrentViewRetention(jobId,state){
  const pending=historyPendingView(state);if(!pending)return null;
  const saved=await readRetainedCheckpoint(jobId,state.activeId,state);
  const prepared=await prepareHistoryCommit(saved.project,saved.project,{label:'Saved view',view:pending,artifactRows:[...saved.artifacts],baseState:{...state,activeProjectSha256:saved.projectSha256,activeViewOverride:null},verifiedRead:{project:saved.project,digest:saved.projectSha256}}),appended=prepared.state;
  return {state:{...state,entries:appended.entries,files:appended.files,compressedProjectBytes:appended.compressedProjectBytes,retainedFileBytes:appended.retainedFileBytes,activeId:appended.activeId,activeViewOverride:null},snapshots:prepared.snapshots,newFiles:prepared.newFiles};
}
async function prepareHistoryCommit(next,prior,{label=null,view=null,preserveActiveView=false,sessionId=null,coalesceView=false,supersedesViewSha256=null,supersedesView=null,typedDraft=null,baseState=null,artifactRows=null,retainedFiles=[],verifiedRead=null,verifiedDigests=null,verifiedIntegrity=[],checkpointRootRead=false,verifiedDigestPair=null,privateEncodeSources=null,[IMPORT_HISTORY_PROOFS]:importProofs=null,[IN_SESSION_HISTORY_PAIRS]:sessionPairs=false}={}){
  const observedPairs=HISTORY_ROOT_PROOFS&&sessionPairs===true&&!importProofs;
  // saveCheckpoint hands over its private read in the same synchronous turn in
  // which readProjectForTransaction compared the complete values; the append
  // and the commit gates compare them again after every await.
  const rootPreparation=checkpointRootRead&&next===prior&&verifiedRead?.kind===VERIFIED_PROJECT_INTEGRITY&&verifiedRead.project===next&&verifiedRead.digest===next?.projectSha256?{read:verifiedRead,primitive:rootDigestPrimitivesUnchanged(initialRootDigestPrimitives)?initialRootDigestPrimitives:null,candidate:null}:null;
  // These private objects remain unchanged throughout this preparation. Reuse
  // only digests computed here or verified by the private read below.
  const digests=new WeakMap(),workDigests=new WeakMap(),digest=project=>{if(!digests.has(project))digests.set(project,projectSha256(project));return digests.get(project);};
  // Only saveCheckpoint supplies this private, freshly verified read. It has
  // not exposed or mutated the object; public write options cannot supply it.
  if(verifiedRead)digests.set(verifiedRead.project,verifiedRead.digest);
  // Only internal transaction preparation supplies these already measured,
  // unchanged objects. Public write options cannot provide this proof.
  for(const [project,digestValue,workDigestValue] of verifiedDigests||[]){digests.set(project,digestValue);if(workDigestValue)workDigests.set(project,workDigestValue);}
  // Only the private operational owner supplies this capture-bound pair.
  // Reject changed values, primitives or either transported digest label;
  // static integrity fallback cannot authorize stale precomputed identities.
  const assertDigestPair=project=>{if(project!==next||!verifiedDigestPair)return null;const pair=verifiedDigestPair;if(!(project===pair.snapshot?checkpointPairSnapshotMatches(pair):checkpointPairMatches(pair,project))||digests.get(project)!==pair.projectSha256||workDigests.get(project)!==pair.workSha256)throw storageError('Checkpoint digest input changed during preparation.','HISTORY_VERSION_MISMATCH');return pair;};
  assertDigestPair(next);
  const jobId=projectIdentity(next),existing=baseState||await readHistoryForMutation(jobId,prior&&!importProofs?{digests:[digest(prior),digest(next)],sessionId,deliveryCommands:(next.projectData?.deliveryAttempts||[]).map(row=>String(globalThis.closedLoopWorkflowEngine.recordValue(row,'COMMAND_ID')||'')).filter(Boolean)}:null);
  const state=copyHistoryForMutation(existing||{schema:HISTORY_SCHEMA,jobId,generation:0,activeId:null,activeProjectSha256:null,entries:[],sessions:{},files:{},compressedProjectBytes:0,retainedFileBytes:0,redo:[]});
  slimHistoryStateEntries(state);
  const savedScope=scopedHistory(state),viewReceipt=savedScope?.row.historyPages.metadata?.view;
  // The exact prior draft is needed when a different action must retain it.
  // A no-op capture and unmodified replacement review carry only its receipt.
  let priorOverride;
  async function previousOverride(){
    if(Object.hasOwn(state,'activeViewOverride'))return state.activeViewOverride;
    if(!viewReceipt)return null;
    if(priorOverride)return priorOverride;
    for(const supplied of [view,supersedesView])if(supplied&&hash.sha256Value(supplied)===viewReceipt.sha256){
      priorOverride=copyVerifiedTree(supplied);return priorOverride;
    }
    const tx=await openTransaction(META,'readonly'),meta=tx.objectStore(META);
    try{
      if(!verifiedValuesEqual(await request(meta.get(historyKey(jobId))),savedScope.row))throw storageError('Project History changed before its draft could be read.','STALE_HISTORY_REVISION');
      priorOverride=await loadMetadataDocument(meta,savedScope.trie,'activeViewOverride');
      if(!verifiedValuesEqual(metadataView(priorOverride),viewReceipt))throw invalidHistoryPages();
      await complete(tx);return priorOverride;
    }catch(error){try{tx.abort();}catch{}throw error;}
  }
  let preservedPriorView=null;
  if(preserveActiveView&&state.activeId){
    if(!prior||state.activeProjectSha256!==digest(prior))throw storageError('Project History changed before its view could be preserved.','STALE_HISTORY_REVISION');
    const saved=await readRetainedCheckpoint(jobId,state.activeId,state);
    view=clone(await previousOverride()||saved.view);
    if(view?.pendingMutation){
      const source=view.pendingMutation.baseProjectSha256;
      if(source!==digest(prior)&&source!==prior.restoredCandidates?.sourceProjectSha256)throw storageError('The saved correction belongs to another project version.','HISTORY_VERSION_MISMATCH');
      // Rebind the saved unaccepted view to this verified automatic revision.
      // No response recovery authority is created and no command is replayed.
      preservedPriorView=rebaseHistoryView(prior,view);
      view=clone(preservedPriorView);view.pendingMutation.baseProjectSha256=digest(next);
      view=rebaseHistoryView(next,view);
    }else preservedPriorView=clone(view);
  }
  const retainedRedo=clone(state.redo||[]),viewOnly=prior&&digest(next)===digest(prior);
  // The active version's current view that no entry holds yet is kept by a
  // commit that saves it again, restates it, or continues it in place (a
  // coalesced capture by the writer of exactly that view, moved or typed in
  // one named control). Any other commit
  // retains it first: as the view of 'Previous project' when that is appended
  // anyway, otherwise as its own entry.
  const indexedPending=Boolean(!Object.hasOwn(state,'activeViewOverride')&&viewReceipt&&!viewReceipt.pending&&viewReceipt.sha256!==state.entries.find(entry=>entry.id===state.activeId)?.viewSha256);
  const pendingView=indexedPending&&(view||!viewOnly)?await previousOverride():historyPendingView(state),pendingViewSha256=pendingView?hash.sha256Value(pendingView):null;
  const pendingViewKept=!pendingView||Boolean(view)&&(hash.sha256Value(view)===pendingViewSha256||historyViewRestates(pendingView,view)||Boolean(viewOnly&&coalesceView&&supersedesViewSha256===pendingViewSha256&&historyViewContinues(pendingView,view,typedDraft)));
  // A coalesced capture takes the place of the view it replaces (the current
  // view, else the one its writer names, which must be the view of that
  // identity) only when it restates or continues it. Otherwise that view
  // stays readable as its entry's own and the capture becomes an entry.
  const replacedView=pendingView||(supersedesView&&supersedesViewSha256&&hash.sha256Value(supersedesView)===supersedesViewSha256?supersedesView:null),continuesReplaced=Boolean(view&&replacedView)&&(historyViewRestates(replacedView,view)||historyViewContinues(replacedView,view,typedDraft));
  let files=artifactRows;try{files=files||await readJobArtifactRows(jobId,false);}catch(error){if(!['ARTIFACT_BYTE_REFERENCE_INVALID','ARTIFACT_BYTES_UNAVAILABLE','ARTIFACT_LEGACY_BYTES_INVALID'].includes(error.code))throw error;throw storageError('Cannot preserve History: a stored file is missing or corrupt.','HISTORY_FILE_INTEGRITY_FAILED');}const expectedGeneration=Number(state.generation||0),newFiles=[],snapshots=[];
  await loadScopedFiles(state,files.map(row=>row.sha256));
  for(const row of files){
    if(!(row.blob instanceof Blob)||row.blob.size!==Number(row.byteSize)||await hash.sha256Bytes(row.blob)!==row.sha256)throw storageError(`Cannot preserve history: stored file ${row.filename} is missing or corrupt.`,'HISTORY_FILE_INTEGRITY_FAILED');
    if(!state.files[row.sha256]){newFiles.push({sha256:row.sha256,blob:row.blob});state.files[row.sha256]={byteSize:row.blob.size};state.retainedFileBytes+=row.blob.size;}
  }
  await verifyOriginalSourceBindings(next,files);
  const verifiedValues=new Set();
  async function retainValue(sha256,blob){
    if(verifiedValues.has(sha256))return;
    await loadScopedFiles(state,[sha256]);
    if(state.files[sha256]){
      const retained=newFiles.find(file=>file.sha256===sha256)||retainedFiles.find(file=>file.sha256===sha256)||await metaGet(historyFileKey(jobId,sha256));
      if(!(retained?.blob instanceof Blob)||retained.blob.size!==state.files[sha256].byteSize||await hash.sha256Bytes(retained.blob)!==sha256)throw storageError('Retained project contents are missing or corrupt. The new version was not committed.','HISTORY_FILE_INTEGRITY_FAILED');
    }else{newFiles.push({sha256,blob});state.files[sha256]={byteSize:blob.size};state.retainedFileBytes+=blob.size;}
    verifiedValues.add(sha256);
  }
  const unusableRoots=new Set();
  async function append(project,entryLabel,entryView){
    // Restoration's active project is a new revision, while activeId still
    // identifies its immutable source. Reuse only the exact stored body.
    const base=state.entries.find(entry=>entry.projectSha256===digest(project)&&!entry.projectReference);
    const reusable=entry=>!nonactivatableHistoryEntry(state,entry.id)&&!unusableRoots.has(entry.id);
    const usableBase=base&&reusable(base)?base:base?state.entries.find(entry=>entry.projectSha256===digest(project)&&!entry.projectReference&&reusable(entry)):null;
    let projectReference=null,reusableWork=null,sourceUnchanged=false;
    if(usableBase){
      const retained=snapshots.find(entry=>entry.id===usableBase.id)||await metaGet(snapshotKey(jobId,usableBase.id));
      // A version encoded by this same preparation is not stored yet: it is
      // verified and written by the ordinary commit, never treated as a stored
      // retained root.
      const preparedHere=snapshots.some(entry=>entry.id===usableBase.id);
      if(!retained?.blob)throw storageError('A retained project body is unavailable. The new checkpoint was not committed.','HISTORY_PROJECT_REFERENCE_UNAVAILABLE');
      const {blob,...descriptor}=retained;
      const bytePrimitive=checkpointBytePrimitives(blob);
      if(hash.sha256Value(historyRecordForm(descriptor))!==hash.sha256Value(historyStateForm(usableBase))||blob.size!==usableBase.byteSize||await hash.sha256Bytes(blob)!==usableBase.sha256)throw storageError('A retained project body failed exact-byte verification. The new checkpoint was not committed.','HISTORY_SNAPSHOT_INTEGRITY_FAILED');
      const rootBytes=checkpointBytePrimitivesMatch(bytePrimitive)?{blob,byteSize:usableBase.byteSize,sha256:usableBase.sha256,primitive:bytePrimitive}:null;if(rootBytes)checkpointByteObservations.add(rootBytes);
      const reuse=rootPreparation&&usableRootContinuation(rootPreparation.read.retainedRoot,rootPreparation.read,usableBase)?rootPreparation.read.retainedRoot:null;
      // A fresh checkpoint decode verifies these same retained bytes below, and
      // a reused continuation commits only through commitRootCheckpoint, which
      // rereads and rehashes every part inside its transaction (requalification
      // failure throws before any fallback). Non-root preparations check here.
      if(descriptor.projectParts){assertHistoryProjectParts(descriptor.projectParts);await loadScopedFiles(state,historyPartFiles(descriptor.projectParts).map(part=>part.sha256));for(const part of historyPartFiles(descriptor.projectParts)){if(state.files[part.sha256]?.byteSize!==part.byteSize)throw storageError('A retained project content dependency is unavailable.','HISTORY_VERSION_MISMATCH');if(!rootPreparation||preparedHere)await retainValue(part.sha256,null);}}
      const measuredPair=rootPreparation&&checkpointPairMatches(verifiedRead.checkpointDigestPair,project)?verifiedRead.checkpointDigestPair:null;
      const decoded=await decodeCheckpoint(jobId,{...descriptor,blob},sha=>newFiles.find(file=>file.sha256===sha)||retainedFiles.find(file=>file.sha256===sha)||metaGet(historyFileKey(jobId,sha)),async id=>snapshots.find(entry=>entry.id===id)||metaGet(snapshotKey(jobId,id)),new Map(),new Map(),null,null,null,reuse,measuredPair,rootBytes,null,observedPairs&&!rootPreparation);
      if(measuredPair&&(!checkpointPairMatches(measuredPair,project)||!checkpointPairMatches(measuredPair,decoded.project)))throw storageError('Checkpoint digest input changed during verification.','HISTORY_VERSION_MISMATCH');
      // The current source is compared once here, after the decode await; the
      // same synchronous turn encodes it, and the commit transaction gates it
      // again before writing.
      const rootQualified=!preparedHere&&rootPreparation&&rootPreparation.primitive&&unchangedVerifiedProject(rootPreparation.read,project,rootPreparation.read.digest)&&verifiedValuesEqual(canonicalProject(project),decoded.project)&&rootDigestPrimitivesUnchanged(rootPreparation.primitive);
      sourceUnchanged=Boolean(rootQualified);
      if(reuse&&decoded.project===reuse.project&&!rootQualified)throw storageError('Deferred checkpoint validation lost its exact private source.','HISTORY_VERSION_MISMATCH');
      if(rootQualified){
        // A reused continuation's snapshot was compared with its project above;
        // the consumed certificate hands it and its validation to the new candidate.
        // A cold root is validated by its commit transaction at the final gate.
        const inherited=reuse&&decoded.project===reuse.project;
        rootPreparation.candidate={descriptor:copyVerifiedTree(descriptor),project:decoded.project,snapshot:inherited?reuse.snapshot:copyVerifiedTree(decoded.project),validators:inherited?reuse.validators:null,derivedVerified:inherited&&reuse.derivedVerified===true,derivedAt:inherited?reuse.derivedAt:0,body:decoded,primitive:rootPreparation.primitive,projectSha256:decoded.projectSha256,workSha256:decoded.workSha256,files:files.map(row=>({...historyDescriptor(row)})),baseState:copyHistoryBaseline(existing)};
        if(inherited&&writeDerivations.has(reuse))writeDerivations.set(rootPreparation.candidate,writeDerivations.get(reuse));
      }
      reusableWork=decoded.workSha256||historyWorkSha256(decoded.project);
      if(entryLabel==='Previous project')await proveHistoryPair(jobId,decoded,files,observedPairs);
      projectReference={schema:HISTORY_PROJECT_REFERENCE,checkpointId:usableBase.id,snapshotSha256:usableBase.sha256};
    }
    const boundPair=assertDigestPair(project),privateSource=boundPair?null:privateEncodeSources?.get(project)||null,checkpointProject=boundPair?boundPair.snapshot:privateSource||project;
    // Encoding can await retained-byte reads. Serialize the unexposed capture,
    // not a candidate retained by the ordinary prompt-context copy hook.
    const snapshot=await encodeCheckpoint(checkpointProject,files,{parentId:state.activeId,label:entryLabel,view:entryView||historyView(project),projectDigest:digest(project),workSha256:workDigests.get(project)||reusableWork||historyWorkSha256(project),projectReference,retainValue,verifiedIntegrity:boundPair?verifiedProjectIntegrity(checkpointProject,boundPair.projectSha256):privateSource?{kind:VERIFIED_PROJECT_INTEGRITY,project:privateSource,digest:digest(project),snapshot:privateSource}:verifiedIntegrity.find(receipt=>receipt.project===project),integrityComparedSynchronously:Boolean(privateSource)||sourceUnchanged&&!boundPair,privateSource:Boolean(boundPair||privateSource)});
    if(boundPair&&(assertDigestPair(project)!==boundPair||snapshot.projectSha256!==boundPair.projectSha256||snapshot.workSha256!==boundPair.workSha256))throw storageError('Checkpoint digest identity changed during encoding.','HISTORY_VERSION_MISMATCH');
    const {blob,...descriptor}=snapshot;state.entries.push(historyStateEntry(descriptor));snapshots.push(snapshot);state.compressedProjectBytes+=blob.size;state.activeId=snapshot.id;state.activeProjectSha256=digest(project);state.activeViewOverride=null;state.redo=[];
  }
  if(prior&&(state.activeProjectSha256!==digest(prior)||state.entries.find(entry=>entry.id===state.activeId)?.artifactManifestSha256!==historyArtifactsSha256(files)))await append(prior,'Previous project',preservedPriorView||(pendingViewKept?view:pendingView)||(indexedPending?await previousOverride():null)||historyView(prior));
  if(!pendingViewKept&&prior&&overriddenViewDigest(state)&&(view||!viewOnly))await append(prior,'Saved view',pendingView);
  // A no-op preparation still promises a restorable view/session checkpoint.
  // Matching project labels cannot certify its independently stored work.
  // An import whose proofs re-bind that checkpoint (provenRetainedCheckpoint)
  // reads nothing more; any miss reads it cold.
  const currentEntry=state.entries.find(entry=>entry.id===state.activeId),unchangedView=!(pendingView&&view&&!coalesceView)&&(!view||hash.sha256Value(view)===(overriddenViewDigest(state)||currentEntry?.viewSha256));
  if(state.activeId&&!snapshots.length&&((sessionId&&!state.sessions[sessionId])||(viewOnly&&unchangedView))){
    try{if(!importProofs||rootPreparation||!await provenRetainedCheckpoint(jobId,state,state.activeId,importProofs)){const retained=await readRetainedCheckpoint(jobId,state.activeId,state,rootPreparation?.read,observedPairs&&unchangedView);if(rootPreparation?.read.retainedRoot&&verifiedRetainedContinuations.get(retained)===rootPreparation.read.retainedRoot)rootPreparation.verifiedContinuation=rootPreparation.read.retainedRoot;}}catch(error){
      if(error.code!=='HISTORY_VERSION_MISMATCH'||error.message!=='Saved work identity does not match its complete project.')throw error;
      // Only the coherent stale-work defect is recoverable here. The full
      // inspection still checks all other bytes, identities, views and derived
      // obligations. Its original is preserved and never gains root authority.
      const facts=await inspectRetainedCheckpoint(jobId,state.activeId,state);
      if(facts.integrityValid||facts.measuredWorkSha256!==(workDigests.get(next)||historyWorkSha256(next))||facts.artifactManifestSha256!==historyArtifactsSha256(files))throw error;
      for(const issue of facts.issues)unusableRoots.add(issue.checkpointId);
      let recoveredView=view||await previousOverride();
      if(!recoveredView){
        const original=await metaGet(snapshotKey(jobId,state.activeId));
        if(!(original?.blob instanceof Blob)||original.blob.size!==facts.byteSize||await hash.sha256Bytes(original.blob)!==facts.snapshotSha256||hash.sha256Value((({blob,...descriptor})=>descriptor)(original))!==facts.descriptorSha256)throw storageError('The inspected saved view changed before recovery.','HISTORY_SNAPSHOT_INTEGRITY_FAILED');
        const {payload}=await readPackageJson(original.blob,{spoolArtifacts:false});recoveredView=payload.view;
      }
      recoveredView=rebaseHistoryView(next,recoveredView);
      await append(next,label||'Recovered current work',recoveredView);
    }
  }
  if(sessionId&&!state.sessions[sessionId]){
    if(!state.activeId)await append(prior||next,'Session start',view);
    state.sessions[sessionId]={checkpointId:state.activeId,startedAt:now()};
  }
  const active=state.entries.find(entry=>entry.id===state.activeId),viewChanged=view&&hash.sha256Value(view)!==(overriddenViewDigest(state)||active?.viewSha256);
  // A capture of the view the operator is still in (coalesceView) is saved as
  // the active version's current view and adds no entry. A plain save of that
  // same view is what retains it as an entry.
  if(viewChanged&&viewOnly&&coalesceView&&continuesReplaced&&historyCurrentViewAdmitted(state,active,digest(next),view,files,supersedesViewSha256)){
    // The same file-selection check and injected-failure point as a view
    // saved under its own entry.
    assertRecoveryViewFiles(jobId,view,files);fault('before-history-checkpoint');
    state.activeViewOverride=hash.sha256Value(view)===active.viewSha256?null:clone(view);
    // Nothing of the retained root changed: its certificate continues.
    if(rootPreparation?.read.retainedRoot&&!rootPreparation.candidate)rootPreparation.verifiedContinuation=rootPreparation.read.retainedRoot;
  }else if(!prior||digest(next)!==digest(prior)||viewChanged||pendingView&&overriddenViewDigest(state)&&viewOnly&&view&&!coalesceView)await append(next,label||historyLabel(next,prior),view);
  if(!state.activeId)await append(next,label||'Session start',view);
  state.title=String(next.job?.JOB_TITLE||'');state.activeRevision=Number(next.revision||0);state.removed=false;
  if(viewOnly)state.redo=retainedRedo;const metadataScope=scopedHistory(state);if(metadataScope)metadataScope.keepRedo=Boolean(viewOnly);reconcileRecoveryTransfers(state,next);state.generation=expectedGeneration+1;assertHistoryAccounting(state);
  assertDigestPair(next);
  return {state,expectedGeneration,snapshots,newFiles,...(rootPreparation?.candidate?{retainedRoot:rootPreparation.candidate}:{}),...(rootPreparation?.verifiedContinuation&&!rootPreparation.candidate&&!snapshots.length?{verifiedContinuation:rootPreparation.verifiedContinuation}:{})};
}
// A representation boundary, not a replacement for a caller's project,
// custody, candidate, generation, snapshot-absence or receipt checks. Preparation
// is registered only after each owner finishes its semantic History changes.
// The legacy backend observes the caller's value at the same write sites as
// before; no clone, canonical conversion or immutable-authority claim is added.
// A transaction reads one version of this directory and its pages. Each page's
// bytes are bound to its slot by the directory digest. Replacing a partially
// filled tail and publishing its directory use the same IndexedDB transaction.
const HISTORY_ENTRIES_PER_PAGE=64;
const LEGACY_HISTORY_PAGE_DIRECTORY='closed-loop-history-entries/1',HISTORY_PAGE_DIRECTORY='closed-loop-history-entries/2';
const HISTORY_ENTRY_NAMESPACE='historyEntries:v1:';
const observedHistoryLayouts=new WeakMap(),observedHistoryInputs=new WeakMap();
const getHistoryLayout=WeakMap.prototype.get.bind(observedHistoryLayouts),setHistoryLayout=WeakMap.prototype.set.bind(observedHistoryLayouts);
const getHistoryInputs=WeakMap.prototype.get.bind(observedHistoryInputs),setHistoryInputs=WeakMap.prototype.set.bind(observedHistoryInputs);

const historyPagePrefix=jobId=>HISTORY_ENTRY_NAMESPACE+String(jobId).length+':'+String(jobId)+':';
const invalidHistoryPages=()=>storageError('Retained History pages are missing or inconsistent. Original data is preserved.','HISTORY_PAGE_STORAGE_INVALID');

// Bind navigation metadata to the page digests it was derived from. Page reads
// can check this receipt without materializing every ancestor of the active ID.
function historyNavigationDigest(state,directory){
  if(directory.schema===HISTORY_METADATA_INDEX)return hash.sha256Value([state,directory.schema,directory.count,directory.activeIndex,directory.undoId,directory.fileCount,directory.sessionCount,directory.indexRoot,directory.metadata]);
  if(directory.schema===HISTORY_INDEXED)return hash.sha256Value([state,directory.schema,directory.count,directory.activeIndex,directory.undoId,directory.fileCount,directory.sessionCount,directory.indexRoot]);
  return hash.sha256Value([state.jobId,state.generation,state.activeId,directory.count,directory.activeIndex,
    directory.undoId,state.redo||[],state.compatibility?.observations||[],directory.indexRoot??directory.digests]);
}
// Each bounded index node is addressed by a job-local hash-prefix path and
// authenticated by its parent. A missing child in a verified branch proves
// absence. Paths overwritten in a publication are re-read in that transaction.
const HISTORY_INDEXED='closed-loop-history-entries/3',HISTORY_INDEX_NAMESPACE='historyIndex:v1:';
const historyIndexPrefix=id=>HISTORY_INDEX_NAMESPACE+String(id).length+':'+id+':';
const indexKeyPath=key=>hash.sha256Text(key);
const historyIndexes=new WeakMap(),scopedHistories=new WeakMap();
const savedIndex=WeakMap.prototype.get.bind(historyIndexes),saveIndex=WeakMap.prototype.set.bind(historyIndexes);
const scopedHistory=WeakMap.prototype.get.bind(scopedHistories),setScopedHistory=WeakMap.prototype.set.bind(scopedHistories);
function historyTrie(prefix,root=null){
  const records=new Map(),before=new Map(),changed=new Set();
  const digest=value=>hash.sha256Text(JSON.stringify(value));
  const getChild=(node,nibble)=>node.items.find(pair=>pair[0]===nibble)?.[1]||null;
  async function load(meta,path,expected){
    if(!expected)return null;
    if(records.has(path))return records.get(path);
    const key=prefix+path,row=await request(meta.get(key)),node=row?.value;
    if(row?.key!==key||!physicalExactKeys(node,['leaf','items'])||typeof node.leaf!=='boolean'||!Array.isArray(node.items)||
       node.items.length<1||node.items.length>(node.leaf&&path.length===64?0xffffffff:32)||digest(node)!==expected)throw invalidHistoryPages();
    const names=new Set();
    for(const pair of node.items){
      if(!physicalOwnArray(pair,2)||typeof pair[0]!=='string'||names.has(pair[0]))throw invalidHistoryPages();
      if(node.leaf?!indexKeyPath(pair[0]).startsWith(path):path.length>=64||!/^[0-9a-f]$/.test(pair[0])||typeof pair[1]!=='string'||!/^[0-9a-f]{64}$/.test(pair[1]))throw invalidHistoryPages();
      names.add(pair[0]);
    }
    records.set(path,node);before.set(path,expected);return node;
  }
  async function get(meta,key){
    const address=indexKeyPath(key);let path='',expected=root;
    while(expected){
      const node=await load(meta,path,expected);
      if(node.leaf)return node.items.find(pair=>pair[0]===key)?.[1];
      if(path.length>=64)throw invalidHistoryPages();
      const nibble=address[path.length];expected=getChild(node,nibble);path+=nibble;
    }
  }
  function save(path,node){
    node.items.sort((left,right)=>left[0]<right[0]?-1:left[0]>right[0]?1:0);
    records.set(path,node);changed.add(path);return digest(node);
  }
  // Reserve space for the checkpoint, view, page, and session keys when
  // bulk loading History. A full leaf can otherwise fan out into sixteen
  // writes on the very next ordinary save. Existing 32-key leaves remain
  // readable, and incremental inserts retain the same split threshold.
  function build(path,items,leafLimit=32){
    if(items.length<=leafLimit||path.length===64)return save(path,{leaf:true,items});
    const groups=new Map();
    for(const item of items){const nibble=indexKeyPath(item[0])[path.length];if(!groups.has(nibble))groups.set(nibble,[]);groups.get(nibble).push(item);}
    return save(path,{leaf:false,items:Array.from(groups,([nibble,batch])=>[nibble,build(path+nibble,batch,leafLimit)])});
  }
  function put(key,value){
    const address=indexKeyPath(key);
    function insert(path,expected){
      if(!expected)return build(path,[[key,value]]);
      const node=records.get(path);if(!node)throw invalidHistoryPages();
      if(node.leaf){
        const rows=node.items.slice(),slot=rows.findIndex(pair=>pair[0]===key);
        if(slot<0)rows.push([key,value]);else rows[slot]=[key,value];
        return build(path,rows);
      }
      const nibble=address[path.length],items=node.items.slice(),slot=items.findIndex(pair=>pair[0]===nibble);
      const pair=[nibble,insert(path+nibble,slot<0?null:items[slot][1])];
      if(slot<0)items.push(pair);else items[slot]=pair;
      return save(path,{leaf:false,items});
    }
    root=insert('',root);
  }
  function erase(key){
    const address=indexKeyPath(key);
    function remove(path){
      const node=records.get(path);if(!node)throw invalidHistoryPages();
      const name=node.leaf?key:address[path.length],slot=node.items.findIndex(pair=>pair[0]===name);
      if(slot<0)throw invalidHistoryPages();
      const items=node.items.slice(),child=node.leaf?null:remove(path+name);
      if(child)items[slot]=[name,child];else items.splice(slot,1);
      if(items.length)return save(path,{leaf:node.leaf,items});
      records.delete(path);changed.add(path);return null;
    }
    root=remove('');
  }
  async function walk(meta,visit){
    async function descend(path,expected){
      const node=await load(meta,path,expected);
      if(node.leaf){for(const [key,value]of node.items)visit(key,value);return;}
      for(const [nibble,child]of node.items){if(path.length>=64||!/^[0-9a-f]$/.test(nibble))throw invalidHistoryPages();await descend(path+nibble,child);}
    }
    if(root)await descend('',root);
  }
  return {get,put,erase,walk,before,records,changed,root:()=>root,build(items){root=items.length?build('',items,24):null;},
    async recheck(meta){
      for(const path of new Set([...before.keys(),...changed])){const expected=before.get(path),key=prefix+path,row=await request(meta.get(key));
        if(expected?row?.key!==key||digest(row.value)!==expected:row!==undefined&&row!==null)throw invalidHistoryPages();}
    },
    write(meta,previous=null){
      for(const path of changed){
        const value=records.get(path);
        if(!value)meta.delete(prefix+path);
        else if(previous?.get(path)!==digest(value))meta.put({key:prefix+path,value});
      }
      if(previous)for(const path of previous.keys())if(!records.has(path))meta.delete(prefix+path);
    }};
}
// Keep the ordinary directory bounded even when an operator has undone many
// changes or imported a large compatibility manifest. Metadata fragments use
// the same authenticated index and atomic recheck as checkpoint identities.
const HISTORY_METADATA_INDEX='closed-loop-history-entries/4';
const HISTORY_METADATA_FRAGMENT=512,HISTORY_METADATA_INLINE=8192;
const indexedSchema=d=>d?.schema===HISTORY_INDEXED||d?.schema===HISTORY_METADATA_INDEX;
const compactHistoryFields=new Set(['schema','jobId','generation','activeId','activeRevision','activeProjectSha256','removed','compressedProjectBytes','retainedFileBytes','entries','files','sessions']);
const detachedHistoryFields=new Set(['redo','activeViewOverride','title','transfers','commandReceipts']);
function largeHistoryHeader(state){
  let remaining=HISTORY_METADATA_INLINE;
  // Stop before walking entries, file/session dictionaries, or a large input.
  const seen=new WeakSet();
  function fits(value){
    if(typeof value==='string'){remaining-=value.length+2;return remaining>=0;}
    if(!value||typeof value!=='object'){remaining-=8;return remaining>=0;}
    if(seen.has(value))return true;
    seen.add(value);
    for(const key in value)if(Object.hasOwn(value,key)){
      remaining-=key.length+4;if(remaining<0||!fits(value[key]))return false;
    }
    return true;
  }
  for(const key of Object.keys(state))if(!compactHistoryFields.has(key)){
    remaining-=key.length+4;if(remaining<0||!fits(state[key]))return true;
  }
  return false;
}
function compactHistoryHeader(state){
  return Object.fromEntries(Object.entries(state).filter(([key])=>compactHistoryFields.has(key)).map(([key,value])=>[key,['entries','files','sessions'].includes(key)?null:value]));
}
// A document is an ordered stream of small value tokens. No intermediate
// string has to contain an entire draft, replacement project, or manifest.
function metadataDocument(writes,name,value){
  const prefix='m:'+name+':';let tokens=[],units=2,count=0;
  function flush(){if(tokens.length){writes.set(prefix+count++,JSON.stringify(tokens));tokens=[];units=2;}}
  function token(item){const size=JSON.stringify(item).length+1;if(units+size>HISTORY_METADATA_FRAGMENT)flush();tokens.push(item);units+=size;}
  function string(text){
    // Even six-character JSON escapes fit in one record at this width.
    const width=Math.floor((HISTORY_METADATA_FRAGMENT-16)/6);
    let offset=0;while(offset+width<text.length){token(['s',text.slice(offset,offset+width)]);offset+=width;}
    token(['S',text.slice(offset)]);
  }
  const stack=[{value,keys:null,offset:0}];
  while(stack.length){
    const frame=stack.at(-1),item=frame.value;
    if(typeof item==='string'){string(item);stack.pop();continue;}
    if(item===null||typeof item!=='object'){token(['v',item]);stack.pop();continue;}
    const array=Array.isArray(item);
    if(!frame.keys){frame.keys=Object.keys(item);token([array?'[':'{']);}
    if(frame.offset===frame.keys.length){token([array?']':'}']);stack.pop();continue;}
    const key=frame.keys[frame.offset++];if(!array)string(key);
    stack.push({value:item[key],keys:null,offset:0});
  }
  flush();writes.set(prefix+'length',count);
}
function historyMetadataDecoder(){
  const stack=[],string=[];let root,complete=false;
  function attach(value){
    const parent=stack.at(-1);
    if(!parent){if(complete)throw invalidHistoryPages();root=value;complete=true;return;}
    if(Array.isArray(parent.value)){parent.value.push(value);return;}
    if(parent.key===null){if(typeof value!=='string'||Object.hasOwn(parent.value,value))throw invalidHistoryPages();parent.key=value;return;}
    defineHistoryItem(parent.value,parent.key,value);parent.key=null;
  }
  return {
    fragment(text){
      if(typeof text!=='string'||text.length<1||text.length>HISTORY_METADATA_FRAGMENT)throw invalidHistoryPages();
      let tokens;try{tokens=JSON.parse(text);}catch{throw invalidHistoryPages();}
      if(!Array.isArray(tokens)||!tokens.length)throw invalidHistoryPages();
      for(const item of tokens){
        if(!Array.isArray(item)||!item.length||item.length>2)throw invalidHistoryPages();
        const [kind,value]=item;
        if(kind==='s'||kind==='S'){
          if(item.length!==2||typeof value!=='string')throw invalidHistoryPages();
          string.push(value);if(kind==='S'){attach(string.join(''));string.length=0;}
        }else{
          if(string.length)throw invalidHistoryPages();
          if(kind==='v'){
            if(item.length!==2||!(value===null||typeof value==='boolean'||Number.isFinite(value)))throw invalidHistoryPages();
            attach(value);
          }else if(kind==='{'||kind==='['){
            if(item.length!==1)throw invalidHistoryPages();
            const next=kind==='['?[]:{};attach(next);stack.push({value:next,key:null});
          }else if(kind==='}'||kind===']'){
            const last=stack.pop();
            if(item.length!==1||!last||last.key!==null||Array.isArray(last.value)!==(kind===']'))throw invalidHistoryPages();
          }else throw invalidHistoryPages();
        }
      }
    },
    value(){if(!complete||stack.length||string.length)throw invalidHistoryPages();return root;}
  };
}
function readMetadataDocument(items,name){
  const prefix='m:'+name+':',count=items.get(prefix+'length');
  if(!Number.isSafeInteger(count)||count<1||count>items.size)throw invalidHistoryPages();
  const decoder=historyMetadataDecoder();for(let i=0;i<count;i++)decoder.fragment(items.get(prefix+i));
  return decoder.value();
}
async function loadMetadataDocument(meta,trie,name,optional=false){
  const prefix='m:'+name+':',count=await trie.get(meta,prefix+'length');
  if(optional&&count===undefined)return;
  if(!Number.isSafeInteger(count)||count<1)throw invalidHistoryPages();
  const decoder=historyMetadataDecoder();for(let i=0;i<count;i++)decoder.fragment(await trie.get(meta,prefix+i));
  return decoder.value();
}
const metadataRecord=(kind,id)=>kind+'-'+hash.sha256Text(id);
function metadataView(view){return view?{sha256:hash.sha256Value(view),pending:Boolean(view.pendingMutation)}:null;}
function packHistoryMetadata(state,items,completeEntries=true){
  const template={};
  for(const [key,value]of Object.entries(state))defineHistoryItem(template,key,compactHistoryFields.has(key)||detachedHistoryFields.has(key)?null:value);
  for(const key of ['redo','activeViewOverride','title'])if(Object.hasOwn(state,key))metadataDocument(items,key,state[key]);
  const metadata={redoId:historyRedoId(state),redoArray:Array.isArray(state.redo),titleSha256:Object.hasOwn(state,'title')?hash.sha256Value(state.title):null,view:metadataView(state.activeViewOverride),transfers:0,commandReceipts:0,mapMask:0,opaqueTransfer:Boolean(state.transfers&&(typeof state.transfers!=='object'||Array.isArray(state.transfers))),latestComplete:completeEntries,cleanup:[],added:[],fields:Object.keys(state).filter(key=>detachedHistoryFields.has(key))};
  for(const name of ['transfers','commandReceipts']){
    if(state[name]&&typeof state[name]==='object'&&!Array.isArray(state[name]))metadata.mapMask|=name==='transfers'?1:2;
    else if(Object.hasOwn(state,name))defineHistoryItem(template,name,state[name]);
    for(const [id,value]of Object.entries(metadata.mapMask&(name==='transfers'?1:2)?state[name]:{}))metadataDocument(items,metadataRecord(name,id),{id,order:metadata[name]++,value});
  }
  metadataDocument(items,'template',template);
  if(completeEntries)state.entries.forEach((entry,index)=>items.set('m:latest:'+entry.projectSha256,index));
  for(const row of state.compatibility?.observations||[])items.set('m:unavailable:'+row.checkpointId,true);
  return metadata;
}
function unpackHistoryMetadata(header,details,items){
  const state=readMetadataDocument(items,'template');
  if(!state||typeof state!=='object'||Array.isArray(state))throw invalidHistoryPages();
  if(!verifiedValuesEqual(Object.keys(state).filter(key=>detachedHistoryFields.has(key)),details.fields))throw invalidHistoryPages();
  for(const key of details.added)if(!Object.hasOwn(state,key))defineHistoryItem(state,key,null);
  for(const [key,value]of Object.entries(header))defineHistoryItem(state,key,value);
  for(const name of ['title','redo','activeViewOverride'])if(Object.hasOwn(state,name))defineHistoryItem(state,name,readMetadataDocument(items,name));
  for(const name of ['transfers','commandReceipts'])if(details.mapMask&(name==='transfers'?1:2)){
    const ordered=[];
    for(const key of items.keys())if(key.startsWith('m:'+name+'-')&&key.endsWith(':length')){
      const ref=key.slice(2,-7),row=readMetadataDocument(items,ref);
      if(!row||typeof row.id!=='string'||metadataRecord(name,row.id)!==ref||!Number.isSafeInteger(row.order)||row.order<0||row.order>=details[name]||ordered[row.order])throw invalidHistoryPages();
      ordered[row.order]=[row.id,row.value];
    }
    if(ordered.length!==details[name]||ordered.includes(undefined))throw invalidHistoryPages();
    defineHistoryItem(state,name,Object.fromEntries(ordered));
  }
  const unavailable=new Set((state.compatibility?.observations||[]).map(row=>row.checkpointId));
  for(const id of unavailable)if(items.get('m:unavailable:'+id)!==true)throw invalidHistoryPages();
  for(const key of items.keys())if(key.startsWith('m:unavailable:')&&!unavailable.has(key.slice('m:unavailable:'.length)))throw invalidHistoryPages();
  if(historyRedoId(state)!==details.redoId||Array.isArray(state.redo)!==details.redoArray||(Object.hasOwn(state,'title')?hash.sha256Value(state.title):null)!==details.titleSha256||!verifiedValuesEqual(metadataView(state.activeViewOverride),details.view))throw invalidHistoryPages();
  return state;
}
function overriddenViewDigest(state){
  if(Object.hasOwn(state,'activeViewOverride'))return state.activeViewOverride?hash.sha256Value(state.activeViewOverride):null;
  return scopedHistory(state)?.row.historyPages.metadata?.view?.sha256||null;
}
async function prepareMetadataUpdates(meta,trie,state,scope,writes,removals){
  const old=scope.row.historyPages.metadata,metadata={...old,added:[...old.added]},changes=new Map(),created=new Set();
  const cleanup=new Map(old.cleanup.map(row=>[row.name,{...row}]));
  function added(name){if(!scope.metadataFields.has(name))created.add(name);}
  for(const name of ['title','redo','activeViewOverride']){
    if(!Object.hasOwn(state,name)||name==='redo'&&scope.keepRedo&&scope.metadataFields.has(name)&&old.redoArray)continue;
    const value=state[name];
    if(name==='activeViewOverride'){
      const receipt=metadataView(value);
      if(verifiedValuesEqual(receipt,old.view)&&scope.metadataFields.has(name))continue;
      metadata.view=receipt;
    }else if(name==='redo'){metadata.redoId=historyRedoId(state);metadata.redoArray=Array.isArray(value);}
    else if(name==='title'){const digest=hash.sha256Value(value);if(metadata.titleSha256===digest)continue;metadata.titleSha256=digest;}
    added(name);metadataDocument(changes,name,value);
    const countKey='m:'+name+':length',priorCount=await trie.get(meta,countKey);
    const extent=cleanup.get(name)?.extent??priorCount??0,live=changes.get(countKey);
    if(extent>live)cleanup.set(name,{name,live,extent});else cleanup.delete(name);
  }
  for(const name of ['transfers','commandReceipts'])if(Object.hasOwn(state,name)){
    added(name);metadata.mapMask|=name==='transfers'?1:2;
    for(const [id,value]of Object.entries(state[name]||{})){
      const ref=metadataRecord(name,id);
      const previous=await loadMetadataDocument(meta,trie,ref,true);
      if(previous&&(previous.id!==id||!Number.isSafeInteger(previous.order)||previous.order<0||previous.order>=old[name]))throw invalidHistoryPages();
      if(!previous||!verifiedValuesEqual(previous.value,value))metadataDocument(changes,ref,{id,order:previous?.order??metadata[name]++,value});
    }
  }
  // Clear a long redo or view immediately. Authenticate and reclaim at most
  // four superseded fragments per ordinary publication, in the same transaction.
  // A full publication removes every remaining tail with the old index.
  for(const row of cleanup.values()){
    while(row.extent>row.live&&removals.length<4){
      const key='m:'+row.name+':'+(--row.extent);
      if(typeof await trie.get(meta,key)!=='string')throw invalidHistoryPages();
      removals.push(key);
    }
    if(row.extent===row.live)cleanup.delete(row.name);
  }
  metadata.cleanup=[...cleanup.values()];
  for(const name of Object.keys(state))if(created.has(name))metadata.added.push(name);
  for(const [key,value]of changes)if(await trie.get(meta,key)!==value)writes.push([key,value]);
  return metadata;
}
function indexedDirectory(row){
  const d=row?.historyPages,state=row?.value;
  if(!indexedSchema(d))return false;
  const compact=d.schema===HISTORY_METADATA_INDEX;
  if(compact){
    const m=d.metadata;
    if(!physicalExactKeys(m,['redoId','redoArray','titleSha256','view','transfers','commandReceipts','mapMask','opaqueTransfer','latestComplete','cleanup','added','fields'])||!Array.isArray(m.added)||!Array.isArray(m.fields)||
       typeof m.opaqueTransfer!=='boolean'||typeof m.latestComplete!=='boolean'||!Array.isArray(m.cleanup)||m.cleanup.length>3||new Set(m.cleanup.map(row=>row?.name)).size!==m.cleanup.length||
       !m.cleanup.every(row=>physicalExactKeys(row,['name','live','extent'])&&['title','redo','activeViewOverride'].includes(row.name)&&Number.isSafeInteger(row.live)&&Number.isSafeInteger(row.extent)&&row.live>0&&row.extent>row.live)||
       !Number.isInteger(m.mapMask)||m.mapMask<0||m.mapMask>3||typeof m.redoArray!=='boolean'||!(m.titleSha256===null||/^[a-f0-9]{64}$/.test(m.titleSha256))||m.added.length>detachedHistoryFields.size||m.fields.length>detachedHistoryFields.size||![...m.added,...m.fields].every(key=>detachedHistoryFields.has(key))||
       ![m.transfers,m.commandReceipts].every(n=>Number.isSafeInteger(n)&&n>=0)||!(m.redoId===null||typeof m.redoId==='string')||
       !(m.view===null||physicalExactKeys(m.view,['sha256','pending'])&&/^[a-f0-9]{64}$/.test(m.view.sha256)&&typeof m.view.pending==='boolean')||
       !Object.keys(state||{}).every(key=>compactHistoryFields.has(key)))throw invalidHistoryPages();
  }
  if(!physicalExactKeys(row,['key','value','historyPages','updatedAt'])||typeof state?.jobId!=='string'||row.key!==historyKey(state.jobId)||
     state.entries!==null||state.files!==null||state.sessions!==null||
     !physicalExactKeys(d,['schema','count','activeIndex','undoId','indexRoot','fileCount','sessionCount','navigationSha256',...(compact?['metadata']:[])])||
     ![d.count,d.activeIndex,d.fileCount,d.sessionCount].every(n=>Number.isSafeInteger(n)&&n>=0)||d.activeIndex>=d.count||
     !/^[a-f0-9]{64}$/.test(d.indexRoot)||d.navigationSha256!==historyNavigationDigest(state,d))throw invalidHistoryPages();
  return true;
}
async function readIndexedBatch(meta,row,trie,index){
  const digest=await trie.get(meta,'p:'+index);
  if(typeof digest!=='string')throw invalidHistoryPages();
  const key=historyPagePrefix(row.value.jobId)+index,batch=await request(meta.get(key));
  const size=Math.min(HISTORY_ENTRIES_PER_PAGE,row.historyPages.count-index*HISTORY_ENTRIES_PER_PAGE);
  if(batch?.key!==key||!physicalOwnArray(batch.value,size)||digestHistoryEntries(batch.value)!==digest)throw invalidHistoryPages();
  return batch.value;
}
async function hydrateIndexedHistory(meta,row){
  indexedDirectory(row);
  const d=row.historyPages,trie=historyTrie(historyIndexPrefix(row.value.jobId),d.indexRoot),files=[],sessions=[],entries=[],catalog=new Map();
  await trie.walk(meta,(key,value)=>{
    if(catalog.has(key))throw invalidHistoryPages();
    catalog.set(key,value);
    if(key.startsWith('f:'))files.push([value.order,key.slice(2),value.value]);
    if(key.startsWith('s:'))sessions.push([value.order,key.slice(2),value.value]);
  });
  function mapping(rows,count){
    rows.sort((a,b)=>a[0]-b[0]);if(rows.length!==count||rows.some((r,i)=>r[0]!==i))throw invalidHistoryPages();
    return Object.fromEntries(rows.map(r=>[r[1],r[2]]));
  }
  for(let i=0;i<Math.ceil(d.count/HISTORY_ENTRIES_PER_PAGE);i++)entries.push(...await readIndexedBatch(meta,row,trie,i));
  if(entries[d.activeIndex]?.id!==row.value.activeId)throw invalidHistoryPages();
  const header=d.metadata?unpackHistoryMetadata(row.value,d.metadata,catalog):row.value;
  const logical={key:row.key,value:{...header,entries,files:mapping(files,d.fileCount),sessions:mapping(sessions,d.sessionCount)},updatedAt:row.updatedAt};
  const expected=new Map(),pageDigests=new Map();
  for(let i=0;i<entries.length;i++){
    const entry=entries[i],idKey='i:'+entry.id;
    if(expected.has(idKey))throw invalidHistoryPages();
    expected.set(idKey,i);expected.set('v:'+entry.viewSha256,true);expected.set('w:'+entry.projectSha256+'/'+entry.viewSha256,true);
    if(!entry.projectReference&&!nonactivatableHistoryEntry(logical.value,entry.id)&&!expected.has('r:'+entry.projectSha256))expected.set('r:'+entry.projectSha256,i);
  }
  if(d.metadata){
    const latest=new Map();entries.forEach((entry,index)=>latest.set('m:latest:'+entry.projectSha256,index));
    for(const [key,value]of catalog)if(key.startsWith('m:latest:')&&latest.get(key)!==value)throw invalidHistoryPages();
    if(d.metadata.latestComplete)for(const [key,value]of latest)if(catalog.get(key)!==value)throw invalidHistoryPages();
  }
  for(const [,key,value]of sessions)expected.set('z:'+value.checkpointId,true);
  for(let i=0;i<Math.ceil(d.count/HISTORY_ENTRIES_PER_PAGE);i++)pageDigests.set(i,catalog.get('p:'+i));
  const metadataSize=d.metadata?[...catalog.keys()].filter(key=>key.startsWith('m:')).length:0;
  if(expected.size+sessions.length+files.length+pageDigests.size+metadataSize!==catalog.size)throw invalidHistoryPages();
  for(const [key,value]of expected)if(catalog.get(key)!==value)throw invalidHistoryPages();
  setHistoryLayout(logical,d);saveIndex(d,{nodes:trie.before,pageDigests});
  return logical;
}
function storeFullIndexedHistory(meta,jobId,state,prior){
  const entries=state.entries,files=Object.entries(state.files),sessions=Object.entries(state.sessions);
  const prefix=historyPagePrefix(jobId),trie=historyTrie(historyIndexPrefix(jobId)),items=new Map();
  validateRecoveryManifest(state);
  for(let i=0;i<entries.length;i++){
    const entry=entries[i];items.set('i:'+entry.id,i);items.set('v:'+entry.viewSha256,true);items.set('w:'+entry.projectSha256+'/'+entry.viewSha256,true);
    if(!entry.projectReference&&!nonactivatableHistoryEntry(state,entry.id)&&!items.has('r:'+entry.projectSha256))items.set('r:'+entry.projectSha256,i);
  }
  for(let start=0;start<entries.length;start+=HISTORY_ENTRIES_PER_PAGE){
    const index=start/HISTORY_ENTRIES_PER_PAGE,batch=entries.slice(start,start+HISTORY_ENTRIES_PER_PAGE),digest=digestHistoryEntries(batch);
    items.set('p:'+index,digest);
    if((savedIndex(prior)?.pageDigests.get(index)??prior?.digests?.[index])!==digest)meta.put({key:prefix+index,value:batch});
  }
  files.forEach(([key,value],order)=>items.set('f:'+key,{value,order}));
  sessions.forEach(([key,value],order)=>{items.set('s:'+key,{value,order});items.set('z:'+value.checkpointId,true);});
  const metadata=prior?.metadata||largeHistoryHeader(state)?packHistoryMetadata(state,items):null;
  trie.build([...items]);
  trie.write(meta,savedIndex(prior)?.nodes);
  const header=metadata?compactHistoryHeader(state):{...state,entries:null,files:null,sessions:null},directory={schema:metadata?HISTORY_METADATA_INDEX:HISTORY_INDEXED,...(metadata?{metadata}:{}),count:entries.length,activeIndex:items.get('i:'+state.activeId),undoId:historyUndoId(state),indexRoot:trie.root(),fileCount:files.length,sessionCount:sessions.length};
  directory.navigationSha256=historyNavigationDigest(header,directory);
  const end=Math.ceil(entries.length/HISTORY_ENTRIES_PER_PAGE),oldEnd=prior?Math.ceil(prior.count/HISTORY_ENTRIES_PER_PAGE):0;
  for(let i=end;i<oldEnd;i++)meta.delete(prefix+i);
  meta.put({key:historyKey(jobId),value:header,historyPages:directory,updatedAt:now()});
}

function historyDirectory(row){
  if(!row||!Object.hasOwn(row,'historyPages'))return null;
  if(indexedDirectory(row))return row.historyPages;
  const directory=row.historyPages,state=row.value,legacy=directory?.schema===LEGACY_HISTORY_PAGE_DIRECTORY;
  const keys=['schema','count','digests','activeIndex','undoId'];if(!legacy)keys.push('navigationSha256');
  if(!physicalExactKeys(row,['key','value','historyPages','updatedAt'])||!state||state.entries!==null||
     typeof state.jobId!=='string'||row.key!==historyKey(state.jobId)||typeof row.updatedAt!=='string'||
     !physicalExactKeys(directory,keys)||(!legacy&&directory.schema!==HISTORY_PAGE_DIRECTORY)||
     !Number.isSafeInteger(directory.count)||directory.count<1||directory.count>0xffffffff||
     !Number.isSafeInteger(directory.activeIndex)||directory.activeIndex<0||directory.activeIndex>=directory.count||
     !(directory.undoId===null||typeof directory.undoId==='string')||
     !physicalOwnArray(directory.digests,Math.ceil(directory.count/HISTORY_ENTRIES_PER_PAGE))||
     !directory.digests.every(digest=>typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)))throw invalidHistoryPages();
  if(!legacy&&directory.navigationSha256!==historyNavigationDigest(state,directory))throw invalidHistoryPages();
  return directory;
}

// Keep native rows when partitioning would change structured-clone semantics.
// JSON text here identifies the page representation only. It does not replace
// canonical checkpoint digests or the complete verification of saved bytes.
function historyPageDomain(value,seen){
  const stack=[value];
  while(stack.length){
    const item=stack.pop();
    if(item===null||typeof item==='string'||typeof item==='boolean')continue;
    if(typeof item==='number'){if(!Number.isFinite(item)||Object.is(item,-0))return false;continue;}
    if(!item||typeof item!=='object'||seen.has(item))return false;
    const array=Array.isArray(item),prototype=Object.getPrototypeOf(item);
    if(array?!physicalOwnArray(item):prototype!==Object.prototype&&prototype!==null)return false;
    if(Object.getOwnPropertySymbols(item).length)return false;
    const keys=Object.keys(item);
    if(Object.getOwnPropertyNames(item).length!==keys.length+(array?1:0))return false;
    seen.add(item);
    for(const key of keys){
      const descriptor=Object.getOwnPropertyDescriptor(item,key);
      if(!descriptor||!Object.hasOwn(descriptor,'value'))return false;
      stack.push(descriptor.value);
    }
  }
  return true;
}
function digestHistoryEntries(entries){return hash.sha256Text(JSON.stringify(entries));}

async function readHistoryEntryPage(meta,row,index){
  const key=historyPagePrefix(row.value.jobId)+index,page=await request(meta.get(key));
  const count=Math.min(HISTORY_ENTRIES_PER_PAGE,row.historyPages.count-index*HISTORY_ENTRIES_PER_PAGE);
  if(!physicalExactKeys(page,['key','value'])||page.key!==key||!physicalOwnArray(page.value,count)||
     !historyPageDomain(page.value,new WeakSet())||digestHistoryEntries(page.value)!==row.historyPages.digests[index])throw invalidHistoryPages();
  return page.value;
}
async function hydrateHistoryPages(meta,row,forMutation=false){
  const directory=historyDirectory(row);
  if(!directory)return row;
  if(indexedSchema(directory))return hydrateIndexedHistory(meta,row);
  const entries=[];
  for(let index=0;index<directory.digests.length;index++){
    const batch=await readHistoryEntryPage(meta,row,index);
    if(forMutation)freezeHistoryEntries(batch);
    entries.push(...batch);
  }
  if(entries[directory.activeIndex]?.id!==row.value.activeId)throw invalidHistoryPages();
  const logical={key:row.key,value:{...row.value,entries},updatedAt:row.updatedAt};
  if(directory.schema===LEGACY_HISTORY_PAGE_DIRECTORY&&directory.undoId!==historyUndoId(logical.value))throw invalidHistoryPages();
  setHistoryLayout(logical,directory);
  if(forMutation)setHistoryInputs(logical.value,{raw:copyVerifiedTree(row),entries:Object.freeze(entries)});
  return logical;
}
// These descriptor objects came directly from verified IndexedDB pages in
// this operation. No exposed History list shares them.
function freezeHistoryEntries(batch){
  const stack=[batch];
  while(stack.length){
    const item=stack.pop();Object.freeze(item);
    for(const child of Object.values(item))if(child&&typeof child==='object')stack.push(child);
  }
}
async function readHistoryForMutation(jobId,selection=null){
  const tx=await openTransaction(META,'readonly'),meta=tx.objectStore(META),key=historyKey(jobId);
  try{
    const raw=assertLegacyHistoryCarrier(await request(meta.get(key)));
    if(raw&&raw.key!==key)throw invalidHistoryPages();
    if(selection&&indexedDirectory(raw)&&!raw.historyPages.metadata?.opaqueTransfer&&!nonactivatableHistoryEntry(raw.value,raw.value.activeId)){
      const state=await readIndexedScope(meta,raw,selection);
      if(!nonactivatableHistoryEntry(state,state.activeId)){await complete(tx);return state;}
    }
    const row=raw&&Object.hasOwn(raw,'historyPages')?await hydrateHistoryPages(meta,raw,true):(await readPhysicalStoredSource(tx,META,key,'value',raw)).logical;
    await complete(tx);return row?.value;
  }catch(error){try{tx.abort();}catch{}throw error;}
}
const defineHistoryItem=(target,key,value)=>Object.defineProperty(target,key,{value,writable:true,enumerable:true,configurable:true});
async function readIndexedScope(meta,row,{digests,sessionId,checkpointId=null,includeView=false,deliveryCommands=[],staleDigest=null}){
  indexedDirectory(row);
  const d=row.historyPages,trie=historyTrie(historyIndexPrefix(row.value.jobId),d.indexRoot),pages=new Map(),positions=new Map();
  const state={...row.value,entries:[],sessions:{},files:{}},scope={row,trie,pages,positions,state,knownFiles:new Set(),plan:null};
  async function batch(index){
    if(!pages.has(index))pages.set(index,await readIndexedBatch(meta,row,trie,index));
    return pages.get(index);
  }
  async function include(position){
    if(position===undefined)return null;
    if(!Number.isSafeInteger(position)||position<0||position>=d.count)throw invalidHistoryPages();
    const descriptor=(await batch(Math.floor(position/HISTORY_ENTRIES_PER_PAGE)))[position%HISTORY_ENTRIES_PER_PAGE];
    if(!positions.has(descriptor.id)){
      if(await trie.get(meta,'i:'+descriptor.id)!==position)throw invalidHistoryPages();
      positions.set(descriptor.id,position);state.entries.push(descriptor);
      if(descriptor.projectReference){
        const base=await include(await trie.get(meta,'i:'+descriptor.projectReference.checkpointId));
        if(!base||base.id!==descriptor.projectReference.checkpointId)throw invalidHistoryPages();
      }
    }
    return descriptor;
  }
  if((await include(d.activeIndex))?.id!==state.activeId)throw invalidHistoryPages();
  if(d.metadata){
    scope.metadataFields=new Set([...d.metadata.fields,...d.metadata.added]);scope.unavailable=new Set();
    if(d.metadata.view&&includeView&&(!checkpointId||checkpointId===state.activeId)){
      state.activeViewOverride=await loadMetadataDocument(meta,trie,'activeViewOverride');
      if(!verifiedValuesEqual(metadataView(state.activeViewOverride),d.metadata.view))throw invalidHistoryPages();
    }
    for(const id of deliveryCommands){
      const transfer=await loadMetadataDocument(meta,trie,metadataRecord('transfers',id),true);
      if(transfer){if(transfer.id!==id||!Number.isSafeInteger(transfer.order)||transfer.order<0||transfer.order>=d.metadata.transfers)throw invalidHistoryPages();
        defineHistoryItem(state.transfers??={},id,transfer.value);}
    }
  }
  if(staleDigest){
    let last=d.metadata?await trie.get(meta,'m:latest:'+staleDigest):undefined;
    if(last===undefined&&!d.metadata?.latestComplete){
      // Old directories have no latest-by-digest index. Read backwards until
      // the exact legacy findLast result is seen, retaining no traversed pages.
      for(let index=Math.ceil(d.count/HISTORY_ENTRIES_PER_PAGE)-1;index>=0&&last===undefined;index--){
        const page=await readIndexedBatch(meta,row,historyTrie(historyIndexPrefix(row.value.jobId),d.indexRoot),index);
        const offset=page.findLastIndex(entry=>entry.projectSha256===staleDigest);
        if(offset>=0)last=index*HISTORY_ENTRIES_PER_PAGE+offset;
      }
    }
    const selected=await include(last);
    if(selected&&selected.projectSha256!==staleDigest)throw invalidHistoryPages();
    scope.staleId=selected?.id??null;
  }
  if(checkpointId!==null)await include(await trie.get(meta,'i:'+checkpointId));
  for(const digest of new Set(digests)){
    const root=await include(await trie.get(meta,'r:'+digest));
    if(root&&(root.projectSha256!==digest||root.projectReference))throw invalidHistoryPages();
  }
  for(const observation of state.compatibility?.observations||[]){
    await include(await trie.get(meta,'i:'+observation.checkpointId));
    for(const issue of observation.issues||[])await include(await trie.get(meta,'i:'+issue.checkpointId));
  }
  for(const reference of Object.values(state.sourceArchiveReferences||{}))await include(await trie.get(meta,'i:'+reference.checkpointId));
  for(const source of Object.values(state.sourceArchives||{}))if(!state.sourceArchiveReferences?.[source.sha256])await readScopedFile(meta,scope,state,source.sha256);
  if(sessionId!==null){
    const session=await trie.get(meta,'s:'+sessionId);
    if(session)defineHistoryItem(state.sessions,sessionId,session.value);
  }
  if(d.count%HISTORY_ENTRIES_PER_PAGE)await batch(Math.floor(d.count/HISTORY_ENTRIES_PER_PAGE));
  if(d.metadata)for(const entry of state.entries)if(await trie.get(meta,'m:unavailable:'+entry.id))scope.unavailable.add(entry.id);
  state.entries.sort((a,b)=>positions.get(a.id)-positions.get(b.id));
  setScopedHistory(state,scope);scope.size=state.entries.length;
  return state;
}
async function readScopedFile(meta,scope,state,sha){
  if(!scope.knownFiles.has(sha)){
    const found=await scope.trie.get(meta,'f:'+sha);
    if(found)defineHistoryItem(scope.state.files,sha,found.value);
    scope.knownFiles.add(sha);
  }
  if(Object.hasOwn(scope.state.files,sha)&&!Object.hasOwn(state.files,sha))defineHistoryItem(state.files,sha,scope.state.files[sha]);
}
async function loadScopedFiles(state,keys){
  const scope=scopedHistory(state);if(!scope)return;
  const missing=[];
  for(const key of new Set(keys)){
    if(!scope.knownFiles.has(key))missing.push(key);
    else if(Object.hasOwn(scope.state.files,key)&&!Object.hasOwn(state.files,key))defineHistoryItem(state.files,key,scope.state.files[key]);
  }
  if(!missing.length)return;
  const tx=await openTransaction(META,'readonly'),meta=tx.objectStore(META);
  try{for(const key of missing)await readScopedFile(meta,scope,state,key);await complete(tx);}
  catch(error){try{tx.abort();}catch{}throw error;}
}
async function prepareIndexedAppend(meta,raw,scope,state){
  if(!verifiedValuesEqual(raw,scope.row))throw storageError('Project History changed in another tab.','STALE_HISTORY_REVISION');
  const original=scope.state,d=raw.historyPages,trie=scope.trie,created=state.entries.slice(scope.size),writes=[];
  const checkedPages=new Map();
  for(const index of scope.pages.keys())checkedPages.set(index,await readIndexedBatch(meta,raw,trie,index));
  if(!verifiedValuesEqual(state.entries.slice(0,scope.size),original.entries))throw invalidHistoryPages();
  const pages=new Map(),counts={files:d.fileCount,sessions:d.sessionCount};
  let total=d.count,undo=d.undoId,previous=original.entries.find(entry=>entry.id===(scope.detachedParent||original.activeId));
  for(const entry of created){
    if(entry.parentId!==previous.id||await trie.get(meta,'i:'+entry.id)!==undefined)throw invalidHistoryPages();
    writes.push(['i:'+entry.id,total]);
    for(const key of ['v:'+entry.viewSha256,'w:'+entry.projectSha256+'/'+entry.viewSha256]){
      if(await trie.get(meta,key)===undefined)writes.push([key,true]);
    }
    if(!entry.projectReference&&(await trie.get(meta,'r:'+entry.projectSha256))===undefined)writes.push(['r:'+entry.projectSha256,total]);
    const page=Math.floor(total/HISTORY_ENTRIES_PER_PAGE);
    if(!pages.has(page)){
      const previousDigest=await trie.get(meta,'p:'+page);
      if(total%HISTORY_ENTRIES_PER_PAGE){
        const existing=checkedPages.get(page)||await readIndexedBatch(meta,raw,trie,page);pages.set(page,existing.slice());
      }else{
        if(previousDigest!==undefined||await request(meta.get(historyPagePrefix(state.jobId)+page)))throw invalidHistoryPages();
        pages.set(page,[]);
      }
    }
    pages.get(page).push(entry);
    if(!scope.detachedParent&&(previous.workSha256||previous.projectSha256)!==(entry.workSha256||entry.projectSha256))undo=previous.id;
    previous=entry;total++;
  }
  for(const [page,batch]of pages)writes.push(['p:'+page,digestHistoryEntries(batch)]);
  for(const [key,value]of Object.entries(state.files))if(!Object.hasOwn(original.files,key)){
    if(!Number.isSafeInteger(value.byteSize)||value.byteSize<0||await trie.get(meta,'f:'+key)!==undefined)throw invalidHistoryPages();
    writes.push(['f:'+key,{order:counts.files++,value}]);
  }
  for(const [key,value]of Object.entries(state.sessions))if(!Object.hasOwn(original.sessions,key)){
    if(await trie.get(meta,'s:'+key)!==undefined)throw invalidHistoryPages();
    const start='z:'+value.checkpointId;await trie.get(meta,start);
    writes.push(['s:'+key,{order:counts.sessions++,value}],[start,true]);
  }
  let metadata=null;const removals=[];
  if(d.metadata)metadata=scope.detachedParent?d.metadata:await prepareMetadataUpdates(meta,trie,state,scope,writes,removals);
  else if(largeHistoryHeader(state)){
    const packed=new Map();metadata=packHistoryMetadata(state,packed,false);
    // The scoped file/session/entry arrays are placeholders in the template.
    // Their canonical contents are already authenticated in this same trie.
    for(const [key,value]of packed){if(await trie.get(meta,key)!==undefined)throw invalidHistoryPages();writes.push([key,value]);}
  }
  if(metadata){
    const latest=new Map();created.forEach((entry,index)=>latest.set('m:latest:'+entry.projectSha256,d.count+index));
    for(const [key,value]of latest){await trie.get(meta,key);writes.push([key,value]);}
  }
  for(const [key,value]of writes)trie.put(key,value);
  for(const key of removals)trie.erase(key);
  await trie.recheck(meta);
  const header=metadata?compactHistoryHeader(state):{...state,entries:null,files:null,sessions:null};
  const directory={schema:metadata?HISTORY_METADATA_INDEX:HISTORY_INDEXED,...(metadata?{metadata}:{}),count:total,activeIndex:created.length&&!scope.detachedParent?total-1:d.activeIndex,undoId:undo,indexRoot:trie.root(),fileCount:counts.files,sessionCount:counts.sessions};
  directory.navigationSha256=historyNavigationDigest(header,directory);
  scope.plan={pages,trie,header,directory,state:copyVerifiedTree(state)};
  return {key:raw.key,value:original,updatedAt:raw.updatedAt};
}
function publishIndexedAppend(meta,state,scope){
  const plan=scope.plan;
  if(!plan||!verifiedValuesEqual(plan.state,state))throw storageError('Prepared History changed during publication.','STALE_HISTORY_REVISION');
  const prefix=historyPagePrefix(state.jobId);
  for(const [index,batch]of plan.pages)meta.put({key:prefix+index,value:batch});
  plan.trie.write(meta);
  meta.put({key:historyKey(state.jobId),value:plan.header,historyPages:plan.directory,updatedAt:now()});
}

function copyHistoryBaseline(existing){
  if(scopedHistory(existing))return existing;
  const observed=getHistoryInputs(existing);
  if(!observed)return copyVerifiedTree(existing);
  return {...copyVerifiedTree({...existing,entries:null}),entries:observed.entries};
}
function copyHistoryForMutation(existing){
  const scope=scopedHistory(existing);
  if(scope){const copy=copyVerifiedTree(existing);setScopedHistory(copy,scope);return copy;}
  const observed=getHistoryInputs(existing);
  if(!observed)return clone(existing);
  const copy=clone({...existing,entries:null});
  copy.entries=existing.entries.slice();setHistoryInputs(copy,observed);
  return copy;
}
async function transactionHistoryForPublication(tx,jobId,state){
  const scope=scopedHistory(state);
  if(scope){const meta=tx.objectStore(META);return prepareIndexedAppend(meta,await request(meta.get(historyKey(jobId))),scope,state);}
  const observed=getHistoryInputs(state);
  if(!observed)return assertLegacyHistoryForJob(tx,jobId);
  const meta=tx.objectStore(META),raw=assertLegacyHistoryCarrier(await request(meta.get(historyKey(jobId))));
  if(!raw||!verifiedValuesEqual(raw,observed.raw))throw storageError('Project History changed in another tab.','STALE_HISTORY_REVISION');
  // Conversion authenticates the complete previous directory before installing
  // the compact index. Ordinary saves on the indexed layout check only their
  // actual page and trie read set above.
  return hydrateHistoryPages(meta,raw);
}
function dropHistoryEntryPages(meta,jobId,prior,from=0){
  for(let index=from;index<(prior?Math.ceil(prior.count/HISTORY_ENTRIES_PER_PAGE):0);index++)meta.delete(historyPagePrefix(jobId)+index);
}
function storeHistoryEntries(meta,jobId,state,prior){
  const scope=scopedHistory(state);if(scope){publishIndexedAppend(meta,state,scope);return;}
  if((state.entries.length>HISTORY_ENTRIES_PER_PAGE||Object.keys(state.files).length>HISTORY_ENTRIES_PER_PAGE||Object.keys(state.sessions).length>HISTORY_ENTRIES_PER_PAGE||indexedSchema(prior)||largeHistoryHeader(state))&&historyPageDomain(state,new WeakSet())){
    storeFullIndexedHistory(meta,jobId,state,prior);return;
  }
  if(indexedSchema(prior)){
    const visited=savedIndex(prior);if(!visited)throw invalidHistoryPages();
    for(const node of visited.nodes.keys())meta.delete(historyIndexPrefix(jobId)+node);
  }
  if(prior)dropHistoryEntryPages(meta,jobId,prior);
  meta.put({key:historyKey(jobId),value:state,updatedAt:now()});
}

const historyPublicationBackends=new WeakMap(),readHistoryPublicationBackend=WeakMap.prototype.get.bind(historyPublicationBackends),registerHistoryPublicationBackend=WeakMap.prototype.set.bind(historyPublicationBackends);
const legacyHistoryPublication=Object.freeze({
  installState(meta,jobId,state,prior){storeHistoryEntries(meta,jobId,state,prior);},
  installCatalog(meta,jobId,state,catalog){
    const plan=getCatalogPreparation(meta);if(plan){storeHistoryListing(meta,jobId,state,plan);return;}
    catalog[jobId]={jobId,title:state.title||'Saved project',activeId:state.activeId,activeRevision:state.activeRevision||0,removed:Boolean(state.removed)};
    meta.put({key:'recoveryCatalog',value:catalog,updatedAt:now()});
  }
});
function prepareHistoryPublication(prepared){registerHistoryPublicationBackend(prepared,legacyHistoryPublication);return prepared;}
function historyPublicationBackend(prepared){const backend=readHistoryPublicationBackend(prepared);if(!backend)throw storageError('History publication was not prepared by its owning operation.','HISTORY_PUBLICATION_NOT_PREPARED');return backend;}
const HISTORY_LISTING_NAMESPACE='historyListing:v1:',HISTORY_CATALOG_INLINE=64;
const historyCatalogPreparations=new WeakMap(),getCatalogPreparation=WeakMap.prototype.get.bind(historyCatalogPreparations),setCatalogPreparation=WeakMap.prototype.set.bind(historyCatalogPreparations);
const listingKey=jobId=>HISTORY_LISTING_NAMESPACE+jobId;
function validHistorySummary(row,id){
  return physicalExactKeys(row,['jobId','title','activeId','activeRevision','removed'])&&
    (typeof row.jobId==='string'||Number.isFinite(row.jobId))&&String(row.jobId)===id&&
    typeof row.title==='string'&&(row.activeId===null||typeof row.activeId==='string')&&
    Number.isSafeInteger(row.activeRevision)&&row.activeRevision>=0&&typeof row.removed==='boolean';
}
function catalogSize(root){
  if(!root||!Object.hasOwn(root,'historyListings'))return null;
  if(!physicalExactKeys(root,['key','historyListings','updatedAt'])||root.key!=='recoveryCatalog'||
     !Number.isSafeInteger(root.historyListings)||root.historyListings<1||typeof root.updatedAt!=='string')throw invalidHistoryPages();
  return root.historyListings;
}
async function readHistoryCatalog(meta,jobId){
  const root=await request(meta.get('recoveryCatalog')),size=catalogSize(root),id=String(jobId);
  if(size!==null){
    const key=listingKey(jobId),prior=await request(meta.get(key));
    if(prior&&(prior.key!==key||!validHistorySummary(prior.value,id)||!Number.isSafeInteger(prior.order)||prior.order<0||prior.order>=size))throw invalidHistoryPages();
    setCatalogPreparation(meta,{size,order:prior?.order??size,initial:null});return null;
  }
  const catalog=root?.value;
  if(catalog&&typeof catalog==='object'&&!Array.isArray(catalog)){
    const keys=Object.keys(catalog);
    if(keys.length>=HISTORY_CATALOG_INLINE&&keys.every(key=>validHistorySummary(catalog[key],key))){
      const prior=keys.indexOf(id);
      setCatalogPreparation(meta,{size:keys.length,order:prior<0?keys.length:prior,initial:keys.map((id,order)=>({key:listingKey(id),order,value:catalog[id]}))});
      return null;
    }
  }
  setCatalogPreparation(meta,null);return root;
}
function storeHistoryListing(meta,jobId,state,plan){
  if(plan.initial)for(const row of plan.initial)if(row.order!==plan.order)meta.put(row);
  const summary={jobId,title:state.title||'Saved project',activeId:state.activeId,activeRevision:state.activeRevision||0,removed:Boolean(state.removed)};
  meta.put({key:listingKey(jobId),order:plan.order,value:summary});
  if(plan.initial||plan.order===plan.size)meta.put({key:'recoveryCatalog',historyListings:Math.max(plan.size,plan.order+1),updatedAt:now()});
}
async function historyListingKeys(meta){
  const range=IDBKeyRange.bound(HISTORY_LISTING_NAMESPACE,'historyListing:v1;',false,true);
  return request(meta.getAllKeys(range));
}
async function readHistoryListings(meta,root){
  const size=catalogSize(root),keys=await historyListingKeys(meta);
  if(keys.length!==size)throw invalidHistoryPages();
  const ordered=new Array(size);
  for(let start=0;start<keys.length;start+=64){
    const batch=keys.slice(start,start+64),rows=await Promise.all(batch.map(key=>request(meta.get(key))));
    for(let i=0;i<rows.length;i++){
      const row=rows[i],id=batch[i].slice(HISTORY_LISTING_NAMESPACE.length);
      if(!physicalExactKeys(row,['key','order','value'])||row.key!==batch[i]||!Number.isSafeInteger(row.order)||row.order<0||row.order>=size||ordered[row.order]||!validHistorySummary(row.value,id))throw invalidHistoryPages();
      ordered[row.order]=[id,row.value];
    }
  }
  return {key:'recoveryCatalog',value:Object.fromEntries(ordered),updatedAt:root.updatedAt};
}
function installHistoryState(meta,prepared,jobId,state,prior){historyPublicationBackend(prepared).installState(meta,jobId,state,getHistoryLayout(prior));}
function installHistoryCatalog(meta,prepared,jobId,state,catalog){historyPublicationBackend(prepared).installCatalog(meta,jobId,state,catalog);}
async function commitHistory(tx,prepared){
  const meta=tx.objectStore(META),state=prepared.state,current=await transactionHistoryForPublication(tx,state.jobId,state);
  if(Number(current?.value?.generation||0)!==prepared.expectedGeneration)throw storageError('Project History changed in another tab. Reload the current version before continuing.','STALE_HISTORY_REVISION');
  for(const file of prepared.newFiles)meta.put({key:historyFileKey(state.jobId,file.sha256),value:{sha256:file.sha256,blob:file.blob},updatedAt:now()});
  for(const snapshot of prepared.snapshots){const key=snapshotKey(state.jobId,snapshot.id);if(await request(meta.get(key)))throw storageError('A retained version cannot be overwritten.','IMMUTABLE_HISTORY_CONFLICT');meta.put({key,value:snapshot,updatedAt:now()});}
  installHistoryState(meta,prepared,state.jobId,state,current);await updateRecoveryCatalog(meta,state,prepared);fault('during-history-write');
}
async function updateRecoveryCatalog(meta,state,prepared){
  const catalog=clone((await readHistoryCatalog(meta,state.jobId))?.value||{});
  installHistoryCatalog(meta,prepared,state.jobId,state,catalog);
}
async function listRecoverableProjects(){return Object.values(await metaGet('recoveryCatalog')||{});}
// Legacy rows are read in full. Persisted page directories let the picker read
// visible History in batches while preserving the selected checkpoint.
const HISTORY_PAGE_LIMIT=100,HISTORY_PAGE_CURSOR='closed-loop-history-page/1';
function historyPageEntry(state,entry,starts){
  if(!entry)return null;
  return {id:entry.id,label:entry.label,createdAt:entry.createdAt,stage:entry.stage,
    projectSha256:entry.projectSha256,workSha256:entry.workSha256,viewSha256:entry.viewSha256,
    sessionStart:starts?starts.has(entry.id):false,unavailable:nonactivatableHistoryEntry(state,entry.id)};
}
function historyPageState(jobId,state){
  if(state&&String(state.jobId)!==String(jobId))throw storageError('Saved History belongs to another project.','HISTORY_PAGE_SCOPE_CHANGED');
  return state||{schema:HISTORY_SCHEMA,jobId:String(jobId),entries:[],sessions:{},activeId:null,generation:0,redo:[]};
}
function historyPageFromState(jobId,state,{cursor=null,anchorId=null,selectedId=null,limit=cursor?.limit??HISTORY_PAGE_LIMIT,sessionId=null}={},paged=null){
  state=historyPageState(jobId,state);
  if(!Number.isSafeInteger(limit)||limit<1||limit>HISTORY_PAGE_LIMIT)throw storageError('History page size must be between 1 and 100.','HISTORY_PAGE_RANGE_INVALID');
  const entries=state.entries,total=paged?.total??entries.length,generation=Number(state.generation||0);
  if(!Number.isSafeInteger(generation)||generation<0)throw storageError('Saved History generation is invalid.','HISTORY_PAGE_STATE_INVALID');
  let offset=0;
  if(cursor){
    if(cursor.schema!==HISTORY_PAGE_CURSOR||cursor.jobId!==String(jobId))throw storageError('The History page belongs to another project.','HISTORY_PAGE_SCOPE_CHANGED');
    if(cursor.generation!==generation||cursor.entryCount!==total)throw storageError('Saved History changed. Reload its pages before choosing a version.','HISTORY_PAGE_STALE');
    if(cursor.limit!==limit||!Number.isSafeInteger(cursor.offset)||cursor.offset<0||cursor.offset%limit!==0||cursor.offset>=Math.max(1,total))throw storageError('History page cursor is invalid.','HISTORY_PAGE_RANGE_INVALID');
    offset=cursor.offset;
  }else {const anchor=anchorId??selectedId??state.activeId,index=paged?paged.position(anchor):entries.findIndex(entry=>entry.id===anchor);if(index>=0)offset=Math.floor((total-1-index)/limit)*limit;}
  const starts=paged?.starts??new Set(Object.values(state.sessions||{}).map(session=>session.checkpointId));
  const find=id=>paged?paged.lookup(id):entries.find(entry=>entry.id===id);
  const active=find(state.activeId),selectionId=selectedId??state.activeId??null,selected=find(selectionId);
  const pageEntries=[];for(let index=total-1-offset;index>=0&&pageEntries.length<limit;index--)pageEntries.push(historyPageEntry(state,paged?paged.at(index):entries[index],starts));
  const makeCursor=start=>({schema:HISTORY_PAGE_CURSOR,jobId:String(jobId),generation,entryCount:total,offset:start,limit});
  const overview={schema:state.schema,jobId:String(jobId),generation,total,activeId:state.activeId||null,
    activeProjectSha256:state.activeProjectSha256||null,activeRevision:state.activeRevision||0,
    activeViewOverride:state.activeViewOverride||null,activeEntry:historyPageEntry(state,active,starts),
    undoId:paged?paged.undoId:historyUndoId(state),redoId:paged&&Object.hasOwn(paged,'redoId')?paged.redoId:historyRedoId(state),
    sessionStartId:sessionId===null?null:state.sessions?.[sessionId]?.checkpointId||null};
  return {jobId:String(jobId),generation,total,offset,limit,entries:pageEntries,overview,
    selectedId:selectionId,selected:historyPageEntry(state,selected,starts),selectionMissing:selectionId!==null&&!selected,
    cursor:makeCursor(offset),newer:offset>0?makeCursor(Math.max(0,offset-limit)):null,older:offset+limit<total?makeCursor(offset+limit):null,
    readCost:paged?'PAGED_HISTORY_ENTRIES':'LEGACY_COMPLETE_HISTORY_ROW',integrityReceipt:false};
}
// The new carrier is intentionally readable only through this explicit branch.
// Legacy owners retain their refusal fence; no writer or pin/GC is activated.
async function readPrivateHistoryMetaRow(key,signal=null){
  if(signal?.aborted)throw storageError('History inspection was cancelled.','PRIVATE_HISTORY_READ_ABORTED');
  const tx=await openTransaction(META,'readonly'),abort=()=>{try{tx.abort();}catch{}};
  signal?.addEventListener('abort',abort,{once:true});
  try{if(signal?.aborted){abort();throw storageError('History inspection was cancelled.','PRIVATE_HISTORY_READ_ABORTED');}const row=await request(tx.objectStore(META).get(key));await complete(tx);if(signal?.aborted)throw storageError('History inspection was cancelled.','PRIVATE_HISTORY_READ_ABORTED');return row;}
  catch(error){try{tx.abort();}catch{}throw error;}finally{signal?.removeEventListener('abort',abort);}
}
function privateHistoryCatalogReader(){
  const nodes=globalThis.closedLoopLogicalNodes,bytes=globalThis.closedLoopBytePagesV2,catalog=globalThis.closedLoopHistoryCatalog;
  if(!nodes||!bytes||!catalog)throw storageError('This History storage reader is unavailable. Original data is preserved.','PRIVATE_HISTORY_STORAGE_UNSUPPORTED');
  const readPage=async(ref,{signal=null}={})=>{
    ref=nodes.captureReference(ref);const key='privatePage:v2:body:'+ref.id,row=await readPrivateHistoryMetaRow(key,signal);
    if(!row||!physicalExactKeys(row,['key','value','updatedAt'])||row.key!==key||typeof row.updatedAt!=='string')throw storageError('A private History page is missing or malformed.','PRIVATE_HISTORY_STORAGE_INVALID');
    return row.value;
  };
  const reader=nodes.createLogicalReader({hash,captureTextRoot:bytes.captureByteRoot,readNode:readPage,streamTextBytes:(root,{signal=null}={})=>bytes.streamExactBytes(root,{createDigest:hash.createSha256,signal,readPage:ref=>readPage(ref,{signal})})});
  return catalog.createHistoryCatalogReader({reader,readBinding:async(jobId,{signal=null}={})=>{
    const key=historyKey(jobId),row=await readPrivateHistoryMetaRow(key,signal);
    if(!row||!physicalExactKeys(row,['key','historyStorage','updatedAt'])||row.key!==key||typeof row.updatedAt!=='string'||!hasPrivateHistoryCarrier(row))throw storageError('The private History binding is unavailable or mixed with a legacy row.','PRIVATE_HISTORY_STORAGE_INVALID');
    return row.historyStorage;
  }});
}
// Keep just the visible pages and requested selections in a page read. Index
// searches for an off-page anchor stream old pages without retaining them.
async function readIndexedPage(meta,row,options){
  const d=historyDirectory(row),trie=historyTrie(historyIndexPrefix(row.value.jobId),d.indexRoot),pages=new Map(),positions=new Map(),selected=new Map(),starts=new Set();
  const state={...row.value,sessions:{}};
  async function page(index){
    if(!pages.has(index))pages.set(index,await readIndexedBatch(meta,row,trie,index));
    return pages.get(index);
  }
  for(const id of new Set([state.activeId,options.anchorId,options.selectedId])){
    if(id==null)continue;
    const pos=await trie.get(meta,'i:'+id);
    if(pos===undefined&&id!==state.activeId)continue;
    if(!Number.isSafeInteger(pos)||pos<0||pos>=d.count||id===state.activeId&&pos!==d.activeIndex)throw invalidHistoryPages();
    const entry=(await page(Math.floor(pos/HISTORY_ENTRIES_PER_PAGE)))[pos%HISTORY_ENTRIES_PER_PAGE];if(entry.id!==id)throw invalidHistoryPages();
    positions.set(id,pos);selected.set(id,entry);
  }
  if(options.sessionId!=null){
    const session=await trie.get(meta,'s:'+options.sessionId);if(session)defineHistoryItem(state.sessions,options.sessionId,session.value);
  }
  const anchor=options.anchorId??options.selectedId??state.activeId,limit=options.limit??options.cursor?.limit??HISTORY_PAGE_LIMIT;
  const offset=options.cursor?.offset??(positions.has(anchor)?Math.floor((d.count-1-positions.get(anchor))/limit)*limit:0);
  const visible=new Map();
  if(Number.isSafeInteger(limit)&&limit>0&&limit<=HISTORY_PAGE_LIMIT&&Number.isSafeInteger(offset)&&offset>=0&&offset<d.count){
    for(let index=d.count-1-offset;index>=Math.max(0,d.count-offset-limit);index--){
      visible.set(index,(await page(Math.floor(index/HISTORY_ENTRIES_PER_PAGE)))[index%HISTORY_ENTRIES_PER_PAGE]);
    }
  }
  const unavailable=new Set();
  for(const entry of [...visible.values(),...selected.values()]){
    if(await trie.get(meta,'z:'+entry.id))starts.add(entry.id);
    if(d.metadata&&await trie.get(meta,'m:unavailable:'+entry.id))unavailable.add(entry.id);
  }
  if(d.metadata){
    if(d.metadata.view){state.activeViewOverride=await loadMetadataDocument(meta,trie,'activeViewOverride');if(!verifiedValuesEqual(metadataView(state.activeViewOverride),d.metadata.view))throw invalidHistoryPages();}
    setScopedHistory(state,{unavailable});
  }
  return historyPageFromState(state.jobId,state,options,{total:d.count,undoId:d.undoId,...(d.metadata?{redoId:d.metadata.redoId}:{}),starts,position:id=>positions.get(id)??-1,lookup:id=>selected.get(id),at:index=>visible.get(index)});
}
async function readStoredHistoryPage(meta,row,options){
  if(indexedDirectory(row))return readIndexedPage(meta,row,options);
  const directory=historyDirectory(row),state=row.value,total=directory.count;
  if(directory.schema===LEGACY_HISTORY_PAGE_DIRECTORY){
    const logical=await hydrateHistoryPages(meta,row);
    return historyPageFromState(state.jobId,logical.value,options);
  }
  const wanted=new Set([options.anchorId,options.selectedId,state.activeId]);
  wanted.delete(null);wanted.delete(undefined);
  const positions=new Map(),selected=new Map(),activePage=Math.floor(directory.activeIndex/HISTORY_ENTRIES_PER_PAGE);
  const remember=(entries,page)=>{for(let i=0;i<entries.length;i++)if(wanted.delete(entries[i].id)){positions.set(entries[i].id,page*HISTORY_ENTRIES_PER_PAGE+i);selected.set(entries[i].id,entries[i]);}};
  const active=await readHistoryEntryPage(meta,row,activePage);
  if(active[directory.activeIndex%HISTORY_ENTRIES_PER_PAGE]?.id!==state.activeId)throw invalidHistoryPages();
  remember(active,activePage);
  for(let page=directory.digests.length-1;wanted.size&&page>=0;page--){
    if(page!==activePage)remember(await readHistoryEntryPage(meta,row,page),page);
  }
  const limit=options.limit??options.cursor?.limit??HISTORY_PAGE_LIMIT,anchor=options.anchorId??options.selectedId??state.activeId;
  const offset=options.cursor?.offset??(positions.has(anchor)?Math.floor((total-1-positions.get(anchor))/limit)*limit:0);
  const visible=new Map();
  if(Number.isSafeInteger(limit)&&limit>=1&&limit<=HISTORY_PAGE_LIMIT&&Number.isSafeInteger(offset)&&offset>=0&&offset<total){
    const first=Math.floor(Math.max(0,total-offset-limit)/HISTORY_ENTRIES_PER_PAGE),last=Math.floor((total-1-offset)/HISTORY_ENTRIES_PER_PAGE);
    for(let page=first;page<=last;page++)visible.set(page,page===activePage?active:await readHistoryEntryPage(meta,row,page));
  }
  return historyPageFromState(state.jobId,state,options,{
    total,undoId:directory.undoId,lookup:id=>selected.get(id),position:id=>positions.get(id)??-1,
    at:index=>visible.get(Math.floor(index/HISTORY_ENTRIES_PER_PAGE))[index%HISTORY_ENTRIES_PER_PAGE]
  });
}
async function readHistoryPage(jobId,options={}){
  const key=historyKey(jobId),tx=await openTransaction(META,'readonly'),meta=tx.objectStore(META);
  try{
    const row=await request(meta.get(key));
    if(hasPrivateHistoryCarrier(row)){await complete(tx);return privateHistoryCatalogReader().readPage(String(jobId),options);}
    if(row&&Object.hasOwn(row,'historyPages')){
      if(row.key!==key)throw invalidHistoryPages();
      const result=await readStoredHistoryPage(meta,row,options);await complete(tx);return result;
    }
    const source=await readPhysicalStoredSource(tx,META,key,'value',row);
    const result=historyPageFromState(String(jobId),source.logical?.value,options);await complete(tx);return result;
  }catch(error){try{tx.abort();}catch{}throw error;}
}
async function* streamHistoryEntryField(jobId,entryRef,field,{signal=null}={}){
  yield* privateHistoryCatalogReader().streamField(String(jobId),entryRef,field,{signal});
}
async function historyNavigationFacts(jobId,{checkpointId=null,viewSha256=null,expectedGeneration=null}={}){
  const tx=await openTransaction(META,'readonly'),meta=tx.objectStore(META),root=await request(meta.get(historyKey(jobId)));
  try{
    if(indexedDirectory(root)){
      const generation=root.value.generation;
      if(expectedGeneration!==null&&generation!==expectedGeneration)throw storageError('Saved History changed during navigation. Reload before continuing.','HISTORY_PAGE_STALE');
      const trie=historyTrie(historyIndexPrefix(jobId),root.historyPages.indexRoot),state=root.value;
      async function lookup(id){
        if(id===null)return null;const pos=await trie.get(meta,'i:'+id);if(pos===undefined)return null;
        if(!Number.isSafeInteger(pos)||pos<0||pos>=root.historyPages.count)throw invalidHistoryPages();
        const entry=(await readIndexedBatch(meta,root,trie,Math.floor(pos/HISTORY_ENTRIES_PER_PAGE)))[pos%HISTORY_ENTRIES_PER_PAGE];
        if(entry?.id!==id)throw invalidHistoryPages();return entry;
      }
      const active=await lookup(state.activeId),source=checkpointId===state.activeId?active:await lookup(checkpointId);
      if(!active)throw invalidHistoryPages();
      const hasView=viewSha256!==null&&await trie.get(meta,'v:'+viewSha256)===true;
      const hasSourceView=Boolean(source)&&hasView&&await trie.get(meta,'w:'+source.projectSha256+'/'+viewSha256)===true;
      if(root.historyPages.metadata){
        const unavailable=new Set();for(const entry of [active,source])if(entry&&await trie.get(meta,'m:unavailable:'+entry.id))unavailable.add(entry.id);
        setScopedHistory(state,{unavailable});
      }
      await complete(tx);
      return {jobId:String(jobId),generation,activeId:state.activeId,source:historyPageEntry(state,source),active:historyPageEntry(state,active),hasView,hasSourceView,readCost:'PAGED_HISTORY_ENTRIES',integrityReceipt:false};
    }
    await complete(tx);
  }catch(error){try{tx.abort();}catch{}throw error;}
  const state=historyPageState(jobId,await metaGet(historyKey(jobId))),generation=Number(state.generation||0);
  if(expectedGeneration!==null&&generation!==expectedGeneration)throw storageError('Saved History changed during navigation. Reload before continuing.','HISTORY_PAGE_STALE');
  const source=state.entries.find(entry=>entry.id===checkpointId),active=state.entries.find(entry=>entry.id===state.activeId);
  return {jobId:String(jobId),generation,activeId:state.activeId||null,source:historyPageEntry(state,source),active:historyPageEntry(state,active),
    hasView:viewSha256!==null&&state.entries.some(entry=>entry.viewSha256===viewSha256),
    hasSourceView:Boolean(source)&&viewSha256!==null&&state.entries.some(entry=>entry.projectSha256===source.projectSha256&&entry.viewSha256===viewSha256),
    readCost:'LEGACY_COMPLETE_HISTORY_ROW',integrityReceipt:false};
}

async function historyList(jobId){
  const state=await metaGet(historyKey(jobId));
  return state?{...state,undoId:historyUndoId(state),redo:(state.redo||[]).filter(id=>!nonactivatableHistoryEntry(state,id)),files:undefined,limits:HISTORY_LIMITS}:{schema:HISTORY_SCHEMA,jobId:String(jobId),entries:[],sessions:{},activeId:null,generation:0,redo:[],limits:HISTORY_LIMITS};
}
async function saveCheckpoint(jobId,{expectedProjectRevision,expectedStateSha256=null,view=null,label='Saved view',sessionId=null,operationId=null,coalesceView=false,supersedesViewSha256=null,supersedesView=null,typedDraft=null,[CHECKPOINT_PROGRESS]:checkpointProgress=null}={}){
  // Scroll/draft checkpoints use the existing transaction owner off the UI
  // thread; only the small view and resulting checkpoint identity cross it.
  if(useStoreWorker())return requestStoreWorker('SAVE_CHECKPOINT',[jobId,{expectedProjectRevision,expectedStateSha256,view,label,sessionId,...(coalesceView?{coalesceView:true,supersedesViewSha256,supersedesView,typedDraft}:{})}]);
  const verifiedRead=await readProjectForTransaction(jobId,CHECKPOINT_PAIR_READ),project=verifiedRead?.project;if(!project)throw storageError('The project is unavailable.','HISTORY_PROJECT_MISSING');
  let checkpointProject=project,checkpointDigest=project.projectSha256,prepared,checkpointId;
  if((expectedProjectRevision!==undefined&&Number(project.revision)!==Number(expectedProjectRevision))||(expectedStateSha256&&project.projectSha256!==expectedStateSha256)){
    // A stale tab may preserve its unsubmitted view against its exact retained
    // source. This does not activate that source or overwrite newer project data.
    // The digest names that source; a revision, when given, must still agree.
    const state=await readHistoryForMutation(jobId,{digests:expectedStateSha256?[expectedStateSha256]:[],staleDigest:expectedStateSha256,sessionId:null}),scope=scopedHistory(state);
    const source=expectedStateSha256&&(scope?state.entries.find(entry=>entry.id===scope.staleId):state?.entries.findLast(entry=>entry.projectSha256===expectedStateSha256));
    if(!view||!source)throw storageError('Project changed before its view could be saved.','STALE_PROJECT_REVISION');
    const saved=await readRetainedCheckpoint(jobId,source.id,state);
    if(expectedProjectRevision!==undefined&&Number(saved.project.revision)!==Number(expectedProjectRevision))throw storageError('The draft does not identify its original project revision.','HISTORY_VERSION_MISMATCH');
    const files=[...saved.artifacts],byId=new Map(files.map(row=>[row.artifactId,row]));
    for(const selection of Object.values(view.fileSelections||{}))for(const file of selection.files||[]){
      if(byId.has(file.artifactId))continue;
      const row=await getArtifact(file.artifactId);
      if(!row||row.jobId!==String(jobId))throw storageError('A departing draft file is unavailable.','HISTORY_FILE_INTEGRITY_FAILED');
      files.push(row);byId.set(row.artifactId,row);
    }
    checkpointProject=saved.project;checkpointDigest=saved.projectSha256;
    const historical={...state,activeId:source.id,activeProjectSha256:saved.projectSha256,activeViewOverride:null};
    if(scope){scope.detachedParent=source.id;setScopedHistory(historical,scope);}
    prepared=await prepareHistoryCommit(saved.project,saved.project,{label,view,artifactRows:files,baseState:historical,verifiedRead:{project:saved.project,digest:saved.projectSha256}});
    checkpointId=prepared.state.activeId;
    // Only append recovery contents. Selection, revision, Undo/Redo, sessions,
    // transfer receipts and the active view remain owned by the newer version.
    const appended=prepared.state;
    prepared.state={...state,entries:appended.entries,files:appended.files,compressedProjectBytes:appended.compressedProjectBytes,retainedFileBytes:appended.retainedFileBytes,generation:appended.generation};
    if(scope)setScopedHistory(prepared.state,scope);
    // The newer version's current view keeps the checkpoint it reserves.
    assertHistoryAccounting(prepared.state);
  }else{
    prepared=await prepareHistoryCommit(project,project,{label,view,sessionId,coalesceView,supersedesViewSha256,supersedesView,typedDraft,verifiedRead,verifiedIntegrity:[verifiedRead],checkpointRootRead:true,[IN_SESSION_HISTORY_PAIRS]:true});
    checkpointId=prepared.state.activeId;
  }
  prepareHistoryPublication(prepared);
  if(prepared.retainedRoot&&checkpointProject===project)return commitRootCheckpoint(jobId,project,verifiedRead,prepared,operationId,checkpointId,checkpointProgress);
  const tx=await openTransaction([PROJECTS,META],'readwrite');
  try{const row=await projectRowWithOperations(tx,jobId,verifiedRead);if(row?.projectSha256!==project.projectSha256)throw storageError('Project changed before its checkpoint could be saved.','STALE_PROJECT_REVISION');await commitHistory(tx,prepared);recordWorkerCommit(tx,operationId,checkpointProject,checkpointDigest,checkpointId);await complete(tx);if(checkpointProject===project&&unchangedVerifiedProject(verifiedRead,project,project.projectSha256))recentOperationalCommitRead=carryCapturedIntegrity({...verifiedRead,retainedRoot:prepared.verifiedContinuation&&rootCertificates.has(prepared.verifiedContinuation)?prepared.verifiedContinuation:undefined},verifiedRead);if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(jobId,prepared);return checkpointId;}catch(error){try{tx.abort();}catch{}throw error;}
}
async function beginHistorySession(sessionId){
  if(!sessionId)throw new Error('Application session identity is required.');
  const existing=await metaGet('recoverySession:'+sessionId);if(existing)return existing.checkpoints;
  const summaries=await listProjectSummaries(),checkpoints={},quarantinedProjects=[],selectedProject=await metaGet('selectedProject');
  for(const summary of summaries){const id=projectIdentity(summary);try{await saveCheckpoint(id,{sessionId,label:'Session start'});checkpoints[id]=(await readHistoryForMutation(id,{digests:[],sessionId})).sessions[sessionId].checkpointId;}catch(error){if(!['PROJECT_HASH_MISMATCH','PROJECT_REVISION_MISMATCH','PROJECT_INTEGRITY_FAILED','OPERATIONAL_STATE_INTEGRITY_FAILED'].includes(error.code))throw error;const preserved=(await listQuarantinedProjects()).filter(row=>row.jobId===id&&row.completeSnapshot);if(!preserved.length)throw error;quarantinedProjects.push({jobId:id,quarantineKey:preserved.at(-1).key,reason:error.code});}}
  // The empty initial view is durable too; new projects retain their own start.
  await metaPut('recoverySession:'+sessionId,{sessionId,startedAt:now(),selectedProject,checkpoints,quarantinedProjects});
  return checkpoints;
}
// Observation metadata belongs to an exact verified immutable root. A later
// view checkpoint may reference that root without changing its saved projection.
const recoveryProjectionBounds=new WeakMap();
// Roots whose current-definition compatibility passed strictly (no tolerated
// historical or legacy projection); only those may carry derived validation.
const strictlyCompatibleRoots=new WeakSet();
// This receipt covers one decoded body's successful static validation only.
// File hydration/custody still precede current derived validation. A changed
// body or a tolerated legacy static failure uses the complete ordinary path.
const recoveryBodyStaticIntegrity=new WeakMap();
function recordedProjectionObservation(project){
 const bound=recoveryProjectionBounds.get(project),observedAt=project.stages?.[2]?.gate?.checkedAt;
 const instant=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
 const observed=instant(observedAt),created=instant(bound);
 return Number.isFinite(observed)&&Number.isFinite(created)&&observed<=created&&created<=Date.now()?observedAt:null;
}
function historicalProjectionConsistent(project,error){
 const observationIssue='Application projection observations require a current refresh.';
 // A project that reached the proof and release stages also carries derived proof fields and a release record.
 // After time-limited readiness expires they differ from today's calculation exactly as its stage and job fields do.
 // The proof fields are projection output that the retained receipt binds. The release record is not, so it is
 // accepted only when it is the release the retained projection itself selected at Stage 27 (which the receipt binds).
 const releaseIssue=/^Current release determination \S+ does not match deterministic release calculation \S+\.$/;
 if(error?.code!=='PROJECT_INTEGRITY_FAILED'||!error.issues?.length||error.issues.some(issue=>issue!==observationIssue&&!releaseIssue.test(issue)&&!/^Application-derived canonical proof fields do not match deterministic recalculation\.$|^Application-derived job field .* does not match deterministic recalculation\.$|^Stage \d+ (?:status|derivedData|decision|decisionEvidence|gate) does not match deterministic recalculation\.$/.test(issue)))return false;
 const retainedRelease=()=>{const engine=globalThis.closedLoopWorkflowEngine,latest=(project.projectData?.releaseRecords||[]).filter(record=>record?.active!==false&&!record?.invalidatedBy).at(-1),selected=project.stages?.[27]?.derivedData||{};return Boolean(latest)&&String(engine.recordValue(latest,'DETERMINATION')||'')===String(selected.SELECTED_RELEASE_STATE||'')&&engine.recordId(latest,'releaseRecords')===String(selected.RELEASE_GATE_ID||'')&&String(latest.createdAt||'')===String(selected.DATE_AND_TIME||'');};
 if(error.issues.includes(observationIssue)&&Object.hasOwn(project.projectData,'applicationProjection')&&(!error.issues.some(issue=>releaseIssue.test(issue))||retainedRelease())&&globalThis.closedLoopWorkflowEngine.validateApplicationProjection(project,project,{useRetainedObservations:true}).valid)return true;
 const observedAt=recordedProjectionObservation(project);
 if(observedAt!==null&&validateProjectIntegrity(project,{projectionObservedAt:observedAt}).valid)return true;
 // Earlier versions stored repeated occurrences in the Stage 13 group field.
 // Recognize only that exact former calculation after byte identity and all
 // other canonical/projection checks; never modify the retained source here.
 if(!error.issues.includes('Stage 13 derivedData does not match deterministic recalculation.'))return false;
 const saved=project.stages?.[13]?.derivedData?.REPEATED_FAILURE_GROUPS;
 if(typeof saved!=='number')return false;
 const engine=globalThis.closedLoopWorkflowEngine,iterationId=engine.evaluateCrossRunComparison(project).iterationId,stability=engine.executionStability(project,iterationId);
 if(saved!==stability.repeatedDefectCount||saved===stability.repeatedFailureGroupCount)return false;
 const retained=project.projectData?.applicationProjection;
 if(retained?.receipt?.derivationId!==globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id||!validateProjectIntegrity(project,{verifyDerived:false}).valid)return false;
 const corrected=clone(project);corrected.stages[13].derivedData.REPEATED_FAILURE_GROUPS=stability.repeatedFailureGroupCount;
 // Bind only this counterfactual clone's one corrected output to its retained
 // observation epoch. The original receipt and stored project remain unchanged.
 const canonicalInput=engine.applicationProjectionInput(corrected,retained.observedAt,{observations:retained.inputObservations});
 corrected.projectData.applicationProjection.receipt=globalThis.closedLoopWorkflowSchema.createApplicationDerivationReceipt({derivationKey:'project.currentProjection',canonicalInput,sourceRecordHashes:canonicalInput.sourceBinding.records,output:engine.applicationProjectionOutput(corrected)});
 return validateProjectIntegrity(corrected).valid||(observedAt!==null&&validateProjectIntegrity(corrected,{projectionObservedAt:observedAt}).valid);
}
function assertRecoveryCompatibility(project){return withImportDigestScope(project,()=>assertRecoveryCompatibilityCurrent(project));}
function assertRecoveryCompatibilityCurrent(project){
  // The complete saved projection must agree with its canonical version, not
  // only stages labelled COMPLETE. Otherwise an older permissive import can
  // re-enter through History, Undo/Redo or a nested backup checkpoint.
  const staticIntegrity=recoveryBodyStaticIntegrity.get(project);recoveryBodyStaticIntegrity.delete(project);
  const currentDefinition=project.projectData?.applicationProjection?.receipt?.derivationId===globalThis.closedLoopWorkflowSchema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id;
  try{
    if(currentDefinition&&unchangedVerifiedProject(staticIntegrity,project,staticIntegrity?.digest)){
      const issues=derivedProjectIntegrityIssues(project);
      if(issues.length)throw Object.assign(storageError(`Canonical project integrity validation failed: ${issues.join(' | ')}`,'PROJECT_INTEGRITY_FAILED'),{issues});
    }else assertProjectIntegrity(project);
    strictlyCompatibleRoots.add(project);
  }catch(error){
    if(projectionActivationRequired(project)||legacyExpectedVarianceSources(project).length){
      const verifyProjection=Object.hasOwn(project.projectData||{},'applicationProjection');
      try{assertProjectIntegrity(project,{verifyDerived:false,verifyProjection});}catch(canonicalError){if(!legacyJobPointerProjection(project,{verifyDerived:false,verifyProjection}))throw canonicalError;}return;
    }
    if(historicalProjectionConsistent(project,error)||legacyJobPointerProjection(project))return;
    if(error.code!=='PROJECT_INTEGRITY_FAILED')throw error;
    throw Object.assign(storageError('The saved project projection does not match its canonical records. The current version and saved history are preserved. Restore a compatible backup.','HISTORY_VERSION_INCOMPATIBLE'),{issues:error.issues});
  }
}
async function retainedCheckpointReaders(jobId,checkpointId,state=null){
  const manifest=state||await metaGet(historyKey(jobId));
  if(!manifest)throw storageError('That retained project history is unavailable.','HISTORY_VERSION_UNAVAILABLE');
  validateRecoveryManifest(manifest);
  const byId=new Map(manifest.entries.map(entry=>[entry.id,entry]));
  const readSnapshot=async id=>{
    const retained=byId.get(id);
    if(!retained)throw storageError('A saved version depends on an unretained project body.','HISTORY_VERSION_MISMATCH');
    const entry=await metaGet(snapshotKey(jobId,id));if(!entry)return null;
    const {blob,...record}=entry,descriptor=historyRecordForm(record),expected=historyStateForm(retained);
    if(entry.id!==id||hash.sha256Value(descriptor)!==hash.sha256Value(expected))throw storageError('Stored snapshot identity does not match the selected retained version.','HISTORY_VERSION_MISMATCH');
    if(Object.hasOwn(retained,'projectPartsSha256')){await loadScopedFiles(manifest,historyPartFiles(record.projectParts).map(part=>part.sha256));assertHistoryPartsRetained(manifest,record.projectParts);assertHistoryVersionProjectBytes(record);}
    return entry;
  };
  return {manifest,readSnapshot};
}
async function readRetainedCheckpoint(jobId,checkpointId,state=null,rootRead=null,observedPairs=false){
  const {manifest,readSnapshot}=await retainedCheckpointReaders(jobId,checkpointId,state);
  const entry=await readSnapshot(checkpointId),descriptor=entry?.projectReference?manifest.entries.find(row=>row.id===entry.projectReference.checkpointId):manifest.entries.find(row=>row.id===checkpointId);
  const proof=rootRead?.retainedRoot,reuse=descriptor&&rootRead&&usableRootContinuation(proof,rootRead,descriptor);
  if(!reuse){
    // A cold retained root can still equal the private pair measured by this
    // checkpoint's fresh operational read. A missing root certificate never
    // creates a pair, and a different historical version stays wholly cold.
    let measuredPair=null;
    try{
      const pair=rootRead?.checkpointDigestPair;
      if(rootRead?.readPurpose===CHECKPOINT_PAIR_READ&&rootRead.current===true&&pair&&
        entry?.projectSha256===pair.projectSha256&&entry?.workSha256===pair.workSha256&&
        descriptor?.projectSha256===pair.projectSha256&&descriptor?.workSha256===pair.workSha256&&
        rootRead.digest===pair.projectSha256&&unchangedVerifiedProject(rootRead,rootRead.project,rootRead.digest)&&checkpointPairMatches(pair,rootRead.project))measuredPair=pair;
    }catch{} // Ineligible computation keeps the original decoder/error order.
    if(!measuredPair)return decodeCheckpoint(jobId,entry,undefined,readSnapshot,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,observedPairs);
    // The decoder still reads/authenticates every byte and compares this pair
    // with the actual parsed root before using either digest. All static,
    // current compatibility, artifact, view and source checks remain in place.
    const saved=await decodeCheckpoint(jobId,entry,undefined,readSnapshot,new Map(),new Map(),null,null,null,null,measuredPair,null,null,observedPairs);
    // Match append's existing post-await boundary: no exposed current value or
    // changed primitive can retain a borrowed digest after full validation.
    if(!checkpointPairMatches(measuredPair,rootRead.project)||!checkpointPairMatches(measuredPair,saved.project))throw storageError('Checkpoint digest input changed during verification.','HISTORY_VERSION_MISMATCH');
    return saved;
  }
  // The root certificate supplies computation and, under its recorded
  // validators, validation; never byte custody. Reread and hash each
  // referenced part in this read.
  // A write certificate's first check restores, rereads and hashes every part.
  // Its parts are the certificate's record parts, which matched this entry above.
  if(proof.descriptor.projectParts&&!unverifiedWriteRoots.has(proof)){
    assertHistoryProjectParts(proof.descriptor.projectParts);const checked=new Map();
    if(Object.hasOwn(descriptor,'projectPartsSha256')){await loadScopedFiles(manifest,historyPartFiles(proof.descriptor.projectParts).map(part=>part.sha256));assertHistoryPartsRetained(manifest,proof.descriptor.projectParts);}
    for(const part of historyPartFiles(proof.descriptor.projectParts)){
      if(checked.has(part.sha256)){if(checked.get(part.sha256)!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');continue;}
      const file=await metaGet(historyFileKey(jobId,part.sha256));
      if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await hash.sha256Bytes(file.blob)!==part.sha256)throw storageError('Saved project contents are missing or corrupt. The current version is preserved.','HISTORY_FILE_INTEGRITY_FAILED');
      checked.set(part.sha256,part.byteSize);
    }
  }
  const privateParts=new Map();importDigestHolders.set(privateParts,{scope:null,attempted:true,privateRead:true});
  let body;try{body=await readCheckpointBody(jobId,entry,readSnapshot,new Map(),false,undefined,privateParts,null,null,proof);}finally{importDigestHolders.delete(privateParts);}
  // A certificate whose validators are unchanged carries this exact root's
  // static validation. Its strict derived validation (and legacy prompt-context
  // hydration) is carried only for a checkpoint with the root's own artifact
  // inventory, the context it ran under; otherwise it is validated here.
  // Artifacts, view and source bindings are still verified here, and the
  // continuation and validators are re-proven afterwards.
  const staticCarried=body.project===proof.project&&Boolean(proof.validators)&&rootValidatorsUnchanged(proof.validators),certified=staticCarried&&proof.derivedVerified===true&&Date.now()>=proof.derivedAt&&body.artifactManifestSha256===proof.descriptor.artifactManifestSha256;
  if(staticCarried&&!certified)recoveryBodyStaticIntegrity.set(proof.project,{kind:VERIFIED_PROJECT_INTEGRITY,project:proof.project,digest:proof.projectSha256,snapshot:proof.snapshot});
  // In-session pairs: a write certificate's own version carries the write's
  // derivation (no derived check); any other version is derived once more.
  const pairs=!observedPairs||certified?false:!writeDerivations.has(proof)||(staticCarried&&body.artifactManifestSha256===proof.descriptor.artifactManifestSha256&&writeDerivations.get(proof));
  const saved=await validateCheckpointArtifacts(jobId,body,sha=>metaGet(historyFileKey(jobId,sha)),null,null,null,certified,pairs);
  if(!usableRootContinuation(proof,rootRead,descriptor))throw storageError('Retained checkpoint computation changed during verification.','HISTORY_VERSION_MISMATCH');
  // Validators replaced during this read: validate under the current ones now.
  if(staticCarried&&!rootValidatorsUnchanged(proof.validators)){recoveryBodyStaticIntegrity.delete(saved.project);await hydrateLegacyRunPromptContexts(saved.project,saved.artifacts);withVerifiedRecoveryCustody(saved.artifacts,()=>assertRecoveryCompatibility(saved.project));if(!usableRootContinuation(proof,rootRead,descriptor))throw storageError('Retained checkpoint computation changed during verification.','HISTORY_VERSION_MISMATCH');}
  verifiedRetainedContinuations.set(saved,proof);
  return saved;
}
// The continuation a no-append preparation re-proved for its retained
// checkpoint, keyed by that private read result; the ordinary commit path may
// keep publishing it because nothing it writes changes the certified root.
const verifiedRetainedContinuations=new WeakMap();
// A private diagnostic observation, never a saved-version activation receipt.
// Every existing check still runs; only one coherent stale work preimage may
// be retained as an issue while the remaining full validation completes.
async function inspectRetainedCheckpoint(jobId,checkpointId,state=null,readFile=sha=>metaGet(historyFileKey(jobId,sha)),snapshotReader=null,verifiedParts=new Map(),verifiedByteDigests=null){
  const readers=await retainedCheckpointReaders(jobId,checkpointId,state),readSnapshot=snapshotReader||readers.readSnapshot,entry=await readSnapshot(checkpointId);
  const inspection={issues:[],workFacts:new Map(),bodies:new Map()};
  const body=await readCheckpointBody(jobId,entry,readSnapshot,new Map(),false,readFile,verifiedParts,verifiedByteDigests,inspection);
  let checked;
  for(const [id,materialized] of inspection.bodies){
    const full=await validateCheckpointArtifacts(jobId,materialized,readFile,verifiedByteDigests,null,null);
    if(id===entry.id)checked=full;
  }
  const fact=inspection.workFacts.get(entry.id);
  // Do not expose a decoded project, view or eligible-root cache. Facts retain
  // original declarations separately from actual measured source identities.
  return {checkpointId:entry.id,activationPermitted:false,integrityValid:inspection.issues.length===0,
    issues:inspection.issues.map(issue=>({...issue})),snapshotSha256:entry.sha256,
    byteSize:entry.byteSize,descriptorSha256:hash.sha256Value((({blob,...descriptor})=>descriptor)(entry)),
    projectSha256:body.projectSha256,declaredWorkSha256:body.workSha256,
    measuredWorkSha256:fact.measuredWorkSha256,artifactManifestSha256:historyArtifactsSha256(checked.artifacts),
    viewSha256:hash.sha256Value(body.view),artifactCount:checked.artifacts.length};
}
// importProofs: the proof operation of importPackage, its only caller with it.
async function readCheckpointBody(jobId,entry,readSnapshot,validatedRoots=new Map(),inlineOnly=false,readFile=sha=>metaGet(historyFileKey(jobId,sha)),verifiedParts=new Map(),verifiedByteDigests=null,inspection=null,rootContinuation=null,measuredPair=null,rootBytes=null,importProofs=null){
  // In the store worker, a strict pass below mints this snapshot's root proof
  // under the digest primitives and natives captured before any byte is read.
  const proofInputs=HISTORY_ROOT_PROOFS&&!inspection?captureHistoryProofInputs():null;
  if(!entry?.blob||entry.blob.size!==Number(entry.byteSize)||(consumeCheckpointByteObservation(entry,rootBytes)||await historyBlobSha256(entry.blob,verifiedByteDigests))!==entry.sha256)throw storageError('This saved version is missing or corrupt. The current project is preserved.','HISTORY_SNAPSHOT_INTEGRITY_FAILED');
  // A certified, byte-verified root carries the envelope its stored bytes
  // decode to (certifiedRootEnvelope). It is bound by every check below; if
  // any disagrees, the stored bytes are decoded exactly as without it.
  const carried=certifiedRootEnvelope(entry,validatedRoots,inspection,rootContinuation);
  if(carried)try{return await bindCheckpointBody(carried,true);}catch{/* Decode the stored bytes; their own outcome stands. */}
  const {payload,fileContents}=await readPackageJson(entry.blob,{spoolArtifacts:false}),{packageSha256,...body}=payload;
  // The credential fact a proof of these bytes carries, classified here
  // (decodedCredentialFact), before any replaceable code receives a part of
  // the decoded value: the cold export classifies its own decode, which no
  // hook ever sees.
  const credential=proofInputs?decodedCredentialFact(payload):null;
  // For a version with parts and a declared projectBytes, the preimage digest
  // also measures the decoded skeleton's canonical length
  // (measuredCanonicalChunks), which the cold check of that projectBytes below
  // uses in place of a second walk. From this digest to that check, a read
  // without a write continuation runs only bindCheckpointBody's synchronous
  // identity checks, none of which reads the skeleton: parser-owned plain JSON
  // data that only this read holds. A write continuation can first hand the
  // decoded body to its certificate's byte comparison (writeRootBytesVerified),
  // so such a read measures nothing. Nor does a read with a measured pair:
  // its restored project may skip the digest pass that measures the restored
  // length, so this check is its only projectBytes check and walks.
  const hashedSkeleton=!rootContinuation&&!measuredPair&&Object.hasOwn(body,'projectBytes')&&body.projectParts?{}:null;
  if(await hash.sha256Chunks(packageJsonChunks(body,fileContents,hashedSkeleton))!==packageSha256)throw storageError('Saved project identity or contents do not match the checkpoint.','HISTORY_VERSION_MISMATCH');
  return bindCheckpointBody(body,false,credential,hashedSkeleton);
  async function bindCheckpointBody(body,carried,credential=null,measured=null){
  if(body.schema!==HISTORY_SCHEMA||body.id!==entry.id||body.jobId!==String(jobId)||body.projectSha256!==entry.projectSha256||body.parentId!==entry.parentId||body.label!==entry.label||body.createdAt!==entry.createdAt||Number(body.view?.activeStage)!==Number(entry.stage)||!Array.isArray(body.artifacts))throw storageError('Saved project identity or contents do not match the checkpoint.','HISTORY_VERSION_MISMATCH');
  if(hash.sha256Value(body.projectReference||null)!==hash.sha256Value(entry.projectReference||null))throw storageError('Saved project reference does not match its checkpoint.','HISTORY_VERSION_MISMATCH');
  if(body.projectBytes!==entry.projectBytes||Object.hasOwn(body,'projectBytes')&&(body.projectReference||!Number.isSafeInteger(body.projectBytes)||body.projectBytes<=0))throw storageError('Saved project identity or contents do not match the checkpoint.','HISTORY_VERSION_MISMATCH');
  assertHistoryVersionProjectBytes(body,'Saved project identity or contents do not match the checkpoint.');
  if(Object.hasOwn(entry,'projectPartsSha256')?Object.hasOwn(entry,'projectParts')||!body.projectParts||hash.sha256Value(body.projectParts)!==entry.projectPartsSha256:hash.sha256Value(body.projectParts||null)!==hash.sha256Value(entry.projectParts||null))throw storageError('Saved project contents do not match their checkpoint.','HISTORY_VERSION_MISMATCH');
  let project=body.project,verifiedProjectSha256,verifiedWorkSha256,proofBasis=null;
  if(body.projectReference){
    const reference=body.projectReference;
    if(inlineOnly||Object.hasOwn(body,'project')||body.projectParts||reference.schema!==HISTORY_PROJECT_REFERENCE||Object.keys(reference).some(key=>!['schema','checkpointId','snapshotSha256'].includes(key))||typeof reference.checkpointId!=='string'||!reference.checkpointId||reference.checkpointId===entry.id||!/^[a-f0-9]{64}$/.test(reference.snapshotSha256||''))throw storageError('Saved project reference is not a supported inline-body reference.','HISTORY_VERSION_MISMATCH');
    let base=validatedRoots.get(reference.checkpointId);
    // An export marks a root it re-bound to its proof (proven) in place of
    // the decoded project; the reference checks below are the same.
    if(!base?.project&&!base?.proven){
      const retained=await readSnapshot(reference.checkpointId);
      if(!retained)throw storageError('The retained project body required by this checkpoint is unavailable.','HISTORY_PROJECT_REFERENCE_UNAVAILABLE');
      if(retained.projectReference||retained.id!==reference.checkpointId||retained.sha256!==reference.snapshotSha256||retained.projectSha256!==body.projectSha256)throw storageError('Saved project reference identifies incompatible retained contents.','HISTORY_VERSION_MISMATCH');
      const decoded=await readCheckpointBody(jobId,retained,readSnapshot,validatedRoots,true,readFile,verifiedParts,verifiedByteDigests,inspection,rootContinuation,measuredPair,null,importProofs);
      base={snapshotSha256:retained.sha256,project:decoded.project,projectSha256:decoded.projectSha256,workSha256:inspection?.workFacts.get(retained.id)?.measuredWorkSha256||decoded.workSha256||historyWorkSha256(decoded.project)};if(!inspection?.issues.length)validatedRoots.set(reference.checkpointId,base);
    }
    if(base.snapshotSha256!==reference.snapshotSha256||base.projectSha256!==body.projectSha256)throw storageError('Saved project reference does not match its verified project body.','HISTORY_VERSION_MISMATCH');
    project=base.project;verifiedProjectSha256=base.projectSha256;verifiedWorkSha256=base.workSha256;proofBasis={kind:'reference'};
  }else{
    const verifiedRoot=validatedRoots.get(entry.id);
    if(verifiedRoot){
      if(verifiedRoot.snapshotSha256!==entry.sha256||verifiedRoot.projectSha256!==body.projectSha256)throw storageError('Saved project root does not match its verified bytes.','HISTORY_VERSION_MISMATCH');
      // A previous materialization may have been released. Reconstruct it
      // from this same verified snapshot and immutable decoded parts, without
      // redoing the canonical-root validation or borrowing another version.
      project=verifiedRoot.project||await restoreHistoryProject(body,readFile,verifiedParts,verifiedByteDigests);
      if(projectIdentity(project)!==String(jobId))throw storageError('Saved project belongs to another job.','HISTORY_VERSION_MISMATCH');
      verifiedProjectSha256=verifiedRoot.projectSha256;verifiedWorkSha256=verifiedRoot.workSha256;
    }else if(carried||!inspection&&rootContinuation&&rootCertificates.has(rootContinuation)&&verifiedValuesEqual(rootContinuation.descriptor,(({blob,...descriptor})=>descriptor)(entry))&&rootDigestPrimitivesUnchanged(rootContinuation.primitive)&&await writeRootBytesVerified(rootContinuation,body,readFile,verifiedParts,verifiedByteDigests)){
      // The carried envelope holds no restorable body: its certificate must
      // still hold, in this same synchronous turn, or the bytes are decoded.
      if(carried&&!(rootCertificates.has(rootContinuation)&&!unverifiedWriteRoots.has(rootContinuation)&&rootDigestPrimitivesUnchanged(rootContinuation.primitive)))throw storageError('Saved project root does not match its verified bytes.','HISTORY_VERSION_MISMATCH');
      project=rootContinuation.project;verifiedProjectSha256=rootContinuation.projectSha256;verifiedWorkSha256=rootContinuation.workSha256;
      recoveryBodyStaticIntegrity.delete(rootContinuation.project);
      // These stored bytes decode to the certified value. A certificate holds
      // what its write validated, so a proof is minted only after the cold
      // checks run here on that value: both digests and the strict static check.
      const known=proofInputs&&historyRootProof(jobId,entry.sha256);
      if(!carried&&proofInputs&&!(known?.kind==='root'&&known.verifiedProjectSha256===verifiedProjectSha256&&known.verifiedWorkSha256===verifiedWorkSha256&&known.validators===lastRootValidators&&historyProofInputsCurrent(known)))try{
        const digests=historyProjectDigests(project),proofValidators=captureRootValidators(proofInputs.primitive);
        if(proofValidators&&digests.projectSha256===verifiedProjectSha256&&digests.workSha256===verifiedWorkSha256){assertProjectIntegrity(project,{verifyDerived:false});proofBasis={kind:'root',validators:proofValidators};}
      }catch{/* The root stays unproven; this read's outcome is unchanged. */}
    }else{
      // The declared length bounds the restore before it runs: the skeleton's
      // canonical bytes plus each entry's declared bytes in place of its null
      // (a segments entry's bytes are its segments' bytes) are exactly it.
      // The skeleton's bytes are those the preimage digest hashed, when their
      // measurement holds (hashedSkeletonBytes); otherwise it is walked here.
      if(Object.hasOwn(body,'projectBytes')&&body.projectParts&&body.project&&typeof body.project==='object'){assertHistoryProjectParts(body.projectParts);if(historyEncodedProjectBytes(body,hashedSkeletonBytes(measured,body))!==body.projectBytes)throw storageError('Saved canonical project bytes do not match their checkpoint identity.','HISTORY_VERSION_MISMATCH');}
      // Tier 1.5 (importPackage only): a root this worker proved is restored
      // from its stored bytes, which this read has re-hashed above and whose
      // parts restoreHistoryProject re-reads and re-hashes, and its digest
      // pass runs as cold. The restored value is the output of an awaited
      // decode through replaceable natives: natives found unchanged before
      // and after that await say nothing of it, so only the digests this
      // read computes bind it to the proven bytes. Its primitives and natives
      // are checked and its validators walked in the synchronous turn of the
      // digest pass, before it runs, so that the pass runs under the captured
      // natives; when both digests then equal the proof's, only the static
      // check is not repeated, since on a value with these canonical digests
      // under these validators its outcome is the one the proof attests
      // (provenImportRoot). Every other check of this read and the pair check
      // that follows it (validateCheckpointArtifacts) run as cold.
      const provenRoot=importProofs&&!inspection&&!measuredPair?provenImportRoot(jobId,entry,importProofs):null;
      project=await restoreHistoryProject(body,readFile,verifiedParts,verifiedByteDigests);
      if(projectIdentity(project)!==String(jobId))throw storageError('Saved project belongs to another job.','HISTORY_VERSION_MISMATCH');
      const provenInputs=Boolean(provenRoot)&&historyProofInputsCurrent(provenRoot)&&rootValidatorsUnchanged(provenRoot.validators);
      ({projectSha256:verifiedProjectSha256,workSha256:verifiedWorkSha256}=checkpointPairMatches(measuredPair,project)?measuredPair:historyProjectDigests(project));
      // The digest pass measured the restored project's canonical length.
      if(Object.hasOwn(body,'projectBytes')&&canonicalProjectByteCounts.has(project)&&canonicalProjectByteCounts.get(project)!==body.projectBytes)throw storageError('Saved canonical project bytes do not match their checkpoint identity.','HISTORY_VERSION_MISMATCH');
      if(provenInputs&&verifiedProjectSha256===provenRoot.verifiedProjectSha256&&verifiedWorkSha256===provenRoot.verifiedWorkSha256){
        recoveryBodyStaticIntegrity.set(project,verifiedProjectIntegrity(project,verifiedProjectSha256));historyProofUsed(importProofs,provenRoot);
      }else if(inspection){
        try{assertProjectIntegrity(project,{verifyDerived:false});}catch(error){if(!legacyJobPointerProjection(project,{verifyDerived:false}))throw error;}
      }else{
        // Captured in the same synchronous turn as the strict static check;
        // the legacy job-pointer tolerance never mints.
        const proofValidators=proofInputs?captureRootValidators(proofInputs.primitive):null;
        try{assertProjectIntegrity(project,{verifyDerived:false});recoveryBodyStaticIntegrity.set(project,verifiedProjectIntegrity(project,verifiedProjectSha256));}catch(error){if(!legacyJobPointerProjection(project,{verifyDerived:false}))throw error;}
        if(proofValidators&&recoveryBodyStaticIntegrity.get(project)?.project===project)proofBasis={kind:'root',validators:proofValidators};
      }
    }
  }
  if(body.projectSha256!==verifiedProjectSha256)throw storageError('Saved canonical project bytes do not match their checkpoint identity.','HISTORY_VERSION_MISMATCH');
  if(entry.viewSha256&&entry.viewSha256!==hash.sha256Value(body.view))throw storageError('Saved view identity does not match its checkpoint.','HISTORY_VERSION_MISMATCH');
  if(inspection){
    if(typeof body.workSha256!=='string'||!/^[a-f0-9]{64}$/.test(body.workSha256)||body.workSha256!==entry.workSha256)throw storageError('Saved work identity does not match its complete project.','HISTORY_VERSION_MISMATCH');
    inspection.workFacts.set(entry.id,{measuredWorkSha256:verifiedWorkSha256});
  }
  if(!inspection){
  if(body.workSha256!==entry.workSha256||(body.workSha256&&body.workSha256!==verifiedWorkSha256))throw storageError('Saved work identity does not match its complete project.','HISTORY_VERSION_MISMATCH');
  }else if(body.workSha256!==entry.workSha256||(body.workSha256&&body.workSha256!==verifiedWorkSha256)){
    const error=storageError('Saved work identity does not match its complete project.','HISTORY_VERSION_MISMATCH');
    // Descriptor disagreement or malformed/empty identity is not the one
    // supported diagnostic continuation. Normal reads keep the exact refusal.
    if(body.workSha256!==entry.workSha256||!/^[a-f0-9]{64}$/.test(body.workSha256||''))throw error;
    inspection.issues.push({checkpointId:entry.id,code:error.code,message:error.message,
      declaredWorkSha256:body.workSha256,measuredWorkSha256:verifiedWorkSha256});
  }
  if(body.artifactManifestSha256!==entry.artifactManifestSha256||(body.artifactManifestSha256&&body.artifactManifestSha256!==historyArtifactsSha256(body.artifacts)))throw storageError('Saved file inventory does not match its checkpoint.','HISTORY_VERSION_MISMATCH');
  // Keep only roots that this immutable import actually references. Both
  // root-first and reference-first archive orders share the same validation.
  // Snapshot, descriptor, view and file checks still run for every checkpoint.
  if(!body.projectReference&&validatedRoots.has(entry.id)&&!inspection?.issues.length)validatedRoots.set(entry.id,{snapshotSha256:entry.sha256,project,projectSha256:verifiedProjectSha256,workSha256:verifiedWorkSha256});
  if(!body.projectReference)recoveryProjectionBounds.set(project,body.createdAt);
  if(proofBasis&&!carried&&!inspection)mintHistorySnapshotProof(jobId,entry,body,credential,proofBasis,proofInputs,verifiedProjectSha256,verifiedWorkSha256);
  const materialized={...body,project};if(inspection){inspection.bodies.set(entry.id,materialized);inspectedHistoryBodies.add(materialized);}
  return materialized;
  }
}
// A diagnostic inspection's materialized bodies never mint a pair proof.
const inspectedHistoryBodies=new WeakSet();
// A root certificate whose stored bytes this store has already decoded and
// compared (one minted by a checkpoint commit, or a write's certificate after
// its first use) carries the envelope those bytes decode to. The blob digest
// check binds the bytes to entry.sha256 and the entry equals the certificate's
// descriptor, so gunzipping, parsing and re-digesting the inline body would only
// re-derive that envelope; the continuation already uses the certified project.
// A first use, another descriptor, changed digest primitives or a malformed
// carrier return null and the stored bytes are decoded.
function certifiedRootEnvelope(entry,validatedRoots,inspection,proof){
  if(inspection||entry.projectReference||!proof||!rootCertificates.has(proof)||unverifiedWriteRoots.has(proof)||validatedRoots.has(entry.id))return null;
  const carried=proof.body;
  if(!carried||typeof carried!=='object'||carried.projectReference||!Array.isArray(carried.artifacts)||!carried.artifacts.every(row=>row&&typeof row==='object')||!verifiedValuesEqual(proof.descriptor,(({blob,...descriptor})=>descriptor)(entry))||!rootDigestPrimitivesUnchanged(proof.primitive))return null;
  // A decoded inventory carries its verified file blobs; the envelope lists
  // descriptors only. The certified project replaces the inline project.
  return {...carried,project:undefined,artifacts:carried.artifacts.map(({blob,...descriptor})=>descriptor)};
}
async function decodeCheckpoint(jobId,entry,readFile=sha=>metaGet(historyFileKey(jobId,sha)),readSnapshot=id=>metaGet(snapshotKey(jobId,id)),validatedRoots=new Map(),verifiedParts=new Map(),verifiedByteDigests=null,validatedProjections=null,verifiedSources=null,rootContinuation=null,measuredPair=null,rootBytes=null,importProofs=null,observedPairs=false){
  // Reuse pure digest computation only during this fresh parser-owned decode.
  // Existing import scopes and retained-root continuations keep their owners;
  // no validation, byte-custody, or activation result is borrowed or retained.
  // A continuation read never opens a digest scope, but its decoded parts are
  // still copied privately, never through replaceable clone hooks.
  const holder=!verifiedByteDigests&&!validatedRoots.size&&!verifiedParts.size&&!importDigestHolders.has(verifiedParts)?{scope:null,attempted:Boolean(rootContinuation),privateRead:true}:null;
  if(holder)importDigestHolders.set(verifiedParts,holder);
  try{
    const body=await readCheckpointBody(jobId,entry,readSnapshot,validatedRoots,false,readFile,verifiedParts,verifiedByteDigests,null,rootContinuation,measuredPair,rootBytes,importProofs);
    try{return await validateCheckpointArtifacts(jobId,body,readFile,verifiedByteDigests,validatedProjections,verifiedSources,rootContinuation&&body.project===rootContinuation.project,observedPairs);}
    catch(error){withdrawHistoryProofs(jobId,entry,body);throw error;}
  }finally{
    if(holder){if(holder.scope)hash.disposeCanonicalDigestScope(holder.scope);importDigestHolders.delete(verifiedParts);}
  }
}
async function validateCheckpointArtifacts(jobId,body,readFile,verifiedByteDigests=null,validatedProjections=null,verifiedSources=null,deferCompatibility=false,observedPairs=false){
  // In the store worker, a completed derived check mints this project/file pair's proof.
  // observedPairs (in-session History only): true, or the write derivation of
  // the certificate whose own version this is (observedHistoryCustody).
  const pairInputs=HISTORY_ROOT_PROOFS&&!deferCompatibility&&!inspectedHistoryBodies.has(body)?captureHistoryProofInputs():null;let pairCheck=null;
  const artifacts=[],ids=new Set();
  for(const descriptor of body.artifacts){
    if(ids.has(descriptor.artifactId)||descriptor.jobId!==String(jobId))throw storageError('Saved file relationships do not belong to one complete project.','HISTORY_VERSION_MISMATCH');ids.add(descriptor.artifactId);
    const file=await readFile(descriptor.sha256);
    if(!(file?.blob instanceof Blob)||file.blob.size!==descriptor.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==descriptor.sha256)throw storageError(`Cannot restore ${descriptor.filename}: its saved bytes are missing or corrupt.`,'HISTORY_FILE_INTEGRITY_FAILED');
    artifacts.push({...descriptor,blob:file.blob});
  }
  // A view reference does not change its verified canonical project or file
  // inventory. Reuse completed deterministic projection validation only within
  // this immutable import, after the current checkpoint and bytes are checked.
  // Ordinary History reads validate anew; no receipt survives an import.
  const projectionKey=validatedProjections?JSON.stringify([body.projectSha256,historyArtifactsSha256(artifacts)]):null;
  if(!deferCompatibility&&!validatedProjections?.has(projectionKey)){
    await hydrateLegacyRunPromptContexts(body.project,artifacts);
    if(pairInputs){pairCheck={validators:captureRootValidators(pairInputs.primitive),at:Date.now()};strictlyCompatibleRoots.delete(body.project);}
    const pairStaticReceipt=pairCheck&&observedPairs===true?recoveryBodyStaticIntegrity.get(body.project):undefined;
    withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(body.project));
    if(pairCheck)pairCheck.strict=strictlyCompatibleRoots.has(body.project);
    if(pairCheck?.validators&&observedPairs&&!pairCheck.strict){const observed=observedPairs===true?observedPairDerivation(body.project,artifacts,pairCheck.validators,pairStaticReceipt):observedWriteDerivation(body.project,artifacts,pairCheck.validators,observedPairs);if(observed){pairCheck.strict=true;pairCheck.at=observed.at;}}
    validatedProjections?.add(projectionKey);
  }
  assertPackageArtifactCustody(body.project,artifacts);await verifyOriginalSourceBindings(body.project,artifacts,verifiedSources);assertRecoveryViewFiles(jobId,body.view,artifacts);if(body.view?.pendingMutation&&body.view.pendingMutation.baseProjectSha256!==body.projectSha256)throw storageError('Saved draft correction belongs to another version.','HISTORY_VERSION_MISMATCH');
  if(pairCheck?.validators)mintHistoryPairProof(jobId,body.projectSha256,artifacts,{derived:pairCheck.strict?'STRICT':'NOT_STRICT',derivedAt:pairCheck.at,validators:pairCheck.validators,inputs:pairInputs});
  return {...body,artifacts};
}
// savedSha256: projectSha256(saved), when the caller computed it in this same
// synchronous span (importPackage).
function bindRestoredCandidates(next,saved,checkpointId,view=null,savedSha256=null){
  // Only response bytes already present in this complete checkpoint may be
  // revalidated locally. A newly arriving response never acquires this binding.
  const proposals=saved.projectData?.responseProposals||[],raws=saved.projectData?.rawResponses||[];
  next.restoredCandidates={activationId:next.historyActivationId,activationRevision:next.revision,checkpointId,sourceProjectSha256:savedSha256??projectSha256(saved),proposals:{},rawResponses:{},selectedFiles:{}};
  for(const raw of raws){if(!['PRESERVED','VALIDATION_FAILED','VALIDATED_PENDING_REVIEW'].includes(raw.status)||hash.sha256Text(raw.completeRawResponse)!==raw.sha256)continue;next.restoredCandidates.rawResponses[raw.rawResponseId]={rawResponseId:raw.rawResponseId,rawSha256:raw.sha256,promptId:raw.promptInstructionId,sourceRevision:Number(raw.promptScope?.projectRevision)};}
  for(const selection of Object.values(view?.fileSelections||{})){if(selection.kind!=='response'||selection.jobId!==projectIdentity(saved)||!selection.promptId)continue;for(const file of selection.files)next.restoredCandidates.selectedFiles[file.artifactId]={rawSha256:file.sha256,promptId:selection.promptId,stage:selection.stage,sourceRevision:Number((saved.projectData?.generatedPrompts||[]).find(prompt=>(prompt.instructionId||prompt.promptId)===selection.promptId)?.scope?.projectRevision)};}
  for(const proposal of proposals){
    if(proposal.status!=='PENDING_OPERATOR_REVIEW'||proposal.invalidatedBy)continue;
    const raw=raws.find(row=>row.rawResponseId===proposal.rawResponseId);
    if(raw&&hash.sha256Text(raw.completeRawResponse)===raw.sha256)next.restoredCandidates.proposals[proposal.proposalId]={proposalSha256:hash.sha256Value(proposal),rawResponseId:raw.rawResponseId,rawSha256:raw.sha256,promptId:proposal.promptId,sourceRevision:Number(proposal.preconditions?.projectRevision)};
  }
}
function rebaseHistoryView(project,view){
  if(!view?.pendingMutation)return view;
  const restored=clone(view),pending=restored.pendingMutation,digest=projectSha256(project);
  if(pending.baseProjectSha256!==digest&&pending.baseProjectSha256!==project.restoredCandidates?.sourceProjectSha256)throw storageError('The saved correction belongs to another project version.','HISTORY_VERSION_MISMATCH');
  const candidate=pending.next;candidate.revision=project.revision;candidate.historyActivationId=project.historyActivationId||null;delete candidate.projectSha256;
  if(project.restoredCandidates)candidate.restoredCandidates=clone(project.restoredCandidates);else delete candidate.restoredCandidates;
  restored.pendingMutation={baseProjectSha256:digest,next:candidate,impact:mutationImpact(project,candidate),expectedProjectRevision:project.revision,...(pending.acceptance?{acceptance:pending.acceptance}:{})};
  return restored;
}
async function restoreCheckpoint(jobId,checkpointId,{expectedProjectRevision,signal=null,mode='HISTORY',requireNavigationTarget=false,operationId=null}={}){
  hash.assertPinnedUnicodeHost();
  // No command is replayed. The saved project and its exact files are verified
  // before the sole activation transaction is opened.
  let priorPhysical={};let prior;try{prior=await readProject(jobId,{[PHYSICAL_SOURCE_CAPTURE]:priorPhysical});}catch(error){if(!['PROJECT_HASH_MISMATCH','PROJECT_REVISION_MISMATCH','PROJECT_INTEGRITY_FAILED','OPERATIONAL_STATE_INTEGRITY_FAILED'].includes(error.code))throw error;prior=null;}
  const state=await metaGet(historyKey(jobId));
  if(!state?.entries.some(entry=>entry.id===checkpointId))throw storageError('That saved version is unavailable in this project.','HISTORY_VERSION_UNAVAILABLE');
  const priorRevision=Number(prior?.revision??state.activeRevision??0);
  if(expectedProjectRevision!==undefined&&priorRevision!==Number(expectedProjectRevision))throw storageError('Project changed before restoration. Reload the current version.','STALE_PROJECT_REVISION');
  // History links may explicitly activate any saved checkpoint. Directional
  // buttons must still lead to the same eligible checkpoint shown in the UI.
  if(requireNavigationTarget){
    const target=mode==='UNDO'?historyUndoId(state):mode==='REDO'?historyRedoId(state):null;
    if(target!==checkpointId)throw storageError('The available History step changed. Review the current History and try again.','HISTORY_NAVIGATION_CHANGED');
  }
  let saved=await readRetainedCheckpoint(jobId,checkpointId,state);await verifyHistorySourceArchives(state);
  if(signal?.aborted)throw storageError('A newer navigation replaced this restore.','RESTORE_INTERRUPTED');
  fault('before-history-restore');
  let next=clone(saved.project);next.revision=Math.max(priorRevision,Number(saved.project.revision))+1;next.historyActivationId=crypto.randomUUID();delete next.projectSha256;bindRestoredCandidates(next,saved.project,checkpointId,saved.view);
  // The immutable saved version stays unchanged. Activation is a new revision
  // and observes current readiness, never an expired favorable cache.
  withVerifiedRecoveryCustody(saved.artifacts,()=>{
    // The checkpoint was validated before activation. Preserve its release
    // evidence, but do not carry stale release authority into the new branch.
    const engine=globalThis.closedLoopWorkflowEngine,binding=engine.releaseBinding(next);
    for(const record of engine.records(next,'releaseRecords'))if(!engine.releaseRecordMatchesBinding(record,binding)){
      record.active=false;record.validity='SUPERSEDED';record.invalidatedBy='HISTORY_ACTIVATION_CHANGED';
      engine.refreshRecordHashes(record,'releaseRecords');
    }
    next=recalculateChangedProjection(next,{sourceProjectSha256:saved.projectSha256});assertProjectIntegrity(next);
  });
  // The active version restored onto itself (a saved-version link to it)
  // keeps its current view; any other destination retains that view first.
  const digest=projectSha256(next),keptView=checkpointId===state.activeId&&!saved.view?.pendingMutation?historyPendingView(state):null,retainedView=keptView?null:await prepareCurrentViewRetention(jobId,state),updated=clone(retainedView?.state||state),departingId=updated.activeId;
  updated.activeId=checkpointId;updated.activeProjectSha256=digest;updated.activeRevision=next.revision;updated.activeViewOverride=rebaseHistoryView(next,keptView||saved.view);updated.title=String(next.job?.JOB_TITLE||'');updated.removed=false;updated.generation=Number(state.generation)+1;
  if(mode==='UNDO')updated.redo=[departingId,...state.redo.filter(id=>id!==state.activeId)];else if(mode==='REDO')updated.redo=state.redo.filter(id=>id!==checkpointId);else updated.redo=[];
  const publication=prepareHistoryPublication({state:updated});
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite');
  try{
    const projects=tx.objectStore(PROJECTS),files=tx.objectStore(ARTIFACTS),meta=tx.objectStore(META);let current=await projectRowWithOperations(tx,jobId,null,prior?priorPhysical:null),currentHistory=await assertLegacyHistoryForJob(tx,jobId);
    if(current?.projectSha256!==prior?.projectSha256||Number(currentHistory?.value?.generation)!==Number(state.generation))throw storageError('Another tab changed this project during restoration. The newer work is preserved.','STALE_PROJECT_REVISION');
    // The fresh source and History CAS above have consumed these private reads.
    // Release local ownership only; no stored/caller/checkpoint values change.
    const priorHistoryLayout=getHistoryLayout(currentHistory);
    prior=null;priorPhysical=null;current=null;currentHistory=null;
    const present=await request(files.index('jobId').getAll(String(jobId)));
    const restoredArtifacts=saved.artifacts;saved=null;
    for(const row of restoredArtifacts){const existing=await request(files.get(row.artifactId));if(existing&&existing.jobId!==String(jobId))throw storageError('A restored file identity belongs to another project.','CROSS_PROJECT_ARTIFACT_ID_COLLISION');}
    if(signal?.aborted)throw storageError('A newer navigation replaced this restore.','RESTORE_INTERRUPTED');
    for(const row of present)files.delete(row.artifactId);for(const row of restoredArtifacts){await storeArtifactRow(tx,row);const staged=row.lineage?.stagedResponse;if(staged)meta.put({key:`responseStaging:${jobId}:${staged.stagingId}`,value:await sharedByteRecord(tx,{...staged,blob:row.blob}),updatedAt:now()});}
    const restoredRow={jobId:String(jobId),revision:next.revision,picker:projectPickerKey(next),project:next,projectSha256:digest,updatedAt:now()},physicalWrite=await preparePhysicalRowPut(tx,restoredRow,PROJECTS,'project'),journalRemoval=await preparePhysicalRowRemoval(tx,META,operationalKey(jobId),'value');
    if(signal?.aborted)throw storageError('A newer navigation replaced this restore.','RESTORE_INTERRUPTED');
    fault('during-history-restore');commitPhysicalRowPut(tx,physicalWrite,restoredRow);commitPhysicalRowRemoval(tx,journalRemoval);
    if(retainedView){for(const file of retainedView.newFiles)meta.put({key:historyFileKey(jobId,file.sha256),value:{sha256:file.sha256,blob:file.blob},updatedAt:now()});for(const snapshot of retainedView.snapshots){const key=snapshotKey(jobId,snapshot.id);if(await request(meta.get(key)))throw storageError('A retained version cannot be overwritten.','IMMUTABLE_HISTORY_CONFLICT');meta.put({key,value:snapshot,updatedAt:now()});}}
    historyPublicationBackend(publication).installState(meta,jobId,updated,priorHistoryLayout);await updateRecoveryCatalog(meta,updated,publication);meta.put({key:'selectedProject',value:String(jobId),updatedAt:now()});meta.put({key:'lastCommittedRevision',value:{jobId:String(jobId),revision:next.revision,projectSha256:digest},updatedAt:now()});recordWorkerCommit(tx,operationId,next,digest);fault('before-history-restore-commit');await complete(tx);
    next.projectSha256=digest;await listArtifacts(jobId);notifyProjectChange(next,{restored:true});return {project:next,view:updated.activeViewOverride,checkpointId};
  }catch(error){try{tx.abort();}catch{}throw error;}
}

async function persistProjectPromptFiles(project,beforeWrite=null){const prompts=globalThis.closedLoopPromptEngine;await persistPromptContextRecords((project.projectData?.generatedPrompts||[]).filter(record=>!record.invalidatedBy&&record.promptEngineVersion===(prompts?.versionFor?.(record.stage,record.operation)||prompts?.version)),project,beforeWrite);}
// Section 34/38: correcting an append-only definition creates a new record.
// Application lifecycle/status consequences remain with their declared owner;
// the original authored content and original identity cannot be overwritten.
const APPEND_ONLY_CANONICAL_WRITE=Symbol('ordinary append-only definition write');
function assertAppendOnlyDefinitionPreservation(prior,next){
 if(!prior)return;
 const schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine;
 for(const [family,definition] of Object.entries(schema.RECORD_SCHEMAS)){
  if(definition.commitPolicy!==schema.COLLECTION_POLICIES.APPEND_ONLY)continue;
  const names=schema.recordAgentFields(family);if(!names.length)continue;
  const byId=new Map((next.projectData?.[family]||[]).map(row=>[engine.recordId(row,family),row]));
  const authored=record=>names.map(name=>({name,
   ...(Object.hasOwn(record.fields||{},name)?{field:record.fields[name]}:{}),
   ...(Object.hasOwn(record,name)?{mirror:record[name]}:{})
  }));
  for(const record of prior.projectData?.[family]||[]){
   const id=engine.recordId(record,family),retained=byId.get(id);
   if(!retained||!equivalent(authored(record),authored(retained)))throw storageError(`Append-only ${family} definition ${id} must be retained; correct it through a new superseding record.`,'APPEND_ONLY_RECORD_MUTATED');
  }
 }
}

async function writeProjectRow(project,tx,{expectedProjectRevision=null,incrementRevision=true,createOnly=false,skipUnchanged=false,selectProject=true,operationId=null,preparedHistory=null,expectedStateSha256=null,projectAllocation=null,creation=null,initialMobileAcceptanceSession=null,[APPEND_ONLY_CANONICAL_WRITE]:appendOnlyWrite=false,[VERIFIED_CANONICAL_WRITE]:preparedProof=null}={}){
  const id=projectIdentity(project);if(!id)throw new Error('A project without a JOB_ID cannot be committed.');
  const store=tx.objectStore(PROJECTS),prior=await projectRowWithOperations(tx,id,preparedProof?.read),currentRevision=Number(prior?.revision||0);
  if(createOnly&&prior)throw storageError(`Project ${id} already exists and was not replaced.`,'PROJECT_ALREADY_EXISTS');
  if(preparedProof&&!preparedProof.read&&prior)throw storageError('A project appeared after this new project was prepared. The newer state is preserved.','STALE_PROJECT_REVISION');
  if(creation){
    if(!createOnly||!projectAllocation||creation.receipt.resultingJobId!==id)throw storageError('The copy is not bound to this project creation.','CLONE_BINDING_INVALID');
    const source=await projectRowWithOperations(tx,creation.receipt.sourceJobId),meta=tx.objectStore(META),files=tx.objectStore(ARTIFACTS);
    if(!source||source.projectSha256!==creation.receipt.sourceProjectSha256)throw storageError('The source project changed before the copy could be saved. Select the current source and retry.','STALE_PROJECT_REVISION');
    const previous=await request(meta.get(creation.receiptKey));
    if(previous)throw storageError('This copy command already completed. Retry the same command to retrieve its result.','CLONE_ALREADY_COMMITTED');
    validateCloneReceipt(creation.receiptKey,creation.receipt,id);
    for(const mapping of creation.receipt.mappingManifest.files){
      const sourceFile=await request(files.get(mapping.sourceArtifactId)),copied=creation.artifacts.find(row=>row.artifactId===mapping.artifactId);
      if(!sameCopiedFileIdentity(sourceFile,{...mapping,artifactId:mapping.sourceArtifactId})||sourceFile.jobId!==source.jobId||!sameCopiedFileIdentity(copied,mapping)||copied.jobId!==id||await request(files.get(mapping.artifactId)))throw storageError('A source file changed before the copy could be saved. Restore or reselect the source file and retry.','CLONE_FILE_CHANGED');
      await storeArtifactRow(tx,copied);
    }
    await commitHistory(tx,creation.sourceHistory);
    meta.put({key:creation.receiptKey,value:creation.receipt,updatedAt:now()});
  }
  if(projectAllocation){
    const allocationStore=tx.objectStore(META),stored=(await request(allocationStore.get('canonicalProjectAllocation')))?.value;
    if(Number(stored?.generation||0)!==projectAllocation.expectedGeneration)throw storageError('Another project was created while this one was being prepared.','PROJECT_ALLOCATION_CONFLICT');
    const receipt=projectAllocation.state.receipts.at(-1);
    const previous=stored||{generation:0,sequence:0,receipts:[]},proposed=projectAllocation.state;
    if(proposed.generation!==previous.generation+1||proposed.sequence!==previous.sequence+1||receipt?.allocationSequence!==proposed.sequence||proposed.receipts.length!==previous.receipts.length+1||previous.receipts.some((row,index)=>hash.sha256Value(row)!==hash.sha256Value(proposed.receipts[index]))||previous.receipts.some(row=>row.commandId===receipt?.commandId))throw storageError('The project creation cannot rewrite retained allocation receipts.','PROJECT_ALLOCATION_INVALID');
    if(!createOnly||prior||receipt?.resultingId!==id||!project.projectData.allocationReceipts.some(row=>hash.sha256Value(row)===hash.sha256Value(receipt)))throw storageError('The project allocation is not bound to this creation.','PROJECT_ALLOCATION_INVALID');
    allocationStore.put({key:'canonicalProjectAllocation',value:clone(projectAllocation.state),updatedAt:now()});
  }
  if(expectedStateSha256&&expectedStateSha256!==prior?.projectSha256)throw storageError('Project or pending response changed before commit.','STALE_PROJECT_REVISION');
  if(expectedProjectRevision!==null&&Number(expectedProjectRevision)!==currentRevision)throw storageError(`Project revision conflict for ${id}: expected ${expectedProjectRevision}, found ${currentRevision}.`,'STALE_PROJECT_REVISION');
  if(preparedProof&&!unchangedVerifiedProject(preparedProof.integrity,project,preparedProof.digest))throw storageError('The prepared project changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');
  const next=clone(project);delete next.projectSha256;
  if(appendOnlyWrite)assertAppendOnlyDefinitionPreservation(prior?.project,next);
  const preparedDigest=preparedProof?.digest;
  // clone() preserves retained prompt contexts through a replaceable hook.
  // The source receipt alone cannot certify that hook's actual output, or
  // mutations of a captured output during later validation/History awaits.
  const assertPreparedClone=()=>{if(preparedProof&&!verifiedValuesEqual(preparedProof.integrity.snapshot,next))throw storageError('The prepared project clone changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');};
  if(skipUnchanged&&prior?.projectSha256===(preparedDigest||projectSha256(next))){if(preparedHistory)await commitHistory(tx,preparedHistory);assertPreparedClone();next.projectSha256=prior.projectSha256;recordWorkerCommit(tx,operationId,next,next.projectSha256);return next;}
  next.revision=(incrementRevision??Boolean(prior))?currentRevision+1:currentRevision;
  // The private candidate was derived before checkpoint encoding. Recheck its
  // authority here without changing time-bearing cached projections.
  if(preparedProof&&Number(project.revision)===Number(next.revision)){
    // Type/reference/receipt validation is bound to the private unchanged value.
    // Current time, custody and capability observations still recalculate here.
    // Prepare validates statically, so this is the derived check of the
    // prepared value: bind its input to the private snapshot before any later
    // hook could restore a different clone.
    const derivationValidators=preparedProof.validators&&rootValidatorsUnchanged(preparedProof.validators)?preparedProof.validators:null;
    const derivation=withWriteDerivationRecord(next,()=>{
    const issues=derivedProjectIntegrityIssues(next);
    if(issues.length)throw Object.assign(storageError('Canonical project integrity validation failed: '+issues.join(' | '),'PROJECT_INTEGRITY_FAILED'),{issues});
    });
    preparedProof.derivation=writeDerivationBinding(derivation,derivationValidators);
    assertPreparedClone();
  }else assertProjectIntegrity(next,{prior:prior?.project});
  globalThis.closedLoopWorkflowEngine.validateAllocationReceipts(next,prior?.project);
  // The private proof covers this exact prepared revision; other callers still
  // compute their own digest after assigning the committed revision.
  const reusePreparedDigest=Boolean(preparedDigest&&Number(project.revision)===Number(next.revision)),digest=reusePreparedDigest?preparedDigest:projectSha256(next);
  if(initialMobileAcceptanceSession){
    if(!createOnly||prior||Object.hasOwn(initialMobileAcceptanceSession,'initialProjectPackage')||Object.hasOwn(initialMobileAcceptanceSession,'preparation'))throw storageError('A mobile acceptance session must be created atomically with its new project, before capturing its initial package.','MOBILE_ACCEPTANCE_CREATION_INVALID');
    const initialProjectState={revision:next.revision,projectSha256:digest};if(Object.hasOwn(initialMobileAcceptanceSession,'initialProjectState')&&!equivalent(initialMobileAcceptanceSession.initialProjectState,initialProjectState))throw storageError('The initial mobile project identity does not match the newly committed project.','MOBILE_ACCEPTANCE_CREATION_INVALID');
    await metaPut('stage30MobileAcceptance.v1:'+id,{...clone(initialMobileAcceptanceSession),initialProjectState},tx);fault('during-mobile-acceptance-session-write');
  }
  if(!preparedHistory||preparedHistory.state.activeProjectSha256!==digest)throw storageError('The required checkpoint was not prepared for this exact change.','HISTORY_CHECKPOINT_REQUIRED');
  const committedRow={jobId:id,revision:next.revision,picker:projectPickerKey(next),project:next,projectSha256:digest,updatedAt:now()},physicalWrite=await preparePhysicalRowPut(tx,committedRow,PROJECTS,'project'),journalRemoval=await preparePhysicalRowRemoval(tx,META,operationalKey(id),'value');
  await commitHistory(tx,preparedHistory);fault('during-project-write');
  // Keep this after existing checks and the last await, directly before the
  // native put clones the canonical row. Earlier writes share this transaction
  // and are aborted by the caller if the private preimage no longer matches.
  if(reusePreparedDigest)assertPreparedClone();const committedStorage=commitPhysicalRowPut(tx,physicalWrite,committedRow);commitPhysicalRowRemoval(tx,journalRemoval);
  if(preparedProof){preparedProof.committedRow=copyVerifiedTree(committedRow);preparedProof.committedStorage={row:committedStorage,journal:null};}
  if(selectProject)tx.objectStore(META).put({key:'selectedProject',value:id,updatedAt:now()});tx.objectStore(META).put({key:'lastCommittedRevision',value:{jobId:id,revision:next.revision,projectSha256:digest},updatedAt:now()});
  recordWorkerCommit(tx,operationId,next,digest);
  return {...next,projectSha256:digest};
}
function notifyProjectChange(project,details={}){try{const channel=new BroadcastChannel('closed-loop-reliability');channel.postMessage({type:'PROJECT_CHANGED',jobId:projectIdentity(project),revision:project.revision,contextId:STORE_CONTEXT_ID,...details});channel.close();}catch{}}
// A replacement of obsolete unsubmitted instruction transport is not a
// replacement of accepted work. Require the complete retained old issuance and
// exact newly reserved same-slot issuance; all other loss still needs review.
function unansweredInstructionTransportReplacement(prior,next,row,replacement){
 const engine=globalThis.closedLoopWorkflowEngine,prompts=globalThis.closedLoopPromptEngine;
 if(!prior||!replacement||!prompts?.promptTransportBinding||!['RESERVED','EXPORTED'].includes(String(engine.recordValue(row,'STATUS')))||String(engine.recordValue(replacement,'STATUS'))!=='SUPERSEDED')return false;
 const old=(prior.projectData?.generatedPrompts||[]).find(prompt=>!prompt.invalidatedBy&&prompt.operationReservationId===engine.recordId(row,'operationReservations'));
 const retained=old&&(next.projectData?.generatedPrompts||[]).find(prompt=>prompt.instructionId===old.instructionId),fresh=retained&&(next.projectData?.generatedPrompts||[]).find(prompt=>!prompt.invalidatedBy&&retained.invalidatedBy===`PROMPT-SUPERSEDED-${prompt.instructionId}`&&!prior.projectData.generatedPrompts.some(saved=>saved.instructionId===prompt.instructionId));
 if(!old||!retained||!fresh||fresh.promptEngineVersion!==(prompts.versionFor?.(fresh.stage,fresh.operation)||prompts.version)||old.promptEngineVersion===fresh.promptEngineVersion&&old.contractSha256===fresh.contractSha256)return false;
 const retainedBytes={...retained};delete retainedBytes.invalidatedBy;
 if(hash.sha256Value(retainedBytes)!==hash.sha256Value(old)||old.jobId!==fresh.jobId||old.jobId!==prior.job.JOB_ID||next.job.JOB_ID!==prior.job.JOB_ID||(old.historyActivationId||null)!==(fresh.historyActivationId||null)||(old.historyActivationId||null)!==(prior.historyActivationId||null)||(next.historyActivationId||null)!==(prior.historyActivationId||null)||old.stage!==fresh.stage||old.operation!==fresh.operation)return false;
 if([prior,next].some(project=>(project.projectData?.rawResponses||[]).some(raw=>raw.promptInstructionId===old.instructionId)||(project.projectData?.responseProposals||[]).some(proposal=>Number(proposal.stage)===Number(old.stage)&&!proposal.invalidatedBy&&['PENDING','PENDING_OPERATOR_REVIEW'].includes(String(proposal.status||proposal.state)))||(project.projectData?.acceptedChanges||[]).some(change=>!change.invalidatedBy&&change.promptId===old.instructionId&&change.status==='COMMITTED')))return false;
 const oldBinding=prompts.promptTransportBinding(prior,old.stage,old.operation,old.instructionId,old.scope),freshBinding=prompts.promptTransportBinding(next,fresh.stage,fresh.operation,fresh.instructionId,fresh.scope),withoutRevision=scope=>Object.fromEntries(Object.entries(scope||{}).filter(([key])=>key!=='projectRevision'));
 if(!oldBinding||!freshBinding||oldBinding.operationReservationId!==old.operationReservationId||oldBinding.packageId!==old.packageId||oldBinding.challengeNonce!==old.challengeNonce||freshBinding.operationReservationId!==fresh.operationReservationId||freshBinding.packageId!==fresh.packageId||freshBinding.challengeNonce!==fresh.challengeNonce||oldBinding.targetSlot!==freshBinding.targetSlot||oldBinding.targetSlot!==engine.reservationTargetSlot(prior,old)||freshBinding.targetSlot!==engine.reservationTargetSlot(next,fresh)||Number(engine.recordValue(row,'EXPECTED_REVISION'))!==Number(prior.revision)||hash.sha256Value(withoutRevision(old.scope))!==hash.sha256Value(withoutRevision(fresh.scope)))return false;
 const freshReservation=(next.projectData?.operationReservations||[]).find(reservation=>engine.recordId(reservation,'operationReservations')===fresh.operationReservationId),former=clone(row);engine.transitionOperationReservation(former,'SUPERSEDED');
 const retainedMetadata=record=>Object.fromEntries(Object.entries(record||{}).filter(([key])=>!['sha256','recordSha256','contentSha256','updatedAt'].includes(key)));
 return String(engine.recordValue(freshReservation,'STATUS'))==='RESERVED'&&!prior.projectData.operationReservations.some(reservation=>engine.recordId(reservation,'operationReservations')===fresh.operationReservationId)&&hash.sha256Value(retainedMetadata(former))===hash.sha256Value(retainedMetadata(replacement));
}
const mutationImpactComparisonEngine=globalThis.closedLoopWorkflowEngine;
function mutationImpactComparisonEligible(project){
  const nodes=verifiedGraphNodes(project);
  if(!nodes)return false;
  // The comparison copier and original operational copier agree on this
  // ordinary domain. Custom array prototypes retain the original cold path.
  for(const value of nodes.keys())if(Array.isArray(value)&&Object.getPrototypeOf(value)!==Array.prototype)return false;
  return true;
}
function mutationImpact(prior,next,derivedNext=null){return globalThis.closedLoopWorkflowEngine.withReadinessEvaluationEpoch(()=>mutationImpactAtObservation(prior,next,derivedNext));}
function mutationImpactAtObservation(prior,next,derivedNext=null,candidateWhenRequired=false){
  const engine=globalThis.closedLoopWorkflowEngine,affected=new Map(),replaces=[];
  // Normal analysis uses the full fresh derived graph, not a partial stage
  // overlay. Replaced authorities or unusual clone domains keep the old path;
  // canonical writers supplying derivedNext are deliberately unchanged.
  if(!derivedNext&&engine===mutationImpactComparisonEngine&&typeof engine.selectFreshProjectionComparison==='function'&&operationalCloneBindingCurrent()&&mutationImpactComparisonEligible(next))return engine.selectFreshProjectionComparison(next,comparison=>mutationImpactAtObservation(prior,next,comparison,candidateWhenRequired));
  const candidate=next;next=derivedNext||cloneOperationalPatchValue(candidate);
  if(!derivedNext){engine.ensureShape(next);engine.recalculate(next);}
  const active=row=>row&&!row.invalidatedBy&&row.active!==false;
  const add=(stage,kind,id)=>{stage=Number(stage);if(!Number.isInteger(stage)||!globalThis.closedLoopWorkflowSchema.STAGE_CONTRACTS[stage])return;if(!affected.has(stage))affected.set(stage,{stage,work:[]});affected.get(stage).work.push({kind,id});};
  if(prior){
    for(const family of ['acceptedChanges','stageConfirmations'])for(const row of prior.projectData?.[family]||[]){
      if(!active(row))continue;
      if(family==='stageConfirmations'&&(!row.confirmed||row.inputVersion!==engine.inputVersionForStage(prior,row.stage)||!engine.acceptedChanges(prior,row.stage).some(change=>change.changeId===row.acceptedChangeId)))continue;
      const id=row.changeId||row.confirmationId||engine.recordId(row,family),replacement=(next.projectData?.[family]||[]).find(item=>(item.changeId||item.confirmationId||engine.recordId(item,family))===id);
      if(!active(replacement)){add(row.stage,family,id);replaces.push({kind:family,id});}
    }
    let priorAuthority=prior;
    if(Object.entries(prior.stages||{}).some(([number,before])=>before.status==='COMPLETE'&&next.stages?.[number]?.status!=='COMPLETE')){
      // Expired readiness may already have removed current stage authority;
      // refreshing that cache does not discard the accepted historical work.
      // Real loss is compared against canonical prior authority at this epoch.
      priorAuthority=clone(prior);engine.recalculate(priorAuthority);
    }
    for(const [number,before] of Object.entries(priorAuthority.stages||{})){
      const after=next.stages?.[number];if(!after)continue;
      if(before.status==='COMPLETE'&&after.status!=='COMPLETE')add(number,'completed stage',number);
    }
    const infrastructure={generatedPrompts:'instructionId',responseProposals:'proposalId',responseValidations:'validationId',humanInputRequests:'requestId',humanInputAnswers:'answerId',executionFailures:'executionFailureId'};
    for(const family of new Set([...Object.keys(globalThis.closedLoopWorkflowSchema.RECORD_SCHEMAS),...Object.keys(infrastructure)])){
      if(globalThis.closedLoopWorkflowSchema.RECORD_SCHEMAS[family]?.recomputedProjection)continue;
      const identity=row=>engine.recordId(row,family)||String(row?.[infrastructure[family]]||''),after=new Map((next.projectData?.[family]||[]).map(row=>[identity(row),row]));
      for(const row of prior.projectData?.[family]||[]){
        if(!active(row)||!engine.isActiveRecord(row))continue;const id=identity(row);if(!id)continue;const replacement=after.get(id);
        // Regenerating an instruction supersedes its old transport, while its
        // accepted result remains governed by the owning acceptance operation.
        if(family==='generatedPrompts'&&String(replacement?.invalidatedBy||'').startsWith('PROMPT-SUPERSEDED-'))continue;
        if(family==='operationReservations'&&unansweredInstructionTransportReplacement(prior,next,row,replacement))continue;
        if(!active(replacement)||!engine.isActiveRecord(replacement))add(row.stage??engine.recordValue(row,'STAGE')??globalThis.closedLoopWorkflowSchema.RECORD_SCHEMAS[family]?.stage,family,id);
      }
    }
  }
  const effect={jobId:projectIdentity(next),projectRevision:Number(prior?.revision||0),priorProjectSha256:prior?(prior.projectSha256||projectSha256(prior)):null,historyActivationId:prior?.historyActivationId||null,candidateSha256:candidateWhenRequired&&!affected.size?null:projectSha256(candidate),replaces,affected:[...affected.values()].sort((a,b)=>a.stage-b.stage)};
  return {...effect,stage:effect.affected[0]?.stage||Number(next.activeStage||1),requiresConfirmation:Boolean(affected.size),confirmationKey:hash.sha256Value(effect)};
}
// Only a required confirmation is compared or reported here (error.impact), so
// only then is the candidate digest bound. Public impacts are unchanged.
function assertMutationConfirmation(prior,next,confirmation,derivedNext=null){
  const impact=globalThis.closedLoopWorkflowEngine.withReadinessEvaluationEpoch(()=>mutationImpactAtObservation(prior,next,derivedNext,true));
  if(impact.requiresConfirmation&&impact.confirmationKey!==confirmation?.confirmationKey){const error=storageError(confirmation?'The project or proposed correction changed. Review its updated effect.':'Review the correction and affected work before saving.','MUTATION_CONFIRMATION_REQUIRED');error.impact=impact;throw error;}
  return impact;
}
// Only this bounded application command can authorize its own deterministic
// stale-result retirement. The private symbol never crosses the RPC boundary;
// ordinary project replacement retains its operator confirmation requirement.
const NATIVE_PRODUCT_COMMAND_AUTHORITY=Symbol('native-product-command');
const VERIFIED_CANONICAL_WRITE=Symbol('private prepared canonical write');
function assertNativeProductCommand(command){
 const keys=['jobId','stage','results','expectedProjectRevision','expectedStateSha256','historyView'];
 if(!command||typeof command!=='object'||Array.isArray(command)||Object.keys(command).some(key=>!keys.includes(key))||typeof command.jobId!=='string'||!command.jobId.trim()||!Number.isInteger(command.stage)||!globalThis.closedLoopWorkflowSchema.NATIVE_PRODUCT_RESULT_CONTRACTS[command.stage]||!Number.isSafeInteger(command.expectedProjectRevision)||command.expectedProjectRevision<0||typeof command.expectedStateSha256!=='string'||!/^[a-f0-9]{64}$/.test(command.expectedStateSha256)||!Array.isArray(command.results)||!command.results.length)throw storageError('Native execution command has an invalid identity or result batch.','INVALID_NATIVE_PRODUCT_COMMAND');
 const seen=new Set();for(const item of command.results){if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!['testId','runtimeResult','inputArtifacts'].includes(key))||typeof item.testId!=='string'||!item.testId||seen.has(item.testId)||!item.runtimeResult||typeof item.runtimeResult!=='object'||Array.isArray(item.runtimeResult)||!Array.isArray(item.inputArtifacts))throw storageError('Native execution results must contain unique test identities and their exact observations.','INVALID_NATIVE_PRODUCT_COMMAND');seen.add(item.testId);}
}
async function commitNativeProductResultsLocal(command,operationId=null){
 assertNativeProductCommand(command);command=clone(command);if(pendingFirstUseRoot)await firstUsePendingWriteRoot();
 const prior=await readProject(command.jobId);
 if(!prior||Number(prior.revision)!==command.expectedProjectRevision||prior.projectSha256!==command.expectedStateSha256)throw storageError('The project changed while native tests were executing. Retained observations cannot replace a different revision.','STALE_PROJECT_REVISION');
 const next=clone(prior),engine=globalThis.closedLoopWorkflowEngine,productId=String(prior.job.CURRENT_PRODUCT_ID||'');
 // The engine is the single native-result owner. No caller-supplied candidate,
 // arbitrary mutation, human authority receipt or confirmation key is accepted.
 try{
  for(const item of command.results)engine.recordApplicationNativeProductResult(next,{stage:command.stage,testId:item.testId,productId,runtimeResult:item.runtimeResult,inputArtifacts:item.inputArtifacts});
  return await writeProject(next,{expectedProjectRevision:command.expectedProjectRevision,expectedStateSha256:command.expectedStateSha256,historyView:command.historyView,historyLabel:'Application-native test observations',operationId,[NATIVE_PRODUCT_COMMAND_AUTHORITY]:true});
 }catch(error){
  // A local rejection is not itself proof that the transaction did not commit.
  // Permit an exact retained-observation retry only after a successful read of
  // the unchanged source. A changed or unreadable state remains uncertain;
  // worker callers additionally use their durable operation receipt recovery.
  error.existingProjectsUnchanged=false;
  try{const retained=await readProject(command.jobId);error.existingProjectsUnchanged=Boolean(retained&&Number(retained.revision)===command.expectedProjectRevision&&retained.projectSha256===command.expectedStateSha256);}catch{}
  throw error;
 }
}
async function commitNativeProductResults(command){
 assertNativeProductCommand(command);
 if(useStoreWorker())return requestStoreWorker('COMMIT_NATIVE_PRODUCT_RESULTS',[command]);
 return commitNativeProductResultsLocal(command);
}
// Only the real worker's own native-cloned candidate can lend these documents
// to the write's synchronous derivation and independent validation. Public
// callers and replaced copy/validation authorities keep their original path.
const writePromptOwner=globalThis.closedLoopPromptEngine;
const applyWriteClone=Reflect.apply;
const nativeWriteClone=typeof globalThis.structuredClone==='function'&&
  /^function structuredClone\(\)\s*\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(globalThis.structuredClone))?globalThis.structuredClone:null;
function copyWriteCandidate(value,ownership){
 const copier=globalThis.structuredClone,copy=typeof copier==='function'?applyWriteClone(copier,globalThis,[value]):JSON.parse(JSON.stringify(value));
 const promptOwner=globalThis.closedLoopPromptEngine;
 promptOwner?.copyRetainedPromptContextFiles?.(value,copy);
 ownership.native=Boolean(nativeWriteClone)&&copier===nativeWriteClone&&promptOwner===writePromptOwner;
 return copy;
}
function withWriteProjectionDocuments(project,verifiedCopy,validators,action){
  if(!verifiedCopy||!STORE_WORKER||!nativeWriteClone||globalThis.structuredClone!==nativeWriteClone||
    globalThis.closedLoopPromptEngine!==writePromptOwner||globalThis.closedLoopWorkflowEngine!==mutationImpactComparisonEngine||
    !validators||!rootValidatorsUnchanged(validators))return action();
  const data=project.projectData;
  if(!Array.isArray(data?.rawResponses)||!data.rawResponses.some(row=>typeof row?.completeRawResponse==='string'&&row.completeRawResponse.length>=1048576))return action();
  const documents=[data.rawResponses,data.generatedOutputs,data.responseProposals,data.extractionManifests];
  if(!documents.every(Array.isArray))return action();
  const scope=hash.createCanonicalDigestScope(documents);
  if(!scope)return action();
  try{return hash.withCanonicalDigestScope(scope,action,new WeakSet(documents));}
  finally{hash.disposeCanonicalDigestScope(scope);}
}
async function prepareProjectWrite(project,options={}){
  if(options.initialMobileAcceptanceSession!==undefined&&(!options.createOnly||!options.initialMobileAcceptanceSession||typeof options.initialMobileAcceptanceSession!=='object'||Array.isArray(options.initialMobileAcceptanceSession)))throw storageError('Initial mobile sessions require a create-only project transaction.','MOBILE_ACCEPTANCE_CREATION_INVALID');
  const writeCopy={native:false},candidate=copyWriteCandidate(project,writeCopy),id=projectIdentity(candidate),verifiedRead=await readProjectForTransaction(id),prior=verifiedRead?.project,revision=Number(prior?.revision||0),next=copyVerifiedTree(candidate);
  const promptCopyOwner=globalThis.closedLoopPromptEngine;
  promptCopyOwner?.copyRetainedPromptContextFiles?.(candidate,next);delete next.projectSha256;
  if(options.expectedProjectRevision!==undefined&&options.expectedProjectRevision!==null&&Number(options.expectedProjectRevision)!==revision)throw storageError('Project changed before its checkpoint could be prepared.','STALE_PROJECT_REVISION');
  if(options.createOnly&&prior)throw storageError('This project already exists.','PROJECT_ALREADY_EXISTS');
  if(options.expectedStateSha256&&options.expectedStateSha256!==prior?.projectSha256)throw storageError('Project or pending response changed before preparation.','STALE_PROJECT_REVISION');
  assertProjectCollectionShape(next);
  assertCanonicalFieldValues(next);
  assertJobPointerIntegrity(next,prior);
  if(options[APPEND_ONLY_CANONICAL_WRITE])assertAppendOnlyDefinitionPreservation(prior,next);
  // An accepted change alters the length of a canonical array in the verified
  // prior. Observe that difference during encoding: a hook or getter cannot
  // turn an earlier peek at the candidate into evidence of different bytes.
  const priorCapture=options.skipUnchanged&&verifiedRead&&verifiedRead.digest===prior.projectSha256&&packageDigestNativesUnchanged(nullRootDigestScope)?capturedIntegrityProofs.get(verifiedRead):null;
  const priorAccepted=priorCapture?.nodes&&priorCapture.snapshot===verifiedRead.snapshot?priorCapture.snapshot.projectData?.acceptedChanges:null;
  const acceptedCount=priorAccepted&&guardedGraphOperations().array(priorAccepted)?priorAccepted.length:null;
  const candidateDigest=acceptedCount!==null&&typeof hash.sha256ValueUnlessArrayLengthDiffers==='function'?hash.sha256ValueUnlessArrayLengthDiffers(canonicalProject(candidate),'projectData','acceptedChanges',acceptedCount):projectSha256(candidate);
  if(options.skipUnchanged&&candidateDigest!==null&&prior?.projectSha256===candidateDigest){
    const candidateProof=verifiedProjectIntegrity(candidate,candidateDigest);
    // The context-copy target must still match the measured candidate. Capture
    // before persistence can yield to a retained target's queued mutation.
    if(!verifiedValuesEqual(canonicalProject(candidateProof.snapshot),canonicalProject(next)))throw storageError('The prepared project changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');
    const integrity=verifiedProjectIntegrity(next,candidateDigest);await persistProjectPromptFiles(next);
    if(!unchangedVerifiedProject(integrity,next,candidateDigest))throw storageError('The prepared project changed before commit. Prepare the current candidate again.','STALE_PROJECT_REVISION');
    const preparedHistory=await prepareHistoryCommit(next,prior,{label:options.historyLabel,view:options.historyView,verifiedRead,verifiedDigests:[[next,candidateDigest]],verifiedIntegrity:[verifiedRead,integrity],[IN_SESSION_HISTORY_PAIRS]:true});
    prepareHistoryPublication(preparedHistory);
    return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior.projectSha256,preparedHistory,[VERIFIED_CANONICAL_WRITE]:{read:verifiedRead,integrity,digest:candidateDigest}}};
  }
  for(const source of prior?.projectData?.migrationArchives||[])if(source?.kind===ORIGINAL_SOURCE_KIND&&source.schema===ORIGINAL_SOURCE_SCHEMA&&!next.projectData?.migrationArchives?.some(row=>equivalent(row,source)))throw storageError('An existing original-source archive cannot be changed or removed by a canonical save.','SOURCE_ARCHIVE_MUTATED');
  next.revision=(options.incrementRevision??true)?revision+1:revision;
  const engine=globalThis.closedLoopWorkflowEngine;engine.ensureShape(next);
  engine.reconcileReservationRevisions(next);
  // writeProjectRow derives this exact prepared value at commit under current
  // authority; here it is validated statically, projection receipt included.
  // A static refusal still reports the derived issues, and missing prompt
  // context is persisted only after the derived check (below). A same-revision
  // rewrite can commit as unchanged without that check, so it still derives here.
  const commitDerives=!prior||Number(next.revision)!==revision;
  // A write that may certify its root records the validators before validating
  // and keeps them only if they are unchanged after the validation below.
  const validatorsBefore=options[ROOT_CERTIFICATE_WRITE]===true?captureRootValidators(initialRootDigestPrimitives):null;
  // A canonical change can introduce a newly accepted target file. The prior
  // read verifies only the old version; derive this version from its own bytes
  // before both checkpoint preparation and the commit-time integrity check.
  await observeProjectArtifactCustody(next);
  // Keep derivation, confirmation and independent validation in their original
  // order. An exact-input hash scope ends before the next asynchronous step.
  const validateCandidate=()=>{
    engine.recalculate(next);
    if(options[NATIVE_PRODUCT_COMMAND_AUTHORITY]!==true)assertMutationConfirmation(prior,candidate,options.mutationConfirmation,next);
    try{assertProjectIntegrity(next,{prior,verifyDerived:!commitDerives,requireCurrentProjection:true});}catch(error){if(commitDerives&&error?.code==='PROJECT_INTEGRITY_FAILED')assertProjectIntegrity(next,{prior});throw error;}
  };
  withWriteProjectionDocuments(next,writeCopy.native&&promptCopyOwner===writePromptOwner,validatorsBefore,validateCandidate);
  // Bind the validated value and the validators that just validated it in the
  // same synchronous turn; the commit compares the prepared value with this
  // receipt again, and History encodes the receipt's private capture.
  const writeValidators=validatorsBefore&&rootValidatorsUnchanged(validatorsBefore)?validatorsBefore:null;
  const primitive=rootDigestPrimitivesUnchanged(initialRootDigestPrimitives)?initialRootDigestPrimitives:null,measured=primitive?historyProjectDigests(next):null,pair=measured&&rootDigestPrimitivesUnchanged(primitive)?measured:null;
  const digest=pair?pair.projectSha256:projectSha256(next),integrity=verifiedProjectIntegrity(next,digest);
  await persistProjectPromptFiles(next,commitDerives?()=>{const found=derivedProjectIntegrityIssues(next);if(found.length)throw Object.assign(storageError('Canonical project integrity validation failed: '+found.join(' | '),'PROJECT_INTEGRITY_FAILED'),{issues:found});}:null);
  const preparedHistory=await prepareHistoryCommit(next,prior,{label:options.historyLabel,view:options.historyView,artifactRows:options.creation?.artifacts||null,verifiedRead,verifiedDigests:[[next,digest,pair?.workSha256]],verifiedIntegrity:[...(verifiedRead?[verifiedRead]:[]),integrity],privateEncodeSources:new Map([[next,integrity.snapshot]]),[IN_SESSION_HISTORY_PAIRS]:true});
  if(options.creation)preparedHistory.state.commandReceipts={...(preparedHistory.state.commandReceipts||{}),[options.creation.receiptKey]:clone(options.creation.receipt)};
  prepareHistoryPublication(preparedHistory);
  return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior?.projectSha256||null,preparedHistory,[VERIFIED_CANONICAL_WRITE]:{read:verifiedRead,integrity,digest,primitive:pair?primitive:null,validators:pair?writeValidators:null}}};
}
async function writeProject(project,options={}){
  options={skipUnchanged:true,...options};
  if(options.initialMobileAcceptanceSession!==undefined&&(!options.createOnly||options.operational))throw storageError('Initial mobile sessions require a create-only project transaction.','MOBILE_ACCEPTANCE_CREATION_INVALID');
  if(options.pendingArtifacts!==undefined&&!options.operational)throw storageError('Pending returned bytes require an operational response transaction.','PENDING_ARTIFACTS_UNSUPPORTED');
  if(useStoreWorker())return requestStoreWorker('WRITE_PROJECT',[project,options]);
  if(pendingFirstUseRoot)await firstUsePendingWriteRoot();
  if(!options.operational)options={...options,[APPEND_ONLY_CANONICAL_WRITE]:true};
  options={...options,[ROOT_CERTIFICATE_WRITE]:true};
  assertCanonicalFieldValues(project);
  if(options.operational)return writeOperationalProject(project,options);
  if(!projectIdentity(project))throw new Error('A project without a JOB_ID cannot be committed.');
  const prepared=await prepareProjectWrite(project,options);fault('before-project-transaction');const tx=await openTransaction(options.creation?[PROJECTS,ARTIFACTS,META]:[PROJECTS,META],'readwrite');
  try{const next=await writeProjectRow(prepared.project,tx,prepared.options);fault('before-transaction-commit');await complete(tx);
    const proof=prepared.options[VERIFIED_CANONICAL_WRITE],committedRow=proof?.committedRow,committedProject=committedRow?.project||proof?.integrity?.snapshot,committedDigest=committedRow?.projectSha256||proof?.digest;
    // Completion is durable. A hook-retained writer result is not a new source
    // of truth; compare it with the private actual row (or checked no-op input).
    try{
      const assertCommittedReturn=()=>{if(!committedProject||next.projectSha256!==committedDigest||!verifiedValuesEqual(canonicalProject(committedProject),canonicalProject(next)))throw storageError('The committed project return changed during completion or context restoration.','STALE_PROJECT_REVISION');};
      assertCommittedReturn();
      if(committedRow){const privateCommitted=copyVerifiedTree(next),committedIntegrity=verifiedProjectIntegrity(privateCommitted,next.projectSha256,CAPTURED_PROJECT_INTEGRITY);globalThis.closedLoopPromptEngine?.copyRetainedPromptContextFiles?.(next,privateCommitted);assertCommittedReturn();recentOperationalCommitRead=carryCapturedIntegrity({row:committedRow,journal:undefined,storage:proof.committedStorage,...committedIntegrity,retainedRoot:mintWriteRootCertificate(prepared.options.preparedHistory,next.projectSha256,proof.primitive,proof.validators,proof.derivation)},committedIntegrity);}
      // A 'Previous project' reference this write committed gains its proof.
      if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(projectIdentity(next),prepared.options.preparedHistory);
      notifyProjectChange(next);return next;
    }catch(error){
      recentOperationalCommitRead=null;
      throw Object.assign(storageError('The project was committed, but its returned values or context are unavailable. Reload and verify the saved project before continuing.','COMMITTED_PROJECT_UNAVAILABLE'),{committed:true,existingProjectsUnchanged:false,jobId:projectIdentity(committedProject),revision:Number(committedProject?.revision),projectSha256:committedDigest,cause:error});
    }
  }catch(error){try{tx.abort();}catch{}throw error;}
}

function validateDeleteReceipt(key,receipt,jobId){
  const shape=globalThis.closedLoopWorkflowSchema.validateCommandReceiptShape('DELETE_PROJECT',receipt);
  if(!shape.valid||key!=='deleteReceipt:'+receipt.idempotencyKey||receipt.jobId!==jobId)throw storageError('The saved removal receipt is incomplete or has an invalid binding. Restore a verified backup before retrying.','DELETE_BINDING_INVALID');
  return true;
}
function validateHistoryCommandReceipts(receipts,jobId){
  if(receipts===undefined)return;
  if(!receipts||typeof receipts!=='object'||Array.isArray(receipts))throw storageError('Saved command receipts are incomplete. Restore a verified backup.','COMMAND_RECEIPTS_INVALID');
  for(const [key,receipt] of Object.entries(receipts)){
    if(key.startsWith('cloneReceipt:'))validateCloneReceipt(key,receipt,jobId);
    else if(key.startsWith('deleteReceipt:'))validateDeleteReceipt(key,receipt,jobId);
    else throw storageError('Saved history contains an unrecognized command receipt.','COMMAND_RECEIPTS_INVALID');
  }
}
function validateCloneReceipt(key,receipt,jobId){
  const shape=globalThis.closedLoopWorkflowSchema.validateCommandReceiptShape('CLONE',receipt);
  if(!shape.valid)throw Object.assign(storageError('The saved copy receipt is incomplete or inconsistent. Restore a verified backup before retrying.','CLONE_BINDING_INVALID'),{receiptIssue:shape});
  const payload={operation:'CLONE',sourceJobId:receipt?.sourceJobId,sourceProjectSha256:receipt?.sourceProjectSha256};
  if(key!=='cloneReceipt:'+receipt.commandId||receipt.sourceJobId===receipt.resultingJobId||![receipt.sourceJobId,receipt.resultingJobId].includes(jobId)||receipt.payloadSha256!==hash.hashRegistered('CLONE_COMMAND',payload)||receipt.mappingManifestSha256!==hash.hashRegistered('CLONE_MAPPING_MANIFEST',receipt.mappingManifest))throw storageError('The saved copy receipt has an invalid binding.','CLONE_BINDING_INVALID');
  const manifest=receipt.mappingManifest;
  if(manifest.sourceJobId!==receipt.sourceJobId||manifest.resultingJobId!==receipt.resultingJobId)throw storageError('The saved copy mapping is invalid.','CLONE_BINDING_INVALID');
  const old=new Set(),fresh=new Set();
  for(const row of manifest.files){if(!/^ARTIFACT-[0-9a-v]{32}$/.test(row.artifactId)||row.sourceArtifactId===row.artifactId||old.has(row.sourceArtifactId)||fresh.has(row.artifactId))throw storageError('The saved copy file mapping is invalid.','CLONE_BINDING_INVALID');old.add(row.sourceArtifactId);fresh.add(row.artifactId);}
  return true;
}
function sameCopiedFileIdentity(actual,expected){return Boolean(actual&&expected&&['artifactId','filename','mediaType','byteSize','sha256'].every(field=>actual[field]===expected[field]));}
// The kept Stage 01 text of a file that starts with a UTF-8 byte-order mark keeps that mark; Blob.text() drops it.
function sameCopiedTextProjection(kept,projected){return kept===projected||kept==='\uFEFF'+projected;}
async function prepareCopiedInputs(project,source,commandId,payloadSha256){
  const engine=globalThis.closedLoopWorkflowEngine,schema=globalThis.closedLoopWorkflowSchema,artifacts=[],mapping=[];
  for(const field of schema.HUMAN_INTAKE_FIELDS)if(Object.hasOwn(source.job,field)&&source.job[field]!==undefined)project.job[field]=clone(source.job[field]);
  project.job.JOB_TITLE=source.job.JOB_TITLE?`${source.job.JOB_TITLE} — copy`:'Project copy';
  const inputs={objective:'EXACT_USER_OBJECTIVE_VERBATIM',suppliedMaterials:'SUPPLIED_MATERIALS_INVENTORY',requiredOutputFormat:'REQUIRED_OUTPUT_FORMAT',deadlineOrTemporalScope:'DEADLINE_OR_TEMPORAL_SCOPE',desiredSourceCount:'DESIRED_SOURCE_COUNT',knownAuthorities:'KNOWN_AUTHORITATIVE_SOURCES',availableTools:'AVAILABLE_TOOLS',prohibitedActions:'PROHIBITED_ACTIONS'};
  project.projectData.userEntered={suppliedArtifactFiles:{},suppliedArtifactText:{},explicitRequirements:String(project.job.EXPLICIT_USER_REQUIREMENTS||'').split(/\r?\n/).filter(Boolean)};
  for(const [key,field] of Object.entries(inputs))if(project.job[field]!==undefined)project.projectData.userEntered[key]=clone(project.job[field]);
  for(const [oldId,metadata] of Object.entries(source.projectData.userEntered?.suppliedArtifactFiles||{}).sort(([a],[b])=>a<b?-1:a>b?1:0)){
    let original;try{original=await getArtifact(oldId);}catch(error){if(!['ARTIFACT_BYTE_REFERENCE_INVALID','ARTIFACT_BYTES_UNAVAILABLE','ARTIFACT_LEGACY_BYTES_INVALID'].includes(error.code))throw error;throw storageError('A supplied input file is missing or corrupt. Restore the source from History or a verified backup before copying.','CLONE_SOURCE_FILE_INVALID');}const canonical=engine.records(source,'artifacts',{active:false}).find(row=>engine.recordId(row,'artifacts')===oldId);
    const identity=canonical?{artifactId:oldId,filename:engine.recordValue(canonical,'FILENAME'),mediaType:engine.recordValue(canonical,'TYPE'),byteSize:Number(engine.recordValue(canonical,'BYTE_SIZE')),sha256:engine.recordValue(canonical,'SHA256')}:null;
    if(!identity||!sameCopiedFileIdentity(original,identity)||!sameCopiedFileIdentity(metadata,identity)||original.jobId!==source.job.JOB_ID||!(original.blob instanceof Blob)||original.byteSize!==original.blob.size||await hash.sha256Bytes(original.blob)!==original.sha256)throw storageError('A supplied input file is missing or corrupt. Restore the source from History or a verified backup before copying.','CLONE_SOURCE_FILE_INVALID');
    const artifactId=engine.allocateId(project,'artifacts',{commandId,targetSlot:oldId,idempotencyKey:'CLONE_INPUT',payload:{payloadSha256,sha256:original.sha256,byteSize:original.byteSize,filename:original.filename}}),lineage={stage:1,role:'STAGE_ARTIFACT',logicalPath:original.filename,origin:'COPIED_HUMAN_INPUT'},row={artifactId,jobId:project.job.JOB_ID,blob:original.blob,filename:original.filename,mediaType:original.mediaType,byteSize:original.byteSize,sha256:original.sha256,lineage,createdAt:now()};
    artifacts.push(row);mapping.push({sourceArtifactId:oldId,artifactId,sha256:row.sha256,byteSize:row.byteSize,filename:row.filename,mediaType:row.mediaType});
    engine.registerArtifactBytes(project,{stage:1,artifactId,filename:row.filename,mediaType:row.mediaType,byteSize:row.byteSize,sha256:row.sha256,lineage});
    const file={artifactId,filename:row.filename,sha256:row.sha256,byteSize:row.byteSize,mediaType:row.mediaType};
    project.projectData.userEntered.suppliedArtifactFiles[artifactId]=file;
    const listing=source.projectData.userEntered?.suppliedArchiveMembers?.[oldId];
    if(listing){if(String(listing.archiveSha256||'')!==String(identity.sha256)||Number(listing.archiveByteSize)!==Number(identity.byteSize))throw storageError('A supplied input file is missing or corrupt. Restore the source from History or a verified backup before copying.','CLONE_SOURCE_FILE_INVALID');project.projectData.userEntered.suppliedArchiveMembers={...project.projectData.userEntered.suppliedArchiveMembers,[artifactId]:clone(listing)};}
    const text=source.projectData.userEntered?.suppliedArtifactText?.[oldId];
    if(text){if(!sameCopiedFileIdentity(text,identity)||typeof text.text!=='string'||!sameCopiedTextProjection(text.text,await row.blob.text()))throw storageError('A supplied input text no longer matches its file. Restore the source input before copying.','CLONE_SOURCE_FILE_INVALID');project.projectData.userEntered.suppliedArtifactText[artifactId]={...file,text:text.text};}
    project.stages[1].authorizedFiles.push({artifactId,name:row.filename,type:row.mediaType,size:row.byteSize,sha256:row.sha256,stage:'STAGE 01',role:globalThis.closedLoopCore.STAGES[0].role,retainedBytes:true,availability:'Copied bytes verified and retained with this project.',addedAt:now()});
  }
  engine.recordHumanInputVersion(project,schema.HUMAN_INTAKE_FIELDS,'HUMAN_OPERATOR');
  return {artifacts,mapping};
}
async function readCompletedCopy(receiptKey,completedCopy,sourceId,payloadSha256){
  validateCloneReceipt(receiptKey,completedCopy,sourceId);
  if(completedCopy.sourceJobId!==sourceId||completedCopy.payloadSha256!==payloadSha256)throw storageError('This copy command was already used for a different source version.','IDEMPOTENCY_PAYLOAD_CONFLICT');
  const retained=await readProject(completedCopy.resultingJobId);
  if(retained)return retained;
  throw storageError('This copy already completed. Restore that copy from History or its backup.','CREATED_PROJECT_RETAINED');
}
const COPY_WORKER_OPERATION=Symbol('copy worker operation');
function copyProjectWorkerCommand(command,operationId){
  if(typeof command?.commandId!=='string'||!command.commandId||typeof command?.sourceJobId!=='string'||!command.sourceJobId)throw storageError('A copy requires an identified command and source project.','CLONE_SOURCE_REQUIRED');
  return createProject({...command,[COPY_WORKER_OPERATION]:operationId});
}
async function createProject({commandId=crypto.randomUUID(),sourceJobId=null,expectedSourceSha256=null,[COPY_WORKER_OPERATION]:operationId=null}={}){
  const command=String(commandId||'');if(!command)throw storageError('A project creation command identity is required.','PROJECT_COMMAND_REQUIRED');
  const sourceId=sourceJobId===null?null:String(sourceJobId),payload=sourceId?{operation:'CLONE',sourceJobId:sourceId,sourceProjectSha256:expectedSourceSha256}:{operation:'CREATE_PROJECT'},payloadSha256=sourceId?hash.hashRegistered('CLONE_COMMAND',payload):hash.sha256Value(payload),receiptKey='cloneReceipt:'+command;
  if(sourceId&&!/^[a-f0-9]{64}$/.test(String(expectedSourceSha256||'')))throw storageError('Select the exact saved source version before copying.','CLONE_SOURCE_REQUIRED');
  if(sourceId&&useStoreWorker()){
    // Both History publications and their private preparations must belong to
    // the transaction's realm. Send only the operator's original command.
    let copied;
    try{copied=await requestStoreWorker('COPY_PROJECT',[{commandId:command,sourceJobId:sourceId,expectedSourceSha256}]);}
    catch(error){
      // An exact replay may return an earlier copy without making a new
      // operation receipt. Its original committed receipt still owns the result.
      if(error?.code!=='STORAGE_WORKER_STOPPED')throw error;
      const completed=await metaGet(receiptKey);
      if(!completed)throw error;
      return readCompletedCopy(receiptKey,completed,sourceId,payloadSha256);
    }
    const receipt=await metaGet(receiptKey);
    validateCloneReceipt(receiptKey,receipt,sourceId);
    if(receipt.sourceJobId!==sourceId||receipt.payloadSha256!==payloadSha256||receipt.resultingJobId!==projectIdentity(copied))throw storageError('The returned project does not match the recorded copy command.','CLONE_BINDING_INVALID');
    return copied;
  }
  const engine=globalThis.closedLoopWorkflowEngine,family=engine.INFRA_ID_FAMILIES['projects:JOB'];
  for(let attempt=0;attempt<8;attempt++){
    const completedCopy=await metaGet(receiptKey);
    if(completedCopy)return readCompletedCopy(receiptKey,completedCopy,sourceId,payloadSha256);
    const prior=await metaGet('canonicalProjectAllocation')||{generation:0,sequence:0,receipts:[]};
    const existing=prior.receipts.find(row=>row.commandId===command);
    if(existing){if(existing.payloadSha256!==payloadSha256)throw storageError('This creation command was already used with different content.','IDEMPOTENCY_PAYLOAD_CONFLICT');const project=await readProject(existing.resultingId);if(project)return project;throw storageError('This creation already completed. Its project is available in History.','CREATED_PROJECT_RETAINED');}
    const source=sourceId?await readProject(sourceId):null;
    if(sourceId&&(!source||source.projectSha256!==expectedSourceSha256))throw storageError('The source project changed. Select its current saved version before copying.','STALE_PROJECT_REVISION');
    const allocationSequence=Number(prior.sequence)+1;
    if(!Number.isSafeInteger(allocationSequence))throw storageError('The project allocation sequence is exhausted.','ALLOCATION_SEQUENCE_INVALID');
    const retainedIds=new Set([...(await listProjectSummaries()).map(projectIdentity),...(await listRecoverableProjects()).map(row=>row.jobId)]);
    const known=new Map(prior.receipts.map(row=>[row.resultingId,row.inputTuple]));
    const allocation=hash.allocateCanonicalIdWithCollisionCheck({familyPrefix:family.prefix,familyNamespace:family.familyNamespace,jobNamespace:'closed-loop-global/project-metadata',commandId:command,targetSlot:'',parentId:'',allocationSequence},{exists:id=>known.get(id)||(retainedIds.has(id)?true:null)});
    const receipt={schema:'closed-loop-allocation-receipt/1',algorithmVersion:hash.idVersion,familyPrefix:family.prefix,familyNamespace:family.familyNamespace,jobNamespace:allocation.payload.jobNamespace,collection:'projects',commandId:command,targetSlot:'',parentId:'',inputTuple:allocation.payload,allocationSequence,collisionCounter:allocation.collisionCounter,collisionCheck:'CHECKED_AGAINST_ACTIVE_AND_RETAINED_PROJECT_IDENTITIES',resultingId:allocation.id,projectRevision:0,revisionMeaning:'ALLOCATION_INPUT',retryIdentity:hash.sha256Value({commandId:command,operation:'CREATE_PROJECT'}),payloadSha256:hash.sha256Value({operation:'CREATE_PROJECT'})};
    receipt.payloadSha256=payloadSha256;
    const project=globalThis.closedLoopCore.createBlankState(allocation.id);engine.ensureShape(project);project.projectData.allocationReceipts.push(receipt);project.job.DATE_OPENED=now();project.activeView='Project';
    let creation=null;
    if(source){
      const {artifacts,mapping}=await prepareCopiedInputs(project,source,command,payloadSha256),mappingManifest={schema:'closed-loop-clone-mapping/1',sourceJobId:sourceId,resultingJobId:allocation.id,files:mapping};
      const cloneReceipt={schema:'closed-loop-clone-command-receipt/1',commandId:command,sourceJobId:sourceId,sourceProjectSha256:expectedSourceSha256,payloadSha256,resultingJobId:allocation.id,mappingManifest,mappingManifestSha256:hash.hashRegistered('CLONE_MAPPING_MANIFEST',mappingManifest),result:true};
      const sourceState=await metaGet(historyKey(sourceId));if(!sourceState)throw storageError('Save a recovery checkpoint for the source before copying.','HISTORY_CHECKPOINT_REQUIRED');
      const sourceHistory={state:{...clone(sourceState),generation:Number(sourceState.generation)+1,commandReceipts:{...(sourceState.commandReceipts||{}),[receiptKey]:cloneReceipt}},expectedGeneration:Number(sourceState.generation),snapshots:[],newFiles:[]};
      prepareHistoryPublication(sourceHistory);
      creation={receiptKey,receipt:cloneReceipt,artifacts,sourceHistory};
    }
    engine.createNewJobReset(project,{humanInputReused:Boolean(source),reusedArtifactIds:creation?.artifacts.map(row=>row.artifactId)||[]});
    const state={generation:prior.generation+1,sequence:allocationSequence,receipts:[...prior.receipts,receipt]};
    try{return await writeProject(project,{expectedProjectRevision:0,incrementRevision:false,createOnly:true,creation,operationId,projectAllocation:{expectedGeneration:prior.generation,state}});}
    catch(error){if(!['PROJECT_ALLOCATION_CONFLICT','PROJECT_ALREADY_EXISTS','CLONE_ALREADY_COMMITTED'].includes(error?.code))throw error;}
  }
  throw storageError('Project creation could not obtain a current allocation. Retry after the other creation finishes.','PROJECT_ALLOCATION_CONFLICT');
}

async function restoreProjectAllocation(tx,project){
  const receipts=(project.projectData?.allocationReceipts||[]).filter(row=>row.collection==='projects');
  if(!receipts.length)return;
  if(receipts.length!==1||receipts[0].resultingId!==projectIdentity(project))throw storageError('The saved project contains an incompatible creation identity.','PROJECT_ALLOCATION_INVALID');
  globalThis.closedLoopWorkflowEngine.validateAllocationReceipts(project);
  const receipt=receipts[0],meta=tx.objectStore(META),prior=(await request(meta.get('canonicalProjectAllocation')))?.value||{generation:0,sequence:0,receipts:[]};
  const existing=prior.receipts.find(row=>row.commandId===receipt.commandId||row.resultingId===receipt.resultingId);
  if(existing){if(hash.sha256Value(existing)!==hash.sha256Value(receipt))throw storageError('The saved creation conflicts with a completed project command.','IDEMPOTENCY_PAYLOAD_CONFLICT');return;}
  meta.put({key:'canonicalProjectAllocation',value:{generation:prior.generation+1,sequence:Math.max(prior.sequence,receipt.allocationSequence),receipts:[...prior.receipts,clone(receipt)]},updatedAt:now()});
}

async function writeAllIndexed(projects){
  if(!Array.isArray(projects))throw new TypeError('Project storage payload must be an array.');
  const candidates=projects.filter(project=>projectIdentity(project));
  if(new Set(candidates.map(projectIdentity)).size!==candidates.length)throw storageError('Bulk project storage contains duplicate JOB_ID values.','DUPLICATE_PROJECT_ID');
  const prepared=[];for(const project of candidates)prepared.push(await prepareProjectWrite(project,{expectedProjectRevision:Number(project.revision||0),skipUnchanged:true,[APPEND_ONLY_CANONICAL_WRITE]:true}));
  fault('before-project-transaction');const tx=await openTransaction([PROJECTS,META],'readwrite'),saved=[];
  try{for(const item of prepared)saved.push(await writeProjectRow(item.project,tx,item.options));fault('before-transaction-commit');await complete(tx);for(const project of saved)notifyProjectChange(project);return saved;}catch(error){try{tx.abort();}catch{}throw error;}
}

function writeAll(projects,storage){return storage?writeAllLegacy(projects,storage):writeAllIndexed(projects);}

async function replaceProjectIndexed(projectsOrProject,projectOrOptions){
  if(Array.isArray(projectsOrProject)){const project=projectOrOptions;return writeProject(project,{expectedProjectRevision:Number(project?.revision||0)});}
  return writeProject(projectsOrProject,projectOrOptions||{});
}
function replaceProject(projectsOrProject,projectOrOptions,storage){if(Array.isArray(projectsOrProject)&&storage){const next=clone(projectsOrProject),project=projectOrOptions,id=projectIdentity(project),i=next.findIndex(x=>projectIdentity(x)===id);if(i<0)next.unshift(clone(project));else next[i]=clone(project);writeAllLegacy(next,storage);return next;}return replaceProjectIndexed(projectsOrProject,projectOrOptions);}

async function transactIndexed(projectsOrJobId,jobIdOrExpected,mutatorOrOptions){
  const jobId=String(projectsOrJobId||''),expected=Number(jobIdOrExpected),mutator=mutatorOrOptions;
  if(typeof mutator!=='function')throw new TypeError('Transaction mutator must be a function.');
  const before=await readProject(jobId);if(!before)throw new Error('Project is unavailable.');
  if(Number(before.revision)!==expected)throw storageError('Project revision changed.','STALE_PROJECT_REVISION');
  const next=clone(before),result=runSynchronousMutator(mutator,next,clone(before));
  return {project:await writeProject(next,{expectedProjectRevision:expected}),result};
}

function transact(projectsOrJobId,jobIdOrExpected,mutatorOrOptions,storage){if(Array.isArray(projectsOrJobId)&&storage){const next=clone(projectsOrJobId),id=String(jobIdOrExpected||''),i=next.findIndex(x=>projectIdentity(x)===id);if(i<0)throw new Error(`Project ${id} is not available for transaction.`);const before=clone(next[i]),result=runSynchronousMutator(mutatorOrOptions,next[i],before);writeAllLegacy(next,storage);return {projects:next,project:next[i],result};}return transactIndexed(projectsOrJobId,jobIdOrExpected,mutatorOrOptions);}

async function removeProjectIndexed(projectsOrJobId,options={}){
  const jobId=String(projectsOrJobId||'').trim(),expected=options?.expectedProjectRevision,replacementSelectedProjectId=String(options?.replacementSelectedProjectId||'').trim(),suppressRetainedProject=Boolean(options?.suppressRetainedProject);
  if(!jobId)throw storageError('JOB_ID is required for project deletion.','PROJECT_DELETE_JOB_ID_REQUIRED');
  if(replacementSelectedProjectId===jobId)throw storageError('The deleted project cannot also be the replacement selected project.','INVALID_PROJECT_DELETE_REPLACEMENT');
  // A caller that names no command is identified by the exact saved project it
  // removes: the stored project or, once that removal has committed, the
  // project digest its retained History records as removed. A JOB_ID and
  // revision recur when a removed project is imported again, so they alone
  // are not one command. A named command is still looked up before any read.
  const observedPhysical={},unnamed=!options.idempotencyKey,stored=unnamed?await readProject(jobId,{[PHYSICAL_SOURCE_CAPTURE]:observedPhysical}):null,removedHistory=unnamed&&!stored?await metaGet(historyKey(jobId)):null;
  const payload={jobId,expectedProjectRevision:expected??null,replacementSelectedProjectId,suppressRetainedProject},payloadSha256=hash.sha256Value(payload),idempotencyKey=String(options.idempotencyKey||hash.sha256Value({jobId,expected:expected??null,projectSha256:(stored?stored.projectSha256:removedHistory?.removed?removedHistory.activeProjectSha256:null)??null})),receiptKey='deleteReceipt:'+idempotencyKey;
  const receipt=await metaGet(receiptKey);if(receipt){validateDeleteReceipt(receiptKey,receipt,jobId);if(receipt.payloadSha256!==payloadSha256)throw storageError('The deletion retry has different consequences.','IDEMPOTENCY_PAYLOAD_CONFLICT');return receipt.result;}
  const observed=unnamed?stored:await readProject(jobId,{[PHYSICAL_SOURCE_CAPTURE]:observedPhysical});if(!observed)return false;
  if(expected!==undefined&&Number(observed.revision)!==Number(expected))throw storageError('Project changed before deletion.','STALE_PROJECT_REVISION');
  const prepared=await prepareHistoryCommit(observed,observed,{label:'Before removal',view:options.historyView||historyPendingView(await metaGet(historyKey(jobId)))||null});prepared.state.removed=true;
  const deletionReceipt={jobId,commandId:String(options.commandId||'DELETE-'+idempotencyKey),idempotencyKey,payloadSha256,result:true,committedMetadataSequence:prepared.state.generation,retentionExpiry:new Date(Date.now()+30*24*60*60*1000).toISOString()};prepared.state.commandReceipts={...(prepared.state.commandReceipts||{}),[receiptKey]:deletionReceipt};
  validateDeleteReceipt(receiptKey,deletionReceipt,jobId);prepareHistoryPublication(prepared);
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite'),projects=tx.objectStore(PROJECTS),artifacts=tx.objectStore(ARTIFACTS),meta=tx.objectStore(META);
  try{
    const retry=await request(meta.get(receiptKey));if(retry){validateDeleteReceipt(receiptKey,retry.value,jobId);if(retry.value.payloadSha256!==payloadSha256)throw storageError('The deletion retry has different consequences.','IDEMPOTENCY_PAYLOAD_CONFLICT');await complete(tx);return retry.value.result;}
    const prior=await projectRowWithOperations(tx,jobId,null,observedPhysical);if(!prior||prior.projectSha256!==observed.projectSha256)throw storageError('Another tab changed this project before deletion.','STALE_PROJECT_REVISION');
    await commitHistory(tx,prepared);
    if(expected!==undefined&&expected!==null&&Number(prior.revision)!==Number(expected)){const error=storageError(`Project revision conflict for ${jobId}: expected ${expected}, found ${prior.revision}.`,'STALE_PROJECT_REVISION');throw error;}
    if(replacementSelectedProjectId){const replacement=await request(projects.get(replacementSelectedProjectId));if(!replacement)throw storageError(`Replacement project ${replacementSelectedProjectId} is not stored.`,'PROJECT_DELETE_REPLACEMENT_MISSING');}
    const artifactRows=await request(artifacts.index('jobId').getAll(jobId)),projectRemoval=await preparePhysicalRowRemoval(tx,PROJECTS,jobId,'project'),journalRemoval=await preparePhysicalRowRemoval(tx,META,operationalKey(jobId),'value');commitPhysicalRowRemoval(tx,projectRemoval);commitPhysicalRowRemoval(tx,journalRemoval);for(const artifact of artifactRows)if(String(artifact.jobId)===jobId)artifacts.delete(artifact.artifactId);
    const selected=await request(meta.get('selectedProject'));if(String(selected?.value||'')===jobId){if(replacementSelectedProjectId)meta.put({key:'selectedProject',value:replacementSelectedProjectId,updatedAt:now()});else meta.delete('selectedProject');}
    const projectUiRow=await request(meta.get('projectUi'));if(projectUiRow?.value&&typeof projectUiRow.value==='object'&&!Array.isArray(projectUiRow.value)&&Object.prototype.hasOwnProperty.call(projectUiRow.value,jobId)){const nextProjectUi=clone(projectUiRow.value);delete nextProjectUi[jobId];meta.put({key:'projectUi',value:nextProjectUi,updatedAt:now()});}
    if(suppressRetainedProject)meta.put({key:'retainedProjectSuppressed',value:{jobId,at:now()},updatedAt:now()});
    const lastCommitted=await request(meta.get('lastCommittedRevision'));if(String(lastCommitted?.value?.jobId||'')===jobId)meta.delete('lastCommittedRevision');for(const key of ['lastVerifiedExport:'+jobId,'lastArtifactVerification:'+jobId])meta.delete(key);
    // The idempotency receipt contains no project data. Recovery snapshots are
    // retained separately under the user's recoverable-history requirements.
    meta.put({key:receiptKey,value:deletionReceipt,updatedAt:now()});
    fault('during-project-delete');await complete(tx);forgetArtifactCustody(jobId);notifyProjectChange({job:{JOB_ID:jobId}},{type:'PROJECT_DELETED',replacementSelectedProjectId:replacementSelectedProjectId||null});return true;
  }catch(error){try{tx.abort();}catch{}throw error;}
}
function removeProject(projectsOrJobId,jobIdOrStorage,storage){if(Array.isArray(projectsOrJobId)&&storage){const next=clone(projectsOrJobId).filter(project=>projectIdentity(project)!==String(jobIdOrStorage||''));writeAllLegacy(next,storage);return next;}return removeProjectIndexed(projectsOrJobId,jobIdOrStorage||{});}

// Canonical occurrences retain independent identities; immutable payload bytes
// share the existing per-project History body address. This private carrier is
// removed at the public row boundary, so export and callers still receive Blob.
// Reader-only support: production writers still emit the existing Blob format.
// The outer carrier is physical metadata, not a new logical metadata-entry kind.
const PRIVATE_BYTE_SCHEMA='closed-loop-private-byte-carrier/1',deferredByteRecords=new WeakMap();
// A separate, canonically encoded physical namespace avoids interpreting a
// ':bytePage:v1:' substring inside an otherwise valid legacy JOB_ID as a page.
const privateBytePageKey=(jobId,sha256)=>'bytePage:v1:'+JSON.stringify([jobId,sha256]);
function privateBytePageOwner(key){
 if(typeof key!=='string'||!key.startsWith('bytePage:v1:'))return null;
 try{const pair=JSON.parse(key.slice(12));return Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&pair[0]&&typeof pair[1]==='string'&&/^[a-f0-9]{64}$/.test(pair[1])&&key===privateBytePageKey(pair[0],pair[1])?pair[0]:null;}catch{return null;}
}
const privateByteInvalid=message=>storageError('Stored private bytes are invalid: '+message,'PRIVATE_BYTE_STORAGE_INVALID');
function privateByteBody(row){
 const codec=globalThis.closedLoopBytePages,encoding=row?.byteStorage;
 if(!codec)throw privateByteInvalid('reader unavailable');
 if(!encoding||!physicalExactKeys(encoding,['schema','jobId','bindingGeneration','mediaType','root'])||encoding.schema!==PRIVATE_BYTE_SCHEMA||typeof encoding.jobId!=='string'||!encoding.jobId||!Number.isSafeInteger(encoding.bindingGeneration)||encoding.bindingGeneration<1||typeof encoding.mediaType!=='string')throw privateByteInvalid('unsupported carrier');
 const root=codec.captureByteRoot(encoding.root);
 if(row.key!==historyFileKey(encoding.jobId,root.sha256)||row.value?.sha256!==root.sha256||Object.hasOwn(row.value,'blob')||Object.hasOwn(row,'storageEncoding'))throw privateByteInvalid('body identity');
 return Object.freeze({root,jobId:encoding.jobId,bindingGeneration:encoding.bindingGeneration,mediaType:encoding.mediaType});
}
async function readPrivateBytePage(jobId,{sha256,maxBytes}){
 const key=privateBytePageKey(jobId,sha256),tx=await openTransaction(META,'readonly'),row=await request(tx.objectStore(META).get(key));await complete(tx);
 if(!row||!physicalExactKeys(row,['key','value','updatedAt'])||row.key!==key||typeof row.updatedAt!=='string')throw privateByteInvalid('missing or invalid page');
 // The codec checks native typed-array length before copying. IndexedDB itself
 // has already cloned this row: a hostile raw oversized-row replacement is not
 // covered by the valid-format bounded-clone claim. No page kind is stored;
 // identical raw bytes can be interpreted as data or directory by their ref.
 return row.value;
}
function streamPrivateByteBody(body,options={}){
 const codec=globalThis.closedLoopBytePages,offset=options.offset??0,length=options.length??body.root.byteLength-offset;
 const readOptions={...options,offset,length,createDigest:hash.createSha256,readPage:request=>readPrivateBytePage(body.jobId,request)};
 return offset===0&&length===body.root.byteLength?codec.streamExactBytes(body.root,readOptions):codec.streamByteRange(body.root,readOptions);
}
async function materializePrivateByteBody(row){
 const body=privateByteBody(row),chunks=[];for await(const chunk of streamPrivateByteBody(body))chunks.push(chunk);
 // Compatibility only: this complete-Blob API retains all chunks. Bounded
 // consumers use streamArtifactBytes; do not call this a bounded-memory path.
 return {...row.value,blob:new Blob(chunks,{type:body.mediaType})};
}
async function resolveDeferredByteRecord(row){
 const deferred=row&&deferredByteRecords.get(row);if(!deferred)return row;
 const body=await materializePrivateByteBody(deferred.bodyRow),blob=!row.mediaType||row.mediaType===body.blob.type?body.blob:body.blob.slice(0,body.blob.size,row.mediaType);
 deferredByteRecords.delete(row);return {...row,blob};
}
async function resolveDeferredByteRecords(rows){const result=[];for(const row of rows)result.push(await resolveDeferredByteRecord(row));return result;}
// A read-only byte snapshot, no automatic legacy conversion or custody receipt.
// Each yielded page is bounded. A full iteration verifies the original SHA;
// partial ranges authenticate visited private pages only. For legacy Blob
// ranges there is no page digest, so only a full iteration verifies their SHA.
async function* streamArtifactBytes(artifactId,{jobId=null,offset=0,length,signal}={}){
 const tx=await openTransaction([ARTIFACTS,META],'readonly'),stored=await request(tx.objectStore(ARTIFACTS).get(String(artifactId)));
 let bodyRow=null,reference=null;
 if(stored&&Object.hasOwn(stored,'byteReference')){
  reference=stored.byteReference;
  if(!globalThis.closedLoopWorkflowSchema.validateArtifactByteReference(reference).valid||reference.jobId!==String(stored.jobId)||reference.sha256!==stored.sha256||reference.byteSize!==stored.byteSize||Object.hasOwn(stored,'blob')){await complete(tx);throw storageError('Stored artifact byte reference does not match its owner.','ARTIFACT_BYTE_REFERENCE_INVALID');}
  bodyRow=await request(tx.objectStore(META).get(historyFileKey(reference.jobId,reference.sha256)));
 }
 await complete(tx);
 if(!stored||jobId!==null&&String(stored.jobId)!==String(jobId))throw storageError('The requested artifact is not owned by this project.','ARTIFACT_BYTES_UNAVAILABLE');
 if(!Number.isSafeInteger(stored.byteSize)||stored.byteSize<0||typeof stored.sha256!=='string'||!/^[a-f0-9]{64}$/.test(stored.sha256))throw storageError('Stored artifact byte identity is invalid.','ARTIFACT_BYTE_REFERENCE_INVALID');
 length??=stored.byteSize-offset;
 if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset>stored.byteSize||length>stored.byteSize-offset)throw storageError('Artifact range is outside its bytes.','ARTIFACT_BYTE_RANGE_INVALID');
 if(bodyRow&&Object.hasOwn(bodyRow,'byteStorage')){
  const body=privateByteBody(bodyRow);
  if(body.jobId!==reference.jobId||body.root.byteLength!==reference.byteSize||body.root.sha256!==reference.sha256)throw privateByteInvalid('occurrence binding');
  yield*streamPrivateByteBody(body,{offset,length,signal});return;
 }
 const blob=reference?bodyRow?.value?.blob:stored.blob;
 if(!(blob instanceof Blob)||blob.size!==stored.byteSize||reference&&bodyRow?.value?.sha256!==reference.sha256)throw storageError('Stored artifact bytes are unavailable.','ARTIFACT_BYTES_UNAVAILABLE');
 const full=offset===0&&length===stored.byteSize?hash.createSha256():null;
 for(let at=offset;at<offset+length;){
  if(signal?.aborted)throw storageError('Artifact read cancelled.','BYTE_PAGE_ABORTED');
  const end=Math.min(at+65536,offset+length),bytes=new Uint8Array(await hash.readWithDeadline(blob.slice(at,end).arrayBuffer(),'Reading artifact range'));
  if(signal?.aborted)throw storageError('Artifact read cancelled.','BYTE_PAGE_ABORTED');
  if(bytes.length!==end-at)throw storageError('Artifact range read was incomplete.','ARTIFACT_BYTES_UNAVAILABLE');
  full?.update(bytes);yield bytes;at=end;
 }
 if(signal?.aborted)throw storageError('Artifact read cancelled.','BYTE_PAGE_ABORTED');
 if(full&&full.digest()!==stored.sha256)throw storageError('Stored artifact bytes failed their digest.','ARTIFACT_BYTE_REFERENCE_INVALID');
}
function artifactByteReference(row){
 const schema=globalThis.closedLoopWorkflowSchema,reference={schema:schema.ARTIFACT_BYTE_REFERENCE_CONTRACT.schema,jobId:String(row.jobId),sha256:row.sha256,byteSize:row.byteSize};
 if(!schema.validateArtifactByteReference(reference).valid)throw storageError('Stored artifact byte identity is invalid.','ARTIFACT_BYTE_REFERENCE_INVALID');
 return reference;
}
// Only stageResponseFile defers its first of two same-Blob body writes.
// Its unchanged second call writes the sole body before this transaction commits.
const DEFER_RESPONSE_STAGING_BODY=Symbol();
async function sharedByteRecord(tx,row,writeMode){
 if(!(row.blob instanceof Blob)||row.blob.size!==row.byteSize)throw storageError('Artifact bytes do not match their stored size.','ARTIFACT_BYTE_REFERENCE_INVALID');
 const reference=artifactByteReference(row),key=historyFileKey(reference.jobId,reference.sha256),meta=tx.objectStore(META);const owningHistory=assertLegacyHistoryCarrier(await request(meta.get(historyKey(reference.jobId))));historyDirectory(owningHistory);const existing=await request(meta.get(key));
 if(existing&&Object.hasOwn(existing,'byteStorage'))throw storageError('This reader-only build cannot change a paged byte binding. Original bytes were preserved.','PRIVATE_BYTE_STORAGE_WRITE_DISABLED');
 // All writers hash their supplied Blob before entering the transaction. The
 // same content address is replaced only with those exact verified bytes.
 // The stored bytes carry the media type their record declares, so reading
 // them back needs no retyped view. That view is a slice taken the moment the
 // browser hands the Blob over, and a browser can end the page for a slice of
 // a Blob it has not finished registering. Same bytes, same digest.
 const stored=row.mediaType&&row.blob.type!==row.mediaType?row.blob.slice(0,row.blob.size,row.mediaType):row.blob;
 const bodyRow={...existing,key,value:{...existing?.value,sha256:reference.sha256,blob:stored},updatedAt:now()};
 if(writeMode!==DEFER_RESPONSE_STAGING_BODY)meta.put(bodyRow);
 const {blob,byteReference,...metadata}=row;return {...metadata,byteReference:reference};
}
async function storeArtifactRow(tx,row){tx.objectStore(ARTIFACTS).put(await sharedByteRecord(tx,row));}
async function hydrateByteRecord(tx,row,{diagnostic=false,preserveDamagedBytes=false,allowOccurrenceSizeMismatch=false,backingBodies=null,deferPrivateBytes=false}={}){
 if(!row||!Object.hasOwn(row,'byteReference'))return row;
 const reference=row.byteReference,schema=globalThis.closedLoopWorkflowSchema;
 if(!schema.validateArtifactByteReference(reference).valid||reference.jobId!==String(row.jobId)||reference.sha256!==row.sha256||(!allowOccurrenceSizeMismatch&&reference.byteSize!==row.byteSize)||Object.hasOwn(row,'blob')){if(diagnostic)return {...row,blob:preserveDamagedBytes?row.blob:undefined};throw storageError('Stored artifact byte reference does not match its owner.','ARTIFACT_BYTE_REFERENCE_INVALID');}
 // Only the checkpoint transaction supplies bodies it just read and verified.
 // Occurrence checks above and below still apply; MIME-created Blobs stay cold.
 const backing=backingBodies?.jobId===reference.jobId&&backingBodies.rows.has(reference.sha256),bodyRow=backing?null:await request(tx.objectStore(META).get(historyFileKey(reference.jobId,reference.sha256))),body=backing?backingBodies.rows.get(reference.sha256):bodyRow?.value;
 if(bodyRow&&Object.hasOwn(bodyRow,'byteStorage')){
  const privateBody=privateByteBody(bodyRow);
  if(privateBody.jobId!==reference.jobId||privateBody.root.sha256!==reference.sha256||privateBody.root.byteLength!==reference.byteSize)throw privateByteInvalid('occurrence binding');
  if(!deferPrivateBytes)throw privateByteInvalid('this transaction owner requires legacy Blob bytes');
  const {byteReference,...metadata}=row,result={...metadata,...(diagnostic?{byteReference}:{})};deferredByteRecords.set(result,{bodyRow});return result;
 }
 if(!(body?.blob instanceof Blob)||body.sha256!==reference.sha256||(allowOccurrenceSizeMismatch&&body.blob.size!==reference.byteSize)){if(diagnostic)return {...row,blob:preserveDamagedBytes?body?.blob:undefined};throw storageError('Stored artifact bytes are missing or do not match their reference.','ARTIFACT_BYTES_UNAVAILABLE');}
 const {byteReference,...metadata}=row;return {...metadata,...(diagnostic?{byteReference}:{}),blob:!row.mediaType||row.mediaType===body.blob.type?body.blob:body.blob.slice(0,body.blob.size,row.mediaType)};
}
async function hydrateArtifactRows(tx,rows,options){
 const result=[];for(let offset=0;offset<rows.length;offset+=64)result.push(...await Promise.all(rows.slice(offset,offset+64).map(row=>hydrateByteRecord(tx,row,options))));return result;
}
async function migrateInlineArtifacts(rows){
 const legacy=rows.filter(row=>row?.blob instanceof Blob&&!Object.hasOwn(row,'byteReference'));
 if(!legacy.length)return;
 const staged=new Map();
 // Hash before opening the atomic conversion. Corrupt legacy bytes and all
 // unknown metadata remain untouched for the existing recovery owner.
 for(const row of legacy){
  if(row.blob.size!==row.byteSize||await hash.sha256Bytes(row.blob)!==row.sha256)throw storageError('Legacy artifact bytes failed integrity verification; original storage was preserved.','ARTIFACT_LEGACY_BYTES_INVALID');
  const id=row.lineage?.stagedResponse?.stagingId;if(!id)continue;
  const key=responseStagingKey(row.jobId,id),read=await openTransaction(META,'readonly'),saved=await request(read.objectStore(META).get(key));await complete(read);
  if(!saved?.value?.blob)continue;
  const value=saved.value;
  if(value.jobId!==row.jobId||value.sha256!==row.sha256||value.byteSize!==row.byteSize||!(value.blob instanceof Blob)||value.blob.size!==value.byteSize||await hash.sha256Bytes(value.blob)!==value.sha256)throw storageError('Legacy staged response bytes failed integrity verification; original storage was preserved.','ARTIFACT_LEGACY_BYTES_INVALID');
  staged.set(row.artifactId,saved);
 }
 const tx=await openTransaction([ARTIFACTS,META],'readwrite');
 try{
  for(const row of legacy){
   const current=await request(tx.objectStore(ARTIFACTS).get(row.artifactId));
   if(!current||!equivalent(metadataWithoutBlob(current),metadataWithoutBlob(row))||(!Object.hasOwn(current,'byteReference')&&(!(current.blob instanceof Blob)||current.blob.size!==row.blob.size)))throw storageError('Stored artifact changed before byte-sharing migration. Retry the read.','STALE_ARTIFACT_STORAGE');
   if(Object.hasOwn(current,'byteReference'))await hydrateByteRecord(tx,current);else await storeArtifactRow(tx,row);
   const saved=staged.get(row.artifactId);
   if(saved){
    const present=await request(tx.objectStore(META).get(saved.key));
    if(!present||!equivalent(metadataWithoutBlob(present.value),metadataWithoutBlob(saved.value))||(!Object.hasOwn(present.value,'byteReference')&&(!(present.value.blob instanceof Blob)||present.value.blob.size!==saved.value.blob.size)))throw storageError('Staged response changed before byte-sharing migration. Retry the read.','STALE_ARTIFACT_STORAGE');
    if(Object.hasOwn(present.value,'byteReference'))await hydrateByteRecord(tx,present.value);else tx.objectStore(META).put({...present,value:await sharedByteRecord(tx,saved.value)});
   }
   fault('during-artifact-sharing-migration');
  }
  await complete(tx);
 }catch(error){try{tx.abort();}catch{}throw error;}
}
async function discardUnretainedArtifactBody(tx,row){
 if(!row?.jobId||!row.sha256)return false;
 const meta=tx.objectStore(META),binding=assertLegacyHistoryCarrier(await request(meta.get(historyKey(row.jobId))));
 if(indexedDirectory(binding)){
   const trie=historyTrie(historyIndexPrefix(row.jobId),binding.historyPages.indexRoot);
   if(await trie.get(meta,'f:'+row.sha256))return false;
 }else if((await hydrateHistoryPages(meta,binding))?.value?.files?.[row.sha256])return false;
 const others=await request(tx.objectStore(ARTIFACTS).index('jobId').getAll(String(row.jobId)));
 if(others.some(other=>other.sha256===row.sha256))return false;
 const keys=meta.getAllKeys?await request(meta.getAllKeys()):(await request(meta.getAll())).map(item=>item.key);
 for(const key of keys.filter(key=>String(key).startsWith('responseStaging:'+row.jobId+':'))){const staged=(await request(meta.get(key)))?.value;if(staged?.sha256===row.sha256)return false;}
 const key=historyFileKey(row.jobId,row.sha256),existing=await request(meta.get(key));meta.delete(key);return existing?.value?.blob instanceof Blob;
}
async function putArtifact({artifactId,jobId,blob,filename,mediaType,lineage={}}){
  forgetArtifactCustody(jobId,artifactId);
  if(!(blob instanceof Blob))throw new TypeError('Artifact bytes must be a Blob.');if(!artifactId||!jobId)throw new Error('artifactId and jobId are required.');
  const id=String(artifactId),owner=String(jobId),byteSize=blob.size,sha256=await hash.sha256Bytes(blob);
  fault('during-artifact-blob-write');const tx=await openTransaction([ARTIFACTS,META],'readwrite'),store=tx.objectStore(ARTIFACTS);let prior=null;
  try{prior=await request(store.get(id));if(prior&&String(prior.jobId)!==owner)throw storageError(`Artifact identity ${id} already belongs to another project.`,'CROSS_PROJECT_ARTIFACT_ID_COLLISION');if(prior){if(String(prior.sha256)!==sha256||Number(prior.byteSize)!==byteSize)throw storageError(`Artifact identity ${id} cannot be reused for different bytes.`,'ARTIFACT_ID_REUSE');}else await storeArtifactRow(tx,{artifactId:id,jobId:owner,blob,filename:String(filename||id),mediaType:String(mediaType||blob.type||'application/octet-stream'),byteSize,sha256,lineage:clone(lineage),createdAt:now()});fault('during-artifact-sharing-write');await complete(tx);}catch(error){try{tx.abort();}catch{}throw error;}
  const verified=await getArtifact(id);if(!verified||String(verified.jobId)!==owner||verified.byteSize!==byteSize||await observedArtifactDigest(verified)!==sha256){if(!prior)await deleteArtifact(id,owner);throw storageError('Artifact byte read-back verification failed; original bytes were preserved where previously stored.','ARTIFACT_ID_REUSE');}return verified;
}
async function readArtifactRow(artifactId,{allowOccurrenceSizeMismatch=false}={}){
 for(const [key,value] of artifactCustody)if(value.artifactId===String(artifactId))artifactCustody.delete(key);
 const observedEpoch=custodyEpoch,tx=await openTransaction([ARTIFACTS,META],'readonly'),stored=await request(tx.objectStore(ARTIFACTS).get(String(artifactId)));let row=await hydrateByteRecord(tx,stored,{allowOccurrenceSizeMismatch,deferPrivateBytes:true});await complete(tx);row=await resolveDeferredByteRecord(row);
 if(row){if(stored.blob instanceof Blob)await migrateInlineArtifacts([stored]);await observeArtifactCustody(row,observedEpoch);}return row||null;
}
async function getArtifact(artifactId){return readArtifactRow(artifactId);}
async function deleteArtifact(artifactId,jobId){
 for(const [key,value] of artifactCustody)if(value.artifactId===String(artifactId))artifactCustody.delete(key);
 const id=String(artifactId),owner=String(jobId||''),tx=await openTransaction([ARTIFACTS,META],'readwrite'),store=tx.objectStore(ARTIFACTS);
 try{const row=await request(store.get(id));if(!row){await complete(tx);return false;}if(owner&&String(row.jobId)!==owner)throw storageError(`Artifact ${id} belongs to another project and was not deleted.`,'CROSS_PROJECT_ARTIFACT_DELETE');if(row.byteReference){const body=await request(tx.objectStore(META).get(historyFileKey(String(row.jobId),row.sha256)));if(body&&Object.hasOwn(body,'byteStorage'))throw storageError('This reader-only build cannot delete a paged byte binding. Original bytes were preserved.','PRIVATE_BYTE_STORAGE_WRITE_DISABLED');}store.delete(id);await discardUnretainedArtifactBody(tx,row);await complete(tx);forgetArtifactCustody(row.jobId,id);notifyProjectChange({job:{JOB_ID:row.jobId}},{artifactId:id});return true;}catch(error){try{tx.abort();}catch{}throw error;}
}
// History verifies every retained byte without publishing unrelated files as
// current project custody after the canonical projection has been prepared.
// This selector is private; ordinary list/read callers retain their refresh.
async function readJobArtifactRows(jobId,publishCustody){
 if(publishCustody)forgetArtifactCustody(jobId);const observedEpoch=custodyEpoch,tx=await openTransaction([ARTIFACTS,META],'readonly'),stored=await request(tx.objectStore(ARTIFACTS).index('jobId').getAll(String(jobId))),deferred=await hydrateArtifactRows(tx,stored,{deferPrivateBytes:true});await complete(tx);const rows=await resolveDeferredByteRecords(deferred);
 await migrateInlineArtifacts(stored);if(publishCustody)for(const row of rows)await observeArtifactCustody(row,observedEpoch,publishCustody);return rows;
}
async function listArtifacts(jobId){return readJobArtifactRows(jobId,true);}
// The storage panel displays inventory metadata. Reading it must not change
// byte custody or hydrate every retained body just to display its declared size.
async function storedArtifactSummary(jobId){
 const id=String(jobId),tx=await openTransaction(ARTIFACTS,'readonly'),index=tx.objectStore(ARTIFACTS).index('jobId');
 const summary={artifactCount:0,byteSize:0};
 const count=row=>{summary.artifactCount++;summary.byteSize+=Number(row.byteSize||0);};
 if(typeof index.openCursor==='function'){
  await new Promise((resolve,reject)=>{
   const cursorRequest=index.openCursor(id);
   cursorRequest.onerror=()=>reject(cursorRequest.error);
   cursorRequest.onsuccess=()=>{
    const cursor=cursorRequest.result;
    if(!cursor){resolve();return;}
    count(cursor.value);cursor.continue();
   };
  });
 }else{
  for(const row of await request(index.getAll(id)))count(row);
 }
 await complete(tx);
 return summary;
}

async function verifyProjectArtifacts(jobId){
  const id=String(jobId||'').trim();if(!id)throw storageError('JOB_ID is required for artifact verification.','ARTIFACT_VERIFY_JOB_ID_REQUIRED');const project=await readProject(id);if(!project)throw storageError(`Project ${id} is not stored.`,'ARTIFACT_VERIFY_PROJECT_MISSING');const rows=await listArtifacts(id),rowById=new Map(rows.map(row=>[String(row.artifactId),row])),expected=requiredProjectArtifactBytes(project),expectedById=new Map(expected.map(record=>[record.artifactId,record])),results=[];let byteSize=0;
  for(const record of expected){const {artifactId}=record,row=rowById.get(artifactId),canonicalFilename=String(record.filename||''),canonicalSize=Number(record.byteSize),canonicalSha256=String(record.sha256||'');if(!row){results.push({artifactId,filename:canonicalFilename,storedByteSize:null,actualByteSize:null,storedSha256:null,actualSha256:null,verified:false,issue:'MISSING_STORED_BLOB'});continue;}const actualSize=row.blob.size,actualSha256=await observedArtifactDigest(row);byteSize+=actualSize;const verified=String(row.jobId)===id&&String(row.filename)===canonicalFilename&&Number(row.byteSize)===canonicalSize&&String(row.sha256)===canonicalSha256&&actualSize===canonicalSize&&actualSha256===canonicalSha256;results.push({artifactId,filename:canonicalFilename,storedByteSize:Number(row.byteSize),actualByteSize:actualSize,storedSha256:String(row.sha256||''),actualSha256,verified,issue:verified?null:'CANONICAL_BLOB_IDENTITY_MISMATCH'});}
  for(const row of rows)if(!expectedById.has(String(row.artifactId))){const actualSize=row.blob.size,actualSha256=await observedArtifactDigest(row);byteSize+=actualSize;const verified=actualSize===Number(row.byteSize)&&actualSha256===String(row.sha256);results.push({artifactId:String(row.artifactId),filename:String(row.filename||row.artifactId),storedByteSize:Number(row.byteSize),actualByteSize:actualSize,storedSha256:String(row.sha256||''),actualSha256,verified,issue:verified?null:'UNREFERENCED_STORED_BLOB_MISMATCH',canonicalExpectation:false});}
  const mismatches=results.filter(item=>!item.verified),report={jobId:id,artifactCount:rows.length,expectedCanonicalArtifactCount:expected.filter(record=>record.kind==='ARTIFACT').length,byteSize,verifiedCount:results.length-mismatches.length,mismatchCount:mismatches.length,verified:mismatches.length===0,artifacts:results,at:now()};await metaPut('lastArtifactVerification:'+id,{jobId:id,artifactCount:report.artifactCount,expectedCanonicalArtifactCount:report.expectedCanonicalArtifactCount,byteSize:report.byteSize,mismatchCount:report.mismatchCount,verified:report.verified,at:report.at});return report;
}

const bytesToBase64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);};
const base64ToBytes=text=>{const s=atob(text),out=new Uint8Array(s.length);for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i);return out;};
function base64ToBlob(text,mediaType){
  if(typeof text!=='string')throw new TypeError('Artifact base64 must be a JSON string.');
  const parts=[];let pending='';
  for(let offset=0;offset<text.length;offset+=65536){
    pending+=text.slice(offset,offset+65536).replace(/[\t\n\f\r ]/g,'');
    const end=Math.max(0,Math.floor((pending.length-4)/4)*4);
    if(end){const part=pending.slice(0,end);if(part.includes('='))throw new TypeError('Invalid base64 padding before the end of an artifact.');parts.push(base64ToBytes(part));pending=pending.slice(end);}
  }
  parts.push(base64ToBytes(pending));return new Blob(parts,{type:mediaType||'application/octet-stream'});
}
async function compressBytes(bytes){if(typeof CompressionStream!=='function')throw Object.assign(new Error('CompressionStream is required for complete package export.'),{code:'COMPRESSION_STREAM_REQUIRED'});const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));return new Uint8Array(await hash.readWithDeadline(new Response(stream).arrayBuffer(),'Processing recovery bytes'));}
async function decompressBytes(bytes){if(typeof DecompressionStream!=='function')throw Object.assign(new Error('DecompressionStream is required for complete package import.'),{code:'DECOMPRESSION_STREAM_REQUIRED'});const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));return new Uint8Array(await hash.readWithDeadline(new Response(stream).arrayBuffer(),'Processing recovery bytes'));}
// Package schemas have string-valued file members. Keep those members as Blob
// references during assembly and emit their exact JSON strings on demand. The
// canonical serializer remains the authority for every ordinary key and value.
// measure (a History read's preimage only): the project member is yielded
// through measuredCanonicalChunks, the same chunks with their length counted.
async function* packageJsonChunks(value,fileContents,measure=null){
  async function* fileString(source){
    yield '"';
    if(source.encoding==='base64'){
      // A multiple of three prevents padding between successive base64 chunks.
      for(let offset=0;offset<source.blob.size;offset+=49152)yield bytesToBase64(new Uint8Array(await hash.readWithDeadline(source.blob.slice(offset,offset+49152).arrayBuffer(),'Reading export bytes')));
    }else{
      const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
      for(let offset=0;offset<source.blob.size;offset+=49152){const text=decoder.decode(await hash.readWithDeadline(source.blob.slice(offset,offset+49152).arrayBuffer(),'Reading export bytes'),{stream:true});yield hash.stableStringify(text).slice(1,-1);}
      yield hash.stableStringify(decoder.decode()).slice(1,-1);
    }
    yield '"';
  }
  async function* member(row){
    const source=fileContents.get(row);if(!source){yield* hash.canonicalChunks(row);return;}
    yield '{';let first=true;
    for(const key of Object.keys(row).sort(hash.compareUnicodeScalarSequence)){if(!first)yield ',';first=false;yield* hash.canonicalChunks(key);yield ':';if(key===source.property)yield* fileString(source);else yield* hash.canonicalChunks(row[key]);}
    yield '}';
  }
  yield '{';let first=true;
  for(const key of Object.keys(value).sort(hash.compareUnicodeScalarSequence)){
    if(!first)yield ',';first=false;yield* hash.canonicalChunks(key);yield ':';
    if((key==='artifacts'||key==='contextFiles')&&Array.isArray(value[key])){yield '[';let firstMember=true;for(const row of value[key]){if(!firstMember)yield ',';firstMember=false;yield* member(row);}yield ']';}
    else if(measure&&key==='project')yield* measuredCanonicalChunks(value[key],measure);
    else yield* hash.canonicalChunks(value[key]);
  }
  yield '}';
}
async function compressPackage(body,fileContents=new WeakMap(),reportBackupProgress=null){
  if(typeof CompressionStream!=='function')throw storageError('CompressionStream is required for complete export.','COMPRESSION_STREAM_REQUIRED');
  if(Object.hasOwn(body,'packageSha256'))throw storageError('A package digest cannot include itself.','PACKAGE_DIGEST_PREIMAGE_INVALID');
  const encoder=new TextEncoder(),compression=new CompressionStream('gzip'),writer=compression.writable.getWriter();
  async function collectOutput(){
    const chunks=createBlobAccumulator(),reader=compression.readable.getReader();
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)return chunks.toBlob();
        chunks.push(new Blob([value]));
      }
    }catch(error){void reader.cancel(error).catch(()=>{});throw error;}
    finally{reader.releaseLock();}
  }
  const compressed=collectOutput();
  // Observe reader failure immediately, while preserving its rejection for
  // the caller. A failed stream must never advance the verified-export marker.
  void compressed.catch(()=>{});
  async function* encodedBody(){
    let text='';for await(const part of packageJsonChunks(body,fileContents)){text+=part;if(text.length>=32768){yield encoder.encode(text);text='';}}
    if(text)yield encoder.encode(text);
  }
  async function* hashAndCompress(){
    let previous=null;
    for await(const bytes of encodedBody()){
      if(previous)await hash.readWithDeadline(writer.write(previous),'Compressing recovery bytes',error=>writer.abort(error));
      yield bytes;previous=bytes;reportBackupProgress?.();
    }
    if(!previous||previous[previous.length-1]!==125)throw storageError('Package body did not end with its object boundary.','PACKAGE_BODY_INVALID');
    if(previous.length>1)await hash.readWithDeadline(writer.write(previous.subarray(0,-1)),'Compressing recovery boundary',error=>writer.abort(error));
  }
  try{
    // Hash the unchanged canonical body, including its closing brace, while
    // compressing those same UTF-8 buffers under stream backpressure. Append
    // the digest as the last JSON member; it remains outside its own preimage.
    // Retain only one bounded body chunk to replace the final closing brace.
    const packageSha256=await hash.sha256Chunks(hashAndCompress());
    await hash.readWithDeadline(writer.write(encoder.encode(`${Object.keys(body).length?',':''}"packageSha256":"${packageSha256}"}`)),'Completing recovery bytes',error=>writer.abort(error));
    await hash.readWithDeadline(writer.close(),'Closing recovery output',error=>writer.abort(error));return {blob:await hash.readWithDeadline(compressed,'Reading compressed recovery output'),packageSha256};
  }catch(error){void writer.abort(error).catch(()=>{});void compressed.catch(()=>{});throw error;}
}
function requiredProjectArtifactBytes(project){
  const id=projectIdentity(project),engine=globalThis.closedLoopWorkflowEngine,expected=[];
  for(const artifact of (project.projectData?.artifacts||[]).filter(record=>record?.active!==false&&!record?.invalidatedBy)){
    if(String(engine.recordValue(artifact,'AVAILABILITY')||'').toUpperCase()!=='BYTES_PERSISTED_AND_VERIFIED')continue;
    expected.push({kind:'ARTIFACT',artifactId:String(engine.recordId(artifact,'artifacts')||''),filename:engine.recordValue(artifact,'FILENAME')||'',byteSize:engine.recordValue(artifact,'BYTE_SIZE'),sha256:engine.recordValue(artifact,'SHA256')||''});
  }
  // Context files hold exact data moved out of saved instructions. Their
  // identities remain required when those instructions become history.
  const contextIds=new Set();
  for(const prompt of project.projectData?.generatedPrompts||[])for(const file of prompt.contextManifest?.promptContext?.attachments||[]){const artifactId=promptContextArtifactId(id,file),identity=JSON.stringify([artifactId,file.filename,file.byteSize,file.sha256]);if(contextIds.has(identity))continue;contextIds.add(identity);expected.push({kind:'PROMPT_CONTEXT',artifactId,filename:file.filename,byteSize:file.byteSize,sha256:file.sha256});}
  for(const source of project.projectData?.migrationArchives||[])if(source?.kind===ORIGINAL_SOURCE_KIND&&source.schema===ORIGINAL_SOURCE_SCHEMA){
    const descriptor=globalThis.closedLoopWorkflowSchema?.validateOriginalProjectSourceDescriptor?.(source);if(!descriptor?.valid)throw storageError('Original project source descriptor violates its schema-owned contract.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    if(source.operational!==false||typeof source.artifactId!=='string'||source.artifactId!=='PROJECT-SOURCE-'+hash.sha256Value({jobId:id,sha256:source.sha256})||!Number.isSafeInteger(source.byteSize)||source.byteSize<0||typeof source.sha256!=='string'||!/^([a-f0-9]{64})$/.test(source.sha256)||typeof source.sourceSha256!=='string'||!/^([a-f0-9]{64})$/.test(source.sourceSha256)||typeof source.parsedPayloadSha256!=='string'||!/^([a-f0-9]{64})$/.test(source.parsedPayloadSha256)||!['UTF-8','UTF-16LE_CODE_UNITS'].includes(source.sourceEncoding)||!source.sourceLocation||typeof source.sourceLocation!=='object'||!source.parser?.identity||!source.parser?.version)throw storageError('Original project source metadata is invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    const utf16=source.sourceEncoding==='UTF-16LE_CODE_UNITS',location=source.sourceLocation;
    if(!['UNKNOWN','CREDENTIAL_SECRET'].includes(source.disclosureClassification)||source.filename!==source.artifactId+(utf16?'.json.utf16le':'.json')||source.mediaType!==(utf16?'application/octet-stream':'application/json')||Array.isArray(location)||typeof location.jsonPointer!=='string'||source.parser.version!=='1'||source.parser.identity!==(utf16?'closed-loop-legacy-json-reader':'closed-loop-project-package-json-reader')||(utf16?(!LEGACY_KEYS.includes(location.storageKey)||!/^($|\/[0-9]+)$/.test(location.jsonPointer)||!Number.isSafeInteger(location.codeUnitStart)||location.codeUnitStart<0||!Number.isSafeInteger(location.codeUnitEnd)||location.codeUnitEnd<=location.codeUnitStart||(location.codeUnitEnd-location.codeUnitStart)*2!==source.byteSize):(location.jsonPointer!=='/project'||location.containerEncoding!=='gzip')))throw storageError('Original project source provenance is invalid.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    expected.push({kind:ORIGINAL_SOURCE_KIND,artifactId:source.artifactId,filename:source.filename,byteSize:source.byteSize,sha256:source.sha256});
  }
  return expected;
}
// Only the import owner can select bounded original-source preparation. Other
// callers retain their existing verification route during this migration.
const IMPORT_SOURCE_PREPARATION=Symbol('private import source preparation');
let importSourcePreparationOwner=null,importSourcePreparationApi=null,importSourceCleanupCursor=null;
function boundedImportSourcePreparation(){
  // Unsupported hosts retain the existing compatibility verifier. Missing
  // runtime resources on a supported host are a failure, never a fallback.
  if(typeof globalThis.indexedDB?.open!=='function'||typeof globalThis.IDBKeyRange?.only!=='function'||typeof globalThis.navigator?.locks?.request!=='function'||typeof globalThis.IDBCursor?.prototype?.continuePrimaryKey!=='function')return null;
  const scratch=globalThis.closedLoopSourceScratch,preparation=globalThis.closedLoopJsonSourcePreparation,writer=globalThis.closedLoopLogicalWriter;
  if(typeof scratch?.createBrowserScratchOwner!=='function'||typeof preparation?.createSourcePreparation!=='function'||typeof writer?.createLogicalWriter!=='function'||typeof globalThis.closedLoopLogicalNodes?.createLogicalReader!=='function'||typeof globalThis.closedLoopBytePagesV2?.streamExactBytes!=='function')throw storageError('Original-source preparation runtime is incomplete. Reload the complete application build.','SOURCE_PREPARATION_UNAVAILABLE');
  // One owner belongs to this store-worker/module lifetime. Its connection is
  // intentionally retained across runs. A pending failure keeps the same owner
  // and lock alive until actual native terminal events; a retry cannot replace
  // it with an untracked connection or infer drain from a timeout.
  if(!importSourcePreparationOwner){importSourcePreparationApi=preparation.createSourcePreparation({createPackageNumberAccumulator});importSourcePreparationOwner=scratch.createBrowserScratchOwner({hash});}
  return {owner:importSourcePreparationOwner,api:importSourcePreparationApi};
}
async function prepareImportedOriginalSource(preparation,source,blob,jobId){
  const binding={byteSize:source.byteSize,sha256:source.sha256,sourceEncoding:source.sourceEncoding,parserIdentity:source.parser.identity,parserVersion:source.parser.version};
  return preparation.owner.withRun(binding,async scratch=>{
    const reader=globalThis.closedLoopLogicalNodes.createLogicalReader({hash,readNode:(ref,options)=>scratch.readPage(ref,options),streamTextBytes:(descriptor,options)=>globalThis.closedLoopBytePagesV2.streamExactBytes(descriptor,{...options,createDigest:hash.createSha256,readPage:ref=>scratch.readPage(ref,options)})});
    const writer=globalThis.closedLoopLogicalWriter.createLogicalWriter({reader,hash,emit:scratch.emit});
    return preparation.api.verifyOriginalSourceBlob({blob,source,expectedJobId:jobId,hash,readWithDeadline:hash.readWithDeadline,writer,reader,scratch});
  });
}
async function verifyOriginalSourceBindings(project,artifacts,verifiedSources=null,options={}){
  const preparation=options[IMPORT_SOURCE_PREPARATION]===true?boundedImportSourcePreparation():null;let cleanupChecked=false;
  const byId=new Map(artifacts.map(row=>[row.artifactId,row])),seen=new Map();
  for(const source of project.projectData?.migrationArchives||[])if(source?.kind===ORIGINAL_SOURCE_KIND&&source.schema===ORIGINAL_SOURCE_SCHEMA){
    const row=byId.get(source.artifactId);if(!row)throw storageError('Original project source bytes are missing.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
    const contract=JSON.stringify([source.sourceEncoding,source.parser.identity,source.parser.version]),localKey=source.artifactId+':'+contract;let binding=seen.get(localKey)||verifiedSources?.get(row.blob)?.get(contract);
    if(!binding){
      if(preparation){
        if(!cleanupChecked){const cleaned=await preparation.owner.cleanupAbandoned({cursor:importSourceCleanupCursor,limit:32}),status=preparation.owner.status();if(cleaned.outcomes.some(outcome=>outcome.pending)||status.settlingLocks||status.pendingTransactions)throw storageError('Original-source preparation cleanup is still pending. Its retained work is preserved; retry after it settles.','SOURCE_SCRATCH_CLEANUP_PENDING');importSourceCleanupCursor=cleaned.done?null:cleaned.cursor;cleanupChecked=true;}
        binding=await prepareImportedOriginalSource(preparation,source,row.blob,projectIdentity(project));
      }else{
      let text;if(source.sourceEncoding==='UTF-16LE_CODE_UNITS'){
        if(row.blob.size%2)throw storageError('Original source code units are incomplete.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
        const parts=[];for(let offset=0;offset<row.blob.size;offset+=65536){const bytes=new Uint8Array(await hash.readWithDeadline(row.blob.slice(offset,offset+65536).arrayBuffer(),'Reading original project source')),units=new Uint16Array(bytes.length/2);for(let i=0;i<units.length;i++)units[i]=bytes[i*2]|bytes[i*2+1]<<8;parts.push(String.fromCharCode(...units));}text=parts.join('');
      }else{try{text=new TextDecoder('utf-8',{fatal:true}).decode(await hash.readWithDeadline(row.blob.arrayBuffer(),'Reading original project source'));}catch(error){if(error?.code==='IO_READ_TIMEOUT')throw error;throw storageError('Original project source bytes are not valid UTF-8.','SOURCE_ARCHIVE_INTEGRITY_FAILED');}}
      let payload;try{payload=JSON.parse(text);}catch{throw storageError('Original source bytes are not the recorded JSON payload.','SOURCE_ARCHIVE_INTEGRITY_FAILED');}binding={jobId:projectIdentity(payload),parsedPayloadSha256:hash.sha256Value(payload)};
      }
      // Both routes cache only completed successful verification. The bounded
      // route resolves only after its required run cleanup has completed.
      seen.set(localKey,binding);
      if(verifiedSources){let contracts=verifiedSources.get(row.blob);if(!contracts){contracts=new Map();verifiedSources.set(row.blob,contracts);}contracts.set(contract,binding);}
    }
    if(binding.jobId!==projectIdentity(project)||binding.parsedPayloadSha256!==source.parsedPayloadSha256)throw storageError('Original source bytes do not match their project and parsed-payload binding.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  }
}
function assertPackageArtifactCustody(project,artifacts){
  const id=projectIdentity(project),byId=new Map(artifacts.map(row=>[String(row.artifactId),row]));
  for(const {artifactId,filename,byteSize,sha256} of requiredProjectArtifactBytes(project)){
    const row=byId.get(artifactId);
    if(!row||String(row.jobId)!==id||String(filename)!==String(row.filename)||Number(byteSize)!==Number(row.byteSize)||String(sha256)!==String(row.sha256))throw storageError(`Canonical artifact ${artifactId||'UNKNOWN'} does not reconcile with verified package bytes.`,'PACKAGE_ARTIFACT_CUSTODY_MISMATCH');
  }
  const sources=(project.projectData?.migrationArchives||[]).filter(source=>source?.kind===ORIGINAL_SOURCE_KIND&&source.schema===ORIGINAL_SOURCE_SCHEMA);
  for(const source of sources){const row=byId.get(source.artifactId),lineage=row?.lineage?.originalProjectSource;if(row?.mediaType!==source.mediaType||lineage?.schema!==ORIGINAL_SOURCE_SCHEMA||lineage.operational!==false||lineage.sourceEncoding!==source.sourceEncoding||lineage.parsedPayloadSha256!==source.parsedPayloadSha256)throw storageError('Original-source artifact lineage does not match its descriptor.','SOURCE_ARCHIVE_INTEGRITY_FAILED');}
  for(const row of artifacts)if(row.lineage?.originalProjectSource?.schema===ORIGINAL_SOURCE_SCHEMA&&!sources.some(source=>source.artifactId===row.artifactId))throw storageError('An owned original-source artifact has no matching descriptor.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
}
async function readExportSnapshot(jobId){
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readonly'),finished=complete(tx);
  const [row,storedArtifacts,recoveryRow]=await Promise.all([projectRowWithOperations(tx,jobId),request(tx.objectStore(ARTIFACTS).index('jobId').getAll(String(jobId))),assertLegacyHistoryForJob(tx,jobId)]);const deferred=await hydrateArtifactRows(tx,storedArtifacts,{deferPrivateBytes:true});await finished;const artifacts=await resolveDeferredByteRecords(deferred);
  if(!row)throw storageError('The project is unavailable for export.','PROJECT_NOT_FOUND');
  const digest=await hash.sha256Chunks(hash.canonicalChunks(canonicalProject(row.project)));
  if(digest!==row.projectSha256||Number(row.revision)!==Number(row.project.revision))throw storageError('Project identity failed export verification.','PROJECT_HASH_MISMATCH');
  try{assertProjectIntegrity(row.project,{verifyDerived:false});}catch(error){if(!legacyJobPointerProjection(row.project,{verifyDerived:false}))throw error;await readProjectMetadata(jobId);return readExportSnapshot(jobId);}
  return {project:{...row.project,projectSha256:digest},artifacts,recovery:recoveryRow?.value||null};
}
// The historical /1 wire format is one GCM message. WebCrypto handles small
// messages. The bounded provider below is initialized only when needed.
// Digital Bazaar Forge 1.4.4, commit 7437e75874da8b4cffaf19ab0345696b7b2b1f31.
// The five unmodified modules and the derived util module are pinned in the
// encrypted-backup verifier. Local util omits upstream bytes [274, 3292), the
// setImmediate/nextTick scheduler that the synchronous cipher never calls.
let incrementalBackupProvider;
function backupCipherProvider(){
  return incrementalBackupProvider||(incrementalBackupProvider=loadIncrementalBackupProvider());
}
function loadIncrementalBackupProvider(){
  // This private instance uses only the synchronous cipher API. Exclude
  // browser scheduling and Node environment selection from the provider.
  const self=globalThis,window=undefined,process=undefined;
/*
New BSD License (3-clause)
Copyright (c) 2010, Digital Bazaar, Inc.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
    * Neither the name of Digital Bazaar, Inc. nor the
      names of its contributors may be used to endorse or promote products
      derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL DIGITAL BAZAAR BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/
const modules=Object.create(null),cache=Object.create(null);
modules['./forge']=function(module,exports,require){
/**
 * Node.js module for Forge.
 *
 * @author Dave Longley
 *
 * Copyright 2011-2016 Digital Bazaar, Inc.
 */
module.exports = {
  // default options
  options: {
    usePureJavaScript: false
  }
};

};
modules['./baseN']=function(module,exports,require){
/**
 * Base-N/Base-X encoding/decoding functions.
 *
 * Original implementation from base-x:
 * https://github.com/cryptocoinjs/base-x
 *
 * Which is MIT licensed:
 *
 * The MIT License (MIT)
 *
 * Copyright base-x contributors (c) 2016
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 * FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 */
var api = {};
module.exports = api;

// baseN alphabet indexes
var _reverseAlphabets = {};

/**
 * BaseN-encodes a Uint8Array using the given alphabet.
 *
 * @param input the Uint8Array to encode.
 * @param maxline the maximum number of encoded characters per line to use,
 *          defaults to none.
 *
 * @return the baseN-encoded output string.
 */
api.encode = function(input, alphabet, maxline) {
  if(typeof alphabet !== 'string') {
    throw new TypeError('"alphabet" must be a string.');
  }
  if(maxline !== undefined && typeof maxline !== 'number') {
    throw new TypeError('"maxline" must be a number.');
  }

  var output = '';

  if(!(input instanceof Uint8Array)) {
    // assume forge byte buffer
    output = _encodeWithByteBuffer(input, alphabet);
  } else {
    var i = 0;
    var base = alphabet.length;
    var first = alphabet.charAt(0);
    var digits = [0];
    for(i = 0; i < input.length; ++i) {
      for(var j = 0, carry = input[i]; j < digits.length; ++j) {
        carry += digits[j] << 8;
        digits[j] = carry % base;
        carry = (carry / base) | 0;
      }

      while(carry > 0) {
        digits.push(carry % base);
        carry = (carry / base) | 0;
      }
    }

    // deal with leading zeros
    for(i = 0; input[i] === 0 && i < input.length - 1; ++i) {
      output += first;
    }
    // convert digits to a string
    for(i = digits.length - 1; i >= 0; --i) {
      output += alphabet[digits[i]];
    }
  }

  if(maxline) {
    var regex = new RegExp('.{1,' + maxline + '}', 'g');
    output = output.match(regex).join('\r\n');
  }

  return output;
};

/**
 * Decodes a baseN-encoded (using the given alphabet) string to a
 * Uint8Array.
 *
 * @param input the baseN-encoded input string.
 *
 * @return the Uint8Array.
 */
api.decode = function(input, alphabet) {
  if(typeof input !== 'string') {
    throw new TypeError('"input" must be a string.');
  }
  if(typeof alphabet !== 'string') {
    throw new TypeError('"alphabet" must be a string.');
  }

  var table = _reverseAlphabets[alphabet];
  if(!table) {
    // compute reverse alphabet
    table = _reverseAlphabets[alphabet] = [];
    for(var i = 0; i < alphabet.length; ++i) {
      table[alphabet.charCodeAt(i)] = i;
    }
  }

  // remove whitespace characters
  input = input.replace(/\s/g, '');

  var base = alphabet.length;
  var first = alphabet.charAt(0);
  var bytes = [0];
  for(var i = 0; i < input.length; i++) {
    var value = table[input.charCodeAt(i)];
    if(value === undefined) {
      return;
    }

    for(var j = 0, carry = value; j < bytes.length; ++j) {
      carry += bytes[j] * base;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }

    while(carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  // deal with leading zeros
  for(var k = 0; input[k] === first && k < input.length - 1; ++k) {
    bytes.push(0);
  }

  if(typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.reverse());
  }

  return new Uint8Array(bytes.reverse());
};

function _encodeWithByteBuffer(input, alphabet) {
  var i = 0;
  var base = alphabet.length;
  var first = alphabet.charAt(0);
  var digits = [0];
  for(i = 0; i < input.length(); ++i) {
    for(var j = 0, carry = input.at(i); j < digits.length; ++j) {
      carry += digits[j] << 8;
      digits[j] = carry % base;
      carry = (carry / base) | 0;
    }

    while(carry > 0) {
      digits.push(carry % base);
      carry = (carry / base) | 0;
    }
  }

  var output = '';

  // deal with leading zeros
  for(i = 0; input.at(i) === 0 && i < input.length() - 1; ++i) {
    output += first;
  }
  // convert digits to a string
  for(i = digits.length - 1; i >= 0; --i) {
    output += alphabet[digits[i]];
  }

  return output;
}

};
modules['./util']=function(module,exports,require){
/**
 * Utility functions for web applications.
 *
 * @author Dave Longley
 *
 * Copyright (c) 2010-2018 Digital Bazaar, Inc.
 */
var forge = require('./forge');
var baseN = require('./baseN');

/* Utilities API */
var util = module.exports = forge.util = forge.util || {};

// check if running under Node.js
util.isNodejs =
  typeof process !== 'undefined' && process.versions && process.versions.node;


// 'self' will also work in Web Workers (instance of WorkerGlobalScope) while
// it will point to `window` in the main thread.
// To remain compatible with older browsers, we fall back to 'window' if 'self'
// is not available.
util.globalScope = (function() {
  if(util.isNodejs) {
    return global;
  }

  return typeof self === 'undefined' ? window : self;
})();

// define isArray
util.isArray = Array.isArray || function(x) {
  return Object.prototype.toString.call(x) === '[object Array]';
};

// define isArrayBuffer
util.isArrayBuffer = function(x) {
  return typeof ArrayBuffer !== 'undefined' && x instanceof ArrayBuffer;
};

// define isArrayBufferView
util.isArrayBufferView = function(x) {
  return x && util.isArrayBuffer(x.buffer) && x.byteLength !== undefined;
};

/**
 * Ensure a bits param is 8, 16, 24, or 32. Used to validate input for
 * algorithms where bit manipulation, JavaScript limitations, and/or algorithm
 * design only allow for byte operations of a limited size.
 *
 * @param n number of bits.
 *
 * Throw Error if n invalid.
 */
function _checkBitsParam(n) {
  if(!(n === 8 || n === 16 || n === 24 || n === 32)) {
    throw new Error('Only 8, 16, 24, or 32 bits supported: ' + n);
  }
}

// TODO: set ByteBuffer to best available backing
util.ByteBuffer = ByteStringBuffer;

/** Buffer w/BinaryString backing */

/**
 * Constructor for a binary string backed byte buffer.
 *
 * @param [b] the bytes to wrap (either encoded as string, one byte per
 *          character, or as an ArrayBuffer or Typed Array).
 */
function ByteStringBuffer(b) {
  // TODO: update to match DataBuffer API

  // the data in this buffer
  this.data = '';
  // the pointer for reading from this buffer
  this.read = 0;

  if(typeof b === 'string') {
    this.data = b;
  } else if(util.isArrayBuffer(b) || util.isArrayBufferView(b)) {
    if(typeof Buffer !== 'undefined' && b instanceof Buffer) {
      this.data = b.toString('binary');
    } else {
      // convert native buffer to forge buffer
      // FIXME: support native buffers internally instead
      var arr = new Uint8Array(b);
      try {
        this.data = String.fromCharCode.apply(null, arr);
      } catch(e) {
        for(var i = 0; i < arr.length; ++i) {
          this.putByte(arr[i]);
        }
      }
    }
  } else if(b instanceof ByteStringBuffer ||
    (typeof b === 'object' && typeof b.data === 'string' &&
    typeof b.read === 'number')) {
    // copy existing buffer
    this.data = b.data;
    this.read = b.read;
  }

  // used for v8 optimization
  this._constructedStringLength = 0;
}
util.ByteStringBuffer = ByteStringBuffer;

/* Note: This is an optimization for V8-based browsers. When V8 concatenates
  a string, the strings are only joined logically using a "cons string" or
  "constructed/concatenated string". These containers keep references to one
  another and can result in very large memory usage. For example, if a 2MB
  string is constructed by concatenating 4 bytes together at a time, the
  memory usage will be ~44MB; so ~22x increase. The strings are only joined
  together when an operation requiring their joining takes place, such as
  substr(). This function is called when adding data to this buffer to ensure
  these types of strings are periodically joined to reduce the memory
  footprint. */
var _MAX_CONSTRUCTED_STRING_LENGTH = 4096;
util.ByteStringBuffer.prototype._optimizeConstructedString = function(x) {
  this._constructedStringLength += x;
  if(this._constructedStringLength > _MAX_CONSTRUCTED_STRING_LENGTH) {
    // this substr() should cause the constructed string to join
    this.data.substr(0, 1);
    this._constructedStringLength = 0;
  }
};

/**
 * Gets the number of bytes in this buffer.
 *
 * @return the number of bytes in this buffer.
 */
util.ByteStringBuffer.prototype.length = function() {
  return this.data.length - this.read;
};

/**
 * Gets whether or not this buffer is empty.
 *
 * @return true if this buffer is empty, false if not.
 */
util.ByteStringBuffer.prototype.isEmpty = function() {
  return this.length() <= 0;
};

/**
 * Puts a byte in this buffer.
 *
 * @param b the byte to put.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putByte = function(b) {
  return this.putBytes(String.fromCharCode(b));
};

/**
 * Puts a byte in this buffer N times.
 *
 * @param b the byte to put.
 * @param n the number of bytes of value b to put.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.fillWithByte = function(b, n) {
  b = String.fromCharCode(b);
  var d = this.data;
  while(n > 0) {
    if(n & 1) {
      d += b;
    }
    n >>>= 1;
    if(n > 0) {
      b += b;
    }
  }
  this.data = d;
  this._optimizeConstructedString(n);
  return this;
};

/**
 * Puts bytes in this buffer.
 *
 * @param bytes the bytes (as a binary encoded string) to put.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putBytes = function(bytes) {
  this.data += bytes;
  this._optimizeConstructedString(bytes.length);
  return this;
};

/**
 * Puts a UTF-16 encoded string into this buffer.
 *
 * @param str the string to put.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putString = function(str) {
  return this.putBytes(util.encodeUtf8(str));
};

/**
 * Puts a 16-bit integer in this buffer in big-endian order.
 *
 * @param i the 16-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt16 = function(i) {
  return this.putBytes(
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i & 0xFF));
};

/**
 * Puts a 24-bit integer in this buffer in big-endian order.
 *
 * @param i the 24-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt24 = function(i) {
  return this.putBytes(
    String.fromCharCode(i >> 16 & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i & 0xFF));
};

/**
 * Puts a 32-bit integer in this buffer in big-endian order.
 *
 * @param i the 32-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt32 = function(i) {
  return this.putBytes(
    String.fromCharCode(i >> 24 & 0xFF) +
    String.fromCharCode(i >> 16 & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i & 0xFF));
};

/**
 * Puts a 16-bit integer in this buffer in little-endian order.
 *
 * @param i the 16-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt16Le = function(i) {
  return this.putBytes(
    String.fromCharCode(i & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF));
};

/**
 * Puts a 24-bit integer in this buffer in little-endian order.
 *
 * @param i the 24-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt24Le = function(i) {
  return this.putBytes(
    String.fromCharCode(i & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i >> 16 & 0xFF));
};

/**
 * Puts a 32-bit integer in this buffer in little-endian order.
 *
 * @param i the 32-bit integer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt32Le = function(i) {
  return this.putBytes(
    String.fromCharCode(i & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i >> 16 & 0xFF) +
    String.fromCharCode(i >> 24 & 0xFF));
};

/**
 * Puts an n-bit integer in this buffer in big-endian order.
 *
 * @param i the n-bit integer.
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putInt = function(i, n) {
  _checkBitsParam(n);
  var bytes = '';
  do {
    n -= 8;
    bytes += String.fromCharCode((i >> n) & 0xFF);
  } while(n > 0);
  return this.putBytes(bytes);
};

/**
 * Puts a signed n-bit integer in this buffer in big-endian order. Two's
 * complement representation is used.
 *
 * @param i the n-bit integer.
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putSignedInt = function(i, n) {
  // putInt checks n
  if(i < 0) {
    i += 2 << (n - 1);
  }
  return this.putInt(i, n);
};

/**
 * Puts the given buffer into this buffer.
 *
 * @param buffer the buffer to put into this one.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.putBuffer = function(buffer) {
  return this.putBytes(buffer.getBytes());
};

/**
 * Gets a byte from this buffer and advances the read pointer by 1.
 *
 * @return the byte.
 */
util.ByteStringBuffer.prototype.getByte = function() {
  return this.data.charCodeAt(this.read++);
};

/**
 * Gets a uint16 from this buffer in big-endian order and advances the read
 * pointer by 2.
 *
 * @return the uint16.
 */
util.ByteStringBuffer.prototype.getInt16 = function() {
  var rval = (
    this.data.charCodeAt(this.read) << 8 ^
    this.data.charCodeAt(this.read + 1));
  this.read += 2;
  return rval;
};

/**
 * Gets a uint24 from this buffer in big-endian order and advances the read
 * pointer by 3.
 *
 * @return the uint24.
 */
util.ByteStringBuffer.prototype.getInt24 = function() {
  var rval = (
    this.data.charCodeAt(this.read) << 16 ^
    this.data.charCodeAt(this.read + 1) << 8 ^
    this.data.charCodeAt(this.read + 2));
  this.read += 3;
  return rval;
};

/**
 * Gets a uint32 from this buffer in big-endian order and advances the read
 * pointer by 4.
 *
 * @return the word.
 */
util.ByteStringBuffer.prototype.getInt32 = function() {
  var rval = (
    this.data.charCodeAt(this.read) << 24 ^
    this.data.charCodeAt(this.read + 1) << 16 ^
    this.data.charCodeAt(this.read + 2) << 8 ^
    this.data.charCodeAt(this.read + 3));
  this.read += 4;
  return rval;
};

/**
 * Gets a uint16 from this buffer in little-endian order and advances the read
 * pointer by 2.
 *
 * @return the uint16.
 */
util.ByteStringBuffer.prototype.getInt16Le = function() {
  var rval = (
    this.data.charCodeAt(this.read) ^
    this.data.charCodeAt(this.read + 1) << 8);
  this.read += 2;
  return rval;
};

/**
 * Gets a uint24 from this buffer in little-endian order and advances the read
 * pointer by 3.
 *
 * @return the uint24.
 */
util.ByteStringBuffer.prototype.getInt24Le = function() {
  var rval = (
    this.data.charCodeAt(this.read) ^
    this.data.charCodeAt(this.read + 1) << 8 ^
    this.data.charCodeAt(this.read + 2) << 16);
  this.read += 3;
  return rval;
};

/**
 * Gets a uint32 from this buffer in little-endian order and advances the read
 * pointer by 4.
 *
 * @return the word.
 */
util.ByteStringBuffer.prototype.getInt32Le = function() {
  var rval = (
    this.data.charCodeAt(this.read) ^
    this.data.charCodeAt(this.read + 1) << 8 ^
    this.data.charCodeAt(this.read + 2) << 16 ^
    this.data.charCodeAt(this.read + 3) << 24);
  this.read += 4;
  return rval;
};

/**
 * Gets an n-bit integer from this buffer in big-endian order and advances the
 * read pointer by ceil(n/8).
 *
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return the integer.
 */
util.ByteStringBuffer.prototype.getInt = function(n) {
  _checkBitsParam(n);
  var rval = 0;
  do {
    // TODO: Use (rval * 0x100) if adding support for 33 to 53 bits.
    rval = (rval << 8) + this.data.charCodeAt(this.read++);
    n -= 8;
  } while(n > 0);
  return rval;
};

/**
 * Gets a signed n-bit integer from this buffer in big-endian order, using
 * two's complement, and advances the read pointer by n/8.
 *
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return the integer.
 */
util.ByteStringBuffer.prototype.getSignedInt = function(n) {
  // getInt checks n
  var x = this.getInt(n);
  var max = 2 << (n - 2);
  if(x >= max) {
    x -= max << 1;
  }
  return x;
};

/**
 * Reads bytes out as a binary encoded string and clears them from the
 * buffer. Note that the resulting string is binary encoded (in node.js this
 * encoding is referred to as `binary`, it is *not* `utf8`).
 *
 * @param count the number of bytes to read, undefined or null for all.
 *
 * @return a binary encoded string of bytes.
 */
util.ByteStringBuffer.prototype.getBytes = function(count) {
  var rval;
  if(count) {
    // read count bytes
    count = Math.min(this.length(), count);
    rval = this.data.slice(this.read, this.read + count);
    this.read += count;
  } else if(count === 0) {
    rval = '';
  } else {
    // read all bytes, optimize to only copy when needed
    rval = (this.read === 0) ? this.data : this.data.slice(this.read);
    this.clear();
  }
  return rval;
};

/**
 * Gets a binary encoded string of the bytes from this buffer without
 * modifying the read pointer.
 *
 * @param count the number of bytes to get, omit to get all.
 *
 * @return a string full of binary encoded characters.
 */
util.ByteStringBuffer.prototype.bytes = function(count) {
  return (typeof(count) === 'undefined' ?
    this.data.slice(this.read) :
    this.data.slice(this.read, this.read + count));
};

/**
 * Gets a byte at the given index without modifying the read pointer.
 *
 * @param i the byte index.
 *
 * @return the byte.
 */
util.ByteStringBuffer.prototype.at = function(i) {
  return this.data.charCodeAt(this.read + i);
};

/**
 * Puts a byte at the given index without modifying the read pointer.
 *
 * @param i the byte index.
 * @param b the byte to put.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.setAt = function(i, b) {
  this.data = this.data.substr(0, this.read + i) +
    String.fromCharCode(b) +
    this.data.substr(this.read + i + 1);
  return this;
};

/**
 * Gets the last byte without modifying the read pointer.
 *
 * @return the last byte.
 */
util.ByteStringBuffer.prototype.last = function() {
  return this.data.charCodeAt(this.data.length - 1);
};

/**
 * Creates a copy of this buffer.
 *
 * @return the copy.
 */
util.ByteStringBuffer.prototype.copy = function() {
  var c = util.createBuffer(this.data);
  c.read = this.read;
  return c;
};

/**
 * Compacts this buffer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.compact = function() {
  if(this.read > 0) {
    this.data = this.data.slice(this.read);
    this.read = 0;
  }
  return this;
};

/**
 * Clears this buffer.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.clear = function() {
  this.data = '';
  this.read = 0;
  return this;
};

/**
 * Shortens this buffer by trimming bytes off of the end of this buffer.
 *
 * @param count the number of bytes to trim off.
 *
 * @return this buffer.
 */
util.ByteStringBuffer.prototype.truncate = function(count) {
  var len = Math.max(0, this.length() - count);
  this.data = this.data.substr(this.read, len);
  this.read = 0;
  return this;
};

/**
 * Converts this buffer to a hexadecimal string.
 *
 * @return a hexadecimal string.
 */
util.ByteStringBuffer.prototype.toHex = function() {
  var rval = '';
  for(var i = this.read; i < this.data.length; ++i) {
    var b = this.data.charCodeAt(i);
    if(b < 16) {
      rval += '0';
    }
    rval += b.toString(16);
  }
  return rval;
};

/**
 * Converts this buffer to a UTF-16 string (standard JavaScript string).
 *
 * @return a UTF-16 string.
 */
util.ByteStringBuffer.prototype.toString = function() {
  return util.decodeUtf8(this.bytes());
};

/** End Buffer w/BinaryString backing */

/** Buffer w/UInt8Array backing */

/**
 * FIXME: Experimental. Do not use yet.
 *
 * Constructor for an ArrayBuffer-backed byte buffer.
 *
 * The buffer may be constructed from a string, an ArrayBuffer, DataView, or a
 * TypedArray.
 *
 * If a string is given, its encoding should be provided as an option,
 * otherwise it will default to 'binary'. A 'binary' string is encoded such
 * that each character is one byte in length and size.
 *
 * If an ArrayBuffer, DataView, or TypedArray is given, it will be used
 * *directly* without any copying. Note that, if a write to the buffer requires
 * more space, the buffer will allocate a new backing ArrayBuffer to
 * accommodate. The starting read and write offsets for the buffer may be
 * given as options.
 *
 * @param [b] the initial bytes for this buffer.
 * @param options the options to use:
 *          [readOffset] the starting read offset to use (default: 0).
 *          [writeOffset] the starting write offset to use (default: the
 *            length of the first parameter).
 *          [growSize] the minimum amount, in bytes, to grow the buffer by to
 *            accommodate writes (default: 1024).
 *          [encoding] the encoding ('binary', 'utf8', 'utf16', 'hex') for the
 *            first parameter, if it is a string (default: 'binary').
 */
function DataBuffer(b, options) {
  // default options
  options = options || {};

  // pointers for read from/write to buffer
  this.read = options.readOffset || 0;
  this.growSize = options.growSize || 1024;

  var isArrayBuffer = util.isArrayBuffer(b);
  var isArrayBufferView = util.isArrayBufferView(b);
  if(isArrayBuffer || isArrayBufferView) {
    // use ArrayBuffer directly
    if(isArrayBuffer) {
      this.data = new DataView(b);
    } else {
      // TODO: adjust read/write offset based on the type of view
      // or specify that this must be done in the options ... that the
      // offsets are byte-based
      this.data = new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    this.write = ('writeOffset' in options ?
      options.writeOffset : this.data.byteLength);
    return;
  }

  // initialize to empty array buffer and add any given bytes using putBytes
  this.data = new DataView(new ArrayBuffer(0));
  this.write = 0;

  if(b !== null && b !== undefined) {
    this.putBytes(b);
  }

  if('writeOffset' in options) {
    this.write = options.writeOffset;
  }
}
util.DataBuffer = DataBuffer;

/**
 * Gets the number of bytes in this buffer.
 *
 * @return the number of bytes in this buffer.
 */
util.DataBuffer.prototype.length = function() {
  return this.write - this.read;
};

/**
 * Gets whether or not this buffer is empty.
 *
 * @return true if this buffer is empty, false if not.
 */
util.DataBuffer.prototype.isEmpty = function() {
  return this.length() <= 0;
};

/**
 * Ensures this buffer has enough empty space to accommodate the given number
 * of bytes. An optional parameter may be given that indicates a minimum
 * amount to grow the buffer if necessary. If the parameter is not given,
 * the buffer will be grown by some previously-specified default amount
 * or heuristic.
 *
 * @param amount the number of bytes to accommodate.
 * @param [growSize] the minimum amount, in bytes, to grow the buffer by if
 *          necessary.
 */
util.DataBuffer.prototype.accommodate = function(amount, growSize) {
  if(this.length() >= amount) {
    return this;
  }
  growSize = Math.max(growSize || this.growSize, amount);

  // grow buffer
  var src = new Uint8Array(
    this.data.buffer, this.data.byteOffset, this.data.byteLength);
  var dst = new Uint8Array(this.length() + growSize);
  dst.set(src);
  this.data = new DataView(dst.buffer);

  return this;
};

/**
 * Puts a byte in this buffer.
 *
 * @param b the byte to put.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putByte = function(b) {
  this.accommodate(1);
  this.data.setUint8(this.write++, b);
  return this;
};

/**
 * Puts a byte in this buffer N times.
 *
 * @param b the byte to put.
 * @param n the number of bytes of value b to put.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.fillWithByte = function(b, n) {
  this.accommodate(n);
  for(var i = 0; i < n; ++i) {
    this.data.setUint8(b);
  }
  return this;
};

/**
 * Puts bytes in this buffer. The bytes may be given as a string, an
 * ArrayBuffer, a DataView, or a TypedArray.
 *
 * @param bytes the bytes to put.
 * @param [encoding] the encoding for the first parameter ('binary', 'utf8',
 *          'utf16', 'hex'), if it is a string (default: 'binary').
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putBytes = function(bytes, encoding) {
  if(util.isArrayBufferView(bytes)) {
    var src = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var len = src.byteLength - src.byteOffset;
    this.accommodate(len);
    var dst = new Uint8Array(this.data.buffer, this.write);
    dst.set(src);
    this.write += len;
    return this;
  }

  if(util.isArrayBuffer(bytes)) {
    var src = new Uint8Array(bytes);
    this.accommodate(src.byteLength);
    var dst = new Uint8Array(this.data.buffer);
    dst.set(src, this.write);
    this.write += src.byteLength;
    return this;
  }

  // bytes is a util.DataBuffer or equivalent
  if(bytes instanceof util.DataBuffer ||
    (typeof bytes === 'object' &&
    typeof bytes.read === 'number' && typeof bytes.write === 'number' &&
    util.isArrayBufferView(bytes.data))) {
    var src = new Uint8Array(bytes.data.byteLength, bytes.read, bytes.length());
    this.accommodate(src.byteLength);
    var dst = new Uint8Array(bytes.data.byteLength, this.write);
    dst.set(src);
    this.write += src.byteLength;
    return this;
  }

  if(bytes instanceof util.ByteStringBuffer) {
    // copy binary string and process as the same as a string parameter below
    bytes = bytes.data;
    encoding = 'binary';
  }

  // string conversion
  encoding = encoding || 'binary';
  if(typeof bytes === 'string') {
    var view;

    // decode from string
    if(encoding === 'hex') {
      this.accommodate(Math.ceil(bytes.length / 2));
      view = new Uint8Array(this.data.buffer, this.write);
      this.write += util.binary.hex.decode(bytes, view, this.write);
      return this;
    }
    if(encoding === 'base64') {
      this.accommodate(Math.ceil(bytes.length / 4) * 3);
      view = new Uint8Array(this.data.buffer, this.write);
      this.write += util.binary.base64.decode(bytes, view, this.write);
      return this;
    }

    // encode text as UTF-8 bytes
    if(encoding === 'utf8') {
      // encode as UTF-8 then decode string as raw binary
      bytes = util.encodeUtf8(bytes);
      encoding = 'binary';
    }

    // decode string as raw binary
    if(encoding === 'binary' || encoding === 'raw') {
      // one byte per character
      this.accommodate(bytes.length);
      view = new Uint8Array(this.data.buffer, this.write);
      this.write += util.binary.raw.decode(view);
      return this;
    }

    // encode text as UTF-16 bytes
    if(encoding === 'utf16') {
      // two bytes per character
      this.accommodate(bytes.length * 2);
      view = new Uint16Array(this.data.buffer, this.write);
      this.write += util.text.utf16.encode(view);
      return this;
    }

    throw new Error('Invalid encoding: ' + encoding);
  }

  throw Error('Invalid parameter: ' + bytes);
};

/**
 * Puts the given buffer into this buffer.
 *
 * @param buffer the buffer to put into this one.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putBuffer = function(buffer) {
  this.putBytes(buffer);
  buffer.clear();
  return this;
};

/**
 * Puts a string into this buffer.
 *
 * @param str the string to put.
 * @param [encoding] the encoding for the string (default: 'utf16').
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putString = function(str) {
  return this.putBytes(str, 'utf16');
};

/**
 * Puts a 16-bit integer in this buffer in big-endian order.
 *
 * @param i the 16-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt16 = function(i) {
  this.accommodate(2);
  this.data.setInt16(this.write, i);
  this.write += 2;
  return this;
};

/**
 * Puts a 24-bit integer in this buffer in big-endian order.
 *
 * @param i the 24-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt24 = function(i) {
  this.accommodate(3);
  this.data.setInt16(this.write, i >> 8 & 0xFFFF);
  this.data.setInt8(this.write, i >> 16 & 0xFF);
  this.write += 3;
  return this;
};

/**
 * Puts a 32-bit integer in this buffer in big-endian order.
 *
 * @param i the 32-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt32 = function(i) {
  this.accommodate(4);
  this.data.setInt32(this.write, i);
  this.write += 4;
  return this;
};

/**
 * Puts a 16-bit integer in this buffer in little-endian order.
 *
 * @param i the 16-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt16Le = function(i) {
  this.accommodate(2);
  this.data.setInt16(this.write, i, true);
  this.write += 2;
  return this;
};

/**
 * Puts a 24-bit integer in this buffer in little-endian order.
 *
 * @param i the 24-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt24Le = function(i) {
  this.accommodate(3);
  this.data.setInt8(this.write, i >> 16 & 0xFF);
  this.data.setInt16(this.write, i >> 8 & 0xFFFF, true);
  this.write += 3;
  return this;
};

/**
 * Puts a 32-bit integer in this buffer in little-endian order.
 *
 * @param i the 32-bit integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt32Le = function(i) {
  this.accommodate(4);
  this.data.setInt32(this.write, i, true);
  this.write += 4;
  return this;
};

/**
 * Puts an n-bit integer in this buffer in big-endian order.
 *
 * @param i the n-bit integer.
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putInt = function(i, n) {
  _checkBitsParam(n);
  this.accommodate(n / 8);
  do {
    n -= 8;
    this.data.setInt8(this.write++, (i >> n) & 0xFF);
  } while(n > 0);
  return this;
};

/**
 * Puts a signed n-bit integer in this buffer in big-endian order. Two's
 * complement representation is used.
 *
 * @param i the n-bit integer.
 * @param n the number of bits in the integer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.putSignedInt = function(i, n) {
  _checkBitsParam(n);
  this.accommodate(n / 8);
  if(i < 0) {
    i += 2 << (n - 1);
  }
  return this.putInt(i, n);
};

/**
 * Gets a byte from this buffer and advances the read pointer by 1.
 *
 * @return the byte.
 */
util.DataBuffer.prototype.getByte = function() {
  return this.data.getInt8(this.read++);
};

/**
 * Gets a uint16 from this buffer in big-endian order and advances the read
 * pointer by 2.
 *
 * @return the uint16.
 */
util.DataBuffer.prototype.getInt16 = function() {
  var rval = this.data.getInt16(this.read);
  this.read += 2;
  return rval;
};

/**
 * Gets a uint24 from this buffer in big-endian order and advances the read
 * pointer by 3.
 *
 * @return the uint24.
 */
util.DataBuffer.prototype.getInt24 = function() {
  var rval = (
    this.data.getInt16(this.read) << 8 ^
    this.data.getInt8(this.read + 2));
  this.read += 3;
  return rval;
};

/**
 * Gets a uint32 from this buffer in big-endian order and advances the read
 * pointer by 4.
 *
 * @return the word.
 */
util.DataBuffer.prototype.getInt32 = function() {
  var rval = this.data.getInt32(this.read);
  this.read += 4;
  return rval;
};

/**
 * Gets a uint16 from this buffer in little-endian order and advances the read
 * pointer by 2.
 *
 * @return the uint16.
 */
util.DataBuffer.prototype.getInt16Le = function() {
  var rval = this.data.getInt16(this.read, true);
  this.read += 2;
  return rval;
};

/**
 * Gets a uint24 from this buffer in little-endian order and advances the read
 * pointer by 3.
 *
 * @return the uint24.
 */
util.DataBuffer.prototype.getInt24Le = function() {
  var rval = (
    this.data.getInt8(this.read) ^
    this.data.getInt16(this.read + 1, true) << 8);
  this.read += 3;
  return rval;
};

/**
 * Gets a uint32 from this buffer in little-endian order and advances the read
 * pointer by 4.
 *
 * @return the word.
 */
util.DataBuffer.prototype.getInt32Le = function() {
  var rval = this.data.getInt32(this.read, true);
  this.read += 4;
  return rval;
};

/**
 * Gets an n-bit integer from this buffer in big-endian order and advances the
 * read pointer by n/8.
 *
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return the integer.
 */
util.DataBuffer.prototype.getInt = function(n) {
  _checkBitsParam(n);
  var rval = 0;
  do {
    // TODO: Use (rval * 0x100) if adding support for 33 to 53 bits.
    rval = (rval << 8) + this.data.getInt8(this.read++);
    n -= 8;
  } while(n > 0);
  return rval;
};

/**
 * Gets a signed n-bit integer from this buffer in big-endian order, using
 * two's complement, and advances the read pointer by n/8.
 *
 * @param n the number of bits in the integer (8, 16, 24, or 32).
 *
 * @return the integer.
 */
util.DataBuffer.prototype.getSignedInt = function(n) {
  // getInt checks n
  var x = this.getInt(n);
  var max = 2 << (n - 2);
  if(x >= max) {
    x -= max << 1;
  }
  return x;
};

/**
 * Reads bytes out as a binary encoded string and clears them from the
 * buffer.
 *
 * @param count the number of bytes to read, undefined or null for all.
 *
 * @return a binary encoded string of bytes.
 */
util.DataBuffer.prototype.getBytes = function(count) {
  // TODO: deprecate this method, it is poorly named and
  // this.toString('binary') replaces it
  // add a toTypedArray()/toArrayBuffer() function
  var rval;
  if(count) {
    // read count bytes
    count = Math.min(this.length(), count);
    rval = this.data.slice(this.read, this.read + count);
    this.read += count;
  } else if(count === 0) {
    rval = '';
  } else {
    // read all bytes, optimize to only copy when needed
    rval = (this.read === 0) ? this.data : this.data.slice(this.read);
    this.clear();
  }
  return rval;
};

/**
 * Gets a binary encoded string of the bytes from this buffer without
 * modifying the read pointer.
 *
 * @param count the number of bytes to get, omit to get all.
 *
 * @return a string full of binary encoded characters.
 */
util.DataBuffer.prototype.bytes = function(count) {
  // TODO: deprecate this method, it is poorly named, add "getString()"
  return (typeof(count) === 'undefined' ?
    this.data.slice(this.read) :
    this.data.slice(this.read, this.read + count));
};

/**
 * Gets a byte at the given index without modifying the read pointer.
 *
 * @param i the byte index.
 *
 * @return the byte.
 */
util.DataBuffer.prototype.at = function(i) {
  return this.data.getUint8(this.read + i);
};

/**
 * Puts a byte at the given index without modifying the read pointer.
 *
 * @param i the byte index.
 * @param b the byte to put.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.setAt = function(i, b) {
  this.data.setUint8(i, b);
  return this;
};

/**
 * Gets the last byte without modifying the read pointer.
 *
 * @return the last byte.
 */
util.DataBuffer.prototype.last = function() {
  return this.data.getUint8(this.write - 1);
};

/**
 * Creates a copy of this buffer.
 *
 * @return the copy.
 */
util.DataBuffer.prototype.copy = function() {
  return new util.DataBuffer(this);
};

/**
 * Compacts this buffer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.compact = function() {
  if(this.read > 0) {
    var src = new Uint8Array(this.data.buffer, this.read);
    var dst = new Uint8Array(src.byteLength);
    dst.set(src);
    this.data = new DataView(dst);
    this.write -= this.read;
    this.read = 0;
  }
  return this;
};

/**
 * Clears this buffer.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.clear = function() {
  this.data = new DataView(new ArrayBuffer(0));
  this.read = this.write = 0;
  return this;
};

/**
 * Shortens this buffer by trimming bytes off of the end of this buffer.
 *
 * @param count the number of bytes to trim off.
 *
 * @return this buffer.
 */
util.DataBuffer.prototype.truncate = function(count) {
  this.write = Math.max(0, this.length() - count);
  this.read = Math.min(this.read, this.write);
  return this;
};

/**
 * Converts this buffer to a hexadecimal string.
 *
 * @return a hexadecimal string.
 */
util.DataBuffer.prototype.toHex = function() {
  var rval = '';
  for(var i = this.read; i < this.data.byteLength; ++i) {
    var b = this.data.getUint8(i);
    if(b < 16) {
      rval += '0';
    }
    rval += b.toString(16);
  }
  return rval;
};

/**
 * Converts this buffer to a string, using the given encoding. If no
 * encoding is given, 'utf8' (UTF-8) is used.
 *
 * @param [encoding] the encoding to use: 'binary', 'utf8', 'utf16', 'hex',
 *          'base64' (default: 'utf8').
 *
 * @return a string representation of the bytes in this buffer.
 */
util.DataBuffer.prototype.toString = function(encoding) {
  var view = new Uint8Array(this.data, this.read, this.length());
  encoding = encoding || 'utf8';

  // encode to string
  if(encoding === 'binary' || encoding === 'raw') {
    return util.binary.raw.encode(view);
  }
  if(encoding === 'hex') {
    return util.binary.hex.encode(view);
  }
  if(encoding === 'base64') {
    return util.binary.base64.encode(view);
  }

  // decode to text
  if(encoding === 'utf8') {
    return util.text.utf8.decode(view);
  }
  if(encoding === 'utf16') {
    return util.text.utf16.decode(view);
  }

  throw new Error('Invalid encoding: ' + encoding);
};

/** End Buffer w/UInt8Array backing */

/**
 * Creates a buffer that stores bytes. A value may be given to populate the
 * buffer with data. This value can either be string of encoded bytes or a
 * regular string of characters. When passing a string of binary encoded
 * bytes, the encoding `raw` should be given. This is also the default. When
 * passing a string of characters, the encoding `utf8` should be given.
 *
 * @param [input] a string with encoded bytes to store in the buffer.
 * @param [encoding] (default: 'raw', other: 'utf8').
 */
util.createBuffer = function(input, encoding) {
  // TODO: deprecate, use new ByteBuffer() instead
  encoding = encoding || 'raw';
  if(input !== undefined && encoding === 'utf8') {
    input = util.encodeUtf8(input);
  }
  return new util.ByteBuffer(input);
};

/**
 * Fills a string with a particular value. If you want the string to be a byte
 * string, pass in String.fromCharCode(theByte).
 *
 * @param c the character to fill the string with, use String.fromCharCode
 *          to fill the string with a byte value.
 * @param n the number of characters of value c to fill with.
 *
 * @return the filled string.
 */
util.fillString = function(c, n) {
  var s = '';
  while(n > 0) {
    if(n & 1) {
      s += c;
    }
    n >>>= 1;
    if(n > 0) {
      c += c;
    }
  }
  return s;
};

/**
 * Performs a per byte XOR between two byte strings and returns the result as a
 * string of bytes.
 *
 * @param s1 first string of bytes.
 * @param s2 second string of bytes.
 * @param n the number of bytes to XOR.
 *
 * @return the XOR'd result.
 */
util.xorBytes = function(s1, s2, n) {
  var s3 = '';
  var b = '';
  var t = '';
  var i = 0;
  var c = 0;
  for(; n > 0; --n, ++i) {
    b = s1.charCodeAt(i) ^ s2.charCodeAt(i);
    if(c >= 10) {
      s3 += t;
      t = '';
      c = 0;
    }
    t += String.fromCharCode(b);
    ++c;
  }
  s3 += t;
  return s3;
};

/**
 * Converts a hex string into a 'binary' encoded string of bytes.
 *
 * @param hex the hexadecimal string to convert.
 *
 * @return the binary-encoded string of bytes.
 */
util.hexToBytes = function(hex) {
  // TODO: deprecate: "Deprecated. Use util.binary.hex.decode instead."
  var rval = '';
  var i = 0;
  if(hex.length & 1 == 1) {
    // odd number of characters, convert first character alone
    i = 1;
    rval += String.fromCharCode(parseInt(hex[0], 16));
  }
  // convert 2 characters (1 byte) at a time
  for(; i < hex.length; i += 2) {
    rval += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
  }
  return rval;
};

/**
 * Converts a 'binary' encoded string of bytes to hex.
 *
 * @param bytes the byte string to convert.
 *
 * @return the string of hexadecimal characters.
 */
util.bytesToHex = function(bytes) {
  // TODO: deprecate: "Deprecated. Use util.binary.hex.encode instead."
  return util.createBuffer(bytes).toHex();
};

/**
 * Converts an 32-bit integer to 4-big-endian byte string.
 *
 * @param i the integer.
 *
 * @return the byte string.
 */
util.int32ToBytes = function(i) {
  return (
    String.fromCharCode(i >> 24 & 0xFF) +
    String.fromCharCode(i >> 16 & 0xFF) +
    String.fromCharCode(i >> 8 & 0xFF) +
    String.fromCharCode(i & 0xFF));
};

// base64 characters, reverse mapping
var _base64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
var _base64Idx = [
/*43 -43 = 0*/
/*'+',  1,  2,  3,'/' */
   62, -1, -1, -1, 63,

/*'0','1','2','3','4','5','6','7','8','9' */
   52, 53, 54, 55, 56, 57, 58, 59, 60, 61,

/*15, 16, 17,'=', 19, 20, 21 */
  -1, -1, -1, 64, -1, -1, -1,

/*65 - 43 = 22*/
/*'A','B','C','D','E','F','G','H','I','J','K','L','M', */
   0,  1,  2,  3,  4,  5,  6,  7,  8,  9, 10, 11, 12,

/*'N','O','P','Q','R','S','T','U','V','W','X','Y','Z' */
   13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,

/*91 - 43 = 48 */
/*48, 49, 50, 51, 52, 53 */
  -1, -1, -1, -1, -1, -1,

/*97 - 43 = 54*/
/*'a','b','c','d','e','f','g','h','i','j','k','l','m' */
   26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38,

/*'n','o','p','q','r','s','t','u','v','w','x','y','z' */
   39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51
];

// base58 characters (Bitcoin alphabet)
var _base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Base64 encodes a 'binary' encoded string of bytes.
 *
 * @param input the binary encoded string of bytes to base64-encode.
 * @param maxline the maximum number of encoded characters per line to use,
 *          defaults to none.
 *
 * @return the base64-encoded output.
 */
util.encode64 = function(input, maxline) {
  // TODO: deprecate: "Deprecated. Use util.binary.base64.encode instead."
  var line = '';
  var output = '';
  var chr1, chr2, chr3;
  var i = 0;
  while(i < input.length) {
    // use only the low byte of each character (#932); chr2 and chr3 are
    // masked where they're used instead, since past the end of the input
    // they're NaN, which the padding checks below rely on
    chr1 = input.charCodeAt(i++) & 0xff;
    chr2 = input.charCodeAt(i++);
    chr3 = input.charCodeAt(i++);

    // encode 4 character group
    line += _base64.charAt(chr1 >> 2);
    line += _base64.charAt(((chr1 & 3) << 4) | ((chr2 & 0xff) >> 4));
    if(isNaN(chr2)) {
      line += '==';
    } else {
      line += _base64.charAt(((chr2 & 15) << 2) | ((chr3 & 0xff) >> 6));
      line += isNaN(chr3) ? '=' : _base64.charAt(chr3 & 63);
    }

    if(maxline && line.length > maxline) {
      output += line.substr(0, maxline) + '\r\n';
      line = line.substr(maxline);
    }
  }
  output += line;
  return output;
};

/**
 * Base64 decodes a string into a 'binary' encoded string of bytes.
 *
 * @param input the base64-encoded input.
 *
 * @return the binary encoded string.
 */
util.decode64 = function(input) {
  // TODO: deprecate: "Deprecated. Use util.binary.base64.decode instead."

  // remove all non-base64 characters
  input = input.replace(/[^A-Za-z0-9\+\/\=]/g, '');

  var output = '';
  var enc1, enc2, enc3, enc4;
  var i = 0;

  while(i < input.length) {
    enc1 = _base64Idx[input.charCodeAt(i++) - 43];
    enc2 = _base64Idx[input.charCodeAt(i++) - 43];
    enc3 = _base64Idx[input.charCodeAt(i++) - 43];
    enc4 = _base64Idx[input.charCodeAt(i++) - 43];

    output += String.fromCharCode((enc1 << 2) | (enc2 >> 4));
    if(enc3 !== 64) {
      // decoded at least 2 bytes
      output += String.fromCharCode(((enc2 & 15) << 4) | (enc3 >> 2));
      if(enc4 !== 64) {
        // decoded 3 bytes
        output += String.fromCharCode(((enc3 & 3) << 6) | enc4);
      }
    }
  }

  return output;
};

/**
 * Encodes the given string of characters (a standard JavaScript
 * string) as a binary encoded string where the bytes represent
 * a UTF-8 encoded string of characters. Non-ASCII characters will be
 * encoded as multiple bytes according to UTF-8.
 *
 * @param str a standard string of characters to encode.
 *
 * @return the binary encoded string.
 */
util.encodeUtf8 = function(str) {
  return unescape(encodeURIComponent(str));
};

/**
 * Decodes a binary encoded string that contains bytes that
 * represent a UTF-8 encoded string of characters -- into a
 * string of characters (a standard JavaScript string).
 *
 * @param str the binary encoded string to decode.
 *
 * @return the resulting standard string of characters.
 */
util.decodeUtf8 = function(str) {
  return decodeURIComponent(escape(str));
};

// binary encoding/decoding tools
// FIXME: Experimental. Do not use yet.
util.binary = {
  raw: {},
  hex: {},
  base64: {},
  base58: {},
  baseN : {
    encode: baseN.encode,
    decode: baseN.decode
  }
};

/**
 * Encodes a Uint8Array as a binary-encoded string. This encoding uses
 * a value between 0 and 255 for each character.
 *
 * @param bytes the Uint8Array to encode.
 *
 * @return the binary-encoded string.
 */
util.binary.raw.encode = function(bytes) {
  return String.fromCharCode.apply(null, bytes);
};

/**
 * Decodes a binary-encoded string to a Uint8Array. This encoding uses
 * a value between 0 and 255 for each character.
 *
 * @param str the binary-encoded string to decode.
 * @param [output] an optional Uint8Array to write the output to; if it
 *          is too small, an exception will be thrown.
 * @param [offset] the start offset for writing to the output (default: 0).
 *
 * @return the Uint8Array or the number of bytes written if output was given.
 */
util.binary.raw.decode = function(str, output, offset) {
  var out = output;
  if(!out) {
    out = new Uint8Array(str.length);
  }
  offset = offset || 0;
  var j = offset;
  for(var i = 0; i < str.length; ++i) {
    out[j++] = str.charCodeAt(i);
  }
  return output ? (j - offset) : out;
};

/**
 * Encodes a 'binary' string, ArrayBuffer, DataView, TypedArray, or
 * ByteBuffer as a string of hexadecimal characters.
 *
 * @param bytes the bytes to convert.
 *
 * @return the string of hexadecimal characters.
 */
util.binary.hex.encode = util.bytesToHex;

/**
 * Decodes a hex-encoded string to a Uint8Array.
 *
 * @param hex the hexadecimal string to convert.
 * @param [output] an optional Uint8Array to write the output to; if it
 *          is too small, an exception will be thrown.
 * @param [offset] the start offset for writing to the output (default: 0).
 *
 * @return the Uint8Array or the number of bytes written if output was given.
 */
util.binary.hex.decode = function(hex, output, offset) {
  var out = output;
  if(!out) {
    out = new Uint8Array(Math.ceil(hex.length / 2));
  }
  offset = offset || 0;
  var i = 0, j = offset;
  if(hex.length & 1) {
    // odd number of characters, convert first character alone
    i = 1;
    out[j++] = parseInt(hex[0], 16);
  }
  // convert 2 characters (1 byte) at a time
  for(; i < hex.length; i += 2) {
    out[j++] = parseInt(hex.substr(i, 2), 16);
  }
  return output ? (j - offset) : out;
};

/**
 * Base64-encodes a Uint8Array.
 *
 * @param input the Uint8Array to encode.
 * @param maxline the maximum number of encoded characters per line to use,
 *          defaults to none.
 *
 * @return the base64-encoded output string.
 */
util.binary.base64.encode = function(input, maxline) {
  var line = '';
  var output = '';
  var chr1, chr2, chr3;
  var i = 0;
  while(i < input.byteLength) {
    chr1 = input[i++];
    chr2 = input[i++];
    chr3 = input[i++];

    // encode 4 character group
    line += _base64.charAt(chr1 >> 2);
    line += _base64.charAt(((chr1 & 3) << 4) | (chr2 >> 4));
    if(isNaN(chr2)) {
      line += '==';
    } else {
      line += _base64.charAt(((chr2 & 15) << 2) | (chr3 >> 6));
      line += isNaN(chr3) ? '=' : _base64.charAt(chr3 & 63);
    }

    if(maxline && line.length > maxline) {
      output += line.substr(0, maxline) + '\r\n';
      line = line.substr(maxline);
    }
  }
  output += line;
  return output;
};

/**
 * Decodes a base64-encoded string to a Uint8Array.
 *
 * @param input the base64-encoded input string.
 * @param [output] an optional Uint8Array to write the output to; if it
 *          is too small, an exception will be thrown.
 * @param [offset] the start offset for writing to the output (default: 0).
 *
 * @return the Uint8Array or the number of bytes written if output was given.
 */
util.binary.base64.decode = function(input, output, offset) {
  var out = output;
  if(!out) {
    out = new Uint8Array(Math.ceil(input.length / 4) * 3);
  }

  // remove all non-base64 characters
  input = input.replace(/[^A-Za-z0-9\+\/\=]/g, '');

  offset = offset || 0;
  var enc1, enc2, enc3, enc4;
  var i = 0, j = offset;

  while(i < input.length) {
    enc1 = _base64Idx[input.charCodeAt(i++) - 43];
    enc2 = _base64Idx[input.charCodeAt(i++) - 43];
    enc3 = _base64Idx[input.charCodeAt(i++) - 43];
    enc4 = _base64Idx[input.charCodeAt(i++) - 43];

    out[j++] = (enc1 << 2) | (enc2 >> 4);
    if(enc3 !== 64) {
      // decoded at least 2 bytes
      out[j++] = ((enc2 & 15) << 4) | (enc3 >> 2);
      if(enc4 !== 64) {
        // decoded 3 bytes
        out[j++] = ((enc3 & 3) << 6) | enc4;
      }
    }
  }

  // make sure result is the exact decoded length
  return output ? (j - offset) : out.subarray(0, j);
};

// add support for base58 encoding/decoding with Bitcoin alphabet
util.binary.base58.encode = function(input, maxline) {
  return util.binary.baseN.encode(input, _base58, maxline);
};
util.binary.base58.decode = function(input, maxline) {
  return util.binary.baseN.decode(input, _base58, maxline);
};

// text encoding/decoding tools
// FIXME: Experimental. Do not use yet.
util.text = {
  utf8: {},
  utf16: {}
};

/**
 * Encodes the given string as UTF-8 in a Uint8Array.
 *
 * @param str the string to encode.
 * @param [output] an optional Uint8Array to write the output to; if it
 *          is too small, an exception will be thrown.
 * @param [offset] the start offset for writing to the output (default: 0).
 *
 * @return the Uint8Array or the number of bytes written if output was given.
 */
util.text.utf8.encode = function(str, output, offset) {
  str = util.encodeUtf8(str);
  var out = output;
  if(!out) {
    out = new Uint8Array(str.length);
  }
  offset = offset || 0;
  var j = offset;
  for(var i = 0; i < str.length; ++i) {
    out[j++] = str.charCodeAt(i);
  }
  return output ? (j - offset) : out;
};

/**
 * Decodes the UTF-8 contents from a Uint8Array.
 *
 * @param bytes the Uint8Array to decode.
 *
 * @return the resulting string.
 */
util.text.utf8.decode = function(bytes) {
  return util.decodeUtf8(String.fromCharCode.apply(null, bytes));
};

/**
 * Encodes the given string as UTF-16 in a Uint8Array.
 *
 * @param str the string to encode.
 * @param [output] an optional Uint8Array to write the output to; if it
 *          is too small, an exception will be thrown.
 * @param [offset] the start offset for writing to the output (default: 0).
 *
 * @return the Uint8Array or the number of bytes written if output was given.
 */
util.text.utf16.encode = function(str, output, offset) {
  var out = output;
  if(!out) {
    out = new Uint8Array(str.length * 2);
  }
  var view = new Uint16Array(out.buffer);
  offset = offset || 0;
  var j = offset;
  var k = offset;
  for(var i = 0; i < str.length; ++i) {
    view[k++] = str.charCodeAt(i);
    j += 2;
  }
  return output ? (j - offset) : out;
};

/**
 * Decodes the UTF-16 contents from a Uint8Array.
 *
 * @param bytes the Uint8Array to decode.
 *
 * @return the resulting string.
 */
util.text.utf16.decode = function(bytes) {
  return String.fromCharCode.apply(null, new Uint16Array(bytes.buffer));
};

/**
 * Deflates the given data using a flash interface.
 *
 * @param api the flash interface.
 * @param bytes the data.
 * @param raw true to return only raw deflate data, false to include zlib
 *          header and trailer.
 *
 * @return the deflated data as a string.
 */
util.deflate = function(api, bytes, raw) {
  bytes = util.decode64(api.deflate(util.encode64(bytes)).rval);

  // strip zlib header and trailer if necessary
  if(raw) {
    // zlib header is 2 bytes (CMF,FLG) where FLG indicates that
    // there is a 4-byte DICT (alder-32) block before the data if
    // its 5th bit is set
    var start = 2;
    var flg = bytes.charCodeAt(1);
    if(flg & 0x20) {
      start = 6;
    }
    // zlib trailer is 4 bytes of adler-32
    bytes = bytes.substring(start, bytes.length - 4);
  }

  return bytes;
};

/**
 * Inflates the given data using a flash interface.
 *
 * @param api the flash interface.
 * @param bytes the data.
 * @param raw true if the incoming data has no zlib header or trailer and is
 *          raw DEFLATE data.
 *
 * @return the inflated data as a string, null on error.
 */
util.inflate = function(api, bytes, raw) {
  // TODO: add zlib header and trailer if necessary/possible
  var rval = api.inflate(util.encode64(bytes)).rval;
  return (rval === null) ? null : util.decode64(rval);
};

/**
 * Sets a storage object.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 * @param obj the storage object, null to remove.
 */
var _setStorageObject = function(api, id, obj) {
  if(!api) {
    throw new Error('WebStorage not available.');
  }

  var rval;
  if(obj === null) {
    rval = api.removeItem(id);
  } else {
    // json-encode and base64-encode object
    obj = util.encode64(JSON.stringify(obj));
    rval = api.setItem(id, obj);
  }

  // handle potential flash error
  if(typeof(rval) !== 'undefined' && rval.rval !== true) {
    var error = new Error(rval.error.message);
    error.id = rval.error.id;
    error.name = rval.error.name;
    throw error;
  }
};

/**
 * Gets a storage object.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 *
 * @return the storage object entry or null if none exists.
 */
var _getStorageObject = function(api, id) {
  if(!api) {
    throw new Error('WebStorage not available.');
  }

  // get the existing entry
  var rval = api.getItem(id);

  /* Note: We check api.init because we can't do (api == localStorage)
    on IE because of "Class doesn't support Automation" exception. Only
    the flash api has an init method so this works too, but we need a
    better solution in the future. */

  // flash returns item wrapped in an object, handle special case
  if(api.init) {
    if(rval.rval === null) {
      if(rval.error) {
        var error = new Error(rval.error.message);
        error.id = rval.error.id;
        error.name = rval.error.name;
        throw error;
      }
      // no error, but also no item
      rval = null;
    } else {
      rval = rval.rval;
    }
  }

  // handle decoding
  if(rval !== null) {
    // base64-decode and json-decode data
    rval = JSON.parse(util.decode64(rval));
  }

  return rval;
};

/**
 * Stores an item in local storage.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 * @param key the key for the item.
 * @param data the data for the item (any javascript object/primitive).
 */
var _setItem = function(api, id, key, data) {
  // get storage object
  var obj = _getStorageObject(api, id);
  if(obj === null) {
    // create a new storage object
    obj = {};
  }
  // update key
  obj[key] = data;

  // set storage object
  _setStorageObject(api, id, obj);
};

/**
 * Gets an item from local storage.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 * @param key the key for the item.
 *
 * @return the item.
 */
var _getItem = function(api, id, key) {
  // get storage object
  var rval = _getStorageObject(api, id);
  if(rval !== null) {
    // return data at key
    rval = (key in rval) ? rval[key] : null;
  }

  return rval;
};

/**
 * Removes an item from local storage.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 * @param key the key for the item.
 */
var _removeItem = function(api, id, key) {
  // get storage object
  var obj = _getStorageObject(api, id);
  if(obj !== null && key in obj) {
    // remove key
    delete obj[key];

    // see if entry has no keys remaining
    var empty = true;
    for(var prop in obj) {
      empty = false;
      break;
    }
    if(empty) {
      // remove entry entirely if no keys are left
      obj = null;
    }

    // set storage object
    _setStorageObject(api, id, obj);
  }
};

/**
 * Clears the local disk storage identified by the given ID.
 *
 * @param api the storage interface.
 * @param id the storage ID to use.
 */
var _clearItems = function(api, id) {
  _setStorageObject(api, id, null);
};

/**
 * Calls a storage function.
 *
 * @param func the function to call.
 * @param args the arguments for the function.
 * @param location the location argument.
 *
 * @return the return value from the function.
 */
var _callStorageFunction = function(func, args, location) {
  var rval = null;

  // default storage types
  if(typeof(location) === 'undefined') {
    location = ['web', 'flash'];
  }

  // apply storage types in order of preference
  var type;
  var done = false;
  var exception = null;
  for(var idx in location) {
    type = location[idx];
    try {
      if(type === 'flash' || type === 'both') {
        if(args[0] === null) {
          throw new Error('Flash local storage not available.');
        }
        rval = func.apply(this, args);
        done = (type === 'flash');
      }
      if(type === 'web' || type === 'both') {
        args[0] = localStorage;
        rval = func.apply(this, args);
        done = true;
      }
    } catch(ex) {
      exception = ex;
    }
    if(done) {
      break;
    }
  }

  if(!done) {
    throw exception;
  }

  return rval;
};

/**
 * Stores an item on local disk.
 *
 * The available types of local storage include 'flash', 'web', and 'both'.
 *
 * The type 'flash' refers to flash local storage (SharedObject). In order
 * to use flash local storage, the 'api' parameter must be valid. The type
 * 'web' refers to WebStorage, if supported by the browser. The type 'both'
 * refers to storing using both 'flash' and 'web', not just one or the
 * other.
 *
 * The location array should list the storage types to use in order of
 * preference:
 *
 * ['flash']: flash only storage
 * ['web']: web only storage
 * ['both']: try to store in both
 * ['flash','web']: store in flash first, but if not available, 'web'
 * ['web','flash']: store in web first, but if not available, 'flash'
 *
 * The location array defaults to: ['web', 'flash']
 *
 * @param api the flash interface, null to use only WebStorage.
 * @param id the storage ID to use.
 * @param key the key for the item.
 * @param data the data for the item (any javascript object/primitive).
 * @param location an array with the preferred types of storage to use.
 */
util.setItem = function(api, id, key, data, location) {
  _callStorageFunction(_setItem, arguments, location);
};

/**
 * Gets an item on local disk.
 *
 * Set setItem() for details on storage types.
 *
 * @param api the flash interface, null to use only WebStorage.
 * @param id the storage ID to use.
 * @param key the key for the item.
 * @param location an array with the preferred types of storage to use.
 *
 * @return the item.
 */
util.getItem = function(api, id, key, location) {
  return _callStorageFunction(_getItem, arguments, location);
};

/**
 * Removes an item on local disk.
 *
 * Set setItem() for details on storage types.
 *
 * @param api the flash interface.
 * @param id the storage ID to use.
 * @param key the key for the item.
 * @param location an array with the preferred types of storage to use.
 */
util.removeItem = function(api, id, key, location) {
  _callStorageFunction(_removeItem, arguments, location);
};

/**
 * Clears the local disk storage identified by the given ID.
 *
 * Set setItem() for details on storage types.
 *
 * @param api the flash interface if flash is available.
 * @param id the storage ID to use.
 * @param location an array with the preferred types of storage to use.
 */
util.clearItems = function(api, id, location) {
  _callStorageFunction(_clearItems, arguments, location);
};

/**
 * Check if an object is empty.
 *
 * Taken from:
 * http://stackoverflow.com/questions/679915/how-do-i-test-for-an-empty-javascript-object-from-json/679937#679937
 *
 * @param object the object to check.
 */
util.isEmpty = function(obj) {
  for(var prop in obj) {
    if(obj.hasOwnProperty(prop)) {
      return false;
    }
  }
  return true;
};

/**
 * Format with simple printf-style interpolation.
 *
 * %%: literal '%'
 * %s,%o: convert next argument into a string.
 *
 * @param format the string to format.
 * @param ... arguments to interpolate into the format string.
 */
util.format = function(format) {
  var re = /%./g;
  // current match
  var match;
  // current part
  var part;
  // current arg index
  var argi = 0;
  // collected parts to recombine later
  var parts = [];
  // last index found
  var last = 0;
  // loop while matches remain
  while((match = re.exec(format))) {
    part = format.substring(last, re.lastIndex - 2);
    // don't add empty strings (ie, parts between %s%s)
    if(part.length > 0) {
      parts.push(part);
    }
    last = re.lastIndex;
    // switch on % code
    var code = match[0][1];
    switch(code) {
    case 's':
    case 'o':
      // check if enough arguments were given
      if(argi < arguments.length) {
        parts.push(arguments[argi++ + 1]);
      } else {
        parts.push('<?>');
      }
      break;
    // FIXME: do proper formatting for numbers, etc
    //case 'f':
    //case 'd':
    case '%':
      parts.push('%');
      break;
    default:
      parts.push('<%' + code + '?>');
    }
  }
  // add trailing part of format string
  parts.push(format.substring(last));
  return parts.join('');
};

/**
 * Formats a number.
 *
 * http://snipplr.com/view/5945/javascript-numberformat--ported-from-php/
 */
util.formatNumber = function(number, decimals, dec_point, thousands_sep) {
  // http://kevin.vanzonneveld.net
  // +   original by: Jonas Raoni Soares Silva (http://www.jsfromhell.com)
  // +   improved by: Kevin van Zonneveld (http://kevin.vanzonneveld.net)
  // +     bugfix by: Michael White (http://crestidg.com)
  // +     bugfix by: Benjamin Lupton
  // +     bugfix by: Allan Jensen (http://www.winternet.no)
  // +    revised by: Jonas Raoni Soares Silva (http://www.jsfromhell.com)
  // *     example 1: number_format(1234.5678, 2, '.', '');
  // *     returns 1: 1234.57

  var n = number, c = isNaN(decimals = Math.abs(decimals)) ? 2 : decimals;
  var d = dec_point === undefined ? ',' : dec_point;
  var t = thousands_sep === undefined ?
   '.' : thousands_sep, s = n < 0 ? '-' : '';
  var i = parseInt((n = Math.abs(+n || 0).toFixed(c)), 10) + '';
  var j = (i.length > 3) ? i.length % 3 : 0;
  return s + (j ? i.substr(0, j) + t : '') +
    i.substr(j).replace(/(\d{3})(?=\d)/g, '$1' + t) +
    (c ? d + Math.abs(n - i).toFixed(c).slice(2) : '');
};

/**
 * Formats a byte size.
 *
 * http://snipplr.com/view/5949/format-humanize-file-byte-size-presentation-in-javascript/
 */
util.formatSize = function(size) {
  if(size >= 1073741824) {
    size = util.formatNumber(size / 1073741824, 2, '.', '') + ' GiB';
  } else if(size >= 1048576) {
    size = util.formatNumber(size / 1048576, 2, '.', '') + ' MiB';
  } else if(size >= 1024) {
    size = util.formatNumber(size / 1024, 0) + ' KiB';
  } else {
    size = util.formatNumber(size, 0) + ' bytes';
  }
  return size;
};

/**
 * Converts an IPv4 or IPv6 string representation into bytes (in network order).
 *
 * @param ip the IPv4 or IPv6 address to convert.
 *
 * @return the 4-byte IPv6 or 16-byte IPv6 address or null if the address can't
 *         be parsed.
 */
util.bytesFromIP = function(ip) {
  if(ip.indexOf('.') !== -1) {
    return util.bytesFromIPv4(ip);
  }
  if(ip.indexOf(':') !== -1) {
    return util.bytesFromIPv6(ip);
  }
  return null;
};

/**
 * Converts an IPv4 string representation into bytes (in network order).
 *
 * @param ip the IPv4 address to convert.
 *
 * @return the 4-byte address or null if the address can't be parsed.
 */
util.bytesFromIPv4 = function(ip) {
  ip = ip.split('.');
  if(ip.length !== 4) {
    return null;
  }
  var b = util.createBuffer();
  for(var i = 0; i < ip.length; ++i) {
    var num = parseInt(ip[i], 10);
    if(isNaN(num)) {
      return null;
    }
    b.putByte(num);
  }
  return b.getBytes();
};

/**
 * Converts an IPv6 string representation into bytes (in network order).
 *
 * @param ip the IPv6 address to convert.
 *
 * @return the 16-byte address or null if the address can't be parsed.
 */
util.bytesFromIPv6 = function(ip) {
  var blanks = 0;
  ip = ip.split(':').filter(function(e) {
    if(e.length === 0) ++blanks;
    return true;
  });
  var zeros = (8 - ip.length + blanks) * 2;
  var b = util.createBuffer();
  for(var i = 0; i < 8; ++i) {
    if(!ip[i] || ip[i].length === 0) {
      b.fillWithByte(0, zeros);
      zeros = 0;
      continue;
    }
    var bytes = util.hexToBytes(ip[i]);
    if(bytes.length < 2) {
      b.putByte(0);
    }
    b.putBytes(bytes);
  }
  return b.getBytes();
};

/**
 * Converts 4-bytes into an IPv4 string representation or 16-bytes into
 * an IPv6 string representation. The bytes must be in network order.
 *
 * @param bytes the bytes to convert.
 *
 * @return the IPv4 or IPv6 string representation if 4 or 16 bytes,
 *         respectively, are given, otherwise null.
 */
util.bytesToIP = function(bytes) {
  if(bytes.length === 4) {
    return util.bytesToIPv4(bytes);
  }
  if(bytes.length === 16) {
    return util.bytesToIPv6(bytes);
  }
  return null;
};

/**
 * Converts 4-bytes into an IPv4 string representation. The bytes must be
 * in network order.
 *
 * @param bytes the bytes to convert.
 *
 * @return the IPv4 string representation or null for an invalid # of bytes.
 */
util.bytesToIPv4 = function(bytes) {
  if(bytes.length !== 4) {
    return null;
  }
  var ip = [];
  for(var i = 0; i < bytes.length; ++i) {
    ip.push(bytes.charCodeAt(i));
  }
  return ip.join('.');
};

/**
 * Converts 16-bytes into an IPv16 string representation. The bytes must be
 * in network order.
 *
 * @param bytes the bytes to convert.
 *
 * @return the IPv16 string representation or null for an invalid # of bytes.
 */
util.bytesToIPv6 = function(bytes) {
  if(bytes.length !== 16) {
    return null;
  }
  var ip = [];
  var zeroGroups = [];
  var zeroMaxGroup = 0;
  for(var i = 0; i < bytes.length; i += 2) {
    var hex = util.bytesToHex(bytes[i] + bytes[i + 1]);
    // canonicalize zero representation
    while(hex[0] === '0' && hex !== '0') {
      hex = hex.substr(1);
    }
    if(hex === '0') {
      var last = zeroGroups[zeroGroups.length - 1];
      var idx = ip.length;
      if(!last || idx !== last.end + 1) {
        zeroGroups.push({start: idx, end: idx});
      } else {
        last.end = idx;
        if((last.end - last.start) >
          (zeroGroups[zeroMaxGroup].end - zeroGroups[zeroMaxGroup].start)) {
          zeroMaxGroup = zeroGroups.length - 1;
        }
      }
    }
    ip.push(hex);
  }
  if(zeroGroups.length > 0) {
    var group = zeroGroups[zeroMaxGroup];
    // only shorten group of length > 0
    if(group.end - group.start > 0) {
      ip.splice(group.start, group.end - group.start + 1, '');
      if(group.start === 0) {
        ip.unshift('');
      }
      if(group.end === 7) {
        ip.push('');
      }
    }
  }
  return ip.join(':');
};

/**
 * Estimates the number of processes that can be run concurrently. If
 * creating Web Workers, keep in mind that the main JavaScript process needs
 * its own core.
 *
 * @param options the options to use:
 *          update true to force an update (not use the cached value).
 * @param callback(err, max) called once the operation completes.
 */
util.estimateCores = function(options, callback) {
  if(typeof options === 'function') {
    callback = options;
    options = {};
  }
  options = options || {};
  if('cores' in util && !options.update) {
    return callback(null, util.cores);
  }
  if(typeof navigator !== 'undefined' &&
    'hardwareConcurrency' in navigator &&
    navigator.hardwareConcurrency > 0) {
    util.cores = navigator.hardwareConcurrency;
    return callback(null, util.cores);
  }
  if(typeof Worker === 'undefined') {
    // workers not available
    util.cores = 1;
    return callback(null, util.cores);
  }
  if(typeof Blob === 'undefined') {
    // can't estimate, default to 2
    util.cores = 2;
    return callback(null, util.cores);
  }

  // create worker concurrency estimation code as blob
  var blobUrl = URL.createObjectURL(new Blob(['(',
    function() {
      self.addEventListener('message', function(e) {
        // run worker for 4 ms
        var st = Date.now();
        var et = st + 4;
        while(Date.now() < et);
        self.postMessage({st: st, et: et});
      });
    }.toString(),
  ')()'], {type: 'application/javascript'}));

  // take 5 samples using 16 workers
  sample([], 5, 16);

  function sample(max, samples, numWorkers) {
    if(samples === 0) {
      // get overlap average
      var avg = Math.floor(max.reduce(function(avg, x) {
        return avg + x;
      }, 0) / max.length);
      util.cores = Math.max(1, avg);
      URL.revokeObjectURL(blobUrl);
      return callback(null, util.cores);
    }
    map(numWorkers, function(err, results) {
      max.push(reduce(numWorkers, results));
      sample(max, samples - 1, numWorkers);
    });
  }

  function map(numWorkers, callback) {
    var workers = [];
    var results = [];
    for(var i = 0; i < numWorkers; ++i) {
      var worker = new Worker(blobUrl);
      worker.addEventListener('message', function(e) {
        results.push(e.data);
        if(results.length === numWorkers) {
          for(var i = 0; i < numWorkers; ++i) {
            workers[i].terminate();
          }
          callback(null, results);
        }
      });
      workers.push(worker);
    }
    for(var i = 0; i < numWorkers; ++i) {
      workers[i].postMessage(i);
    }
  }

  function reduce(numWorkers, results) {
    // find overlapping time windows
    var overlaps = [];
    for(var n = 0; n < numWorkers; ++n) {
      var r1 = results[n];
      var overlap = overlaps[n] = [];
      for(var i = 0; i < numWorkers; ++i) {
        if(n === i) {
          continue;
        }
        var r2 = results[i];
        if((r1.st > r2.st && r1.st < r2.et) ||
          (r2.st > r1.st && r2.st < r1.et)) {
          overlap.push(i);
        }
      }
    }
    // get maximum overlaps ... don't include overlapping worker itself
    // as the main JS process was also being scheduled during the work and
    // would have to be subtracted from the estimate anyway
    return overlaps.reduce(function(max, overlap) {
      return Math.max(max, overlap.length);
    }, 0);
  }
};

};
modules['./cipher']=function(module,exports,require){
/**
 * Cipher base API.
 *
 * @author Dave Longley
 *
 * Copyright (c) 2010-2014 Digital Bazaar, Inc.
 */
var forge = require('./forge');
require('./util');

module.exports = forge.cipher = forge.cipher || {};

// registered algorithms
forge.cipher.algorithms = forge.cipher.algorithms || {};

/**
 * Creates a cipher object that can be used to encrypt data using the given
 * algorithm and key. The algorithm may be provided as a string value for a
 * previously registered algorithm or it may be given as a cipher algorithm
 * API object.
 *
 * @param algorithm the algorithm to use, either a string or an algorithm API
 *          object.
 * @param key the key to use, as a binary-encoded string of bytes or a
 *          byte buffer.
 *
 * @return the cipher.
 */
forge.cipher.createCipher = function(algorithm, key) {
  var api = algorithm;
  if(typeof api === 'string') {
    api = forge.cipher.getAlgorithm(api);
    if(api) {
      api = api();
    }
  }
  if(!api) {
    throw new Error('Unsupported algorithm: ' + algorithm);
  }

  // assume block cipher
  return new forge.cipher.BlockCipher({
    algorithm: api,
    key: key,
    decrypt: false
  });
};

/**
 * Creates a decipher object that can be used to decrypt data using the given
 * algorithm and key. The algorithm may be provided as a string value for a
 * previously registered algorithm or it may be given as a cipher algorithm
 * API object.
 *
 * @param algorithm the algorithm to use, either a string or an algorithm API
 *          object.
 * @param key the key to use, as a binary-encoded string of bytes or a
 *          byte buffer.
 *
 * @return the cipher.
 */
forge.cipher.createDecipher = function(algorithm, key) {
  var api = algorithm;
  if(typeof api === 'string') {
    api = forge.cipher.getAlgorithm(api);
    if(api) {
      api = api();
    }
  }
  if(!api) {
    throw new Error('Unsupported algorithm: ' + algorithm);
  }

  // assume block cipher
  return new forge.cipher.BlockCipher({
    algorithm: api,
    key: key,
    decrypt: true
  });
};

/**
 * Registers an algorithm by name. If the name was already registered, the
 * algorithm API object will be overwritten.
 *
 * @param name the name of the algorithm.
 * @param algorithm the algorithm API object.
 */
forge.cipher.registerAlgorithm = function(name, algorithm) {
  name = name.toUpperCase();
  forge.cipher.algorithms[name] = algorithm;
};

/**
 * Gets a registered algorithm by name.
 *
 * @param name the name of the algorithm.
 *
 * @return the algorithm, if found, null if not.
 */
forge.cipher.getAlgorithm = function(name) {
  name = name.toUpperCase();
  if(name in forge.cipher.algorithms) {
    return forge.cipher.algorithms[name];
  }
  return null;
};

var BlockCipher = forge.cipher.BlockCipher = function(options) {
  this.algorithm = options.algorithm;
  this.mode = this.algorithm.mode;
  this.blockSize = this.mode.blockSize;
  this._finish = false;
  this._input = null;
  this.output = null;
  this._op = options.decrypt ? this.mode.decrypt : this.mode.encrypt;
  this._decrypt = options.decrypt;
  this.algorithm.initialize(options);
};

/**
 * Starts or restarts the encryption or decryption process, whichever
 * was previously configured.
 *
 * For non-GCM mode, the IV may be a binary-encoded string of bytes, an array
 * of bytes, a byte buffer, or an array of 32-bit integers. If the IV is in
 * bytes, then it must be Nb (16) bytes in length. If the IV is given in as
 * 32-bit integers, then it must be 4 integers long.
 *
 * Note: an IV is not required or used in ECB mode.
 *
 * For GCM-mode, the IV must be given as a binary-encoded string of bytes or
 * a byte buffer. The number of bytes should be 12 (96 bits) as recommended
 * by NIST SP-800-38D but another length may be given.
 *
 * @param options the options to use:
 *          iv the initialization vector to use as a binary-encoded string of
 *            bytes, null to reuse the last ciphered block from a previous
 *            update() (this "residue" method is for legacy support only).
 *          additionalData additional authentication data as a binary-encoded
 *            string of bytes, for 'GCM' mode, (default: none).
 *          tagLength desired length of authentication tag, in bits, for
 *            'GCM' mode (128, 120, 112, 104, 96, 64 or 32, default: 128).
 *          tag the authentication tag to check if decrypting, as a
 *             binary-encoded string of bytes.
 *          output the output the buffer to write to, null to create one.
 */
BlockCipher.prototype.start = function(options) {
  options = options || {};
  var opts = {};
  for(var key in options) {
    opts[key] = options[key];
  }
  opts.decrypt = this._decrypt;
  this._finish = false;
  this._input = forge.util.createBuffer();
  this.output = options.output || forge.util.createBuffer();
  this.mode.start(opts);
};

/**
 * Updates the next block according to the cipher mode.
 *
 * @param input the buffer to read from.
 */
BlockCipher.prototype.update = function(input) {
  if(input) {
    // input given, so empty it into the input buffer
    this._input.putBuffer(input);
  }

  // do cipher operation until it needs more input and not finished
  while(!this._op.call(this.mode, this._input, this.output, this._finish) &&
    !this._finish) {}

  // free consumed memory from input buffer
  this._input.compact();
};

/**
 * Finishes encrypting or decrypting.
 *
 * @param pad a padding function to use in CBC mode, null for default,
 *          signature(blockSize, buffer, decrypt).
 *
 * @return true if successful, false on error.
 */
BlockCipher.prototype.finish = function(pad) {
  // backwards-compatibility w/deprecated padding API
  // Note: will overwrite padding functions even after another start() call
  if(pad && (this.mode.name === 'ECB' || this.mode.name === 'CBC')) {
    this.mode.pad = function(input) {
      return pad(this.blockSize, input, false);
    };
    this.mode.unpad = function(output) {
      return pad(this.blockSize, output, true);
    };
  }

  // build options for padding and afterFinish functions
  var options = {};
  options.decrypt = this._decrypt;

  // get # of bytes that won't fill a block
  options.overflow = this._input.length() % this.blockSize;

  if(!this._decrypt && this.mode.pad) {
    if(!this.mode.pad(this._input, options)) {
      return false;
    }
  }

  // do final update
  this._finish = true;
  this.update();

  if(this._decrypt && this.mode.unpad) {
    if(!this.mode.unpad(this.output, options)) {
      return false;
    }
  }

  if(this.mode.afterFinish) {
    if(!this.mode.afterFinish(this.output, options)) {
      return false;
    }
  }

  return true;
};

};
modules['./cipherModes']=function(module,exports,require){
/**
 * Supported cipher modes.
 *
 * @author Dave Longley
 *
 * Copyright (c) 2010-2014 Digital Bazaar, Inc.
 */
var forge = require('./forge');
require('./util');

forge.cipher = forge.cipher || {};

// supported cipher modes
var modes = module.exports = forge.cipher.modes = forge.cipher.modes || {};

/** Electronic codebook (ECB) (Don't use this; it's not secure) **/

modes.ecb = function(options) {
  options = options || {};
  this.name = 'ECB';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = new Array(this._ints);
  this._outBlock = new Array(this._ints);
};

modes.ecb.prototype.start = function(options) {};

modes.ecb.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  if(input.length() < this.blockSize && !(finish && input.length() > 0)) {
    return true;
  }

  // get next block
  for(var i = 0; i < this._ints; ++i) {
    this._inBlock[i] = input.getInt32();
  }

  // encrypt block
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // write output
  for(var i = 0; i < this._ints; ++i) {
    output.putInt32(this._outBlock[i]);
  }
};

modes.ecb.prototype.decrypt = function(input, output, finish) {
  // not enough input to decrypt
  if(input.length() < this.blockSize && !(finish && input.length() > 0)) {
    return true;
  }

  // get next block
  for(var i = 0; i < this._ints; ++i) {
    this._inBlock[i] = input.getInt32();
  }

  // decrypt block
  this.cipher.decrypt(this._inBlock, this._outBlock);

  // write output
  for(var i = 0; i < this._ints; ++i) {
    output.putInt32(this._outBlock[i]);
  }
};

modes.ecb.prototype.pad = function(input, options) {
  // add PKCS#7 padding to block (each pad byte is the
  // value of the number of pad bytes)
  var padding = (input.length() === this.blockSize ?
    this.blockSize : (this.blockSize - input.length()));
  input.fillWithByte(padding, padding);
  return true;
};

modes.ecb.prototype.unpad = function(output, options) {
  // check for error: input data not a multiple of blockSize
  if(options.overflow > 0) {
    return false;
  }

  // nothing to unpad, e.g. the caller already read all output
  var len = output.length();
  if(len === 0) {
    return true;
  }

  // ensure padding byte count is valid
  var count = output.at(len - 1);
  if(count === 0 || count > this.blockSize || count > len) {
    return false;
  }

  // ensure all padding bytes match the padding count (RFC 5652 6.3)
  for(var i = 2; i <= count; ++i) {
    if(output.at(len - i) !== count) {
      return false;
    }
  }

  // trim off padding bytes
  output.truncate(count);
  return true;
};

/** Cipher-block Chaining (CBC) **/

modes.cbc = function(options) {
  options = options || {};
  this.name = 'CBC';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = new Array(this._ints);
  this._outBlock = new Array(this._ints);
};

modes.cbc.prototype.start = function(options) {
  // Note: legacy support for using IV residue (has security flaws)
  // if IV is null, reuse block from previous processing
  if(options.iv === null) {
    // must have a previous block
    if(!this._prev) {
      throw new Error('Invalid IV parameter.');
    }
    this._iv = this._prev.slice(0);
  } else if(!('iv' in options)) {
    throw new Error('Invalid IV parameter.');
  } else {
    // save IV as "previous" block
    this._iv = transformIV(options.iv, this.blockSize);
    this._prev = this._iv.slice(0);
  }
};

modes.cbc.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  if(input.length() < this.blockSize && !(finish && input.length() > 0)) {
    return true;
  }

  // get next block
  // CBC XOR's IV (or previous block) with plaintext
  for(var i = 0; i < this._ints; ++i) {
    this._inBlock[i] = this._prev[i] ^ input.getInt32();
  }

  // encrypt block
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // write output, save previous block
  for(var i = 0; i < this._ints; ++i) {
    output.putInt32(this._outBlock[i]);
  }
  this._prev = this._outBlock;
};

modes.cbc.prototype.decrypt = function(input, output, finish) {
  // not enough input to decrypt
  if(input.length() < this.blockSize && !(finish && input.length() > 0)) {
    return true;
  }

  // get next block
  for(var i = 0; i < this._ints; ++i) {
    this._inBlock[i] = input.getInt32();
  }

  // decrypt block
  this.cipher.decrypt(this._inBlock, this._outBlock);

  // write output, save previous ciphered block
  // CBC XOR's IV (or previous block) with ciphertext
  for(var i = 0; i < this._ints; ++i) {
    output.putInt32(this._prev[i] ^ this._outBlock[i]);
  }
  this._prev = this._inBlock.slice(0);
};

modes.cbc.prototype.pad = function(input, options) {
  // add PKCS#7 padding to block (each pad byte is the
  // value of the number of pad bytes)
  var padding = (input.length() === this.blockSize ?
    this.blockSize : (this.blockSize - input.length()));
  input.fillWithByte(padding, padding);
  return true;
};

modes.cbc.prototype.unpad = function(output, options) {
  // check for error: input data not a multiple of blockSize
  if(options.overflow > 0) {
    return false;
  }

  // nothing to unpad, e.g. the caller already read all output
  var len = output.length();
  if(len === 0) {
    return true;
  }

  // ensure padding byte count is valid
  var count = output.at(len - 1);
  if(count === 0 || count > this.blockSize || count > len) {
    return false;
  }

  // ensure all padding bytes match the padding count (RFC 5652 6.3)
  for(var i = 2; i <= count; ++i) {
    if(output.at(len - i) !== count) {
      return false;
    }
  }

  // trim off padding bytes
  output.truncate(count);
  return true;
};

/** Cipher feedback (CFB) **/

modes.cfb = function(options) {
  options = options || {};
  this.name = 'CFB';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = null;
  this._outBlock = new Array(this._ints);
  this._partialBlock = new Array(this._ints);
  this._partialOutput = forge.util.createBuffer();
  this._partialBytes = 0;
};

modes.cfb.prototype.start = function(options) {
  if(!('iv' in options)) {
    throw new Error('Invalid IV parameter.');
  }
  // use IV as first input
  this._iv = transformIV(options.iv, this.blockSize);
  this._inBlock = this._iv.slice(0);
  this._partialBytes = 0;
};

modes.cfb.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  var inputLength = input.length();
  if(inputLength === 0) {
    return true;
  }

  // encrypt block
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // handle full block
  if(this._partialBytes === 0 && inputLength >= this.blockSize) {
    // XOR input with output, write input as output
    for(var i = 0; i < this._ints; ++i) {
      this._inBlock[i] = input.getInt32() ^ this._outBlock[i];
      output.putInt32(this._inBlock[i]);
    }
    return;
  }

  // handle partial block
  var partialBytes = (this.blockSize - inputLength) % this.blockSize;
  if(partialBytes > 0) {
    partialBytes = this.blockSize - partialBytes;
  }

  // XOR input with output, write input as partial output
  this._partialOutput.clear();
  for(var i = 0; i < this._ints; ++i) {
    this._partialBlock[i] = input.getInt32() ^ this._outBlock[i];
    this._partialOutput.putInt32(this._partialBlock[i]);
  }

  if(partialBytes > 0) {
    // block still incomplete, restore input buffer
    input.read -= this.blockSize;
  } else {
    // block complete, update input block
    for(var i = 0; i < this._ints; ++i) {
      this._inBlock[i] = this._partialBlock[i];
    }
  }

  // skip any previous partial bytes
  if(this._partialBytes > 0) {
    this._partialOutput.getBytes(this._partialBytes);
  }

  if(partialBytes > 0 && !finish) {
    output.putBytes(this._partialOutput.getBytes(
      partialBytes - this._partialBytes));
    this._partialBytes = partialBytes;
    return true;
  }

  output.putBytes(this._partialOutput.getBytes(
    inputLength - this._partialBytes));
  this._partialBytes = 0;
};

modes.cfb.prototype.decrypt = function(input, output, finish) {
  // not enough input to decrypt
  var inputLength = input.length();
  if(inputLength === 0) {
    return true;
  }

  // encrypt block (CFB always uses encryption mode)
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // handle full block
  if(this._partialBytes === 0 && inputLength >= this.blockSize) {
    // XOR input with output, write input as output
    for(var i = 0; i < this._ints; ++i) {
      this._inBlock[i] = input.getInt32();
      output.putInt32(this._inBlock[i] ^ this._outBlock[i]);
    }
    return;
  }

  // handle partial block
  var partialBytes = (this.blockSize - inputLength) % this.blockSize;
  if(partialBytes > 0) {
    partialBytes = this.blockSize - partialBytes;
  }

  // XOR input with output, write input as partial output
  this._partialOutput.clear();
  for(var i = 0; i < this._ints; ++i) {
    this._partialBlock[i] = input.getInt32();
    this._partialOutput.putInt32(this._partialBlock[i] ^ this._outBlock[i]);
  }

  if(partialBytes > 0) {
    // block still incomplete, restore input buffer
    input.read -= this.blockSize;
  } else {
    // block complete, update input block
    for(var i = 0; i < this._ints; ++i) {
      this._inBlock[i] = this._partialBlock[i];
    }
  }

  // skip any previous partial bytes
  if(this._partialBytes > 0) {
    this._partialOutput.getBytes(this._partialBytes);
  }

  if(partialBytes > 0 && !finish) {
    output.putBytes(this._partialOutput.getBytes(
      partialBytes - this._partialBytes));
    this._partialBytes = partialBytes;
    return true;
  }

  output.putBytes(this._partialOutput.getBytes(
    inputLength - this._partialBytes));
  this._partialBytes = 0;
};

/** Output feedback (OFB) **/

modes.ofb = function(options) {
  options = options || {};
  this.name = 'OFB';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = null;
  this._outBlock = new Array(this._ints);
  this._partialOutput = forge.util.createBuffer();
  this._partialBytes = 0;
};

modes.ofb.prototype.start = function(options) {
  if(!('iv' in options)) {
    throw new Error('Invalid IV parameter.');
  }
  // use IV as first input
  this._iv = transformIV(options.iv, this.blockSize);
  this._inBlock = this._iv.slice(0);
  this._partialBytes = 0;
};

modes.ofb.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  var inputLength = input.length();
  if(input.length() === 0) {
    return true;
  }

  // encrypt block (OFB always uses encryption mode)
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // handle full block
  if(this._partialBytes === 0 && inputLength >= this.blockSize) {
    // XOR input with output and update next input
    for(var i = 0; i < this._ints; ++i) {
      output.putInt32(input.getInt32() ^ this._outBlock[i]);
      this._inBlock[i] = this._outBlock[i];
    }
    return;
  }

  // handle partial block
  var partialBytes = (this.blockSize - inputLength) % this.blockSize;
  if(partialBytes > 0) {
    partialBytes = this.blockSize - partialBytes;
  }

  // XOR input with output
  this._partialOutput.clear();
  for(var i = 0; i < this._ints; ++i) {
    this._partialOutput.putInt32(input.getInt32() ^ this._outBlock[i]);
  }

  if(partialBytes > 0) {
    // block still incomplete, restore input buffer
    input.read -= this.blockSize;
  } else {
    // block complete, update input block
    for(var i = 0; i < this._ints; ++i) {
      this._inBlock[i] = this._outBlock[i];
    }
  }

  // skip any previous partial bytes
  if(this._partialBytes > 0) {
    this._partialOutput.getBytes(this._partialBytes);
  }

  if(partialBytes > 0 && !finish) {
    output.putBytes(this._partialOutput.getBytes(
      partialBytes - this._partialBytes));
    this._partialBytes = partialBytes;
    return true;
  }

  output.putBytes(this._partialOutput.getBytes(
    inputLength - this._partialBytes));
  this._partialBytes = 0;
};

modes.ofb.prototype.decrypt = modes.ofb.prototype.encrypt;

/** Counter (CTR) **/

modes.ctr = function(options) {
  options = options || {};
  this.name = 'CTR';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = null;
  this._outBlock = new Array(this._ints);
  this._partialOutput = forge.util.createBuffer();
  this._partialBytes = 0;
};

modes.ctr.prototype.start = function(options) {
  if(!('iv' in options)) {
    throw new Error('Invalid IV parameter.');
  }
  // use IV as first input
  this._iv = transformIV(options.iv, this.blockSize);
  this._inBlock = this._iv.slice(0);
  this._partialBytes = 0;
};

modes.ctr.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  var inputLength = input.length();
  if(inputLength === 0) {
    return true;
  }

  // encrypt block (CTR always uses encryption mode)
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // handle full block
  if(this._partialBytes === 0 && inputLength >= this.blockSize) {
    // XOR input with output
    for(var i = 0; i < this._ints; ++i) {
      output.putInt32(input.getInt32() ^ this._outBlock[i]);
    }
  } else {
    // handle partial block
    var partialBytes = (this.blockSize - inputLength) % this.blockSize;
    if(partialBytes > 0) {
      partialBytes = this.blockSize - partialBytes;
    }

    // XOR input with output
    this._partialOutput.clear();
    for(var i = 0; i < this._ints; ++i) {
      this._partialOutput.putInt32(input.getInt32() ^ this._outBlock[i]);
    }

    if(partialBytes > 0) {
      // block still incomplete, restore input buffer
      input.read -= this.blockSize;
    }

    // skip any previous partial bytes
    if(this._partialBytes > 0) {
      this._partialOutput.getBytes(this._partialBytes);
    }

    if(partialBytes > 0 && !finish) {
      output.putBytes(this._partialOutput.getBytes(
        partialBytes - this._partialBytes));
      this._partialBytes = partialBytes;
      return true;
    }

    output.putBytes(this._partialOutput.getBytes(
      inputLength - this._partialBytes));
    this._partialBytes = 0;
  }

  // block complete, increment counter (input block)
  inc32(this._inBlock);
};

modes.ctr.prototype.decrypt = modes.ctr.prototype.encrypt;

/** Galois/Counter Mode (GCM) **/

modes.gcm = function(options) {
  options = options || {};
  this.name = 'GCM';
  this.cipher = options.cipher;
  this.blockSize = options.blockSize || 16;
  this._ints = this.blockSize / 4;
  this._inBlock = new Array(this._ints);
  this._outBlock = new Array(this._ints);
  this._partialOutput = forge.util.createBuffer();
  this._partialBytes = 0;

  // R is actually this value concatenated with 120 more zero bits, but
  // we only XOR against R so the other zeros have no effect -- we just
  // apply this value to the first integer in a block
  this._R = 0xE1000000;
};

modes.gcm.prototype.start = function(options) {
  if(!('iv' in options)) {
    throw new Error('Invalid IV parameter.');
  }
  // ensure IV is a byte buffer
  var iv = forge.util.createBuffer(options.iv);

  // no ciphered data processed yet
  this._cipherLength = 0;

  // default additional data is none
  var additionalData;
  if('additionalData' in options) {
    additionalData = forge.util.createBuffer(options.additionalData);
  } else {
    additionalData = forge.util.createBuffer();
  }

  // default tag length is 128 bits
  if(options.tagLength !== undefined && options.tagLength !== null) {
    this._tagLength = Number(options.tagLength);
  } else {
    this._tagLength = 128;
  }
  // NIST SP-800-38D 5.2.1.2
  if([128, 120, 112, 104, 96, 64, 32].indexOf(this._tagLength) === -1) {
    throw new Error('Invalid tag length.');
  }

  // if tag is given, ensure tag matches tag length
  this._tag = null;
  if(options.decrypt) {
    // save tag to check later
    this._tag = forge.util.createBuffer(options.tag).getBytes();
    if(this._tag.length !== (this._tagLength / 8)) {
      throw new Error('Authentication tag does not match tag length.');
    }
  }

  // create tmp storage for hash calculation
  this._hashBlock = new Array(this._ints);

  // no tag generated yet
  this.tag = null;

  // generate hash subkey
  // (apply block cipher to "zero" block)
  this._hashSubkey = new Array(this._ints);
  this.cipher.encrypt([0, 0, 0, 0], this._hashSubkey);

  // generate table M
  // use 4-bit tables (32 component decomposition of a 16 byte value)
  // 8-bit tables take more space and are known to have security
  // vulnerabilities (in native implementations)
  this.componentBits = 4;
  this._m = this.generateHashTable(this._hashSubkey, this.componentBits);

  // Note: support IV length different from 96 bits? (only supporting
  // 96 bits is recommended by NIST SP-800-38D)
  // generate J_0
  var ivLength = iv.length();
  if(ivLength === 12) {
    // 96-bit IV
    this._j0 = [iv.getInt32(), iv.getInt32(), iv.getInt32(), 1];
  } else {
    // IV is NOT 96-bits
    this._j0 = [0, 0, 0, 0];
    while(iv.length() > 0) {
      this._j0 = this.ghash(
        this._hashSubkey, this._j0,
        [iv.getInt32(), iv.getInt32(), iv.getInt32(), iv.getInt32()]);
    }
    this._j0 = this.ghash(
      this._hashSubkey, this._j0, [0, 0].concat(from64To32(ivLength * 8)));
  }

  // generate ICB (initial counter block)
  this._inBlock = this._j0.slice(0);
  inc32(this._inBlock);
  this._partialBytes = 0;

  // consume authentication data
  additionalData = forge.util.createBuffer(additionalData);
  // save additional data length as a BE 64-bit number
  this._aDataLength = from64To32(additionalData.length() * 8);
  // pad additional data to 128 bit (16 byte) block size
  var overflow = additionalData.length() % this.blockSize;
  if(overflow) {
    additionalData.fillWithByte(0, this.blockSize - overflow);
  }
  this._s = [0, 0, 0, 0];
  while(additionalData.length() > 0) {
    this._s = this.ghash(this._hashSubkey, this._s, [
      additionalData.getInt32(),
      additionalData.getInt32(),
      additionalData.getInt32(),
      additionalData.getInt32()
    ]);
  }
};

modes.gcm.prototype.encrypt = function(input, output, finish) {
  // not enough input to encrypt
  var inputLength = input.length();
  if(inputLength === 0) {
    return true;
  }

  // encrypt block
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // handle full block
  if(this._partialBytes === 0 && inputLength >= this.blockSize) {
    // XOR input with output
    for(var i = 0; i < this._ints; ++i) {
      output.putInt32(this._outBlock[i] ^= input.getInt32());
    }
    this._cipherLength += this.blockSize;
  } else {
    // handle partial block
    var partialBytes = (this.blockSize - inputLength) % this.blockSize;
    if(partialBytes > 0) {
      partialBytes = this.blockSize - partialBytes;
    }

    // XOR input with output
    this._partialOutput.clear();
    for(var i = 0; i < this._ints; ++i) {
      this._partialOutput.putInt32(input.getInt32() ^ this._outBlock[i]);
    }

    if(partialBytes <= 0 || finish) {
      // handle overflow prior to hashing
      if(finish) {
        // get block overflow
        var overflow = inputLength % this.blockSize;
        this._cipherLength += overflow;
        // truncate for hash function
        this._partialOutput.truncate(this.blockSize - overflow);
      } else {
        this._cipherLength += this.blockSize;
      }

      // get output block for hashing
      for(var i = 0; i < this._ints; ++i) {
        this._outBlock[i] = this._partialOutput.getInt32();
      }
      this._partialOutput.read -= this.blockSize;
    }

    // skip any previous partial bytes
    if(this._partialBytes > 0) {
      this._partialOutput.getBytes(this._partialBytes);
    }

    if(partialBytes > 0 && !finish) {
      // block still incomplete, restore input buffer, get partial output,
      // and return early
      input.read -= this.blockSize;
      output.putBytes(this._partialOutput.getBytes(
        partialBytes - this._partialBytes));
      this._partialBytes = partialBytes;
      return true;
    }

    output.putBytes(this._partialOutput.getBytes(
      inputLength - this._partialBytes));
    this._partialBytes = 0;
  }

  // update hash block S
  this._s = this.ghash(this._hashSubkey, this._s, this._outBlock);

  // increment counter (input block)
  inc32(this._inBlock);
};

modes.gcm.prototype.decrypt = function(input, output, finish) {
  // not enough input to decrypt
  var inputLength = input.length();
  if(inputLength < this.blockSize && !(finish && inputLength > 0)) {
    return true;
  }

  // encrypt block (GCM always uses encryption mode)
  this.cipher.encrypt(this._inBlock, this._outBlock);

  // increment counter (input block)
  inc32(this._inBlock);

  // update hash block S
  this._hashBlock[0] = input.getInt32();
  this._hashBlock[1] = input.getInt32();
  this._hashBlock[2] = input.getInt32();
  this._hashBlock[3] = input.getInt32();
  this._s = this.ghash(this._hashSubkey, this._s, this._hashBlock);

  // XOR hash input with output
  for(var i = 0; i < this._ints; ++i) {
    output.putInt32(this._outBlock[i] ^ this._hashBlock[i]);
  }

  // increment cipher data length
  if(inputLength < this.blockSize) {
    this._cipherLength += inputLength % this.blockSize;
  } else {
    this._cipherLength += this.blockSize;
  }
};

modes.gcm.prototype.afterFinish = function(output, options) {
  var rval = true;

  // handle overflow
  if(options.decrypt && options.overflow) {
    output.truncate(this.blockSize - options.overflow);
  }

  // handle authentication tag
  this.tag = forge.util.createBuffer();

  // concatenate additional data length with cipher length
  var lengths = this._aDataLength.concat(from64To32(this._cipherLength * 8));

  // include lengths in hash
  this._s = this.ghash(this._hashSubkey, this._s, lengths);

  // do GCTR(J_0, S)
  var tag = [];
  this.cipher.encrypt(this._j0, tag);
  for(var i = 0; i < this._ints; ++i) {
    this.tag.putInt32(this._s[i] ^ tag[i]);
  }

  // trim tag to length
  this.tag.truncate(this.tag.length() % (this._tagLength / 8));

  // check authentication tag
  if(options.decrypt && this.tag.bytes() !== this._tag) {
    rval = false;
  }

  return rval;
};

/**
 * See NIST SP-800-38D 6.3 (Algorithm 1). This function performs Galois
 * field multiplication. The field, GF(2^128), is defined by the polynomial:
 *
 * x^128 + x^7 + x^2 + x + 1
 *
 * Which is represented in little-endian binary form as: 11100001 (0xe1). When
 * the value of a coefficient is 1, a bit is set. The value R, is the
 * concatenation of this value and 120 zero bits, yielding a 128-bit value
 * which matches the block size.
 *
 * This function will multiply two elements (vectors of bytes), X and Y, in
 * the field GF(2^128). The result is initialized to zero. For each bit of
 * X (out of 128), x_i, if x_i is set, then the result is multiplied (XOR'd)
 * by the current value of Y. For each bit, the value of Y will be raised by
 * a power of x (multiplied by the polynomial x). This can be achieved by
 * shifting Y once to the right. If the current value of Y, prior to being
 * multiplied by x, has 0 as its LSB, then it is a 127th degree polynomial.
 * Otherwise, we must divide by R after shifting to find the remainder.
 *
 * @param x the first block to multiply by the second.
 * @param y the second block to multiply by the first.
 *
 * @return the block result of the multiplication.
 */
modes.gcm.prototype.multiply = function(x, y) {
  var z_i = [0, 0, 0, 0];
  var v_i = y.slice(0);

  // calculate Z_128 (block has 128 bits)
  for(var i = 0; i < 128; ++i) {
    // if x_i is 0, Z_{i+1} = Z_i (unchanged)
    // else Z_{i+1} = Z_i ^ V_i
    // get x_i by finding 32-bit int position, then left shift 1 by remainder
    var x_i = x[(i / 32) | 0] & (1 << (31 - i % 32));
    if(x_i) {
      z_i[0] ^= v_i[0];
      z_i[1] ^= v_i[1];
      z_i[2] ^= v_i[2];
      z_i[3] ^= v_i[3];
    }

    // if LSB(V_i) is 1, V_i = V_i >> 1
    // else V_i = (V_i >> 1) ^ R
    this.pow(v_i, v_i);
  }

  return z_i;
};

modes.gcm.prototype.pow = function(x, out) {
  // if LSB(x) is 1, x = x >>> 1
  // else x = (x >>> 1) ^ R
  var lsb = x[3] & 1;

  // always do x >>> 1:
  // starting with the rightmost integer, shift each integer to the right
  // one bit, pulling in the bit from the integer to the left as its top
  // most bit (do this for the last 3 integers)
  for(var i = 3; i > 0; --i) {
    out[i] = (x[i] >>> 1) | ((x[i - 1] & 1) << 31);
  }
  // shift the first integer normally
  out[0] = x[0] >>> 1;

  // if lsb was not set, then polynomial had a degree of 127 and doesn't
  // need to divided; otherwise, XOR with R to find the remainder; we only
  // need to XOR the first integer since R technically ends w/120 zero bits
  if(lsb) {
    out[0] ^= this._R;
  }
};

modes.gcm.prototype.tableMultiply = function(x) {
  // assumes 4-bit tables are used
  var z = [0, 0, 0, 0];
  for(var i = 0; i < 32; ++i) {
    var idx = (i / 8) | 0;
    var x_i = (x[idx] >>> ((7 - (i % 8)) * 4)) & 0xF;
    var ah = this._m[i][x_i];
    z[0] ^= ah[0];
    z[1] ^= ah[1];
    z[2] ^= ah[2];
    z[3] ^= ah[3];
  }
  return z;
};

/**
 * A continuing version of the GHASH algorithm that operates on a single
 * block. The hash block, last hash value (Ym) and the new block to hash
 * are given.
 *
 * @param h the hash block.
 * @param y the previous value for Ym, use [0, 0, 0, 0] for a new hash.
 * @param x the block to hash.
 *
 * @return the hashed value (Ym).
 */
modes.gcm.prototype.ghash = function(h, y, x) {
  y[0] ^= x[0];
  y[1] ^= x[1];
  y[2] ^= x[2];
  y[3] ^= x[3];
  return this.tableMultiply(y);
  //return this.multiply(y, h);
};

/**
 * Precomputes a table for multiplying against the hash subkey. This
 * mechanism provides a substantial speed increase over multiplication
 * performed without a table. The table-based multiplication this table is
 * for solves X * H by multiplying each component of X by H and then
 * composing the results together using XOR.
 *
 * This function can be used to generate tables with different bit sizes
 * for the components, however, this implementation assumes there are
 * 32 components of X (which is a 16 byte vector), therefore each component
 * takes 4-bits (so the table is constructed with bits=4).
 *
 * @param h the hash subkey.
 * @param bits the bit size for a component.
 */
modes.gcm.prototype.generateHashTable = function(h, bits) {
  // TODO: There are further optimizations that would use only the
  // first table M_0 (or some variant) along with a remainder table;
  // this can be explored in the future
  var multiplier = 8 / bits;
  var perInt = 4 * multiplier;
  var size = 16 * multiplier;
  var m = new Array(size);
  for(var i = 0; i < size; ++i) {
    var tmp = [0, 0, 0, 0];
    var idx = (i / perInt) | 0;
    var shft = ((perInt - 1 - (i % perInt)) * bits);
    tmp[idx] = (1 << (bits - 1)) << shft;
    m[i] = this.generateSubHashTable(this.multiply(tmp, h), bits);
  }
  return m;
};

/**
 * Generates a table for multiplying against the hash subkey for one
 * particular component (out of all possible component values).
 *
 * @param mid the pre-multiplied value for the middle key of the table.
 * @param bits the bit size for a component.
 */
modes.gcm.prototype.generateSubHashTable = function(mid, bits) {
  // compute the table quickly by minimizing the number of
  // POW operations -- they only need to be performed for powers of 2,
  // all other entries can be composed from those powers using XOR
  var size = 1 << bits;
  var half = size >>> 1;
  var m = new Array(size);
  m[half] = mid.slice(0);
  var i = half >>> 1;
  while(i > 0) {
    // raise m0[2 * i] and store in m0[i]
    this.pow(m[2 * i], m[i] = []);
    i >>= 1;
  }
  i = 2;
  while(i < half) {
    for(var j = 1; j < i; ++j) {
      var m_i = m[i];
      var m_j = m[j];
      m[i + j] = [
        m_i[0] ^ m_j[0],
        m_i[1] ^ m_j[1],
        m_i[2] ^ m_j[2],
        m_i[3] ^ m_j[3]
      ];
    }
    i *= 2;
  }
  m[0] = [0, 0, 0, 0];
  /* Note: We could avoid storing these by doing composition during multiply
  calculate top half using composition by speed is preferred. */
  for(i = half + 1; i < size; ++i) {
    var c = m[i ^ half];
    m[i] = [mid[0] ^ c[0], mid[1] ^ c[1], mid[2] ^ c[2], mid[3] ^ c[3]];
  }
  return m;
};

/** Utility functions */

function transformIV(iv, blockSize) {
  if(typeof iv === 'string') {
    // convert iv string into byte buffer
    iv = forge.util.createBuffer(iv);
  }

  if(forge.util.isArray(iv) && iv.length > 4) {
    // convert iv byte array into byte buffer
    var tmp = iv;
    iv = forge.util.createBuffer();
    for(var i = 0; i < tmp.length; ++i) {
      iv.putByte(tmp[i]);
    }
  }

  if(iv.length() < blockSize) {
    throw new Error(
      'Invalid IV length; got ' + iv.length() +
      ' bytes and expected ' + blockSize + ' bytes.');
  }

  if(!forge.util.isArray(iv)) {
    // convert iv byte buffer into 32-bit integer array
    var ints = [];
    var blocks = blockSize / 4;
    for(var i = 0; i < blocks; ++i) {
      ints.push(iv.getInt32());
    }
    iv = ints;
  }

  return iv;
}

function inc32(block) {
  // increment last 32 bits of block only
  block[block.length - 1] = (block[block.length - 1] + 1) & 0xFFFFFFFF;
}

function from64To32(num) {
  // convert 64-bit number to two BE Int32s
  return [(num / 0x100000000) | 0, num & 0xFFFFFFFF];
}

};
modules['./aes']=function(module,exports,require){
/**
 * Advanced Encryption Standard (AES) implementation.
 *
 * This implementation is based on the public domain library 'jscrypto' which
 * was written by:
 *
 * Emily Stark (estark@stanford.edu)
 * Mike Hamburg (mhamburg@stanford.edu)
 * Dan Boneh (dabo@cs.stanford.edu)
 *
 * Parts of this code are based on the OpenSSL implementation of AES:
 * http://www.openssl.org
 *
 * @author Dave Longley
 *
 * Copyright (c) 2010-2014 Digital Bazaar, Inc.
 */
var forge = require('./forge');
require('./cipher');
require('./cipherModes');
require('./util');

/* AES API */
module.exports = forge.aes = forge.aes || {};

/**
 * Deprecated. Instead, use:
 *
 * var cipher = forge.cipher.createCipher('AES-<mode>', key);
 * cipher.start({iv: iv});
 *
 * Creates an AES cipher object to encrypt data using the given symmetric key.
 * The output will be stored in the 'output' member of the returned cipher.
 *
 * The key and iv may be given as a string of bytes, an array of bytes,
 * a byte buffer, or an array of 32-bit words.
 *
 * @param key the symmetric key to use.
 * @param iv the initialization vector to use.
 * @param output the buffer to write to, null to create one.
 * @param mode the cipher mode to use (default: 'CBC').
 *
 * @return the cipher.
 */
forge.aes.startEncrypting = function(key, iv, output, mode) {
  var cipher = _createCipher({
    key: key,
    output: output,
    decrypt: false,
    mode: mode
  });
  cipher.start(iv);
  return cipher;
};

/**
 * Deprecated. Instead, use:
 *
 * var cipher = forge.cipher.createCipher('AES-<mode>', key);
 *
 * Creates an AES cipher object to encrypt data using the given symmetric key.
 *
 * The key may be given as a string of bytes, an array of bytes, a
 * byte buffer, or an array of 32-bit words.
 *
 * @param key the symmetric key to use.
 * @param mode the cipher mode to use (default: 'CBC').
 *
 * @return the cipher.
 */
forge.aes.createEncryptionCipher = function(key, mode) {
  return _createCipher({
    key: key,
    output: null,
    decrypt: false,
    mode: mode
  });
};

/**
 * Deprecated. Instead, use:
 *
 * var decipher = forge.cipher.createDecipher('AES-<mode>', key);
 * decipher.start({iv: iv});
 *
 * Creates an AES cipher object to decrypt data using the given symmetric key.
 * The output will be stored in the 'output' member of the returned cipher.
 *
 * The key and iv may be given as a string of bytes, an array of bytes,
 * a byte buffer, or an array of 32-bit words.
 *
 * @param key the symmetric key to use.
 * @param iv the initialization vector to use.
 * @param output the buffer to write to, null to create one.
 * @param mode the cipher mode to use (default: 'CBC').
 *
 * @return the cipher.
 */
forge.aes.startDecrypting = function(key, iv, output, mode) {
  var cipher = _createCipher({
    key: key,
    output: output,
    decrypt: true,
    mode: mode
  });
  cipher.start(iv);
  return cipher;
};

/**
 * Deprecated. Instead, use:
 *
 * var decipher = forge.cipher.createDecipher('AES-<mode>', key);
 *
 * Creates an AES cipher object to decrypt data using the given symmetric key.
 *
 * The key may be given as a string of bytes, an array of bytes, a
 * byte buffer, or an array of 32-bit words.
 *
 * @param key the symmetric key to use.
 * @param mode the cipher mode to use (default: 'CBC').
 *
 * @return the cipher.
 */
forge.aes.createDecryptionCipher = function(key, mode) {
  return _createCipher({
    key: key,
    output: null,
    decrypt: true,
    mode: mode
  });
};

/**
 * Creates a new AES cipher algorithm object.
 *
 * @param name the name of the algorithm.
 * @param mode the mode factory function.
 *
 * @return the AES algorithm object.
 */
forge.aes.Algorithm = function(name, mode) {
  if(!init) {
    initialize();
  }
  var self = this;
  self.name = name;
  self.mode = new mode({
    blockSize: 16,
    cipher: {
      encrypt: function(inBlock, outBlock) {
        return _updateBlock(self._w, inBlock, outBlock, false);
      },
      decrypt: function(inBlock, outBlock) {
        return _updateBlock(self._w, inBlock, outBlock, true);
      }
    }
  });
  self._init = false;
};

/**
 * Initializes this AES algorithm by expanding its key.
 *
 * @param options the options to use.
 *          key the key to use with this algorithm.
 *          decrypt true if the algorithm should be initialized for decryption,
 *            false for encryption.
 */
forge.aes.Algorithm.prototype.initialize = function(options) {
  if(this._init) {
    return;
  }

  var key = options.key;
  var tmp;

  /* Note: The key may be a string of bytes, an array of bytes, a byte
    buffer, or an array of 32-bit integers. If the key is in bytes, then
    it must be 16, 24, or 32 bytes in length. If it is in 32-bit
    integers, it must be 4, 6, or 8 integers long. */

  if(typeof key === 'string' &&
    (key.length === 16 || key.length === 24 || key.length === 32)) {
    // convert key string into byte buffer
    key = forge.util.createBuffer(key);
  } else if(forge.util.isArray(key) &&
    (key.length === 16 || key.length === 24 || key.length === 32)) {
    // convert key integer array into byte buffer
    tmp = key;
    key = forge.util.createBuffer();
    for(var i = 0; i < tmp.length; ++i) {
      key.putByte(tmp[i]);
    }
  }

  // convert key byte buffer into 32-bit integer array
  if(!forge.util.isArray(key)) {
    tmp = key;
    key = [];

    // key lengths of 16, 24, 32 bytes allowed
    var len = tmp.length();
    if(len === 16 || len === 24 || len === 32) {
      len = len >>> 2;
      for(var i = 0; i < len; ++i) {
        key.push(tmp.getInt32());
      }
    }
  }

  // key must be an array of 32-bit integers by now
  if(!forge.util.isArray(key) ||
    !(key.length === 4 || key.length === 6 || key.length === 8)) {
    throw new Error('Invalid key parameter.');
  }

  // encryption operation is always used for these modes
  var mode = this.mode.name;
  var encryptOp = (['CFB', 'OFB', 'CTR', 'GCM'].indexOf(mode) !== -1);

  // do key expansion
  this._w = _expandKey(key, options.decrypt && !encryptOp);
  this._init = true;
};

/**
 * Expands a key. Typically only used for testing.
 *
 * @param key the symmetric key to expand, as an array of 32-bit words.
 * @param decrypt true to expand for decryption, false for encryption.
 *
 * @return the expanded key.
 */
forge.aes._expandKey = function(key, decrypt) {
  if(!init) {
    initialize();
  }
  return _expandKey(key, decrypt);
};

/**
 * Updates a single block. Typically only used for testing.
 *
 * @param w the expanded key to use.
 * @param input an array of block-size 32-bit words.
 * @param output an array of block-size 32-bit words.
 * @param decrypt true to decrypt, false to encrypt.
 */
forge.aes._updateBlock = _updateBlock;

/** Register AES algorithms **/

registerAlgorithm('AES-ECB', forge.cipher.modes.ecb);
registerAlgorithm('AES-CBC', forge.cipher.modes.cbc);
registerAlgorithm('AES-CFB', forge.cipher.modes.cfb);
registerAlgorithm('AES-OFB', forge.cipher.modes.ofb);
registerAlgorithm('AES-CTR', forge.cipher.modes.ctr);
registerAlgorithm('AES-GCM', forge.cipher.modes.gcm);

function registerAlgorithm(name, mode) {
  var factory = function() {
    return new forge.aes.Algorithm(name, mode);
  };
  forge.cipher.registerAlgorithm(name, factory);
}

/** AES implementation **/

var init = false; // not yet initialized
var Nb = 4;       // number of words comprising the state (AES = 4)
var sbox;         // non-linear substitution table used in key expansion
var isbox;        // inversion of sbox
var rcon;         // round constant word array
var mix;          // mix-columns table
var imix;         // inverse mix-columns table

/**
 * Performs initialization, ie: precomputes tables to optimize for speed.
 *
 * One way to understand how AES works is to imagine that 'addition' and
 * 'multiplication' are interfaces that require certain mathematical
 * properties to hold true (ie: they are associative) but they might have
 * different implementations and produce different kinds of results ...
 * provided that their mathematical properties remain true. AES defines
 * its own methods of addition and multiplication but keeps some important
 * properties the same, ie: associativity and distributivity. The
 * explanation below tries to shed some light on how AES defines addition
 * and multiplication of bytes and 32-bit words in order to perform its
 * encryption and decryption algorithms.
 *
 * The basics:
 *
 * The AES algorithm views bytes as binary representations of polynomials
 * that have either 1 or 0 as the coefficients. It defines the addition
 * or subtraction of two bytes as the XOR operation. It also defines the
 * multiplication of two bytes as a finite field referred to as GF(2^8)
 * (Note: 'GF' means "Galois Field" which is a field that contains a finite
 * number of elements so GF(2^8) has 256 elements).
 *
 * This means that any two bytes can be represented as binary polynomials;
 * when they multiplied together and modularly reduced by an irreducible
 * polynomial of the 8th degree, the results are the field GF(2^8). The
 * specific irreducible polynomial that AES uses in hexadecimal is 0x11b.
 * This multiplication is associative with 0x01 as the identity:
 *
 * (b * 0x01 = GF(b, 0x01) = b).
 *
 * The operation GF(b, 0x02) can be performed at the byte level by left
 * shifting b once and then XOR'ing it (to perform the modular reduction)
 * with 0x11b if b is >= 128. Repeated application of the multiplication
 * of 0x02 can be used to implement the multiplication of any two bytes.
 *
 * For instance, multiplying 0x57 and 0x13, denoted as GF(0x57, 0x13), can
 * be performed by factoring 0x13 into 0x01, 0x02, and 0x10. Then these
 * factors can each be multiplied by 0x57 and then added together. To do
 * the multiplication, values for 0x57 multiplied by each of these 3 factors
 * can be precomputed and stored in a table. To add them, the values from
 * the table are XOR'd together.
 *
 * AES also defines addition and multiplication of words, that is 4-byte
 * numbers represented as polynomials of 3 degrees where the coefficients
 * are the values of the bytes.
 *
 * The word [a0, a1, a2, a3] is a polynomial a3x^3 + a2x^2 + a1x + a0.
 *
 * Addition is performed by XOR'ing like powers of x. Multiplication
 * is performed in two steps, the first is an algebraic expansion as
 * you would do normally (where addition is XOR). But the result is
 * a polynomial larger than 3 degrees and thus it cannot fit in a word. So
 * next the result is modularly reduced by an AES-specific polynomial of
 * degree 4 which will always produce a polynomial of less than 4 degrees
 * such that it will fit in a word. In AES, this polynomial is x^4 + 1.
 *
 * The modular product of two polynomials 'a' and 'b' is thus:
 *
 * d(x) = d3x^3 + d2x^2 + d1x + d0
 * with
 * d0 = GF(a0, b0) ^ GF(a3, b1) ^ GF(a2, b2) ^ GF(a1, b3)
 * d1 = GF(a1, b0) ^ GF(a0, b1) ^ GF(a3, b2) ^ GF(a2, b3)
 * d2 = GF(a2, b0) ^ GF(a1, b1) ^ GF(a0, b2) ^ GF(a3, b3)
 * d3 = GF(a3, b0) ^ GF(a2, b1) ^ GF(a1, b2) ^ GF(a0, b3)
 *
 * As a matrix:
 *
 * [d0] = [a0 a3 a2 a1][b0]
 * [d1]   [a1 a0 a3 a2][b1]
 * [d2]   [a2 a1 a0 a3][b2]
 * [d3]   [a3 a2 a1 a0][b3]
 *
 * Special polynomials defined by AES (0x02 == {02}):
 * a(x)    = {03}x^3 + {01}x^2 + {01}x + {02}
 * a^-1(x) = {0b}x^3 + {0d}x^2 + {09}x + {0e}.
 *
 * These polynomials are used in the MixColumns() and InverseMixColumns()
 * operations, respectively, to cause each element in the state to affect
 * the output (referred to as diffusing).
 *
 * RotWord() uses: a0 = a1 = a2 = {00} and a3 = {01}, which is the
 * polynomial x3.
 *
 * The ShiftRows() method modifies the last 3 rows in the state (where
 * the state is 4 words with 4 bytes per word) by shifting bytes cyclically.
 * The 1st byte in the second row is moved to the end of the row. The 1st
 * and 2nd bytes in the third row are moved to the end of the row. The 1st,
 * 2nd, and 3rd bytes are moved in the fourth row.
 *
 * More details on how AES arithmetic works:
 *
 * In the polynomial representation of binary numbers, XOR performs addition
 * and subtraction and multiplication in GF(2^8) denoted as GF(a, b)
 * corresponds with the multiplication of polynomials modulo an irreducible
 * polynomial of degree 8. In other words, for AES, GF(a, b) will multiply
 * polynomial 'a' with polynomial 'b' and then do a modular reduction by
 * an AES-specific irreducible polynomial of degree 8.
 *
 * A polynomial is irreducible if its only divisors are one and itself. For
 * the AES algorithm, this irreducible polynomial is:
 *
 * m(x) = x^8 + x^4 + x^3 + x + 1,
 *
 * or {01}{1b} in hexadecimal notation, where each coefficient is a bit:
 * 100011011 = 283 = 0x11b.
 *
 * For example, GF(0x57, 0x83) = 0xc1 because
 *
 * 0x57 = 87  = 01010111 = x^6 + x^4 + x^2 + x + 1
 * 0x85 = 131 = 10000101 = x^7 + x + 1
 *
 * (x^6 + x^4 + x^2 + x + 1) * (x^7 + x + 1)
 * =  x^13 + x^11 + x^9 + x^8 + x^7 +
 *    x^7 + x^5 + x^3 + x^2 + x +
 *    x^6 + x^4 + x^2 + x + 1
 * =  x^13 + x^11 + x^9 + x^8 + x^6 + x^5 + x^4 + x^3 + 1 = y
 *    y modulo (x^8 + x^4 + x^3 + x + 1)
 * =  x^7 + x^6 + 1.
 *
 * The modular reduction by m(x) guarantees the result will be a binary
 * polynomial of less than degree 8, so that it can fit in a byte.
 *
 * The operation to multiply a binary polynomial b with x (the polynomial
 * x in binary representation is 00000010) is:
 *
 * b_7x^8 + b_6x^7 + b_5x^6 + b_4x^5 + b_3x^4 + b_2x^3 + b_1x^2 + b_0x^1
 *
 * To get GF(b, x) we must reduce that by m(x). If b_7 is 0 (that is the
 * most significant bit is 0 in b) then the result is already reduced. If
 * it is 1, then we can reduce it by subtracting m(x) via an XOR.
 *
 * It follows that multiplication by x (00000010 or 0x02) can be implemented
 * by performing a left shift followed by a conditional bitwise XOR with
 * 0x1b. This operation on bytes is denoted by xtime(). Multiplication by
 * higher powers of x can be implemented by repeated application of xtime().
 *
 * By adding intermediate results, multiplication by any constant can be
 * implemented. For instance:
 *
 * GF(0x57, 0x13) = 0xfe because:
 *
 * xtime(b) = (b & 128) ? (b << 1 ^ 0x11b) : (b << 1)
 *
 * Note: We XOR with 0x11b instead of 0x1b because in javascript our
 * datatype for b can be larger than 1 byte, so a left shift will not
 * automatically eliminate bits that overflow a byte ... by XOR'ing the
 * overflow bit with 1 (the extra one from 0x11b) we zero it out.
 *
 * GF(0x57, 0x02) = xtime(0x57) = 0xae
 * GF(0x57, 0x04) = xtime(0xae) = 0x47
 * GF(0x57, 0x08) = xtime(0x47) = 0x8e
 * GF(0x57, 0x10) = xtime(0x8e) = 0x07
 *
 * GF(0x57, 0x13) = GF(0x57, (0x01 ^ 0x02 ^ 0x10))
 *
 * And by the distributive property (since XOR is addition and GF() is
 * multiplication):
 *
 * = GF(0x57, 0x01) ^ GF(0x57, 0x02) ^ GF(0x57, 0x10)
 * = 0x57 ^ 0xae ^ 0x07
 * = 0xfe.
 */
function initialize() {
  init = true;

  /* Populate the Rcon table. These are the values given by
    [x^(i-1),{00},{00},{00}] where x^(i-1) are powers of x (and x = 0x02)
    in the field of GF(2^8), where i starts at 1.

    rcon[0] = [0x00, 0x00, 0x00, 0x00]
    rcon[1] = [0x01, 0x00, 0x00, 0x00] 2^(1-1) = 2^0 = 1
    rcon[2] = [0x02, 0x00, 0x00, 0x00] 2^(2-1) = 2^1 = 2
    ...
    rcon[9]  = [0x1B, 0x00, 0x00, 0x00] 2^(9-1)  = 2^8 = 0x1B
    rcon[10] = [0x36, 0x00, 0x00, 0x00] 2^(10-1) = 2^9 = 0x36

    We only store the first byte because it is the only one used.
  */
  rcon = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36];

  // compute xtime table which maps i onto GF(i, 0x02)
  var xtime = new Array(256);
  for(var i = 0; i < 128; ++i) {
    xtime[i] = i << 1;
    xtime[i + 128] = (i + 128) << 1 ^ 0x11B;
  }

  // compute all other tables
  sbox = new Array(256);
  isbox = new Array(256);
  mix = new Array(4);
  imix = new Array(4);
  for(var i = 0; i < 4; ++i) {
    mix[i] = new Array(256);
    imix[i] = new Array(256);
  }
  var e = 0, ei = 0, e2, e4, e8, sx, sx2, me, ime;
  for(var i = 0; i < 256; ++i) {
    /* We need to generate the SubBytes() sbox and isbox tables so that
      we can perform byte substitutions. This requires us to traverse
      all of the elements in GF, find their multiplicative inverses,
      and apply to each the following affine transformation:

      bi' = bi ^ b(i + 4) mod 8 ^ b(i + 5) mod 8 ^ b(i + 6) mod 8 ^
            b(i + 7) mod 8 ^ ci
      for 0 <= i < 8, where bi is the ith bit of the byte, and ci is the
      ith bit of a byte c with the value {63} or {01100011}.

      It is possible to traverse every possible value in a Galois field
      using what is referred to as a 'generator'. There are many
      generators (128 out of 256): 3,5,6,9,11,82 to name a few. To fully
      traverse GF we iterate 255 times, multiplying by our generator
      each time.

      On each iteration we can determine the multiplicative inverse for
      the current element.

      Suppose there is an element in GF 'e'. For a given generator 'g',
      e = g^x. The multiplicative inverse of e is g^(255 - x). It turns
      out that if use the inverse of a generator as another generator
      it will produce all of the corresponding multiplicative inverses
      at the same time. For this reason, we choose 5 as our inverse
      generator because it only requires 2 multiplies and 1 add and its
      inverse, 82, requires relatively few operations as well.

      In order to apply the affine transformation, the multiplicative
      inverse 'ei' of 'e' can be repeatedly XOR'd (4 times) with a
      bit-cycling of 'ei'. To do this 'ei' is first stored in 's' and
      'x'. Then 's' is left shifted and the high bit of 's' is made the
      low bit. The resulting value is stored in 's'. Then 'x' is XOR'd
      with 's' and stored in 'x'. On each subsequent iteration the same
      operation is performed. When 4 iterations are complete, 'x' is
      XOR'd with 'c' (0x63) and the transformed value is stored in 'x'.
      For example:

      s = 01000001
      x = 01000001

      iteration 1: s = 10000010, x ^= s
      iteration 2: s = 00000101, x ^= s
      iteration 3: s = 00001010, x ^= s
      iteration 4: s = 00010100, x ^= s
      x ^= 0x63

      This can be done with a loop where s = (s << 1) | (s >> 7). However,
      it can also be done by using a single 16-bit (in this case 32-bit)
      number 'sx'. Since XOR is an associative operation, we can set 'sx'
      to 'ei' and then XOR it with 'sx' left-shifted 1,2,3, and 4 times.
      The most significant bits will flow into the high 8 bit positions
      and be correctly XOR'd with one another. All that remains will be
      to cycle the high 8 bits by XOR'ing them all with the lower 8 bits
      afterwards.

      At the same time we're populating sbox and isbox we can precompute
      the multiplication we'll need to do to do MixColumns() later.
    */

    // apply affine transformation
    sx = ei ^ (ei << 1) ^ (ei << 2) ^ (ei << 3) ^ (ei << 4);
    sx = (sx >> 8) ^ (sx & 255) ^ 0x63;

    // update tables
    sbox[e] = sx;
    isbox[sx] = e;

    /* Mixing columns is done using matrix multiplication. The columns
      that are to be mixed are each a single word in the current state.
      The state has Nb columns (4 columns). Therefore each column is a
      4 byte word. So to mix the columns in a single column 'c' where
      its rows are r0, r1, r2, and r3, we use the following matrix
      multiplication:

      [2 3 1 1]*[r0,c]=[r'0,c]
      [1 2 3 1] [r1,c] [r'1,c]
      [1 1 2 3] [r2,c] [r'2,c]
      [3 1 1 2] [r3,c] [r'3,c]

      r0, r1, r2, and r3 are each 1 byte of one of the words in the
      state (a column). To do matrix multiplication for each mixed
      column c' we multiply the corresponding row from the left matrix
      with the corresponding column from the right matrix. In total, we
      get 4 equations:

      r0,c' = 2*r0,c + 3*r1,c + 1*r2,c + 1*r3,c
      r1,c' = 1*r0,c + 2*r1,c + 3*r2,c + 1*r3,c
      r2,c' = 1*r0,c + 1*r1,c + 2*r2,c + 3*r3,c
      r3,c' = 3*r0,c + 1*r1,c + 1*r2,c + 2*r3,c

      As usual, the multiplication is as previously defined and the
      addition is XOR. In order to optimize mixing columns we can store
      the multiplication results in tables. If you think of the whole
      column as a word (it might help to visualize by mentally rotating
      the equations above by counterclockwise 90 degrees) then you can
      see that it would be useful to map the multiplications performed on
      each byte (r0, r1, r2, r3) onto a word as well. For instance, we
      could map 2*r0,1*r0,1*r0,3*r0 onto a word by storing 2*r0 in the
      highest 8 bits and 3*r0 in the lowest 8 bits (with the other two
      respectively in the middle). This means that a table can be
      constructed that uses r0 as an index to the word. We can do the
      same with r1, r2, and r3, creating a total of 4 tables.

      To construct a full c', we can just look up each byte of c in
      their respective tables and XOR the results together.

      Also, to build each table we only have to calculate the word
      for 2,1,1,3 for every byte ... which we can do on each iteration
      of this loop since we will iterate over every byte. After we have
      calculated 2,1,1,3 we can get the results for the other tables
      by cycling the byte at the end to the beginning. For instance
      we can take the result of table 2,1,1,3 and produce table 3,2,1,1
      by moving the right most byte to the left most position just like
      how you can imagine the 3 moved out of 2,1,1,3 and to the front
      to produce 3,2,1,1.

      There is another optimization in that the same multiples of
      the current element we need in order to advance our generator
      to the next iteration can be reused in performing the 2,1,1,3
      calculation. We also calculate the inverse mix column tables,
      with e,9,d,b being the inverse of 2,1,1,3.

      When we're done, and we need to actually mix columns, the first
      byte of each state word should be put through mix[0] (2,1,1,3),
      the second through mix[1] (3,2,1,1) and so forth. Then they should
      be XOR'd together to produce the fully mixed column.
    */

    // calculate mix and imix table values
    sx2 = xtime[sx];
    e2 = xtime[e];
    e4 = xtime[e2];
    e8 = xtime[e4];
    me =
      (sx2 << 24) ^  // 2
      (sx << 16) ^   // 1
      (sx << 8) ^    // 1
      (sx ^ sx2);    // 3
    ime =
      (e2 ^ e4 ^ e8) << 24 ^  // E (14)
      (e ^ e8) << 16 ^        // 9
      (e ^ e4 ^ e8) << 8 ^    // D (13)
      (e ^ e2 ^ e8);          // B (11)
    // produce each of the mix tables by rotating the 2,1,1,3 value
    for(var n = 0; n < 4; ++n) {
      mix[n][e] = me;
      imix[n][sx] = ime;
      // cycle the right most byte to the left most position
      // ie: 2,1,1,3 becomes 3,2,1,1
      me = me << 24 | me >>> 8;
      ime = ime << 24 | ime >>> 8;
    }

    // get next element and inverse
    if(e === 0) {
      // 1 is the inverse of 1
      e = ei = 1;
    } else {
      // e = 2e + 2*2*2*(10e)) = multiply e by 82 (chosen generator)
      // ei = ei + 2*2*ei = multiply ei by 5 (inverse generator)
      e = e2 ^ xtime[xtime[xtime[e2 ^ e8]]];
      ei ^= xtime[xtime[ei]];
    }
  }
}

/**
 * Generates a key schedule using the AES key expansion algorithm.
 *
 * The AES algorithm takes the Cipher Key, K, and performs a Key Expansion
 * routine to generate a key schedule. The Key Expansion generates a total
 * of Nb*(Nr + 1) words: the algorithm requires an initial set of Nb words,
 * and each of the Nr rounds requires Nb words of key data. The resulting
 * key schedule consists of a linear array of 4-byte words, denoted [wi ],
 * with i in the range 0 <= i < Nb(Nr + 1).
 *
 * KeyExpansion(byte key[4*Nk], word w[Nb*(Nr+1)], Nk)
 * AES-128 (Nb=4, Nk=4, Nr=10)
 * AES-192 (Nb=4, Nk=6, Nr=12)
 * AES-256 (Nb=4, Nk=8, Nr=14)
 * Note: Nr=Nk+6.
 *
 * Nb is the number of columns (32-bit words) comprising the State (or
 * number of bytes in a block). For AES, Nb=4.
 *
 * @param key the key to schedule (as an array of 32-bit words).
 * @param decrypt true to modify the key schedule to decrypt, false not to.
 *
 * @return the generated key schedule.
 */
function _expandKey(key, decrypt) {
  // copy the key's words to initialize the key schedule
  var w = key.slice(0);

  /* RotWord() will rotate a word, moving the first byte to the last
    byte's position (shifting the other bytes left).

    We will be getting the value of Rcon at i / Nk. 'i' will iterate
    from Nk to (Nb * Nr+1). Nk = 4 (4 byte key), Nb = 4 (4 words in
    a block), Nr = Nk + 6 (10). Therefore 'i' will iterate from
    4 to 44 (exclusive). Each time we iterate 4 times, i / Nk will
    increase by 1. We use a counter iNk to keep track of this.
   */

  // go through the rounds expanding the key
  var temp, iNk = 1;
  var Nk = w.length;
  var Nr1 = Nk + 6 + 1;
  var end = Nb * Nr1;
  for(var i = Nk; i < end; ++i) {
    temp = w[i - 1];
    if(i % Nk === 0) {
      // temp = SubWord(RotWord(temp)) ^ Rcon[i / Nk]
      temp =
        sbox[temp >>> 16 & 255] << 24 ^
        sbox[temp >>> 8 & 255] << 16 ^
        sbox[temp & 255] << 8 ^
        sbox[temp >>> 24] ^ (rcon[iNk] << 24);
      iNk++;
    } else if(Nk > 6 && (i % Nk === 4)) {
      // temp = SubWord(temp)
      temp =
        sbox[temp >>> 24] << 24 ^
        sbox[temp >>> 16 & 255] << 16 ^
        sbox[temp >>> 8 & 255] << 8 ^
        sbox[temp & 255];
    }
    w[i] = w[i - Nk] ^ temp;
  }

  /* When we are updating a cipher block we always use the code path for
     encryption whether we are decrypting or not (to shorten code and
     simplify the generation of look up tables). However, because there
     are differences in the decryption algorithm, other than just swapping
     in different look up tables, we must transform our key schedule to
     account for these changes:

     1. The decryption algorithm gets its key rounds in reverse order.
     2. The decryption algorithm adds the round key before mixing columns
       instead of afterwards.

     We don't need to modify our key schedule to handle the first case,
     we can just traverse the key schedule in reverse order when decrypting.

     The second case requires a little work.

     The tables we built for performing rounds will take an input and then
     perform SubBytes() and MixColumns() or, for the decrypt version,
     InvSubBytes() and InvMixColumns(). But the decrypt algorithm requires
     us to AddRoundKey() before InvMixColumns(). This means we'll need to
     apply some transformations to the round key to inverse-mix its columns
     so they'll be correct for moving AddRoundKey() to after the state has
     had its columns inverse-mixed.

     To inverse-mix the columns of the state when we're decrypting we use a
     lookup table that will apply InvSubBytes() and InvMixColumns() at the
     same time. However, the round key's bytes are not inverse-substituted
     in the decryption algorithm. To get around this problem, we can first
     substitute the bytes in the round key so that when we apply the
     transformation via the InvSubBytes()+InvMixColumns() table, it will
     undo our substitution leaving us with the original value that we
     want -- and then inverse-mix that value.

     This change will correctly alter our key schedule so that we can XOR
     each round key with our already transformed decryption state. This
     allows us to use the same code path as the encryption algorithm.

     We make one more change to the decryption key. Since the decryption
     algorithm runs in reverse from the encryption algorithm, we reverse
     the order of the round keys to avoid having to iterate over the key
     schedule backwards when running the encryption algorithm later in
     decryption mode. In addition to reversing the order of the round keys,
     we also swap each round key's 2nd and 4th rows. See the comments
     section where rounds are performed for more details about why this is
     done. These changes are done inline with the other substitution
     described above.
  */
  if(decrypt) {
    var tmp;
    var m0 = imix[0];
    var m1 = imix[1];
    var m2 = imix[2];
    var m3 = imix[3];
    var wnew = w.slice(0);
    end = w.length;
    for(var i = 0, wi = end - Nb; i < end; i += Nb, wi -= Nb) {
      // do not sub the first or last round key (round keys are Nb
      // words) as no column mixing is performed before they are added,
      // but do change the key order
      if(i === 0 || i === (end - Nb)) {
        wnew[i] = w[wi];
        wnew[i + 1] = w[wi + 3];
        wnew[i + 2] = w[wi + 2];
        wnew[i + 3] = w[wi + 1];
      } else {
        // substitute each round key byte because the inverse-mix
        // table will inverse-substitute it (effectively cancel the
        // substitution because round key bytes aren't sub'd in
        // decryption mode) and swap indexes 3 and 1
        for(var n = 0; n < Nb; ++n) {
          tmp = w[wi + n];
          wnew[i + (3&-n)] =
            m0[sbox[tmp >>> 24]] ^
            m1[sbox[tmp >>> 16 & 255]] ^
            m2[sbox[tmp >>> 8 & 255]] ^
            m3[sbox[tmp & 255]];
        }
      }
    }
    w = wnew;
  }

  return w;
}

/**
 * Updates a single block (16 bytes) using AES. The update will either
 * encrypt or decrypt the block.
 *
 * @param w the key schedule.
 * @param input the input block (an array of 32-bit words).
 * @param output the updated output block.
 * @param decrypt true to decrypt the block, false to encrypt it.
 */
function _updateBlock(w, input, output, decrypt) {
  /*
  Cipher(byte in[4*Nb], byte out[4*Nb], word w[Nb*(Nr+1)])
  begin
    byte state[4,Nb]
    state = in
    AddRoundKey(state, w[0, Nb-1])
    for round = 1 step 1 to Nr-1
      SubBytes(state)
      ShiftRows(state)
      MixColumns(state)
      AddRoundKey(state, w[round*Nb, (round+1)*Nb-1])
    end for
    SubBytes(state)
    ShiftRows(state)
    AddRoundKey(state, w[Nr*Nb, (Nr+1)*Nb-1])
    out = state
  end

  InvCipher(byte in[4*Nb], byte out[4*Nb], word w[Nb*(Nr+1)])
  begin
    byte state[4,Nb]
    state = in
    AddRoundKey(state, w[Nr*Nb, (Nr+1)*Nb-1])
    for round = Nr-1 step -1 downto 1
      InvShiftRows(state)
      InvSubBytes(state)
      AddRoundKey(state, w[round*Nb, (round+1)*Nb-1])
      InvMixColumns(state)
    end for
    InvShiftRows(state)
    InvSubBytes(state)
    AddRoundKey(state, w[0, Nb-1])
    out = state
  end
  */

  // Encrypt: AddRoundKey(state, w[0, Nb-1])
  // Decrypt: AddRoundKey(state, w[Nr*Nb, (Nr+1)*Nb-1])
  var Nr = w.length / 4 - 1;
  var m0, m1, m2, m3, sub;
  if(decrypt) {
    m0 = imix[0];
    m1 = imix[1];
    m2 = imix[2];
    m3 = imix[3];
    sub = isbox;
  } else {
    m0 = mix[0];
    m1 = mix[1];
    m2 = mix[2];
    m3 = mix[3];
    sub = sbox;
  }
  var a, b, c, d, a2, b2, c2;
  a = input[0] ^ w[0];
  b = input[decrypt ? 3 : 1] ^ w[1];
  c = input[2] ^ w[2];
  d = input[decrypt ? 1 : 3] ^ w[3];
  var i = 3;

  /* In order to share code we follow the encryption algorithm when both
    encrypting and decrypting. To account for the changes required in the
    decryption algorithm, we use different lookup tables when decrypting
    and use a modified key schedule to account for the difference in the
    order of transformations applied when performing rounds. We also get
    key rounds in reverse order (relative to encryption). */
  for(var round = 1; round < Nr; ++round) {
    /* As described above, we'll be using table lookups to perform the
      column mixing. Each column is stored as a word in the state (the
      array 'input' has one column as a word at each index). In order to
      mix a column, we perform these transformations on each row in c,
      which is 1 byte in each word. The new column for c0 is c'0:

               m0      m1      m2      m3
      r0,c'0 = 2*r0,c0 + 3*r1,c0 + 1*r2,c0 + 1*r3,c0
      r1,c'0 = 1*r0,c0 + 2*r1,c0 + 3*r2,c0 + 1*r3,c0
      r2,c'0 = 1*r0,c0 + 1*r1,c0 + 2*r2,c0 + 3*r3,c0
      r3,c'0 = 3*r0,c0 + 1*r1,c0 + 1*r2,c0 + 2*r3,c0

      So using mix tables where c0 is a word with r0 being its upper
      8 bits and r3 being its lower 8 bits:

      m0[c0 >> 24] will yield this word: [2*r0,1*r0,1*r0,3*r0]
      ...
      m3[c0 & 255] will yield this word: [1*r3,1*r3,3*r3,2*r3]

      Therefore to mix the columns in each word in the state we
      do the following (& 255 omitted for brevity):
      c'0,r0 = m0[c0 >> 24] ^ m1[c1 >> 16] ^ m2[c2 >> 8] ^ m3[c3]
      c'0,r1 = m0[c0 >> 24] ^ m1[c1 >> 16] ^ m2[c2 >> 8] ^ m3[c3]
      c'0,r2 = m0[c0 >> 24] ^ m1[c1 >> 16] ^ m2[c2 >> 8] ^ m3[c3]
      c'0,r3 = m0[c0 >> 24] ^ m1[c1 >> 16] ^ m2[c2 >> 8] ^ m3[c3]

      However, before mixing, the algorithm requires us to perform
      ShiftRows(). The ShiftRows() transformation cyclically shifts the
      last 3 rows of the state over different offsets. The first row
      (r = 0) is not shifted.

      s'_r,c = s_r,(c + shift(r, Nb) mod Nb
      for 0 < r < 4 and 0 <= c < Nb and
      shift(1, 4) = 1
      shift(2, 4) = 2
      shift(3, 4) = 3.

      This causes the first byte in r = 1 to be moved to the end of
      the row, the first 2 bytes in r = 2 to be moved to the end of
      the row, the first 3 bytes in r = 3 to be moved to the end of
      the row:

      r1: [c0 c1 c2 c3] => [c1 c2 c3 c0]
      r2: [c0 c1 c2 c3]    [c2 c3 c0 c1]
      r3: [c0 c1 c2 c3]    [c3 c0 c1 c2]

      We can make these substitutions inline with our column mixing to
      generate an updated set of equations to produce each word in the
      state (note the columns have changed positions):

      c0 c1 c2 c3 => c0 c1 c2 c3
      c0 c1 c2 c3    c1 c2 c3 c0  (cycled 1 byte)
      c0 c1 c2 c3    c2 c3 c0 c1  (cycled 2 bytes)
      c0 c1 c2 c3    c3 c0 c1 c2  (cycled 3 bytes)

      Therefore:

      c'0 = 2*r0,c0 + 3*r1,c1 + 1*r2,c2 + 1*r3,c3
      c'0 = 1*r0,c0 + 2*r1,c1 + 3*r2,c2 + 1*r3,c3
      c'0 = 1*r0,c0 + 1*r1,c1 + 2*r2,c2 + 3*r3,c3
      c'0 = 3*r0,c0 + 1*r1,c1 + 1*r2,c2 + 2*r3,c3

      c'1 = 2*r0,c1 + 3*r1,c2 + 1*r2,c3 + 1*r3,c0
      c'1 = 1*r0,c1 + 2*r1,c2 + 3*r2,c3 + 1*r3,c0
      c'1 = 1*r0,c1 + 1*r1,c2 + 2*r2,c3 + 3*r3,c0
      c'1 = 3*r0,c1 + 1*r1,c2 + 1*r2,c3 + 2*r3,c0

      ... and so forth for c'2 and c'3. The important distinction is
      that the columns are cycling, with c0 being used with the m0
      map when calculating c0, but c1 being used with the m0 map when
      calculating c1 ... and so forth.

      When performing the inverse we transform the mirror image and
      skip the bottom row, instead of the top one, and move upwards:

      c3 c2 c1 c0 => c0 c3 c2 c1  (cycled 3 bytes) *same as encryption
      c3 c2 c1 c0    c1 c0 c3 c2  (cycled 2 bytes)
      c3 c2 c1 c0    c2 c1 c0 c3  (cycled 1 byte)  *same as encryption
      c3 c2 c1 c0    c3 c2 c1 c0

      If you compare the resulting matrices for ShiftRows()+MixColumns()
      and for InvShiftRows()+InvMixColumns() the 2nd and 4th columns are
      different (in encrypt mode vs. decrypt mode). So in order to use
      the same code to handle both encryption and decryption, we will
      need to do some mapping.

      If in encryption mode we let a=c0, b=c1, c=c2, d=c3, and r<N> be
      a row number in the state, then the resulting matrix in encryption
      mode for applying the above transformations would be:

      r1: a b c d
      r2: b c d a
      r3: c d a b
      r4: d a b c

      If we did the same in decryption mode we would get:

      r1: a d c b
      r2: b a d c
      r3: c b a d
      r4: d c b a

      If instead we swap d and b (set b=c3 and d=c1), then we get:

      r1: a b c d
      r2: d a b c
      r3: c d a b
      r4: b c d a

      Now the 1st and 3rd rows are the same as the encryption matrix. All
      we need to do then to make the mapping exactly the same is to swap
      the 2nd and 4th rows when in decryption mode. To do this without
      having to do it on each iteration, we swapped the 2nd and 4th rows
      in the decryption key schedule. We also have to do the swap above
      when we first pull in the input and when we set the final output. */
    a2 =
      m0[a >>> 24] ^
      m1[b >>> 16 & 255] ^
      m2[c >>> 8 & 255] ^
      m3[d & 255] ^ w[++i];
    b2 =
      m0[b >>> 24] ^
      m1[c >>> 16 & 255] ^
      m2[d >>> 8 & 255] ^
      m3[a & 255] ^ w[++i];
    c2 =
      m0[c >>> 24] ^
      m1[d >>> 16 & 255] ^
      m2[a >>> 8 & 255] ^
      m3[b & 255] ^ w[++i];
    d =
      m0[d >>> 24] ^
      m1[a >>> 16 & 255] ^
      m2[b >>> 8 & 255] ^
      m3[c & 255] ^ w[++i];
    a = a2;
    b = b2;
    c = c2;
  }

  /*
    Encrypt:
    SubBytes(state)
    ShiftRows(state)
    AddRoundKey(state, w[Nr*Nb, (Nr+1)*Nb-1])

    Decrypt:
    InvShiftRows(state)
    InvSubBytes(state)
    AddRoundKey(state, w[0, Nb-1])
   */
  // Note: rows are shifted inline
  output[0] =
    (sub[a >>> 24] << 24) ^
    (sub[b >>> 16 & 255] << 16) ^
    (sub[c >>> 8 & 255] << 8) ^
    (sub[d & 255]) ^ w[++i];
  output[decrypt ? 3 : 1] =
    (sub[b >>> 24] << 24) ^
    (sub[c >>> 16 & 255] << 16) ^
    (sub[d >>> 8 & 255] << 8) ^
    (sub[a & 255]) ^ w[++i];
  output[2] =
    (sub[c >>> 24] << 24) ^
    (sub[d >>> 16 & 255] << 16) ^
    (sub[a >>> 8 & 255] << 8) ^
    (sub[b & 255]) ^ w[++i];
  output[decrypt ? 1 : 3] =
    (sub[d >>> 24] << 24) ^
    (sub[a >>> 16 & 255] << 16) ^
    (sub[b >>> 8 & 255] << 8) ^
    (sub[c & 255]) ^ w[++i];
}

/**
 * Deprecated. Instead, use:
 *
 * forge.cipher.createCipher('AES-<mode>', key);
 * forge.cipher.createDecipher('AES-<mode>', key);
 *
 * Creates a deprecated AES cipher object. This object's mode will default to
 * CBC (cipher-block-chaining).
 *
 * The key and iv may be given as a string of bytes, an array of bytes, a
 * byte buffer, or an array of 32-bit words.
 *
 * @param options the options to use.
 *          key the symmetric key to use.
 *          output the buffer to write to.
 *          decrypt true for decryption, false for encryption.
 *          mode the cipher mode to use (default: 'CBC').
 *
 * @return the cipher.
 */
function _createCipher(options) {
  options = options || {};
  var mode = (options.mode || 'CBC').toUpperCase();
  var algorithm = 'AES-' + mode;

  var cipher;
  if(options.decrypt) {
    cipher = forge.cipher.createDecipher(algorithm, options.key);
  } else {
    cipher = forge.cipher.createCipher(algorithm, options.key);
  }

  // backwards compatible start API
  var start = cipher.start;
  cipher.start = function(iv, options) {
    // backwards compatibility: support second arg as output buffer
    var output = null;
    if(options instanceof forge.util.ByteBuffer) {
      output = options;
      options = {};
    }
    options = options || {};
    options.output = output;
    options.iv = iv;
    start.call(cipher, options);
  };

  return cipher;
}

};
function load(id){if(cache[id])return cache[id].exports;if(!Object.hasOwn(modules,id))throw new Error('Unreviewed module '+id);const module={exports:{}};cache[id]=module;modules[id](module,module.exports,load);return module.exports;}
load('./aes');return load('./forge');
}

const ENCRYPTED_EXPORT_PROFILE=Object.freeze({schema:'closed-loop-encrypted-export/1',algorithm:'AES-256-GCM',kdf:'PBKDF2-HMAC-SHA-256',iterations:600000,keyBits:256,saltBytes:16,ivBytes:12,tagBytes:16,plaintextMediaType:'application/gzip'});
function containsCredentialSecret(value){
  if(!value||typeof value!=='object')return false;
  return Object.entries(value).some(([key,item])=>(['DISCLOSURE_CLASSIFICATION','disclosureClassification'].includes(key)&&item==='CREDENTIAL_SECRET')||containsCredentialSecret(item));
}
function encryptionCrypto(){if(!globalThis.crypto?.subtle||typeof globalThis.crypto?.getRandomValues!=='function')throw storageError('Password-protected backups require this browser’s secure cryptography support.','BACKUP_CRYPTO_UNAVAILABLE');return globalThis.crypto;}
const encryptionHex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
function encryptionBytes(value,length){if(typeof value!=='string'||!new RegExp(`^[a-f0-9]{${length*2}}$`).test(value))throw storageError('Encrypted backup metadata is invalid.','ENCRYPTED_PACKAGE_INVALID');return Uint8Array.from(value.match(/../g),part=>parseInt(part,16));}
async function backupKey(passphrase,salt,usage){
  if(typeof passphrase!=='string'||!passphrase.length)throw storageError('Enter the backup password to continue.','BACKUP_PASSPHRASE_REQUIRED');
  const api=encryptionCrypto(),encoded=new TextEncoder().encode(passphrase);
  try{
    const incremental=usage==='incremental',purpose=incremental?'deriveBits':'deriveKey';
    const material=await hash.readWithDeadline(api.subtle.importKey('raw',encoded,'PBKDF2',false,[purpose]),'Preparing backup protection');
    const parameters={name:'PBKDF2',salt,iterations:ENCRYPTED_EXPORT_PROFILE.iterations,hash:'SHA-256'};
    if(incremental)return new Uint8Array(await hash.readWithDeadline(api.subtle.deriveBits(parameters,material,256),'Deriving backup protection key'));
    return await hash.readWithDeadline(api.subtle.deriveKey(parameters,material,{name:'AES-GCM',length:256},false,[usage]),'Deriving backup protection key');
  }finally{encoded.fill(0);}
}

// AES-GCM /1 permits at most (2^39 - 256) plaintext bits per message.
// The native single-call fast path has a fixed app-owned buffer ceiling.
const PROTECTED_NATIVE_BUFFER_BYTES=8*1024*1024;
const MAX_GCM_MESSAGE_BYTES=2**36-32;
const PROTECTED_CIPHER_CHUNK_BYTES=48*1024; // multiples of both a GCM block and a base64 triple
function backupCipherBinary(bytes){
  let value='';
  for(let offset=0;offset<bytes.length;offset+=4096)value+=String.fromCharCode(...bytes.subarray(offset,offset+4096));
  return value;
}
function backupCipherBytes(binary){
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<bytes.length;index++)bytes[index]=binary.charCodeAt(index);
  return bytes;
}
function backupAuthenticationError(){
  return storageError('The backup password is incorrect or the encrypted file has changed. The existing project is unchanged.','BACKUP_AUTHENTICATION_FAILED');
}
function startIncrementalBackupCipher(key,iv,aad,tag){
  const provider=backupCipherProvider(),decrypt=tag!==undefined;
  const cipher=decrypt?provider.cipher.createDecipher('AES-GCM',backupCipherBinary(key)):provider.cipher.createCipher('AES-GCM',backupCipherBinary(key));
  cipher.start({iv:backupCipherBinary(iv),additionalData:backupCipherBinary(aad),tagLength:128,...(decrypt?{tag:backupCipherBinary(tag)}:{})});
  return {
    update(bytes){cipher.update(provider.util.createBuffer(backupCipherBinary(bytes)));return backupCipherBytes(cipher.output.getBytes());},
    finish(){
      if(!cipher.finish())throw backupAuthenticationError();
      return {tail:backupCipherBytes(cipher.output.getBytes()),tag:decrypt?undefined:backupCipherBytes(cipher.mode.tag.getBytes())};
    }
  };
}
async function incrementalBackupEncryption(blob,passphrase,salt,iv,aad,progress){
  const key=await backupKey(passphrase,salt,'incremental'),output=createBlobAccumulator();
  try{
    const cipher=startIncrementalBackupCipher(key,iv,aad);
    // Nonfinal windows are aligned to AES blocks and base64 triples.
    for(let offset=0;offset<blob.size;offset+=PROTECTED_CIPHER_CHUNK_BYTES){
      const input=new Uint8Array(await hash.readWithDeadline(blob.slice(offset,offset+PROTECTED_CIPHER_CHUNK_BYTES).arrayBuffer(),'Reading backup bytes'));
      let ciphertext;
      try{ciphertext=cipher.update(input);}finally{input.fill(0);}
      if(offset+PROTECTED_CIPHER_CHUNK_BYTES>=blob.size){
        const final=cipher.finish(),last=new Uint8Array(ciphertext.length+final.tail.length);
        last.set(ciphertext);last.set(final.tail,ciphertext.length);
        output.push(new Blob([bytesToBase64(last)]));progress?.();
        return {encoded:output.toBlob('text/plain'),tag:final.tag};
      }
      if(ciphertext.length!==PROTECTED_CIPHER_CHUNK_BYTES)throw storageError('Backup protection returned an incomplete window.','ENCRYPTED_PACKAGE_INVALID');
      output.push(new Blob([bytesToBase64(ciphertext)]));progress?.();
    }
    const final=cipher.finish();
    return {encoded:output.toBlob('text/plain'),tag:final.tag};
  }finally{key.fill(0);}
}
async function nativeBackupEncryption(blob,passphrase,salt,iv,aad,progress){
  const key=await backupKey(passphrase,salt,'encrypt'),bytes=new Uint8Array(await hash.readWithDeadline(blob.arrayBuffer(),'Reading backup bytes'));
  let result;
  try{result=new Uint8Array(await hash.readWithDeadline(encryptionCrypto().subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,bytes),'Protecting backup bytes'));}finally{bytes.fill(0);}
  const output=createBlobAccumulator();
  for(let offset=0;offset<blob.size;offset+=PROTECTED_CIPHER_CHUNK_BYTES){
    output.push(new Blob([bytesToBase64(result.subarray(offset,Math.min(offset+PROTECTED_CIPHER_CHUNK_BYTES,blob.size)))]));progress?.();
  }
  return {encoded:output.toBlob('text/plain'),tag:result.slice(blob.size)};
}

const EXPORT_NONCE_PREFIX='encryptedExportNonce:',EXPORT_TICKET_PREFIX='encryptedExportTicket:',EXPORT_TICKET_COUNT=3;
function randomExportNonce(){
  const api=encryptionCrypto();
  return {salt:api.getRandomValues(new Uint8Array(16)),iv:api.getRandomValues(new Uint8Array(12))};
}
function exportTicketKeys(store){
  return request(store.getAllKeys(IDBKeyRange.bound(EXPORT_TICKET_PREFIX,'encryptedExportTicket;',false,true),EXPORT_TICKET_COUNT));
}
async function writeExportNonce(store,nonce,ticket=false){
  const salt=encryptionHex(nonce.salt),iv=encryptionHex(nonce.iv),suffix=salt+':'+iv;
  const key=EXPORT_NONCE_PREFIX+suffix,ticketKey=EXPORT_TICKET_PREFIX+suffix;
  if(await request(store.get(key)))throw storageError('Secure backup randomness was repeated. Retry with a working cryptography provider.','BACKUP_NONCE_REUSE');
  const value={profile:ENCRYPTED_EXPORT_PROFILE.schema,createdAt:now()};
  if(ticket)value.ticketKey=ticketKey;
  store.put({key,value});
  if(ticket)store.put({key:ticketKey,value:{profile:value.profile,salt,iv}});
}
// Prepay the permanent reservation while the origin is writable. A failed
// replenishment leaves both the existing tickets and an ordinary export usable.
async function replenishExportTickets(){
  let tx;
  try{
    tx=await openTransaction(META,'readwrite');
    const store=tx.objectStore(META),tickets=await exportTicketKeys(store);
    for(let count=tickets.length;count<EXPORT_TICKET_COUNT;count++)await writeExportNonce(store,randomExportNonce(),true);
    await complete(tx);
  }catch{try{tx?.abort();}catch{}}
}
async function consumeExportTicket(quotaError){
  const tx=await openTransaction(META,'readwrite'),store=tx.objectStore(META);
  try{
    const [ticketKey]=await exportTicketKeys(store);
    if(!ticketKey)throw quotaError;
    const ticket=await request(store.get(ticketKey)),value=ticket?.value;
    if(ticket?.key!==ticketKey||value?.profile!==ENCRYPTED_EXPORT_PROFILE.schema||
        typeof value.salt!=='string'||!/^[a-f0-9]{32}$/.test(value.salt)||
        typeof value.iv!=='string'||!/^[a-f0-9]{24}$/.test(value.iv)||
        ticketKey!==EXPORT_TICKET_PREFIX+value.salt+':'+value.iv)throw invalidExportTicket();
    const markerKey=EXPORT_NONCE_PREFIX+value.salt+':'+value.iv,marker=await request(store.get(markerKey));
    if(marker?.key!==markerKey||marker.value?.ticketKey!==ticketKey||marker.value?.profile!==value.profile)throw invalidExportTicket();
    fault('during-backup-protection');
    store.delete(ticketKey);await complete(tx);
    return {salt:encryptionBytes(value.salt,16),iv:encryptionBytes(value.iv,12)};
  }catch(error){try{tx.abort();}catch{}throw error;}
}
function invalidExportTicket(){return storageError('The stored backup protection reservation could not be verified.','BACKUP_NONCE_RESERVATION_INVALID');}
async function reserveExportNonce(){
  const nonce=randomExportNonce();
  let tx;
  try{
    tx=await openTransaction(META,'readwrite');
    fault('during-backup-protection');
    await writeExportNonce(tx.objectStore(META),nonce);
    await complete(tx);
  }catch(error){
    try{tx?.abort();}catch{}
    if(!isStoreFullError(error))throw error;
    return consumeExportTicket(error);
  }
  await replenishExportTickets();
  return nonce;
}
async function encryptedPackage(blob,manifestSha256,passphrase,reportBackupProgress=null){
  if(blob.size>MAX_GCM_MESSAGE_BYTES)throw storageError('The compressed backup exceeds the AES-GCM /1 message size.','ENCRYPTED_PACKAGE_INVALID');
  if(typeof passphrase!=='string'||!passphrase.length)throw storageError('Enter the backup password to continue.','BACKUP_PASSPHRASE_REQUIRED');
  const aad=encryptionBytes(manifestSha256,32),{salt,iv}=await reserveExportNonce();
  const encrypt=blob.size>PROTECTED_NATIVE_BUFFER_BYTES?incrementalBackupEncryption:nativeBackupEncryption;
  const {encoded,tag}=await encrypt(blob,passphrase,salt,iv,aad,reportBackupProgress);
  const metadata={...ENCRYPTED_EXPORT_PROFILE,salt:encryptionHex(salt),iv:encryptionHex(iv),manifestSha256,ciphertextLength:blob.size,authenticationTag:encryptionHex(tag)};
  return new Blob([JSON.stringify(metadata).slice(0,-1),',"ciphertext":"',encoded,'"}'],{type:'application/vnd.closed-loop.encrypted+json'});
}
async function isEncryptedPackage(blob){return /^\s*\{\s*"schema"\s*:\s*"closed-loop-encrypted-export\/1"/.test(await hash.readWithDeadline(blob.slice(0,160).text(),'Reading backup header'));}
function validEncryptedBase64(value){
  if(typeof value!=='string'||value.length%4!==0)return false;
  const padding=value.endsWith('==')?2:value.endsWith('=')?1:0,end=value.length-padding;
  for(let i=0;i<end;i++){const code=value.charCodeAt(i);if(!(code>=65&&code<=90||code>=97&&code<=122||code>=48&&code<=57||code===43||code===47))return false;}
  return true;
}
async function decryptPackage(blob,passphrase,reportBackupProgress=null){
  const invalid=()=>storageError('The encrypted backup is incomplete or invalid.','ENCRYPTED_PACKAGE_INVALID');
  // Every /1 file we write has a small ASCII metadata prefix followed by
  // its unescaped base64 member. Slice those original immutable bytes in
  // place. Other JSON spellings still use the full streaming parser.
  const field=',"ciphertext":"',prefix=await hash.readWithDeadline(blob.slice(0,1024).text(),'Reading protected backup metadata');
  const fieldStart=prefix.indexOf(field),dataStart=fieldStart+field.length;
  let container,ciphertext;
  if(fieldStart>0&&/^[ -~]+$/.test(prefix.slice(0,dataStart))){
    try{container=JSON.parse(prefix.slice(0,fieldStart)+',"ciphertext":""}');}catch{}
    if(Number.isSafeInteger(container?.ciphertextLength)&&container.ciphertextLength>=0
      &&dataStart+4*Math.ceil(container.ciphertextLength/3)+2===blob.size
      &&await hash.readWithDeadline(blob.slice(-2).text(),'Reading protected backup boundary')==='"}'){
      ciphertext=blob.slice(dataStart,-2);
    }
  }
  if(!ciphertext){
    try{
      const parsed=await readPackageJson(blob,{compressed:false,spoolArtifacts:false,spoolCiphertext:true,reportBackupProgress});
      container=parsed.payload;ciphertext=parsed.fileContents.get(container)?.blob;
    }catch(error){if(error?.code==='IO_READ_TIMEOUT')throw error;throw invalid();}
  }
  const expected=[...Object.keys(ENCRYPTED_EXPORT_PROFILE),'salt','iv','manifestSha256','ciphertextLength','authenticationTag','ciphertext'];
  if(!container||typeof container!=='object'||Object.keys(container).length!==expected.length||Object.keys(container).some(key=>!expected.includes(key))||Object.entries(ENCRYPTED_EXPORT_PROFILE).some(([key,value])=>container[key]!==value))throw invalid();
  const salt=encryptionBytes(container.salt,16),iv=encryptionBytes(container.iv,12),tag=encryptionBytes(container.authenticationTag,16),aad=encryptionBytes(container.manifestSha256,32);
  const length=container.ciphertextLength;
  if(!ciphertext||!Number.isSafeInteger(length)||length<0||ciphertext.size!==4*Math.ceil(length/3))throw invalid();
  if(length>MAX_GCM_MESSAGE_BYTES)throw invalid();
  async function* decodedCiphertext(){
    let written=0;
    for(let offset=0;offset<ciphertext.size;offset+=65536){
      const text=await hash.readWithDeadline(ciphertext.slice(offset,offset+65536).text(),'Reading protected backup bytes');
      if(!validEncryptedBase64(text)||offset+text.length<ciphertext.size&&text.endsWith('='))throw invalid();
      const bytes=base64ToBytes(text);
      if(written+bytes.length>length)throw invalid();
      written+=bytes.length;yield bytes;reportBackupProgress?.();
    }
    if(written!==length)throw invalid();
  }
  if(length>PROTECTED_NATIVE_BUFFER_BYTES){
    // Authenticate a private immutable Blob before retaining any plaintext.
    // A second pass over that same Blob writes only authenticated bytes, and
    // verifies the tag again before returning the completed package.
    const key=await backupKey(passphrase,salt,'incremental'),output=createBlobAccumulator();
    try{
      for(const retain of [false,true]){
        const cipher=startIncrementalBackupCipher(key,iv,aad,tag);
        for await(const bytes of decodedCiphertext()){
          const plain=cipher.update(bytes);
          try{if(retain)output.push(new Blob([plain]));}finally{plain.fill(0);}
        }
        const {tail}=cipher.finish();
        try{if(retain)output.push(new Blob([tail]));}finally{tail.fill(0);}
      }
      return {blob:output.toBlob('application/gzip'),manifestSha256:container.manifestSha256};
    }finally{key.fill(0);}
  }
  let combined=new Uint8Array(length+tag.length);
  let written=0;
  for await(const bytes of decodedCiphertext()){combined.set(bytes,written);written+=bytes.length;}
  combined.set(tag,written);
  const key=await backupKey(passphrase,salt,'decrypt');let plaintext;
  try{
    const decrypting=encryptionCrypto().subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,combined);
    combined=null;
    plaintext=await hash.readWithDeadline(decrypting,'Verifying protected backup');
  }catch(error){if(error?.code==='IO_READ_TIMEOUT')throw error;throw backupAuthenticationError();}
  try{return {blob:new Blob([plaintext],{type:'application/gzip'}),manifestSha256:container.manifestSha256};}
  finally{new Uint8Array(plaintext).fill(0);}
}
// A write the browser refused because it has no room left to save: the
// DOMException name (or the older Firefox name), its legacy code 22 as the
// storage worker carries it, or that transport's message when the browser
// gave no text of its own. Only the error itself is read, never its cause.
function isStoreFullError(error){return Boolean(error)&&typeof error==='object'&&(error.name==='QuotaExceededError'||error.name==='NS_ERROR_DOM_QUOTA_REACHED'||error.code===22||/^QuotaExceededError\b/.test(String(error.message||'')));}
// Exported files handed over although the browser refused their receipt.
const unrecordedExports=new WeakSet();
async function exportPackage(jobId,{passphrase=null,historyRecovery=false,operationId=null,requireReceipt=false,[COLD_HISTORY_VERIFICATION]:coldHistory=false,[BACKUP_PROGRESS]:reportBackupProgress=null}={}){
  // Export runs in the store worker, which owns the History root proofs; the
  // page realm never holds them. Its queue orders export with this tab's writes.
  if(useStoreWorker()&&requireReceipt)return requestStoreWorker('EXPORT_PACKAGE',[jobId,{passphrase,historyRecovery,requireReceipt:true}]);
  if(useStoreWorker())return requestStoreWorker('EXPORT_PACKAGE',[jobId,{passphrase,historyRecovery}]);
  // Tier 1: a retained entry this worker proved skips its decode only after
  // its bytes, parts, descriptor, primitives, natives and validators re-bind.
  const proofs=!historyRecovery&&!coldHistory?historyProofOperation():null;
  const captured=await readExportSnapshot(jobId),{project,artifacts}=captured,recovery=captured.recovery?{...captured.recovery}:null,artifactEntries=[],fileContents=new WeakMap();assertPackageArtifactCustody(project,artifacts);
  let requiresEncryption=historyRecovery||containsCredentialSecret(project)||artifacts.some(containsCredentialSecret)||Boolean(recovery?.activeViewOverride)&&containsCredentialSecret(recovery.activeViewOverride);
  const compatibilityObservations=[];
  // As in import, a root that a view reference names is kept once its own
  // entry has been verified, so that reference does not decode it again.
  const classifiedProjectParts=new Map(),verifiedHistoryRoots=new Map((recovery?.entries||[]).filter(entry=>entry?.projectReference).map(entry=>[entry.projectReference.checkpointId,null])),verifiedHistoryParts=decodedHistoryPartCache();let previousHistoryRootId=null;
  if(recovery&&recovery.activeProjectSha256!==project.projectSha256)throw storageError('Project changed while assembling its backup. Retry from the current version.','STALE_PROJECT_REVISION');
  async function member(a){
    const actualSize=a.blob.size,actualSha256=await hash.sha256Bytes(a.blob,{onProgress:reportBackupProgress});
    if(actualSize!==Number(a.byteSize)||actualSha256!==String(a.sha256))throw storageError(`Stored file ${a.filename} failed export-time byte verification.`,'ARTIFACT_INTEGRITY_MISMATCH');
    const {blob,...metadata}=a,entry={...metadata,base64:''};artifactEntries.push(entry);fileContents.set(entry,{property:'base64',encoding:'base64',blob});
  }
  for(const a of artifacts)await member(a);
  await verifyOriginalSourceBindings(project,artifacts);
  if(recovery){
    validateRecoveryManifest(recovery);await verifyHistorySourceArchives(recovery);requiresEncryption=requiresEncryption||containsCredentialSecret(recovery.sourceArchives);
    const exportedEntries=[],entriesById=new Map(recovery.entries.map(entry=>[entry.id,entry]));
    for(const entry of recovery.entries){const saved=await metaGet(snapshotKey(jobId,entry.id));if(!saved?.blob||saved.sha256!==entry.sha256)throw storageError('A promised checkpoint is missing. Backup export did not complete.','HISTORY_VERSION_UNAVAILABLE');const bytePrimitive=proofs?checkpointBytePrimitives(saved.blob):null;await member({artifactId:'RECOVERY-SNAPSHOT-'+entry.id,jobId,filename:entry.id+'.checkpoint.gz',mediaType:'application/gzip',archiveKind:'RECOVERY_SNAPSHOT',checkpointId:entry.id,byteSize:entry.byteSize,sha256:entry.sha256,blob:saved.blob});
      const proven=proofs?await provenExportEntry(jobId,entry,saved,verifiedHistoryRoots,bytePrimitive,proofs,verifiedHistoryParts):null;
      const {payload:checkpoint}=proven||await readPackageJson(saved.blob,{spoolArtifacts:false});if(checkpoint.schema!==HISTORY_SCHEMA||checkpoint.id!==entry.id||checkpoint.jobId!==String(jobId)||checkpoint.projectSha256!==entry.projectSha256)throw storageError('A saved checkpoint does not match its recorded identity.','HISTORY_VERSION_MISMATCH');// A matching snapshot transport hash does not prove its declared work
      // preimage. Verify the complete immutable body before calling this a
      // successful backup; retain at most one expanded root between groups.
      const rootId=entry.projectReference?.checkpointId||entry.id;
      if(previousHistoryRootId&&previousHistoryRootId!==rootId){const previous=verifiedHistoryRoots.get(previousHistoryRootId);if(previous){delete previous.project;delete previous.proven;}}
      previousHistoryRootId=rootId;
      if(historyRecovery){const facts=await inspectRetainedCheckpoint(jobId,entry.id,recovery);if(!facts.integrityValid)compatibilityObservations.push(checkpointCompatibilityObservation(facts));}
      // Every check readCheckpointBody makes holds on the proven facts; a
      // referenced root is kept as proven for the view references that follow.
      else if(proven){if(!entry.projectReference&&verifiedHistoryRoots.has(entry.id))verifiedHistoryRoots.set(entry.id,{snapshotSha256:entry.sha256,proven:true,projectSha256:proven.verifiedProjectSha256,workSha256:proven.verifiedWorkSha256});}
      else{
      await readCheckpointBody(jobId,{...entry,blob:saved.blob},async id=>{const expected=entriesById.get(id),stored=await metaGet(snapshotKey(jobId,id));return expected&&stored?.blob?{...expected,blob:stored.blob}:null;},verifiedHistoryRoots,false,sha=>metaGet(historyFileKey(jobId,sha)),verifiedHistoryParts);
      }
      // A proof carries the credential classification of these same bytes.
      if(proven)requiresEncryption=requiresEncryption||proven.credential;
      else requiresEncryption=requiresEncryption||containsCredentialSecret(checkpoint);
      // The backup keeps the legacy inline shape: a state-form entry is exported
      // as its immutable record descriptor once that record matches it exactly
      // and its parts are retained files. Legacy entries are exported unchanged.
      const record=(({blob,...descriptor})=>descriptor)(saved),exported=Object.hasOwn(entry,'projectPartsSha256')?record:entry;
      if(exported!==entry){if(!historyDescriptorMatches(record,entry))throw storageError('Saved project content references differ from their retained manifest.','HISTORY_VERSION_MISMATCH');assertHistoryPartsRetained(recovery,record.projectParts);assertHistoryVersionProjectBytes(record);}
      exportedEntries.push(exported);reportBackupProgress?.();
      if(!equivalent(checkpoint.projectParts||null,exported.projectParts||null))throw storageError('Saved project content references differ from their retained manifest.','HISTORY_VERSION_MISMATCH');
      // Every value part and every segment is classified, exported as a
      // RECOVERY_BYTES member and credential-scanned once below.
      for(const part of checkpoint.projectParts?historyPartFiles(checkpoint.projectParts):[]){const prior=classifiedProjectParts.get(part.sha256);if(prior!==undefined&&prior!==part.byteSize)throw storageError('Saved project content sizes conflict.','HISTORY_VERSION_MISMATCH');classifiedProjectParts.set(part.sha256,part.byteSize);}
    }
    for(const [sha256,info] of Object.entries(recovery.files)){const file=await metaGet(historyFileKey(jobId,sha256));if(!file?.blob)throw storageError('A retained file is missing. Backup export did not complete.','HISTORY_FILE_INTEGRITY_FAILED');await member({artifactId:'RECOVERY-BYTES-'+sha256,jobId,filename:sha256+'.bin',mediaType:'application/octet-stream',archiveKind:'RECOVERY_BYTES',byteSize:info.byteSize,sha256,blob:file.blob});
      if(classifiedProjectParts.has(sha256)){
        if(classifiedProjectParts.get(sha256)!==file.blob.size)throw storageError('Saved project content size differs from its retained reference.','HISTORY_VERSION_MISMATCH');
        // The encoder creates disjoint canonical JSON values without nested
        // references. Inspect their verified typed values as well as the inline
        // checkpoint; JSON-looking authored strings remain opaque strings.
        const {payload:value}=await readPackageJson(file.blob,{compressed:false,spoolArtifacts:false});requiresEncryption=requiresEncryption||containsCredentialSecret(value);classifiedProjectParts.delete(sha256);
      }
    }
    if(classifiedProjectParts.size)throw storageError('Referenced saved project contents are missing. Backup export did not complete.','HISTORY_FILE_INTEGRITY_FAILED');
    // A validator, primitive or native a used proof relied on changed during
    // this export: its outcome is the cold export's, so redo it cold.
    if(proofs&&!historyProofOperationCurrent(proofs))return exportPackage(jobId,{passphrase,historyRecovery,operationId,requireReceipt,[BACKUP_PROGRESS]:reportBackupProgress,[COLD_HISTORY_VERIFICATION]:true});
    // The exported manifest is the complete legacy form; validate it whole.
    recovery.entries=exportedEntries;validateRecoveryManifest(recovery);
  }
  if(historyRecovery&&recovery){recovery.compatibility={schema:globalThis.closedLoopWorkflowSchema.RECOVERY_COMPATIBILITY_CONTRACT.schema,observations:compatibilityObservations};validateHistoryCompatibility(recovery);}
  const exportedProject=canonicalProject(project),packageManifest={jobId,projectSha256:project.projectSha256,artifactCount:artifactEntries.length,artifacts:artifactEntries.map(a=>({artifactId:a.artifactId,filename:a.filename,mediaType:a.mediaType,byteSize:a.byteSize,sha256:a.sha256}))};
  if(requiresEncryption&&!passphrase)throw storageError(historyRecovery?'Enter a backup password to preserve the original History in a recovery backup.':'This backup includes credential material in the project or its saved History. Enter a backup password to protect it.','BACKUP_PASSPHRASE_REQUIRED');
  const body={schema:'closed-loop-project-package/1',projectSchema:project.schema,workflow:project.workflow,responseSchema:globalThis.closedLoopWorkflowSchema?.RESPONSE_SCHEMA,project:exportedProject,artifacts:artifactEntries,packageManifest,...(recovery?{recovery}:{}),exportedAt:now()};
  const {blob:compressed,packageSha256}=await compressPackage(body,fileContents,reportBackupProgress),exportRecord={jobId,packageSha256,projectRevision:project.revision,projectSha256:project.projectSha256,artifactManifestSha256:hash.sha256Value(packageManifest.artifacts),artifactCount:artifactEntries.length,historyCheckpointCount:recovery?.entries.length||0,at:now()};
  const result=passphrase?await encryptedPackage(compressed,hash.sha256Value(packageManifest),passphrase,reportBackupProgress):new Blob([compressed],{type:'application/gzip'});exportRecord.protectionProfile=passphrase?ENCRYPTED_EXPORT_PROFILE.schema:'UNENCRYPTED';
  const tx=await openTransaction([PROJECTS,META],'readwrite'),finished=complete(tx);
  // The stored project and History must still be the ones this file was built from.
  const unchangedSince=async tx=>{const current=await projectRowWithOperations(tx,jobId),history=(await assertLegacyHistoryForJob(tx,jobId))?.value||null;
   if(current?.projectSha256!==project.projectSha256||Number(current?.revision)!==Number(project.revision)||Number(history?.generation||0)!==Number(captured.recovery?.generation||0))throw storageError('Project or History changed before its backup completed. Retry from the current version.','STALE_PROJECT_REVISION');
  };
  try{await unchangedSince(tx);
   tx.objectStore(META).put({key:'lastVerifiedExport',value:exportRecord,updatedAt:now()});tx.objectStore(META).put({key:'lastVerifiedExport:'+jobId,value:exportRecord,updatedAt:now()});recordWorkerCommit(tx,operationId,project,project.projectSha256);await finished;return result;
  }catch(error){try{tx.abort();}catch{}await finished.catch(()=>{});
   // A browser with no room left to save still hands over the finished file once a
   // read confirms the project and History are unchanged; its receipt is not written.
   if(!isStoreFullError(error)||requireReceipt)throw error;
   const check=await openTransaction([PROJECTS,META],'readonly'),checked=complete(check);
   try{await unchangedSince(check);await checked;}catch(failure){try{check.abort();}catch{}await checked.catch(()=>{});throw failure;}
   unrecordedExports.add(result);return result;
  }

}
// Keep temporary Blob assembly references in bounded fanout levels. Native
// Blob backing/flattening is host-owned; this does not bound that memory.
function createBlobAccumulator(){
  const BlobClass=Blob,sizeOf=Object.getOwnPropertyDescriptor(BlobClass.prototype,'size').get;
  let levels=[],byteLength=0;
  function push(blob){
    const size=sizeOf.call(blob),next=byteLength+size;
    if(!Number.isSafeInteger(size)||size<0||!Number.isSafeInteger(next))throw new RangeError('Blob byte length must remain a nonnegative safe integer.');
    if(!size)return;
    const prepared=levels.slice();let part=blob,level=0;
    while(true){
      const pieces=levels[level]?.slice()||[];prepared[level]=pieces;pieces.push(part);
      if(pieces.length<128)break;
      part=new BlobClass(pieces);prepared[level]=[];level++;
    }
    levels=prepared;byteLength=next;
  }
  function toBlob(type=''){
    const pieces=[];
    for(let level=levels.length-1;level>=0;level--)for(const part of levels[level])pieces.push(part);
    return new BlobClass(pieces,{type});
  }
  return Object.freeze({push,toBlob,clear(){levels=[];byteLength=0;},get byteLength(){return byteLength;},get retainedPartCount(){return levels.reduce((total,parts)=>total+parts.length,0);},get levelCount(){return levels.length;}});
}
// Numeric atom conversion derives exactly from the independently reviewed
// accumulator c28c3f68189cf896b8b9ff3886ffb3e6422b8bc1dc1fec181e05af66a62390bf.
// It bounds retained coefficient text; exact counters remain O(log input length).
const createPackageNumberAccumulator=(()=>{
const nativeParse = JSON.parse;
const PREFIX_DIGITS = 780;
const RAW_FAST_PATH_UNITS = 1024;

function createJsonNumberAccumulator() {
  let state = 'start', negative = false, failed = false, finished = false;
  let prefix = '', raw = '', rawRetained = true, tailNonzero = false;
  let significantDigits = 0n, fractionalDigits = 0n;
  let exponentNegative = false, exponentMagnitude = 0n;
  let exponentLimit = 0n, exponentSaturated = false;

  function invalid() {
    failed = true;
    throw new SyntaxError('Malformed JSON number.');
  }
  function active() {
    if (failed || finished) throw new TypeError('JSON number accumulator is closed.');
  }
  function coefficientDigit(char, fractional) {
    if (fractional) fractionalDigits++;
    if (significantDigits !== 0n || char !== '0') {
      significantDigits++;
      if (prefix.length < PREFIX_DIGITS) prefix += char;
      else if (char !== '0') tailNonzero = true;
    }
  }
  function beginExponent() {
    // The coefficient is now complete. Bound the exponent only relative to its
    // EXACT opposite offset; independently clamping the two loses cancellation.
    const offset = significantDigits === 0n ? 0n : significantDigits - fractionalDigits - 1n;
    exponentLimit = (offset < 0n ? -offset : offset) + 1024n;
    state = 'exponentStart';
  }
  function exponentDigit(char) {
    if (!exponentSaturated) {
      const next = exponentMagnitude * 10n + BigInt(char);
      if (next > exponentLimit) {
        exponentMagnitude = exponentLimit + 1n;
        exponentSaturated = true;
      } else exponentMagnitude = next;
    }
  }
  function push(text) {
    active();
    if (typeof text !== 'string') { failed = true; throw new TypeError('JSON number input must be a string.'); }
    for (let i = 0; i < text.length; i++) {
      const char = text[i], digit = char >= '0' && char <= '9';
      if (rawRetained) {
        if (raw.length < RAW_FAST_PATH_UNITS) raw += char;
        else { raw = ''; rawRetained = false; }
      }
      switch (state) {
        case 'start':
          if (char === '-') { negative = true; state = 'sign'; break; }
          if (!digit) invalid();
          coefficientDigit(char, false); state = char === '0' ? 'zero' : 'integer'; break;
        case 'sign':
          if (!digit) invalid();
          coefficientDigit(char, false); state = char === '0' ? 'zero' : 'integer'; break;
        case 'zero':
          if (char === '.') { state = 'fractionStart'; break; }
          if (char === 'e' || char === 'E') { beginExponent(); break; }
          invalid(); break;
        case 'integer':
          if (digit) { coefficientDigit(char, false); break; }
          if (char === '.') { state = 'fractionStart'; break; }
          if (char === 'e' || char === 'E') { beginExponent(); break; }
          invalid(); break;
        case 'fractionStart':
          if (!digit) invalid();
          coefficientDigit(char, true); state = 'fraction'; break;
        case 'fraction':
          if (digit) { coefficientDigit(char, true); break; }
          if (char === 'e' || char === 'E') { beginExponent(); break; }
          invalid(); break;
        case 'exponentStart':
          if (char === '+' || char === '-') { exponentNegative = char === '-'; state = 'exponentSign'; break; }
          if (!digit) invalid();
          exponentDigit(char); state = 'exponent'; break;
        case 'exponentSign':
          if (!digit) invalid();
          exponentDigit(char); state = 'exponent'; break;
        case 'exponent':
          if (!digit) invalid();
          exponentDigit(char); break;
        default: invalid();
      }
    }
  }
  function finish() {
    active();
    if (!['zero', 'integer', 'fraction', 'exponent'].includes(state)) invalid();
    finished = true;
    // Exact native spelling for all short inputs, including -0 and overflow.
    if (rawRetained) return nativeParse(raw);
    const sign = negative ? '-' : '';
    if (significantDigits === 0n) return nativeParse(sign + '0');
    const scientificExponent = significantDigits - fractionalDigits - 1n
      + (exponentNegative ? -exponentMagnitude : exponentMagnitude);
    // Every discarded character has already passed the complete JSON grammar.
    if (scientificExponent >= 309n) return nativeParse(sign + '1e309');
    if (scientificExponent <= -325n) return nativeParse(sign + '0');
    // A marker beyond 780 significant digits preserves the side of every
    // binary64 midpoint; never increment the prefix (which could create a tie).
    const digits = prefix + (tailNonzero ? '1' : '');
    const scale = scientificExponent - BigInt(digits.length - 1);
    return nativeParse(sign + digits + 'e' + scale.toString());
  }
  function inspect() {
    // Resource accounting, not heap measurement or a serialization interface.
    return Object.freeze({state, closed: failed || finished, prefixUnits: prefix.length,
      rawUnits: raw.length, rawRetained, tailNonzero, exponentSaturated,
      significantCounterDigits: significantDigits.toString().length,
      fractionCounterDigits: fractionalDigits.toString().length,
      exponentCounterDigits: exponentMagnitude.toString().length});
  }
  return Object.freeze({push, finish, inspect});
}

return createJsonNumberAccumulator;
})();
// Decode the unchanged JSON package without retaining its complete expanded
// text. The project remains a finite-memory object; artifact strings are
// temporary Blobs whose exact decoded spelling is used by the canonical hash.
async function readPackageJson(blob,{compressed=true,spoolArtifacts=true,capturePackageExtensions=false,spoolCiphertext=false,reportBackupProgress=null}={}){
  const fileContents=new WeakMap(),stack=[],projectSourceParts=createBlobAccumulator();let root,hasRoot=false,kind=null,atom='',numberAtom=null,raw='',pieces=[],blobPieces=null,spooled=false,escape=false,unicode=0,lastYield=Date.now(),projectSourceDepth=null,projectSourceStart=null,projectSourceBlob=null;
  const packageMembers=[],rootMemberCounts=new Map();let packageCapture=null;
  const packageKeys=globalThis.closedLoopWorkflowSchema.ORIGINAL_PACKAGE_EXTENSION_SOURCE_CONTRACT.rootKeys;
  function finishPackageMember(text,end){
    if(!packageCapture||stack.length!==1||stack[0].state!=='commaOrEnd')return;
    packageCapture.parts.push(new Blob([text.slice(packageCapture.start,end)]));
    packageMembers.push({key:packageCapture.key,occurrence:packageCapture.occurrence,hasUnknown:packageCapture.hasUnknown===true,payload:stack[0].value[packageCapture.key],blob:packageCapture.parts.toBlob('application/octet-stream')});packageCapture=null;
  }
  const fail=()=>{throw new SyntaxError('Malformed project package JSON.');};
  const frame=()=>stack.at(-1);
  const expectsValue=()=>{const parent=frame();return parent?parent.state==='value'||parent.state==='valueOrEnd':!hasRoot;};
  function value(item,source=null){
    const parent=frame();if(!parent){if(hasRoot)fail();root=item;hasRoot=true;return;}
    if(parent.type==='object'&&(parent.state==='key'||parent.state==='keyOrEnd')){if(typeof item!=='string')fail();parent.key=item;parent.state='colon';if(capturePackageExtensions&&stack.length===1){const occurrence=rootMemberCounts.get(item)||0;rootMemberCounts.set(item,occurrence+1);if(item==='packageManifest'||!packageKeys.includes(item)){packageCapture.key=item;packageCapture.occurrence=occurrence;}else packageCapture=null;}if(capturePackageExtensions&&packageCapture?.key==='packageManifest'){const contract=globalThis.closedLoopWorkflowSchema.ORIGINAL_PACKAGE_EXTENSION_SOURCE_CONTRACT;if(parent.packageManifest&&!contract.manifestKeys.includes(item)||parent.manifestArtifact&&!contract.manifestArtifactKeys.includes(item))packageCapture.hasUnknown=true;}return;}
    if(!expectsValue())fail();
    if(parent.type==='array')parent.value.push(item);
    else{Object.defineProperty(parent.value,parent.key,{value:item,enumerable:true,writable:true,configurable:true});if(parent.artifact&&parent.key==='base64'||spoolCiphertext&&stack.length===1&&parent.key==='ciphertext'){if(source)fileContents.set(parent.value,source);else fileContents.delete(parent.value);}}
    parent.state='commaOrEnd';
  }
  function flushString(){if(!raw)return;const text=JSON.parse('"'+raw+'"');raw='';if(spooled){if(/[^\x00-\x7f]/.test(text))throw new TypeError('Artifact base64 must contain ASCII characters.');blobPieces.push(new Blob([text]));}else pieces.push(text);}
  function parseChunk(text){
    let start=kind==='string'?0:-1;if(projectSourceDepth!==null)projectSourceStart=0;if(packageCapture)packageCapture.start=0;
    const stringBoundary=/["\\\u0000-\u001f]/g;
    for(let i=0;i<text.length;i++){
      const char=text[i];
      if(kind==='string'){
        // Retained responses can contain megabytes of ordinary string data.
        // Keep the same bounded pieces and escape validation, but let the
        // native scanner skip spans which contain no JSON control character.
        if(!unicode&&!escape){
          stringBoundary.lastIndex=i;
          const boundary=stringBoundary.exec(text),end=Math.min(boundary?.index??text.length,start+Math.max(0,16384-raw.length));
          if(end>i){
            if(raw.length+end-start>=16384){raw+=text.slice(start,end);flushString();start=end;}
            i=end-1;continue;
          }
        }
        if(unicode){if(!/[0-9a-fA-F]/.test(char))fail();unicode--;}
        else if(escape){if(!'"\\/bfnrtu'.includes(char))fail();if(char==='u')unicode=4;escape=false;}
        else if(char==='\\')escape=true;
        else if(char==='"'){
          raw+=text.slice(start,i);flushString();const item=spooled?'':pieces.join(''),source=spooled?{property:frame().key,encoding:'utf8',blob:blobPieces.toBlob()}:null;
          kind=null;pieces=[];blobPieces=null;spooled=false;start=-1;value(item,source);finishPackageMember(text,i+1);continue;
        }else if(char<' ')fail();
        if(!escape&&!unicode&&raw.length+i-start+1>=16384){raw+=text.slice(start,i+1);flushString();start=i+1;}
        continue;
      }
      if(kind==='atom'){
        if(!/[\s,\]}:]/.test(char)){if(numberAtom)numberAtom.push(char);else{if(atom.length>=5)fail();atom+=char;}continue;}
        value(numberAtom?numberAtom.finish():JSON.parse(atom));atom='';numberAtom=null;kind=null;finishPackageMember(text,i);i--;continue;
      }
      if(char===' '||char==='\t'||char==='\r'||char==='\n')continue;
      const parent=frame();
      if(char==='"'){
        if(!expectsValue()&&!(parent?.type==='object'&&['key','keyOrEnd'].includes(parent.state)))fail();
        if(capturePackageExtensions&&stack.length===1&&parent?.type==='object'&&['key','keyOrEnd'].includes(parent.state))packageCapture={parts:createBlobAccumulator(),start:i};
        kind='string';raw='';pieces=[];escape=false;unicode=0;spooled=parent?.state==='value'&&(parent.artifact&&parent.key==='base64'||spoolCiphertext&&stack.length===1&&parent.key==='ciphertext');blobPieces=spooled?createBlobAccumulator():null;start=i+1;continue;
      }
      if(char==='{'||char==='['){
        if(!expectsValue())fail();const type=char==='{'?'object':'array',item=type==='object'?{}:[],artifact=type==='object'&&Boolean(parent?.artifactArray),artifactArray=spoolArtifacts&&type==='array'&&stack.length===1&&parent.type==='object'&&parent.key==='artifacts';
        if(spoolArtifacts&&type==='object'&&stack.length===1&&parent.type==='object'&&parent.key==='project'){projectSourceParts.clear();projectSourceDepth=stack.length+1;projectSourceStart=i;}
        value(item);stack.push({type,value:item,state:type==='object'?'keyOrEnd':'valueOrEnd',artifact,artifactArray,packageManifest:capturePackageExtensions&&type==='object'&&stack.length===1&&parent?.key==='packageManifest',manifestArtifactArray:capturePackageExtensions&&type==='array'&&parent?.packageManifest&&parent.key==='artifacts',manifestArtifact:capturePackageExtensions&&type==='object'&&parent?.manifestArtifactArray});continue;
      }
      if(char==='}'||char===']'){
        if(!parent||parent.type!==(char==='}'?'object':'array')||!['keyOrEnd','valueOrEnd','commaOrEnd'].includes(parent.state))fail();if(projectSourceDepth===stack.length){projectSourceParts.push(new Blob([text.slice(projectSourceStart,i+1)]));projectSourceBlob=projectSourceParts.toBlob('application/json');projectSourceDepth=null;projectSourceStart=null;}stack.pop();finishPackageMember(text,i+1);continue;
      }
      if(char===','){if(parent?.state!=='commaOrEnd')fail();parent.state=parent.type==='object'?'key':'value';continue;}
      if(char===':'){if(parent?.type!=='object'||parent.state!=='colon')fail();parent.state='value';continue;}
      if(!expectsValue()||!/[\-0-9tfn]/.test(char))fail();kind='atom';atom='';numberAtom=/[\-0-9]/.test(char)?createPackageNumberAccumulator():null;if(numberAtom)numberAtom.push(char);else atom=char;
    }
    if(kind==='string')raw+=text.slice(start);if(projectSourceDepth!==null)projectSourceParts.push(new Blob([text.slice(projectSourceStart)]));if(packageCapture)packageCapture.parts.push(new Blob([text.slice(packageCapture.start)]));
  }
  const stream=blob.stream(),reader=(compressed?stream.pipeThrough(new DecompressionStream('gzip')):stream).getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let expandedBytes=0;
  // Internal checkpoint metadata has no streamed artifact payload. Native JSON
  // decoding avoids revisiting every short field in JavaScript for every saved
  // version. Keep this temporary text strictly bounded in UTF-8 bytes; a large
  // or legacy checkpoint resumes the existing streaming parser at the exact
  // buffered prefix. Full backup packages always keep artifact strings spooled.
  const METADATA_PARSE_BYTE_LIMIT=8*1024*1024;
  let metadataText=spoolArtifacts||capturePackageExtensions||spoolCiphertext?null:[];
  // Preserve this parser's existing 48 ms scheduling threshold.
  async function consume(text){parseChunk(text);if(Date.now()-lastYield>=48){await new Promise(resolve=>setTimeout(resolve,0));lastYield=Date.now();}}
  try{
    while(true){
      const {value:bytes,done}=await hash.readWithDeadline(reader.read(),'Reading recovery stream',error=>reader.cancel(error));if(done)break;
      expandedBytes+=bytes.byteLength;
      if(metadataText&&expandedBytes>METADATA_PARSE_BYTE_LIMIT){for(const text of metadataText)await consume(text);metadataText=null;}
      for(let offset=0;offset<bytes.length;offset+=65536){
        const text=decoder.decode(bytes.subarray(offset,offset+65536),{stream:true});
        if(metadataText)metadataText.push(text);else await consume(text);
        reportBackupProgress?.();
      }
    }
    const tail=decoder.decode();
    if(metadataText)return {payload:JSON.parse(metadataText.join('')+tail),fileContents,expandedBytes};
    parseChunk(tail);if(kind==='atom'){value(numberAtom?numberAtom.finish():JSON.parse(atom));numberAtom=null;atom='';kind=null;}if(kind||stack.length||!hasRoot)fail();return {payload:root,fileContents,expandedBytes,projectSourceBlob,packageMembers,rootMemberCounts};
  }catch(error){try{void reader.cancel(error).catch(()=>{});}catch{}throw error;}finally{reader.releaseLock();}
}
async function base64BlobToBlob(blob,mediaType,reportBackupProgress=null){
  let stopped=false;
  async function* decodedParts(){
    let pending='';
    for(let offset=0;offset<blob.size;offset+=65536){
      const text=await hash.readWithDeadline(blob.slice(offset,offset+65536).text(),'Reading recovered artifact');
      if(stopped)return;
      pending+=text.replace(/[\t\n\f\r ]/g,'');
      const end=Math.max(0,Math.floor(pending.length/4)*4-4);
      if(end){const part=pending.slice(0,end);if(part.includes('='))throw new TypeError('Invalid base64 padding before the end of an artifact.');yield base64ToBytes(part);pending=pending.slice(end);reportBackupProgress?.();}
    }
    if(!stopped)yield base64ToBytes(pending);
  }
  // Hand off one decoded chunk at a time rather than retaining every typed
  // array in this function. Response/Blob buffering belongs to the host and
  // still requires native working-set measurement; this is not a heap bound.
  const parts=decodedParts(),stream=new ReadableStream({
    async pull(controller){try{const part=await parts.next();if(stopped)return;if(part.done)controller.close();else controller.enqueue(part.value);}catch(error){if(!stopped)controller.error(error);}},
    cancel(){stopped=true;return parts.return();}
  },{highWaterMark:0});
  const result=await new Response(stream).blob();
  // Retag immutable Blob bytes without reading them back. Some hosts return
  // a private subclass from slice(), which cannot carry a native-byte proof.
  return new Blob([result],{type:mediaType||'application/octet-stream'});
}
async function importPackage(blob,{operationId=null,passphrase=null,pendingBackupImport=null,[COLD_HISTORY_VERIFICATION]:coldHistory=false,[BACKUP_PROGRESS]:reportBackupProgress=null}={}){
  hash.assertPinnedUnicodeHost();const suppliedBlob=blob;
  // A pending intake is the original transport, including encryption. The
  // worker must verify that same slot before decrypting; passwords exist only
  // in the ephemeral command and are never written to the staging descriptor.
  if(pendingBackupImport&&useStoreWorker())return requestStoreWorker('IMPORT_PACKAGE',[blob,{passphrase,pendingBackupImport}]);
  let stagedBackup=null;
  if(pendingBackupImport){
    const {jobId,stagingId}=pendingBackupImport;
    stagedBackup=await readPendingBackupImport(jobId);
    if(!stagedBackup||stagedBackup.stagingId!==stagingId)throw staleBackupImportSelection();
    if(!(blob instanceof Blob)||blob.size!==stagedBackup.byteSize||await hash.sha256Bytes(blob,{onProgress:reportBackupProgress})!==stagedBackup.sha256)throw storageError('The import input differs from the saved backup selection. Choose the original file again.','BACKUP_IMPORT_STAGE_REHASH_MISMATCH');
    blob=stagedBackup.blob;
  }
  if(useStoreWorker())return requestStoreWorker('IMPORT_PACKAGE',[blob,{passphrase}]);
  if(pendingFirstUseRoot)await firstUsePendingWriteRoot();
  // Tier 2: a non-active archived version this worker proved skips its decode
  // only after its bytes, parts, files, descriptor and inputs re-bind. The
  // same operation re-binds the prior's active checkpoint
  // (provenRetainedCheckpoint) and restores a proven root, the active
  // version's included, without its static check once its digests, computed
  // as cold, equal its proof's (Tier 1.5). A miss of any of them takes the
  // cold path.
  const proofs=coldHistory?null:historyProofOperation();
  const protectedTransport=await isEncryptedPackage(blob)?await decryptPackage(blob,passphrase,reportBackupProgress):null;
  if(protectedTransport)blob=protectedTransport.blob;
  if(typeof DecompressionStream!=='function')throw storageError('DecompressionStream is required for complete package import.','DECOMPRESSION_STREAM_REQUIRED');
  const observedHeads=new Map((await listProjectSummaries()).map(p=>[projectIdentity(p),Number(p.revision||0)]));
  const {payload,fileContents,projectSourceBlob,packageMembers,rootMemberCounts}=await readPackageJson(blob,{capturePackageExtensions:true,reportBackupProgress}),{packageSha256,...body}=payload;
  if(protectedTransport&&hash.sha256Value(body.packageManifest)!==protectedTransport.manifestSha256)throw storageError('The decrypted backup does not match its protected manifest.','BACKUP_AUTHENTICATION_FAILED');
  async function* verifiedPackageChunks(){
    for await(const chunk of packageJsonChunks(body,fileContents)){yield chunk;reportBackupProgress?.();}
  }
  if(await hash.sha256Chunks(verifiedPackageChunks())!==packageSha256)throw Object.assign(new Error('Project package hash mismatch.'),{existingProjectsUnchanged:true});
  if(body.schema!=='closed-loop-project-package/1')throw Object.assign(new Error('Unsupported project package schema.'),{existingProjectsUnchanged:true});
  const schemaApi=globalThis.closedLoopWorkflowSchema,project=body.project,id=projectIdentity(project);
  if(project?.schema!=='closed-loop-project/3'||project?.workflow!=='mobile-closed-loop/30'||Number(project?.stageCount)!==30||Object.keys(project?.stages||{}).length!==30)throw Object.assign(new Error('Imported project identity or stage count is invalid.'),{existingProjectsUnchanged:true});
  if(body.projectSchema!==project.schema||body.workflow!==project.workflow||body.responseSchema!==schemaApi?.RESPONSE_SCHEMA)throw Object.assign(new Error('Package schema manifest does not match the embedded project.'),{existingProjectsUnchanged:true});
  if(!id)throw Object.assign(new Error('Imported project has no JOB_ID.'),{existingProjectsUnchanged:true});
  // A package hash proves byte identity, not agreement with canonical records.
  // Validate saved projections before activation; do not commit contradictory
  // state and defer its rejection to the subsequent History/view refresh.
  // Validation recalculates a disposable copy and preserves the source bytes.
  const packageArtifacts=Array.isArray(body.artifacts)?body.artifacts:[],artifactIds=packageArtifacts.map(a=>String(a?.artifactId||''));if(artifactIds.some(x=>!x)||new Set(artifactIds).size!==artifactIds.length)throw Object.assign(new Error('Package artifacts contain a missing or duplicate artifact identity.'),{existingProjectsUnchanged:true});
  const verifiedArtifacts=[],verifiedByteDigests=new WeakMap(),verifiedSources=new WeakMap();
  for(const a of packageArtifacts){if(a.jobId!==undefined&&String(a.jobId)!==id)throw Object.assign(new Error(`Artifact ${a.artifactId} belongs to a different JOB_ID than the package project.`),{existingProjectsUnchanged:true});const source=fileContents.get(a),artifactBlob=source?await base64BlobToBlob(source.blob,a.mediaType,reportBackupProgress):base64ToBlob(a.base64,a.mediaType);fileContents.delete(a);if(artifactBlob.size!==Number(a.byteSize))throw Object.assign(new Error(`Artifact ${a.artifactId} byte size mismatch.`),{existingProjectsUnchanged:true});const digest=await hash.sha256Bytes(artifactBlob,{onProgress:reportBackupProgress});verifiedByteDigests.set(artifactBlob,digest);if(digest!==a.sha256)throw Object.assign(new Error(`Artifact ${a.artifactId} hash mismatch.`),{existingProjectsUnchanged:true});const {base64,...metadata}=a;verifiedArtifacts.push({...clone(metadata),jobId:id,blob:artifactBlob});}
  const manifest=body.packageManifest||{},manifestArtifacts=Array.isArray(manifest.artifacts)?manifest.artifacts:[],manifestIds=manifestArtifacts.map(a=>String(a?.artifactId||''));if(manifestIds.some(x=>!x)||new Set(manifestIds).size!==manifestIds.length)throw Object.assign(new Error('Package manifest contains a missing or duplicate artifact identity.'),{existingProjectsUnchanged:true});if(manifest.jobId!==id||Number(manifest.artifactCount)!==verifiedArtifacts.length||manifestArtifacts.length!==verifiedArtifacts.length||manifest.projectSha256!==projectSha256(project))throw Object.assign(new Error('Package manifest does not reconcile with the embedded project and artifacts.'),{existingProjectsUnchanged:true});
  const manifestById=new Map(manifestArtifacts.map(a=>[String(a.artifactId),a]));for(const a of verifiedArtifacts){const m=manifestById.get(String(a.artifactId));if(!m||m.sha256!==a.sha256||Number(m.byteSize)!==Number(a.byteSize)||m.filename!==a.filename||String(m.mediaType||'')!==String(a.mediaType||''))throw Object.assign(new Error(`Package manifest mismatch for artifact ${a.artifactId}.`),{existingProjectsUnchanged:true});}
  recoveryProjectionBounds.set(project,body.exportedAt);
  await hydrateLegacyRunPromptContexts(project,verifiedArtifacts.filter(a=>!a.archiveKind));
  try{withVerifiedRecoveryCustody(verifiedArtifacts,()=>assertRecoveryCompatibility(project));assertPackageArtifactCustody(project,verifiedArtifacts);}catch(error){throw Object.assign(error,{existingProjectsUnchanged:true});}
  if(verifiedArtifacts.some(a=>a.archiveKind&&!['RECOVERY_BYTES','RECOVERY_SNAPSHOT'].includes(a.archiveKind)))throw storageError('Unknown recovery archive member.','HISTORY_VERSION_MISMATCH');
  const activeArtifacts=verifiedArtifacts.filter(a=>!a.archiveKind);await verifyOriginalSourceBindings(project,activeArtifacts,verifiedSources,{[IMPORT_SOURCE_PREPARATION]:true});const priorPhysical={},priorProject=await readProject(id,{[PHYSICAL_SOURCE_CAPTURE]:priorPhysical});
  if(Number(priorProject?.revision||0)!==Number(observedHeads.get(id)||0))throw storageError('This project changed while the backup was being verified. Its newer work is preserved.','STALE_PROJECT_REVISION');
  let preparedPrior=null;
  // The prior's active checkpoint: proven, it is re-bound, not decoded again.
  if(priorProject){try{preparedPrior=await prepareHistoryCommit(priorProject,priorProject,{baseState:await metaGet(historyKey(id)),[IMPORT_HISTORY_PROOFS]:proofs});}catch(error){
    if(!['PACKAGE_ARTIFACT_CUSTODY_MISMATCH','HISTORY_FILE_INTEGRITY_FAILED'].includes(error.code))throw error;
    // Restoring verified bytes must remain possible when the active file copy
    // is damaged. Use the already-retained matching complete version; never
    // fabricate missing files or combine another version's project records.
    const retained=await metaGet(historyKey(id)),saved=retained?.activeId?await readRetainedCheckpoint(id,retained.activeId,retained):null;
    if(!saved||historyWorkSha256(saved.project)!==historyWorkSha256(priorProject))throw error;
    preparedPrior=await prepareHistoryCommit(priorProject,priorProject,{baseState:retained,artifactRows:saved.artifacts});
  }}
  const localState=preparedPrior?.state||await metaGet(historyKey(id)),retainedView=localState?await prepareCurrentViewRetention(id,localState):null,merged=clone(retainedView?.state||localState||{schema:HISTORY_SCHEMA,jobId:id,generation:0,activeId:null,activeProjectSha256:null,entries:[],sessions:{},files:{},compressedProjectBytes:0,retainedFileBytes:0,redo:[]}),importSnapshots=[],importFiles=[];let importedView=null,importedActive=null;
  if(body.recovery){
    const incoming=body.recovery;
    const entriesById=new Map(Array.isArray(incoming.entries)?incoming.entries.map(entry=>[entry?.id,entry]):[]);
    if(incoming.schema!==HISTORY_SCHEMA||incoming.jobId!==id||!Array.isArray(incoming.entries)||!entriesById.has(incoming.activeId)||entriesById.size!==incoming.entries.length)throw storageError('Backup History identity is invalid.','HISTORY_VERSION_MISMATCH');
    // A backup carries complete legacy entries only; the state form is local.
    if(incoming.entries.some(entry=>entry&&typeof entry==='object'&&Object.hasOwn(entry,'projectPartsSha256')))throw storageError('Backup History identity is invalid.','HISTORY_VERSION_MISMATCH');
    validateRecoveryManifest(incoming);assertHistoryAccounting(incoming);
    if(incoming.compatibility&&!protectedTransport)throw storageError('History recovery backups require password protection.','BACKUP_PROTECTION_REQUIRED');
    const incomingObservations=[];
    const archiveFiles=new Map(verifiedArtifacts.filter(a=>a.archiveKind==='RECOVERY_BYTES').map(a=>[a.sha256,a])),archiveSnapshots=new Map(),validatedRoots=new Map(incoming.entries.filter(entry=>entry.projectReference).map(entry=>[entry.projectReference.checkpointId,null])),verifiedParts=decodedHistoryPartCache(2),validatedProjections=new Set();
    const archivedByCheckpoint=new Map(),mergedIndices=new Map(merged.entries.map((entry,index)=>[entry.id,index]));
    for(const artifact of verifiedArtifacts){
      if(artifact.archiveKind!=='RECOVERY_SNAPSHOT'||archivedByCheckpoint.has(artifact.checkpointId))continue;
      const entry=entriesById.get(artifact.checkpointId);
      if(entry){archivedByCheckpoint.set(entry.id,artifact);archiveSnapshots.set(entry.id,{...entry,blob:artifact.blob});}
    }
    await verifyHistorySourceArchives(incoming,sha=>archiveFiles.get(sha),verifiedSources,verifiedByteDigests,checkpointId=>archiveSnapshots.get(checkpointId));
    for(const [key,source]of Object.entries(incoming.sourceArchives||{})){const prior=merged.sourceArchives?.[key];if(prior&&hash.sha256Value(prior)!==hash.sha256Value(source))throw storageError('Original-source recovery metadata conflicts with retained evidence.','SOURCE_ARCHIVE_INTEGRITY_FAILED');(merged.sourceArchives??={})[key]=clone(source);}
    // Both representations were verified against the same exact source digest.
    // An existing local reference remains valid; all its snapshots are retained.
    for(const [sha256,reference]of Object.entries(incoming.sourceArchiveReferences||{}))if(!merged.sourceArchiveReferences?.[sha256])(merged.sourceArchiveReferences??={})[sha256]=clone(reference);
    let previousRootId=null;const digestHolder={scope:null,attempted:false},provenRoots=new Map();importDigestHolders.set(verifiedParts,digestHolder);
    try{for(const entry of incoming.entries){
      const rootId=entry.projectReference?.checkpointId||entry.id;
      // Keep the small validation receipts, not every expanded project graph.
      // Archived bytes and all retained checkpoints remain untouched. A later
      // reference reconstructs its exact root from verified immutable parts.
      if(previousRootId&&previousRootId!==rootId){const priorRoot=validatedRoots.get(previousRootId);if(priorRoot)delete priorRoot.project;provenRoots.delete(previousRootId);}
      if(previousRootId&&previousRootId!==rootId){if(digestHolder.scope)hash.disposeCanonicalDigestScope(digestHolder.scope);digestHolder.scope=null;digestHolder.attempted=false;}
      previousRootId=rootId;
      const archived=archivedByCheckpoint.get(entry.id);
      if(!archived||archived.sha256!==entry.sha256||archived.byteSize!==entry.byteSize)throw storageError('A promised checkpoint is missing from the backup.','HISTORY_VERSION_UNAVAILABLE');
      const snapshot={...entry,blob:archived.blob};let decoded=null,proven=null;
      if(incoming.compatibility){
       const facts=await inspectRetainedCheckpoint(id,entry.id,incoming,sha=>archiveFiles.get(sha),checkpointId=>archiveSnapshots.get(checkpointId),verifiedParts,verifiedByteDigests);
       if(!facts.integrityValid){incomingObservations.push(checkpointCompatibilityObservation(facts));
        if(entry.id===incoming.activeId){
         // The old receipt remains invalid. Its view is copied only as data,
         // bound independently to the separately verified current state/files.
         const {payload:original}=await readPackageJson(archived.blob,{spoolArtifacts:false});
         if(facts.measuredWorkSha256!==historyWorkSha256(project)||facts.artifactManifestSha256!==historyArtifactsSha256(activeArtifacts))throw storageError('The invalid original cannot supply the verified current project view.','HISTORY_VERSION_MISMATCH');
         importedView=incoming.activeViewOverride||original.view;
         assertRecoveryViewFiles(id,importedView,activeArtifacts);
        }
       }else decoded=await decodeCheckpoint(id,snapshot,sha=>archiveFiles.get(sha),checkpointId=>archiveSnapshots.get(checkpointId),validatedRoots,verifiedParts,verifiedByteDigests,validatedProjections,verifiedSources);
      }else if(proofs&&entry.id!==incoming.activeId&&(proven=await provenImportEntry(id,entry,snapshot,sha=>archiveFiles.get(sha),validatedRoots,provenRoots,verifiedByteDigests,validatedProjections,proofs))){
       // The active version is never a Tier 2 hit: its value is the source
       // reference, so it is always restored from its own stored bytes.
       if(!entry.projectReference&&validatedRoots.has(entry.id))provenRoots.set(entry.id,{snapshotSha256:entry.sha256,projectSha256:proven.verifiedProjectSha256,workSha256:proven.verifiedWorkSha256});
      }else{
       // A proven root without a usable pair, itself or as a view reference's
       // root, is restored under its proof (Tier 1.5, provenImportRoot). So
       // is the active version's root: its project is still produced by
       // restoreHistoryProject from the re-hashed stored bytes and digested
       // as cold, and every other check and its pair check run as cold; only
       // the static check its proof attests for those digests is not repeated.
       decoded=await decodeCheckpoint(id,snapshot,sha=>archiveFiles.get(sha),checkpointId=>archiveSnapshots.get(checkpointId),validatedRoots,verifiedParts,verifiedByteDigests,validatedProjections,verifiedSources,null,null,null,proofs);
      }
      if(decoded&&entry.id===incoming.activeId){importedActive=decoded;importedView=incoming.activeViewOverride||decoded.view;}

      const existing=merged.entries[mergedIndices.get(entry.id)];
      // The parts list's digest of the proof checks above stands in for this
      // cold check's own only under primitives and natives confirmed
      // unchanged in this turn (historyConflictPartsDigest).
      if(existing&&hash.sha256Value(historyStateForm(existing))!==hash.sha256Value(historyStateForm(entry,proofs?.partsDigests)))throw storageError('Backup History conflicts with a retained version.','IMMUTABLE_HISTORY_CONFLICT');
      if(entry.projectParts)proofs?.partsDigests.delete(entry.projectParts);
      if(!existing){mergedIndices.set(entry.id,merged.entries.length);merged.entries.push(clone(entry));merged.compressedProjectBytes+=entry.byteSize;importSnapshots.push(snapshot);}
      reportBackupProgress?.();
    }
    }finally{if(digestHolder.scope)hash.disposeCanonicalDigestScope(digestHolder.scope);importDigestHolders.delete(verifiedParts);}
    if(incoming.compatibility){
     if(hash.sha256Value(incomingObservations)!==hash.sha256Value(incoming.compatibility.observations))throw storageError('Recovery observations differ from independently verified original History.','HISTORY_VERSION_MISMATCH');
     const combined=new Map((merged.compatibility?.observations||[]).map(row=>[row.checkpointId,row]));for(const row of incomingObservations)combined.set(row.checkpointId,clone(row));
     merged.compatibility={schema:globalThis.closedLoopWorkflowSchema.RECOVERY_COMPATIBILITY_CONTRACT.schema,observations:[...combined.values()]};
     // An observed version keeps the inline shape its descriptorSha256 binds;
     // the incoming entry equals the local state-form entry in state form.
     for(const row of incomingObservations){const index=mergedIndices.get(row.checkpointId);if(index!==undefined&&Object.hasOwn(merged.entries[index],'projectPartsSha256'))merged.entries[index]=clone(entriesById.get(row.checkpointId));}
    }
    for(const entry of incoming.entries)if(entry.parentId&&!entriesById.has(entry.parentId))throw storageError('Backup History has a missing parent checkpoint.','HISTORY_VERSION_MISMATCH');
    for(const [sha,info] of Object.entries(incoming.files)){
      const file=archiveFiles.get(sha);if(!file||file.byteSize!==info.byteSize)throw storageError('A retained file is missing from the backup.','HISTORY_FILE_INTEGRITY_FAILED');
      if(!merged.files[sha]){merged.files[sha]=clone(info);merged.retainedFileBytes+=info.byteSize;importFiles.push({sha256:sha,blob:file.blob});}
    }
    slimHistoryStateEntries(merged);
    for(const [session,info] of Object.entries(incoming.sessions||{})){if(!entriesById.has(info.checkpointId))throw storageError('Backup session start is unavailable.','HISTORY_VERSION_MISMATCH');if(merged.sessions[session]&&merged.sessions[session].checkpointId!==info.checkpointId)throw storageError('Backup session start conflicts with retained History.','IMMUTABLE_HISTORY_CONFLICT');merged.sessions[session]=clone(info);}
    for(const [command,transfer] of Object.entries(incoming.transfers||{})){const prior=merged.transfers?.[command];if(prior&&prior.intentSha256!==transfer.intentSha256)throw storageError('Backup external-operation history conflicts with retained evidence.','EXTERNAL_OPERATION_CONFLICT');merged.transfers=merged.transfers||{};if(!prior||!['SUCCEEDED','FAILED'].includes(prior.result))merged.transfers[command]=clone(transfer);}
    for(const [key,receipt] of Object.entries(incoming.commandReceipts||{})){const existing=merged.commandReceipts?.[key];if(existing&&hash.sha256Value(existing)!==hash.sha256Value(receipt))throw storageError('Backup command receipt conflicts with retained execution history.','IDEMPOTENCY_PAYLOAD_CONFLICT');Object.defineProperty(merged.commandReceipts??={},key,{value:clone(receipt),enumerable:true,configurable:true,writable:true});}
    merged.activeId=incoming.activeId;
  }else if(verifiedArtifacts.some(a=>a.archiveKind))throw storageError('Backup archive members have no governing History manifest.','HISTORY_VERSION_MISMATCH');
  let next=clone(project);next.revision=Math.max(Number(priorProject?.revision||0),Number(project.revision||0))+1;next.historyActivationId=crypto.randomUUID();delete next.projectSha256;
  if(!(projectSourceBlob instanceof Blob))throw storageError('The imported project source bytes are unavailable.','SOURCE_ARCHIVE_INTEGRITY_FAILED');
  const packageSourceSha256=await hash.sha256Bytes(blob,{onProgress:reportBackupProgress}),extensionSources=await preparePackageExtensionSources(id,packageMembers,rootMemberCounts,packageSourceSha256,packageSha256);
  // The package project's digests, computed once for the parsed payload of
  // its retained source, the recovery check, bindRestoredCandidates and an
  // incoming active version's work comparison in one synchronous span: one
  // canonical pass yields its project and work digests
  // (packageProjectDigestPair), each reused under the digest natives
  // (packageDigestNativesUnchanged) confirmed at its use. A change of a native
  // made before the pass, even one that would undo itself within it, is seen
  // by the pass's own first check, so no site takes a digest made under it; a
  // change made after the pass is seen at the use, which then digests at its
  // site under it, as before. Between the sites no await runs and no
  // replaceable code receives project (the source location is cloned on its
  // own; the view file check reads the view and files; a view without a
  // pending correction is returned unchanged; recalculation and the
  // integrity check receive next, a separate copy). A pending correction is
  // rebased through replaceable code, so its project and its work are then
  // digested anew. The payload's digest is its project digest only when
  // canonicalProject leaves its canonical bytes unchanged
  // (projectDigestCoversValue). Values and throw positions are the ones of a
  // digest at each site.
  let packageProjectSha256=null,packageDigests=null,packageDigestsTried=false,packageDigestBaseline=null;
  const packageDigestPass=()=>{if(!packageDigestsTried){packageDigestsTried=true;packageDigestBaseline=hash.createCanonicalDigestScope(null);packageDigests=packageProjectDigestPair(project,packageDigestBaseline);}return packageDigests&&packageDigestNativesUnchanged(packageDigestBaseline)?packageDigests:null;};
  // projectDigestCoversValue runs right after the natives it dispatches
  // through are confirmed (packageDigestPass), with nothing in between.
  const packagePayloadDigest=payload=>payload===project&&packageDigestPass()&&projectDigestCoversValue(project)?packageDigests.projectSha256:null;
  // The rest of retainProjectSource after its byte digest runs no await here:
  // this import's source rows are new and its source has no container.
  const importSourceRows=[],projectSource={blob:projectSourceBlob,payload:project,sourceSha256:packageSourceSha256,sourceEncoding:'UTF-8',sourceLocation:{jsonPointer:'/project',containerEncoding:'gzip'},parserIdentity:'closed-loop-project-package-json-reader',parserVersion:'1'},projectSourceJobId=projectIdentity(next),projectSourceSha256=await hash.sha256Bytes(projectSourceBlob,{onProgress:reportBackupProgress});
  const importSource=describeProjectSource(next,projectSource,importSourceRows,projectSourceIdentity(projectSourceJobId,projectSourceSha256,projectSource),null,{recordProject:false,payloadSha256:packagePayloadDigest});
  // Only the pass's value, which packageDigestPass re-confirms its natives for
  // at each call, is cached across the recovery check and bindRestoredCandidates.
  // When the pass is unavailable, each site digests project afresh in its own
  // turn, never caching that unguarded fallback: a native changed at the first
  // site then no longer stands in at the second.
  const packageProjectDigest=()=>{const pass=packageDigestPass();return pass?(packageProjectSha256??=pass.projectSha256):projectSha256(project);};
  if(body.recovery&&body.recovery.activeProjectSha256!==packageProjectDigest())throw storageError('Backup active project does not match its recovery version.','HISTORY_VERSION_MISMATCH');
  assertRecoveryViewFiles(id,importedView,activeArtifacts);
  const viewRebased=Boolean(importedView?.pendingMutation);
  importedView=rebaseHistoryView(project,importedView);
  bindRestoredCandidates(next,project,importedActive?body.recovery?.activeId||null:null,importedView,viewRebased?null:packageProjectDigest());
  // The new revision is derived under the overlay of the package's verified
  // artifacts, as before. After that returned without refusing, the same
  // imported value is derived again under the application's observation of
  // it when that reproduces its receipt (importObservedProjection), and that
  // derivation is kept when it leaves the projection unchanged.
  const importedValue=next;
  withVerifiedRecoveryCustody(activeArtifacts,()=>{next=recalculateChangedProjection(next,{sourceProjectSha256:manifest.projectSha256});assertProjectIntegrity(next);});
  next=importObservedProjection(importedValue,activeArtifacts,manifest.projectSha256)||next;
  importedView=rebaseHistoryView(next,importedView);
  // The work comparison of the active version, computed once: the source
  // reference below reuses it only after activating that existing version,
  // whose branch runs no await and hands neither project to replaceable code
  // (reconcileRecoveryTransfers reads rows of next, a separate copy). After
  // a new version's preparation, an await, it is computed again.
  let prepared,activatedExisting=false;
  // The package project's work digest is the pass's above under the digest
  // natives, confirmed here; otherwise it is computed here.
  const activeWorkMatches=Boolean(importedActive)&&historyWorkSha256(importedActive.project)===(packageDigests?.workSha256&&!viewRebased&&packageDigestNativesUnchanged(packageDigestBaseline)?packageDigests.workSha256:historyWorkSha256(project));
  if(activeWorkMatches&&historyArtifactsSha256(importedActive.artifacts)===historyArtifactsSha256(activeArtifacts)){activatedExisting=true;
    // Activating an existing complete version needs no additional retention
    // slot, exactly as Undo and native history restoration do.
    merged.activeProjectSha256=projectSha256(next);merged.activeRevision=next.revision;merged.activeViewOverride=importedView;merged.title=String(next.job?.JOB_TITLE||'');merged.removed=false;merged.redo=[];merged.generation=Number(localState?.generation||0)+1;reconcileRecoveryTransfers(merged,next);
    prepared={state:merged,expectedGeneration:Number(localState?.generation||0),snapshots:[],newFiles:[]};
  }else prepared=await prepareHistoryCommit(next,null,{label:'Restored backup',view:importedView,baseState:merged,artifactRows:activeArtifacts,retainedFiles:[...(preparedPrior?.newFiles||[]),...(retainedView?.newFiles||[]),...importFiles]});
  prepared.expectedGeneration=preparedPrior?preparedPrior.expectedGeneration:Number(localState?.generation||0);
  prepared.snapshots=[...(preparedPrior?.snapshots||[]),...(retainedView?.snapshots||[]),...importSnapshots,...prepared.snapshots];prepared.newFiles=[...(preparedPrior?.newFiles||[]),...(retainedView?.newFiles||[]),...importFiles,...prepared.newFiles];
  // Transport custody is append-only recovery metadata, not a new work version.
  // Preserve a full-capacity backup without consuming a checkpoint merely to
  // record the exact bytes from which this activation was read.
  const sourceRow=importSourceRows[0],sourceKey=hash.sha256Value(importSource);
  let sourceReference=null;
  if(importedActive&&(activatedExisting?activeWorkMatches:historyWorkSha256(importedActive.project)===historyWorkSha256(project))){
    const checkpoint=prepared.state.entries.find(entry=>entry.id===body.recovery.activeId),activation=Object.fromEntries(HISTORY_ACTIVATION_FIELDS.filter(key=>Object.hasOwn(project,key)).map(key=>[key,clone(project[key])])),reference={schema:HISTORY_SOURCE_REFERENCE,checkpointId:checkpoint.id,snapshotSha256:checkpoint.sha256,activation};
    // Equality is proved against the actual received bytes before sharing.
    // Different whitespace, escapes, number spelling, and unknown extension
    // bytes keep the original raw-archive path; parsing alone is insufficient.
    const encoder=new TextEncoder();let reconstructedBytes=0;
    function* reconstructedChunks(){
      for(const text of hash.canonicalChunks(sourceReferenceProject(importedActive.project,reference))){
        const bytes=encoder.encode(text);reconstructedBytes+=bytes.length;yield bytes;reportBackupProgress?.();
      }
    }
    const reconstructedSha256=await hash.sha256Chunks(reconstructedChunks());
    if(reconstructedBytes===sourceRow.byteSize&&reconstructedSha256===sourceRow.sha256)sourceReference=reference;
  }
  if(!prepared.state.files[sourceRow.sha256]&&!prepared.state.sourceArchiveReferences?.[sourceRow.sha256]){
    if(sourceReference)prepared.state.sourceArchiveReferences={...(prepared.state.sourceArchiveReferences||{}),[sourceRow.sha256]:sourceReference};
    else{prepared.state.files[sourceRow.sha256]={byteSize:sourceRow.byteSize};prepared.state.retainedFileBytes+=sourceRow.byteSize;prepared.newFiles.push({sha256:sourceRow.sha256,blob:sourceRow.blob});}
  }else await readHistorySourceFile(prepared.state,importSource,async sha=>prepared.newFiles.find(file=>file.sha256===sha)||await metaGet(historyFileKey(id,sha)),async checkpointId=>prepared.snapshots.find(entry=>entry.id===checkpointId)||await metaGet(snapshotKey(id,checkpointId)));
  prepared.state.sourceArchives={...(prepared.state.sourceArchives||{}),[sourceKey]:importSource};
  for(const {source,blob:sourceBlob}of extensionSources){
    if(!prepared.state.files[source.sha256]){prepared.state.files[source.sha256]={byteSize:source.byteSize};prepared.state.retainedFileBytes+=source.byteSize;prepared.newFiles.push({sha256:source.sha256,blob:sourceBlob});}
    prepared.state.sourceArchives[hash.sha256Value(source)]=source;
  }
  validateRecoveryManifest(prepared.state);assertHistoryAccounting(prepared.state);
  if(extensionSources.length)await verifyPackageExtensionArchives(prepared.state,async sha=>prepared.newFiles.find(file=>file.sha256===sha)||await metaGet(historyFileKey(id,sha)),verifiedByteDigests,packageSourceSha256+':'+packageSha256);
  // A validator, primitive or native a used proof relied on changed during
  // this import: its outcome is the cold import's, so redo it cold.
  if(proofs&&!historyProofOperationCurrent(proofs))return importPackage(suppliedBlob,{operationId,passphrase,pendingBackupImport,[BACKUP_PROGRESS]:reportBackupProgress,[COLD_HISTORY_VERIFICATION]:true});
  prepareHistoryPublication(prepared);fault('before-import-transaction');const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite'),projects=tx.objectStore(PROJECTS),artifacts=tx.objectStore(ARTIFACTS),meta=tx.objectStore(META);
  try{
    const prior=await projectRowWithOperations(tx,id,null,priorPhysical);if(Number(prior?.revision||0)!==Number(observedHeads.get(id)||0)||prior?.projectSha256!==priorProject?.projectSha256)throw storageError('Another tab changed this project during import.','STALE_PROJECT_REVISION');
    if(stagedBackup){const pending=await request(meta.get(backupImportStagingKey(stagedBackup.jobId)));if(!pending?.value||!sameBackupImportIdentity(pending.value,stagedBackup)||!(pending.value.blob instanceof Blob)||pending.value.blob.size!==stagedBackup.byteSize)throw staleBackupImportSelection();meta.delete(backupImportStagingKey(stagedBackup.jobId));}
    const digest=projectSha256(next),existingArtifacts=await request(artifacts.index('jobId').getAll(id));
    await restoreProjectAllocation(tx,next);
    for(const row of activeArtifacts){const existing=await request(artifacts.get(row.artifactId));if(existing&&String(existing.jobId)!==id)throw storageError('An imported artifact identity belongs to another project.','CROSS_PROJECT_ARTIFACT_ID_COLLISION');}
    for(const [key,receipt] of Object.entries(prepared.state.commandReceipts||{})){const current=await request(meta.get(key));if(current&&hash.sha256Value(current.value)!==hash.sha256Value(receipt))throw storageError('An imported command receipt conflicts with current execution history.','IDEMPOTENCY_PAYLOAD_CONFLICT');meta.put({key,value:receipt,updatedAt:now()});}
    await commitHistory(tx,prepared);
    for(const existing of existingArtifacts)artifacts.delete(existing.artifactId);
    const importedRow={jobId:id,revision:next.revision,picker:projectPickerKey(next),project:next,projectSha256:digest,updatedAt:now()},physicalWrite=await preparePhysicalRowPut(tx,importedRow,PROJECTS,'project'),journalRemoval=await preparePhysicalRowRemoval(tx,META,operationalKey(id),'value');
    fault('during-import-project-write');commitPhysicalRowPut(tx,physicalWrite,importedRow);commitPhysicalRowRemoval(tx,journalRemoval);
    for(const a of activeArtifacts){fault('during-import-artifact-write');await storeArtifactRow(tx,{...a,jobId:id});const staged=a.lineage?.stagedResponse;if(staged)meta.put({key:`responseStaging:${id}:${staged.stagingId}`,value:await sharedByteRecord(tx,{...clone(staged),blob:a.blob}),updatedAt:now()});}
    meta.put({key:'selectedProject',value:id,updatedAt:now()});meta.put({key:'lastCommittedRevision',value:{jobId:id,revision:next.revision,projectSha256:digest},updatedAt:now()});meta.put({key:'lastVerifiedImport',value:{jobId:id,packageSha256,artifactCount:activeArtifacts.length,historyCheckpointCount:prepared.state.entries.length,...(stagedBackup?{selectedBackupImport:backupImportDescriptor(stagedBackup)}:{}),at:now()},updatedAt:now()});recordWorkerCommit(tx,operationId,next,digest);fault('before-import-commit');await complete(tx);next.projectSha256=digest;notifyProjectChange(next);try{await observeProjectArtifactCustody(next);}catch(error){throw Object.assign(error,{existingProjectsUnchanged:false});}return next;
  }catch(error){let aborted=false;try{tx.abort();aborted=true;}catch{}throw Object.assign(error,{existingProjectsUnchanged:error.existingProjectsUnchanged!==false&&aborted});}
}

function promptContextArtifactId(jobId,file){return 'PROMPT-CONTEXT-'+hash.sha256Value({jobId:String(jobId),sha256:file.sha256});}
async function persistPromptContextRecords(records,project,beforeWrite=null){
  const jobId=projectIdentity(project),byDigest=new Map(),groups=[];
  for(const record of records){
    const identities=[];
    for(const file of record.contextManifest?.promptContext?.attachments||[]){
      let identity=byDigest.get(file.sha256);
      if(!identity){identity={artifactId:promptContextArtifactId(jobId,file),sha256:file.sha256,byteSize:file.byteSize};byDigest.set(file.sha256,identity);}
      else if(identity.byteSize!==file.byteSize)throw storageError('Saved prompt context identity mismatch.','PROMPT_CONTEXT_INTEGRITY_FAILED');
      identities.push(identity);
    }
    if(identities.length)groups.push({record,identities});
  }
  if(!byDigest.size)return;
  const tx=await openTransaction(ARTIFACTS,'readonly'),finished=complete(tx),missing=new Set(),identities=[...byDigest.values()];
  // Handle transaction errors even if a request rejects first. Only IndexedDB
  // requests are awaited inside this snapshot; materialization/hashing happens
  // after it completes. Each window releases its rows/Blob handles promptly.
  finished.catch(()=>{});
  try{
    for(let offset=0;offset<identities.length;offset+=64)await Promise.all(identities.slice(offset,offset+64).map(async file=>{
      const row=await request(tx.objectStore(ARTIFACTS).get(file.artifactId));
      if(!row)missing.add(file.artifactId);
      else if(row.jobId!==jobId||row.sha256!==file.sha256||row.byteSize!==file.byteSize)throw storageError('Saved prompt context identity mismatch.','PROMPT_CONTEXT_INTEGRITY_FAILED');
    }));
    await finished;
  }catch(error){try{tx.abort();}catch{}await finished.catch(()=>{});throw error;}
  // A canonical preparation that defers its derived check to commit runs it
  // here, before the first context write outlives a refusal.
  if(missing.size&&beforeWrite)beforeWrite();
  // This set belongs only to this preparation. New saves re-read the store.
  // The existing writer still hashes, stores, reads back and rehashes new bytes.
  for(const {record,identities:required} of groups){
    if(!required.some(file=>missing.has(file.artifactId)))continue;
    const files=globalThis.closedLoopPromptEngine.materializePromptContextFiles(record,project);
    for(const file of files){const artifactId=promptContextArtifactId(jobId,file);if(!missing.has(artifactId))continue;await putArtifact({artifactId,jobId,blob:new Blob([file.text],{type:file.mediaType}),filename:file.filename,mediaType:file.mediaType,lineage:{kind:'PROMPT_CONTEXT',sha256:file.sha256}});missing.delete(artifactId);}
  }
  if(missing.size)throw storageError('Exact saved prompt context bytes are unavailable.','PROMPT_CONTEXT_INTEGRITY_FAILED');
}
async function persistPromptContextFiles(record,project){await persistPromptContextRecords([record],project);}
async function readPromptContextFile(record,jobId,path='context.json'){
  const file=(record.contextManifest?.promptContext?.attachments||[]).find(file=>file.path===path);
  if(!file)throw storageError('The instruction does not authorize this context file.','PROMPT_CONTEXT_NOT_AUTHORIZED');
  let stored;try{stored=await readArtifactRow(promptContextArtifactId(jobId,file),{allowOccurrenceSizeMismatch:true});}catch(error){if(!['ARTIFACT_BYTE_REFERENCE_INVALID','ARTIFACT_BYTES_UNAVAILABLE','ARTIFACT_LEGACY_BYTES_INVALID'].includes(error.code))throw error;throw storageError('Exact saved context bytes failed read-back verification.','PROMPT_CONTEXT_INTEGRITY_FAILED');}
  return verifyPromptContextFile(file,jobId,stored);
}
async function verifyPromptContextFile(file,jobId,stored){
  if(!stored||String(stored.jobId)!==String(jobId)||!(stored.blob instanceof Blob)||stored.blob.size!==file.byteSize||stored.sha256!==file.sha256||await observedArtifactDigest(stored)!==file.sha256)throw storageError('Exact saved context bytes failed read-back verification.','PROMPT_CONTEXT_INTEGRITY_FAILED');
  return {...file,blob:stored.blob};
}

// closed-loop-archive-profile/1: exact, uncompressed members with a fixed ZIP
// representation. Blob parts retain bounded reads even for large source files.
const handoffCrcTable=(()=>{const table=new Uint32Array(256);for(let i=0;i<256;i++){let crc=i;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);table[i]=crc;}return table;})();
// Inbound ZIP is a convenience transport, not the deterministic outbound
// profile. Only verified member bytes leave this isolated, read-only parser.
const inboundZipCp437="\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00a2\u00a3\u00a5\u20a7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u2310\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u2561\u2562\u2556\u2555\u2563\u2551\u2557\u255d\u255c\u255b\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u255e\u255f\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u2567\u2568\u2564\u2565\u2559\u2558\u2552\u2553\u256b\u256a\u2518\u250c\u2588\u2584\u258c\u2590\u2580\u03b1\u00df\u0393\u03c0\u03a3\u03c3\u00b5\u03c4\u03a6\u0398\u03a9\u03b4\u221e\u03c6\u03b5\u2229\u2261\u00b1\u2265\u2264\u2320\u2321\u00f7\u2248\u00b0\u2219\u00b7\u221a\u207f\u00b2\u25a0\u00a0";
function inboundArchiveError(message,code='INBOUND_ARCHIVE_INVALID'){return storageError(message,code);}
function inboundCrc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=handoffCrcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function inboundZipExtras(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),fields=new Map();
 for(let at=0;at<bytes.length;){if(at+4>bytes.length)throw inboundArchiveError('ZIP extra-field header is truncated.');const id=view.getUint16(at,true),size=view.getUint16(at+2,true);at+=4;if(at+size>bytes.length||fields.has(id))throw inboundArchiveError('ZIP extra fields are truncated or repeated.');const data=bytes.subarray(at,at+size);at+=size;
  if(!globalThis.closedLoopWorkflowSchema.INBOUND_RESPONSE_ARCHIVE_CONTRACT.supportedZipExtraFieldIds.includes(id))throw inboundArchiveError('The ZIP uses an unsupported extra-field interpretation. Use ordinary STORE or DEFLATE files, or select the original files separately.','INBOUND_ARCHIVE_UNSUPPORTED');
  if(id===0x000d&&size!==12)throw inboundArchiveError('UNIX link or device entries are prohibited.');
  if(id===0x756e){const v=new DataView(data.buffer,data.byteOffset,data.byteLength);if(size!==14||inboundCrc32(data.subarray(4))!==v.getUint32(0,true)||![0,0x8000].includes(v.getUint16(4,true)&0xf000)||v.getUint32(6,true)!==0)throw inboundArchiveError('ASi UNIX link or device entries are prohibited.');}
  fields.set(id,data);
 }
 return fields;
}
// Stage 01 intake only: Finder Compress (ditto) and Info-ZIP write UTF-8 names
// without general-purpose bit 11 or a Unicode-path extra. Such a name, when its
// bytes are valid UTF-8 and not plain ASCII, is read as UTF-8 exactly as stored;
// every other name keeps the flag, Unicode-path extra or CP437 reading.
function inboundZipUnflaggedUtf8(bytes,flags,extras,intake){
 if(!intake||flags&0x800||extras.has(0x7075)||!bytes.some(byte=>byte>=0x80))return null;
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{return null;}
}
function inboundZipName(bytes,flags,extras,intake=false){
 const unflaggedUtf8=inboundZipUnflaggedUtf8(bytes,flags,extras,intake);if(unflaggedUtf8!==null)return unflaggedUtf8;
 let name;try{name=flags&0x800?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes):Array.from(bytes,byte=>byte<128?String.fromCharCode(byte):inboundZipCp437[byte-128]).join('');}catch{throw inboundArchiveError('ZIP filename encoding is invalid.');}
 const unicode=extras.get(0x7075);if(unicode){if(unicode.length<5||unicode[0]!==1||new DataView(unicode.buffer,unicode.byteOffset,unicode.byteLength).getUint32(1,true)!==inboundCrc32(bytes))throw inboundArchiveError('ZIP Unicode filename metadata is inconsistent.');let alternate;try{alternate=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(unicode.subarray(5));}catch{throw inboundArchiveError('ZIP Unicode filename metadata is invalid.');}if(hash.pinnedNFC(name)!==hash.pinnedNFC(alternate))throw inboundArchiveError('ZIP filename interpretations are ambiguous.');}
 return name;
}
function inboundZip64(extra,requested){
 let at=0;const values={};for(const [key,needed,width]of requested){if(!needed)continue;if(!extra||at+width>extra.length)throw inboundArchiveError('Required ZIP64 size or offset is missing.');const v=new DataView(extra.buffer,extra.byteOffset,extra.byteLength),number=width===8?v.getBigUint64(at,true):BigInt(v.getUint32(at,true));if(number>BigInt(Number.MAX_SAFE_INTEGER))throw inboundArchiveError('ZIP64 value exceeds the supported safe size.','INBOUND_ARCHIVE_LIMIT');values[key]=Number(number);at+=width;}if(extra&&at!==extra.length)throw inboundArchiveError('ZIP64 metadata contains unexpected or conflicting size fields.');return values;
}
function validateInboundDeflate(bytes,expectedSize){
 // DecompressionStream does not expose consumed compressed length. Verify the
 // RFC1951 frame independently, including final-block consumption; native
 // decompression remains responsible for producing the actual returned bytes.
 let bit=0,produced=0;
 const read=count=>{if(bit+count>bytes.length*8)throw inboundArchiveError('DEFLATE bitstream is truncated.');let value=0;for(let n=0;n<count;n++,bit++)value|=((bytes[bit>>>3]>>>(bit&7))&1)<<n;return value;};
 const tree=lengths=>{const counts=new Uint16Array(16),tables=Array.from({length:16},()=>new Map());for(const length of lengths){if(!Number.isInteger(length)||length<0||length>15)throw inboundArchiveError('DEFLATE code length is invalid.');counts[length]++;}let code=0,left=1;const next=new Uint16Array(16);for(let width=1;width<=15;width++){left=(left<<1)-counts[width];if(left<0)throw inboundArchiveError('DEFLATE Huffman tree is oversubscribed.');code=(code+(width===1?0:counts[width-1]))<<1;next[width]=code;}lengths.forEach((length,symbol)=>{if(length)tables[length].set(next[length]++,symbol);});return tables;};
 const symbol=tables=>{let code=0;for(let width=1;width<=15;width++){code=(code<<1)|read(1);if(tables[width].has(code))return tables[width].get(code);}throw inboundArchiveError('DEFLATE symbol has no code.');};
 const lengthBase=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],lengthBits=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],distanceBase=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577],distanceBits=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
 const fixedLiteral=tree(Array.from({length:288},(_,i)=>i<144?8:i<256?9:i<280?7:8)),fixedDistance=tree(Array(32).fill(5));
 let last=false;
 while(!last){last=Boolean(read(1));const kind=read(2);if(kind===0){bit=(bit+7)&~7;const size=read(16),inverse=read(16);if((size^inverse)!==65535||bit+size*8>bytes.length*8)throw inboundArchiveError('DEFLATE stored block is malformed.');bit+=size*8;produced+=size;}
  else if(kind===1||kind===2){let literal,distance;if(kind===1){literal=fixedLiteral;distance=fixedDistance;}
   else{const literalCount=read(5)+257,distanceCount=read(5)+1,codeCount=read(4)+4,order=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15],lengths=Array(19).fill(0);if(literalCount>286)throw inboundArchiveError('DEFLATE literal table is invalid.');for(let i=0;i<codeCount;i++)lengths[order[i]]=read(3);const codes=tree(lengths),all=[];while(all.length<literalCount+distanceCount){const value=symbol(codes);if(value<16)all.push(value);else{if(value===16&&!all.length)throw inboundArchiveError('DEFLATE repeat has no preceding length.');const count=value===16?read(2)+3:value===17?read(3)+3:read(7)+11,repeat=value===16?all.at(-1):0;if(all.length+count>literalCount+distanceCount)throw inboundArchiveError('DEFLATE repeat exceeds its table.');for(let i=0;i<count;i++)all.push(repeat);}}if(!all[256])throw inboundArchiveError('DEFLATE end-of-block code is absent.');literal=tree(all.slice(0,literalCount));distance=tree(all.slice(literalCount));}
   for(;;){const value=symbol(literal);if(value<256)produced++;else if(value===256)break;else{if(value>285)throw inboundArchiveError('DEFLATE reserved length code is prohibited.');const index=value-257,length=lengthBase[index]+read(lengthBits[index]),distanceCode=symbol(distance);if(distanceCode>29)throw inboundArchiveError('DEFLATE reserved distance code is prohibited.');const back=distanceBase[distanceCode]+read(distanceBits[distanceCode]);if(back>produced)throw inboundArchiveError('DEFLATE distance precedes available output.');produced+=length;}if(produced>expectedSize)throw inboundArchiveError('DEFLATE expands beyond its declared member size.','INBOUND_ARCHIVE_LIMIT');}
  }else throw inboundArchiveError('DEFLATE reserved block type is prohibited.');
  if(produced>expectedSize)throw inboundArchiveError('DEFLATE expands beyond its declared member size.','INBOUND_ARCHIVE_LIMIT');
 }
 if(produced!==expectedSize||Math.ceil(bit/8)!==bytes.length)throw inboundArchiveError('DEFLATE size or final compressed-stream boundary is inconsistent.');
}
async function responseResourceLimitsForBinding({jobId,promptIdentity,stage}={}){
 const schema=globalThis.closedLoopWorkflowSchema;
 if(!promptIdentity)return schema.DEFAULT_RESOURCE_LIMITS;
 const project=await readProjectMetadata(jobId),prompt=project?.projectData?.generatedPrompts?.find(item=>String(item.instructionId||item.promptId||'')===String(promptIdentity.instructionId||''));
 if(!prompt||Number(prompt.stage)!==Number(stage))throw storageError('The response selection has no matching saved instruction. Its original bytes remain preserved; select the response for its original operation or issue a current instruction.','RESPONSE_STAGE_PROMPT_UNAVAILABLE');
 const identity={instructionId:prompt.instructionId||prompt.promptId,bodySha256:prompt.bodySha256||prompt.sha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature};
 if(hash.sha256Value(identity)!==hash.sha256Value(promptIdentity))throw storageError('The response selection no longer matches its saved instruction identity. Its original bytes remain preserved.','RESPONSE_STAGE_PROMPT_MISMATCH');
 return schema.responseResourceLimitsForPrompt(prompt);
}
// intake:true is the Stage 01 supplied-material listing. It differs from the
// returned-response path only where a supplied folder archive differs: empty
// directory entries are listed as structure, every member has the generic size
// bound, and a member that is itself a ZIP is flagged. All other checks and
// refusals are shared.
async function parseInboundArchive(blob,resourceLimits=globalThis.closedLoopWorkflowSchema.DEFAULT_RESOURCE_LIMITS,{intake=false}={}){
 const contract=globalThis.closedLoopWorkflowSchema.inboundResponseArchiveContractForLimits(resourceLimits),limits=contract?.limits;
 if(!limits||!contract.parserVersion)throw inboundArchiveError('Inbound archive contract is unavailable.','INBOUND_ARCHIVE_CONTRACT_UNAVAILABLE');
 if(!(blob instanceof Blob))throw new TypeError('Inbound archive bytes must be a Blob.');
 if(blob.size<22||blob.size>limits.maxArchiveBytes)throw inboundArchiveError('Archive size exceeds the published inbound transport bounds. Select the response and returned files separately.','INBOUND_ARCHIVE_LIMIT');
 const read=async(offset,size)=>{if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(size)||offset<0||size<0||offset+size>blob.size)throw inboundArchiveError('ZIP structure is truncated or outside the selected bytes.');return new Uint8Array(await hash.readWithDeadline(blob.slice(offset,offset+size).arrayBuffer(),'Reading inbound archive'));};
 const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tailOffset=Math.max(0,blob.size-65557),tail=await read(tailOffset,blob.size-tailOffset),tv=view(tail);let end=-1;
 for(let at=tail.length-22;at>=0;at--)if(tv.getUint32(at,true)===0x06054b50&&at+22+tv.getUint16(at+20,true)===tail.length){end=at;break;}
 if(end<0)throw inboundArchiveError('ZIP end directory is missing or has trailing data.');
 let count=tv.getUint16(end+10,true),centralSize=tv.getUint32(end+12,true),centralOffset=tv.getUint32(end+16,true),centralEnd=tailOffset+end;
 if(tv.getUint16(end+4,true)!==0||tv.getUint16(end+6,true)!==0||tv.getUint16(end+8,true)!==count)throw inboundArchiveError('Split-volume ZIP archives are unsupported.','INBOUND_ARCHIVE_UNSUPPORTED');
 const locator=centralEnd>=20?await read(centralEnd-20,20):null,lv=locator?view(locator):null;
 if(count===65535||centralSize===0xffffffff||centralOffset===0xffffffff||lv?.getUint32(0,true)===0x07064b50){if(!lv)throw inboundArchiveError('ZIP64 locator is missing.');if(lv.getUint32(0,true)!==0x07064b50||lv.getUint32(4,true)!==0||lv.getUint32(16,true)!==1)throw inboundArchiveError('ZIP64 locator is invalid.');const position=lv.getBigUint64(8,true);if(position>BigInt(Number.MAX_SAFE_INTEGER))throw inboundArchiveError('ZIP64 directory offset is excessive.','INBOUND_ARCHIVE_LIMIT');const bytes=await read(Number(position),56),v=view(bytes);if(v.getUint32(0,true)!==0x06064b50||v.getBigUint64(4,true)!==44n||v.getUint16(14,true)>45||v.getUint32(16,true)!==0||v.getUint32(20,true)!==0||v.getBigUint64(24,true)!==v.getBigUint64(32,true)||Number(position)+56!==centralEnd-20)throw inboundArchiveError('ZIP64 end directory is inconsistent.');const values=[v.getBigUint64(32,true),v.getBigUint64(40,true),v.getBigUint64(48,true)];if(values.some(value=>value>BigInt(Number.MAX_SAFE_INTEGER)))throw inboundArchiveError('ZIP64 directory values are excessive.','INBOUND_ARCHIVE_LIMIT');const expanded=values.map(Number);if(count!==65535&&count!==expanded[0]||centralSize!==0xffffffff&&centralSize!==expanded[1]||centralOffset!==0xffffffff&&centralOffset!==expanded[2])throw inboundArchiveError('ZIP64 and ordinary end-directory values disagree.');[count,centralSize,centralOffset]=expanded;centralEnd=Number(position);}
 if(count<1||count>limits.maxEntries||centralOffset+centralSize!==centralEnd)throw inboundArchiveError('ZIP member count or central-directory bounds are invalid.','INBOUND_ARCHIVE_LIMIT');
 const entries=[];let at=centralOffset,totalExpanded=0;
 for(let i=0;i<count;i++){const header=await read(at,46),v=view(header);if(v.getUint32(0,true)!==0x02014b50)throw inboundArchiveError('ZIP central-directory entry is invalid.');const needed=v.getUint16(6,true),flags=v.getUint16(8,true),method=v.getUint16(10,true),nameLength=v.getUint16(28,true),extraLength=v.getUint16(30,true),commentLength=v.getUint16(32,true),disk=v.getUint16(34,true),attributes=v.getUint32(38,true),madeBy=v.getUint16(4,true)>>>8;
  if(needed<10||needed>45||!contract.supportedCompressionMethods.includes(method)||(flags&~0x080e)!==0||method===0&&(flags&6)!==0)throw inboundArchiveError('ZIP encryption, flags, or compression method are unsupported.','INBOUND_ARCHIVE_UNSUPPORTED');
  const mode=attributes>>>16,type=mode&0xf000,special=(attributes&0x18)!==0||[3,19].includes(madeBy)&&type!==0&&type!==0x8000||![3,19].includes(madeBy)&&(attributes&0x440)!==0;if(special&&!intake)throw inboundArchiveError('Directory, link, device, or special ZIP entries are prohibited.');
  if(!nameLength||nameLength>limits.maxFilenameBytes||at+46+nameLength+extraLength+commentLength>centralEnd)throw inboundArchiveError('ZIP filename or metadata exceeds its bounds.','INBOUND_ARCHIVE_LIMIT');
  const metadata=await read(at+46,nameLength+extraLength+commentLength),nameBytes=metadata.subarray(0,nameLength),extras=inboundZipExtras(metadata.subarray(nameLength,nameLength+extraLength)),rawFilename=inboundZipName(nameBytes,flags,extras,intake),directory=intake&&nameBytes[nameLength-1]===0x2f;if(intake&&(directory?(attributes&0x08)!==0||([3,19].includes(madeBy)?type!==0&&type!==0x4000:(attributes&0x400)!==0)||v.getUint32(20,true)!==0||v.getUint32(24,true)!==0:special))throw inboundArchiveError('Directory, link, device, or special ZIP entries are prohibited.');let normalized;try{normalized=hash.normalizeFilename(directory?rawFilename.slice(0,-1):rawFilename,{allowPath:true});}catch(error){throw inboundArchiveError(error.message,'INBOUND_ARCHIVE_UNSAFE_PATH');}if(normalized.canonicalPath.split('/').length>limits.maxPathDepth)throw inboundArchiveError('Archive path depth exceeds the published bound.','INBOUND_ARCHIVE_LIMIT');
  const originalCompressed=v.getUint32(20,true),originalSize=v.getUint32(24,true),originalOffset=v.getUint32(42,true),zip64=inboundZip64(extras.get(1),[['byteSize',originalSize===0xffffffff,8],['compressedSize',originalCompressed===0xffffffff,8],['offset',originalOffset===0xffffffff,8],['disk',disk===65535,4]]),byteSize=zip64.byteSize??originalSize,compressedSize=zip64.compressedSize??originalCompressed,offset=zip64.offset??originalOffset;
  if((zip64.disk??disk)!==0)throw inboundArchiveError('Split-volume member is unsupported.','INBOUND_ARCHIVE_UNSUPPORTED');
  const max=intake?limits.maxEntryBytes:globalThis.closedLoopWorkflowSchema.inboundResponseMemberByteLimit(contract,normalized.canonicalPath);
  if(byteSize>max||compressedSize>limits.maxArchiveBytes||byteSize>Math.max(1,compressedSize)*limits.maxCompressionRatio||method===0&&compressedSize!==byteSize||(totalExpanded+=byteSize)>limits.maxExpandedBytes)throw inboundArchiveError('ZIP member size, expansion, or compression ratio exceeds the published bound.','INBOUND_ARCHIVE_LIMIT');
  entries.push({rawFilename,canonicalPath:normalized.canonicalPath+(directory?'/':''),directory,nameBytes,flags,method,needed,modTime:v.getUint16(12,true),modDate:v.getUint16(14,true),crc32:v.getUint32(16,true),byteSize,compressedSize,offset});at+=46+nameLength+extraLength+commentLength;
 }
 if(at!==centralEnd)throw inboundArchiveError('ZIP contains unlisted central-directory data.');
 try{if(!intake){hash.normalizeFilenameSet(entries.map(entry=>entry.rawFilename));}else{hash.normalizeFilenameSet(entries.filter(entry=>!entry.directory).map(entry=>entry.rawFilename));const key=path=>hash.normalizeFilename(path,{allowPath:true}).caseFoldCollisionKey,directoryKeys=entries.filter(entry=>entry.directory).map(entry=>key(entry.canonicalPath.slice(0,-1))),fileKeys=new Set(entries.filter(entry=>!entry.directory).map(entry=>key(entry.rawFilename)));if(new Set(directoryKeys).size!==directoryKeys.length)throw new Error('DUPLICATE_CANONICAL_PATH: selected package paths collide.');if(directoryKeys.some(path=>fileKeys.has(path)))throw new Error('EXTRACTION_TARGET_PATH_COLLISION: a selected path is both a file and a directory.');}}catch(error){throw inboundArchiveError(error.message,'INBOUND_ARCHIVE_PATH_COLLISION');}
 const sorted=[...entries].sort((a,b)=>a.offset-b.offset);if(sorted[0].offset!==0)throw inboundArchiveError('ZIP prefix or self-extracting content is unsupported.','INBOUND_ARCHIVE_UNSUPPORTED');
 for(let i=0;i<sorted.length;i++){const entry=sorted[i],boundary=sorted[i+1]?.offset??centralOffset,header=await read(entry.offset,30),v=view(header);if(v.getUint32(0,true)!==0x04034b50||v.getUint16(4,true)!==entry.needed||v.getUint16(6,true)!==entry.flags||v.getUint16(8,true)!==entry.method||v.getUint16(10,true)!==entry.modTime||v.getUint16(12,true)!==entry.modDate)throw inboundArchiveError('ZIP local and central headers disagree.');const nameLength=v.getUint16(26,true),extraLength=v.getUint16(28,true),metadata=await read(entry.offset+30,nameLength+extraLength),name=metadata.subarray(0,nameLength),extras=inboundZipExtras(metadata.subarray(nameLength));if(name.length!==entry.nameBytes.length||name.some((byte,index)=>byte!==entry.nameBytes[index])||inboundZipName(name,entry.flags,extras,intake)!==entry.rawFilename)throw inboundArchiveError('ZIP local and central filenames disagree.');
  const originalCompressed=v.getUint32(18,true),originalSize=v.getUint32(22,true),zip64=inboundZip64(extras.get(1),[['byteSize',originalSize===0xffffffff,8],['compressedSize',originalCompressed===0xffffffff,8]]),size=zip64.byteSize??originalSize,compressedSize=zip64.compressedSize??originalCompressed,crc=v.getUint32(14,true),descriptor=Boolean(entry.flags&8);if(descriptor?(![0,entry.byteSize].includes(size)||![0,entry.compressedSize].includes(compressedSize)||![0,entry.crc32].includes(crc)):(size!==entry.byteSize||compressedSize!==entry.compressedSize||crc!==entry.crc32))throw inboundArchiveError('ZIP local member identity disagrees with the directory.');
  entry.dataOffset=entry.offset+30+nameLength+extraLength;const dataEnd=entry.dataOffset+entry.compressedSize;if(dataEnd>boundary)throw inboundArchiveError('ZIP member data overlaps another entry.');
  if(descriptor){const remaining=boundary-dataEnd;if(![12,16,20,24].includes(remaining))throw inboundArchiveError('ZIP data descriptor length is invalid.');const data=await read(dataEnd,remaining),dv=view(data),hasSignature=remaining===16||remaining===24,base=hasSignature?4:0,wide=remaining>=20;if(hasSignature&&dv.getUint32(0,true)!==0x08074b50||dv.getUint32(base,true)!==entry.crc32||(wide?dv.getBigUint64(base+4,true)!==BigInt(entry.compressedSize)||dv.getBigUint64(base+12,true)!==BigInt(entry.byteSize):dv.getUint32(base+4,true)!==entry.compressedSize||dv.getUint32(base+8,true)!==entry.byteSize))throw inboundArchiveError('ZIP data descriptor disagrees with the directory.');}
  else if(dataEnd!==boundary)throw inboundArchiveError('ZIP has unlisted bytes between its members.');
 }
 const members=[];
 for(const entry of entries){const compressed=blob.slice(entry.dataOffset,entry.dataOffset+entry.compressedSize);let output=entry.directory?new Blob([]):compressed;
  if(entry.method===8&&!entry.directory){const compressedBytes=new Uint8Array(await hash.readWithDeadline(compressed.arrayBuffer(),'Reading compressed archive member'));validateInboundDeflate(compressedBytes,entry.byteSize);let stream;try{stream=compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{throw inboundArchiveError('This browser cannot decode DEFLATE ZIP members in its isolated parser. Select the response and returned files separately.','INBOUND_ARCHIVE_DECOMPRESSION_UNAVAILABLE');}const reader=stream.getReader(),parts=[];let size=0;try{for(;;){const {done,value}=await hash.readWithDeadline(reader.read(),'Expanding archive member');if(done)break;if((size+=value.byteLength)>entry.byteSize)throw inboundArchiveError('ZIP member expansion exceeded its declared size.','INBOUND_ARCHIVE_LIMIT');parts.push(value);}}catch(error){void reader.cancel().catch(()=>{});if(error?.code)throw error;throw inboundArchiveError('ZIP compressed member could not be decoded.');}finally{reader.releaseLock();}if(size!==entry.byteSize)throw inboundArchiveError('ZIP expanded member length is inconsistent.');output=new Blob(parts);}
  let crc=0xffffffff,leading=0;const digest=hash.createSha256();for(let offset=0;offset<output.size;offset+=65536){const bytes=new Uint8Array(await hash.readWithDeadline(output.slice(offset,offset+65536).arrayBuffer(),'Verifying archive member'));if(offset===0&&bytes.length>=4)leading=(bytes[0]|bytes[1]<<8|bytes[2]<<16|bytes[3]<<24)>>>0;digest.update(bytes);for(const byte of bytes)crc=handoffCrcTable[(crc^byte)&255]^(crc>>>8);}if(((crc^0xffffffff)>>>0)!==entry.crc32)throw inboundArchiveError('ZIP member CRC does not match its actual bytes.','INBOUND_ARCHIVE_CRC_MISMATCH');members.push({rawFilename:entry.rawFilename,canonicalPath:entry.canonicalPath,byteSize:output.size,sha256:digest.digest(),crc32:entry.crc32,compressionMethod:entry.method,blob:output,...(intake?{kind:entry.directory?'DIRECTORY':'FILE',nestedArchive:[0x04034b50,0x06054b50,0x06064b50,0x07064b50].includes(leading)}:{})});
 }
 return {archive:{parserVersion:contract.parserVersion,sha256:await hash.sha256Bytes(blob),byteSize:blob.size,mediaType:'application/zip'},members};
}
async function extractInboundArchive(blob,binding={}){
 const resourceLimits=await responseResourceLimitsForBinding(binding),intake=binding?.intake===true;
 if(STORE_WORKER||typeof document==='undefined'&&typeof globalThis.openStorageTransaction==='function')return parseInboundArchive(blob,resourceLimits,...(intake?[{intake}]:[]));
 if(!useStoreWorker())throw inboundArchiveError('Isolated archive parsing is unavailable in this browser. Select response.json and the returned files separately.','INBOUND_ARCHIVE_WORKER_UNAVAILABLE');
 const contract=globalThis.closedLoopWorkflowSchema.inboundResponseArchiveContractForLimits(resourceLimits);
 if(!(blob instanceof Blob)||blob.size>contract.limits.maxArchiveBytes)throw inboundArchiveError('Archive bytes exceed the published input bound.','INBOUND_ARCHIVE_LIMIT');
 return new Promise((resolve,reject)=>{const url=new URL(STORE_SCRIPT_URL);url.searchParams.set('storeWorker','1');url.searchParams.set('archiveParser','1');url.searchParams.set('storeContext',STORE_CONTEXT_ID);const operationId=crypto.randomUUID();let worker,timer,settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);worker?.terminate();error?reject(Object.assign(error,{existingProjectsUnchanged:true})):resolve(value);};try{worker=new Worker(url.href);timer=setTimeout(()=>finish(inboundArchiveError('Isolated archive parsing timed out. The selected original and project are unchanged. Select the files separately or retry with a supported archive.','INBOUND_ARCHIVE_WORKER_TIMEOUT')),contract.limits.workerTimeoutMs);worker.onerror=event=>finish(inboundArchiveError(event?.message||'Isolated archive parser stopped.','INBOUND_ARCHIVE_WORKER_FAILED'));worker.onmessageerror=()=>finish(inboundArchiveError('Isolated archive parser returned unreadable data.','INBOUND_ARCHIVE_WORKER_FAILED'));worker.onmessage=event=>{const message=event.data||{};if(message.operationId!==operationId||message.buildIdentity!==STORE_BUILD_ID)return finish(inboundArchiveError('Isolated archive parser identity did not match the request.','INBOUND_ARCHIVE_WORKER_FAILED'));if(!message.ok)return finish(Object.assign(new Error(message.error?.message||'Archive parsing failed.'),{code:message.error?.code||'INBOUND_ARCHIVE_INVALID'}));const result=message.archiveResult;if(result?.archive?.parserVersion!==contract.parserVersion||result.archive.byteSize!==blob.size||result.archive.mediaType!=='application/zip'||!/^[a-f0-9]{64}$/.test(String(result.archive.sha256))||!Array.isArray(result.members)||!result.members.length||result.members.length>contract.limits.maxEntries||result.members.some(member=>!member||typeof member.rawFilename!=='string'||typeof member.canonicalPath!=='string'||!(member.blob instanceof Blob)||!Number.isSafeInteger(member.byteSize)||member.byteSize!==member.blob.size||member.byteSize>(intake?contract.limits.maxEntryBytes:globalThis.closedLoopWorkflowSchema.inboundResponseMemberByteLimit(contract,member.canonicalPath))||!/^[a-f0-9]{64}$/.test(String(member.sha256))||!Number.isInteger(member.crc32)||member.crc32<0||member.crc32>0xffffffff||!contract.supportedCompressionMethods.includes(member.compressionMethod)))return finish(inboundArchiveError('Isolated archive parser returned an invalid result.','INBOUND_ARCHIVE_WORKER_FAILED'));finish(null,result);};worker.postMessage({operationId,method:'EXTRACT_INBOUND_ARCHIVE',args:intake?[blob,resourceLimits,{intake}]:[blob,resourceLimits],buildIdentity:STORE_BUILD_ID});}catch(error){finish(error);}});
}

async function handoffArchive(members,crc32ByBlob){
  const encoder=new TextEncoder(),seen=[new Set(),new Set(),new Set()],entries=[];
  for(const member of members){
    const normalized=hash.normalizeFilename(member.canonicalPath,{allowPath:true});
    if(normalized.canonicalPath!==member.canonicalPath)throw storageError('A handoff member path is not canonical.','HANDOFF_PATH_NOT_CANONICAL');
    hash.filenameCollisionKeys(member.canonicalPath).forEach((key,index)=>{if(seen[index].has(key))throw storageError('Handoff member paths collide.','HANDOFF_PATH_COLLISION');seen[index].add(key);});
    const name=encoder.encode(member.canonicalPath);
    if(name.length>65535||member.blob.size>=0xffffffff)throw storageError('This handoff exceeds the supported ZIP transport size. Export a smaller authorized package.','HANDOFF_ARCHIVE_LIMIT');
    entries.push({...member,name});
  }
  if(entries.length>=65535)throw storageError('This handoff has too many members.','HANDOFF_ARCHIVE_LIMIT');
  entries.sort((left,right)=>{const a=left.name,b=right.name;for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];return a.length-b.length;});
  const table=handoffCrcTable;
  const parts=[],central=[];let offset=0,centralSize=0;
  for(const entry of entries){
    let crc=crc32ByBlob?.get(entry.blob);
    if(crc===undefined){crc=0xffffffff;for(let pos=0;pos<entry.blob.size;pos+=65536){const bytes=new Uint8Array(await hash.readWithDeadline(entry.blob.slice(pos,pos+65536).arrayBuffer(),'Reading handoff file'));for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);}crc=(crc^0xffffffff)>>>0;}
    const local=new Uint8Array(30+entry.name.length),lv=new DataView(local.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(12,33,true);lv.setUint32(14,crc,true);lv.setUint32(18,entry.blob.size,true);lv.setUint32(22,entry.blob.size,true);lv.setUint16(26,entry.name.length,true);local.set(entry.name,30);
    const directory=new Uint8Array(46+entry.name.length),dv=new DataView(directory.buffer);
    dv.setUint32(0,0x02014b50,true);dv.setUint16(4,20,true);dv.setUint16(6,20,true);dv.setUint16(8,0x800,true);dv.setUint16(14,33,true);dv.setUint32(16,crc,true);dv.setUint32(20,entry.blob.size,true);dv.setUint32(24,entry.blob.size,true);dv.setUint16(28,entry.name.length,true);dv.setUint32(42,offset,true);directory.set(entry.name,46);
    parts.push(local,entry.blob);central.push(directory);offset+=local.length+entry.blob.size;centralSize+=directory.length;
    if(offset+centralSize+22>=0xffffffff)throw storageError('This handoff exceeds the supported ZIP transport size.','HANDOFF_ARCHIVE_LIMIT');
  }
  const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
  return new Blob([...parts,...central,end],{type:'application/zip'});
}

// Byte observations are separate from disclosure authority. A marker is a
// potential credential indicator; only the human/schema owner can resolve a
// harmless example, and an actual CREDENTIAL_SECRET classification never can.
async function scanHandoffMembers(members,{crc32ByBlob=null}={}){
  const contract=globalThis.closedLoopWorkflowSchema?.HANDOFF_SECRET_SCAN_CONTRACT;
  if(!contract?.version||!Array.isArray(contract.patterns)||!contract.patterns.length)throw storageError('The handoff byte-scan contract is unavailable.','HANDOFF_SCAN_CONTRACT_UNAVAILABLE');
  const signatures=[];
  for(const rule of contract.patterns){
    if(typeof rule.ruleId!=='string'||!rule.ruleId||typeof rule.asciiPattern!=='string'||!rule.asciiPattern||/[^\x00-\x7f]/.test(rule.asciiPattern))throw storageError('The handoff byte-scan contract is invalid.','HANDOFF_SCAN_CONTRACT_UNAVAILABLE');
    const ascii=new TextEncoder().encode(rule.asciiPattern),little=new Uint8Array(ascii.length*2),big=new Uint8Array(ascii.length*2);for(let i=0;i<ascii.length;i++){little[i*2]=ascii[i];big[i*2+1]=ascii[i];}
    for(const bytes of [ascii,little,big])signatures.push({ruleId:rule.ruleId,bytes});
  }
  const overlap=Math.max(...signatures.map(rule=>rule.bytes.length))-1,findings=[];
  for(const member of members){
    const found=new Map();let carry=new Uint8Array(),crc=0xffffffff;
    for(let offset=0;offset<member.blob.size;offset+=65536){
      const next=new Uint8Array(await hash.readWithDeadline(member.blob.slice(offset,offset+65536).arrayBuffer(),'Inspecting outbound file bytes')),bytes=new Uint8Array(carry.length+next.length);bytes.set(carry);bytes.set(next,carry.length);const start=offset-carry.length;
      if(crc32ByBlob)for(const byte of next)crc=handoffCrcTable[(crc^byte)&255]^(crc>>>8);
      for(const rule of signatures){
        if(found.has(rule.ruleId)&&found.get(rule.ruleId)<start)continue;
        let at=bytes.indexOf(rule.bytes[0]);
        while(at>=0&&at+rule.bytes.length<=bytes.length){let match=true;for(let index=1;index<rule.bytes.length;index++)if(bytes[at+index]!==rule.bytes[index]){match=false;break;}if(match){const absolute=start+at;if(!found.has(rule.ruleId)||absolute<found.get(rule.ruleId))found.set(rule.ruleId,absolute);break;}at=bytes.indexOf(rule.bytes[0],at+1);}
      }
      carry=bytes.slice(Math.max(0,bytes.length-overlap));
    }
    if(crc32ByBlob)crc32ByBlob.set(member.blob,(crc^0xffffffff)>>>0);
    for(const [ruleId,offset]of found)findings.push({ruleId,canonicalPath:member.canonicalPath,offset});
  }
  return {credentialSecretDetected:findings.length>0,findings};
}
// An execution package reads its project cold once, as a public read, and
// keeps that read's complete physical sources (storage identity and private
// copies of the stored row and journal), the identity it returned, the
// artifacts whose custody it observed and the validators it ran under. A later
// staleness read compares a fresh physical read of both sources with those
// copies: equal sources under unchanged validators and digest primitives verify
// and observe exactly as the first read did, so only the custody observation
// is repeated. Any difference, a migrated or partial read, unavailable
// validators or retained run context to rehydrate takes the cold public read,
// which refuses, quarantines and releases proofs as before.
// A guarded first digest authenticates the private row to which the staleness
// read compares fresh storage. After any unguarded first digest, staleness
// verification also hashes the freshly read row before any review or archive
// can leave the store.
async function readPackageProject(jobId,source){
  // readProjectMetadata records the validators of its synchronous checks.
  const project=await readProjectMetadata(jobId,null,null,source);
  if(project)await observeProjectArtifactCustody(project);
  if(!project||source.current!==true||!source.validators)return project;
  const identity={revision:project.revision,projectSha256:project.projectSha256,historyActivationId:project.historyActivationId};
  source.current=Object.values(identity).every(value=>value===undefined||value===null||['string','number'].includes(typeof value))&&!(project.projectData?.generatedPrompts||[]).some(record=>globalThis.closedLoopPromptEngine.requiresRetainedRunContext(record))&&rootValidatorsUnchanged(source.validators);
  const artifactIds=observedCustodyArtifacts.get(project);if(!Array.isArray(artifactIds))source.current=false;
  source.identity=identity;source.artifactIds=source.current?[...artifactIds]:null;
  return project;
}
async function rereadPackageProject(jobId,source,{verifyBytes=true}={}){
  if(source?.current===true&&source.validators&&rootValidatorsUnchanged(source.validators)){
    // As a public read: release a one-use proof; a root certificate survives.
    if(!durableCommitRead(jobId))recentOperationalCommitRead=null;
    let sources=null;const tx=await openTransaction([PROJECTS,META],'readonly');
    try{sources=await readPhysicalProjectSources(tx,jobId);await complete(tx);}catch{try{tx.abort();}catch{}sources=null;}
    if(!durableCommitRead(jobId))recentOperationalCommitRead=null;
    // An IndexedDB read spanned awaits. Recheck before exposing either private
    // source to reflection, even when a subsequently restored native would pass.
    const certificate=packageBaseFor(source);
    let unchanged=Boolean(sources?.row)&&hash.canonicalDigestScopeMatches(source.validators.scope,null)&&physicalSourcesUnchanged(source.storage,sources.storage)&&(certificate?.digest?packageRowMatches(source.validators.scope,certificate.row,sources.row):certificate&&verifiedValuesEqual(certificate.row,sources.row))&&verifiedValuesEqual(source.journal,sources.journal);
    // This read's own digest of the stored row bytes, independent of the first read's.
    if(unchanged&&verifyBytes&&certificate?.digest!==sources.row.projectSha256){let computed=null;try{computed=await hash.sha256Chunks(hash.canonicalChunks(canonicalProject(sources.row.project)));}catch{computed=null;}unchanged=computed!==null&&computed===sources.row.projectSha256;}
    if(unchanged&&rootValidatorsUnchanged(source.validators)){
      // The custody observation of a cold read of these sources, in its order.
      const nextPublicBase=verifyBytes&&certificate&&certificate.digest===sources.row.projectSha256?{...certificate,journal:source.journal,storage:source.storage,validators:source.validators}:null;
      forgetArtifactCustody(jobId);
      for(const artifactId of source.artifactIds){try{await getArtifact(artifactId);}catch(error){if(!CUSTODY_UNAVAILABLE_CODES.includes(error.code))throw error;}}
      if(nextPublicBase)lastPackageBaseRead=nextPublicBase;
      return {...source.identity};
    }
  }
  return readProject(jobId);
}
async function buildExecutionPackage({project=null,jobId=null,stage,operation=null,testIds=[],productId=null,runId=null,reviewerAliasContext=null,instructionId=null}={}, {reviewOnly=false,memberPath=null,retainRequest=null}={}){
  if(!project&&jobId)project=await readProject(jobId);
  if(!project||typeof project!=='object')throw new Error('A canonical project is required for an execution package.');
  const engine=globalThis.closedLoopWorkflowEngine,promptEngine=globalThis.closedLoopPromptEngine,canonicalJobId=projectIdentity(project);if(jobId&&String(jobId)!==canonicalJobId)throw storageError(`Execution-package job ${jobId} does not match canonical project ${canonicalJobId}.`,'EXECUTION_PACKAGE_JOB_MISMATCH');
  const packageSource={__proto__:null},activeProject=await readPackageProject(canonicalJobId,packageSource);
  if(!activeProject||Number(activeProject.revision||0)!==Number(project.revision||0)||(activeProject.historyActivationId||null)!==(project.historyActivationId||null)||project.projectSha256&&activeProject.projectSha256!==project.projectSha256)throw storageError('The project changed before its handoff could be prepared. Open the current version and export again.','EXECUTION_PACKAGE_VERSION_STALE');
  project=activeProject;
  const normalizedStage=Number(stage),normalizedOperation=String(operation||globalThis.closedLoopWorkflowSchema?.STAGE_CONTRACTS?.[normalizedStage]?.operations?.[0]||'COMPLETE'),normalizedRunId=runId?String(runId):null,ids=[...new Set(testIds.map(String).filter(Boolean))];
  project=engine.stageContext(project,normalizedStage);
  if(!promptEngine?.responseContractDescriptor)throw storageError('The prompt authority is unavailable for execution-package construction.','EXECUTION_PACKAGE_PROMPT_AUTHORITY_UNAVAILABLE');
  const prompts=(project.projectData?.generatedPrompts||[]).filter(record=>Number(record?.stage)===normalizedStage&&!record?.invalidatedBy&&String(record?.operation||'COMPLETE')===normalizedOperation&&String(record?.promptEngineVersion||'')===String(promptEngine.versionFor?.(normalizedStage,normalizedOperation)||promptEngine.version||''));
  const lanePrompts=prompts.filter(record=>!normalizedRunId||String(record?.scope?.runId||'')===normalizedRunId),selectedPrompt=instructionId?lanePrompts.find(record=>String(record?.instructionId||record?.promptId||'')===String(instructionId)):lanePrompts.at(-1);
  if(selectedPrompt&&(selectedPrompt.historyActivationId||null)!==(project.historyActivationId||null))throw storageError('This handoff belongs to an earlier project activation. Export a fresh instruction.','EXECUTION_PACKAGE_VERSION_STALE');
  if(!selectedPrompt)throw storageError('Save the current controlling instruction before preparing this execution package. No current saved instruction exists for this exact stage, operation, and run lane.','EXECUTION_PACKAGE_CURRENT_PROMPT_REQUIRED');
  // Caller selections cannot add information outside the saved handoff contract.
  const permittedTestIds=new Set((selectedPrompt.contextManifest?.readCollections?.tests||[]).map(row=>String(row.id)));
  if(ids.some(id=>!permittedTestIds.has(id)))throw storageError('A selected test is outside this instruction. Export the current stage again.','EXECUTION_PACKAGE_CONTEXT_MISMATCH');
  const promptAliases=Array.isArray(selectedPrompt.contextManifest?.blindAliasMap)?selectedPrompt.contextManifest.blindAliasMap:[],providedAlias=reviewerAliasContext&&typeof reviewerAliasContext==='object'?reviewerAliasContext:null;
  if(providedAlias&&!promptAliases.some(entry=>hash.sha256Value(entry)===hash.sha256Value(providedAlias)))throw storageError('The review identity is outside this instruction. Export the current stage again.','EXECUTION_PACKAGE_CONTEXT_MISMATCH');
  if(selectedPrompt.transportBindingRequired&&Number(selectedPrompt.scope?.projectRevision)!==Number(project.revision))throw storageError('The saved handoff belongs to another project revision. Export a new instruction.','EXECUTION_PACKAGE_REVISION_STALE');
  const exactPrompt=String(selectedPrompt.prompt||'');if(!exactPrompt)throw storageError('The saved controlling instruction has no exact prompt text.','EXECUTION_PACKAGE_PROMPT_TEXT_MISSING');
  const fullTextSha256=hash.sha256Text(exactPrompt);if(String(selectedPrompt.bodySha256||'')!==fullTextSha256||String(selectedPrompt.fullTextSha256||'')!==fullTextSha256)throw storageError('The saved controlling instruction text no longer matches its recorded identity.','EXECUTION_PACKAGE_PROMPT_IDENTITY_MISMATCH');
  const responseContract=promptEngine.responseContractDescriptor(normalizedStage,normalizedOperation,{comparisonMaterialityBinding:selectedPrompt.contextManifest?.comparisonMaterialityBinding||null}),contractSha256=hash.sha256Value(responseContract);if(String(selectedPrompt.contractSha256||'')!==contractSha256)throw storageError('The saved controlling instruction response contract is stale. Save the current instruction again before preparing the package.','EXECUTION_PACKAGE_CONTRACT_STALE');
  if(normalizedRunId&&String(selectedPrompt.scope?.runId||'')!==normalizedRunId)throw storageError('The saved controlling instruction is bound to a different run lane.','EXECUTION_PACKAGE_RUN_MISMATCH');
  const plan=engine.executionHandoff(project,{stage:normalizedStage,operation:normalizedOperation,testIds:ids,runIds:normalizedRunId?[normalizedRunId]:null,scope:selectedPrompt.scope,comparisonMaterialityBinding:selectedPrompt.contextManifest?.comparisonMaterialityBinding||null,deferredDefinitionCorrectionTarget:selectedPrompt.contextManifest?.deferredDefinitionCorrectionTarget||null}),artifactIds=[...new Set(plan.send.map(x=>String(x.artifactId||'')).filter(Boolean))],artifactEntries=[],fileContents=new WeakMap();
  for(const artifactId of artifactIds){const canonical=engine.records(project,'artifacts').find(r=>engine.recordId(r,'artifacts')===artifactId&&engine.isActiveRecord(r));if(!canonical)throw storageError(`Execution-package artifact ${artifactId} is not current canonical state.`,'EXECUTION_PACKAGE_ARTIFACT_STALE');const row=await getArtifact(artifactId);if(!row||String(row.jobId)!==canonicalJobId)throw storageError(`Execution-package artifact ${artifactId} has no stored bytes for ${canonicalJobId}.`,'EXECUTION_PACKAGE_BYTES_MISSING');const sha256=await observedArtifactDigest(row),byteSize=row.blob.size,expectedSha=String(engine.recordValue(canonical,'SHA256')||''),expectedSize=Number(engine.recordValue(canonical,'BYTE_SIZE'));if(sha256!==expectedSha||byteSize!==expectedSize)throw storageError(`Execution-package artifact ${artifactId} failed byte identity verification.`,'EXECUTION_PACKAGE_ARTIFACT_MISMATCH');artifactEntries.push({artifactId,filename:String(engine.recordValue(canonical,'FILENAME')||row.filename||artifactId),mediaType:String(row.mediaType||'application/octet-stream'),byteSize,sha256,role:String(engine.recordValue(canonical,'ROLE')||'AUTHORIZED_INPUT'),disclosureClassification:String(engine.recordValue(canonical,'DISCLOSURE_CLASSIFICATION')||'UNKNOWN'),base64:''});fileContents.set(artifactEntries.at(-1),{property:'base64',encoding:'base64',blob:row.blob});}
  const tests=engine.records(project,'tests').filter(t=>ids.includes(engine.recordId(t,'tests'))).map(t=>({testId:engine.recordId(t,'tests'),requirementId:String(engine.recordValue(t,'REQ_ID')||t.relationships?.REQ_ID||''),fields:clone(t.fields||{}),relationships:clone(t.relationships||{})}));
  const aliasEntries=promptAliases,reviewerAlias=String(providedAlias?.alias||providedAlias?.reviewerAlias||aliasEntries[0]?.alias||aliasEntries[0]?.reviewerAlias||'').trim()||null,publicIdentity=value=>{const text=String(value??'');const match=aliasEntries.find(entry=>String(entry.canonicalId||'')===text);return match?String(match.alias):value;},publicScope=Object.fromEntries(Object.entries(selectedPrompt.scope||{}).map(([key,value])=>[key,publicIdentity(value)]));
  const instruction={instructionId:String(selectedPrompt.instructionId||selectedPrompt.promptId||''),promptEngineVersion:String(selectedPrompt.promptEngineVersion||''),bodySha256:String(selectedPrompt.bodySha256||selectedPrompt.sha256||''),contractSha256:String(selectedPrompt.contractSha256||''),contextSignature:String(selectedPrompt.contextSignature||''),scope:clone(publicScope),fullTextSha256,text:exactPrompt};
  const promptFileManifest=promptEngine.promptFileManifest(selectedPrompt),manifest={externalChatLauncher:clone(promptFileManifest.externalChatLauncher),userTransferConformity:clone(promptFileManifest.userTransferConformity),...(promptFileManifest.comparisonMaterialityBinding?{comparisonMaterialityBinding:clone(promptFileManifest.comparisonMaterialityBinding)}:{}),...(promptFileManifest.deferredExecutionBinding?{deferredExecutionBinding:clone(promptFileManifest.deferredExecutionBinding)}:{}),...(promptFileManifest.deferredDefinitionCompatibilityContractVersion?{deferredDefinitionCompatibilityContractVersion:promptFileManifest.deferredDefinitionCompatibilityContractVersion,contextManifest:clone(promptFileManifest.contextManifest||{}),...(promptFileManifest.deferredDefinitionCorrectionTarget?{deferredDefinitionCorrectionTarget:clone(promptFileManifest.deferredDefinitionCorrectionTarget)}:{})}:{}),scope:clone(promptFileManifest.scope),historyActivationId:selectedPrompt.historyActivationId||null,contractProfileId:promptFileManifest.contractProfileId,promptIdentity:promptFileManifest.promptIdentity,packageId:promptFileManifest.packageId||null,operationReservationId:promptFileManifest.operationReservationId||null,challengeNonce:promptFileManifest.challengeNonce||null,targetSlot:promptFileManifest.targetSlot||null,reservationRevision:promptFileManifest.reservationRevision??null,schema:'closed-loop-handoff-container/1',verificationPackageSchema:'closed-loop-verification-package/1',archiveProfile:'closed-loop-archive-profile/1',workflow:project.workflow,projectSchema:project.schema,responseSchema:globalThis.closedLoopWorkflowSchema?.RESPONSE_SCHEMA,jobId:canonicalJobId,stage:normalizedStage,operation:normalizedOperation,runId:publicIdentity(normalizedRunId),reviewerAlias,productId:publicIdentity(selectedPrompt.scope?.productId||null),testIds:ids,instructionId:instruction.instructionId,instructionFullTextSha256:fullTextSha256,responseContractSha256:contractSha256,artifacts:artifactEntries.map(({base64,...x})=>x),attachmentSlots:clone(promptFileManifest.attachmentSlots),handoff:clone(promptEngine.fileHandoff(selectedPrompt,plan))};
  const contextFiles=[];for(const identity of promptFileManifest.contextFiles){const file=await readPromptContextFile(selectedPrompt,canonicalJobId,identity.path);contextFiles.push({...identity,text:''});fileContents.set(contextFiles.at(-1),{property:'text',encoding:'utf8',blob:file.blob});}manifest.contextFiles=promptFileManifest.contextFiles;
  if(typeof engine.handoffDisclosureClassification!=='function')throw storageError('The current disclosure classification authority is unavailable.','HANDOFF_AUTHORITY_UNAVAILABLE');
  const classification=authority=>engine.handoffDisclosureClassification(activeProject,selectedPrompt,{authority});
  const members=[],addMember=(canonicalPath,blob,identity)=>{members.push({canonicalPath,blob,...identity,byteSize:blob.size,hashAlgorithm:'SHA-256',required:true});};
  addMember('instruction.txt',new Blob([exactPrompt],{type:'text/plain;charset=utf-8'}),{artifactId:instruction.instructionId,filename:'instruction.txt',role:'AUTHORITATIVE_INSTRUCTION',authority:'APPLICATION_INSTRUCTION',availability:'BYTES_PERSISTED_AND_VERIFIED',sha256:fullTextSha256,mediaType:'text/plain',disclosureClassification:classification('APPLICATION_INSTRUCTION')});
  for(const identity of contextFiles)addMember(identity.path,fileContents.get(identity).blob,{artifactId:promptContextArtifactId(canonicalJobId,identity),filename:identity.filename||identity.path,role:'PROMPT_CONTEXT',authority:'APPLICATION_CONTEXT',availability:'BYTES_PERSISTED_AND_VERIFIED',sha256:identity.sha256,mediaType:identity.mediaType,disclosureClassification:classification('APPLICATION_CONTEXT')});
  for(const entry of artifactEntries){const identity=hash.normalizeFilename(entry.filename,{allowPath:true});addMember(hash.normalizeFilename(`artifacts/${entry.artifactId}/${identity.canonicalPath}`,{allowPath:true}).canonicalPath,fileContents.get(entry).blob,{artifactId:entry.artifactId,filename:entry.filename,authority:'CANONICAL_ARTIFACT',availability:'BYTES_PERSISTED_AND_VERIFIED',rawFilename:entry.filename,displayFilename:identity.displayFilename,filenameVersion:identity.filenameVersion,unicodeVersion:identity.unicodeVersion,role:entry.role,sha256:entry.sha256,mediaType:entry.mediaType,disclosureClassification:entry.disclosureClassification});}
  // Rejected work is a separate, explicitly noncanonical input lane. It can
  // never bypass the canonical artifact guard or issue current output slots.
  const retryContext=promptEngine.retryContextFor(project,normalizedStage,normalizedOperation,selectedPrompt.scope,{comparisonMaterialityBinding:selectedPrompt.contextManifest?.comparisonMaterialityBinding||null}),retryInputs=promptEngine.retryInputIdentities(retryContext);
  if(hash.sha256Value(retryInputs)!==hash.sha256Value(selectedPrompt.contextManifest?.retryAttemptInputs||[]))throw storageError('Authorized prior-attempt inputs changed after this instruction was saved. Export a fresh instruction.','EXECUTION_PACKAGE_RETRY_CONTEXT_STALE');
  manifest.retryInputs=retryInputs;manifest.retryFiles=[];
  for(const attempt of retryContext.attempts)for(const file of attempt.returnedFiles){
    const artifactId=String(file.artifactId||file.id||'');engine.assertArtifactAllocation(activeProject,artifactId);
    const row=await getArtifact(artifactId),expectedSha=String(file.sha256||'').toLowerCase(),expectedSize=Number(file.size??file.byteSize);
    if(!row||String(row.jobId)!==canonicalJobId)throw storageError('Authorized prior-attempt file bytes are unavailable.','EXECUTION_PACKAGE_RETRY_BYTES_MISSING');
    const sha256=await observedArtifactDigest(row);if(sha256!==expectedSha||row.blob.size!==expectedSize)throw storageError('Prior-attempt file bytes no longer match their retained identity.','EXECUTION_PACKAGE_RETRY_BYTES_MISMATCH');
    const filename=String(file.name??file.filename??''),mediaType=String(file.type??file.mediaType??''),path=hash.normalizeFilename(`retry/${attempt.rawResponseId}/${artifactId}/${hash.normalizeFilename(filename,{allowPath:true}).canonicalPath}`,{allowPath:true}).canonicalPath;
    const identity={rawResponseId:attempt.rawResponseId,artifactId,canonicalPath:path,filename,mediaType,byteSize:expectedSize,sha256,originalAttachmentSlotId:file.attachmentSlotId,role:'NONCANONICAL_RETRY_INPUT',authority:'UNTRUSTED_NONCANONICAL_PRIOR_WORK'};
    manifest.retryFiles.push(identity);
    addMember(path,row.blob,{...identity,availability:'BYTES_PERSISTED_AND_VERIFIED',disclosureClassification:'UNKNOWN'});
  }
  const {text:instructionText,...instructionIdentity}=instruction;
  manifest.instruction=instructionIdentity;manifest.responseContract=responseContract;manifest.tests=tests;
  manifest.members=members.map(({blob,...identity})=>identity).sort((a,b)=>a.canonicalPath<b.canonicalPath?-1:a.canonicalPath>b.canonicalPath?1:0);
  if(typeof engine.evaluateHandoffAuthorization!=='function'||typeof engine.finalizeExecutionHandoff!=='function')throw storageError('The current handoff authorization authority is unavailable.','HANDOFF_AUTHORITY_UNAVAILABLE');
  const manifestMember=()=>{const text=hash.stableStringify(manifest)+'\n',blob=new Blob([text],{type:'application/json'});return {canonicalPath:'manifest.json',filename:'manifest.json',blob,byteSize:blob.size,sha256:hash.sha256Text(text),hashAlgorithm:'SHA-256',mediaType:'application/json',role:'HANDOFF_MANIFEST',authority:'APPLICATION_MANIFEST',availability:'APPLICATION_GENERATED_BYTES',disclosureClassification:classification('APPLICATION_MANIFEST'),required:true};};
  const crc32ByBlob=new WeakMap(),descriptors=rows=>rows.map(({blob,...identity})=>identity),firstManifest=manifestMember(),firstMembers=[...members,firstManifest],firstScan=await scanHandoffMembers(firstMembers,{crc32ByBlob});
  const firstAuthorization=engine.evaluateHandoffAuthorization(activeProject,{promptRecord:selectedPrompt,members:descriptors(firstMembers),scan:firstScan});
  // Authorization bookkeeping is outside its own material subject. All final
  // carrier bytes are nevertheless scanned and the subject is rederived.
  manifest.handoff=engine.finalizeExecutionHandoff(project,selectedPrompt,{base:plan,members:descriptors(firstMembers),authorization:firstAuthorization,retryFiles:manifest.retryFiles,publicValue:value=>promptEngine.publicHandoffValue(selectedPrompt,value)});
  manifest.packageManifestSha256=hash.sha256Value(manifest);
  const finalManifest=manifestMember(),finalMembers=[...members,finalManifest],manifestScan=await scanHandoffMembers([finalManifest],{crc32ByBlob});
  const scan={credentialSecretDetected:firstScan.findings.some(item=>item.canonicalPath!=='manifest.json')||manifestScan.credentialSecretDetected,findings:[...firstScan.findings.filter(item=>item.canonicalPath!=='manifest.json'),...manifestScan.findings]},authorization=engine.evaluateHandoffAuthorization(activeProject,{promptRecord:selectedPrompt,members:descriptors(finalMembers),scan});
  if(authorization.subjectSha256!==firstAuthorization.subjectSha256)throw storageError('The final handoff changed its disclosure subject. Prepare its review again.','HANDOFF_SUBJECT_CHANGED');
  const currentProject=await rereadPackageProject(canonicalJobId,packageSource,{verifyBytes:true});if(!currentProject||currentProject.projectSha256!==activeProject.projectSha256||Number(currentProject.revision||0)!==Number(activeProject.revision||0)||(currentProject.historyActivationId||null)!==(activeProject.historyActivationId||null))throw storageError('The project changed while its handoff was being assembled. Export the current version again.','EXECUTION_PACKAGE_VERSION_STALE');
  const review={handoff:clone(manifest.handoff),members:descriptors(finalMembers),authorization:clone(authorization),scan:clone(scan)};
  // A review its caller will continue at once may keep the archive of these
  // exact final members, built after the first staleness read (see below).
  if(retainRequest!==null&&reviewOnly&&memberPath===null)await retainExecutionPackage(review,retainRequest,{jobId:canonicalJobId,packageSource,engine,project:activeProject,prompt:selectedPrompt,members:finalMembers,artifactEntries,scan,authorization,manifest,crc32ByBlob,filename:`${String(canonicalJobId).replace(/[^A-Za-z0-9._-]+/g,'_')}_STAGE-${String(normalizedStage).padStart(2,'0')}-files.zip`});
  if(reviewOnly)return review;
  if(!authorization.allowed){const secret=finalMembers.some(member=>member.disclosureClassification==='CREDENTIAL_SECRET');throw Object.assign(storageError(secret?'A credential-secret member cannot be transferred. Remove it from this handoff or supply a separately redacted artifact.':'Review and authorize this exact handoff before exporting its files.',secret?'HANDOFF_CREDENTIAL_SECRET_BLOCKED':'HANDOFF_AUTHORIZATION_REQUIRED'),{review});}
  if(memberPath!==null){const selected=finalMembers.find(member=>member.canonicalPath===memberPath);if(!selected)throw storageError('This file is outside the authorized handoff.','HANDOFF_MEMBER_NOT_AUTHORIZED');const {blob,...identity}=selected;return {...identity,blob,authorization:clone(authorization)};}
  const blob=await handoffArchive(finalMembers,crc32ByBlob),packageSha256=await hash.sha256Bytes(blob);
  const afterArchive=await rereadPackageProject(canonicalJobId,packageSource,{verifyBytes:false});if(!afterArchive||afterArchive.projectSha256!==activeProject.projectSha256||Number(afterArchive.revision||0)!==Number(activeProject.revision||0)||(afterArchive.historyActivationId||null)!==(activeProject.historyActivationId||null))throw storageError('The project changed while its handoff was being assembled. Export the current version again.','EXECUTION_PACKAGE_VERSION_STALE');
  return {blob,filename:`${String(canonicalJobId).replace(/[^A-Za-z0-9._-]+/g,'_')}_STAGE-${String(normalizedStage).padStart(2,'0')}-files.zip`,manifest,packageSha256};
}
async function createExecutionPackage(options){return buildExecutionPackage(options);}
async function prepareExecutionPackageReview(options,{retainPackage=false}={}){const request=retainPackage===true?executionPackageRequestKey(options):null;return buildExecutionPackage(options,{reviewOnly:true,retainRequest:request===null?null:{options,request}});}
// An authorized review whose caller continues straight to the export keeps that
// export's archive, so the continuation need not assemble the same verified
// sources again. The archive and its digest are built from the review's own
// final members after its first staleness read, exactly as createExecutionPackage
// builds them; an archive failure retains nothing, and the ordinary create then
// reproduces it. The entry is private, keyed by the returned review object and
// bound to the exact request (every option but the project value, plus the
// project identity the build checks). Taking it is one-use: it requires that
// request and the build's unchanged validators, compares a fresh physical read
// of both sources with the build's private copies (the compare-only staleness
// read, which also reobserves custody), and decides authorization again, which
// must still allow the identical subject. Any difference returns null and the
// caller runs createExecutionPackage, which refuses as before; a changed row
// takes the cold public read, which quarantines and refuses here as well.
const retainedExecutionPackages=new WeakMap();
function executionPackageRequestKey(options){
 try{
  if(!options||typeof options!=='object')return null;
  const {project,...request}=options;if(!project||typeof project!=='object')return null;
  // An option given as undefined builds exactly as an omitted one (every
  // buildExecutionPackage option has a default), so it keys the same request.
  const defined=Object.fromEntries(Object.entries(request).filter(([,value])=>value!==undefined));
  const field=key=>({present:Object.hasOwn(project,key),type:typeof project[key],value:project[key]===undefined?null:project[key]});
  return hash.stableStringify({request:defined,project:{jobId:projectIdentity(project),revision:field('revision'),historyActivationId:field('historyActivationId'),projectSha256:field('projectSha256')}});
 }catch{return null;}
}
async function retainExecutionPackage(review,{options,request},retained){
 // The options the build consumed are still the request it was asked for.
 const {packageSource,authorization}=retained;
 if(typeof request!=='string'||executionPackageRequestKey(options)!==request||authorization?.allowed!==true||packageSource.current!==true||!packageSource.validators||!rootValidatorsUnchanged(packageSource.validators))return;
 let blob,packageSha256;try{blob=await handoffArchive(retained.members,retained.crc32ByBlob);packageSha256=await hash.sha256Bytes(blob);}catch{return;}
 const {members,artifactEntries,crc32ByBlob,manifest,...entry}=retained,identity=packageSource.identity,stored=row=>({artifactId:String(row.artifactId),sha256:row.sha256,byteSize:row.byteSize});
 // The stored bytes the build read for its members, checked again when taken.
 const storedBytes={contextFiles:manifest.contextFiles.map(({path,sha256,byteSize})=>({path,sha256,byteSize})),artifacts:[...artifactEntries.map(stored),...manifest.retryFiles.map(stored)]};
 retainedExecutionPackages.set(review,{...entry,request,storedBytes,members:members.map(({blob,...descriptor})=>descriptor),identity:{revision:identity.revision,projectSha256:identity.projectSha256,historyActivationId:identity.historyActivationId},result:{blob,filename:retained.filename,manifest:clone(manifest),packageSha256}});
}
async function takeRetainedExecutionPackage(review,options){
 const retained=review&&typeof review==='object'?retainedExecutionPackages.get(review):null;if(!retained)return null;
 retainedExecutionPackages.delete(review);
 const {packageSource,identity,engine}=retained,unchanged=()=>rootValidatorsUnchanged(packageSource.validators)&&globalThis.closedLoopWorkflowEngine===engine;
 if(executionPackageRequestKey(options)!==retained.request||!unchanged())return null;
 // Each member's stored bytes are read and verified again, as a create reads
 // them; a missing or changed file leaves that create to refuse it.
 try{
  for(const file of retained.storedBytes.contextFiles){const read=await readPromptContextFile(retained.prompt,retained.jobId,file.path);if(read.sha256!==file.sha256||read.byteSize!==file.byteSize||read.blob.size!==file.byteSize)return null;}
  for(const file of retained.storedBytes.artifacts){const row=await getArtifact(file.artifactId);if(!row||String(row.jobId)!==retained.jobId||row.blob.size!==file.byteSize||await observedArtifactDigest(row)!==file.sha256)return null;}
 }catch{return null;}
 const current=await rereadPackageProject(retained.jobId,packageSource,{verifyBytes:false});
 if(!current||current.projectSha256!==identity.projectSha256||Number(current.revision||0)!==Number(identity.revision||0)||(current.historyActivationId||null)!==(identity.historyActivationId||null)||!unchanged())return null;
 // Authorization is decided again here, before any transfer, on the build's
 // own verified project, prompt, members and scan.
 try{
  const authorization=engine.evaluateHandoffAuthorization(retained.project,{promptRecord:retained.prompt,members:retained.members,scan:retained.scan});
  if(authorization?.allowed!==true||authorization.subjectSha256!==retained.authorization.subjectSha256||hash.stableStringify(authorization)!==hash.stableStringify(retained.authorization))return null;
 }catch{return null;}
 return retained.result;
}
async function readAuthorizedHandoffMember({canonicalPath,...options}={}){if(typeof canonicalPath!=='string'||!canonicalPath)throw storageError('Select an exact authorized handoff path.','HANDOFF_MEMBER_NOT_AUTHORIZED');return buildExecutionPackage(options,{memberPath:canonicalPath});}
async function buildCapabilityRequest({project=null,jobId=null,targetId}={},reviewOnly=false){
  if(!project&&jobId)project=await readProject(jobId);
  if(!project||typeof project!=='object')throw storageError('A current project is required for a capability request.','CAPABILITY_REQUEST_PROJECT_REQUIRED');
  const id=projectIdentity(project),engine=globalThis.closedLoopWorkflowEngine,active=await readProject(id);
  const current=state=>state&&Number(state.revision||0)===Number(project.revision||0)&&state.projectSha256===project.projectSha256&&(state.historyActivationId||null)===(project.historyActivationId||null);
  if(jobId&&String(jobId)!==id||!current(active))throw storageError('The project changed before its capability request could be prepared.','EXECUTION_PACKAGE_VERSION_STALE');
  if(typeof engine.capabilityReadinessHandoff!=='function'||typeof engine.evaluateHandoffAuthorization!=='function')throw storageError('The current capability handoff authority is unavailable.','HANDOFF_AUTHORITY_UNAVAILABLE');
  const request=engine.capabilityReadinessHandoff(active,targetId),{text,...identity}=request;
  if(typeof text!=='string')throw storageError('The capability request has no exact bytes.','CAPABILITY_REQUEST_BYTES_INVALID');
  const blob=new Blob([text],{type:identity.mediaType});if(blob.size!==identity.byteSize||hash.sha256Text(text)!==identity.sha256)throw storageError('The capability request byte identity is invalid.','CAPABILITY_REQUEST_BYTES_INVALID');
  const members=[identity],scan=await scanHandoffMembers([{...identity,blob}]),capabilityRequest={targetId:request.targetId},authorization=engine.evaluateHandoffAuthorization(active,{capabilityRequest,members,scan});
  if(!current(await readProject(id)))throw storageError('The project changed while its capability request was being inspected. Prepare the current request again.','EXECUTION_PACKAGE_VERSION_STALE');
  const review={capabilityRequest,members:clone(members),authorization:clone(authorization),scan:clone(scan)};if(reviewOnly)return review;
  if(!authorization.allowed)throw Object.assign(storageError(authorization.credentialProhibited?'A credential-secret capability request cannot be transferred.':'Review and authorize this exact capability request before exporting it.',authorization.credentialProhibited?'HANDOFF_CREDENTIAL_SECRET_BLOCKED':'HANDOFF_AUTHORIZATION_REQUIRED'),{review});
  return {...identity,blob,authorization:clone(authorization)};
}
async function prepareCapabilityRequestReview(options){return buildCapabilityRequest(options,true);}
async function readAuthorizedCapabilityRequest(options){return buildCapabilityRequest(options,false);}
// Backup intake is one replaceable pending operation per owning project, not
// a project artifact or version. Keeping the transport inside its own backup
// would recursively retain backups and consume History capacity before restore.
// Existing file selections already promised by History remain untouched.
const backupImportStagingKey=jobId=>'backupImportStaging:'+String(jobId);
const staleBackupImportSelection=()=>storageError('The pending backup selection changed. Resume the current selection or choose the original file again.','STALE_BACKUP_IMPORT_SELECTION');
function backupImportDescriptor(record){const {blob,...descriptor}=record;return descriptor;}
function validBackupImportRecord(record,jobId){
  return Boolean(record&&globalThis.closedLoopWorkflowSchema.validateBackupImportStaging(backupImportDescriptor(record)).valid&&record.jobId===String(jobId)&&record.blob instanceof Blob&&record.blob.size===record.byteSize);
}
function sameBackupImportIdentity(left,right){
  return validBackupImportRecord(left,right.jobId)&&hash.sha256Value(backupImportDescriptor(left))===hash.sha256Value(backupImportDescriptor(right));
}
async function pendingBackupImportIdentity(jobId){
  const owner=String(jobId||'').trim(),record=await metaGet(backupImportStagingKey(owner));if(record===undefined)return null;
  // Startup reads metadata only. It neither proves custody nor hashes a large
  // backup merely to show the resume control. Corruption must not hide a valid
  // project; an explicit replacement can recover even a malformed descriptor.
  if(!validBackupImportRecord(record,owner))return {jobId:owner,stagingId:typeof record?.stagingId==='string'?record.stagingId:null,invalid:true,error:'The saved backup selection is damaged. Choose the backup file again.'};
  return backupImportDescriptor(record);
}
async function readPendingBackupImport(jobId){
  const owner=String(jobId||'').trim(),record=await metaGet(backupImportStagingKey(owner));if(record===undefined)return null;
  if(!validBackupImportRecord(record,owner))throw storageError('The saved backup selection is damaged. Choose the backup file again.','BACKUP_IMPORT_STAGE_INVALID');
  if(await hash.sha256Bytes(record.blob)!==record.sha256)throw storageError('The saved backup bytes no longer match their original identity. Choose the backup file again.','BACKUP_IMPORT_STAGE_REHASH_MISMATCH');
  return record;
}
async function stageBackupImport({jobId,blob,rawFilename='backup.closed-loop',mediaType='application/octet-stream',expectedProjectRevision,expectedStateSha256,expectedStagingId=null}={}){
  const owner=String(jobId||'').trim();if(!owner)throw storageError('JOB_ID is required for pending backup selection.','BACKUP_IMPORT_STAGE_JOB_ID_REQUIRED');
  if(!(blob instanceof Blob))throw new TypeError('Backup-file bytes must be a Blob.');
  const record={schema:globalThis.closedLoopWorkflowSchema.BACKUP_IMPORT_STAGING_CONTRACT.schema,stagingId:'BACKUP-IMPORT-'+crypto.randomUUID(),jobId:owner,rawFilename:String(rawFilename),mediaType:String(mediaType),byteSize:blob.size,sha256:await hash.sha256Bytes(blob),createdAt:now(),blob:new Blob([blob],{type:String(mediaType)})};
  if(!validBackupImportRecord(record,owner))throw storageError('The pending backup descriptor is invalid.','BACKUP_IMPORT_STAGE_INVALID');
  const tx=await openTransaction([PROJECTS,META],'readwrite'),meta=tx.objectStore(META);
  try{
    const project=await projectRowWithOperations(tx,owner),prior=await request(meta.get(backupImportStagingKey(owner)));
    if(!project||Number(project.revision)!==Number(expectedProjectRevision)||!expectedStateSha256||project.projectSha256!==expectedStateSha256)throw storageError('The project changed before its backup selection was saved. Reload the current project.','STALE_PROJECT_REVISION');
    if((typeof prior?.value?.stagingId==='string'?prior.value.stagingId:null)!==expectedStagingId)throw staleBackupImportSelection();
    meta.put({key:backupImportStagingKey(owner),value:record,updatedAt:now()});fault('before-backup-staging-commit');await complete(tx);
  }catch(error){try{tx.abort();}catch{}throw error;}
  const stored=await readPendingBackupImport(owner);if(!stored||stored.stagingId!==record.stagingId)throw staleBackupImportSelection();return backupImportDescriptor(stored);
}

const responseStagingKey=(jobId,stagingId)=>`responseStaging:${jobId}:${stagingId}`;
const responseStagingRetiredKey=(jobId,stagingId)=>`responseStagingRetired:${jobId}:${stagingId}`;
const responseStagingRecoveryKey=(jobId,artifactId)=>`responseStagingRecovery:${jobId}:${artifactId}`;
const recoveredResponseStages=new Map();
function metadataWithoutBlob(record){if(!record||typeof record!=='object')return record;const {blob,byteReference,...metadata}=record;return metadata;}
function responseStagingDescriptor(record){const {blob,bytes,storageKey,byteReference,...descriptor}=record;return descriptor;}
function responseStagingIdentity(record){const descriptor=responseStagingDescriptor(record);delete descriptor.rejection;return descriptor;}
function sameResponseStageInput(left,right){return ['jobId','stage','rawFilename','mediaType','byteSize','sha256','packageId','operationReservationId','challengeNonce'].every(key=>left[key]===right[key])&&equivalent(left.promptIdentity,right.promptIdentity);}
function referencesStagedIdentity(value,identities){
 const pending=[value],seen=new WeakSet();
 while(pending.length){const item=pending.pop();if(typeof item==='string'){if(identities.has(item))return true;continue;}if(!item||typeof item!=='object'||item instanceof Blob||item instanceof ArrayBuffer||ArrayBuffer.isView(item)||seen.has(item))continue;seen.add(item);
  if(item instanceof Map){for(const [key,value]of item)pending.push(key,value);continue;}if(item instanceof Set){for(const value of item)pending.push(value);continue;}
  for(const [key,value]of Object.entries(item)){if(identities.has(key))return true;pending.push(value);}
 }
 return false;
}
async function removeUnreferencedResponseStage(tx,{project,artifact,descriptor,receipt,expectedHistoryGeneration}){
 const ingestion=globalThis.closedLoopResponseIngestion;
 if(!project||!ingestion.stagedResponseCleanupStatus(project,descriptor).eligible)return false;
 const owner=String(artifact.jobId),meta=tx.objectStore(META),files=tx.objectStore(ARTIFACTS),current=await projectRowWithOperations(tx,owner),history=await assertLegacyHistoryForJob(tx,owner);
 if(current?.projectSha256!==project.projectSha256||Number(history?.value?.generation||0)!==expectedHistoryGeneration)return false;
 const identities=new Set([artifact.artifactId,artifact.sha256,descriptor.stagingId]),receiptKey=responseStagingRecoveryKey(owner,artifact.artifactId),retiredKey=responseStagingRetiredKey(owner,descriptor.stagingId);
 // Absence is checked inside the deleting transaction. A current raw record,
 // returned binding, pending selection, canonical/extension relationship or
 // promised History custody always wins over cleanup. Diagnostic/retirement
 // metadata describes this decision; it does not promise retention of bytes.
 const projectRows=await readPhysicalProjectRows(tx);
 if(projectRows.some(row=>referencesStagedIdentity(row.project,identities)))return false;
 const keys=meta.getAllKeys?await request(meta.getAllKeys()):(await request(meta.getAll())).map(row=>row.key);
 for(const key of keys){if(key===receiptKey||key===retiredKey||key===historyFileKey(owner,artifact.sha256))continue;const source=String(key).startsWith('recordPart:v1:')?{logical:await request(meta.get(key))}:await readPhysicalStoredSource(tx,META,key,'value'),value=hydrateQuarantineValue(source),schema=globalThis.closedLoopWorkflowSchema;
  if(String(key).startsWith('responseStagingRecovery:')&&schema.validateResponseStagingRecovery(value).valid)continue;
  if(String(key).startsWith('responseStagingRetired:')&&schema.validateResponseStagingRetirement(value).valid)continue;
  if(identities.has(String(key))||referencesStagedIdentity(value,identities))return false;
 }
 files.delete(artifact.artifactId);receipt.bytesRemoved=await discardUnretainedArtifactBody(tx,artifact);receipt.stagingOccurrenceRemoved=true;receipt.outcome='UNREFERENCED_STAGING_REMOVED';
 meta.put({key:retiredKey,value:{schema:globalThis.closedLoopWorkflowSchema.RESPONSE_STAGING_RETIREMENT_CONTRACT.schema,jobId:owner,stagingId:descriptor.stagingId,retiredAt:now()},updatedAt:now()});
 fault('during-unreferenced-staging-cleanup');return true;
}
async function listResponseStagingRecovery(jobId){
 const owner=String(jobId),tx=await openTransaction(META,'readonly'),store=tx.objectStore(META),keys=store.getAllKeys?await request(store.getAllKeys()):(await request(store.getAll())).map(row=>row.key),rows=[];
 for(const key of keys)if(String(key).startsWith('responseStagingRecovery:'+owner+':')){const row=await request(store.get(key));if(row?.value?.jobId===owner){if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingRecovery(row.value).valid)throw storageError('Response staging recovery diagnostics are damaged. Original files remain preserved.','RESPONSE_STAGE_RECOVERY_INVALID');const retirement=row.value.stagingId?(await request(store.get(responseStagingRetiredKey(owner,row.value.stagingId))))?.value:null;if(retirement&&globalThis.closedLoopWorkflowSchema.validateResponseStagingRetirement(retirement).valid&&retirement.jobId===owner&&retirement.stagingId===row.value.stagingId&&row.value.outcome!=='UNREFERENCED_STAGING_REMOVED')continue;rows.push(row.value);}}
 await complete(tx);return rows;
}
async function recoverResponseStaging(){
 // Retain only the selected project's first cold read, privately and for one
 // subsequent activation. Every consumer still rereads the complete row and
 // journal; ordinary reads, transactions and migrations cannot use this proof.
 const selectedProject=String(await metaGet('selectedProject')||'');let selectedRecoveryRead=null;
 const readRecoveryProject=async owner=>{
  const sourceProof=String(owner)===selectedProject?{readPurpose:STARTUP_RECOVERY_CAPTURE}:null;
  const project=await readProjectMetadata(owner,sourceProof);
  if(project&&sourceProof?.current){const privateProject=copyVerifiedTree(project),integrity=verifiedProjectIntegrity(privateProject,privateProject.projectSha256),recoveryProject=copyVerifiedTree(project);globalThis.closedLoopPromptEngine?.copyRetainedPromptContextFiles?.(project,privateProject);selectedRecoveryRead={...sourceProof,...integrity,requiredReadPurpose:STARTUP_REFRESH_READ};return recoveryProject;}
  return project;
 };
 // Old releases persisted RAW bytes before their staging metadata. Scan Blob
 // handles and hash only incomplete RAW staging, never all retained History.
 // This rebuilds byte custody only. Ingestion still owns prompt/scope admission
 // and the operator still owns proposal acceptance and canonical promotion.
 const read=await openTransaction([ARTIFACTS,META],'readonly'),artifacts=await hydrateArtifactRows(read,await request(read.objectStore(ARTIFACTS).getAll()),{diagnostic:true});await complete(read);const recovered=[],projects=new Map(),candidates=artifacts.filter(artifact=>artifact.lineage?.role==='RAW_RESPONSE_RECOVERY');
 // One readonly metadata snapshot replaces three transactions per saved RAW.
 // Request only the known staging/retirement/receipt keys, never every History
 // Blob in META. Each repair still performs its own fresh write-transaction CAS.
 const metadata=await openTransaction(META,'readonly'),meta=metadata.objectStore(META),metadataKeys=meta.getAllKeys?await request(meta.getAllKeys()):(await request(meta.getAll())).map(row=>row.key),stagedRows=await Promise.all(metadataKeys.filter(key=>String(key).startsWith('responseStaging:')).map(async key=>{const row=await request(meta.get(key));return {...row,value:await hydrateByteRecord(metadata,row?.value,{diagnostic:true})};})),stagedByKey=new Map(stagedRows.map(row=>[row.key,row])),recoveryReceipts=new Map((await Promise.all(metadataKeys.filter(key=>String(key).startsWith('responseStagingRecovery:')).map(key=>request(meta.get(key))))).map(row=>[row.key,row.value])),retirements=new Map(await Promise.all(stagedRows.map(async row=>{const key=responseStagingRetiredKey(row.value?.jobId,row.value?.stagingId);return [key,(await request(meta.get(key)))?.value];})));
 const missingArchives=new Set(),artifactIds=new Set(artifacts.map(row=>row.artifactId));
 for(const row of stagedRows){const saved=row?.value;if(!saved||!globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(responseStagingDescriptor(saved)).valid||row.key!==responseStagingKey(saved.jobId,saved.stagingId)||!(saved.blob instanceof Blob)||saved.blob.size!==saved.byteSize)continue;const artifactId='RAW-'+saved.stagingId;if(artifactIds.has(artifactId))continue;missingArchives.add(artifactId);candidates.push({artifactId,jobId:saved.jobId,filename:saved.rawFilename,mediaType:saved.mediaType,byteSize:saved.byteSize,sha256:saved.sha256,blob:saved.blob,lineage:{stage:saved.stage,role:'RAW_RESPONSE_RECOVERY',stagedResponse:responseStagingIdentity(saved)},createdAt:saved.createdAt});}
 const snapshots=await Promise.all(candidates.map(async artifact=>{
  const owner=String(artifact.jobId),descriptor=artifact.lineage.stagedResponse,stagingId=typeof descriptor?.stagingId==='string'&&descriptor.stagingId?descriptor.stagingId:null,key=stagingId?responseStagingKey(owner,stagingId):null,receiptKey=responseStagingRecoveryKey(owner,artifact.artifactId);
  const [prior,retirement,previousReceipt]=await Promise.all([stagedByKey.get(key)||null,stagingId?retirements.has(responseStagingRetiredKey(owner,stagingId))?{value:retirements.get(responseStagingRetiredKey(owner,stagingId))}:request(meta.get(responseStagingRetiredKey(owner,stagingId))):null,{value:recoveryReceipts.get(receiptKey)}]);
  return {artifact,missingArchive:missingArchives.has(artifact.artifactId),owner,descriptor,stagingId,key,receiptKey,prior:prior?.value,retirement:retirement?.value,previousReceipt:previousReceipt?.value};
 }));await complete(metadata);
 for(const {artifact,missingArchive,owner,descriptor,stagingId,key,receiptKey,prior,retirement,previousReceipt}of snapshots){
  if(retirement){if(globalThis.closedLoopWorkflowSchema.validateResponseStagingRetirement(retirement).valid&&retirement.jobId===owner&&retirement.stagingId===stagingId)continue;}
  const existingValid=Boolean(prior&&globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(responseStagingDescriptor(prior)).valid&&prior.jobId===owner&&prior.stagingId===stagingId&&prior.blob instanceof Blob&&prior.blob.size===prior.byteSize);
  if(existingValid&&!retirement&&!missingArchive){if(previousReceipt?.outcome==='METADATA_RECOVERED')recoveredResponseStages.set(key,responseStagingIdentity(prior));continue;}
  let code=missingArchive?'RESPONSE_STAGE_ARCHIVE_RECOVERED':'RESPONSE_STAGE_METADATA_MISSING',outcome='METADATA_RECOVERED',project=null;
  const valid=globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(descriptor).valid&&descriptor.jobId===owner&&artifact.artifactId==='RAW-'+stagingId&&descriptor.stage===artifact.lineage.stage&&descriptor.rawFilename===artifact.filename&&descriptor.mediaType===artifact.mediaType&&descriptor.byteSize===artifact.byteSize&&descriptor.sha256===artifact.sha256&&artifact.blob instanceof Blob&&artifact.blob.size===descriptor.byteSize;
  if(!valid||retirement||key&&prior!==undefined&&!missingArchive){outcome='BLOCKED';code='RESPONSE_STAGE_IDENTITY_MISMATCH';}
  else if(await hash.sha256Bytes(artifact.blob)!==descriptor.sha256){outcome='BLOCKED';code='RESPONSE_STAGE_REHASH_MISMATCH';}
  else{
    try{if(!projects.has(owner))projects.set(owner,await readRecoveryProject(owner));project=projects.get(owner);}catch{project=null;}
    if(!project){outcome='BLOCKED';code=(await metaGet(historyKey(owner)))?.removed?'RESPONSE_STAGE_PROJECT_REMOVED':'RESPONSE_STAGE_PROJECT_UNAVAILABLE';}
    else{const freshness=globalThis.closedLoopResponseIngestion.stagedResponseRecoveryStatus(project,descriptor);if(freshness.code==='RESPONSE_STAGE_ALREADY_RECORDED'){outcome='ALREADY_RECORDED';code=freshness.code;}else if(freshness.current===false){outcome='BLOCKED';code=freshness.code;}}
  }
  const receipt={schema:globalThis.closedLoopWorkflowSchema.RESPONSE_STAGING_RECOVERY_CONTRACT.schema,kind:'RAW_RESPONSE',jobId:owner,stagingId,artifactId:String(artifact.artifactId),stage:Number.isInteger(descriptor?.stage)&&descriptor.stage>=1&&descriptor.stage<=globalThis.closedLoopWorkflowSchema.STAGE_COUNT?descriptor.stage:null,rawFilename:typeof descriptor?.rawFilename==='string'&&descriptor.rawFilename?descriptor.rawFilename:null,sha256:typeof descriptor?.sha256==='string'&&/^[a-f0-9]{64}$/.test(descriptor.sha256)?descriptor.sha256:null,byteSize:Number.isSafeInteger(descriptor?.byteSize)&&descriptor.byteSize>=0?descriptor.byteSize:null,outcome,code,checkedAt:now()};
  if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingRecovery(receipt).valid)throw storageError('Staging recovery receipt is invalid.','RESPONSE_STAGE_RECOVERY_INVALID');
  const cleanupCandidate=outcome==='BLOCKED'&&valid&&!missingArchive&&!prior&&!retirement&&project&&globalThis.closedLoopResponseIngestion.stagedResponseCleanupStatus(project,descriptor).eligible,expectedHistoryGeneration=cleanupCandidate?Number((await metaGet(historyKey(owner)))?.generation||0):null;
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite'),meta=tx.objectStore(META);
  try{
    const current=await hydrateByteRecord(tx,await request(tx.objectStore(ARTIFACTS).get(artifact.artifactId)),{diagnostic:true}),presentRow=key?await request(meta.get(key)):null,present=presentRow?{...presentRow,value:await hydrateByteRecord(tx,presentRow.value,{diagnostic:true})}:null,retired=stagingId?await request(meta.get(responseStagingRetiredKey(owner,stagingId))):null;
    // New selection/retirement wins; never overwrite concurrent recoverable
    // work or claim that a changed descriptor still identifies verified bytes.
    if(Boolean(current)===missingArchive||Boolean(present)!==Boolean(key&&prior!==undefined)||present&&!equivalent(metadataWithoutBlob(present.value),metadataWithoutBlob(prior))||Boolean(retired)!==Boolean(retirement)||retired&&!equivalent(retired.value,retirement)||current&&(!equivalent(metadataWithoutBlob(current),metadataWithoutBlob(artifact))||Boolean(current.blob instanceof Blob)!==Boolean(artifact.blob instanceof Blob)||current.blob?.size!==artifact.blob?.size)){await complete(tx);continue;}
    if(project&&(await projectRowWithOperations(tx,owner))?.projectSha256!==project.projectSha256){await complete(tx);continue;}
    if(outcome==='METADATA_RECOVERED'||missingArchive&&outcome==='ALREADY_RECORDED'){await storeArtifactRow(tx,{...artifact,...current,blob:artifact.blob});meta.put({key,value:await sharedByteRecord(tx,{...clone(prior?responseStagingDescriptor(prior):descriptor),blob:artifact.blob}),updatedAt:now()});}
    if(cleanupCandidate)await removeUnreferencedResponseStage(tx,{project,artifact,descriptor,receipt,expectedHistoryGeneration});
    if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingRecovery(receipt).valid)throw storageError('Staging cleanup receipt is invalid.','RESPONSE_STAGE_RECOVERY_INVALID');
    meta.put({key:receiptKey,value:receipt,updatedAt:now()});fault('during-response-staging-recovery');await complete(tx);
    if(outcome==='METADATA_RECOVERED')recoveredResponseStages.set(key,clone(descriptor));recovered.push(receipt);
  }catch(error){try{tx.abort();}catch{}throw error;}
 }
 await recoverStorageBoundaries(artifacts,stagedRows,retirements,recoveryReceipts,projects,recovered,readRecoveryProject);
 if(selectedRecoveryRead)recentOperationalCommitRead=selectedRecoveryRead;
 return recovered;
}

// Startup diagnosis does not confer custody or promotion authority. Read only
// the project metadata needed for relationship checks; payloads are rehashed
// by readStagedResponseFile, artifact custody and actual repair boundaries.
async function recoverStorageBoundaries(artifacts,stagedRows,retirements,recoveryReceipts,projects,results,readRecoveryProject=readProjectMetadata){
 const byId=new Map(artifacts.map(row=>[row.artifactId,row])),owners=new Set(artifacts.map(row=>String(row.jobId)));
 for(const row of stagedRows)if(typeof row?.value?.jobId==='string'&&row.value.jobId)owners.add(row.value.jobId);
 for(const summary of await listProjectSummaries())owners.add(projectIdentity(summary));
 const histories=new Map();
 for(const owner of owners){
  if(!projects.has(owner)){try{projects.set(owner,await readRecoveryProject(owner));}catch{projects.set(owner,null);}}
  histories.set(owner,await metaGet(historyKey(owner)));
 }
 async function record({owner,artifactId,artifact=null,staged=null,stageKey=null,kind,code,stage=null,rawFilename=null,sha256=null,byteSize=null,outcome='BLOCKED',project=projects.get(owner)}){
  const receipt={schema:globalThis.closedLoopWorkflowSchema.RESPONSE_STAGING_RECOVERY_CONTRACT.schema,kind,jobId:owner,stagingId:typeof staged?.stagingId==='string'&&staged.stagingId?staged.stagingId:null,artifactId,stage:Number.isInteger(stage)&&stage>=1&&stage<=30?stage:null,rawFilename:typeof rawFilename==='string'&&rawFilename?rawFilename:null,sha256:typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)?sha256:null,byteSize:Number.isSafeInteger(byteSize)&&byteSize>=0?byteSize:null,outcome,code,checkedAt:now()};
  if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingRecovery(receipt).valid)throw storageError('Storage recovery receipt is invalid.','RESPONSE_STAGE_RECOVERY_INVALID');
  const tx=await openTransaction([PROJECTS,ARTIFACTS,META],'readwrite'),meta=tx.objectStore(META);
  try{
   const current=await hydrateByteRecord(tx,await request(tx.objectStore(ARTIFACTS).get(artifactId)),{diagnostic:true}),stageRow=stageKey?await request(meta.get(stageKey)):null,currentStage=stageRow?{...stageRow,value:await hydrateByteRecord(tx,stageRow.value,{diagnostic:true})}:null,currentProject=await projectRowWithOperations(tx,owner),currentHistory=await request(meta.get(historyKey(owner)));
   if(Boolean(current)!==Boolean(artifact)||current&&(!equivalent(metadataWithoutBlob(current),metadataWithoutBlob(artifact))||current.blob?.size!==artifact.blob?.size)||stageKey&&(!currentStage||!equivalent(metadataWithoutBlob(currentStage.value),metadataWithoutBlob(staged))||currentStage.value.blob?.size!==staged.blob?.size)||currentProject?.projectSha256!==project?.projectSha256||Number(currentHistory?.value?.generation||0)!==Number(histories.get(owner)?.generation||0)){await complete(tx);return;}
   if(staged?.stagingId&&await request(meta.get(responseStagingRetiredKey(owner,staged.stagingId)))){await complete(tx);return;}
   meta.put({key:responseStagingRecoveryKey(owner,artifactId),value:receipt,updatedAt:now()});fault('during-storage-boundary-recovery');await complete(tx);results.push(receipt);
  }catch(error){try{tx.abort();}catch{}throw error;}
 }
 for(const row of stagedRows){
  const staged=row?.value,owner=typeof staged?.jobId==='string'?staged.jobId:null,id=typeof staged?.stagingId==='string'?staged.stagingId:null;
  // A damaged owner cannot be attributed to another project. Preserve its
  // original row and surface the global startup failure for manual recovery.
  if(!owner||!id||row.key!==responseStagingKey(owner,id))throw storageError('Response staging metadata has no valid project/selection identity. Original metadata and bytes were preserved.','RESPONSE_STAGE_IDENTITY_MISMATCH');
  const artifactId='RAW-'+id,artifact=byId.get(artifactId),project=projects.get(owner),descriptor=responseStagingDescriptor(staged);
  if(results.some(receipt=>receipt.jobId===owner&&receipt.artifactId===artifactId))continue;
  if(retirements.get(responseStagingRetiredKey(owner,id)))continue;
  let code=null;
  if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(descriptor).valid)code='RESPONSE_STAGE_IDENTITY_MISMATCH';
  else if(!(staged.blob instanceof Blob)||staged.blob.size!==staged.byteSize)code='RESPONSE_STAGE_BYTES_MISSING';
  else if(!project)code=histories.get(owner)?.removed?'RESPONSE_STAGE_PROJECT_REMOVED':'RESPONSE_STAGE_PROJECT_UNAVAILABLE';
  else if(!artifact)code='RESPONSE_STAGE_ARCHIVE_MISSING';
  else if(artifact.jobId!==owner||artifact.lineage?.role!=='RAW_RESPONSE_RECOVERY'||!equivalent(artifact.lineage.stagedResponse,responseStagingIdentity(staged))||artifact.filename!==staged.rawFilename||artifact.mediaType!==staged.mediaType||artifact.byteSize!==staged.byteSize||artifact.sha256!==staged.sha256||!(artifact.blob instanceof Blob)||artifact.blob.size!==staged.byteSize)code='RESPONSE_STAGE_ARCHIVE_IDENTITY_MISMATCH';
  else{
   const status=globalThis.closedLoopResponseIngestion.stagedResponseRecoveryStatus(project,descriptor);
   if(status.current===false)code=status.code;
  }
  const previous=recoveryReceipts.get(responseStagingRecoveryKey(owner,artifactId));if(code||previous?.outcome==='BLOCKED'){if(code)recoveredResponseStages.delete(row.key);await record({owner,artifactId,artifact,staged,stageKey:row.key,kind:'RAW_RESPONSE',code:code||'RESPONSE_STAGE_METADATA_AVAILABLE',outcome:code?'BLOCKED':'ALREADY_RECORDED',stage:staged.stage,rawFilename:staged.rawFilename,sha256:staged.sha256,byteSize:staged.byteSize,project});}
 }
 for(const owner of owners){
  const project=projects.get(owner),history=histories.get(owner),expected=project?requiredProjectArtifactBytes(project):[],canonicalById=new Map(expected.map(row=>[row.artifactId,row])),historicalArtifactIds=new Set((project?.projectData?.artifacts||[]).map(row=>globalThis.closedLoopWorkflowEngine.recordId(row,'artifacts'))),returned=new Map();
  for(const raw of project?.projectData?.rawResponses||[])for(const file of Array.isArray(raw.files)?raw.files:[])if(file.artifactId)returned.set(file.artifactId,{raw,file});
  for(const expectedRow of expected){const row=byId.get(expectedRow.artifactId),invalid=!row||row.jobId!==owner||!(row.blob instanceof Blob)||row.blob.size!==expectedRow.byteSize||row.sha256!==expectedRow.sha256||row.filename!==expectedRow.filename,previous=recoveryReceipts.get(responseStagingRecoveryKey(owner,expectedRow.artifactId));if(invalid||previous?.outcome==='BLOCKED')await record({owner,artifactId:expectedRow.artifactId,artifact:row,kind:'ARTIFACT',code:invalid?'CANONICAL_ARTIFACT_BYTES_MISSING_OR_MISMATCHED':'ARTIFACT_RELATIONSHIP_RECORDED',outcome:invalid?'BLOCKED':'ALREADY_RECORDED',rawFilename:expectedRow.filename,sha256:expectedRow.sha256,byteSize:expectedRow.byteSize,project});}
  for(const [artifactId,{raw,file}]of returned){const row=byId.get(artifactId);if(!row||row.jobId!==owner)await record({owner,artifactId,artifact:row,kind:'RETURNED_FILE',code:row?'RETURNED_FILE_BINDING_MISMATCH':'RETURNED_FILE_BYTES_MISSING',stage:Number(raw.stage),rawFilename:file.name??file.filename,sha256:file.sha256,byteSize:file.size??file.byteSize,project});}
  for(const artifact of artifacts.filter(row=>String(row.jobId)===owner&&row.lineage?.role!=='RAW_RESPONSE_RECOVERY')){
   if(canonicalById.has(artifact.artifactId)||historicalArtifactIds.has(artifact.artifactId))continue;
   const binding=returned.get(artifact.artifactId),isReturned=Boolean(artifact.lineage?.rawResponseId||artifact.lineage?.attachmentSlotId),kind=isReturned?'RETURNED_FILE':'ARTIFACT';
   let code=null;
   if(!(artifact.blob instanceof Blob)||artifact.blob.size!==artifact.byteSize)code='STORED_ARTIFACT_BYTES_MISSING';
   else if(binding){if(binding.raw.rawResponseId!==artifact.lineage?.rawResponseId||binding.file.attachmentSlotId!==artifact.lineage?.attachmentSlotId||binding.file.sha256!==artifact.sha256||(binding.file.size??binding.file.byteSize)!==artifact.byteSize||(binding.file.name??binding.file.filename)!==artifact.filename||(binding.file.type??binding.file.mediaType)!==artifact.mediaType)code='RETURNED_FILE_BINDING_MISMATCH';}
   else if(history?.files?.[artifact.sha256]?.byteSize!==artifact.byteSize)code=isReturned?'RETURNED_FILE_BINDING_NOT_COMMITTED':'ARTIFACT_RELATIONSHIP_NOT_COMMITTED';
   const priorReceipt=recoveryReceipts.get(responseStagingRecoveryKey(owner,artifact.artifactId));
   if(code||priorReceipt?.outcome==='BLOCKED')await record({owner,artifactId:artifact.artifactId,artifact,kind,code:code||'ARTIFACT_RELATIONSHIP_RECORDED',outcome:code?'BLOCKED':'ALREADY_RECORDED',stage:artifact.lineage?.stage,rawFilename:artifact.filename,sha256:artifact.sha256,byteSize:artifact.byteSize,project});
  }
 }
}

async function stageResponseFile({jobId,stage,blob,rawFilename='response.json',mediaType='application/json',promptIdentity=null,packageId=null,operationReservationId=null,challengeNonce=null}={}){
  const owner=String(jobId||'').trim(),stageNumber=Number(stage);if(!owner)throw storageError('JOB_ID is required to stage a response file.','RESPONSE_STAGE_JOB_ID_REQUIRED');if(!Number.isInteger(stageNumber)||stageNumber<1||stageNumber>30)throw storageError('A valid stage is required to stage a response file.','RESPONSE_STAGE_INVALID_STAGE');if(!(blob instanceof Blob))throw new TypeError('Response-file bytes must be a Blob.');
  const originalName=String(rawFilename||'response.json'),claimedType=String(mediaType||blob.type||'application/octet-stream'),byteSize=blob.size,sha256=await hash.sha256Bytes(blob),stagingId=`RESPONSE-STAGING-${crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`}`,key=`responseStaging:${owner}:${stagingId}`,record={schema:'closed-loop-response-staging/1',stagingId,jobId:owner,stage:stageNumber,rawFilename:originalName,mediaType:claimedType,byteSize,sha256,blob:new Blob([blob],{type:claimedType}),promptIdentity:clone(promptIdentity),packageId:packageId||null,operationReservationId:operationReservationId||null,challengeNonce:challengeNonce||null,status:'HASHED_AND_REVERIFIED',createdAt:now()};
  const {blob:responseBlob,...stagingIdentity}=record;
  if(!globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(stagingIdentity).valid)throw storageError('Response staging identity is invalid.','RESPONSE_STAGE_IDENTITY_MISMATCH');
  for(const [recoveredKey,candidate]of recoveredResponseStages)if(sameResponseStageInput(candidate,stagingIdentity)){
    const retired=await metaGet(responseStagingRetiredKey(owner,candidate.stagingId));if(retired){recoveredResponseStages.delete(recoveredKey);continue;}
    const saved=await readStagedResponseFile({jobId:owner,stagingId:candidate.stagingId});if(!sameResponseStageInput(saved,stagingIdentity))throw storageError('Recovered response selection changed. Select the original file again.','RESPONSE_STAGE_IDENTITY_MISMATCH');return {...responseStagingDescriptor(saved),storageKey:recoveredKey};
  }
  fault('during-artifact-blob-write');const tx=await openTransaction([ARTIFACTS,META],'readwrite'),artifacts=tx.objectStore(ARTIFACTS),meta=tx.objectStore(META),artifactId='RAW-'+stagingId;
  try{
    if(await request(artifacts.get(artifactId))||await request(meta.get(key)))throw storageError('Response staging identity is already in use.','RESPONSE_STAGE_IDENTITY_MISMATCH');
    artifacts.put(await sharedByteRecord(tx,{artifactId,jobId:owner,blob:record.blob,filename:originalName,mediaType:claimedType,byteSize,sha256,lineage:{stage:stageNumber,role:'RAW_RESPONSE_RECOVERY',stagedResponse:stagingIdentity},createdAt:record.createdAt},DEFER_RESPONSE_STAGING_BODY));fault('during-response-staging-write');meta.put({key,value:await sharedByteRecord(tx,record),updatedAt:now()});await complete(tx);
  }catch(error){try{tx.abort();}catch{}throw error;}
  const persistedArtifact=await getArtifact(artifactId);if(!persistedArtifact||persistedArtifact.jobId!==owner||persistedArtifact.byteSize!==byteSize||persistedArtifact.sha256!==sha256||persistedArtifact.blob?.size!==byteSize||await observedArtifactDigest(persistedArtifact)!==sha256)throw storageError('Staged response archive bytes failed read-back verification.','RESPONSE_STAGE_REHASH_MISMATCH');
  const stored=await metaGet(key);if(!stored?.blob)throw storageError('Staged response bytes were not persisted.','RESPONSE_STAGE_BYTES_MISSING');const verifyDigest=await hash.sha256Bytes(stored.blob);if(stored.blob.size!==byteSize||verifyDigest!==sha256){const tx=await openTransaction(META,'readwrite');tx.objectStore(META).delete(key);await complete(tx);throw storageError('Staged response bytes failed read-back verification.','RESPONSE_STAGE_REHASH_MISMATCH');}return {...stored,blob:undefined,storageKey:key};
}
async function readStagedResponseFile({jobId,stagingId}={}){const owner=String(jobId||'').trim(),id=String(stagingId||'').trim();if(!owner||!id)throw storageError('JOB_ID and stagingId are required.','RESPONSE_STAGE_ID_REQUIRED');const key=`responseStaging:${owner}:${id}`,stored=await metaGet(key);if(!stored?.blob)throw storageError('Staged response file is unavailable.','RESPONSE_STAGE_NOT_FOUND');if(String(stored.jobId)!==owner)throw storageError('Staged response belongs to another project.','CROSS_PROJECT_RESPONSE_STAGE');if(stored.stagingId!==id||!globalThis.closedLoopWorkflowSchema.validateResponseStagingDescriptor(responseStagingDescriptor(stored)).valid)throw storageError('Staged response identity is invalid.','RESPONSE_STAGE_IDENTITY_MISMATCH');const limit=(await responseResourceLimitsForBinding(stored)).maxRawResponseBytes;if(Number.isFinite(limit)&&stored.blob.size>limit){const digest=await hash.sha256Bytes(stored.blob);if(stored.blob.size!==Number(stored.byteSize)||digest!==String(stored.sha256))throw storageError('Staged response bytes no longer match their captured identity.','RESPONSE_STAGE_REHASH_MISMATCH');await metaPut(key,{...stored,rejection:{code:'OVERSIZED_RESPONSE',byteSize:stored.blob.size,maxRawResponseBytes:limit,at:now()}});throw storageError(`Response file exceeds the ${limit}-byte stage limit. The exact original bytes and rejection receipt remain staged for ${owner}.`,'OVERSIZED_RESPONSE');}const bytes=new Uint8Array(await hash.readWithDeadline(stored.blob.arrayBuffer(),'Reading staged response')),sha256=await hash.sha256Bytes(bytes);if(bytes.byteLength!==Number(stored.byteSize)||sha256!==String(stored.sha256))throw storageError('Staged response bytes no longer match their captured identity.','RESPONSE_STAGE_REHASH_MISMATCH');return {...stored,bytes,blob:stored.blob,storageKey:key};}
async function removeStagedResponseFile({jobId,stagingId}={}){const owner=String(jobId||'').trim(),id=String(stagingId||'').trim();if(!owner||!id)return false;const key=`responseStaging:${owner}:${id}`,tx=await openTransaction(META,'readwrite'),store=tx.objectStore(META);const row=await request(store.get(key));if(row?.value&&String(row.value.jobId)!==owner){try{tx.abort();}catch{}throw storageError('Staged response belongs to another project.','CROSS_PROJECT_RESPONSE_STAGE');}store.delete(key);store.put({key:responseStagingRetiredKey(owner,id),value:{schema:globalThis.closedLoopWorkflowSchema.RESPONSE_STAGING_RETIREMENT_CONTRACT.schema,jobId:owner,stagingId:id,retiredAt:now()},updatedAt:now()});await complete(tx);recoveredResponseStages.delete(key);return Boolean(row);}
async function storageHealth(){
 let persistent,estimate={};
 try{const result=await hash.readWithDeadline(navigator.storage.persist(),'Requesting persistent storage');if(typeof result==='boolean')persistent=result;}catch{}
 // A failed persistence probe says nothing about quota, and does not mean
 // persistence was refused. Keep each unavailable observation unknown.
 try{estimate=await hash.readWithDeadline(navigator.storage.estimate(),'Measuring available storage')||{};}catch{}
 const measured=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
 return {database:DB_NAME,persistent,usage:measured(estimate.usage),quota:measured(estimate.quota),lastCommittedRevision:await metaGet('lastCommittedRevision'),lastVerifiedExport:await metaGet('lastVerifiedExport'),migrationStatus:await metaGet('migrationStatus')};
}
function archiveMigrationPayload(project,archive){if(!project||typeof project!=='object')throw new TypeError('A project is required.');project.projectData=project.projectData&&typeof project.projectData==='object'?project.projectData:{};project.projectData.migrationArchives=Array.isArray(project.projectData.migrationArchives)?project.projectData.migrationArchives:[];const record={...clone(archive),operational:false};project.projectData.migrationArchives.push(record);return record;}
function clearLegacy(storage=globalThis.localStorage){if(!storage)return;for(const key of LEGACY_KEYS)try{storage.removeItem(key);}catch{}}

const ready=(async()=>{hash.assertPinnedUnicodeHost();if(globalThis.indexedDB&&!STORE_WORKER){
 try{await migrateLegacy();globalThis.closedLoopLegacyMigrationError=null;}catch(error){globalThis.closedLoopLegacyMigrationError=String(error?.stack||error);console.error('Legacy migration failed without deleting the preserved legacy payload; application startup will continue.',error);}
 try{await recoverResponseStaging();globalThis.closedLoopStagingRecoveryError=null;globalThis.closedLoopStagingRecoveryStoreFull=false;}catch(error){globalThis.closedLoopStagingRecoveryError=String(error?.message||error);globalThis.closedLoopStagingRecoveryStoreFull=isStoreFullError(error);console.error('Response staging recovery could not finish. Preserved project and file data remain available.',error);}
 await replenishExportTickets();
 }return true;})();
if(STORE_WORKER){let queue=Promise.resolve();globalThis.addEventListener('message',event=>{const message=event.data||{};queue=queue.then(async()=>{let checkpointProgress=null;try{if(message.buildIdentity!==STORE_BUILD_ID||!message.operationId||!['WRITE_PROJECT','COPY_PROJECT','IMPORT_PACKAGE','SAVE_CHECKPOINT','EXPORT_PACKAGE','EXTRACT_INBOUND_ARCHIVE','COMMIT_NATIVE_PRODUCT_RESULTS'].includes(message.method)||ARCHIVE_PARSER_WORKER&&message.method!=='EXTRACT_INBOUND_ARCHIVE'||!Array.isArray(message.args))throw storageError('Invalid storage worker command or build identity.','INVALID_STORAGE_WORKER_REQUEST');message.args=unpackStorageWorkerValue(message.args,message.argumentStrings);await ready;globalThis.__closedLoopStorageFault=message.fault;if(message.method==='SAVE_CHECKPOINT')checkpointProgress=createCheckpointOperationProgress(message.operationId);
  if(message.method==='EXPORT_PACKAGE'||message.method==='IMPORT_PACKAGE')checkpointProgress=createCheckpointOperationProgress(message.operationId,true);
  const result=message.method==='EXTRACT_INBOUND_ARCHIVE'?{archiveResult:await parseInboundArchive(message.args[0],message.args[1],message.args[2]?.intake===true?{intake:true}:{})}:message.method==='EXPORT_PACKAGE'?await exportPackage(message.args[0],{...message.args[1],operationId:message.operationId,[BACKUP_PROGRESS]:checkpointProgress.advance}).then(packageBlob=>({packageBlob,exportRecorded:!unrecordedExports.has(packageBlob)})):message.method==='SAVE_CHECKPOINT'?{checkpointId:await saveCheckpoint(message.args[0],{...message.args[1],operationId:message.operationId,[CHECKPOINT_PROGRESS]:checkpointProgress})}:{project:message.method==='COMMIT_NATIVE_PRODUCT_RESULTS'?await commitNativeProductResultsLocal(message.args[0],message.operationId):message.method==='COPY_PROJECT'?await copyProjectWorkerCommand(message.args[0],message.operationId):message.method==='WRITE_PROJECT'?await writeProject(message.args[0],{...message.args[1],operationId:message.operationId}):await importPackage(message.args[0],{...message.args[1],operationId:message.operationId,[BACKUP_PROGRESS]:checkpointProgress.advance})};
  checkpointProgress?.close();const packed=result.project?packStorageWorkerValue(result.project):null;globalThis.postMessage({operationId:message.operationId,buildIdentity:STORE_BUILD_ID,ok:true,...result,...(packed?{project:packed.value,...(packed.stringTable?{projectStrings:packed.stringTable}:{})}:{})});}catch(error){checkpointProgress?.close();globalThis.postMessage({operationId:message.operationId,buildIdentity:STORE_BUILD_ID,ok:false,error:{code:error?.code||'STORAGE_OPERATION_FAILED',message:String(error?.message||error),...(error?.code==='MUTATION_CONFIRMATION_REQUIRED'&&error.impact?{impact:error.impact}:{}),...(Array.isArray(error?.issues)&&error.issues.every(issue=>typeof issue==='string')?{issues:[...error.issues]}:{}),...(typeof error?.existingProjectsUnchanged==='boolean'?{existingProjectsUnchanged:error.existingProjectsUnchanged}:{})}});}finally{checkpointProgress?.close();delete globalThis.__closedLoopStorageFault;}}).catch(error=>{setTimeout(()=>{throw error;},0);});});}
globalThis.closedLoopProjectStore=Object.freeze({STORAGE_IO_TIMEOUT_MS,STORAGE_WORKER_TIMEOUT_MS,STORAGE_WORKER_HISTORY_TIMEOUT_MS,listQuarantinedProjects,exportQuarantinedProject,exportHistoryRecoveryEvidence,exportLegacyMigrationData,removeQuarantinedProject,ENCRYPTED_EXPORT_PROFILE,isEncryptedPackage,HISTORY_LIMITS,mutationImpact,rebaseHistoryView,assertRecoveryTransfer,historyList,readHistoryPage,streamHistoryEntryField,historyNavigationFacts,listRecoverableProjects,readOriginalSourceArchive,readHistoryView,saveCheckpoint,beginHistorySession,restoreCheckpoint,persistPromptContextFiles,readPromptContextFile,archiveMigrationPayload,version:'closed-loop-project-store/2',DB_NAME,DB_VERSION,stores:Object.freeze({projects:PROJECTS,artifacts:ARTIFACTS,meta:META}),STORE_KEY,LEGACY_KEYS,clone,projectIdentity,projectSha256,validateProjectIntegrity,openDatabase,ready,readAll,readProject,refreshProjectProjection,listProjectSummaries,writeAll,writeProject,commitNativeProductResults,replaceProject,transact,removeProject,putArtifact,getArtifact,streamArtifactBytes,deleteArtifact,listArtifacts,storedArtifactSummary,observedArtifactDigest,artifactCustodyState,verifyProjectArtifacts,createExecutionPackage,prepareExecutionPackageReview,takeRetainedExecutionPackage,readAuthorizedHandoffMember,prepareCapabilityRequestReview,readAuthorizedCapabilityRequest,extractInboundArchive,exportPackage,importPackage,stageBackupImport,pendingBackupImportIdentity,readPendingBackupImport,recoverResponseStaging,listResponseStagingRecovery,stageResponseFile,readStagedResponseFile,removeStagedResponseFile,storageHealth,metaGet,metaPut,clearLegacy,createProject,isStoreFullError,exportWasRecorded:blob=>!unrecordedExports.has(blob)});
})();
;(()=>{
'use strict';
const CLOSED_LOOP_V3_STORE_MIGRATION_EXPORT=true;
const store=globalThis.closedLoopProjectStore;
const schema=globalThis.closedLoopWorkflowSchema;
if(store&&schema&&typeof schema.migrateProjectToCurrent==='function'&&typeof store.migrateProjectToCurrent!=='function')globalThis.closedLoopProjectStore=Object.freeze({...store,migrateProjectToCurrent:project=>schema.migrateProjectToCurrent(project)});
})();
