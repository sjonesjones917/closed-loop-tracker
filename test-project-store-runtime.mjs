import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createVerifierRuntime} from './verifier-runtime.mjs';
const returnedFileUiSources=new WeakMap();

// Explicit platform substitute for the production string-prefix key query.
// Other IndexedDB key domains are outside these bounded string ranges.
export const syntheticStringKeyRange=Object.freeze({bound(lower,upper,lowerOpen=false,upperOpen=false){
 if(typeof lower!=='string'||typeof upper!=='string'||lower>upper||lower===upper&&(lowerOpen||upperOpen))throw new TypeError('Synthetic string range required.');
 return Object.freeze({lower,upper,lowerOpen:Boolean(lowerOpen),upperOpen:Boolean(upperOpen),includes(key){return typeof key==='string'&&(lowerOpen?key>lower:key>=lower)&&(upperOpen?key<upper:key<=upper);}});
}});

// Broadcast delivery is separate from the transaction/worker reply. Tests may
// hold that queue to exercise either ordering without timers or guessed delays.
export function storageBroadcastNetwork(){
 const channels=new Set(),pending=[];
 const network={hold:false,flush(){while(pending.length)pending.shift()();}};
 network.Channel=class {
  constructor(name){this.name=String(name);this.listeners=[];channels.add(this);}
  addEventListener(type,listener){if(type==='message')this.listeners.push(listener);}
  postMessage(data){for(const target of channels)if(target!==this&&target.name===this.name){const copy=structuredClone(data);pending.push(()=>{if(channels.has(target))for(const listener of target.listeners)listener({data:copy});});}if(!network.hold)queueMicrotask(()=>network.flush());}
  close(){channels.delete(this);}
  unref(){}
 };
 return network;
}

// The existing lifecycle suite's transaction adapter, extracted for recovery
// regressions. This is explicitly not a browser or an IndexedDB implementation.
export function projectStoreRuntime({fault=null,sourceOverrides={},environment={},storageWorker=true}={}){
 // Opening the production database creates every declared object store.
 // Keep empty stores present too, so an otherwise read-only transaction
 // cannot appear to mutate state merely by materializing an empty adapter map.
 const rows=new Map([['projects',new Map()],['artifacts',new Map()],['meta',new Map()]]);
 const runtime=createVerifierRuntime.withNativeGlobal({Blob,Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,ReadableStream,CompressionStream,DecompressionStream,Response,IDBKeyRange:syntheticStringKeyRange,crypto:globalThis.crypto,btoa,atob,setTimeout,clearTimeout,queueMicrotask,console,Event:class Event{},dispatchEvent(){},...environment});
 const parse=vm.runInContext('(text)=>JSON.parse(text)',runtime);
 // Preserve undefined properties and shared references just as structured clone
 // does. JSON cloning would hide invalid durable-view fields in these tests.
 const copy=value=>{const seen=new Map();const visit=item=>{if(item===null||typeof item!=='object'||item instanceof Blob)return item;if(seen.has(item))return seen.get(item);if(item instanceof ArrayBuffer){const result=item.slice(0);seen.set(item,result);return result;}if(ArrayBuffer.isView(item)){const buffer=visit(item.buffer),result=item instanceof DataView?new DataView(buffer,item.byteOffset,item.byteLength):new item.constructor(buffer,item.byteOffset,item.length);seen.set(item,result);return result;}const result=parse(Array.isArray(item)?'[]':'{}');seen.set(item,result);for(const key of Object.keys(item))Object.defineProperty(result,key,{value:visit(item[key]),enumerable:true,writable:true,configurable:true});return result;};return visit(value);};
 runtime.structuredClone=copy;
 // Stored values are copied on put and every public read. Snapshot only Map
 // membership here; copying every unrequested project/History body at open
 // duplicates those boundary copies. Direct row tampering is test-only setup.
 runtime.openStorageTransaction=async(names,mode)=>{
  const selected=Array.isArray(names)?names:[names],pending=new Map(selected.map(name=>[name,new Map(rows.get(name)||[])]));let aborted=false;
  return {objectStore:name=>({get:key=>({result:copy(pending.get(name).get(key))}),getAllKeys:range=>({result:range===undefined?[...pending.get(name).keys()]:[...pending.get(name).keys()].filter(key=>range.includes(key)).sort()}),getAll:()=>({result:[...pending.get(name).values()].map(copy)}),index:index=>({getAll:key=>({result:[...pending.get(name).values()].filter(row=>String(row[index])===String(key)).map(copy)}),openKeyCursor:()=>{const keys=[...pending.get(name).values()].map(row=>row[index]).filter(Boolean),request={};let i=0;const advance=()=>{request.result=i<keys.length?{key:keys[i++],continue:()=>queueMicrotask(advance)}:null;request.onsuccess?.();};queueMicrotask(advance);return request;}}),count:()=>({result:pending.get(name).size}),put:row=>pending.get(name).set(name==='projects'?row.jobId:name==='artifacts'?row.artifactId:row.key,copy(row)),delete:key=>pending.get(name).delete(key)}),commit(){if(aborted)throw new Error('Transaction aborted.');if(mode==='readwrite')for(const [name,data] of pending)rows.set(name,data);},abort(){aborted=true;}};
 };
 for(const file of ['workbook.js','hash.js','byte-page-codec.js','byte-page-codec-v2.js','logical-node-reader.js','history-catalog-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js']){
  let source=sourceOverrides[file]??fs.readFileSync(file,'utf8');
  if(typeof source!=='string')throw new TypeError('A runtime source override must contain exact source text: '+file);
  // Explicit adapter-only mode keeps real Test IR workers without claiming storage-worker RPC.
  if(file==='project-store.js'&&storageWorker===false){const anchor="const useStoreWorker=()=>Boolean(STORE_SCRIPT_URL&&typeof Worker==='function');";assert.equal(source.split(anchor).length-1,1,'TRANSACTION_ADAPTER_STORAGE_WORKER_ANCHOR_ORACLE');source=source.replace(anchor,'const useStoreWorker=()=>false;');}
  if(file==='project-store.js')source=adaptProjectStoreSource(source);
  if(fault?.file===file){if(!source.includes(fault.before))throw new Error('Fault anchor missing: '+fault.id);source=source.replace(fault.before,fault.after);}
  vm.runInContext(source,runtime,{filename:file});
 }
 // The persistence UI's continuation dependencies belong to this shared
 // runtime. Extract the actual owners together so every acceptance, correction
 // and retry verifier sees the same complete dependency set.
 const uiSource=sourceOverrides['app-core.js']??fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
 Object.assign(runtime,{safe:runtime.closedLoopWorkflowEngine.safe,operationSelection:{},runSelection:{}});
 for(const [start,end] of [['function acceptedContinuation(','const stageContinuationErrors='],['function addNoticeDismiss(','function reportActionFailure(']]){
  const first=uiSource.indexOf(start),last=uiSource.indexOf(end,first);
  if(first<0||last<first)throw new Error('The actual persistence UI dependency is unavailable: '+start);
  vm.runInContext(uiSource.slice(first,last),runtime,{filename:'app-core.js:persistence-ui-dependencies'});
 }
 const result={runtime,rows,copy,store:runtime.closedLoopProjectStore,engine:runtime.closedLoopWorkflowEngine,core:runtime.closedLoopCore,ingestion:runtime.closedLoopResponseIngestion,prompts:runtime.closedLoopPromptEngine};returnedFileUiSources.set(result,uiSource);return result;
}

// Abort the next adapter transaction that has actually written the target
// project. Reads, preparation, unrelated commits and a subsequent retry run normally.
export function rejectNextProjectCommitForQuota(runtime,jobId){
 const open=runtime.openStorageTransaction;
 runtime.openStorageTransaction=async(names,mode)=>{
  const tx=await open(names,mode);
  if(mode!=='readwrite'||!(Array.isArray(names)?names:[names]).includes('projects'))return tx;
  const objectStore=tx.objectStore.bind(tx),commit=tx.commit.bind(tx);let wroteProject=false;
  tx.objectStore=name=>{
   const store=objectStore(name);
   if(name==='projects'){
    const put=store.put.bind(store);
    store.put=row=>{const result=put(row);if(row.jobId===jobId)wroteProject=true;return result;};
   }
   return store;
  };
  tx.commit=()=>{
   if(!wroteProject)return commit();
   runtime.openStorageTransaction=open;tx.abort();
   throw new DOMException('Project storage quota exceeded.','QuotaExceededError');
  };
  return tx;
 };
}

// UI-only initial state plus the actual scope matcher. These are not sharing
// decisions; the review/authorization store boundary remains explicit in tests.
export function bindHandoffReviewUiState(runtime,{source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8')}={}){
 if(!Object.hasOwn(runtime,'handoffReview'))runtime.handoffReview=null;
 if(!Object.hasOwn(runtime,'handoffNavigationSequence'))runtime.handoffNavigationSequence=0;
 const first=source.indexOf('function handoffSelection('),last=source.indexOf('function retainHandoffReview(',first);
 if(first<0||last<=first)throw new Error('The actual handoff review scope dependency is unavailable.');
 vm.runInContext(source.slice(first,last),runtime,{filename:'app-core.js:handoff-view-scope'});
}

// Complete actual destination-view dependencies for extracted lifecycle owners.
// DOM/history plumbing remains explicit; canonical storage and activation policy do not.
export function bindProjectActivationUi(r,{source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8')}={}){
 const t=r.runtime,store=r.store||t.projectStore,copy=r.copy||t.clone;
 bindHandoffReviewUiState(t,{source});
 const defaults={schema:t.closedLoopWorkflowSchema,views:['Overview','Project','Workflow','Records','Files','Release'],operationSelection:{},runSelection:{},responseFileSelection:{},fileSelectionDrafts:{},replacementReview:null,pendingBackupAction:null,responseActionFailure:null,promptPreviewCache:null,historyBrowseState:null,historyDestination:null,savedDraftView:null,savedViewSignature:null,historyState:{activeId:null},presentationActions:null,acceptanceSession:null,projectSelectionSequence:0,quarantinedProjects:[],CSS:{escape:String},takeBackupPassphrase:()=>null,$:()=>null,document:{querySelectorAll:()=>[],querySelector:()=>null},window:{scrollX:0,scrollY:0,scrollTo(){}},requestAnimationFrame:fn=>fn(),withStorageActivity:async(_label,fn)=>fn(),render(){},refreshProjectStorage:async()=>{},writeBrowserEntry(){},recordCommittedBoundary:async()=>{}};
 for(const [name,value]of Object.entries(defaults))if(!Object.hasOwn(t,name))t[name]=value;
 if(!t.document.querySelectorAll)t.document.querySelectorAll=()=>[];
 if(!t.captureCurrentView)t.captureCurrentView=async()=>store.saveCheckpoint(t.current.job.JOB_ID,{expectedProjectRevision:t.current.revision,view:t.captureView()});
 if(!t.refreshHistory)t.refreshHistory=async()=>{t.historyState=await store.historyList(t.current.job.JOB_ID);};
 if(!t.clone)t.clone=copy;
 const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);if(i<0||j<i)throw Error('Actual activation dependency missing: '+a);return source.slice(i,j);};
 const key=source.split('\n').find(line=>line.startsWith('const acceptanceSessionKey='));if(!key)throw Error('Actual acceptance-session key missing.');vm.runInContext(key.replace('const acceptanceSessionKey=','globalThis.acceptanceSessionKey='),t);
 vm.runInContext(extract('const VIEW_NAVIGATION_CONTROL_IDS=','function replacementReviewFromSavedView(')+extract('function replacementReviewFromSavedView(','function entryUrl('),t,{filename:'app-core.js:destination-view'});
 vm.runInContext(extract('function canonicalCurrentStage(','// One synchronous screen build')+extract('function presentationAction(','function displayedStageAction(')+extract('function stageOperations(','function operatorLaneMatches(')+extract('function fileSelectionKey(','async function saveFileSelection('),t,{filename:'app-core.js:destination-lane'});
 const materializeEnd=source.includes('async function prepareProjectActivation(')?'async function prepareProjectActivation(':'let projectSelectionSequence=';
 vm.runInContext(extract('async function materializeProject(',materializeEnd),t,{filename:'app-core.js:materialize-destination'});
 if(source.includes('async function prepareProjectActivation('))vm.runInContext(extract('async function prepareProjectActivation(','let projectSelectionSequence='),t,{filename:'app-core.js:project-activation'});
 return t;
}

// Actual acceptance/confirmation owners under the shared lifecycle adapter.
export function bindAcceptanceUi(r,p,proposalId,{skipConfirmation=false,source:providedSource}={}){
 const {runtime,core,engine,ingestion,store,copy}=r,failures=[],assert=(ok,message)=>{if(!ok)throw new Error(message||'UI fixture source anchor is missing');};
Object.assign(runtime,{current:p,projects:copy([p]),replacementReview:null,responseActionFailure:null,projectStore:store,core,engine,ingestion,clone:copy,safe:engine.safe,withStorageActivity:async(_label,fn)=>fn(),unloadInactiveProjects:()=>{},mobileSessionCurrent:()=>false,recordMobileOperation:async()=>{},recordMobileExport:async()=>{},recordCommittedBoundary:async()=>{},render:()=>{},announce:()=>{},reportActionFailure:error=>failures.push(error),reportResponseFailure:(_message,error)=>failures.push(error),focusAfterAction:()=>{},TAB_INSTANCE_ID:'SYNTHETIC-UI',canonicalCurrentStage:()=>Number(runtime.current.job.CURRENT_STAGE.replace(/[^0-9]/g,'')),selectStageContinuation:()=>{},$ :()=>({value:'SYNTHETIC',scrollIntoView(){},focus(){}}),document:{querySelectorAll:()=>[]}});
runtime.pendingProposal=()=>{const proposal=ingestion.findProposal(runtime.current,proposalId);return proposal?.status==='PENDING_OPERATOR_REVIEW'?proposal:null;};
runtime.captureView=()=>copy({activeStage:runtime.current.activeStage,activeView:runtime.current.activeView,pendingMutation:runtime.replacementReview?.next?{baseProjectSha256:runtime.current.projectSha256,next:runtime.replacementReview.next,impact:runtime.replacementReview.impact,expectedProjectRevision:runtime.replacementReview.expectedProjectRevision,...(runtime.replacementReview.acceptance?{acceptance:runtime.replacementReview.acceptance}:{})}:null});
runtime.captureCurrentView=async()=>store.saveCheckpoint(runtime.current.job.JOB_ID,{expectedProjectRevision:runtime.current.revision,view:runtime.captureView()});
let source=providedSource??fs.readFileSync('app-core.js','utf8');if(skipConfirmation){for(const before of ['if(impact?.requiresConfirmation&&mutationConfirmation?.confirmationKey!==impact.confirmationKey)','if(semanticImpact?.requiresConfirmation){']){assert(source.includes(before));source=source.replace(before,before.endsWith('{')?'if(false){':'if(false)');}}const extract=(start,end)=>{const a=source.indexOf(start);assert(a>=0);return source.slice(a,source.indexOf(end,a+start.length));};
vm.runInContext(extract('async function reverifyReturnedFiles(','async function validateReturnedResponse(')+extract('async function persistReplacement(','async function save(')+extract('function humanAuthorityConfirmationValues(','async function rejectPendingProposal(')+'\nglobalThis.accept=acceptPendingProposal;globalThis.confirm=confirmReplacement;',runtime);
 return failures;
}

// Replaying storage/History reads never grants pending returned-file custody.
// Run the exact UI byte reader in an isolated context; do not replace the
// caller's acceptance UI, canonical state, metadata or production guards.
export async function reverifyFixtureReturnedFiles(r,project,rawResponseId){
 const source=returnedFileUiSources.get(r);assert.equal(typeof source,'string','RETURNED_FILE_FIXTURE_SELECTED_UI_SOURCE_ORACLE');
 const raw=r.ingestion.findRaw(project,rawResponseId);assert(raw,'RETURNED_FILE_FIXTURE_RAW_IDENTITY_ORACLE');
 const files=r.engine.safe(raw.files).filter(file=>file.attachmentSlotId);if(!files.length)return {verifiedFiles:0,actualUiOwner:true};
 const begin=source.indexOf('async function reverifyReturnedFiles('),end=source.indexOf('async function validateReturnedResponse(',begin);
 assert(begin>=0&&end>begin,'RETURNED_FILE_FIXTURE_ACTUAL_UI_OWNER_ORACLE');
 const context=createVerifierRuntime({safe:r.engine.safe,projectStore:r.store,current:project,closedLoopHash:r.runtime.closedLoopHash});
 vm.runInContext(source.slice(begin,end)+';globalThis.verifyActualReturnedFiles=reverifyReturnedFiles;',context,{filename:'app-core.js:actual-returned-file-reverification'});
 await context.verifyActualReturnedFiles(raw);return {verifiedFiles:files.length,actualUiOwner:true};
}

// Fault injection locates the persisted payload, not the occurrence metadata.
// Expected semantic outcomes stay in each independent owning regression.
// A recoverable project removal deletes the active occurrence row but keeps its payload in the
// recovery checkpoint; a caller that captured the occurrence earlier may pass it as the locator.
export function storedArtifactBody(r,artifactId,{row:retained=null}={}){
 const row=r.rows.get('artifacts')?.get(artifactId)||retained;if(!row)throw new Error('Artifact fault target is missing: '+artifactId);
 if(!row.byteReference)return row;
 const reference=row.byteReference,key='recovery:'+reference.jobId+':bytes:'+reference.sha256,body=r.rows.get('meta')?.get(key)?.value;
 if(!body)throw new Error('Artifact byte fault target is missing: '+artifactId);return body;
}

// Crossing a verifier process boundary preserves the bytes that the lifecycle
// actually stored. JSON metadata alone cannot establish artifact custody.
export async function captureArtifactFixture(store,jobId){
 const rows=await store.listArtifacts(jobId),artifacts=[];
 for(const row of rows){const bytes=Buffer.from(await row.blob.arrayBuffer());if(bytes.length!==row.byteSize||createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw new Error('Artifact fixture capture does not match stored byte identity.');artifacts.push({...row,blob:undefined,bytesBase64:bytes.toString('base64')});}
 return artifacts;
}
export async function restoreArtifactFixture(store,artifacts){
 if(!Array.isArray(artifacts))throw new Error('Artifact fixture bytes are missing.');
 for(const row of artifacts){const bytes=Buffer.from(row.bytesBase64,'base64');if(bytes.length!==row.byteSize||createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw new Error('Artifact fixture restoration does not match captured byte identity.');await store.putArtifact({...row,blob:new Blob([bytes],{type:row.mediaType})});const restored=await store.getArtifact(row.artifactId);if(!restored||restored.sha256!==row.sha256||restored.byteSize!==row.byteSize)throw new Error('Artifact fixture bytes were not restored through the storage authority.');}
}
// Preserve original generation-time prompt context across fixture/runtime boundaries.
// The ordinary production writer still verifies and stores every authorized file.
export async function hydrateRetainedPromptContexts(r,project,contextFiles,{omitInvalidated=false}={}){
  const producer=r.runtime.closedLoopPromptEngine;
  for(const file of contextFiles){
    assert.equal(createHash('sha256').update(file.text,'utf8').digest('hex'),file.sha256,'RETAINED_PROMPT_CONTEXT_CUSTODY_ORACLE: captured bytes differ from the generation-time digest.');
    assert.equal(Buffer.byteLength(file.text,'utf8'),file.byteSize,'RETAINED_PROMPT_CONTEXT_CUSTODY_ORACLE: captured bytes differ from the generation-time length.');
  }
  r.runtime.closedLoopPromptEngine=Object.freeze({...producer,materializePromptContextFiles:record=>r.copy((record.contextManifest?.promptContext?.attachments||[]).map(required=>{
    const file=contextFiles.find(file=>['path','filename','mediaType','sha256','byteSize'].every(key=>file[key]===required[key]));
    assert.ok(file,'RETAINED_PROMPT_CONTEXT_CUSTODY_ORACLE: the lifecycle producer did not retain an authorized original context file.');
    return file;
  }))});
  try{for(const record of project.projectData.generatedPrompts){
    if(omitInvalidated&&record.invalidatedBy)continue;
    await r.store.persistPromptContextFiles(record,project);
  }}finally{r.runtime.closedLoopPromptEngine=producer;}
}

export async function bindArtifactFixture(artifacts,runtime=globalThis){
 const store=projectStoreRuntime().store;await restoreArtifactFixture(store,artifacts);
 runtime.closedLoopProjectStore=Object.freeze({...runtime.closedLoopProjectStore,artifactCustodyState:identity=>store.artifactCustodyState(identity)});return store;
}

// One synthetic Map adapter is also used when a retained runtime upgrades its
// store owner. Native IndexedDB event/transaction proof remains separate.
export function adaptProjectStoreSource(source){
 source=source.replace(/const request=req=>[^\n]+/,'const request=req=>Promise.resolve(req.result);').replace(/const complete=tx=>[^\n]+/,'const complete=async tx=>tx.commit();').replace(/async function openTransaction\([\s\S]*?\n}\n/,'async function openTransaction(stores,mode="readonly"){return openStorageTransaction(stores,mode);}\n');
 if(source.includes('function checkpointTransactionOwner(tx,jobId')){
   // Explicit Map-only semantic bridge. The separate component/native owner
   // checks timing, progress, request-event continuation and terminal outcomes.
   const first=source.indexOf('function checkpointTransactionOwner(tx,jobId'),last=source.indexOf('async function commitRootCheckpoint(',first);
   source=source.slice(0,first)+`function checkpointTransactionOwner(tx,jobId,operationProgress=null){let resolve,reject,primary;const completion=new Promise((yes,no)=>{resolve=yes;reject=no;});completion.catch(()=>{});return {external:promise=>Promise.resolve(promise),hashBytes:blob=>hash.sha256Bytes(blob),completion,finish(){tx.commit();resolve();},abort(error){if(primary===undefined)primary={error};tx.abort();reject(primary.error);return primary.error;},selectedFailure(){return primary?.error;}};}\n`+source.slice(last);
 }
 return source;
}
