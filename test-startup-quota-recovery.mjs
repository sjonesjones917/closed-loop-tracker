/* Exercise the actual app startup, history and draft handlers with the
 * repository's transactional storage adapter and a disposable DOM. No
 * browser or device result is implied by these injected failures. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const app = fs.readFileSync(process.env.APP_SOURCE || 'app-core.js', 'utf8');
const cases = [];
const quota = () => new DOMException('Storage quota exceeded', 'QuotaExceededError');
const quotaWorker = () => Object.assign(new Error('QuotaExceededError'), {code:22});
const job = 'QUOTA-TEST', session='NEW-SESSION';
const draft = 'The original draft must still be here.';

function rejectNextMetaWrite(r, match, makeError=quota) {
  const open=r.runtime.openStorageTransaction;
  let refused=0;
  r.runtime.openStorageTransaction=async (names,mode)=>{
    const tx=await open(names,mode);
    if(mode!=='readwrite')return tx;
    const store=tx.objectStore.bind(tx), commit=tx.commit.bind(tx);
    let touched=false;
    tx.objectStore=name=>{
      const target=store(name);
      if(name==='meta'){
        const put=target.put.bind(target);
        target.put=row=>{if(match(row))touched=true;return put(row);};
      }
      return target;
    };
    tx.commit=()=>{
      if(touched&&!refused){refused++;tx.abort();throw makeError();}
      return commit();
    };
    return tx;
  };
  return ()=>refused;
}

async function fixture(){
  const r = projectStoreRuntime({storageWorker:false});
  const {runtime:ctx,store,copy} = r;
  const project=await store.createProject({jobId:job,commandId:'QUOTA-CREATE'});
  const id=project.job.JOB_ID;
  const view=copy({activeView:'Workflow',activeStage:4,scrollX:'0',scrollY:'127',drafts:{'#response-note':{value:draft},'#approved-check':{value:'yes',checked:true}},fileSelections:{},operationSelection:{},runSelection:{}});
  await store.saveCheckpoint(id,{expectedProjectRevision:project.revision,view});
  await store.metaPut('retainedProjectSuppressed',true);
  await store.listQuarantinedProjects();
  const before=await store.historyList(id);
  const node={value:'',textContent:'',hidden:true,isConnected:true,disabled:false,dataset:{},
    focus(){},click(){},scrollIntoView(){},setAttribute(){},removeAttribute(){},getAttribute(){return null;},classList:{add(){},remove(){}},
    querySelector(){return null;},replaceChildren(){},append(){},prepend(){},getBoundingClientRect(){return {top:0};}};
  const input={...node,id:'response-note',type:'textarea'},check={...node,id:'approved-check',type:'checkbox',value:'yes',checked:false};
  const controls=[input,check], nodes=new Map([['#response-note',input],['#approved-check',check]]);
  const listeners={};
  let entry=null, browserAttempts=0, checkpointAttempts=0, rejectBrowser=false;
  const errors=[];
  Object.assign(ctx,{URL,CSS:{escape:String},AbortController,structuredClone:copy,selected:project,errors,
    location:{href:'https://example.invalid/'},
    sessionStorage:{getItem:k=>k==='closed-loop-application-session'?session:null,setItem(){},removeItem(){}},
    history:{get state(){return entry;},replaceState(value,_,url){browserAttempts++;if(rejectBrowser)throw quota();entry=copy(value);ctx.location.href=String(url);},pushState(){throw Error('Unexpected push');}},
    window:{scrollX:0,scrollY:0,scrollTo(x,y){this.scrollX=x;this.scrollY=y;},scrollBy(){},addEventListener(name,f){listeners[name]=f;}},
    requestAnimationFrame:f=>queueMicrotask(f),
    document:{currentScript:null,visibilityState:'visible',createElement:()=>({...node,style:{}}),
      querySelector(s){if(!nodes.has(s))nodes.set(s,{...node});return nodes.get(s);},
      querySelectorAll:s=>s==='#screen input,#screen textarea,#screen select'?controls:[],
      addEventListener(name,f){listeners[name]=f;},dispatchEvent(){}},
    clearRenderedControls(){input.value='';check.checked=false;},
    selectedStore:{...store,async saveCheckpoint(...args){checkpointAttempts++;return store.saveCheckpoint(...args);}}});
  ctx.closedLoopProjectStore=ctx.selectedStore;
  const end=app.indexOf('globalThis.closedLoopAppReady=false;');
  assert(end>0);
  vm.runInContext(app.slice(0,end)+`
    core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;ingestion=closedLoopResponseIngestion;projectStore=selectedStore;current=selected;projects=[current];
    render=clearRenderedControls;reportActionFailure=error=>errors.push(error.code||error.message);loadAcceptanceSession=async()=>{};
    globalThis.quotaTest={initialize:initializeHistoryNavigation,load,capture:captureCurrentView,current:()=>current};
  })();`,ctx,{filename:'app-core.js'});
  return {r,ctx,store,ui:ctx.quotaTest,project,id,input,check,before,errors,listeners,
    rejectEntries(){rejectBrowser=true;},permitEntries(){rejectBrowser=false;},
    entry:()=>entry,attempts:()=>({browserAttempts,checkpointAttempts})};
}

async function check(name,work){
  try{await work(); cases.push({name,result:'PASS'});}
  catch(error){cases.push({name,result:'FAIL',error:String(error.stack||error).slice(0,810)});process.exitCode=1;}
}
function visible(f) {
  assert.equal(f.ui.current().activeStage,4);
  assert.equal(f.input.value,draft,'Saved text must reappear even when a startup write is refused');
  assert.equal(f.check.checked,true,'Saved choice must reappear even when a startup write is refused');
  assert.equal(f.ctx.window.scrollY,127);
  assert.equal(typeof f.listeners.input,'function');
  assert.equal(typeof f.listeners.pagehide,'function');
}
async function unchanged(f){
  const now=await f.store.readProject(f.id);
  assert.equal(now.projectSha256,f.project.projectSha256);
  assert.equal(now.revision,f.project.revision);
  assert.equal((await f.store.readHistoryView(f.id,f.before.activeId,{originalCheckpoint:true})).drafts['#response-note'].value,draft);
}
for(const [kind,makeError] of [['DOMException',quota],['worker code 22',quotaWorker]]){
  await check('session checkpoint refusal preserves restored inputs and permits retry — '+kind,async()=>{
    const f=await fixture();
    const refused=rejectNextMetaWrite(f.r,()=>true,makeError);
    await f.ui.initialize();
    assert.equal(refused(),1);
    assert.equal(String(f.ctx.closedLoopStoreFull?.code),'22');
    visible(f);
    assert.deepEqual(await f.store.historyList(f.id),f.before);
    await unchanged(f);
    assert.deepEqual(f.errors,[]);
    f.input.value='Retry after storage becomes available';
    await f.ui.capture();
    assert.equal(f.ctx.closedLoopStoreFull,null);
    assert.equal((await f.store.readHistoryView(f.id)).drafts['#response-note'].value,f.input.value);
    await unchanged(f);
  });
}
await check('browser entry limit leaves workbook usable and retains draft',async()=>{
  const f=await fixture();f.rejectEntries();
  await f.ui.initialize();
  visible(f);
  assert.equal(f.entry(),null);
  assert.equal(f.attempts().browserAttempts,1,'Never repeat a refused browser entry with the same payload');
  assert(!f.ctx.closedLoopStoreFull);
  assert.match(String(f.errors[0]),/tab position/);
  await unchanged(f);
});
await check('startup recovers a quota refusal without a second checkpoint attempt',async()=>{
  const f=await fixture();
  const refused=rejectNextMetaWrite(f.r,()=>true,quotaWorker);
  await f.ui.load();
  assert.equal(refused(),1);
  visible(f);
  assert.equal(f.attempts().checkpointAttempts,0);
  assert.equal(f.ctx.closedLoopStoreFull?.code,'22');
  await unchanged(f);
  assert.deepEqual(await f.store.historyList(f.id),f.before);
});
await check('recovery catalog quota still lists legacy evidence without alteration',async()=>{
  const f=await fixture();
  const legacy={key:'quarantine:older:1',value:{row:{jobId:'older',project:{job:{JOB_TITLE:'Stored evidence'}}},artifacts:[],reason:'PROJECT_HASH_MISMATCH'},updatedAt:'2026-01-01'};
  const meta=f.r.rows.get('meta');meta.delete('quarantineCatalog');meta.set(legacy.key,f.r.copy(legacy));
  const refused=rejectNextMetaWrite(f.r,row=>row.key==='quarantineCatalog');
  const found=await f.store.listQuarantinedProjects();
  assert.equal(refused(),1);assert.equal(found.length,1);
  assert.equal(found[0].key,legacy.key);assert.equal(found[0].title,'Stored evidence');
  assert.equal(f.r.rows.get('meta').has('quarantineCatalog'),false);
  assert.deepEqual(f.r.rows.get('meta').get(legacy.key),f.r.copy(legacy));
  await unchanged(f);
});
await check('unrelated storage failures are still reported and never treated as quota',async()=>{
  const f=await fixture();
  const refused=rejectNextMetaWrite(f.r,()=>true,()=>new Error('Injected unrelated failure'));
  await f.ui.initialize();
  assert.equal(refused(),1);
  assert.match(String(f.errors[0]),/Injected unrelated failure/);
  assert(!f.ctx.closedLoopStoreFull);
  await unchanged(f);
});
await check('full storage allows an exact export and a separate restore without a false receipt',async()=>{
  const f=await fixture();
  let blocks=0;
  const open=f.ctx.openStorageTransaction;
  f.ctx.openStorageTransaction=async(names,mode)=>{
    const tx=await open(names,mode);
    if(mode!=='readwrite')return tx;
    const objectStore=tx.objectStore.bind(tx);
    tx.objectStore=name=>{
      const store=objectStore(name);
      store.put=()=>{blocks++;throw quota();};
      return store;
    };
    return tx;
  };
  await f.ui.load();
  visible(f);
  const previous=await f.store.metaGet('lastVerifiedExport:'+f.id);
  const backup=await f.store.exportPackage(f.id);
  assert.equal(f.store.exportWasRecorded(backup),false);
  assert.equal(await f.store.metaGet('lastVerifiedExport:'+f.id),previous);
  await assert.rejects(()=>f.store.exportPackage(f.id,{requireReceipt:true}),e=>f.store.isStoreFullError(e));
  assert(blocks>=3);
  await unchanged(f);
  assert.deepEqual(await f.store.historyList(f.id),f.before);
  const other=projectStoreRuntime({storageWorker:false});
  const restored=await other.store.importPackage(new Blob([await backup.arrayBuffer()],{type:backup.type}));
  assert.equal(restored.job.JOB_ID,f.id);
  const source=await other.store.readHistoryView(f.id,f.before.activeId,{originalCheckpoint:true});
  assert.equal(source.drafts['#response-note'].value,draft);
  assert.equal(source.drafts['#approved-check'].checked,true);
});
await check('a session metadata failure leaves both projects and their checkpoint identities intact',async()=>{
  const f=await fixture(),second=await f.store.createProject({commandId:'QUOTA-SECOND'});
  await f.store.metaPut('selectedProject',f.id);
  const secondId=second.job.JOB_ID;
  const before=await f.store.historyList(secondId);
  const refused=rejectNextMetaWrite(f.r,row=>row.key==='recoverySession:'+session);
  await f.ui.load();visible(f);
  assert.equal(refused(),1);
  assert.equal(f.ui.current().job.JOB_ID,f.id);
  assert.equal(f.attempts().checkpointAttempts,0);
  assert.equal(String(f.ctx.closedLoopStoreFull?.code),'22');
  assert.equal((await f.store.metaGet('recoverySession:'+session))??null,null);
  assert.equal((await f.store.historyList(f.id)).sessions[session].checkpointId,f.before.activeId);
  assert.equal((await f.store.historyList(secondId)).sessions[session].checkpointId,before.activeId);
  assert.equal((await f.store.readProject(secondId)).projectSha256,second.projectSha256);
  await unchanged(f);
});
await check('non-quota catalog errors are not hidden',async()=>{
  const f=await fixture();f.r.rows.get('meta').delete('quarantineCatalog');
  const refused=rejectNextMetaWrite(f.r,row=>row.key==='quarantineCatalog',()=>new Error('Index persistence failed'));
  await assert.rejects(()=>f.store.listQuarantinedProjects(),/Index persistence failed/);
  assert.equal(refused(),1);await unchanged(f);
});
await check('ordinary startup retains its session, draft, and browser entry',async()=>{
  const f=await fixture();
  await f.ui.load();visible(f);
  const record=await f.store.metaGet('recoverySession:'+session);
  assert.equal(record.checkpoints[f.id],f.before.activeId);
  assert.equal(f.entry().checkpointId,f.before.activeId);
  assert(!f.ctx.closedLoopStoreFull);
  assert.deepEqual(f.errors,[]);
  await unchanged(f);
});
console.log(JSON.stringify({synthetic:true,actualBrowser:false,cases},null,2));
