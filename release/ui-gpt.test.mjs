// Run from the CLRT root with node release/ui-gpt.test.mjs.
// Synthetic Stage 01 only. The browser controls and network are in memory.
// The workflow markup, event wiring, disclosure, ZIP, and response owners run
// from this checkout. This is neither a browser test nor a live GPT request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const load=name=>import(pathToFileURL(resolve(name)));
const {projectStoreRuntime}=await load('test-project-store-runtime.mjs');
const {stageOneResponseEnvelope}=await load('test-ingestion-context-reference.mjs');
const {authorizeSyntheticHandoff}=await load('test-handoff-authorization.mjs');
const {readStoreArchive}=await load('test-zip.mjs');
const source=fs.readFileSync('app-core.js','utf8');
const end=source.indexOf("$('#project-picker').onchange");
assert.ok(end>0,'The application bootstrap boundary must be identifiable.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const malformedReply=Buffer.from('{"synthetic":"malformed response"\n','utf8');
const objective='Describe the two fictional objects in this disposable Stage 01 fixture.';
const decode=s=>s.replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
function controlsFrom(html){
 const controls=new Map();
 const tags=/<(input|button|textarea|section|div|p|span|h2)\b([^>]*\bid="([^"]+)"[^>]*)>/gi;
 for(const match of html.matchAll(tags)){
  const [,tag,attrs,id]=match;
  if(!/^(?:send-gpt|handoff-.+|authorize-handoff|continue-handoff|close-handoff-review|revoke-handoff|process-response-file|response-json-file|accept-proposal|next-export-prompt-file)$/.test(id))continue;
  const inner=['button','textarea'].includes(tag)?html.slice(match.index+match[0].length).split('</'+tag+'>')[0]:'';
  const value=tag==='textarea'?inner:attrs.match(/\bvalue="([^"]*)"/)?.[1]||'';
  assert(!controls.has('#'+id),'Duplicate control '+id);
  const has=key=>new RegExp('(?:^|\\s)'+key+'(?:\\s|=|$)','i').test(attrs);
  const dataset=Object.fromEntries(Array.from(attrs.matchAll(/\bdata-([a-z-]+)="([^"]*)"/g),m=>[m[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),decode(m[2])]));
  controls.set('#'+id,{id,tagName:tag.toUpperCase(),dataset,readOnly:has('readonly'),checked:has('checked'),disabled:has('disabled'),value:decode(value),textContent:decode(inner),isConnected:true,focus(){},scrollIntoView(){},setAttribute(){},removeAttribute(){},classList:{add(){},remove(){},contains:()=>false}});
 }
 return controls;
}

async function setup({prior=false,mode='paused',validReply=false}={}){
 const requests=[],errors=[],notices=[],violations=[],local=new Map();
 let controls=new Map(),html='',sent=null,reply=malformedReply;
 const location=new URL('https://clrt.invalid/');
 async function fakeFetch(input,init={}){
  try{
   const url=new URL(typeof input==='string'?input:input.url||String(input),location);
   const headers=new Headers(init.headers||input.headers);
   const body=init.body??null;
   const bytes=body===null?Buffer.alloc(0):Buffer.from(await new Response(body).arrayBuffer());
   requests.push({path:url.pathname,length:bytes.length});
   assert.equal(init.method||input.method,'POST');
   assert(!url.search&&!url.hash,'No project data belongs in the URL.');
   if(url.pathname==='/v1/status'){
    assert.equal(bytes.length,0,'Status must precede disclosure and carry no project bytes.');
    if(mode==='offline')throw new TypeError('Synthetic service unavailable');
    return Response.json({status:mode});
   }
   assert.equal(mode,'ready','A nonready service must never receive any project bytes.');
   assert.equal(url.pathname,'/v1/stage');
   assert.equal(sent,null,'The UI dispatched the package more than once.');
   assert(requests.some(x=>x.path==='/v1/status'),'The service was not checked before transfer.');
   const digest=headers.get('X-CLRT-Package-SHA256');
   assert.equal(digest,sha(bytes),'The request must bind the exact package.');
   const entries=readStoreArchive(new Uint8Array(bytes));
   const member=name=>Buffer.from(entries.find(row=>row.canonicalPath===name).bytes);
   const manifest=JSON.parse(member('manifest.json'));
   assert.equal(manifest.stage,1);
   assert.equal(manifest.operation,'COMPLETE');
   assert.equal(manifest.handoff.recipient,'OpenAI Responses API');
   assert.equal(manifest.handoff.provider,'OpenAI');
   assert.equal(sha(member('instruction.txt')),manifest.instructionFullTextSha256);
   assert.ok(manifest.handoff.disclosureAuthorizationIds.length);
   if(validReply){
    // Generate only synthetic facts and bind the reply to the post-approval
    // instruction. The pre-approval prompt has a different reservation.
    const saved=await store.readProject(manifest.jobId);
    const prompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===manifest.instructionId);
    assert.ok(prompt,'The sent instruction must be committed before transfer.');
    const response=stageOneResponseEnvelope(r,saved,prompt);
    assert.deepEqual(JSON.parse(JSON.stringify(response.promptIdentity)),manifest.promptIdentity);
    for(const key of ['packageId','operationReservationId','challengeNonce'])assert.equal(response[key],manifest[key]);
    reply=Buffer.from(JSON.stringify(response)+'\n','utf8');
   }
   sent=manifest;
   return new Response(reply,{status:200,headers:{'Content-Type':'application/json','X-CLRT-Package-SHA256':digest}});
  }catch(error){
   if(error.message!=='Synthetic service unavailable')violations.push(error);
   throw error;
  }
 }
 const r=projectStoreRuntime({storageWorker:false,environment:{fetch:fakeFetch,location,URL,Headers,AbortController,AbortSignal,File,
  localStorage:{getItem:key=>local.get(key)??null,setItem:(key,value)=>local.set(key,String(value)),removeItem:key=>local.delete(key)},
  navigator:{locks:{request:async(_name,options,fn)=>(fn||options)({})}},CSS:{escape:x=>x},
  document:{currentScript:null,activeElement:{id:''},querySelector:s=>controls.get(s)||null,querySelectorAll:()=>[]},
  history:{state:{}},requestAnimationFrame:fn=>queueMicrotask(fn),addEventListener(){}
 }});
 const {runtime,engine,store,prompts,copy}=r;
 runtime.window=runtime;
 let p=await store.createProject({commandId:crypto.randomUUID()});
 p.job.EXACT_USER_OBJECTIVE_VERBATIM=objective;
 engine.recordHumanInputVersion(p,['EXACT_USER_OBJECTIVE_VERBATIM'],'SYNTHETIC_OPERATOR');
 engine.recalculate(p);
 p=await store.writeProject(p,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
 if(prior){
  const draft=copy(p),reserved=prompts.reserveAndBuildPromptRecord(draft,1,{operation:'COMPLETE'},{owningTabInstance:'SYNTHETIC_UI'}).prompt;
  p=await store.writeProject(draft,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
  const prompt=p.projectData.generatedPrompts.find(row=>row.instructionId===reserved.instructionId);
  const previous=await authorizeSyntheticHandoff(r,{project:p,prompt});
  assert(previous.review.authorization.allowed);
  assert.notEqual(previous.review.authorization.disclosure.provider,'OpenAI');
  p=previous.project;
 }
 p.activeStage=1;p.activeView='Workflow';
 Object.assign(runtime,{fixture:p,mount:markup=>{html=markup;controls=controlsFrom(html);},notice:x=>notices.push(String(x)),failed:e=>errors.push(String(e?.message??e))});
 // As in test-app-markup.mjs, stop just before the real page bootstrap.
 // Replace page painting and navigation only. Keep wire(), the operator action
 // lock, actual disclosure decisions, persistence and response handling intact.
 vm.runInContext(source.slice(0,end)+`
 core=globalThis.closedLoopCore;schema=globalThis.closedLoopWorkflowSchema;
 engine=globalThis.closedLoopWorkflowEngine;ingestion=globalThis.closedLoopResponseIngestion;
 projectStore=globalThis.closedLoopProjectStore;current=fixture;projects=[current];operationSelection[1]='COMPLETE';
 announce=notice;reportActionFailure=failed;reportResponseFailure=(message,error)=>failed(error||message);
 paintOperatorAction=()=>{};paintStorageActivity=()=>{};focusAfterAction=()=>{};
 captureCurrentView=async()=>{};applySavedView=()=>{};recordCommittedBoundary=async()=>{};
 refreshHistory=async()=>{};writeBrowserEntry=()=>{};recordMobileOperation=async()=>{};
 render=()=>{const markup=workflow();mount((handoffReviewMatchesSelection()?handoffReviewMarkup():"")+markup);wire();};
 globalThis.testUi={project:()=>current,pending:()=>Boolean(operatorActionInFlight),render};
 render();
 })();`,runtime,{filename:'app-core.js:send-gpt-ui'});
 const read=()=>store.readProject(p.job.JOB_ID);
 const control=id=>{const field=controls.get('#'+id);assert.ok(field,'Control missing #'+id+' '+errors.join(' | '));return field;};
 async function click(id){
  const button=control(id);assert(!button.disabled,'Disabled #'+id);assert.equal(typeof button.onclick,'function','Missing binding #'+id);
  runtime.document.activeElement=button;
  await button.onclick();
  if(violations.length)throw violations[0];
  assert.equal(runtime.testUi.pending(),false,'The action failed to release the UI lock.');
 }
 return {click,control,read,requests,errors,notices,get sent(){return sent;},get reply(){return reply;},has:id=>controls.has('#'+id),get html(){return html;}};
}
async function openReview(ui){
 await ui.click('send-gpt');
 assert.equal(ui.requests.length,0,'Opening the sharing review must not contact the service.');
 assert.equal(ui.has('continue-handoff'),false,'A saved disclosure must not bypass explicit GPT approval.');
 assert.equal(ui.control('handoff-confirmed').checked,false);
 for(const [key,value] of [['recipient','OpenAI Responses API'],['provider','OpenAI']]){
  const field=ui.control('handoff-'+key);
  assert.equal(field.value,value,'Unexpected disclosure destination');
  assert(field.readOnly,'The GPT destination must be fixed by the application.');
 }
 assert.match(ui.control('authorize-handoff').textContent,/approve and send to GPT/i);
 assert.match(ui.html,/API charges may apply/i);
}
function confirm(ui){
 ui.control('handoff-purpose-DISCLOSURE_AUTHORIZATION').checked=true;
 ui.control('handoff-suitabilityBasis').value='Only fictional test material in an isolated local test.';
 ui.control('handoff-operator').value='SYNTHETIC_UI_OPERATOR';
 ui.control('handoff-confirmed').checked=true;
}
for(const scenario of ['ready-valid','paused','offline','pair_required','key_required','ready-malformed']){
 const validReply=scenario==='ready-valid',mode=scenario.startsWith('ready-')?'ready':scenario;
 const ui=await setup({mode,validReply,prior:mode==='ready'||mode==='paused'});
 const start=await ui.read();
 await openReview(ui);
 const before=await ui.read();
 assert.deepEqual(before.projectData.humanDecisions,start.projectData.humanDecisions);
 assert.equal(before.projectData.acceptedChanges.length,0);
 confirm(ui);
 await ui.click('authorize-handoff');
 const after=await ui.read(),data=after.projectData;
 const trace=ui.requests.map(r=>r.path);
 assert.equal(data.acceptedChanges.length,0,'A returned file must never be auto-accepted.');
 if(mode!=='ready'){
  assert.deepEqual(trace,['/v1/status'],'Status refusal must stop before package transfer. '+ui.errors.join(' | '));
  assert.equal(after.revision,before.revision);
  assert.equal(after.projectSha256,before.projectSha256);
  assert.deepEqual(data.humanDecisions,before.projectData.humanDecisions);
  assert.equal(data.rawResponses.length,0);
  assert.equal(ui.sent,null);
  assert.equal(ui.errors.length,1,'The operator must see the unavailable status.');
  assert.match(ui.errors[0],{paused:/paused/i,offline:/cannot reach/i,pair_required:/pair this device/i,key_required:/private OpenAI key/i}[mode]);
 }else{
  assert.deepEqual(trace,['/v1/status','/v1/stage'],'The operator confirmation must continue once. '+ui.errors.join(' | '));
  assert.equal(data.humanDecisions.length,before.projectData.humanDecisions.length+1);
  const manifest=ui.sent;
  assert.equal(manifest.jobId,after.job.JOB_ID);
  const decision=data.humanDecisions.at(-1);
  assert.equal(manifest.handoff.disclosureAuthorizationIds[0],decision.id);
  assert.equal(data.rawResponses.length,1,'The exact response must remain available. '+ui.errors.join(' | '));
  const raw=data.rawResponses[0],reply=ui.reply;
  assert.equal(raw.completeRawResponse,reply.toString('utf8'));
  assert.equal(raw.sha256,sha(reply));
  assert.equal(raw.promptInstructionId,manifest.instructionId);
  assert.equal(raw.transport.authority,'AUTHORITATIVE_RESPONSE_FILE');
  assert.equal(raw.transport.rawFilename,'response.json');
  for(const key of ['packageId','operationReservationId','challengeNonce'])assert.equal(raw.transport[key],manifest[key]);
  if(validReply){
   assert.deepEqual(ui.errors,[]);
   const validation=data.responseValidations.find(row=>row.rawResponseId===raw.rawResponseId);
   assert.equal(validation?.valid,true,JSON.stringify(validation?.issues));
   assert.equal(data.responseProposals.length,1);
   const proposal=data.responseProposals[0];
   assert.equal(proposal.status,'PENDING_OPERATOR_REVIEW');
   assert.equal(proposal.rawResponseId,raw.rawResponseId);
   assert.equal(proposal.promptId,manifest.instructionId);
   assert.equal(proposal.envelope.stageData.EXACT_DELIVERABLE_REQUESTED,objective);
   assert.equal(ui.control('accept-proposal').disabled,false,'An explicit acceptance action must be available.');
   assert.equal(ui.has('send-gpt'),false,'The UI must not offer another submission while review is pending.');
   assert.notEqual(after.stages[1].status,'COMPLETE');
  }else{
   assert(data.responseValidations.some(row=>row.rawResponseId===raw.rawResponseId&&row.valid===false));
   assert.equal(data.responseProposals.length,0,'A malformed reply cannot issue a proposal.');
  }
 }
 console.log(JSON.stringify({mode,scenario,requests:trace,pendingReview:data.responseProposals.filter(row=>row.status==='PENDING_OPERATOR_REVIEW').length,rawResponses:data.rawResponses.length,accepted:data.acceptedChanges.length,synthetic:true,actualBrowser:false,liveNetwork:false}));
}
