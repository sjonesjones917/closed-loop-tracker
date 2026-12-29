import fs from 'node:fs';
import assert from 'node:assert/strict';
import {projectStoreRuntime,bindHandoffReviewUiState} from './test-project-store-runtime.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';

const {runtime,store,copy}=projectStoreRuntime(),schema=runtime.closedLoopWorkflowSchema;
const project=await store.createProject({commandId:'FILE-SELECTION-DRAFT-RETENTION'});
let source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
if(process.argv.includes('--fault=drop-selection-drafts'))source=source.replace('render();applySavedView(view,{position:false});focusAfterAction', 'render();focusAfterAction');
const extract=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);};
let nodes;
const resetNodes=()=>{nodes=new Map([
 ['#correction-reason',{id:'correction-reason',type:'textarea',value:''}],
 ['#operator-label',{id:'operator-label',type:'text',value:''}],
 ['#draft-check',{id:'draft-check',type:'checkbox',value:'yes',checked:false}],
 ['#draft-multiple',{id:'draft-multiple',type:'select-multiple',multiple:true,options:[{value:'a',selected:false},{value:'b',selected:false}],get selectedOptions(){return this.options.filter(x=>x.selected);}}],
 ['#response-file-status',{textContent:''}],['#process-response-file',{}]
 ]);};
resetNodes();
Object.assign(runtime,{current:project,projectStore:store,clone:copy,history:{state:{entryId:'draft-entry'}},restoringHistory:false,fileSelectionDrafts:{},operationSelection:{},runSelection:{},replacementReview:null,APPLICATION_SESSION_ID:'FILE-SELECTION-DRAFT-SESSION',CSS:{escape:String},window:{scrollX:0,scrollY:0,scrollTo(){throw new Error('File selection must not restore an old scroll position.');}},document:{querySelectorAll:()=>[...nodes.values()].filter(n=>n.id),querySelector:s=>nodes.get(s)},$:s=>nodes.get(s),captureCurrentView:async()=>{},responseAttemptPrompt:()=>null,selectedOperation:()=> 'COMPLETE',artifactIdFor:jobId=>jobId+'-FILE-'+runtime.crypto.randomUUID(),logicalFilePath:file=>file.name,writeBrowserEntry(){},historyState:null,refreshHistory:async()=>{runtime.historyState=await store.historyList(runtime.current.job.JOB_ID);},announce(){},focusAfterAction(){},render:resetNodes,displayedHistoryEntryId:'draft-entry',savedDraftView:null,savedViewSignature:null});
bindHandoffReviewUiState(runtime,{source});
createVerifierRuntime.loadScript(runtime,extract('const VIEW_NAVIGATION_CONTROL_IDS=','function selectSavedView(').replace(/function replacementReviewFromSavedView\([\s\S]*$/,'' )+extract('function applySavedView(','function entryUrl(')+extract('function fileSelectionKey(','async function readFileSelection('));
const cases=[];
for(let stage=1;stage<=schema.STAGE_COUNT;stage++)for(const kind of ['response','audited','delivery']){
 runtime.current.activeStage=stage;
 for(const attempt of ['initial','replacement']){
  const text=`Unsaved correction at stage ${stage}, ${kind}, ${attempt}.`;
  nodes.get('#correction-reason').value=text;nodes.get('#operator-label').value='Synthetic operator';nodes.get('#draft-check').checked=true;nodes.get('#draft-multiple').options[1].selected=true;
  const expected=copy(runtime.captureView().drafts),file=new runtime.File([text],'response.json',{type:'application/json'});
  await runtime.saveFileSelection(kind,[file],stage);
  assert.deepEqual(copy(runtime.captureView().drafts),expected,'FILE_SELECTION_DRAFT_RETENTION_ORACLE: selecting files must preserve every current operator draft after rendering');
  const saved=await store.readHistoryView(project.job.JOB_ID);
  assert.deepEqual(saved.drafts,expected,'FILE_SELECTION_DURABLE_DRAFT_ORACLE');
  const selection=runtime.currentFileSelection(kind,stage),retained=await store.getArtifact(selection.files[0].artifactId);
  assert.equal(await retained.blob.text(),text,'FILE_SELECTION_BYTE_RETENTION_ORACLE');
  assert.equal(await store.observedArtifactDigest(retained),selection.files[0].sha256);
  retained.blob=new Blob([new Uint8Array(retained.byteSize)]);
  assert.notEqual(await store.observedArtifactDigest(retained),selection.files[0].sha256,'A replaced Blob must be checked even when its label and size match.');
  assert.equal((await store.readProject(project.job.JOB_ID)).revision,project.revision,'File selection must not accept or revise canonical work.');
  // The checkpoint just saved this view; recording its signature lets the
  // action's identical final capture skip a second checkpoint.
  assert.deepEqual(copy(runtime.savedDraftView),copy(saved),'FILE_SELECTION_SAVED_VIEW_ORACLE: the recorded view must be the checkpointed view');
  assert.equal(runtime.savedViewSignature,runtime.closedLoopHash.sha256Value(runtime.JSON.parse(JSON.stringify({jobId:project.job.JOB_ID,revision:project.revision,projectSha256:runtime.current.projectSha256||null,entryId:'draft-entry',view:runtime.savedDraftView}))),'FILE_SELECTION_SAVED_VIEW_SIGNATURE_ORACLE: the saved selection view must carry the capture signature');
  cases.push({stage,kind,attempt,name:'File selection preserves current and durable operator drafts and exact selected bytes without accepting work',result:'PASS'});
 }
}
// A selection whose browser entry changes while it is saved records no signature,
// so the next capture still saves the view for the entry now displayed.
{
 runtime.current.activeStage=1;runtime.savedDraftView=null;runtime.savedViewSignature=null;
 runtime.projectStore={...store,saveCheckpoint:async(...args)=>{const id=await store.saveCheckpoint(...args);runtime.history.state={entryId:'navigated-entry'};return id;}};
 try{await runtime.saveFileSelection('response',[new runtime.File(['navigated entry'],'response.json',{type:'application/json'})],1);}
 finally{runtime.projectStore=store;runtime.history.state={entryId:'draft-entry'};}
 assert.equal(runtime.savedViewSignature,null,'FILE_SELECTION_SIGNATURE_ENTRY_ORACLE: a view saved for an entry that is no longer displayed must still be captured');
 cases.push({stage:1,kind:'response',attempt:'navigated-entry',name:'A selection whose browser entry changes while it is saved records no view signature',result:'PASS'});
}
// Another tab's operational write leaves this tab at the same revision with
// older project bytes; the selection checkpoint then holds the newer project,
// so no signature is recorded and the final capture still saves a bound copy.
{
 runtime.current.activeStage=1;runtime.savedDraftView=null;runtime.savedViewSignature=null;const actual=runtime.current.projectSha256;runtime.current.projectSha256='f'.repeat(64);
 try{await runtime.saveFileSelection('response',[new runtime.File(['stale tab'],'response.json',{type:'application/json'})],1);}
 finally{runtime.current.projectSha256=actual;}
 assert.equal(runtime.savedViewSignature,null,'FILE_SELECTION_SIGNATURE_PROJECT_ORACLE: a view checkpointed against other project bytes must still be captured for this tab');
 cases.push({stage:1,kind:'response',attempt:'stale-project-bytes',name:'A selection saved while the stored project bytes differ from this tab records no view signature',result:'PASS'});
}
{
 const diagnostic=projectStoreRuntime({storageWorker:false}),artifacts=diagnostic.rows.get('artifacts');
 artifacts.set('inventory-only',{artifactId:'inventory-only',jobId:'inventory',byteSize:19,byteReference:{schema:'damaged'}});
 artifacts.set('other',{artifactId:'other',jobId:'unrelated',byteSize:30});
 assert.deepEqual({...await diagnostic.store.storedArtifactSummary('inventory')},{artifactCount:1,byteSize:19});
 await assert.rejects(diagnostic.store.getArtifact('inventory-only'));
}
console.log(JSON.stringify({synthetic:true,actualBrowser:false,environment:'Actual file-selection, draft-capture and draft-application functions; production persistence with transactional adapter; DOM controls recreated on render',cases},null,2));
