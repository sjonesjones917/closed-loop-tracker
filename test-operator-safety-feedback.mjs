import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {createStageOneIngestionFixture,stageOneResponseEnvelope} from './test-ingestion-context-reference.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
function bindUI(r,source,project){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{id:id.slice(1),textContent:'',innerHTML:'',hidden:false,className:'',isConnected:true,classList:{add(){}},dataset:{},style:{},attributes:{},setAttribute(name,value){this.attributes[name]=String(value);},getAttribute(name){return this.attributes[name]??null;},removeAttribute(name){delete this.attributes[name];},querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';},insertAdjacentHTML(_where,value){this.innerHTML+=value;},focus(){},append(){}});return nodes.get(id);};
 Object.assign(r.runtime,{__safetyProject:project,document:{currentScript:null,querySelector:node,querySelectorAll:()=>[],createElement:()=>({})},window:{scrollX:0,scrollY:0,scrollTo(){}},requestAnimationFrame:fn=>queueMicrotask(fn)});
 const end=source.indexOf('globalThis.closedLoopAppReady=false;');assert(end>0);
 vm.runInContext(source.slice(0,end)+`core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;ingestion=closedLoopResponseIngestion;projectStore=closedLoopProjectStore;current=__safetyProject;projects=[current];render=()=>{};focusAfterAction=()=>{};paintOperationStatus=()=>{};scheduleWorkflowActionInset=()=>{};captureCurrentView=async()=>{};
 globalThis.safetyUI={select:p=>{current=p;},slots:returnedFileSlotsMarkup,validation:validationMarkup,proposal:proposalMarkup,release,field,details,renderDetail,present:presentPreparedResponse,report:reportActionFailure,pending:proposal=>{pendingProposal=()=>proposal;},entries:()=>[...detailViews.entries()],regression:regressionLifecycleMarkup,accepted:acceptedStageMarkup,workflow:workflowMarkup,header,announce,bind:bindAction,engine:value=>{engine=value;},overview,project:projectView,records,files,provenance:provenanceContents,linkTarget:safeLinkTarget,downloadName:safeDownloadName,downloadBlob,provenanceLink,historyBackup:async(jobId,blob)=>{const saved=[takeBackupPassphrase,announce,refreshStorageHealth,projectStore,historyBrowseState];takeBackupPassphrase=()=>'';announce=()=>{};refreshStorageHealth=async()=>{};projectStore={exportPackage:async()=>blob};historyBrowseState={jobId};try{await exportHistoryRecoveryBackup(jobId);}finally{[takeBackupPassphrase,announce,refreshStorageHealth,projectStore,historyBrowseState]=saved;}},packageDownload:async(jobId,blob)=>{const saved=[takeBackupPassphrase,announce,refreshStorageHealth,refreshProjectStorage,withStorageActivity,recordMobileExport,projectStore],recorded=[];takeBackupPassphrase=()=>'';announce=()=>{};refreshStorageHealth=async()=>{};refreshProjectStorage=async()=>{};withStorageActivity=async(_label,operation)=>operation();recordMobileExport=async(_kind,_blob,name)=>{recorded.push(name);};projectStore={exportPackage:async()=>blob};try{await downloadProjectPackage('export',{jobId});return recorded;}finally{[takeBackupPassphrase,announce,refreshStorageHealth,refreshProjectStorage,withStorageActivity,recordMobileExport,projectStore]=saved;}},mobileExport:async(blob,name)=>{const saved=[mobileSessionCurrent,saveAcceptanceSession,acceptanceSession];mobileSessionCurrent=()=>true;saveAcceptanceSession=async()=>{};acceptanceSession={exports:[]};try{await recordMobileExport('SYNTHETIC_EXPORT',blob,name);return acceptanceSession.exports.map(row=>row.filename);}finally{[mobileSessionCurrent,saveAcceptanceSession,acceptanceSession]=saved;}},previewPanel:view=>filePreviewPanel(view),previewView:async(id,stored)=>{const saved=verifiedCanonicalArtifact;verifiedCanonicalArtifact=async()=>{if(stored?.fail)throw new Error(stored.fail);return stored;};try{return await filePreviewView(id);}finally{verifiedCanonicalArtifact=saved;}},previewOpen:async(id,stored,control)=>{const saved=[verifiedCanonicalArtifact,recordMobileExport,persistReplacement,captureCurrentView,projectStore],calls=[];verifiedCanonicalArtifact=async()=>stored;recordMobileExport=async()=>{calls.push('recordMobileExport');};persistReplacement=async()=>{calls.push('persistReplacement');};captureCurrentView=async()=>{calls.push('captureCurrentView');};projectStore=new Proxy({},{get:(_target,name)=>async()=>{calls.push('projectStore.'+String(name));return null;}});try{await previewArtifact(id,control);return calls;}finally{[verifiedCanonicalArtifact,recordMobileExport,persistReplacement,captureCurrentView,projectStore]=saved;}}};})();`,r.runtime,{filename:'app-core.js:operator-safety-feedback'});
 return {ui:r.runtime.safetyUI,nodes,node};
}
// These fixtures exercise actual owners and real generated response bindings.
// DOM stand-ins expose generated markup/live text; they do not prove browser
// layout, screen-reader speech, real external performance, or physical devices.
// Safe rendering (specification 39.17). A hostile project's values must render as text on every view: no active element,
// no event-handler attribute, and no link other than a same-page anchor of [A-Za-z0-9_-].
const PREVIEW_HOSTILE_NAME='<b>x</b>.txt';
const HOSTILE_VALUES=Object.freeze(['<img src=x onerror=alert(1)>','"><script>x()</script>','javascript:alert(1)','data:text/html,x','https://user:pw@evil.example/','bell\u0007value','style="x"']);
const htmlText=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const htmlValue=value=>String(value).replace(/&(#39|quot|lt|gt|amp);/g,(_m,name)=>({'#39':"'",quot:'"',lt:'<',gt:'>',amp:'&'}[name]));
function safeRenderingViolations(html){
 const violations=[];
 for(const [,name,attributes]of html.matchAll(/<\/?([A-Za-z][^\s\/>]*)([^>]*)>/g)){
  if(/^(?:script|img|iframe|object|embed|style|svg|math|base|link|meta|form)$/i.test(name))violations.push('element '+name);
  for(const [,attribute,double,single,bare]of attributes.matchAll(/([^\s"'=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)){
   const lower=attribute.toLowerCase(),value=htmlValue(double??single??bare??'');
   if(lower.startsWith('on'))violations.push('handler attribute '+attribute);
   if(/^(?:src|srcdoc|action|formaction|xlink:href)$/.test(lower))violations.push('navigable attribute '+attribute);
   if(lower==='href'&&!/^#[A-Za-z0-9_-]+$/.test(value))violations.push('link '+value);
  }
 }
 return violations;
}
// The file preview (39.17) builds its panel with createElement and textContent. This stand-in records each element
// and serializes it, escaping text; markup written through innerHTML would be serialized unescaped and so be caught.
const PREVIEW_ELEMENTS=Object.freeze(['SECTION','H3','P','PRE','DETAILS','SUMMARY','DIV','BUTTON']);
function previewDocument(){
 const created=[],make=tag=>{const node={tagName:String(tag).toUpperCase(),children:[],attributes:{},dataset:{},className:'',text:'',markup:null,set textContent(value){this.text=String(value);this.children=[];this.markup=null;},get textContent(){return this.text+this.children.map(child=>child.textContent).join('');},set innerHTML(value){this.markup=String(value);},get innerHTML(){return this.markup??'';},append(...nodes){this.children.push(...nodes);},setAttribute(name,value){this.attributes[name]=String(value);}};created.push(node);return node;};
 const serialize=node=>{const tag=node.tagName.toLowerCase(),attributes={...node.attributes,...(node.className?{class:node.className}:{}),...Object.fromEntries(Object.entries(node.dataset).map(([key,value])=>['data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),value]))};return `<${tag}${Object.entries(attributes).map(([key,value])=>` ${key}="${htmlText(value)}"`).join('')}>${node.markup??htmlText(node.text)}${node.children.map(serialize).join('')}</${tag}>`;};
 return {created,createElement:make,serialize};
}
// One hostile project rendered through Overview, Project, Workflow (Stages 1, 5 and 30), Records with its provenance
// links, Files, Release, the header and a reported failure; every disclosure those views register is opened as well.
export function verifyProvenancePage(appSource=fs.readFileSync('app-core.js','utf8'),r=projectStoreRuntime({storageWorker:false})){
 const p=r.core.createBlankState('PROVENANCE-PAGE');r.engine.ensureShape(p);
 const entry=id=>({canonicalRecordId:id,evidenceIds:['evidence']});
 const skipped=new Array(125).fill(entry('before-page'));
 const crossing=[entry('last-of-first'),entry('first-of-second')];
 // Reading an earlier or later trace would materialize an off-page record.
 for(let index=0;index<skipped.length;index++){
  Object.defineProperty(skipped,index,{get(){throw new Error('Read an off-page provenance trace');}});
 }
 p.projectData.extractionManifests=[
  {stage:2,entries:skipped},{stage:1,entries:skipped},
  {stage:1,entries:[crossing[0]],rawResponseId:'raw',promptId:'prompt'},
  {stage:1,changes:[crossing[1],...Array.from({length:18},(_,i)=>entry('visible-'+i))],rawResponseId:'raw',promptId:'prompt'},
  {stage:1,entries:skipped}
 ];
 const newest={rawResponseId:'raw',marker:'latest'},evidence={id:'evidence',active:true};
 p.projectData.rawResponses=[{rawResponseId:'raw',marker:'earlier'},newest];
 p.projectData.generatedPrompts=[{instructionId:'prompt'}];
 p.projectData.evidenceRecords=[evidence,{id:'evidence',active:false}];
 const {ui}=bindUI(r,appSource,p);
 const html=ui.provenance(1,125,270);
 assert.equal(html.match(/class="record-card provenance-trace"/g)?.length,20);
 assert.ok(html.indexOf('last-of-first')<html.indexOf('first-of-second'));
 assert.ok(html.includes('126–145 of 270'));
 const shown=ui.entries().map(([,detail])=>detail.value);
 assert.ok(shown.includes(newest)&&shown.includes(evidence));
 assert.ok(!shown.includes(p.projectData.rawResponses[0])&&!shown.includes(p.projectData.evidenceRecords[1]));
 assert.equal(ui.provenance(1,270,270),'');
}
async function hostileRender(appSource,r){
 const p=r.core.createBlankState('SYNTHETIC-HOSTILE-RENDER');r.engine.ensureShape(p);const scope=r.engine.currentScope(p),[img,script,js,data,credentials,bell,style]=HOSTILE_VALUES,anchorId='raw "id" '+script,evidenceId='evidence "x" '+style;
 Object.assign(p.job,{JOB_TITLE:img,EXACT_USER_OBJECTIVE_VERBATIM:script,EXPLICIT_USER_REQUIREMENTS:js,SUPPLIED_MATERIALS_INVENTORY:style});
 p.projectData.artifacts.push(r.copy({id:'HOSTILE-FILE',stage:5,active:true,scope,fields:{ARTIFACT_ID:'HOSTILE-FILE',FILENAME:img,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'}}));
 p.projectData.artifacts.push(r.copy({id:'HOSTILE-PREVIEW',stage:5,active:true,scope,fields:{ARTIFACT_ID:'HOSTILE-PREVIEW',FILENAME:PREVIEW_HOSTILE_NAME,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',VERSION:style}}));
 p.projectData.requirements.push(r.copy({id:'HOSTILE-REQ',stage:4,active:true,scope,fields:{REQ_ID:'HOSTILE-REQ',OBLIGATION:script,SOURCE:data,ACCEPTANCE:credentials,NOTES:bell+style}}));
 p.stages[5].agentData={AGENT_STATEMENT:js,AGENT_NOTE:script,AGENT_LINK:credentials};p.stages[1].agentData={CAPTURED:img};
 p.projectData.humanInputAnswers.push(r.copy({answerId:'HOSTILE-ANSWER',stage:5,answer:style,detail:img}));
 p.projectData.rawResponses.push(r.copy({rawResponseId:anchorId,stage:5,text:script}));p.projectData.generatedPrompts.push(r.copy({instructionId:'prompt '+img,stage:5,prompt:data}));
 p.projectData.evidenceRecords.push(r.copy({id:'evidence "x" '+style,stage:5,active:true,scope,fields:{EVIDENCE_ID:'evidence "x" '+style,DESCRIPTION:js}}));
 p.projectData.extractionManifests.push(r.copy({manifestId:'HOSTILE-MANIFEST',stage:5,rawResponseId:anchorId,promptId:'prompt '+img,entries:[{canonicalCollection:'requirements',canonicalRecordId:img,canonicalField:script,evidenceIds:['evidence "x" '+style],jsonPointer:js}]}));
 const {ui,node}=bindUI(r,appSource,p),parts=[];
 const views={overview:()=>ui.overview(),project:()=>ui.project(),records:()=>ui.records(),files:()=>ui.files(),release:()=>ui.release(),provenance:()=>ui.provenance(5,0,1)};
 for(const stage of [1,5,30]){p.activeStage=stage;parts.push(['workflow '+stage,ui.workflow()]);}
 p.activeStage=5;for(const [name,view]of Object.entries(views))parts.push([name,view()]);
 ui.header();for(const id of ['#view-tabs','#current-project-summary','#project-picker','#progress-label','#stage-local-help'])parts.push(['header '+id,node(id).innerHTML+htmlText(node(id).textContent)]);
 ui.report(Object.assign(new Error(script),{code:'HOSTILE_DIAGNOSTIC',diagnostics:[img,js]}));parts.push(['reported failure',node('#operation-error').innerHTML]);
 const opened=new Set();for(let round=0;round<4;round++)for(const [id]of ui.entries()){if(opened.has(id))continue;opened.add(id);const body={innerHTML:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';}};ui.renderDetail({dataset:{detailId:String(id)},querySelector:()=>body});parts.push(['disclosure '+id,body.innerHTML]);}
 // The preview panel of the same project: text, malformed, unsupported and unavailable, each with hostile names and text.
 let previewCreated=[],previewSource='';
 {const dom=previewDocument(),savedDocument=r.runtime.document;r.runtime.document={...savedDocument,createElement:dom.createElement};
  try{const source=`<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script><image href="https://example.invalid/x.png"/></svg>\n`+HOSTILE_VALUES.join('\n');
   for(const [name,filename,bytes,stored] of [['text',PREVIEW_HOSTILE_NAME,Buffer.from(source)],['svg source',img+'.svg',Buffer.from(source)],['malformed',PREVIEW_HOSTILE_NAME,Buffer.from([0x3c,0x62,0xff,0x3e])],['unsupported',script+'.bin',Buffer.from(source)],['unavailable',PREVIEW_HOSTILE_NAME,null,{fail:script+img}]]){
    const view=await ui.previewView('HOSTILE-PREVIEW',stored||{blob:new Blob([bytes]),filename,mediaType:'',sha256:'b'.repeat(64)}),{panel}=ui.previewPanel(view);parts.push(['preview '+name,dom.serialize(panel)]);
   }
   previewCreated=dom.created.map(node=>node.tagName);previewSource=source;
  }finally{r.runtime.document=savedDocument;}}
 const html=parts.map(([,markup])=>markup).join('\n'),violations=parts.flatMap(([name,markup])=>safeRenderingViolations(markup).map(row=>name+': '+row));
 assert.deepEqual(violations,[],'SAFE_RENDERING_ORACLE: hostile values produced markup: '+JSON.stringify(violations.slice(0,8)));
 const unexpected=previewCreated.filter(tag=>!PREVIEW_ELEMENTS.includes(tag)),previews=parts.filter(([name])=>name.startsWith('preview ')).map(([,markup])=>markup).join('\n');
 assert.deepEqual(unexpected,[],'SAFE_RENDERING_ORACLE: the preview created other elements: '+JSON.stringify(unexpected));
 for(const value of [PREVIEW_HOSTILE_NAME,previewSource.split('\n')[0],img+'.svg'])assert(previews.includes(htmlText(value))&&!previews.includes(value),'SAFE_RENDERING_ORACLE: a preview did not show a hostile value as text: '+JSON.stringify(value));
 const unsupportedPanel=parts.find(([name])=>name==='preview unsupported')[1];
 assert(unsupportedPanel.includes('<p class="notice">'+PREVIEW_UNSUPPORTED+'</p>')&&!unsupportedPanel.includes('<pre'),'FILE_PREVIEW_UNSUPPORTED_ORACLE: the unsupported panel must say '+JSON.stringify(PREVIEW_UNSUPPORTED)+' and hold no pre element');
 // The anchor pattern itself is the href rule's job above; these say only that each provenance link is still rendered.
 assert.match(html,/<a href="#provenance-raw-[^"]+">Preserved raw response<\/a>/,'SAFE_RENDERING_ORACLE: the provenance link to the preserved raw response must stay.');
 assert.match(html,/<a href="#provenance-prompt-[^"]+">Controlling prompt<\/a>/,'SAFE_RENDERING_ORACLE: the provenance link to the controlling prompt must stay.');
 assert.equal(html.match(/<a href="#provenance-evidence-[^"]+">Evidence ([^<]*)<\/a>/)?.[1],htmlText(evidenceId),'SAFE_RENDERING_ORACLE: the provenance link to the canonical evidence must stay.');
 for(const value of HOSTILE_VALUES){assert(html.includes(htmlText(value)),'SAFE_RENDERING_ORACLE: a hostile value is not shown as text: '+JSON.stringify(value));if(/[<>"]/.test(value))assert(!html.includes(value),'SAFE_RENDERING_ORACLE: a hostile value is shown unescaped: '+JSON.stringify(value));}
 return {views:parts.length,disclosures:opened.size,bytes:html.length};
}
// Render faults: each must be rejected by SAFE_RENDERING_ORACLE with the violation texts of the rules it breaks, so
// each named rule of safeRenderingViolations is shown to fail on its own.
const SAFE_RENDERING_FAULTS=Object.freeze({
 'file-name-unescaped':['<div class="button-row project-archive-row"><span>${esc(name)}</span>','<div class="button-row project-archive-row"><span>${name}</span>',['files: element img','files: navigable attribute src','files: handler attribute onerror']],
 'preview-text-as-markup':['if(text!==undefined)node.textContent=String(text);return node;};','if(text!==undefined)node.innerHTML=String(text);return node;};',['preview text: element script','preview text: element img','preview text: handler attribute onerror']],
 'provenance-link-unchecked':["const href=safeLinkTarget('#'+provenanceAnchor(kind,id),{kind:'FRAGMENT'});","const href='#provenance-'+kind+'-'+id;",[': link #provenance-raw-raw ',': link #provenance-prompt-prompt ',': link #provenance-evidence-evidence ']]
});
// File preview status and kind (39.17, corrections R1-02 item 3). The status is derived from the current project at each
// open by the production functions (filePreviewView, previewStatus): "Provisional: not yet accepted" while the stage
// recorded on the artifact's canonical record is not COMPLETE, "Accepted in this project" when it is, "Authorized for
// delivery" only when the artifact is listed in the current AUTHORIZED delivery record; never "Released" or "Delivered".
// The expected texts are literals here. A file is shown when its media type or its extension is listed.
const PREVIEW_UNSUPPORTED='This kind of file cannot be shown here. Use Save a copy.';
async function previewStatusesAndKinds(appSource,r){
 const p=r.core.createBlankState('SYNTHETIC-PREVIEW-STATUS');r.engine.ensureShape(p);const scope=r.engine.currentScope(p);
 for(const [id,filename] of [['PREVIEW-A','a.txt'],['PREVIEW-B','b.txt']])p.projectData.artifacts.push(r.copy({id,stage:5,active:true,scope,fields:{ARTIFACT_ID:id,FILENAME:filename,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'}}));
 // The same stage recorded in the other forms the engine reads for an artifact's owning stage, with no .stage field.
 const STAGE_FORMS=Object.freeze([['PREVIEW-STAGE-FIELD','fields.STAGE',{fields:{STAGE:5}}],['PREVIEW-STAGE-TOP','STAGE',{STAGE:5}],['PREVIEW-STAGE-LINEAGE','lineage.stage',{lineage:{stage:5}}],['PREVIEW-STAGE-NAMED','fields.STAGE "STAGE 05"',{fields:{STAGE:'STAGE 05'}}]]);
 for(const [id,,form] of STAGE_FORMS)p.projectData.artifacts.push(r.copy({id,active:true,scope,...form,fields:{ARTIFACT_ID:id,FILENAME:id+'.txt',AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',...(form.fields||{})}}));
 const delivery=(id,state,listed)=>r.copy({id,stage:30,active:true,scope,fields:{DELIVERY_ID:id,DELIVERY_STATE:state,AUTHORIZED_ARTIFACT_IDS:listed}});
 const {ui}=bindUI(r,appSource,p),dom=previewDocument(),savedDocument=r.runtime.document,observed=[],kinds=[];
 const stored=(filename,mediaType,text)=>({blob:new Blob([text]),filename,mediaType,sha256:'c'.repeat(64)});
 r.runtime.document={...savedDocument,createElement:dom.createElement};
 try{
  const open=async(label,id,expected)=>{
   const view=await ui.previewView(id,stored(id==='PREVIEW-A'?'a.txt':'b.txt','text/plain','preview status text')),shown=dom.serialize(ui.previewPanel(view).panel);
   assert.equal(view.status,expected,'FILE_PREVIEW_STATUS_ORACLE: '+label);
   assert(shown.includes('<p class="help">'+expected+'</p>')&&!/Released|Delivered/.test(shown),'FILE_PREVIEW_STATUS_ORACLE: the panel must show only '+JSON.stringify(expected)+' ('+label+')');
   observed.push([label,view.status]);
  };
  assert.notEqual(p.stages[5].status,'COMPLETE','FILE_PREVIEW_STATUS_FIXTURE_ORACLE: Stage 05 starts incomplete');
  await open('recorded stage not complete','PREVIEW-A','Provisional: not yet accepted');
  p.stages[5].status='COMPLETE';
  await open('recorded stage complete (same artifact, opened again)','PREVIEW-A','Accepted in this project');
  for(const [id,label] of STAGE_FORMS){assert.equal(p.projectData.artifacts.find(item=>item.id===id).stage,undefined,'FILE_PREVIEW_STATUS_FIXTURE_ORACLE: '+label);await open('recorded stage complete, held as '+label,id,'Accepted in this project');}
  p.projectData.deliveryRecords.push(delivery('DELIVERY-PREVIEW-1','AUTHORIZED',['PREVIEW-A']));
  await open('listed in the current AUTHORIZED delivery record (same artifact, opened again)','PREVIEW-A','Authorized for delivery');
  await open('not listed in the AUTHORIZED delivery record','PREVIEW-B','Accepted in this project');
  p.projectData.deliveryRecords.push(delivery('DELIVERY-PREVIEW-2','DELIVERED',['PREVIEW-B']),delivery('DELIVERY-PREVIEW-3','RELEASED',['PREVIEW-B']));
  await open('listed only in records that are not AUTHORIZED','PREVIEW-B','Accepted in this project');
  p.stages[5].status='IN_PROGRESS';
  await open('stage no longer complete, still authorized','PREVIEW-A','Authorized for delivery');
  await open('stage no longer complete, not authorized','PREVIEW-B','Provisional: not yet accepted');
  for(const [label,filename,mediaType,expected] of [['listed extension, generic media type','notes.md','application/octet-stream','TEXT'],['listed media type, unlisted extension','table.data','text/csv','TEXT'],['neither listed','data.bin','application/x-closed-loop-test','UNSUPPORTED']]){
   const view=await ui.previewView('PREVIEW-A',stored(filename,mediaType,'preview kind marker')),shown=dom.serialize(ui.previewPanel(view).panel);
   assert.equal(view.kind,expected,'FILE_PREVIEW_KIND_ORACLE: '+label);
   if(expected==='TEXT')assert(shown.includes('<pre class="data-text-page">preview kind marker</pre>'),'FILE_PREVIEW_KIND_ORACLE: '+label+' is shown');
   else assert(shown.includes('<p class="notice">'+PREVIEW_UNSUPPORTED+'</p>')&&!shown.includes('<pre')&&!shown.includes('preview kind marker'),'FILE_PREVIEW_UNSUPPORTED_ORACLE: '+label);
   kinds.push([label,view.kind]);
  }
  // A zero-byte file of a listed kind: shown whole, and its Details state 0 shown bytes (0 is a count, not absent).
  {const view=await ui.previewView('PREVIEW-A',stored('empty.txt','text/plain','')),shown=dom.serialize(ui.previewPanel(view).panel);
   assert(view.kind==='TEXT'&&view.shownBytes===0&&shown.includes('<p class="help">Shown bytes: 0</p>')&&!shown.includes('Shown bytes: None'),'FILE_PREVIEW_SHOWN_BYTES_ORACLE: '+JSON.stringify({kind:view.kind,shownBytes:view.shownBytes}));
   kinds.push(['zero-byte listed kind',view.kind]);}
  // Opening a preview through the production previewArtifact calls no store method, no persistReplacement, no
  // recordMobileExport (no acceptance receipt), no view capture and no fetch, and leaves history.state as it was.
  const inserted=[],row={isConnected:true,after(node){inserted.push(node);}},control={dataset:{previewArtifact:'PREVIEW-A'},closest:()=>row,isConnected:true,focus(){}},savedHistory=r.runtime.history,savedFetch=r.runtime.fetch,historyCalls=[],fetches=[];
  const state={closedLoopHistory:true,jobId:p.job.JOB_ID,view:{activeView:'Files'}},stateBefore=JSON.stringify(state);
  r.runtime.history={state,replaceState(){historyCalls.push('replaceState');},pushState(){historyCalls.push('pushState');},back(){historyCalls.push('back');}};r.runtime.fetch=async()=>{fetches.push('fetch');};
  let calls;try{calls=await ui.previewOpen('PREVIEW-A',stored('a.txt','text/plain','preview write check'),control);}finally{r.runtime.history=savedHistory;r.runtime.fetch=savedFetch;}
  assert(inserted.length===1&&JSON.stringify([...calls,...historyCalls,...fetches])==='[]'&&JSON.stringify(state)===stateBefore,'FILE_PREVIEW_NO_WRITE_ORACLE: '+JSON.stringify({inserted:inserted.length,calls,historyCalls,fetches,state}));
 }finally{r.runtime.document=savedDocument;}
 return {previewStatuses:observed,previewKinds:kinds,previewWrites:0};
}
// Each fault restores a wrong status or kind rule, or makes opening a preview write; each must fail the cases above
// with its own oracle.
const PREVIEW_STATUS_FAULTS=Object.freeze({
 'status-always-provisional':['function previewStatus(record,artifactId){',"function previewStatus(record,artifactId){return 'Provisional: not yet accepted';",'FILE_PREVIEW_STATUS_ORACLE'],
 'status-always-accepted':['function previewStatus(record,artifactId){',"function previewStatus(record,artifactId){return 'Accepted in this project';",'FILE_PREVIEW_STATUS_ORACLE'],
 'status-reads-stage-only':["const stage=Number(String(record?.stage??record?.STAGE??record?.fields?.STAGE??record?.lineage?.stage??'').replace(/^STAGE\\s+/i,''));","const stage=Number(record?.stage);",'FILE_PREVIEW_STATUS_ORACLE'],
 'shown-bytes-zero-as-none':["view.shownBytes?'1–'+view.shownBytes:0]","view.shownBytes?'1–'+view.shownBytes:'None']",'FILE_PREVIEW_SHOWN_BYTES_ORACLE'],
 'status-authorized-unlisted':["if(delivery&&safe(recordValue(delivery,'AUTHORIZED_ARTIFACT_IDS')).map(String).includes(String(artifactId)))return 'Authorized for delivery';","if(delivery)return 'Authorized for delivery';",'FILE_PREVIEW_STATUS_ORACLE'],
 'unsupported-as-text':["if(!PREVIEW_MEDIA_TYPES.includes(media)&&!PREVIEW_EXTENSIONS.includes(extension))return {...view,kind:'UNSUPPORTED'};","if(false)return {...view,kind:'UNSUPPORTED'};",'FILE_PREVIEW_KIND_ORACLE'],
 'kind-by-media-type-only':["if(!PREVIEW_MEDIA_TYPES.includes(media)&&!PREVIEW_EXTENSIONS.includes(extension))return {...view,kind:'UNSUPPORTED'};","if(!PREVIEW_MEDIA_TYPES.includes(media))return {...view,kind:'UNSUPPORTED'};",'FILE_PREVIEW_KIND_ORACLE'],
 'kind-by-extension-only':["if(!PREVIEW_MEDIA_TYPES.includes(media)&&!PREVIEW_EXTENSIONS.includes(extension))return {...view,kind:'UNSUPPORTED'};","if(!PREVIEW_EXTENSIONS.includes(extension))return {...view,kind:'UNSUPPORTED'};",'FILE_PREVIEW_KIND_ORACLE'],
 'preview-records-export':["const view=await filePreviewView(artifactId),row=","const view=await filePreviewView(artifactId);await recordMobileExport('ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED',new Blob([]),view.filename);const row=",'FILE_PREVIEW_NO_WRITE_ORACLE'],
 'preview-saves-view':["const view=await filePreviewView(artifactId),row=","const view=await filePreviewView(artifactId);await captureCurrentView();const row=",'FILE_PREVIEW_NO_WRITE_ORACLE'],
 'preview-changes-history-state':["const view=await filePreviewView(artifactId),row=","const view=await filePreviewView(artifactId);history.replaceState({...history.state,previewed:true},'');const row=",'FILE_PREVIEW_NO_WRITE_ORACLE']
});
const RUNTIME_SOURCE_NAMES=Object.freeze(['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js']);
export async function verifyOperatorSafetyFeedback({appSource=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),promptSource=fs.readFileSync(process.env.PROMPT_SOURCE||'prompt-engine.js','utf8'),withPanelFaults=false}={}){
 const names=RUNTIME_SOURCE_NAMES,sourceOverrides=Object.fromEntries(names.map(file=>[file,fs.readFileSync(file,'utf8')])),cases=[];
 sourceOverrides['prompt-engine.js']=promptSource;
 // One seeded Stage 01 job serves the missing-evidence response below and the Stage 01 summary panel response: each
 // response is staged, captured and prepared on its own from the seeded project, which neither changes (asserted
 // before the panels use it), so the costly seeding is paid once per run.
 const stageOneRuntime=projectStoreRuntime({sourceOverrides}),stageOneSeed=await createStageOneIngestionFixture(stageOneRuntime);
 const seedDigest=()=>sha(JSON.stringify([stageOneSeed.p,stageOneSeed.prompt,stageOneSeed.manifest])),seededDigest=seedDigest();
 {
  const r=stageOneRuntime,f=stageOneSeed,slot=f.manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert(slot);
  const bytes=Buffer.from('Exact required returned evidence.'),envelope=stageOneResponseEnvelope(r,f.p,f.prompt);envelope.attachments=[{temporaryKey:'support',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'exact-evidence.txt',mediaType:'text/plain',byteSize:bytes.length,sha256:sha(bytes),required:true}];envelope.evidence[0].attachmentRef={tempKey:'support'};
  const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce}),raw=r.ingestion.captureRaw(f.p,{stage:1,text,promptRecord:f.prompt,transport:{...staged,authority:'AUTHORITATIVE_RESPONSE_FILE'}}),prepared=r.ingestion.prepareCaptured(raw.project,{rawResponseId:raw.rawRecord.rawResponseId});
  assert.equal(prepared.validation.valid,false);assert(prepared.validation.issues.some(row=>row.code==='MISSING_REQUIRED_ATTACHMENT'),'MISSING_ATTACHMENT_INTENDED_BOUNDARY_ORACLE');
  const {ui,node}=bindUI(r,appSource,prepared.project),slots=ui.slots(),validation=ui.validation(1);assert(slots.includes('exact-evidence.txt ('+bytes.length+' bytes)'),'EXPECTED_RETURNED_FILE_DISPLAY_ORACLE');assert(slots.includes('data-returned-slot="'+slot.attachmentSlotId+'"'));assert.match(slots,/required/);assert.match(slots,/No file selected/);assert.match(validation,/Returned files need correction/,'MISSING_ATTACHMENT_VISIBLE_ORACLE');assert.doesNotMatch(ui.proposal(1),/id="accept-proposal"/,'MISSING_ATTACHMENT_NOT_ACCEPTABLE_ORACLE');
  ui.present(prepared,null);assert.match(node('#app-live-status').textContent,/Returned file validation failed/,'ATTACHMENT_LIVE_REGION_ORACLE');assert.match(node('#app-live-status').textContent,/exact-evidence\.txt/,'ATTACHMENT_LIVE_REGION_EXACT_FILE_ORACLE');
  cases.push({caseId:'UI-EXACT-RETURNED-FILE-AND-MISSING-EVIDENCE',result:'PASS',issuedSlot:true,actualMissingAttachmentValidation:true,acceptanceAbsent:true});
 }
 {
  const r=projectStoreRuntime({sourceOverrides}),p=r.core.createBlankState('SYNTHETIC-RELEASE-VISUAL'),scope=r.engine.currentScope(p),release={id:'SYNTHETIC-RELEASE',stage:27,active:true,scope,fields:{RELEASE_ID:'SYNTHETIC-RELEASE',DETERMINATION:'ACCEPTED'}},blocker={id:'SYNTHETIC-BLOCKER',stage:27,active:true,scope,fields:{BLOCKER_ID:'SYNTHETIC-BLOCKER',STATUS:'OPEN',WHY_WORK_CANNOT_CONTINUE:'Release proof remains missing.',DOWNSTREAM_WORK_STOPPED:'STAGE 27'}};p.projectData.releaseRecords.push(r.copy(release));p.projectData.blockers.push(r.copy(blocker));
  assert(r.engine.detectCurrentContradictions(p).some(row=>row.type==='ACCEPTED_RELEASE_WITH_BLOCKER'),'RELEASE_RENDER_CONTRADICTION_SETUP_ORACLE');const {ui}=bindUI(r,appSource,p),html=ui.release(),status=html.match(/<span class="status [^"]*">([^<]*)<\/span>/)?.[1];assert(status,'RELEASE_RENDER_STATUS_PRESENT_ORACLE');assert.notEqual(status,'ACCEPTED','RELEASE_RENDER_CONTRADICTION_ORACLE');assert.doesNotMatch(html,/<span class="status (?:complete|success|accepted)">/,'RELEASE_RENDER_CONTRADICTION_ORACLE');
  cases.push({caseId:'UI-CONTRADICTORY-RELEASE-IS-NOT-ACCEPTED',result:'PASS',actualContradiction:true,renderedDetermination:status,fixtureLimit:'Populated synthetic canonical records for false-acceptance counterexample; no assertion of a complete conforming release.'});
 }
 {
  const r=projectStoreRuntime({sourceOverrides}),p=r.core.createBlankState('SYNTHETIC-UNTRUSTED-DISPLAY'),{ui}=bindUI(r,appSource,p),vectors=['<script>globalThis.__unsafe=true</script>','"><img src=x onerror="globalThis.__unsafe=true">','<a href="javascript:globalThis.__unsafe=true">open</a>','<a href="data:text/html,unsafe">open</a>','<a href="file:///private">open</a>','<a href="https://unexpected.invalid/" target="_blank">open</a>','<style>body{background:red!important}</style>','" style="background:url(https://unexpected.invalid/)" onclick="unsafe()'];
  for(const value of vectors){const html=ui.field('Imported extension value',value);assert.doesNotMatch(html,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_LITERAL_RENDER_ORACLE');assert(html.includes('&lt;')||html.includes('&quot;'),'UNTRUSTED_LITERAL_RENDER_ORACLE');const details=ui.details('Preserved imported text',value,true),id=details.match(/data-detail-id="(\d+)"/)[1],body={innerHTML:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';}},node={dataset:{detailId:id},querySelector:()=>body};ui.renderDetail(node);assert.doesNotMatch(body.innerHTML,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_DISCLOSURE_RENDER_ORACLE');}
  // A list disclosure shows its item count under the same boundary. A stored value that is not an array (for example a
  // retained or imported gate-reason list that carries its own "length") is shown as text in the summary, never as markup.
  // Both list renderings (the application and its restored fault) bind afresh into one runtime of their own.
  const listRuntime=projectStoreRuntime({sourceOverrides}),listSummary=source=>{const bound=bindUI(listRuntime,source,r.core.createBlankState('SYNTHETIC-UNTRUSTED-LIST'));
   for(const value of vectors){const html=bound.ui.details('Completion gate is not satisfied.',{length:value},false,null,true);assert.doesNotMatch(html,/<script|<img|<a\b|<style|<[^>]+\s(?:onclick|onerror|style|href)=/i,'UNTRUSTED_LIST_COUNT_RENDER_ORACLE');assert(html.includes('&lt;')||html.includes('&quot;'),'UNTRUSTED_LIST_COUNT_RENDER_ORACLE');}
   assert.match(bound.ui.details('Completion gate is not satisfied.',['first','second'],false,null,true),/<span>2<\/span>/,'UNTRUSTED_LIST_COUNT_RENDER_ORACLE: an ordinary list keeps its count');};
  listSummary(appSource);
  {const before="kind==='array'||kind==='list'?esc(value.length):",after="kind==='array'||kind==='list'?value.length:";assert.equal(appSource.split(before).length,2,'UNTRUSTED_LIST_COUNT_FAULT_ANCHOR_ORACLE');assert.throws(()=>listSummary(appSource.replace(before,after)),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes('UNTRUSTED_LIST_COUNT_RENDER_ORACLE'),'UNTRUSTED_LIST_COUNT_INTENDED_FAULT_ORACLE');}
  for(const value of ['../secret.txt','folder/../../secret.txt','/absolute.txt','bad\u0000name.txt','bad\u202ename.txt'])assert.throws(()=>r.runtime.closedLoopHash.normalizeFilename(value,{allowPath:true}),/UNSAFE_FILENAME/,'UNSAFE_FILENAME_PRESENTATION_BOUNDARY_ORACLE');assert.equal(r.runtime.closedLoopHash.normalizeFilename('safe-report.txt').canonicalPath,'safe-report.txt');
  cases.push({caseId:'UI-UNTRUSTED-MARKUP-URL-ATTRIBUTE-CSS-AS-TEXT',result:'PASS',vectors:vectors.length,lazyDisclosureExercised:true,unsafeFilenameControls:5,externalNavigation:'Application renders untrusted URLs as text; no navigable external URL feature is exercised or fabricated.'});
 }
 {
  // Closed link and download-name policy (specification 39.17) and a hostile project on every view.
  const r=projectStoreRuntime({sourceOverrides}),{ui}=bindUI(r,appSource,r.core.createBlankState('SYNTHETIC-LINK-POLICY')),link=ui.linkTarget,origin={kind:'EXTERNAL',allowedOrigins:['https://allowed.example']};
  assert.equal(link('#prov-raw-1',{kind:'FRAGMENT'}),'#prov-raw-1','SAFE_LINK_TARGET_ORACLE: a same-page anchor is accepted');
  for(const value of ['#','#a b','#a"b','#<x>','prov-raw-1','https://allowed.example/','#a\u0007'])assert.equal(link(value,{kind:'FRAGMENT'}),null,'SAFE_LINK_TARGET_ORACLE: fragment '+JSON.stringify(value));
  assert.equal(link('https://allowed.example/report?x=1',origin),'https://allowed.example/report?x=1','SAFE_LINK_TARGET_ORACLE: an https address of an allowed origin is accepted');
  assert.equal(link('mailto:owner@allowed.example',{kind:'EXTERNAL',allowMailto:true}),'mailto:owner@allowed.example','SAFE_LINK_TARGET_ORACLE: mailto is accepted when the caller asks for it');
  for(const [value,options]of [['https://allowed.example/',{kind:'EXTERNAL'}],['https://other.example/',origin],['https://user:pw@allowed.example/',origin],['https://user@allowed.example/',origin],['https://allowed.example/\u0007',origin],['https://allowed.example/\u0085',origin],['\u0000https://allowed.example/',origin],['http://allowed.example/',{...origin,allowedOrigins:['http://allowed.example']}],['javascript:alert(1)',origin],['data:text/html,x',origin],['file:///private',origin],['blob:https://allowed.example/1',origin],['custom-scheme://allowed.example/',origin],['mailto:owner@allowed.example',origin],['not a url',origin],['https://allowed.example/',{kind:'OTHER',allowedOrigins:['https://allowed.example']}]])assert.equal(link(value,options),null,'SAFE_LINK_TARGET_ORACLE: '+JSON.stringify(value));
  const name=ui.downloadName;
  for(const [value,expected]of [['stage-05.closed-loop.zip','stage-05.closed-loop.zip'],['SYNTHETIC-JOB.backup.closed-loop.json.gz','SYNTHETIC-JOB.backup.closed-loop.json.gz'],['résumé report.txt','résumé report.txt'],['folder/inner/report.txt','report.txt'],['..\\..\\report.txt','report.txt'],['bell\u0007name.txt','bellname.txt'],['c1\u0085name.txt','c1name.txt'],['evil\u202etxt.exe','eviltxt.exe'],['isolate\u2066x\u2069.txt','isolatex.txt'],['',"download"],[null,'download'],['folder/','download'],['\u0007\u202e','download']])assert.equal(name(value),expected,'SAFE_DOWNLOAD_NAME_ORACLE: '+JSON.stringify(value));
  const clicked=[],{document:savedDocument,URL:savedURL}=r.runtime;r.runtime.document={...savedDocument,createElement:()=>({click(){clicked.push(this.download);}})};r.runtime.URL={createObjectURL:()=>'blob:controlled',revokeObjectURL(){}};
  try{ui.downloadBlob(new Blob(['x']),'folder/evil\u202etxt.exe');ui.downloadBlob(new Blob(['x']),'stage-05.closed-loop.zip');}finally{Object.assign(r.runtime,{document:savedDocument,URL:savedURL});}
  assert.deepEqual(clicked,['eviltxt.exe','stage-05.closed-loop.zip'],'SAFE_DOWNLOAD_NAME_ORACLE: a download uses the safe name and keeps a canonical name unchanged');
  assert.deepEqual([...await ui.mobileExport(new Blob(['x']),'folder/evil\u202etxt.exe'),...await ui.mobileExport(new Blob(['x']),'stage-05.closed-loop.zip')],['eviltxt.exe','stage-05.closed-loop.zip'],'SAFE_DOWNLOAD_NAME_ORACLE: an acceptance export records the name the download used');
  // The History recovery backup and the project package build their names from the project's JOB_ID (project data).
  const routeClicks=[],routeJob='folder\\inner/evil\u0007\u202etxt';r.runtime.document={...savedDocument,createElement:()=>({click(){routeClicks.push(this.download);}})};r.runtime.URL={createObjectURL:()=>'blob:controlled',revokeObjectURL(){}};let packageRecorded;
  try{await ui.historyBackup(routeJob,new Blob(['x']));packageRecorded=await ui.packageDownload(routeJob,new Blob(['x']));}finally{Object.assign(r.runtime,{document:savedDocument,URL:savedURL});}
  assert.equal(routeClicks[0],'eviltxt.history-recovery.closed-loop.enc.json','SAFE_DOWNLOAD_NAME_ORACLE: a History recovery backup download uses the safe name');
  assert.deepEqual([routeClicks[1],...packageRecorded],['eviltxt.closed-loop.json.gz','eviltxt.closed-loop.json.gz'],'SAFE_DOWNLOAD_NAME_ORACLE: a project package download uses the safe name and records it');
  // A provenance target the link policy refuses renders no link (no anchor with an empty or unchecked href).
  assert.equal(ui.provenanceLink('raw','r 1','Preserved raw response'),'<a href="#provenance-raw-r-1">Preserved raw response</a>','SAFE_LINK_TARGET_ORACLE: a provenance link names its mapped anchor');
  assert.equal(ui.provenanceLink('raw "kind"','r1','Preserved raw response'),'','SAFE_LINK_TARGET_ORACLE: a refused provenance target renders no link');
  verifyProvenancePage(appSource,r);
  const rendered=await hostileRender(appSource,r),faults=[];
  for(const [fault,[before,after,violationTexts]]of Object.entries(SAFE_RENDERING_FAULTS)){assert.equal(appSource.split(before).length,2,'SAFE_RENDERING_FAULT_ANCHOR_ORACLE: '+fault);await assert.rejects(hostileRender(appSource.replace(before,after),r),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes('SAFE_RENDERING_ORACLE')&&violationTexts.every(text=>String(error.message).includes(text)),'SAFE_RENDERING_INTENDED_FAULT_ORACLE: '+fault);faults.push(fault);}
  const previewRules=await previewStatusesAndKinds(appSource,r),previewFaults=[];
  for(const [fault,[before,after,oracle]]of Object.entries(PREVIEW_STATUS_FAULTS)){assert.equal(appSource.split(before).length,2,'FILE_PREVIEW_FAULT_ANCHOR_ORACLE: '+fault);await assert.rejects(previewStatusesAndKinds(appSource.replace(before,after),r),error=>error.code==='ERR_ASSERTION'&&String(error.message).includes(oracle),'FILE_PREVIEW_INTENDED_FAULT_ORACLE: '+fault);previewFaults.push(fault);}
  cases.push({caseId:'UI-HOSTILE-PROJECT-RENDERS-AS-TEXT-WITH-CLOSED-LINKS',result:'PASS',hostileValues:HOSTILE_VALUES.length,...rendered,faultsDetected:faults,...previewRules,previewFaultsDetected:previewFaults,boundary:'Generated markup of the production view functions; browser parsing is not exercised.'});
 }
 {
  // Expose the actual prompt binding owner without changing its logic. This
  // isolates the independence boundary; it does not bypass an upstream gate
  // and pretend that a complete Stage 26 handoff was executed.
  const anchor='globalThis.closedLoopPromptEngine=Object.freeze(';assert.equal(promptSource.split(anchor).length,2);
  const exposed=promptSource.replace(anchor,'globalThis.__semanticBindingForTest=buildSemanticReviewBinding;'+anchor),r=projectStoreRuntime({sourceOverrides:{...sourceOverrides,'prompt-engine.js':exposed}}),p=r.core.createBlankState('SYNTHETIC-INDEPENDENCE-UI');r.engine.ensureShape(p);
  const reviewer={id:'CONTEXT-REVIEWER',stage:26,active:true,source:'HUMAN_REVIEWER_CONTEXT',fields:{CONTEXT_ID:'CONTEXT-REVIEWER',EXTERNAL_CONTEXT_IDENTIFIER:'SHARED-CONTEXT',CONTAMINATION_STATUS:'NONE'}},author={id:'CONTEXT-AUTHOR',stage:26,active:true,source:'APPLICATION',fields:{CONTEXT_ID:'CONTEXT-AUTHOR',EXTERNAL_CONTEXT_IDENTIFIER:'SHARED-CONTEXT',CONTAMINATION_STATUS:'NONE'}};
  p.projectData.freshContexts.push(r.copy(reviewer),r.copy(author));p.projectData.acceptedChanges.push(r.copy({changeId:'CHANGE-AUTHOR',stage:26,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'COMPLETE',promptId:'INSTRUCTION-AUTHOR',rawResponseId:'RESPONSE-AUTHOR'}));p.projectData.generatedPrompts.push(r.copy({instructionId:'INSTRUCTION-AUTHOR',operationReservationId:'RESERVATION-AUTHOR',contextManifest:{semanticReviewBinding:{authorContextId:'CONTEXT-AUTHOR'}}}));
  const {ui,node}=bindUI(r,appSource,p),binding=()=>r.runtime.__semanticBindingForTest(26,p,'SEMANTIC_REVIEW',r.copy({reviewerContextId:'CONTEXT-REVIEWER'}));
  const checkFailure=()=>{let error;try{binding();}catch(value){error=value;}assert(error,'INDEPENDENCE_BLOCKED_BINDING_ORACLE');ui.report(error);assert.match(node('#app-live-status').textContent,/Independent review is blocked/,'INDEPENDENCE_LIVE_REGION_ORACLE');assert.match(node('#app-live-status').textContent,/author or fresh-reviewer preparation/,'INDEPENDENCE_RECOVERY_GUIDANCE_ORACLE');assert.doesNotMatch(node('#app-live-status').textContent,/CHANGE-AUTHOR|CONTEXT-AUTHOR/,'INDEPENDENCE_PUBLIC_ID_PRIVACY_ORACLE');assert.equal(error.code,'SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED','INDEPENDENCE_TYPED_ERROR_ORACLE');assert(node('#operation-error').innerHTML.includes(error.message),'INDEPENDENCE_TECHNICAL_DETAILS_RETAINED_ORACLE');return error;};
  const reused=checkFailure();assert.match(reused.message,/not independently established from author CHANGE-AUTHOR/);
  p.projectData.freshContexts[0].fields.EXTERNAL_CONTEXT_IDENTIFIER='DISTINCT-REVIEWER-CONTEXT';const control=binding();assert.equal(control.bindingStatus,'BOUND','INDEPENDENCE_VALID_CONTROL_ORACLE');assert.equal(control.reviewerContextId,'CONTEXT-REVIEWER');assert.equal(control.authorContextId,'CONTEXT-AUTHOR');
  p.projectData.acceptedChanges[0].rawResponseId='';const unknown=checkFailure();assert.match(unknown.message,/lacks its actual operation reservation or raw response provenance/,'INDEPENDENCE_UNKNOWN_PROVENANCE_ORACLE');
  cases.push({caseId:'UI-INDEPENDENCE-BLOCKER-TYPED-AND-ACTIONABLE',result:'PASS',reusedExternalContextRejected:true,distinctRegisteredContextAccepted:true,missingAuthorProvenanceBlocked:true,technicalDetailsPreserved:true,boundary:'Actual prompt binding, independence evaluator and UI error reporter; synthetic provenance isolates the boundary, not a full Stage 26 or external-agent journey.'});
 }
 assert.equal(seedDigest(),seededDigest,'STAGE01_SHARED_SEED_UNCHANGED_ORACLE: the missing-evidence response changed the seeded Stage 01 job.');
 const panelRuntime=stageOneRuntime;cases.push(...await verifyRecordAndResultPanels({appSource,sourceOverrides,runtime:panelRuntime,stageOneSeed}));
 // On request the panel faults run here, in the runtime the unfaulted panels just passed in.
 const panelFaultRows=withPanelFaults?await panelFaultOutcomes({appSource,sourceOverrides,runtime:panelRuntime}):null;
 return {schema:'closed-loop-operator-safety-feedback-check/1',passed:true,synthetic:true,actualBrowser:false,sourceSha256:{...Object.fromEntries(names.map(file=>[file,sha(sourceOverrides[file])])),'app-core.js':sha(appSource),'test-operator-safety-feedback.mjs':sha(fs.readFileSync(import.meta.filename))},...(panelFaultRows?{panelFaults:panelFaultRows}:{}),cases};
}
// Record and result panels. The panel cases share one prepared runtime: they read blank or fixture projects and bind
// the application source afresh for each case, so the runtime set-up is paid once per run rather than once per case.
const stageOneSummaryFixtures=new WeakMap();
// A caller may pass an unchanged seeded Stage 01 job of that runtime (stageOneSeed); otherwise one is seeded here.
export async function verifyRecordAndResultPanels({appSource,sourceOverrides,runtime=projectStoreRuntime({sourceOverrides}),stageOneSeed=null}){
 const cases=[];
 // Record and result panels. A disclosure page is rendered through the production renderDetail together with every
 // record that page shows open, as wireDetails does in the browser; rows are read from the produced markup.
 const shown=(ui,title,offset=0)=>{const found=ui.entries().filter(([,entry])=>entry.title===title).at(-1);assert(found,'RECORD_PANEL_DISCLOSURE_ORACLE: '+title);found[1].offset=offset;const render=id=>{const body={innerHTML:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){this.innerHTML='';}};ui.renderDetail({dataset:{detailId:String(id)},querySelector:()=>body});return body.innerHTML+[...body.innerHTML.matchAll(/<details class="record-card" data-detail-id="(\d+)" open>/g)].map(match=>render(match[1])).join('');};return render(found[0]);};
 const rowValues=(html,name)=>[...html.matchAll(/<div class="record-key">([^<]*)<\/div><div class="record-value[^"]*">([^<]*)<\/div>/g)].filter(match=>match[1]===name).map(match=>match[2]);
 const rowCount=(html,name)=>html.split('<div class="record-key">'+name+'</div>').length-1;
 {
  // Stage 01 acceptance summary (specification 3.4: counts are application-calculated). Captured statements live under
  // each unit of the capture; the summary counts those, and Stage 01 keeps its summary-first review.
  // The prepared Stage 01 response depends on the runtime only, not on the application source, so it is prepared once per runtime.
  const r=runtime,{capture,statements,prepared}=stageOneSummaryFixtures.get(r)||stageOneSummaryFixtures.set(r,await (async()=>{
  const f=stageOneSeed??await createStageOneIngestionFixture(r),envelope=stageOneResponseEnvelope(r,f.p,f.prompt),capture=JSON.parse(envelope.stageData.INPUT_SET_CONTENTS),first=capture.units[0];
  first.extractedStatements.push(...['Second','Third'].map((ordinal,index)=>({statementKey:'statement-extra-'+(index+1),text:ordinal+' statement of the first unit.',statementClass:'FACT',sourceLocation:first.extractedStatements[0].sourceLocation})));
  envelope.stageData.INPUT_SET_CONTENTS=JSON.stringify(capture);
  const statements=capture.units.reduce((total,unit)=>total+unit.extractedStatements.length,0);assert(statements>capture.units.length,'STAGE01_PROPOSAL_SUMMARY_FIXTURE_ORACLE');
  const text=JSON.stringify(envelope),staged=await r.store.stageResponseFile({jobId:f.p.job.JOB_ID,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:f.manifest.promptIdentity,packageId:f.manifest.packageId,operationReservationId:f.manifest.operationReservationId,challengeNonce:f.manifest.challengeNonce}),raw=r.ingestion.captureRaw(f.p,{stage:1,text,promptRecord:f.prompt,transport:{...staged,authority:'AUTHORITATIVE_RESPONSE_FILE'}}),prepared=r.ingestion.prepareCaptured(raw.project,{rawResponseId:raw.rawRecord.rawResponseId});
  assert.equal(prepared.validation.valid,true,'STAGE01_PROPOSAL_SUMMARY_FIXTURE_ORACLE: '+JSON.stringify(prepared.validation.issues));
  return {capture,statements,prepared};})()).get(r);
  const {ui}=bindUI(r,appSource,prepared.project),html=ui.proposal(1);
  assert.deepEqual(rowValues(html,'Controlled Input Units Accounted'),[String(capture.units.length)],'STAGE01_PROPOSAL_UNIT_COUNT_ORACLE');
  assert.deepEqual(rowValues(html,'Intent Statements Captured'),[String(statements)],'STAGE01_PROPOSAL_INTENT_COUNT_ORACLE');
  assert.match(html,/<summary>Advanced Stage 01 extraction details/,'STAGE01_PROPOSAL_SUMMARY_EXCEPTION_ORACLE');assert.doesNotMatch(html,/<details class="record-card" data-detail-id="\d+" open>/,'STAGE01_PROPOSAL_SUMMARY_EXCEPTION_ORACLE');
  cases.push({caseId:'UI-STAGE01-PROPOSAL-COUNTS-STATEMENTS-UNDER-UNITS',result:'PASS',units:capture.units.length,statements,summaryFirstReviewKept:true});
 }
 {
  // Proposal review (specification 39.7): the normal diff shows every column, the mandatory current value included,
  // without a per-record toggle, at most one page of records at a time.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-PROPOSAL-DIFF');r.engine.ensureShape(p);p.activeStage=4;
  const scope=r.engine.currentScope(p),change=i=>({canonicalCollection:'requirements',canonicalRecordId:'REQ-DIFF-'+i,canonicalField:'OBLIGATION',temporaryResponseKey:'requirement-'+i,normalizedValue:'proposed obligation '+i,jsonPointer:'/records/requirements/'+i+'/fields/OBLIGATION',evidenceIds:'evidence-'+i}),proposal=count=>({proposalId:'SYNTHETIC-DIFF-'+count,stage:4,status:'PENDING_OPERATOR_REVIEW',changes:Array.from({length:count},(_,i)=>change(i)),envelope:{stageData:{}},humanAuthorityCandidates:[]});
  for(let i=0;i<60;i++)p.projectData.requirements.push(r.copy({id:'REQ-DIFF-'+i,stage:4,active:true,scope,fields:{REQ_ID:'REQ-DIFF-'+i,OBLIGATION:'current obligation '+i}}));
  const {ui}=bindUI(r,appSource,p),columns=['Record Type','Temporary Key','Canonical Id','Field','Current Value','Proposed Value','Json Pointer','Evidence','Validation'],limit=20;
  for(const count of [45,60]){
   ui.pending(proposal(count));const html=ui.proposal(4);
   assert(html.includes(' open><summary>Proposal diff<span>'+count+'</span>'),'PROPOSAL_DIFF_OPEN_ORACLE: a proposal of '+count+' rows must start with its diff shown.');
   for(let offset=0;offset<count;offset+=limit){
    const page=shown(ui,'Proposal diff',offset),size=Math.min(limit,count-offset),range=prefix=>Array.from({length:size},(_,i)=>prefix+(offset+i));
    assert.equal(page.split('<summary>Record ').length-1,size,'PROPOSAL_DIFF_PAGE_LIMIT_ORACLE: page at '+offset);
    for(const column of columns)assert.equal(rowCount(page,column),size,'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: '+column+' is not shown for every record of the page at '+offset);
    assert.deepEqual(rowValues(page,'Current Value'),range('current obligation '),'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: current values at '+offset);
    assert.deepEqual(rowValues(page,'Proposed Value'),range('proposed obligation '),'PROPOSAL_DIFF_INLINE_VALUES_ORACLE: proposed values at '+offset);
   }
  }
  cases.push({caseId:'UI-PROPOSAL-DIFF-VALUES-SHOWN-WITHOUT-RECORD-TOGGLES',result:'PASS',proposals:[45,60],columns,recordsPerPage:limit});
 }
 {
  // Regression display (specification 39.9): values follow the engine's effective determination in the current scope,
  // never the RESULT word; an incomplete definition is reported; the panel stays available after Stage 15.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-REGRESSION-DISPLAY');r.engine.ensureShape(p);
  const scope=r.engine.currentScope(p),required=Object.fromEntries(r.runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS.regressions.required.map(name=>[name,name==='ACTIVE_RETIRED_STATE'?'ACTIVE':'recorded'])),regression=(id,fields={})=>({id,stage:15,active:true,scope,fields:{REG_ID:id,DEFECT_ID:'SYNTHETIC-DEFECT',...required,...fields}}),execution=(id,regId,phase,result)=>({id,stage:15,active:true,scope,fields:{REG_EXEC_ID:id,REG_ID:regId,PHASE:phase,RESULT:result},relationships:{REG_ID:regId}});
  p.projectData.regressions.push(r.copy(regression('REG-UNSUPPORTED')),r.copy(regression('REG-INCOMPLETE',{CORRECTION:''})),r.copy(regression('REG-SUPPORTED')));
  p.projectData.regressionExecutions.push(r.copy(execution('EXEC-PRE-UNSUPPORTED','REG-UNSUPPORTED','PRE_CORRECTION','FAILED')),r.copy(execution('EXEC-POST-UNSUPPORTED','REG-UNSUPPORTED','POST_CORRECTION','SATISFIED')),r.copy(execution('EXEC-PRE-SUPPORTED','REG-SUPPORTED','PRE_CORRECTION','NOT A RESULT WORD')),r.copy(execution('EXEC-POST-SUPPORTED','REG-SUPPORTED','POST_CORRECTION','NOT A RESULT WORD')));
  for(const row of r.engine.records(p,'regressionExecutions'))assert.notEqual(r.engine.effectiveDetermination('regressionExecutions',row,null,p),'SATISFIED','REGRESSION_PANEL_FIXTURE_ORACLE: the production engine must not establish an unevidenced execution.');
  // The engine is the only authority consulted: a stand-in determination establishes the REG-SUPPORTED executions alone.
  const {ui}=bindUI(r,appSource,p);ui.engine({...r.engine,effectiveDetermination:(collection,row,test,project)=>collection==='regressionExecutions'&&String(r.engine.recordValue(row,'REG_ID'))==='REG-SUPPORTED'?'SATISFIED':r.engine.effectiveDetermination(collection,row,test,project)});
  assert.equal(ui.regression(14),'','REGRESSION_PANEL_STAGE_ORACLE: no regression exists before Stage 15.');
  for(const stage of [15,17,24,30]){
   assert.match(ui.regression(stage),/<h2 class="section-title">Regression lifecycle<\/h2>/,'REGRESSION_PANEL_STAGE_ORACLE: Stage '+stage);
   // Open at Stage 15, where regressions are recorded; reachable but collapsed at later stages so the phone layout keeps the instruction controls near.
   assert.equal(/<details class="record-card" data-detail-id="\d+" open><summary>Permanent regressions/.test(ui.regression(stage)),stage===15,'REGRESSION_PANEL_STAGE_ORACLE: Permanent regressions must start open only at Stage 15; Stage '+stage);const page=shown(ui,'Permanent regressions');
   assert.deepEqual(rowValues(page,'Regression'),['REG-UNSUPPORTED','REG-INCOMPLETE','REG-SUPPORTED'],'REGRESSION_PANEL_INLINE_ORACLE: every regression must be shown without a per-record toggle at Stage '+stage);
   assert.deepEqual(rowValues(page,'Definition'),['COMPLETE','INCOMPLETE','COMPLETE'],'REGRESSION_PANEL_DEFINITION_ORACLE: Stage '+stage);
   assert.deepEqual(rowValues(page,'Failure Reproduced'),['NO','NO','YES'],'REGRESSION_PANEL_ENGINE_DETERMINATION_ORACLE: failure reproduced at Stage '+stage);
   assert.deepEqual(rowValues(page,'Correction Verified'),['NO','NO','YES'],'REGRESSION_PANEL_ENGINE_DETERMINATION_ORACLE: correction verified at Stage '+stage);
   assert.deepEqual(rowValues(page,'Latest Applicable Run'),['EXEC-POST-UNSUPPORTED','NONE','EXEC-POST-SUPPORTED'],'REGRESSION_PANEL_LATEST_RUN_ORACLE: Stage '+stage);
  }
  cases.push({caseId:'UI-REGRESSION-DISPLAY-FOLLOWS-ENGINE-DETERMINATION',result:'PASS',stages:[15,17,24,30],unsupportedSuccessShownVerified:false,incompleteDefinitionReported:true,fixtureLimit:'Synthetic regression records; the supported control uses a stand-in engine determination, not real evidence.'});
 }
 {
  // Agent-written determination and controlling-evidence stage fields (Stages 25, 26, 29) are labelled as the agent's
  // statement and shown beside what the application itself calculated. Stored agent data is never changed.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-AGENT-STATEMENTS');r.engine.ensureShape(p);const scope=r.engine.currentScope(p);
  p.stages[26].agentData={PROCESS_REVIEW:'reviewed',PROCESS_CORRECTNESS_DETERMINATION:'SATISFIED',PRODUCT_CORRECTNESS_DETERMINATION:'SATISFIED',RECONCILED_DETERMINATION:'SATISFIED',CONTROLLING_REASON:'All evidence agrees.',CONTROLLING_EVIDENCE:'Audit summary.'};p.stages[26].gate={complete:false,reasons:['Process audit is not SATISFIED.']};
  p.projectData.processAudits.push(r.copy({id:'SYNTHETIC-PROCESS-AUDIT',stage:26,active:true,scope,fields:{PROCESS_AUDIT_ID:'SYNTHETIC-PROCESS-AUDIT',PROCESS_DETERMINATION:'SATISFIED'}}));
  p.stages[25].agentData={CONTROLLING_EVIDENCE:'Inspection notes.'};p.stages[25].derivedData={FINAL_REPRESENTATION_DETERMINATION:'UNDETERMINED',TOTAL_DELIVERY_ARTIFACTS:0};
  p.stages[29].agentData={REPRODUCTION_INSTRUCTIONS:'steps',CONTROLLING_EVIDENCE:'Chain notes.'};p.stages[29].derivedData={FINAL_EVIDENCE_CHAIN_DETERMINATION:'INCOMPLETE'};
  p.stages[4].agentData={REQUIREMENT_SUMMARY:'unrelated agent data'};
  const stored=JSON.stringify(p.stages),processAudit=r.engine.recordsForCurrentScope(p,'processAudits')[0],calculated=r.engine.effectiveDetermination('processAudits',processAudit,null,p),{ui}=bindUI(r,appSource,p),agent=' (Stated By The Agent)',application=' (Calculated By The Application)';
  assert.notEqual(calculated,'SATISFIED','AGENT_STATEMENT_FIXTURE_ORACLE: the unevidenced audit must not be established by the engine.');
  ui.accepted(26);let page=shown(ui,'Accepted agent data');
  for(const [name,value] of [['PROCESS CORRECTNESS DETERMINATION','SATISFIED'],['PRODUCT CORRECTNESS DETERMINATION','SATISFIED'],['RECONCILED DETERMINATION','SATISFIED'],['CONTROLLING REASON','All evidence agrees.'],['CONTROLLING EVIDENCE','Audit summary.']]){assert.deepEqual(rowValues(page,name+agent),[value],'AGENT_STATEMENT_LABEL_ORACLE: Stage 26 '+name);assert.equal(rowCount(page,name),0,'AGENT_STATEMENT_LABEL_ORACLE: Stage 26 '+name+' is shown without its agent label.');}
  assert.deepEqual(rowValues(page,'PROCESS CORRECTNESS DETERMINATION'+application),[calculated],'AGENT_STATEMENT_APPLICATION_ORACLE: process audit');
  assert.deepEqual(rowValues(page,'PRODUCT CORRECTNESS DETERMINATION'+application),['NOT RECORDED'],'AGENT_STATEMENT_APPLICATION_ORACLE: product audit');
  assert.deepEqual(rowValues(page,'RECONCILED DETERMINATION'+application),['NOT SATISFIED'],'AGENT_STATEMENT_APPLICATION_ORACLE: completion gate');
  assert.deepEqual(rowValues(page,'PROCESS REVIEW'),['reviewed'],'AGENT_STATEMENT_LABEL_ORACLE: other agent data keeps its own label.');
  for(const [stage,determination,value] of [[25,'FINAL REPRESENTATION DETERMINATION','UNDETERMINED'],[29,'FINAL EVIDENCE CHAIN DETERMINATION','INCOMPLETE']]){ui.accepted(stage);page=shown(ui,'Accepted agent data');assert.equal(rowValues(page,'CONTROLLING EVIDENCE'+agent).length,1,'AGENT_STATEMENT_LABEL_ORACLE: Stage '+stage);assert.equal(rowCount(page,'CONTROLLING EVIDENCE'),0,'AGENT_STATEMENT_LABEL_ORACLE: Stage '+stage);assert.deepEqual(rowValues(page,determination+application),[value],'AGENT_STATEMENT_APPLICATION_ORACLE: Stage '+stage);}
  ui.accepted(4);assert.equal(ui.entries().filter(([,entry])=>entry.title==='Accepted agent data').at(-1)[1].value,p.stages[4].agentData,'AGENT_STATEMENT_PASS_THROUGH_ORACLE: a stage without such fields must show its stored agent data unchanged.');
  assert.equal(JSON.stringify(p.stages),stored,'AGENT_STATEMENT_STORED_DATA_ORACLE: labelling changed stored stage data.');
  cases.push({caseId:'UI-AGENT-DETERMINATIONS-LABELLED-BESIDE-APPLICATION-RESULT',result:'PASS',stages:[25,26,29],storedDataUnchanged:true,applicationProcessDetermination:calculated});
 }
 {
  // Native result ready: the saved automatic results of the shown stage sit directly after the next action, each with
  // the engine's determination. Other results of the stage and results of other stages are not listed.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-NATIVE-RESULTS');r.engine.ensureShape(p);p.activeStage=22;const scope=r.engine.currentScope(p);
  p.projectData.deterministicResults.push(r.copy({id:'NATIVE-RESULT-22',stage:22,active:true,scope,source:'APPLICATION_TEST_RUNTIME',fields:{DET_RESULT_ID:'NATIVE-RESULT-22',TEST_ID:'SYNTHETIC-TEST',APPLICATION_DETERMINATION:'SATISFIED'},relationships:{TEST_ID:'SYNTHETIC-TEST'}}),r.copy({id:'EXTERNAL-RESULT-22',stage:22,active:true,scope,fields:{DET_RESULT_ID:'EXTERNAL-RESULT-22',TEST_ID:'SYNTHETIC-TEST'}}));
  p.projectData.adversarialResults.push(r.copy({id:'NATIVE-RESULT-24',stage:24,active:true,scope,source:'APPLICATION_TEST_RUNTIME',fields:{ADV_RESULT_ID:'NATIVE-RESULT-24',TEST_ID:'SYNTHETIC-TEST',APPLICATION_DETERMINATION:'SATISFIED'}}));
  const native=r.engine.records(p,'deterministicResults').find(row=>r.engine.recordId(row,'deterministicResults')==='NATIVE-RESULT-22'),determination=r.engine.evaluateResultConsistency('deterministicResults',native,null,p).determination,{ui}=bindUI(r,appSource,p);
  assert.notEqual(determination,'SATISFIED','NATIVE_RESULT_FIXTURE_ORACLE: the unevidenced runtime claim must not be established by the engine.');
  const html=ui.workflow(),action=html.indexOf('id="next-required-action"'),results=html.indexOf('<div class="panel" id="native-result-heading" tabindex="-1"><h2 class="section-title">Automatic test results</h2>'),between=html.slice(action,results);
  assert(action>=0&&results>action,'NATIVE_RESULT_PANEL_ORACLE: saved automatic results must follow the next action.');
  for(const later of ['This stage</strong>','id="execution-guidance"','id="prompt-heading"','id="stage-files"'])assert(!between.includes(later),'NATIVE_RESULT_PANEL_ORACLE: '+later+' separates the next action from the saved automatic results.');
  assert(html.slice(results).startsWith('<div class="panel" id="native-result-heading" tabindex="-1"><h2 class="section-title">Automatic test results</h2><p class="section-intro">1 automatic result saved for this stage.'),'NATIVE_RESULT_PANEL_ORACLE: only the automatic results of the shown stage are counted.');
  const page=shown(ui,'Saved automatic results');
  assert.deepEqual(rowValues(page,'Result'),['NATIVE-RESULT-22'],'NATIVE_RESULT_PANEL_ORACLE: listed results');assert.deepEqual(rowValues(page,'Application Determination'),[determination],'NATIVE_RESULT_DETERMINATION_ORACLE: the engine determination, not the runtime claim, must be shown.');
  p.activeStage=23;assert(!ui.workflow().includes('id="native-result-heading"'),'NATIVE_RESULT_PANEL_ORACLE: a stage without saved automatic results shows no result panel.');
  cases.push({caseId:'UI-NATIVE-RESULTS-FOLLOW-NEXT-ACTION-WITH-ENGINE-DETERMINATION',result:'PASS',shownDetermination:determination,focusTarget:'next-required-action (unchanged; recorded decision)'});
 }
 {
  // Accessible state and error relationship (specification 39.12). View buttons are tabs of a tablist, so their selected
  // state is valid. A refused field is marked invalid with the visible error as its error message; a control whose action
  // failed is described by that error. The relationship ends with the error. Refusal text is shown unchanged.
  const r=runtime,p=r.core.createBlankState('SYNTHETIC-ACCESSIBLE-RELATIONSHIPS');r.engine.ensureShape(p);const {ui,node}=bindUI(r,appSource,p);
  ui.header();const tabs=[...node('#view-tabs').innerHTML.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)].map(match=>match[1]);
  assert(tabs.length>1&&tabs.every(attributes=>/\bdata-view="[^"]+"/.test(attributes)&&/\brole="tab"/.test(attributes)&&/\baria-selected="(?:true|false)"/.test(attributes)),'VIEW_TAB_ROLE_ORACLE: every view button must be a tab that states whether it is selected.');
  assert.equal(tabs.filter(attributes=>attributes.includes('aria-selected="true"')).length,1,'VIEW_TAB_ROLE_ORACLE: exactly one view is selected.');
  assert(fs.readFileSync('index.html','utf8').includes('<nav class="view-tabs" id="view-tabs" role="tablist" aria-label="Project views"></nav>'),'VIEW_TAB_ROLE_ORACLE: the view buttons must be owned by a named tablist.');
  const answer=node('#synthetic-invalid-answer'),refusal='Synthetic answer is not one of the permitted options.';
  ui.report(Object.assign(new Error(refusal),{control:'#synthetic-invalid-answer'}));
  assert.equal(node('#operation-error').textContent,refusal,'ERROR_RELATIONSHIP_TEXT_ORACLE: the refusal text must be shown unchanged.');
  assert.deepEqual([answer.getAttribute('aria-invalid'),answer.getAttribute('aria-errormessage')],['true','operation-error'],'ERROR_RELATIONSHIP_ORACLE: a refused field must be marked invalid and name the visible error.');
  ui.announce('human answers saved');assert.deepEqual([answer.getAttribute('aria-invalid'),answer.getAttribute('aria-errormessage')],[null,null],'ERROR_RELATIONSHIP_RELEASE_ORACLE: the field stays marked after its error ended.');
  const button=node('#synthetic-action'),actionRefusal='Synthetic action was refused.';button.textContent='Synthetic action';button.setAttribute('aria-describedby','synthetic-help');
  ui.bind(button,()=>{throw new Error(actionRefusal);});await button.onclick();
  assert.equal(node('#operation-error').textContent,actionRefusal,'ERROR_RELATIONSHIP_TEXT_ORACLE: the refusal text must be shown unchanged.');
  assert.equal(button.getAttribute('aria-describedby'),'synthetic-help operation-error','ERROR_RELATIONSHIP_ORACLE: the control that started a failed action must be described by the visible error and keep its own help.');
  assert.equal(button.getAttribute('aria-invalid'),null,'ERROR_RELATIONSHIP_ORACLE: an action control is not an invalid field.');
  ui.announce('saved');assert.equal(button.getAttribute('aria-describedby'),'synthetic-help','ERROR_RELATIONSHIP_RELEASE_ORACLE: the control stays described by an error that ended.');
  cases.push({caseId:'UI-ERROR-LINKED-TO-ITS-CONTROL-AND-VIEW-TABS-HAVE-ROLES',result:'PASS',tabs:tabs.length,invalidFieldLinked:true,actionControlLinked:true,relationshipReleased:true,boundary:'Generated markup and attribute stand-ins; assistive-technology speech is not asserted.'});
 }
 return cases;
}
// Record and result panel faults. Each restores one former presentation of the application source and must be rejected
// by the named oracle (the fault rows are run by verify-operator-action-lifecycle.mjs).
const panelFaults={
 'top-level-intent-count':["stageOneIntents=stageOneAccounting.flatMap(unit=>safe(unit?.extractedStatements))","stageOneIntents=safe(stageOneCaptured?.extractedStatements)"],
 'diff-records-behind-toggles':["entry.projectRow?entry.projectRow(item):item,entry.inline)","entry.projectRow?entry.projectRow(item):item)"],
 'long-diff-starts-closed':["details('Proposal diff',rows,true,projectRow,false,true)","details('Proposal diff',rows,!longProposal,projectRow,false,true)"],
 'regression-trusts-result-word':["established=x=>engine.effectiveDetermination('regressionExecutions',x,null,current)==='SATISFIED'","established=x=>['SATISFIED','SUCCESS','PASSED','VIOLATED','FAILED','FAIL'].includes(String(engine.recordValue(x,'RESULT')||'').toUpperCase())"],
 'regression-definition-always-complete':["&&!engine.deferredDefinitionIssues(current,reg,'regressions').length?'COMPLETE':'INCOMPLETE'","&&!engine.deferredDefinitionIssues(current,reg,'regressions').length||true?'COMPLETE':'INCOMPLETE'"],
 'regression-panel-stage15-only':["function regressionLifecycleMarkup(n){if(n<15)return '';","function regressionLifecycleMarkup(n){if(n!==15)return '';"],
 'agent-statement-unlabelled':["details('Accepted agent data',agentStatementView(n))","details('Accepted agent data',s.agentData)"],
 'native-results-not-shown':["${nextActionMarkup(true,n)}${nativeResultMarkup(n)}","${nextActionMarkup(true,n)}"],
 'native-result-trusts-runtime-claim':["applicationDetermination:result.determination","applicationDetermination:engine.recordValue(record,'APPLICATION_DETERMINATION')"],
 'error-not-linked-to-control':["if(actionFailureNotice&&report?.id&&origin?.setAttribute){","if(false){"],
 'error-link-never-released':["const {node,text,html,className,hidden,release}=actionFailureNotice;release?.();","const {node,text,html,className,hidden,release}=actionFailureNotice;"],
 'view-tabs-without-role':['role="tab" aria-selected=','aria-selected=']
};
// Each panel fault restores one former presentation in the given prepared runtime; its outcome is reported for the
// caller's oracle table (verify-operator-action-lifecycle.mjs).
async function panelFaultOutcomes({appSource,sourceOverrides,runtime}){
 const faults=[];
 for(const [fault,[before,after]]of Object.entries(panelFaults)){
  assert.equal(appSource.split(before).length,2,'PANEL_FAULT_ANCHOR_ORACLE: '+fault);
  try{await verifyRecordAndResultPanels({appSource:appSource.replace(before,after),sourceOverrides,runtime});faults.push({fault,detected:false});}
  catch(error){faults.push({fault,detected:true,code:error?.code??null,message:String(error?.message??error)});}
 }
 return faults;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 let appSource=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8'),promptSource=fs.readFileSync(process.env.PROMPT_SOURCE||'prompt-engine.js','utf8');const fault=process.argv.find(arg=>arg.startsWith('--fault='))?.slice(8);
 if(fault==='generic-attachment-feedback'){const before='const attachmentIssues=safe(prepared.validation?.issues).filter(';assert.equal(appSource.split(before).length,2);appSource=appSource.replace(before,'const attachmentIssues=[].filter(');}
 else if(fault==='trust-release-label'){const before='function release(){const metrics=engine.releaseMetrics(current);';assert.equal(appSource.split(before).length,2);appSource=appSource.replace(before,"function release(){const metrics={...engine.releaseMetrics(current),determination:'ACCEPTED'};");}
 else if(fault==='untyped-independence-error'){const before="error.code='SEMANTIC_REVIEW_INDEPENDENCE_NOT_ESTABLISHED';";assert.equal(promptSource.split(before).length,2);promptSource=promptSource.replace(before,'');}
 else if(Object.hasOwn(panelFaults,fault??'')){const [before,after]=panelFaults[fault];assert.equal(appSource.split(before).length,2,'PANEL_FAULT_ANCHOR_ORACLE: '+fault);appSource=appSource.replace(before,after);}
 else assert.equal(fault,undefined);
 console.log(JSON.stringify(await verifyOperatorSafetyFeedback({appSource,promptSource}),null,2));
}
