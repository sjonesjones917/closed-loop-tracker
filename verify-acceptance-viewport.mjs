import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createOperatorBrowser,digest} from './operator-browser-driver.mjs';
import {readStoreArchive} from './test-zip.mjs';
import {OBJECTIVE,responseFixture} from './operator-journey-fixtures.mjs';
import {downloadSyntheticHandoff} from './test-browser-handoff-authorization.mjs';

// Controlling specification 39.11/39.12 and operator UX-001/002/003/013.
// Synthetic external counterpart, actual application controls and file bytes.
// This does not claim physical-device acceptance or independent human evidence.
globalThis.dispatchEvent=()=>true;
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine;
// Controlling specification 39.12: every interactive target has a 44 by 44 CSS px hit area. The measured
// population and the floor are the application's own Stage 30 measurement (measureMobileAcceptance in
// app-core.js and the shared schema limits), so this layout check cannot drift from what the physical
// acceptance measurement will count.
const touchSelector=fs.readFileSync('app-core.js','utf8').match(/minimumTouchTargetPx:minimum\('([^']+)'/)?.[1];
assert.ok(touchSelector&&touchSelector.split(',').includes('summary')&&touchSelector.split(',').includes('button')&&touchSelector.includes('input'),'CONTROL_SIZE_SELECTOR_ORACLE: the application touch-target population was not found in app-core.js');
const touchLimits=schema.UI_ACCEPTANCE_REGISTRY.measurements,touchFloor=Math.max(touchLimits.minimumTouchTargetWidthPx,touchLimits.minimumTouchTargetHeightPx);
assert.ok(Number.isFinite(touchFloor)&&touchFloor>=44,'CONTROL_SIZE_FLOOR_ORACLE: the shared touch-target floor is missing or below 44 CSS px');
const controlSizes=`(()=>{const visible=node=>Boolean(node.getClientRects().length)&&getComputedStyle(node).visibility!=='hidden',rows=[...document.querySelectorAll(${JSON.stringify(touchSelector)})].filter(visible).map(node=>{const box=node.getBoundingClientRect();return {tag:node.tagName,id:node.id,type:node.getAttribute('type')||'',text:(node.getAttribute('aria-label')||node.innerText||'').trim().slice(0,40),width:box.width,height:box.height};});return {measured:rows.length,minimumPx:rows.length?Math.min(...rows.map(row=>Math.min(row.width,row.height))):null,undersized:rows.filter(row=>!(Math.min(row.width,row.height)>=${touchFloor}))};})()`;
function assertControlSizes(value,label){
 assert.ok(value?.measured>0,`CONTROL_SIZE_ORACLE ${label}: no visible interactive control was measured`);
 assert.ok(value.minimumPx>=touchFloor&&value.undersized.length===0,`CONTROL_SIZE_ORACLE ${label}: interactive target below ${touchFloor} CSS px: ${JSON.stringify(value.undersized)}`);
}
const directory=path.resolve(process.env.ACCEPTANCE_VIEWPORT_EVIDENCE_DIR||'acceptance-viewport-evidence');
fs.mkdirSync(directory,{recursive:true});
const report={schema:'closed-loop-browser-cases/1',sourceCommit:process.env.GITHUB_SHA||null,basis:'SYNTHETIC_COUNTERPART_ACTUAL_BROWSER_CONTROLS_AND_FILES',physicalDeviceAcceptance:false,expected:'After input save, deep workflow reading, rejection/retry and committed acceptance, the sole next-action summary and its actual enabled primary control are fully visible and unobscured. Forward progress must not explicitly scroll upward. The assertion is not repaired by scrolling the test driver.',cases:[],complete:false};
function persist(){fs.writeFileSync(path.join(directory,'acceptance-viewport.json'),JSON.stringify(report,null,2)+'\n');}
const geometry=`(()=>{const summary=document.querySelector('#next-required-action'),control=summary?.querySelector('button,input,select'),box=node=>{if(!node)return null;const r=node.getBoundingClientRect(),s=getComputedStyle(node),x=Math.max(0,Math.min(innerWidth-1,r.left+r.width/2)),y=Math.max(0,Math.min(innerHeight-1,r.top+r.height/2)),front=document.elementFromPoint(x,y);return {id:node.id,tag:node.tagName,classes:node.className,rect:r.toJSON(),position:s.position,top:s.top,overflowX:s.overflowX,overflowY:s.overflowY,display:s.display,disabled:Boolean(node.disabled),visible:s.display!=='none'&&s.visibility!=='hidden',unobscured:Boolean(front&&(front===node||node.contains(front))),front:front?.id||front?.className||front?.tagName};};return {width:innerWidth,height:innerHeight,scrollX,scrollY,documentOverflow:document.documentElement.scrollWidth-innerWidth,summaryCount:document.querySelectorAll('#next-required-action').length,summary:box(summary),control:box(control),ancestors:[...function*(n){for(let p=n?.parentElement;p;p=p.parentElement)yield p}(summary)].map(box),header:box(document.querySelector('.app-header')),tabs:box(document.querySelector('.view-tabs')),focused:document.activeElement?.id,action:summary?.innerText,forwardScrollCalls:globalThis.__viewportScrollCalls||[],controls:${controlSizes}};})()`;
function assertSurface(value,label){
 assert.equal(value.summaryCount,1,`${label}: the next action is missing or duplicated`);
 for(const [key,node]of [['summary',value.summary],['control',value.control]]){
  assert.ok(node?.visible&&node.rect.height>0,`${label}: ${key} missing or hidden`);
  assert.ok(node.rect.top>=0&&node.rect.bottom<=value.height,`ACTION_SURFACE_ORACLE ${label}: ${key} outside viewport: ${JSON.stringify(value)}`);
  assert.ok(node.unobscured,`ACTION_SURFACE_ORACLE ${label}: ${key} is obscured: ${JSON.stringify(value)}`);
 }
 assert.equal(value.control.disabled,false,`${label}: next control still disabled`);
 assert.ok(value.documentOverflow<=1,`${label}: document overflows horizontally`);
}
async function observe(browser,row,label){
 await browser.settle();const value=await browser.evaluate(geometry);row.observations.push({label,value});persist();
 try{assertSurface(value,label);}catch(error){row.failures.push(String(error.message));}
 try{assertControlSizes(value.controls,label);}catch(error){row.failures.push(String(error.message));}
 return value;
}
async function instruction(browser){
 const [archive]=await downloadSyntheticHandoff(browser,'#next-export-prompt-file',{syntheticProject:true}),members=readStoreArchive(archive.bytes);
 const bytes=name=>Buffer.from(members.find(m=>m.canonicalPath===name)?.bytes||[]);
 const manifest=JSON.parse(bytes('manifest.json').toString()),instructionBytes=bytes('instruction.txt');
 assert.equal(digest(instructionBytes),manifest.instruction.bodySha256,'Downloaded instruction bytes disagree with manifest');
 const contextFiles=manifest.contextFiles.map(file=>{const value=bytes(file.path);assert.equal(digest(value),file.sha256);assert.equal(value.length,file.byteSize);return {filename:file.path,bytes:value,sha256:digest(value)};});
 const project=await browser.readProject(),prompt=project.projectData.generatedPrompts.find(p=>p.instructionId===manifest.promptIdentity.instructionId);assert.ok(prompt);
 return responseFixture({schema,engine,prompt,manifest,contextFiles,instructionBytes});
}
async function ingest(browser,request){await browser.selectFiles('#response-json-file',[{filename:'response.json',bytes:Buffer.from(JSON.stringify(request)+'\n')}]);await browser.click('#process-response-file');}
try{
 for(const [width,height]of [[320,568],[393,852],[1280,800]]){
  const row={caseId:`ACCEPTANCE-VIEWPORT-${width}x${height}`,status:'UNVERIFIED',observations:[],faults:[],diagnostics:[],failures:[]};report.cases.push(row);let browser;
  try{
   browser=await createOperatorBrowser({directory:path.join(directory,`${width}x${height}`),width,height});
   await browser.click('#new-project');await browser.fill('[data-job="JOB_TITLE"]','Acceptance viewport regression');await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]',OBJECTIVE);await browser.click('#save-job');
   await observe(browser,row,'After Save');
   // Ordinary navigation uses native pointer events and retains the active version.
   const beforeNavigation=await browser.readProject();
   await browser.evaluate(`globalThis.__acceptancePointerEvents=[];document.addEventListener('click',event=>{if(event.target.closest?.('[data-view]'))globalThis.__acceptancePointerEvents.push({trusted:event.isTrusted,view:event.target.closest('[data-view]').dataset.view});},{capture:true});`);
   await browser.click('[data-view="Project"]');await browser.click('[data-view="Workflow"]');
   await observe(browser,row,'After ordinary Workflow navigation');
   const navigation=await browser.evaluate('globalThis.__acceptancePointerEvents');
   assert.deepEqual(navigation.map(event=>event.view),['Project','Workflow'],'DRIVER_POINTER_AUTHORITY_ORACLE: navigation did not activate the selected controls');
   assert.ok(navigation.every(event=>event.trusted),'DRIVER_POINTER_AUTHORITY_ORACLE: programmatic DOM activation is not pointer input');
   const afterNavigation=await browser.readProject();assert.equal(afterNavigation.projectSha256,beforeNavigation.projectSha256,'Ordinary navigation changed the active project version');
   // One otherwise valid target becomes unclickable. The driver must reject it
   // before an operation starts; restore exact style before continuing.
   const controlStyle=await browser.evaluate(`document.querySelector('#next-export-prompt-file').getAttribute('style')`);
   try{
    await browser.evaluate(`document.querySelector('#next-export-prompt-file').style.visibility='hidden'`);
    let rejectedReason=null;await assert.rejects(browser.click('#next-export-prompt-file'),error=>{rejectedReason=String(error.message);return rejectedReason.startsWith('DRIVER_INTERACTABILITY_ORACLE');});
    row.faults.push({fault:'HIDDEN_OPERATOR_CONTROL',detected:true,actualError:rejectedReason});
   }finally{await browser.evaluate(`(()=>{const node=document.querySelector('#next-export-prompt-file'),value=${JSON.stringify(controlStyle)};if(value===null)node.removeAttribute('style');else node.setAttribute('style',value);})()`);}
   await observe(browser,row,'After restoring operator control');

   // Move to an actual later workflow panel; the distance comes from its DOM
   // geometry, not a stage-specific pixel offset. No scroll after observation.
   await browser.evaluate(`document.querySelector('#response-heading').scrollIntoView({block:'center'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
   await observe(browser,row,'While reading response panel');
   const original=await instruction(browser),before=await browser.readProject();
   await ingest(browser,{...original,jobId:'WRONG-PROJECT'});
   const rejected=await browser.readProject();assert.equal(rejected.projectData.acceptedChanges.length,before.projectData.acceptedChanges.length);assert.ok(rejected.projectData.responseValidations.some(r=>r.valid===false));
   await browser.click('#prepare-replacement-attempt');await observe(browser,row,'After explicit retry');
   const valid=await instruction(browser);await ingest(browser,valid);assert.ok(await browser.exists('#accept-proposal'),'Otherwise valid response did not reach review');
   // Observe native scroll APIs without changing their effects. Start recording
   // at the actual acceptance click, after the driver has exposed that control.
   await browser.evaluate(`(()=>{globalThis.__viewportScrollCalls=[];let recording=false;document.querySelector('#accept-proposal').addEventListener('click',()=>{recording=true},{capture:true,once:true});for(const name of ['scrollTo','scrollBy']){const original=window[name];window[name]=function(...args){const before=scrollY;const result=original.apply(this,args);if(recording)globalThis.__viewportScrollCalls.push({method:name,before,after:scrollY,args});return result;};}const original=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...args){const before=scrollY;const result=original.apply(this,args);if(recording)globalThis.__viewportScrollCalls.push({method:'scrollIntoView',id:this.id,before,after:scrollY,args});return result;};})()`);
   await browser.click('#accept-proposal');
   const accepted=await browser.readProject();assert.equal(accepted.projectData.acceptedChanges.length,before.projectData.acceptedChanges.length+1,'Acceptance did not commit exactly once');
   const after=await observe(browser,row,'After accepted response');
   assert.ok(after.forwardScrollCalls.every(call=>call.after>=call.before),'FORWARD_SCROLL_ORACLE: acceptance explicitly scrolled upward');
   // One targeted mutation, no persistent project edits. Reintroduce the
   // non-scrolling body scroll container and require the viewport oracle to fail.
   // Restore the exact inline declaration even when the mutation test fails.
   const savedStyle=await browser.evaluate(`document.body.getAttribute('style')`);
   try{
    await browser.evaluate(`document.body.style.overflowX='hidden';document.querySelector('#response-heading').scrollIntoView({block:'center'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    const fault=await browser.evaluate(geometry);let detected=false;
    try{assertSurface(fault,'Body overflow mutation');}catch(error){detected=/ACTION_SURFACE_ORACLE/.test(error.message);}
    row.faults.push({fault:'BODY_HIDDEN_OVERFLOW_SCROLL_CONTAINER',detected,actual:fault});assert.ok(detected,'FAULT_DETECTION_GAP: hidden-overflow mutation escaped the action-surface oracle');
   }finally{await browser.evaluate(`(()=>{const value=${JSON.stringify(savedStyle)};if(value===null)document.body.removeAttribute('style');else document.body.setAttribute('style',value);dispatchEvent(new Event('scroll'));return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);}
   await observe(browser,row,'After restoring production layout');
   // Diagnostic geometry does not change the production verdict. This isolates
   // the earliest layout authority when the production path is still failing.
   if(row.failures.length){
    const originalBody=await browser.evaluate(`document.body.getAttribute('style')`),originalScreen=await browser.evaluate(`document.querySelector('#screen').getAttribute('style')`);
    for(const variant of ['BODY_CLIP','BODY_CLIP_FLEX']){
     await browser.evaluate(`(()=>{document.body.style.overflowX='clip';${variant==='BODY_CLIP_FLEX'?"document.querySelector('#screen').style.display='flex';document.querySelector('#screen').style.flexDirection='column';":''}dispatchEvent(new Event('scroll'));return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);
     row.diagnostics.push({variant,actual:await browser.evaluate(geometry)});
    }
    await browser.evaluate(`(()=>{for(const [node,value]of [[document.body,${JSON.stringify(originalBody)}],[document.querySelector('#screen'),${JSON.stringify(originalScreen)}]]){if(value===null)node.removeAttribute('style');else node.setAttribute('style',value);}dispatchEvent(new Event('scroll'));})()`);
   }
   // Control-size sweep with the application's own rule: every other project view, the opened Project
   // actions menu and the Stage 30 acceptance panel, each also with every disclosure in the page body
   // opened. Opening is driver state only; nothing is saved and the starting stage is restored.
   const sweepStage=await browser.evaluate(`document.querySelector('#stage-picker')?.value||'1'`),openDisclosures=`(()=>{for(const node of document.querySelectorAll('main details'))node.open=true;return true;})()`;
   const sizeScene=async label=>{await browser.settle();const value=await browser.evaluate(controlSizes);(row.controlSizes??=[]).push({label,...value});persist();try{assertControlSizes(value,label);}catch(error){row.failures.push(String(error.message));}return value;};
   for(const view of ['Overview','Project','Records','Files','Release']){await browser.click(`[data-view="${view}"]`);await sizeScene(view+' view');await browser.evaluate(openDisclosures);await sizeScene(view+' view, disclosures opened');}
   await browser.click('#project-actions-toggle');await browser.evaluate(`(()=>{document.querySelector('#backup-protection').open=true;return true;})()`);await sizeScene('Project actions and Backup password opened');
   await browser.evaluate(`(()=>{document.querySelector('#backup-protection').open=false;return true;})()`);await browser.click('#project-actions-toggle');
   await browser.click('[data-view="Workflow"]');await browser.fill('#stage-picker',30);await sizeScene('Stage 30 acceptance panel');
   if(!await browser.evaluate(`[...document.querySelectorAll('#mobile-acceptance-panel button,#mobile-acceptance-panel input,#mobile-acceptance-panel textarea,#mobile-acceptance-panel summary')].some(node=>node.getClientRects().length>0)`))row.failures.push('CONTROL_SIZE_ORACLE Stage 30 acceptance panel: the acceptance panel showed no control to measure');
   await browser.evaluate(openDisclosures);await sizeScene('Stage 30 acceptance panel, disclosures opened');
   await browser.fill('#stage-picker',sweepStage);
   // The sharing review holds the workflow's native checkboxes. It is opened from the instruction
   // tools and closed again without a decision; nothing is authorized or saved.
   await browser.evaluate(openDisclosures);
   if(await browser.evaluate(`document.querySelector('#review-handoff')?.disabled!==false`)){await browser.fill('#stage-picker',1);await browser.evaluate(openDisclosures);}
   await browser.click('#review-handoff');await sizeScene('Workflow, sharing review open');
   if(!await browser.evaluate(`[...document.querySelectorAll('#handoff-review input[type="checkbox"]')].some(node=>node.getClientRects().length>0)`))row.failures.push('CONTROL_SIZE_ORACLE Workflow, sharing review open: the sharing review showed no checkbox to measure');
   await browser.click('#close-handoff-review');await browser.fill('#stage-picker',sweepStage);
   // One targeted mutation of a single real control. The oracle must name exactly that control; the exact
   // inline declaration is restored even when the mutation test fails.
   const summaryStyle=await browser.evaluate(`document.querySelector('#history-control>summary').getAttribute('style')`);
   try{
    await browser.evaluate(`(()=>{const node=document.querySelector('#history-control>summary');node.style.setProperty('min-height','0','important');node.style.setProperty('height','${touchFloor-1}px','important');return true;})()`);
    const fault=await browser.evaluate(controlSizes);let detected=false;
    try{assertControlSizes(fault,'Undersized control mutation');}catch(error){detected=/CONTROL_SIZE_ORACLE/.test(error.message)&&fault.undersized.length===1&&fault.undersized[0].tag==='SUMMARY'&&fault.undersized[0].height===touchFloor-1;}
    row.faults.push({fault:'UNDERSIZED_INTERACTIVE_CONTROL',detected,actual:fault});assert.ok(detected,'FAULT_DETECTION_GAP: undersized-control mutation escaped the control-size oracle');
   }finally{await browser.evaluate(`(()=>{const node=document.querySelector('#history-control>summary'),value=${JSON.stringify(summaryStyle)};if(value===null)node.removeAttribute('style');else node.setAttribute('style',value);return true;})()`);}
   await sizeScene('After restoring control size');
   await browser.fill('#stage-picker',sweepStage);
   assert.equal(browser.exceptions().length,0,'Runtime exception or browser dialog');
  }catch(error){
   row.failures.push(String(error.stack||error));
   if(browser){
    row.runtimeExceptions=browser.exceptions();
    try{row.failureUi=await browser.evaluate(`({url:location.href,ready:globalThis.closedLoopAppReady===true,handoffReview:document.querySelector('#handoff-review')?.innerText||null,operationError:document.querySelector('#operation-error')?.hidden===false?document.querySelector('#operation-error').innerText:null,nextAction:document.querySelector('#next-required-action')?.innerText||null})`);}
    catch(captureError){row.failureUiCaptureError=String(captureError.message);}
   }
  }
  finally{if(browser){row.events=browser.events;try{await browser.inspect(Number(await browser.evaluate(`document.querySelector('#stage-picker')?.value||1`)));}catch(error){row.captureFailure=String(error.message);}await browser.close();}row.status=row.failures.length?'FAIL':'PASS';persist();console.log(JSON.stringify(row));}
 }
 report.complete=report.cases.every(row=>row.status==='PASS');process.exitCode=report.complete?0:1;
}finally{persist();console.log(JSON.stringify({acceptanceViewport:report.complete,cases:report.cases.map(row=>({caseId:row.caseId,status:row.status}))}));}
