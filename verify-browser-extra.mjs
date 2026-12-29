import {reviewedProjectHandoffBrowserExpression} from './reviewed-project-handoff.mjs';
import {installStartupReadProbe,prepareStartupPickerFixture,observeStartupPickerFixture} from './test-browser-startup-recovery.mjs';
import {superviseBrowserExtra,browserExtraSourceFingerprint} from './browser-extra-aggregate.mjs';
import {buildSourceBearingStage04Fixture,prepareMixedRecoveryFixture,collectMixedRecoverySnapshot,observeMixedRecoveryFixture,compareMixedRecoverySnapshots} from './browser-extra-mixed-recovery.mjs';
import {createBrowserExecutionObserver,loadBrowserExpectedSite} from './browser-execution-evidence.mjs';
import {routingFixture} from './test-verification-routing-fixtures.mjs';
import {verifyTestIrNativeBrowserCommand} from './test-test-ir-native-identity.mjs';
import {createBrowserReadiness,activateOperatorControl} from './operator-browser-driver.mjs';
import {downloadSyntheticHandoff} from './test-browser-handoff-authorization.mjs';
import {readStoreArchive} from './test-zip.mjs';
import {zipFixture} from './test-inbound-archive-parser.mjs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {scalarFor,recordProposal,evidence,acceptPrerequisite,stage01AcceptanceFixture,boundedSearchProposal,registerFixtureSourceSearchCapability,stage04AcceptanceFixture,stage04AcceptanceEnvelope,accumulatedStage04Fixture,stageHandoffRecoveryProof,stage04AcceptanceFixtureSource} from './test-fixtures.mjs';

const browserExtraStartedAt=performance.now();
const PAGE_URL=process.env.PAGE_URL||'http://127.0.0.1:4173/';
const appCoreSource=fs.readFileSync('app-core.js','utf8');
const laneId=process.env.CLOSED_LOOP_BROWSER_EXTRA_LANE||null;
let port,profile,proc;
async function finishChromiumStderr(){
 const stream=proc?.stderr;
 if(!stream||stream.closed)return;
 // Chrome has already exited. Let Node drain its buffered diagnostics. A
 // detached platform crash reporter can retain the writer indefinitely.
 await new Promise(resolve=>{
  const timer=setTimeout(()=>{
   // The data listener records each chunk before the reader is closed.
   while(stream.read()!==null){}
   stream.destroy();
  },150);
  stream.once('close',()=>{clearTimeout(timer);resolve();});
 });
}
async function launchBrowserExtra(){
 const browser=process.env.BROWSER||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chrome'].find(fs.existsSync);
 if(!browser)throw new Error('Chrome/Chromium was not found');
 profile=laneId?process.env.CLOSED_LOOP_BROWSER_EXTRA_PROFILE_PATH:fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-browser-extra-'));
 assert(typeof profile==='string'&&path.isAbsolute(profile),'Missing supervised disposable browser profile');
 fs.mkdirSync(profile,{recursive:true});
 const stderrPath=laneId?process.env.CLOSED_LOOP_BROWSER_EXTRA_CHROMIUM_STDERR_PATH:path.join(profile,'chromium.stderr.log');
 assert(typeof stderrPath==='string'&&path.isAbsolute(stderrPath),'Missing retained Chromium stderr path');
 fs.writeFileSync(stderrPath,'');
 let spawnError=null,lastPortError=null,stderrBytes=0,retainedBytes=0,stderrTail=Buffer.alloc(0);const maxRetainedBytes=1024*1024;
 proc=spawn(browser,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
 proc.once('error',error=>{spawnError=error;});
 proc.stderr.on('data',chunk=>{stderrBytes+=chunk.length;const remaining=maxRetainedBytes-retainedBytes;if(remaining>0){const retained=chunk.subarray(0,remaining);fs.appendFileSync(stderrPath,retained);retainedBytes+=retained.length;}stderrTail=Buffer.from(Buffer.concat([stderrTail,chunk]).subarray(-16384));});
 const launchFailure=reason=>new Error('BROWSER_EXTRA_LAUNCH_ORACLE: '+JSON.stringify({reason,browser,pid:proc.pid??null,exitCode:proc.exitCode,signal:proc.signalCode,profile,profilePathBytes:Buffer.byteLength(profile),tmpdir:os.tmpdir(),stderrPath,stderrBytes,stderrTruncated:stderrBytes>retainedBytes,stderrTail:stderrTail.toString('utf8'),spawnError:spawnError?.message||null,lastPortError:lastPortError?.message||null}));
 const deadline=Date.now()+20000;
 while(Date.now()<deadline){
  if(spawnError||proc.exitCode!==null||proc.signalCode!==null){await finishChromiumStderr();throw launchFailure(spawnError?'spawn failed':'Chromium exited before DevTools readiness');}
  try{const value=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);if(!Number.isInteger(value)||value<=0)throw Error('Invalid disposable Chromium port');port=value;return;}catch(error){lastPortError=error;}
  await sleep(Math.min(100,Math.max(0,deadline-Date.now())));
 }
 throw launchFailure('DevTools readiness exceeded original 20000ms cap');
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const assert=(v,m)=>{if(!v)throw new Error(m);};
async function getJson(url,opts){const r=await fetch(url,opts);if(!r.ok)throw new Error(`${url} -> ${r.status}`);return r.json();}
async function poll(fn,timeout=15000){const end=Date.now()+timeout;let last;while(Date.now()<end){try{return await fn();}catch(e){last=e;await sleep(120);}}throw last||new Error('Timed out');}
class CDP{constructor(ws){this.ws=new WebSocket(ws);this.id=0;this.pending=new Map();this.events=[];this.dialogs=[];this.ready=new Promise((resolve,reject)=>{this.ws.onopen=resolve;this.ws.onerror=reject;});this.ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else{this.events.push(m);if(m.method==='Page.javascriptDialogOpening'){this.dialogs.push(String(m.params?.message||''));this.send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});}}};}async send(method,params={}){let timer,id,finished=false;const timeoutError=new Error('Chromium did not respond to '+method+' within 180 seconds.');const deadline=new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(timeoutError),180000);});try{return await Promise.race([(async()=>{await this.ready;if(finished)throw timeoutError;id=++this.id;const result=new Promise((resolve,reject)=>this.pending.set(id,{resolve,reject}));this.ws.send(JSON.stringify({id,method,params}));return result;})(),deadline]);}finally{finished=true;clearTimeout(timer);if(id!==undefined)this.pending.delete(id);}}close(){this.ws.close();}}
async function evalValue(cdp,expression){const started=performance.now();try{const r=await cdp.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text||'Evaluation failed');return r.result?.value;}finally{const durationMs=performance.now()-started;if(durationMs>=1000)console.log(JSON.stringify({browserExtraEvaluationMs:Math.round(durationMs),elapsedMs:Math.round(performance.now()-browserExtraStartedAt),expressionStart:expression.slice(0,96)}));}}
async function waitExpr(cdp,expression,timeout=12000){return poll(async()=>{const v=await evalValue(cdp,expression);if(!v)throw new Error(`Waiting: ${expression}`);return v;},timeout);}
async function exportStagePackage(cdp,selector='#next-export-prompt-file'){
  await waitForIdle(cdp);
  await evalValue(cdp,`(()=>{globalThis.__oneStagePackageBlob=null;globalThis.__oneStagePackageName='';globalThis.__oneStageCreateObjectURL=URL.createObjectURL;globalThis.__oneStageAnchorClick=HTMLAnchorElement.prototype.click;URL.createObjectURL=blob=>{globalThis.__oneStagePackageBlob=blob;return globalThis.__oneStageCreateObjectURL(blob);};HTMLAnchorElement.prototype.click=function(){globalThis.__oneStagePackageName=this.download;};return true})()`);
  try{
    // This CDP harness captures the actual ZIP Blob below. The shared helper
    // supplies only explicit synthetic operator decisions through rendered
    // controls when the application requires handoff authorization.
    const handoff={click:target=>click(cdp,target),fill:(target,value)=>fill(cdp,target,value),exists:target=>evalValue(cdp,`Boolean(document.querySelector(${JSON.stringify(target)}))`),evaluate:expression=>evalValue(cdp,expression),captureDownloads:task=>task(),events:[]};
    await downloadSyntheticHandoff(handoff,selector,{syntheticProject:true});
    await waitExpr(cdp,`Boolean(globalThis.__oneStagePackageBlob)` ,30000);
    const capture=await evalValue(cdp,`(async()=>{const blob=globalThis.__oneStagePackageBlob,dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});return {name:globalThis.__oneStagePackageName,type:blob.type,size:blob.size,base64:String(dataUrl).split(',')[1]};})()`);
    const bytes=Buffer.from(capture.base64,'base64'),members=readStoreArchive(bytes),files=new Map(members.map(member=>[member.canonicalPath,Buffer.from(member.bytes)])),manifest=JSON.parse(files.get('manifest.json').toString()),instruction=files.get('instruction.txt');
    assert(handoff.events.every(row=>row.syntheticHumanDecision===true&&row.actualExternalTransfer===false),'Browser fixture handoff authorization must remain explicitly synthetic.');
    return {...capture,bytes,members,files,manifest,instruction,instructionText:instruction.toString(),handoffDecisions:handoff.events};
  }finally{await evalValue(cdp,`(()=>{if(globalThis.__oneStageCreateObjectURL)URL.createObjectURL=globalThis.__oneStageCreateObjectURL;if(globalThis.__oneStageAnchorClick)HTMLAnchorElement.prototype.click=globalThis.__oneStageAnchorClick;delete globalThis.__oneStagePackageBlob;delete globalThis.__oneStagePackageName;return true})()`);}
}
async function waitForSavedPrompt(cdp){
  await waitExpr(cdp,`(async()=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId,stage=Number(document.querySelector('#stage-picker')?.value);if(!id||!stage)return false;const project=await closedLoopProjectStore.readProject(id);return Boolean(project?.projectData.generatedPrompts.some(record=>Number(record.stage)===stage&&record.operation===document.querySelector('#operation-picker')?.value&&!record.invalidatedBy&&record.instructionId&&record.bodySha256&&record.prompt&&record.promptEngineVersion===(closedLoopPromptEngine.versionFor?.(record.stage,record.operation)||closedLoopPromptEngine.version)&&Number(record.scope?.projectRevision)===Number(project.revision)));})()`);
}
async function waitForIdle(cdp,timeout=60000){await createBrowserReadiness(cdp,expression=>evalValue(cdp,expression),{timeout}).idle();}
async function assertInlineError(cdp,message){
 await waitExpr(cdp,`document.querySelector('#operation-error')?.textContent.includes(${JSON.stringify(message)})`);
 const result=await evalValue(cdp,`new Promise(resolve=>{let frames=0,stable=0,previous='';const sample=()=>{const node=document.querySelector('#operation-error'),rect=node?.getBoundingClientRect(),geometry=rect?JSON.stringify([rect.top,rect.bottom,rect.left,rect.right,scrollY]):'';stable=geometry&&geometry===previous?stable+1:0;previous=geometry;frames++;if(frames>=4&&stable>=2||frames>=12){const style=node&&getComputedStyle(node);resolve({frames,stable,text:node?.textContent,visible:Boolean(node&&!node.hidden&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0),inView:Boolean(rect&&rect.top>=0&&rect.bottom<=innerHeight),focused:document.activeElement===node});}else requestAnimationFrame(sample);};requestAnimationFrame(sample);})`);
 assert(result.stable>=2&&result.visible&&result.inView&&result.focused&&result.text.includes(message),'Actionable in-page error must remain visible and focused after layout settles: '+JSON.stringify(result));
 return result;
}
async function click(cdp,selector){return activateOperatorControl(cdp,expression=>evalValue(cdp,expression),()=>waitForIdle(cdp),selector);}
async function assertLinkedCurrentProjectSelectable(cdp){
 await waitForIdle(cdp);
 const before=await evalValue(cdp,`(()=>{const picker=document.querySelector('#project-picker');return {jobId:document.querySelector('#current-project-summary')?.dataset?.projectId,selectedValues:Array.from(picker?.selectedOptions||[]).map(option=>option.value),options:Array.from(picker?.options||[]).map(option=>({value:option.value,label:option.textContent,selected:option.selected}))};})()`);
 assert(before.jobId&&before.selectedValues.length===1,'PROJECT_LINK_PICKER_ORACLE: the linked current project must have one selected project option: '+JSON.stringify(before));
 const reselected=await evalValue(cdp,`(()=>{const picker=document.querySelector('#project-picker');if(!picker||picker.selectedOptions.length!==1)return false;picker.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
 assert(reselected,'PROJECT_LINK_PICKER_ORACLE: the linked current project selector disappeared.');
 await waitForIdle(cdp);
 const after=await evalValue(cdp,`(()=>{const error=document.querySelector('#operation-error'),style=error&&getComputedStyle(error),rect=error?.getBoundingClientRect();return {jobId:document.querySelector('#current-project-summary')?.dataset?.projectId,selectedValues:Array.from(document.querySelector('#project-picker')?.selectedOptions||[]).map(option=>option.value),errorVisible:Boolean(error&&!error.hidden&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0),error:error?.textContent||''};})()`);
 assert(after.jobId===before.jobId&&after.selectedValues.length===1&&!after.errorVisible,'PROJECT_LINK_PICKER_ORACLE: reselecting the linked current project must retain that project without an operation error: '+JSON.stringify({before,after}));
 console.log(JSON.stringify({linkedCurrentProjectSelectable:true,before,after}));
}
async function selectProjectByJobId(cdp,jobId){
 await waitForIdle(cdp);
 // Picker values index the app's private array, not summary order. Resolve a
 // unique rendered label; ambiguous titles retain the original identity search.
 const values=await evalValue(cdp,`(async()=>{const store=globalThis.closedLoopProjectStore,target=await store.readProject(${JSON.stringify(jobId)}),ui=await store.metaGet('projectUi')||{},label=ui[${JSON.stringify(jobId)}]?.displayName||target?.job?.JOB_TITLE||target?.job?.JOB_ID,options=Array.from(document.querySelector('#project-picker')?.options||[]),matching=options.filter(option=>option.textContent===label);return (matching.length===1?matching:options).map(option=>option.value);})()`);
 for(const value of values||[]){
  const ok=await evalValue(cdp,`(async()=>{const picker=document.querySelector('#project-picker');if(!picker)return false;picker.value=${JSON.stringify(value)};await picker.onchange({target:picker});return true;})()`);
  assert(ok,'Project selector disappeared while selecting '+jobId);await waitForIdle(cdp);
  if(await evalValue(cdp,`(document.querySelector('#current-project-summary')?.dataset?.projectId===${JSON.stringify(jobId)})`)){
   assert(await evalValue(cdp,`globalThis.closedLoopProjectStore.metaGet('selectedProject').then(id=>id===${JSON.stringify(jobId)})`),'Project selection did not persist the selected identity '+jobId);return;
  }
 }
 throw new Error(`Project ${jobId} is unavailable through the actual project selector.`);
}
async function fill(cdp,selector,value){await waitForIdle(cdp);const ok=await evalValue(cdp,`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);assert(ok,`Missing input ${selector}`);await waitForIdle(cdp);}
async function openValidationDetails(cdp,expectedCode){
  // Validation persists asynchronously and replaces the report. Open only closed
  // disclosures, and keep following the current report until its error is visible.
  await waitExpr(cdp,`(()=>{const report=document.querySelector('#validation-report');if(!report)return false;const technical=report.querySelector(':scope > details');if(technical&&!technical.open)technical.querySelector(':scope > summary').click();const issues=report.querySelector('[data-detail-id]');if(issues&&!issues.open)issues.querySelector(':scope > summary').click();for(const card of report.querySelectorAll('[data-detail-id] > .record-body > .record-rows > details'))if(!card.open)card.querySelector(':scope > summary').click();return report.innerText.includes(${JSON.stringify(expectedCode)});})()`);
}
async function assertRecoverableReturnedFiles(cdp,jobId,reservationId,phase){
 const observation=await evalValue(cdp,`closedLoopProjectStore.readProject(${JSON.stringify(jobId)}).then(project=>{const engine=closedLoopWorkflowEngine,reservation=project?.projectData?.operationReservations.find(row=>engine.recordId(row,'operationReservations')===${JSON.stringify(reservationId)});return {phase:${JSON.stringify(phase)},reservation,status:engine.recordValue(reservation,'STATUS'),latestValidation:project?.projectData?.responseValidations?.at(-1),raw:project?.projectData?.rawResponses?.at(-1),visibleValidation:document.querySelector('#validation-report')?.innerText};})`);
 console.log(JSON.stringify({returnedFileRecoveryObservation:observation}));
 assert(observation.status==='RESPONSE_STAGED',phase+': the otherwise valid returned-file response must stay recoverable: '+JSON.stringify(observation));
}
async function selectResponseFile(cdp,text,filename='response.json'){
  await waitForIdle(cdp);
  const safeName=String(filename||'response.json').replace(/[^A-Za-z0-9._-]/g,'_'),directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-response-file-')),filePath=path.join(directory,safeName);
  fs.writeFileSync(filePath,String(text??''),'utf8');
  await cdp.send('DOM.enable');
  const handle=await cdp.send('Runtime.evaluate',{expression:`document.querySelector('#response-json-file')`,returnByValue:false});
  assert(handle.result?.objectId,'Authoritative response-file input is unavailable.');
  await cdp.send('DOM.setFileInputFiles',{files:[filePath],objectId:handle.result.objectId});
  const selected=await evalValue(cdp,`(()=>{const input=document.querySelector('#response-json-file');if(!input||input.files.length!==1)return false;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return input.files[0].name===${JSON.stringify(safeName)};})()`);
  assert(selected,'The browser did not select the authoritative response file.');await waitForIdle(cdp);
}
async function openStage(cdp,n){await click(cdp,'[data-view="Workflow"]');await evalValue(cdp,`(()=>{const s=document.querySelector('#stage-picker');if(!s)return false;s.value='${n}';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);await waitExpr(cdp,`document.querySelector('#stage-picker')?.value==='${n}'`);await waitForIdle(cdp);}
async function projects(cdp){return evalValue(cdp,`globalThis.closedLoopProjectStore.readAll()`);}
// Active-only assertions retain the full canonical read/integrity boundary for
// that project. Collection-wide assertions continue to use projects() above.
async function activeProject(cdp){return evalValue(cdp,`(async()=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId;if(!id)throw Error('The active project identity is unavailable.');const project=await globalThis.closedLoopProjectStore.readProject(id);if(project?.job?.JOB_ID!==id)throw Error('The active project is unavailable from canonical storage.');return project;})()`);}

async function prepareImportedCurrentConfirmationFixture(cdp){
  // Legacy completion remains non-gating. A separate current synthetic project
  // uses real reserved-package/file/accept/confirm controls and backup import.
  // Only its newly created confirmation is made stale by the regression below.
  await selectProjectByJobId(cdp,'JOB-20260823144121');
  const before=await activeProject(cdp),archives=JSON.stringify(before.projectData.migrationArchives),historicalOutputs=JSON.stringify(before.projectData.generatedOutputs);
  assert(before.projectData.contractProfileMigration?.status==='LEGACY_NON_GATING'&&before.stages[1].status!=='COMPLETE','Stage 01 confirmation setup must begin with the non-gating legacy import.');
  assert(!before.projectData.acceptedChanges.some(row=>Number(row.stage)===1&&!row.invalidatedBy)&&!before.projectData.stageConfirmations.some(row=>Number(row.stage)===1&&row.confirmed&&!row.invalidatedBy),'Legacy import manufactured current Stage 01 acceptance or confirmation.');
  await click(cdp,'#new-project');await fill(cdp,'[data-job="JOB_TITLE"]','Synthetic imported confirmation fixture');
  await fill(cdp,'[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]','Produce a one-page checklist for this disposable browser fixture.');
  await fill(cdp,'[data-job="EXPLICIT_USER_REQUIREMENTS"]','Preserve this exact current synthetic intake.');
  await click(cdp,'#save-job');await openStage(cdp,1);
  const pkg=await exportStagePackage(cdp),response=await evalValue(cdp,`(async()=>{
    const p=await closedLoopProjectStore.readProject(document.querySelector('#current-project-summary').dataset.projectId),m=${JSON.stringify(pkg.manifest)},prompt=p.projectData.generatedPrompts.find(row=>row.instructionId===m.promptIdentity.instructionId);
    if(!prompt||prompt.bodySha256!==m.promptIdentity.bodySha256)throw Error('Current synthetic intake does not match its exported instruction.');
    const intake=prompt.contextManifest.intakeCoverageManifest,categories=['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'];
    const capture={schema:'closed-loop-stage01-capture/2',inputVersion:intake.inputVersion,manifestSha256:intake.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:categories,omissionsFound:[],omissionsResolved:true},units:intake.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'Explicit current synthetic counterpart; no historical or genuine external acceptance is claimed.',extractedStatements:[{statementKey:'confirmation-fixture-'+index,text:unit.rawValueText||unit.label,statementClass:'CONTEXT',sourceLocation:unit.sourceLocation}]}))};
    return {schema:closedLoopWorkflowSchema.RESPONSE_SCHEMA,contractProfileId:closedLoopWorkflowSchema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:prompt.operation,promptIdentity:m.promptIdentity,packageId:m.packageId,operationReservationId:m.operationReservationId,challengeNonce:m.challengeNonce,scope:m.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{EXACT_DELIVERABLE_REQUESTED:p.job.EXACT_USER_OBJECTIVE_VERBATIM,ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)},records:{},evidence:[{temporaryKey:'confirmation-fixture',kind:'SYNTHETIC_BROWSER_FIXTURE',description:'Current Stage 01 confirmation precondition',location:'verify-browser-extra.mjs',content:'A disposable current synthetic response; historical output is not acceptance evidence.',authorityType:'AGENT_CLAIM'}],unresolved:[],warnings:[],attachments:[]};
  })()`);
  await selectResponseFile(cdp,JSON.stringify(response));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);
  assert((await activeProject(cdp)).stages[1].status!=='COMPLETE','Unaccepted synthetic intake completed Stage 01.');
  if(await evalValue(cdp,`Boolean(document.querySelector('#operator-label'))`))await fill(cdp,'#operator-label','SYNTHETIC_TEST_OPERATOR');
  await click(cdp,'#accept-proposal');assert((await activeProject(cdp)).stages[1].status!=='COMPLETE','Acceptance without current human intent confirmation completed Stage 01.');
  await click(cdp,'#confirm-stage-one');const after=await activeProject(cdp),accepted=after.projectData.acceptedChanges.filter(row=>Number(row.stage)===1&&row.status==='COMMITTED'&&!row.invalidatedBy).at(-1);
  assert(after.job.JOB_ID!==before.job.JOB_ID&&!after.isRetainedTestProject&&after.job.CONTRACT_PROFILE_ID===response.contractProfileId&&after.projectData.contractProfileMigration?.status!=='LEGACY_NON_GATING'&&after.stages[1].status==='COMPLETE'&&after.projectData.stageConfirmations.some(row=>Number(row.stage)===1&&row.confirmed&&!row.invalidatedBy&&row.acceptedChangeId===accepted?.changeId&&row.inputVersion===after.job.CURRENT_INPUT_VERSION),'Current synthetic intake did not establish a properly bound Stage 01 confirmation.');
  await evalValue(cdp,`(()=>{globalThis.__confirmationFixtureBackup=null;globalThis.__confirmationFixtureCreateURL=URL.createObjectURL;globalThis.__confirmationFixtureAnchorClick=HTMLAnchorElement.prototype.click;URL.createObjectURL=blob=>{globalThis.__confirmationFixtureBackup=blob;return globalThis.__confirmationFixtureCreateURL(blob);};HTMLAnchorElement.prototype.click=function(){};})()`);
  let imported;
  try{
    await click(cdp,'#export-project');await waitExpr(cdp,`Boolean(globalThis.__confirmationFixtureBackup)`,12000);
    const priorRevision=(await activeProject(cdp)).revision;
    await evalValue(cdp,`(async()=>{const blob=globalThis.__confirmationFixtureBackup;globalThis.__confirmationFixtureExported=JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()).project;const input=document.querySelector('#import-file'),selection=new DataTransfer();selection.items.add(new File([blob],'confirmation-fixture.closed-loop.json.gz',{type:'application/gzip'}));input.files=selection.files;await input.onchange({target:input});})()`);
    await waitForIdle(cdp);await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent.includes('project package imported and reloaded')`);
    imported=await evalValue(cdp,`(async()=>{const p=await closedLoopProjectStore.readProject(${JSON.stringify(after.job.JOB_ID)}),exported=globalThis.__confirmationFixtureExported,canonical=value=>JSON.stringify([value.job,value.stages,value.projectData]);return {jobId:p?.job.JOB_ID,revision:p?.revision,exactCanonicalData:canonical(p)===canonical(exported),currentProfile:p?.job.CONTRACT_PROFILE_ID===closedLoopWorkflowSchema.CONTRACT_PROFILE_ID&&!p?.isRetainedTestProject&&p?.projectData.contractProfileMigration?.status!=='LEGACY_NON_GATING'};})()`);
    assert(imported.jobId===after.job.JOB_ID&&imported.revision>priorRevision&&imported.exactCanonicalData&&imported.currentProfile,'Current confirmation fixture did not round-trip through the real project import.');
  }finally{await evalValue(cdp,`(()=>{URL.createObjectURL=globalThis.__confirmationFixtureCreateURL;HTMLAnchorElement.prototype.click=globalThis.__confirmationFixtureAnchorClick;delete globalThis.__confirmationFixtureBackup;delete globalThis.__confirmationFixtureExported;})()`);}
  const retained=(await projects(cdp)).find(p=>p.job.JOB_ID===before.job.JOB_ID);
  assert(retained&&JSON.stringify(retained.projectData.migrationArchives)===archives&&JSON.stringify(retained.projectData.generatedOutputs)===historicalOutputs&&!retained.projectData.acceptedChanges.some(row=>Number(row.stage)===1&&!row.invalidatedBy)&&!retained.projectData.stageConfirmations.some(row=>Number(row.stage)===1&&row.confirmed&&!row.invalidatedBy)&&retained.projectData.contractProfileMigration?.status==='LEGACY_NON_GATING','Synthetic current setup changed the historical retained project or promoted its proof.');
  if(await evalValue(cdp,`Boolean(document.querySelector('.project-action-menu')?.open)`))await click(cdp,'#project-actions-toggle');
  console.log(JSON.stringify({currentStage01ConfirmationFixture:true,jobId:after.job.JOB_ID,actualProjectImport:true,historicalAcceptance:false,realExternalActor:false,realHumanEvidence:false,authoritativeResponseFile:true,historicalEvidencePreserved:true}));
  return imported;
}

async function selectReturnedSlot(cdp,slotId,content,deviceName='source-proof.txt'){
  await waitForIdle(cdp);
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-returned-slot-')),filePath=path.join(directory,deviceName);fs.writeFileSync(filePath,content,'utf8');
  const handle=await cdp.send('Runtime.evaluate',{expression:`document.querySelector('[data-returned-slot="${slotId}"]')`,returnByValue:false});assert(handle.result?.objectId,'Named returned-file input is unavailable.');
  await cdp.send('DOM.setFileInputFiles',{files:[filePath],objectId:handle.result.objectId});
  const digest=createHash('sha256').update(content).digest('hex');
  await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>all.some(p=>(p.projectData.rawResponses||[]).some(raw=>(raw.files||[]).some(file=>file.attachmentSlotId===${JSON.stringify(slotId)}&&file.sha256===${JSON.stringify(digest)}))))`);
}
// Synthetic setup writes a chosen current state. Navigate by an ordinary
// project link; a saved-version link opened as a new document restores that saved
// version, and a reload of an entry the tab already presents keeps the active one.
async function navigateAndWait(cdp,method,params={},options={}){await createBrowserReadiness(cdp,expression=>evalValue(cdp,expression),{timeout:60000}).navigate(method,params,options);}
async function openStoredFixture(cdp){const url=await evalValue(cdp,`(async()=>{const url=new URL(location.href);url.searchParams.delete('version');url.searchParams.delete('stage');url.searchParams.set('project',await closedLoopProjectStore.metaGet('selectedProject'));return url.href;})()`);await navigateAndWait(cdp,'Page.navigate',{url});}
// A browser with no room left to save (Q-01). The browser itself refuses: the
// DevTools quota override, or, where that does not refuse, a second database
// filling the origin (down to 256-byte writes, so that no small save still
// fits). Nothing the app stored is damaged; reads stay valid.
const STORE_REFUSAL_PROBE=`(async()=>{let db;try{db=await new Promise((resolve,reject)=>{const r=indexedDB.open('closed-loop-quota-probe',1);r.onupgradeneeded=()=>r.result.createObjectStore('p');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}catch(error){return String(error?.name||error);}try{return await new Promise(resolve=>{const tx=db.transaction('p','readwrite');tx.objectStore('p').put(new Blob([new Uint8Array(65536)]),'probe');tx.oncomplete=()=>resolve('ACCEPTED');tx.onabort=()=>resolve(String(tx.error?.name||'ABORTED'));tx.onerror=()=>{};});}finally{db.close();}})()`;
const STORE_REFUSAL_FILL=`(async(minChunk)=>{
 const db=await new Promise((a,j)=>{const r=indexedDB.open('closed-loop-quota-filler',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>a(r.result);r.onerror=()=>j(r.error);});
 let chunk=256*1024*1024,n=0,written=0,lastError=null;
 while(chunk>=minChunk){
  const blob=new Blob([new Uint8Array(chunk).map((_,i)=>i*31+n)]);
  try{await new Promise((a,j)=>{const tx=db.transaction('f','readwrite');tx.objectStore('f').put(blob,'k'+(n++));tx.oncomplete=a;tx.onabort=()=>j(tx.error);tx.onerror=()=>{};});written+=chunk;}
  catch(e){lastError=(e?.name||'')+': '+String(e?.message||e).slice(0,200);chunk=Math.floor(chunk/4);}
 }
 db.close();return {written,records:n,lastError};
})(256)`;
async function forceStoreRefusal(cdp){
 const before=await evalValue(cdp,STORE_REFUSAL_PROBE);
 assert(before==='ACCEPTED','STORE_REFUSAL_FIXTURE_ORACLE: the browser refused a write before the refusal was forced: '+before);
 await cdp.send('Storage.overrideQuotaForOrigin',{origin:new URL(PAGE_URL).origin,quotaSize:1});
 // The override can take a moment to reach the storage backend.
 let probe=await evalValue(cdp,STORE_REFUSAL_PROBE),filler=null;
 for(let attempt=0;attempt<10&&probe!=='QuotaExceededError';attempt++){await sleep(300);probe=await evalValue(cdp,STORE_REFUSAL_PROBE);}
 if(probe!=='QuotaExceededError'){filler=await evalValue(cdp,STORE_REFUSAL_FILL);probe=await evalValue(cdp,STORE_REFUSAL_PROBE);}
 assert(probe==='QuotaExceededError','STORE_REFUSAL_FIXTURE_ORACLE: the browser accepted a write after the quota override and the filler: '+JSON.stringify({probe,filler}));
 console.log(JSON.stringify({storeRefusal:{forcedBy:filler?'filler':'quota override',filler}}));
 return {forcedBy:filler?'filler':'quota override',filler};
}
async function endStoreRefusal(cdp){
 await cdp.send('Storage.overrideQuotaForOrigin',{origin:new URL(PAGE_URL).origin});
 const removeDatabases=names=>evalValue(cdp,`(async()=>{for(const name of ${JSON.stringify(names)})await new Promise(resolve=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=r.onerror=r.onblocked=()=>resolve();});return true;})()`);
 await removeDatabases(['closed-loop-quota-filler','closed-loop-quota-probe']);
 const probe=await evalValue(cdp,STORE_REFUSAL_PROBE);
 assert(probe==='ACCEPTED','STORE_REFUSAL_FIXTURE_ORACLE: the browser still refused a write after the refusal ended: '+probe);
 await removeDatabases(['closed-loop-quota-probe']);
}
// What the page shows when an expected file does not arrive.
const STORE_FULL_STATE=`(()=>{const error=document.querySelector('#operation-error');return {errorShown:Boolean(error&&!error.hidden),errorText:String(error?.textContent||'').slice(0,400),errorDetails:String(error?.querySelector('pre')?.textContent||'').slice(0,300),storeFull:globalThis.closedLoopStoreFull||null,samples:(globalThis.closedLoopOperationLatencyEvidence?.().samples||[]).slice(-10).map(x=>[x.kind,x.label,x.outcome])};})()`;
// The protection ledger (reserved key and IV pairs) and every export receipt, read only.
const PROTECTED_STATE=`(async()=>{const db=await new Promise((a,j)=>{const r=indexedDB.open('closed-loop-reliability');r.onsuccess=()=>a(r.result);r.onerror=()=>j(r.error);});try{return await new Promise((a,j)=>{const out={nonces:[],tickets:[],receipts:{}},q=db.transaction('meta','readonly').objectStore('meta').openCursor();q.onsuccess=()=>{const c=q.result;if(!c)return a(out);const k=String(c.key);if(k.startsWith('encryptedExportNonce:'))out.nonces.push(k);else if(k.startsWith('encryptedExportTicket:'))out.tickets.push(k);else if(k.startsWith('lastVerifiedExport'))out.receipts[k]=JSON.stringify(c.value);c.continue();};q.onerror=()=>j(q.error);});}finally{db.close();}})()`;
// Downloads are taken from the page's own anchor click, by the address it made.
const STORE_FULL_DOWNLOADS=`(()=>{globalThis.__storeFullDownloads=[];globalThis.__storeFullTransfer=globalThis.__storeFullTransfer||{create:URL.createObjectURL,revoke:URL.revokeObjectURL,click:HTMLAnchorElement.prototype.click};const urls=new Map();URL.createObjectURL=b=>{const u='blob:closed-loop-store-full-'+urls.size;urls.set(u,b);return u;};URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){globalThis.__storeFullDownloads.push({name:this.download,blob:urls.get(this.getAttribute('href'))||null});};return true;})()`;
const STORE_FULL_DOWNLOADS_END=`(()=>{const saved=globalThis.__storeFullTransfer;if(saved){URL.createObjectURL=saved.create;URL.revokeObjectURL=saved.revoke;HTMLAnchorElement.prototype.click=saved.click;delete globalThis.__storeFullTransfer;}delete globalThis.__storeFullDownloads;return true;})()`;
// Observe the real storage-worker response rather than replacing frozen store
// methods. Only its matching committed import may arm the following view-read fault.
function installPostImportRefreshFault(jobId){
 const nativePost=Worker.prototype.postMessage,nativeGet=IDBObjectStore.prototype.get;
 const observation={importCommitted:false,injected:false},listeners=[];
 Worker.prototype.postMessage=function(message,...rest){
  if(message?.method==='IMPORT_PACKAGE'&&message.operationId){
   const operationId=message.operationId,buildIdentity=message.buildIdentity;
   const listener=event=>{
    const result=event.data;
    if(result?.operationId!==operationId||result.buildIdentity!==buildIdentity||result.ok!==true||result.project?.job?.JOB_ID!==jobId)return;
    observation.importCommitted=true;
   };
   this.addEventListener('message',listener);listeners.push([this,listener]);
  }
  return nativePost.call(this,message,...rest);
 };
 IDBObjectStore.prototype.get=function(key,...rest){
  if(observation.importCommitted&&!observation.injected&&this.name==='meta'&&key==='recovery:'+jobId){
   observation.injected=true;throw new Error('CONTROLLED_POST_IMPORT_REFRESH_FAILURE');
  }
  return nativeGet.call(this,key,...rest);
 };
 return {observation,restore(){Worker.prototype.postMessage=nativePost;IDBObjectStore.prototype.get=nativeGet;for(const [worker,listener]of listeners)worker.removeEventListener('message',listener);}};
}
let executionObserver;
async function main(){
  await poll(()=>getJson(`http://127.0.0.1:${port}/json/version`),20000);
  const target=await getJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`,{method:'PUT'}),cdp=new CDP(target.webSocketDebuggerUrl);await cdp.ready;await cdp.send('Runtime.enable');await cdp.send('Page.enable');await cdp.send('Log.enable');
  executionObserver=await createBrowserExecutionObserver({webSocketDebuggerUrl:target.webSocketDebuggerUrl,pageUrl:PAGE_URL,suite:'verify-browser-extra.mjs'});
  await cdp.send('Page.navigate',{url:`${PAGE_URL}?browserExtra=${Date.now()}`});
  await waitExpr(cdp,`document.readyState==='complete'`);await waitExpr(cdp,`globalThis.closedLoopAppReady===true||Boolean(globalThis.closedLoopAppError)`,20000);assert(!(await evalValue(cdp,`globalThis.closedLoopAppError`)),await evalValue(cdp,`globalThis.closedLoopAppError`));
  await waitExpr(cdp,`document.querySelector('#project-picker')?.options.length>=1`,20000);

  const scenarios=[];const finishScenario=(id,population)=>{assert(!scenarios.some(row=>row.id===id),'Duplicate browser-extra scenario completion '+id);scenarios.push({id,population,passed:true});};
  const fixtureFunctions=stage04AcceptanceFixtureSource()+'\n'+stage04AcceptanceEnvelope.toString();
  const runtimeBindings='const runtime={core:closedLoopCore,schema:closedLoopWorkflowSchema,engine:closedLoopWorkflowEngine,prompts:closedLoopPromptEngine,ingestion:closedLoopResponseIngestion};';
  const registerBrowserSourceSearchCapability=async()=>{
    const searchReport=await evalValue(cdp,`(()=>{${registerFixtureSourceSearchCapability.toString()}return registerFixtureSourceSearchCapability({engine:closedLoopWorkflowEngine},${JSON.stringify(await activeProject(cdp))},{register:false});})()`);
    await evalValue(cdp,`(async()=>{const file=new File([${JSON.stringify(JSON.stringify(searchReport))}],'source-search-readiness.json',{type:'application/json'}),input=document.querySelector('#capability-evidence-file'),selection=new DataTransfer();selection.items.add(file);input.files=selection.files;await input.onchange({target:input});})()`);
    await evalValue(cdp,`(()=>{document.querySelector('#capability-operator').value='SYNTHETIC_SEARCH_OPERATOR';document.querySelector('#capability-confirm').checked=true;})()`);await click(cdp,'#register-capability-evidence');
  };
  const proofResponse=async(stage,content,jobId='JOB-BROWSER-PROOF-PERSISTENCE')=>{
    const selected=await evalValue(cdp,`({jobId:document.querySelector('#current-project-summary')?.dataset?.projectId,stage:Number(document.querySelector('#stage-picker')?.value),operation:document.querySelector('#operation-picker')?.value})`);
    assert(selected.jobId===jobId&&selected.stage===Number(stage)&&selected.operation,'CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: response generation must belong to the selected project, stage and operation.');
    // A displayed next operation can be an unsaved preview. Acquire its actual
    // one-file handoff through the real controls, never a historical prompt.
    const transfer=await exportStagePackage(cdp),manifest=transfer.manifest;
    assert(manifest.jobId===jobId&&Number(manifest.stage)===Number(stage)&&manifest.operation===selected.operation,'CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: the exported handoff does not match the selected operation.');
    assert(createHash('sha256').update(transfer.instruction).digest('hex')===manifest.promptIdentity.bodySha256,'CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: exported instruction bytes differ from their controlling identity.');
    const capturedPackageDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-proof-handoff-'));
    fs.writeFileSync(path.join(capturedPackageDirectory,'stage-files.zip'),transfer.bytes);
    return evalValue(cdp,`(async()=>{${fixtureFunctions}\n${runtimeBindings}
      const {engine,schema,prompts}=runtime,manifest=${JSON.stringify(manifest)},p=await closedLoopProjectStore.readProject(${JSON.stringify(jobId)}),pr=p.projectData.generatedPrompts.find(record=>record.instructionId===manifest.promptIdentity.instructionId),propId=engine.recordId(engine.recordsForCurrentScope(p,'propositions')[0],'propositions'),reqId=engine.recordId(engine.recordsForCurrentScope(p,'requirements')[0],'requirements');
      if(!pr||pr.operation!==manifest.operation||Number(pr.stage)!==Number(manifest.stage)||!prompts.promptTransportBinding(p,manifest.stage,manifest.operation,pr.instructionId,pr.scope))throw new Error('CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: the exact exported instruction is not the current live persisted request.');
      engine.assertOperationScope(p,manifest.stage,manifest.operation,pr.scope);
      if(!['instructionId','bodySha256','contractSha256','contextSignature'].every(key=>manifest.promptIdentity[key]===(key==='instructionId'?pr.instructionId:pr[key]))||!['packageId','operationReservationId','challengeNonce'].every(key=>manifest[key]===pr[key])||closedLoopHash.sha256Value(manifest.scope)!==closedLoopHash.sha256Value(pr.scope))throw new Error('CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: persisted and exported response bindings differ.');
      if(document.querySelector('#current-project-summary')?.dataset?.projectId!==manifest.jobId||Number(document.querySelector('#stage-picker')?.value)!==Number(manifest.stage)||document.querySelector('#operation-picker')?.value!==manifest.operation)throw new Error('CURRENT_EXPORTED_PROOF_RESPONSE_ORACLE: operator selection changed while the package was prepared.');
      return {schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:manifest.jobId,stage:manifest.stage,operation:manifest.operation,promptIdentity:manifest.promptIdentity,packageId:manifest.packageId,operationReservationId:manifest.operationReservationId,challengeNonce:manifest.challengeNonce,scope:manifest.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{},evidence:[evidence('browser-proof-review')],unresolved:[],warnings:[],attachments:[],...(${content})};
    })()`);
  };
  const acceptProofResponse=async(response)=>{console.log(`extra:accepting-stage-${response.stage}-${response.operation}`);assert(await evalValue(cdp,`document.visibilityState==='visible'`),'Operator response acceptance must run in the visible tab.');await selectResponseFile(cdp,JSON.stringify(response));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`,20000).catch(async error=>{const ui=await evalValue(cdp,`({stage:document.querySelector('#stage-picker')?.value,operation:document.querySelector('#operation-picker')?.value,validation:document.querySelector('#validation-report')?.textContent.slice(0,2000),notices:Array.from(document.querySelectorAll('#screen .notice')).slice(0,4).map(n=>n.textContent.slice(0,1000))})`);throw new Error(`Stage ${response.stage} ${response.operation} proposal unavailable: ${JSON.stringify(ui)}`,{cause:error});});await click(cdp,'#accept-proposal');if(await evalValue(cdp,`Boolean(document.querySelector('#accept-replacement'))`))await click(cdp,'#accept-replacement');await waitExpr(cdp,`closedLoopProjectStore.readProject(${JSON.stringify(response.jobId)}).then(p=>p.projectData.acceptedChanges.some(c=>c.promptId===${JSON.stringify(response.promptIdentity.instructionId)}))`,20000);console.log(`extra:accepted-stage-${response.stage}-${response.operation}`);};
  const reviewRecords=`({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'independent-review',overrides:{REVIEW_QUESTION:'Is the current proposal sufficient for its governing proposition?',FINDING:'The current proposal preserves the requirement and provides sufficient proof.',REASONING:'The exact current targets were independently reviewed; no weakened branch is accepted.',RESULT:'ACCEPTED'}})]}})`;
  if(['lane3','lane4'].includes(laneId))await cdp.send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
  if(laneId==="lane1"||(!laneId&&process.argv.includes('--project-link-picker-only'))){
  console.log('extra:stage01-confirmation-deadlock');
  const currentConfirmationProject=await prepareImportedCurrentConfirmationFixture(cdp);
  const confirmationFixture=await evalValue(cdp,`(async()=>{const all=await globalThis.closedLoopProjectStore.readAll(),source=all.find(p=>p.job?.JOB_ID===${JSON.stringify(currentConfirmationProject.jobId)});if(!source)return {ok:false,reason:'missing project'};const p=structuredClone(source),confirmation=(p.projectData.stageConfirmations||[]).filter(item=>Number(item.stage)===1&&!item.invalidatedBy).at(-1);if(!confirmation)return {ok:false,reason:'missing Stage 01 confirmation'};confirmation.inputVersion='INPUT-vSTALE-BROWSER';globalThis.closedLoopWorkflowEngine.recalculate(p);const gate=globalThis.closedLoopWorkflowEngine.gate(1,p),action=globalThis.closedLoopWorkflowEngine.operationalNextAction(p,1);const saved=await globalThis.closedLoopProjectStore.writeProject(p,{expectedProjectRevision:Number(source.revision||0),incrementRevision:true,mutationConfirmation:closedLoopProjectStore.mutationImpact(source,p)});await globalThis.closedLoopProjectStore.metaPut('selectedProject',saved.job.JOB_ID);return {ok:true,jobId:saved.job.JOB_ID,gate:gate.reasons,actionType:action.actionType};})()`);assert(confirmationFixture.ok&&confirmationFixture.gate.includes('Human confirmation bound to the current accepted change and input version is required.')&&confirmationFixture.actionType==='CONFIRM_STAGE_ONE_INTENT',`Browser fixture did not reproduce the Stage 01 confirmation deadlock: ${JSON.stringify(confirmationFixture)}`);await openStoredFixture(cdp);await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);
  // Ordinary project links must leave the loaded current project usable through
  // the actual selector, including selecting that displayed project again.
  await assertLinkedCurrentProjectSelectable(cdp);
  if(process.argv.includes('--project-link-picker-only')){assert(cdp.dialogs.length===0,'Unexpected browser dialogs during linked-project selection.');console.log(JSON.stringify({projectLinkPickerVerified:true}));cdp.close();return;}
  await openStage(cdp,1);const confirmationUi=await evalValue(cdp,`(()=>({imported:Boolean(document.querySelector('#current-project-summary')?.dataset?.projectId===${JSON.stringify(currentConfirmationProject.jobId)}),button:Boolean(document.querySelector('#confirm-stage-one')&&!document.querySelector('#confirm-stage-one').disabled),panel:Boolean(document.querySelector('#stage-one-confirmation-required')),nextAction:document.querySelector('#next-required-action')?.textContent||'',explanation:document.querySelector('#next-required-action')?.parentElement?.querySelector('.notice')?.textContent||'',body:document.body.innerText}))()`);assert(confirmationUi.imported&&confirmationUi.button&&confirmationUi.panel,'Required Stage 01 confirmation control is hidden on a retained/imported project.');assert(confirmationUi.nextAction.includes('Confirm the Stage 1 result')&&confirmationUi.explanation.includes('No retyping')&&!confirmationUi.nextAction.includes('Continue conversation'),'Stage 01 next action does not clearly route the human confirmation.');assert(confirmationUi.body.includes('Stage 01 is waiting for your confirmation.')&&confirmationUi.body.includes('No retyping or new agent response is required.'),'Accepted-stage status still presents human confirmation as a generic completion failure.');await click(cdp,'#confirm-stage-one');await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>{const p=all.find(x=>x.job?.JOB_ID===${JSON.stringify(currentConfirmationProject.jobId)});if(!p)return false;const latest=(p.projectData.acceptedChanges||[]).filter(x=>Number(x.stage)===1&&x.status==='COMMITTED'&&x.responseType==='DATA_PROPOSAL'&&!x.invalidatedBy).at(-1),confirmation=(p.projectData.stageConfirmations||[]).find(x=>Number(x.stage)===1&&x.confirmed===true&&!x.invalidatedBy&&x.acceptedChangeId===latest?.changeId&&x.inputVersion===p.job.CURRENT_INPUT_VERSION);return p.stages?.[1]?.status==='COMPLETE'&&Boolean(confirmation);})`,12000);assert(!(await evalValue(cdp,`Boolean(document.querySelector('#confirm-stage-one'))`)),'Stage 01 confirmation control remained after the current confirmation completed the gate.');

  finishScenario("stage01-confirmation-deadlock",{executions:1});
  console.log('extra:stage01-atomic-human-authority-self-staleness');
  const atomicStageOne=await evalValue(cdp,`(async()=>{const core=globalThis.closedLoopCore,engine=globalThis.closedLoopWorkflowEngine,prompts=globalThis.closedLoopPromptEngine,ingestion=globalThis.closedLoopResponseIngestion,store=globalThis.closedLoopProjectStore,jobId='JOB-BROWSER-STAGE01-ATOMIC',previousSelected=await store.metaGet('selectedProject');let p=core.createBlankState(jobId);Object.assign(p.job,{EXACT_USER_OBJECTIVE_VERBATIM:'Create a one-page checklist.',EXPLICIT_USER_REQUIREMENTS:'Use the audience selected by the human during Stage 01.',CURRENT_INPUT_VERSION:'INPUT-v001'});engine.ensureShape(p);engine.recalculate(p);const prompt={...prompts.buildPromptRecord(1,p,{operation:'COMPLETE'}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(prompt);const manifest=prompt.contextManifest.intakeCoverageManifest,capture={schema:'closed-loop-stage01-capture/2',inputVersion:manifest.inputVersion,manifestSha256:manifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:manifest.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'Captured once.',extractedStatements:[{statementKey:'browser-'+index,text:unit.rawValueText||unit.label,statementClass:'CONTEXT'}]}))},envelope={schema:globalThis.closedLoopWorkflowSchema.RESPONSE_SCHEMA,contractProfileId:globalThis.closedLoopWorkflowSchema.CONTRACT_PROFILE_ID,jobId,stage:1,operation:'COMPLETE',promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},scope:prompt.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],humanAuthorityCandidates:[{temporaryKey:'human-answer-browser',label:'Intended audience',value:'Field technicians',authorityClass:'HUMAN',claimedConversationBasis:'The human answered this question in the Stage 01 external conversation.',externalResponsePointer:'conversation-message-browser',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[]}],stageData:{EXACT_DELIVERABLE_REQUESTED:'One-page checklist for field technicians',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)},records:{},evidence:[{temporaryKey:'evidence-browser',kind:'INTAKE',description:'Stage 01 semantic intake',authorityType:'AGENT_CLAIM',location:'response.json',content:'Complete intake including the reported human audience answer.'}],unresolved:[],warnings:[],attachments:[]},prepared=ingestion.prepare(p,{stage:1,text:JSON.stringify(envelope),promptRecord:prompt});if(!prepared.validation.valid)return {ok:false,phase:'prepare',issues:prepared.validation.issues};const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'BROWSER',humanAuthorityConfirmations:{'human-answer-browser':'Field technicians'}}),live=engine.intakeCoverageManifest(committed.project),accounting=engine.evaluateIntakeAccounting(committed.project),action=engine.operationalNextAction(committed.project,1),saved=await store.writeProject(committed.project,{expectedProjectRevision:Number(committed.project.revision||0),incrementRevision:true});await store.metaPut('selectedProject',jobId);return {ok:true,jobId,liveChanged:live.manifestSha256!==manifest.manifestSha256,hasHumanAnswer:live.units.some(unit=>unit.kind==='HUMAN_ANSWER'),accountingComplete:accounting.complete,accountingReasons:accounting.reasons,actionType:action.actionType,savedRevision:saved.revision,previousSelected};})()`);
  assert(atomicStageOne?.ok&&atomicStageOne.liveChanged&&atomicStageOne.hasHumanAnswer,`Browser fixture did not reproduce the live-manifest delta caused by atomic human-answer confirmation: ${JSON.stringify(atomicStageOne)}`);
  assert(atomicStageOne.accountingComplete&&atomicStageOne.actionType==='CONFIRM_STAGE_ONE_INTENT',`Atomic Stage 01 acceptance remained stale before render: ${JSON.stringify(atomicStageOne)}`);
  await openStoredFixture(cdp);await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);await openStage(cdp,1);
  const atomicUi=await evalValue(cdp,`(()=>({selectedJobId:document.querySelector('#current-project-summary')?.dataset?.projectId,summary:document.querySelector('#current-project-summary')?.textContent||'',button:Boolean(document.querySelector('#confirm-stage-one')&&!document.querySelector('#confirm-stage-one').disabled),nextAction:document.querySelector('#next-required-action')?.textContent||'',body:document.body.innerText}))()`);
  assert(atomicUi.selectedJobId==='JOB-BROWSER-STAGE01-ATOMIC'&&atomicUi.button,'Atomic Stage 01 project did not render its required human intent confirmation control.');
  assert(atomicUi.nextAction.includes('Confirm the Stage 1 result')&&!atomicUi.nextAction.includes('Continue conversation'),'Atomic Stage 01 state routed back to the agent instead of human intent confirmation.');
  assert(!atomicUi.body.includes('intake accounting is not bound to the current application intake manifest')&&!atomicUi.body.includes('omitted controlled input unit'),'Accepted atomic Stage 01 response rendered self-stale intake accounting.');
  await click(cdp,'#confirm-stage-one');await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>{const p=all.find(x=>x.job?.JOB_ID==='JOB-BROWSER-STAGE01-ATOMIC');if(!p)return false;const latest=(p.projectData.acceptedChanges||[]).filter(x=>Number(x.stage)===1&&x.status==='COMMITTED'&&x.responseType==='DATA_PROPOSAL'&&!x.invalidatedBy).at(-1),confirmation=(p.projectData.stageConfirmations||[]).find(x=>Number(x.stage)===1&&x.confirmed===true&&!x.invalidatedBy&&x.acceptedChangeId===latest?.changeId&&x.inputVersion===p.job.CURRENT_INPUT_VERSION);return p.stages?.[1]?.status==='COMPLETE'&&Boolean(confirmation);})`,12000);
  assert(atomicStageOne.previousSelected,'Atomic Stage 01 browser fixture did not preserve the prior selected-project identity.');await evalValue(cdp,`closedLoopProjectStore.metaPut('selectedProject',${JSON.stringify(atomicStageOne.previousSelected)}).then(()=>true)`);await openStoredFixture(cdp);await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);await waitExpr(cdp,`(document.querySelector('#current-project-summary')?.dataset?.projectId===${JSON.stringify(atomicStageOne.previousSelected)})`,12000);

  finishScenario("stage01-atomic-human-authority-self-staleness",{executions:1});
  console.log('extra:stage03-duplicate-response-recovery');
  // Continue the disposable project's actual accepted intake. A project fork
  // must never copy another job namespace's allocation receipts or force gates.
  const duplicateJob=atomicStageOne.jobId;
  await selectProjectByJobId(cdp,duplicateJob);await openStage(cdp,2);
  await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
  function responseFor(project,stage,stageData){
    const pr=project.projectData.generatedPrompts.filter(row=>Number(row.stage)===stage&&!row.invalidatedBy).at(-1);
    assert(pr?.transportBindingRequired&&pr.packageId&&pr.operationReservationId&&pr.challengeNonce,'Retry journey needs the actual current reserved instruction.');
    return {schema:'closed-loop-stage-response/3',contractProfileId:project.job.CONTRACT_PROFILE_ID,jobId:project.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData,records:{},evidence:[{temporaryKey:'retry-evidence',kind:'SYNTHETIC_BROWSER_RESPONSE',description:'Disposable response for the actual-control retry journey.',authorityType:'AGENT_CLAIM',location:'response.json',content:'The current checklist scope contains no external factual or jurisdictional claim.'}],unresolved:[],warnings:[],attachments:[]};
  }
  const stageTwo=responseFor(await activeProject(cdp),2,{AUTHORITY_HIERARCHY:'The accepted operator input governs this disposable checklist.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'The current checklist scope has no external factual or jurisdictional claim.'});
  stageTwo.records.sourceSearchContracts=[await evalValue(cdp,`(()=>{${scalarFor.toString()}\n${recordProposal.toString()}\nreturn recordProposal(closedLoopWorkflowSchema,'sourceSearchContracts',{tempKey:'retry-search',evidenceRef:'retry-evidence',overrides:{PROJECT_SCOPE:'The accepted one-page checklist scope.',JURISDICTION_OR_SYSTEM_SCOPE:'No jurisdiction-dependent factual proposition is requested.',SOURCE_CLASSES_CONSIDERED:['Accepted operator input','External factual authority'],LOCATIONS_AND_REPOSITORIES:['Current accepted input and intake'],QUERIES_OR_STRATEGIES:['Check for claims requiring external factual authority.'],DATE_OR_VERSION_CUTOFF:'Current accepted input version',EXCLUSIONS:['Unrelated factual topics'],ACCESS_LIMITATIONS:[],ADEQUACY_RATIONALE:'The requested checklist contains no claim requiring external authority.',UNRESOLVED_DISCOVERY_RISK:'NONE'}});})()`)];
  await selectResponseFile(cdp,JSON.stringify(stageTwo));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);await click(cdp,'#accept-proposal');
  await registerBrowserSourceSearchCapability();
  const stageTwoAccepted=await activeProject(cdp);
  if(stageTwoAccepted.stages[2].status!=='COMPLETE'){
    const derivedOperation=String(stageTwoAccepted.job?.NEXT_REQUIRED_ACTION?.operation||'');
    assert(derivedOperation==='SEARCH_ADEQUACY_REVIEW',`Incomplete source discovery derived the wrong next operation: ${derivedOperation||'NONE'}.`);
    await openStage(cdp,2);
    const selectedOperation=await evalValue(cdp,`document.querySelector('#operation-picker')?.value||''`);
    assert(selectedOperation===derivedOperation,`Post-acceptance lane selection is stale: derived ${derivedOperation}, UI selected ${selectedOperation||'NONE'}.`);
    await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
    const review=responseFor(await activeProject(cdp),2,{});
    assert(review.operation==='SEARCH_ADEQUACY_REVIEW',`Incomplete source discovery saved ${review.operation||'NONE'} instead of its actual independent adequacy review.`);
    review.records.semanticReviews=[await evalValue(cdp,`(()=>{${scalarFor.toString()}\n${recordProposal.toString()}\nreturn recordProposal(closedLoopWorkflowSchema,'semanticReviews',{tempKey:'retry-search-review',evidenceRef:'retry-evidence',overrides:{REVIEW_QUESTION:'Does the current bounded search address this checklist scope?',FINDING:'The relevant input and source classes are covered.',REASONING:'The accepted scope contains no external factual or jurisdictional claim. This is a synthetic external review; human independence is not asserted.',RESULT:'ACCEPTED'}});})()`)];
    await selectResponseFile(cdp,JSON.stringify(review));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);await click(cdp,'#accept-proposal');
  }
  assert((await activeProject(cdp)).stages[2].status==='COMPLETE','Stage 03 retry prerequisites must arise from the accepted Stage 02 response.');
  await openStage(cdp,3);await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
  const stageThreeData={EXCEPTIONS_AND_EDGE_CONDITIONS:'NONE',CONFLICTING_OR_INVALIDATING_MATERIAL:'NONE',RESEARCH_GAPS_AND_BLOCKERS:'NONE',SECOND_CONFLICT_AND_EXCEPTION_PASS_COMPLETED:true,LATEST_PASS_NUMBER:1,NEW_MATERIAL_CATEGORY_FOUND_IN_LATEST_PASS:false};
  const rejected={...responseFor(await activeProject(cdp),3,stageThreeData),unexpectedProperty:'One deliberate contract violation'};
  const rejectedBytes=JSON.stringify(rejected);
  await selectResponseFile(cdp,rejectedBytes);await click(cdp,'#process-response-file');await openValidationDetails(cdp,'UNKNOWN_PROPERTY');
  const shapeRejectedState=await activeProject(cdp),rejection=shapeRejectedState.projectData.responseValidations.at(-1),shapeRejectedRaw=shapeRejectedState.projectData.rawResponses.at(-1);
  assert(rejection.valid===false&&rejection.issues.filter(issue=>issue.severity==='ERROR').every(issue=>issue.code==='UNKNOWN_PROPERTY'),'The otherwise valid response must reject for its deliberately added property.');
  // The streaming shape scanner rejects UNKNOWN_PROPERTY before a canonical
  // envelope exists. Keep that guard, then exercise rejected-envelope deduplication
  // with an allowed string field whose placeholder is a semantic validation error.
  await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
  const semanticRejected=responseFor(await activeProject(cdp),3,{...stageThreeData,EXCEPTIONS_AND_EDGE_CONDITIONS:'<value>'}),semanticRejectedBytes=JSON.stringify(semanticRejected);
  assert(semanticRejected.promptIdentity.instructionId!==rejected.promptIdentity.instructionId,'The semantic rejection must use the actual saved successor instruction.');
  await selectResponseFile(cdp,semanticRejectedBytes);await click(cdp,'#process-response-file');await openValidationDetails(cdp,'PLACEHOLDER_VALUE');
  const semanticRejectedState=await activeProject(cdp),semanticRejection=semanticRejectedState.projectData.responseValidations.at(-1),semanticRejectedRaw=semanticRejectedState.projectData.rawResponses.at(-1),semanticReceipt=semanticRejectedState.projectData.outputReceipts.find(row=>row.receiptId===semanticRejectedRaw.receiptId);
  assert(semanticRejection.valid===false&&semanticRejection.issues.filter(issue=>issue.severity==='ERROR').length>0&&semanticRejection.issues.filter(issue=>issue.severity==='ERROR').every(issue=>issue.code==='PLACEHOLDER_VALUE')&&semanticRejectedRaw.canonicalEnvelopeSha256&&semanticReceipt,'The duplicate fixture must first reject only its deliberate semantic placeholder and retain its canonical envelope, validation and receipt.');
  await selectResponseFile(cdp,semanticRejectedBytes);await click(cdp,'#process-response-file');
  const duplicateUi=await evalValue(cdp,`(()=>({danger:Array.from(document.querySelectorAll('.notice.danger')).map(x=>x.textContent||'').join(' '),promptIntro:document.querySelector('#prompt-heading .section-intro')?.textContent||'',packageButton:Boolean(document.querySelector('#next-export-prompt-file')&&!document.querySelector('#next-export-prompt-file').disabled),legacyExports:['export-prompt-file','export-prompt-manifest','export-prompt-context','export-stage-files'].filter(id=>document.getElementById(id))}))()`);
  const duplicateState=await activeProject(cdp);
  assert(duplicateState.projectData.rawResponses.at(-1).status==='DUPLICATE_RESPONSE','Submitting the exact rejected bytes again must preserve the duplicate attempt.');
  const duplicateRaw=duplicateState.projectData.rawResponses.at(-1);
  assert(duplicateState.projectData.rawResponses.length===semanticRejectedState.projectData.rawResponses.length+1&&duplicateRaw.rawResponseId!==semanticRejectedRaw.rawResponseId&&duplicateRaw.duplicateOfRawResponseId===semanticRejectedRaw.rawResponseId&&duplicateRaw.completeRawResponse===semanticRejectedBytes&&duplicateRaw.sha256===createHash('sha256').update(semanticRejectedBytes).digest('hex')&&duplicateRaw.canonicalEnvelopeSha256===semanticRejectedRaw.canonicalEnvelopeSha256,'The duplicate must preserve a distinct attempt with the exact rejected bytes and link to the semantic rejection.');
  assert(duplicateRaw.validationId===semanticRejection.validationId&&duplicateRaw.receiptId===semanticReceipt.receiptId&&JSON.stringify(duplicateState.projectData.responseValidations)===JSON.stringify(semanticRejectedState.projectData.responseValidations)&&JSON.stringify(duplicateState.projectData.outputReceipts)===JSON.stringify(semanticRejectedState.projectData.outputReceipts),'The duplicate must preserve the original validation and receipt without creating replacement evidence.');
  assert(JSON.stringify(duplicateState.projectData.rawResponses.find(row=>row.rawResponseId===shapeRejectedRaw.rawResponseId))===JSON.stringify(shapeRejectedRaw)&&JSON.stringify(duplicateState.projectData.responseValidations.find(row=>row.validationId===rejection.validationId))===JSON.stringify(rejection),'The independent unknown-property rejection must remain unchanged.');
  assert(JSON.stringify(duplicateState.projectData.responseProposals)===JSON.stringify(semanticRejectedState.projectData.responseProposals)&&JSON.stringify(duplicateState.projectData.acceptedChanges)===JSON.stringify(semanticRejectedState.projectData.acceptedChanges),'Repeated rejected bytes must not create or alter any proposal or accepted change.');
  assert(!duplicateState.projectData.acceptedChanges.some(change=>Number(change.stage)===3&&!change.invalidatedBy),'Repeated rejected bytes must not create accepted Stage 03 work.');
  console.log('stage03-duplicate-ui',JSON.stringify({jobId:duplicateJob,duplicateUi,actualResponseFileTransport:true,prerequisiteStages:[1,2],syntheticExternalResponses:true}));
  assert(duplicateUi.danger.includes('same rejected response file')&&duplicateUi.danger.includes('No new agent output was received')&&duplicateUi.danger.includes('current stage file package')&&duplicateUi.danger.includes('Do not reuse an earlier response or manifest'),`Stage 03 duplicate-response recovery does not explain the exact stale-file loop: ${JSON.stringify(duplicateUi)}`);
  assert(duplicateUi.promptIntro.includes('updated stage file package')&&duplicateUi.promptIntro.includes('send only the files in that package')&&duplicateUi.packageButton&&duplicateUi.legacyExports.length===0,`Stage 03 retry preview must route the replacement through one consolidated package: ${JSON.stringify(duplicateUi)}`);
  // Remove the deliberate violation and use the current replacement identity.
  await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
  await selectResponseFile(cdp,JSON.stringify(responseFor(await activeProject(cdp),3,stageThreeData)));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);await click(cdp,'#accept-proposal');
  assert((await activeProject(cdp)).stages[3].status==='COMPLETE','The corrected response must complete the valid Stage 03 path.');
  await selectProjectByJobId(cdp,atomicStageOne.previousSelected);


  finishScenario("stage03-duplicate-response-recovery",{executions:1});
  console.log('extra:project-lifecycle-ui');
  await click(cdp,'[data-view="Project"]');
  const lifecycleUi=await evalValue(cdp,`(()=>{const management=document.querySelector('#project-management'),danger=document.querySelector('#project-danger-zone');return {management:Boolean(management),managementOpen:Boolean(management?.open),danger:Boolean(danger),dangerOpen:Boolean(danger?.open),deleteVisible:Boolean(document.querySelector('#delete-project')?.offsetParent),headerMenu:Boolean(document.querySelector('.project-action-menu')),text:management?.textContent||''};})()`);
  assert(lifecycleUi.management&&!lifecycleUi.managementOpen,'Project lifecycle controls must be present but collapsed by default.');
  assert(lifecycleUi.headerMenu,'Compact Project actions menu is missing.');
  await click(cdp,'#project-actions-toggle');await waitExpr(cdp,`document.querySelector('.project-action-menu')?.open===true&&document.querySelector('#project-actions-toggle')?.getAttribute('aria-expanded')==='true'`);assert(await evalValue(cdp,`Boolean(document.querySelector('.project-action-popover')?.offsetParent)`),'Project actions click did not reveal the action menu.');await click(cdp,'#project-actions-toggle');await waitExpr(cdp,`document.querySelector('.project-action-menu')?.open===false&&document.querySelector('#project-actions-toggle')?.getAttribute('aria-expanded')==='false'`);
  if(lifecycleUi.danger)assert(!lifecycleUi.dangerOpen&&!lifecycleUi.deleteVisible,'Permanent deletion must remain concealed until the operator deliberately opens the danger zone.');
  assert(lifecycleUi.text.includes('Start from copy')&&lifecycleUi.text.includes('Create backup now')&&lifecycleUi.text.includes('Verify stored files now'),'Project lifecycle options are incomplete.');

  finishScenario("project-lifecycle-ui",{executions:1});
  console.log('extra:project-lifecycle-functional');
  await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;return true;})()`);
  await fill(cdp,'#project-display-name','Lifecycle functional proof');await click(cdp,'#rename-project');await waitExpr(cdp,`document.querySelector('#current-project-summary')?.textContent?.includes('Lifecycle functional proof')`);
  const renamedJob=(await activeProject(cdp)).job.JOB_ID;await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);assert((await evalValue(cdp,`document.querySelector('#current-project-summary')?.textContent||''`)).includes('Lifecycle functional proof'),'Renamed project display name did not persist across reload.');
  await click(cdp,'[data-view=\"Project\"]');await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;return true;})()`);await click(cdp,'#duplicate-project');await waitExpr(cdp,`document.querySelector('#current-project-summary')?.textContent?.includes('— copy')`);
  const copied=await activeProject(cdp);assert(copied.job.JOB_ID!==renamedJob,'Start from copy reused JOB_ID.');assert((copied.projectData?.acceptedChanges||[]).length===0&&(copied.projectData?.rawResponses||[]).length===0&&(copied.projectData?.artifacts||[]).length===0,'Start from copy carried workflow truth into new project.');assert(copied.job.CURRENT_STAGE==='STAGE 01'&&String(copied.stages?.[1]?.status||'')!=='COMPLETE'&&Object.values(copied.stages||{}).filter(x=>Number(x.number)>1).every(x=>x.status==='NOT STARTED'),'Start from copy carried progressed workflow state beyond the Stage 01 reset event.');
  const copiedJob=copied.job.JOB_ID;await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;return true;})()`);await click(cdp,'#archive-project');await waitExpr(cdp,`!(document.querySelector('#current-project-summary')?.dataset?.projectId===${JSON.stringify(copiedJob)})`);assert(!(await evalValue(cdp,`Array.from(document.querySelector('#project-picker')?.options||[]).some(o=>o.textContent.includes(${JSON.stringify(copiedJob)}))`)),'Archived project remained in active project selector.');
  await click(cdp,'[data-view=\"Project\"]');await click(cdp,'[data-restore-project='+JSON.stringify(copiedJob)+']');await waitExpr(cdp,`(document.querySelector('#current-project-summary')?.dataset?.projectId===${JSON.stringify(copiedJob)})`);
  await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;const cards=Array.from(d.querySelectorAll('details.record-card'));const storage=cards.find(x=>x.textContent.includes('Storage & integrity'));if(storage)storage.open=true;return true;})()`);await click(cdp,'#verify-stored-files');await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent?.includes('stored artifact bytes verified')`);
  await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;const z=document.querySelector('#project-danger-zone');if(!z)return false;z.open=true;return true;})()`);await fill(cdp,'#delete-project-confirmation',copiedJob);await waitExpr(cdp,`document.querySelector('#delete-project')&&!document.querySelector('#delete-project').disabled`);await click(cdp,'#delete-project');await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>!all.some(p=>p.job?.JOB_ID===${JSON.stringify(copiedJob)}))`,12000);assert(!(await evalValue(cdp,`closedLoopProjectStore.listArtifacts(${JSON.stringify(copiedJob)}).then(x=>x.length)`)),'Deleted project left artifact Blob rows behind.');

  // Real IndexedDB replay of a removal that an earlier removal's receipt once
  // answered: the project controls' three options, no command identity, and
  // the same backup imported after each removal. Every removal must remove
  // the stored project. The replacement is the project the controls selected.
  await waitForIdle(cdp);
  const reimportedRemoval=await evalValue(cdp,`(async()=>{
    const store=closedLoopProjectStore,jobId='REIMPORTED-REMOVAL-BROWSER',replacement=await store.metaGet('selectedProject'),removals=[];
    if(!replacement||replacement===jobId||!(await store.readProject(replacement)))throw new Error('A stored replacement project must be selected before the removal replay.');
    await store.writeProject(closedLoopCore.createBlankState(jobId),{expectedProjectRevision:0,createOnly:true,selectProject:false});
    const backup=await store.exportPackage(jobId);
    for(const importAgain of [true,true,false]){
      const stored=await store.readProject(jobId),removed=await store.removeProject(jobId,{expectedProjectRevision:Number(stored.revision),replacementSelectedProjectId:replacement,suppressRetainedProject:false});
      removals.push({revision:stored.revision,removed,storedAfter:Boolean(await store.readProject(jobId))});
      if(importAgain)await store.importPackage(backup);
    }
    return {removals,listed:(await store.readAll()).some(project=>project.job?.JOB_ID===jobId),replacementSelected:await store.metaGet('selectedProject')===replacement};
  })()`);
  assert(reimportedRemoval.removals.length===3&&reimportedRemoval.removals.every(row=>row.removed===true&&row.storedAfter===false)&&reimportedRemoval.listed===false&&reimportedRemoval.replacementSelected===true,'REIMPORTED_PROJECT_REMOVAL_ORACLE: every removal of a project imported again after an earlier removal must return true and remove it from browser storage: '+JSON.stringify(reimportedRemoval));
  console.log(JSON.stringify({reimportedProjectRemoval:reimportedRemoval,actualIndexedDb:true,callerCommandIdentity:false}));

  await selectProjectByJobId(cdp,currentConfirmationProject.jobId);
  finishScenario("project-lifecycle-functional",{executions:1});
  console.log('extra:closed-connection-stage-package-save');
  await openStage(cdp,2);await evalValue(cdp,`(async()=>{const db=await closedLoopProjectStore.openDatabase();db.close();return true;})()`);const stage02Package=await exportStagePackage(cdp);await waitForSavedPrompt(cdp);let retained=await activeProject(cdp);const pr=retained.projectData.generatedPrompts.filter(x=>Number(x.stage)===2).at(-1);assert(pr?.prompt&&pr?.instructionId&&pr?.sha256,'Stage 02 prompt was not saved after the cached IndexedDB connection was closed.');assert(pr?.transportBindingRequired===true&&pr?.packageId&&pr?.operationReservationId&&pr?.challengeNonce,'Stage 02 saved prompt is not reservation-bound.');
  assert(stage02Package.name.endsWith('.zip')&&stage02Package.type==='application/zip','Stage 02 did not export one mobile-safe ZIP package.');assert(stage02Package.instructionText===pr.prompt,'The consolidated package instruction bytes differ from the saved prompt.');assert(createHash('sha256').update(stage02Package.instruction).digest('hex')===pr.bodySha256,'Packaged instruction bytes do not match promptIdentity.bodySha256.');const exportedManifest=stage02Package.manifest;assert(exportedManifest.promptIdentity.bodySha256===pr.bodySha256&&(exportedManifest.instruction.bodySha256||exportedManifest.instruction.sha256)===pr.bodySha256,'Packaged manifest does not identify exact instruction bytes.');assert(await evalValue(cdp,`['export-prompt-file','export-prompt-manifest','export-prompt-context','export-stage-files'].every(id=>!document.getElementById(id))`),'Superseded export controls remain beside the consolidated package action.');
  if(process.argv.includes('--closed-connection-package-only')){assert(stage02Package.handoffDecisions.some(row=>row.syntheticHumanDecision&&row.actualExternalTransfer===false),'The closed-connection preflight did not use the rendered synthetic handoff authorization.');console.log(JSON.stringify({closedConnectionPackagePreflight:true,stage:exportedManifest.stage,operation:exportedManifest.operation,packageBytes:stage02Package.bytes.length,syntheticDecisions:stage02Package.handoffDecisions.length,savedPromptId:pr.instructionId}));cdp.close();return;}

  finishScenario("closed-connection-stage-package-save",{executions:1});
  console.log('extra:proposal-reload');
  const envelope={schema:'closed-loop-stage-response/3',contractProfileId:retained.job.CONTRACT_PROFILE_ID,jobId:currentConfirmationProject.jobId,stage:2,operation:pr.operation||'COMPLETE',promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256||pr.sha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{sources:[recordProposal(await evalValue(cdp,`closedLoopWorkflowSchema`),'sources',{tempKey:'source-extra',overrides:{TITLE:'Controlled returned-file source fixture',ISSUING_ORGANIZATION_OR_AUTHOR:'Synthetic CI authority',SOURCE_TYPE:'PUBLIC_WEBSITE',URL_REFERENCE:'https://example.invalid/controlled-source',RELEVANCE:'Controlled source record used only to exercise returned-file recovery.'}})]},evidence:[{temporaryKey:'evidence-extra',kind:'WORKFLOW_EVIDENCE',description:'Controlled extra browser verification evidence',location:'browser fixture',content:'source inspected'}],unresolved:[],warnings:[],attachments:[]};
  const returnedContent='Independent source inspection bytes.\n',returnedSha=createHash('sha256').update(returnedContent).digest('hex');
  const returnedSlot=exportedManifest.attachmentSlots.find(item=>item.role==='SUPPORTING_EVIDENCE');assert(returnedSlot,'The saved source instruction did not issue its supporting-evidence slot.');envelope.attachments=[{attachmentSlotId:returnedSlot.attachmentSlotId,role:returnedSlot.role,temporaryKey:'returned-source-proof',filename:'source-proof.txt',mediaType:'text/plain',byteSize:Buffer.byteLength(returnedContent),sha256:returnedSha,required:true}];envelope.evidence[0].temporaryKey='evidence-1';envelope.evidence[0].attachmentRef={tempKey:'returned-source-proof'};
  await selectResponseFile(cdp,JSON.stringify(envelope));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('[data-returned-slot]'))`);
  const originalRaw=(await activeProject(cdp)).projectData.rawResponses.at(-1),slotId=await evalValue(cdp,`document.querySelector('[data-returned-slot]').dataset.returnedSlot`);
  await click(cdp,'#validate-returned-files');await openValidationDetails(cdp,'MISSING_REQUIRED_ATTACHMENT');await assertRecoverableReturnedFiles(cdp,currentConfirmationProject.jobId,pr.operationReservationId,'MISSING_REQUIRED_ATTACHMENT');
  await selectReturnedSlot(cdp,slotId,returnedContent.replace('Independent','Unsupported'));
  await click(cdp,'#validate-returned-files');await openValidationDetails(cdp,'ATTACHMENT_SHA256_MISMATCH');await assertRecoverableReturnedFiles(cdp,currentConfirmationProject.jobId,pr.operationReservationId,'ATTACHMENT_SHA256_MISMATCH');
  assert((await activeProject(cdp)).projectData.artifacts.length===0,'Invalid returned bytes were prematurely promoted to canonical artifacts.');
  await selectReturnedSlot(cdp,slotId,returnedContent);
  // A stored attachment advances revision without ending its prompt attempt.
  // Exercise the actual manifest button before validation, then advance durable
  // state independently to reproduce the user's expected-R/found-R+1 conflict.
  const beforeManifestRevision=(await activeProject(cdp)).revision;
  const openAttemptPackage=await exportStagePackage(cdp);
  const openAttemptManifest=openAttemptPackage.manifest;
  assert(openAttemptManifest.promptIdentity.instructionId===pr.instructionId,'Manifest export replaced the open returned-file attempt.');
  assert((await activeProject(cdp)).revision===beforeManifestRevision,'Open-attempt manifest export advanced canonical revision.');
  const beforeViewNavigationRevision=(await activeProject(cdp)).revision;
  await click(cdp,'[data-view="Project"]');await waitExpr(cdp,`Boolean(document.querySelector('#project-management'))`);
  await click(cdp,'[data-view="Workflow"]');await waitExpr(cdp,`Boolean(document.querySelector('[data-returned-slot]'))`);
  assert((await activeProject(cdp)).revision===beforeViewNavigationRevision,'Ordinary view persistence advanced the canonical project revision and staled an open response.');
  await click(cdp,'#validate-returned-files');await waitExpr(cdp,`Boolean(document.querySelector('#proposal-heading'))`);
  assert((await activeProject(cdp)).revision===beforeViewNavigationRevision,'Returned-file validation changed the canonical revision before operator acceptance.');
  console.log(JSON.stringify({returnedFileViewPersistence:true,openAttemptManifestExported:true,retainedResponseBytes:true}));
  const repairedRaw=(await activeProject(cdp)).projectData.rawResponses.at(-1);assert(originalRaw.rawResponseId===repairedRaw.rawResponseId&&originalRaw.sha256===repairedRaw.sha256,'Attachment recovery required recapturing or modifying the original response.');retained=await activeProject(cdp);const sourceCountBeforeAccept=retained.projectData.sources.length;assert(!retained.projectData.sources.some(row=>row.TITLE==='Controlled returned-file source fixture'&&!row.invalidatedBy),'Pending proposal mutated canonical state.');const pendingRaw=retained.projectData.rawResponses.at(-1);assert(pendingRaw.transport?.authority==='AUTHORITATIVE_RESPONSE_FILE'&&pendingRaw.responseFileStagingId,'Pending proposal is not bound to authoritative staged response-file bytes.');const pendingRevision=retained.revision;
  await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);await openStage(cdp,2);await waitExpr(cdp,`Boolean(document.querySelector('#proposal-heading'))`);retained=await activeProject(cdp);assert(Number(retained.revision)===Number(pendingRevision),'Reload changed the project revision and staled the pending proposal.');assert(retained.projectData.sources.length===sourceCountBeforeAccept&&retained.projectData.responseProposals.some(x=>x.status==='PENDING_OPERATOR_REVIEW'),'Pending proposal did not survive reload exactly.');assert(sourceCountBeforeAccept===0,'This path must exercise the first source acceptance.');await click(cdp,'#accept-proposal');await waitExpr(cdp,`!document.querySelector('#proposal-heading')||Boolean(document.querySelector('#replacement-confirmation'))`);assert(!await evalValue(cdp,`Boolean(document.querySelector('#replacement-confirmation'))`),'First source acceptance added an unnecessary replacement confirmation.');await waitExpr(cdp,`globalThis.closedLoopProjectStore.readAll().then(all=>all.some(p=>p.job?.JOB_ID===${JSON.stringify(currentConfirmationProject.jobId)}&&(p.projectData?.sources||[]).some(row=>row.TITLE==='Controlled returned-file source fixture'&&!row.invalidatedBy)))`,12000);retained=await activeProject(cdp);assert(retained.projectData.sources.length===sourceCountBeforeAccept+1,'Reloaded proposal could not be committed.');const acceptedReservation=retained.projectData.operationReservations.find(x=>(x.OPERATION_RESERVATION_ID||x.id)===pr.operationReservationId);assert((acceptedReservation?.STATUS||acceptedReservation?.status)==='ACCEPTED','Accepted returned-file proposal did not terminally accept its exact operation reservation.');

  finishScenario("proposal-reload",{executions:1});
  console.log('extra:real-replacement-confirmation');
  await openStage(cdp,2);
  await evalValue(cdp,`(async()=>{const picker=document.querySelector('#operation-picker');if(picker){picker.value=${JSON.stringify(pr.operation)};await picker.onchange({target:picker});}return true;})()`);
  const replacementPackage=await exportStagePackage(cdp),replacementManifest=replacementPackage.manifest,replacementEnvelope=structuredClone(envelope);
  Object.assign(replacementEnvelope,{operation:replacementManifest.operation,promptIdentity:replacementManifest.promptIdentity,packageId:replacementManifest.packageId,operationReservationId:replacementManifest.operationReservationId,challengeNonce:replacementManifest.challengeNonce,scope:replacementManifest.scope});
  assert(replacementManifest.promptIdentity.instructionId!==pr.instructionId,'Re-execution must issue a new instruction for the accepted stage.');
  replacementEnvelope.records.sources[0].fields.TITLE='Corrected returned-file source fixture';
  const replacementSlot=replacementManifest.attachmentSlots.find(slot=>slot.role==='SUPPORTING_EVIDENCE');assert(replacementSlot,'Replacement handoff must issue its own file slot.');replacementEnvelope.attachments[0].attachmentSlotId=replacementSlot.attachmentSlotId;
  // The second copy of a returned file arrives as a device does on a name clash:
  // a duplicate-name suffix, and a browser-reported type without the declared
  // parameter. Slot, size and digest establish the member; both names are kept.
  replacementEnvelope.attachments[0].mediaType='text/plain; charset=UTF-8';
  const beforeReplacement=(await activeProject(cdp)).projectData.sources.filter(row=>!row.invalidatedBy&&row.active!==false);
  await selectResponseFile(cdp,JSON.stringify(replacementEnvelope));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('[data-returned-slot]'))`);
  await selectReturnedSlot(cdp,replacementSlot.attachmentSlotId,returnedContent,'source-proof 2.txt');await waitForIdle(cdp);
  const transportLabelExpression=`document.querySelector('[data-returned-slot=${JSON.stringify(replacementSlot.attachmentSlotId)}]')?.closest('label')?.innerText||''`;
  await waitExpr(cdp,`(${transportLabelExpression}).includes('Selected: ')`);const transportLabel=await evalValue(cdp,transportLabelExpression);
  await click(cdp,'#validate-returned-files');
  await waitExpr(cdp,`closedLoopProjectStore.readProject(${JSON.stringify(currentConfirmationProject.jobId)}).then(project=>{const raw=project.projectData.rawResponses.at(-1);return raw.status!=='PRESERVED'||Boolean(raw.validationId);})`);
  const transportClaim=await evalValue(cdp,`(async()=>{const project=await closedLoopProjectStore.readProject(${JSON.stringify(currentConfirmationProject.jobId)}),raw=project.projectData.rawResponses.at(-1),file=(raw.files||[])[0]||{},validation=project.projectData.responseValidations.find(row=>row.validationId===raw.validationId),stored=file.artifactId?await closedLoopProjectStore.getArtifact(file.artifactId):null;return {codes:(validation?.issues||[]).filter(issue=>String(issue.severity||'ERROR').toUpperCase()!=='WARNING').map(issue=>issue.code),artifactId:file.artifactId,name:file.name,rawFilename:file.rawFilename,browserType:file.type,storedName:stored?.filename,storedRawFilename:stored?.lineage?.rawFilename};})()`);
  assert(transportClaim.codes.length===0&&transportClaim.name==='source-proof.txt'&&transportClaim.rawFilename==='source-proof 2.txt'&&transportClaim.browserType==='text/plain'&&transportClaim.storedName==='source-proof.txt'&&transportClaim.storedRawFilename==='source-proof 2.txt'&&transportLabel.includes('Selected: source-proof.txt (device name source-proof 2.txt)'),'RETURNED_TRANSPORT_CLAIM_BROWSER_ORACLE: a device-suffixed returned file with the declared slot, size and digest was not accepted under its declared name: '+JSON.stringify({...transportClaim,transportLabel}));
  await waitExpr(cdp,`Boolean(document.querySelector('#proposal-heading'))`);
  await click(cdp,'#accept-proposal');await waitExpr(cdp,`Boolean(document.querySelector('#replacement-confirmation'))`);
  const replacementText=await evalValue(cdp,`document.querySelector('#replacement-confirmation')?.innerText||''`);assert(replacementText.includes('previous project version remains available to restore in History'),'Replacement confirmation did not preserve the recoverability contract.');
  await click(cdp,'#keep-current-progress');await waitExpr(cdp,`!document.querySelector('#replacement-confirmation')`);
  assert(JSON.stringify((await activeProject(cdp)).projectData.sources.filter(row=>!row.invalidatedBy&&row.active!==false))===JSON.stringify(beforeReplacement),'Cancellation changed accepted sources.');
  await click(cdp,'#accept-proposal');await waitExpr(cdp,`Boolean(document.querySelector('#replacement-confirmation'))`);await click(cdp,'#accept-replacement');
  await waitExpr(cdp,`(async()=>{const project=await closedLoopProjectStore.readProject(await closedLoopProjectStore.metaGet('selectedProject'));return project.projectData.sources.some(row=>(row.TITLE||row.fields?.TITLE)==='Corrected returned-file source fixture'&&!row.invalidatedBy&&row.active!==false);})()`,12000);
  const promotedReturned=await evalValue(cdp,`(async()=>{const project=await closedLoopProjectStore.readProject(${JSON.stringify(currentConfirmationProject.jobId)}),row=project.projectData.artifacts.find(item=>closedLoopWorkflowEngine.recordId(item,'artifacts')===${JSON.stringify(transportClaim.artifactId)});return row?{filename:closedLoopWorkflowEngine.recordValue(row,'FILENAME'),role:closedLoopWorkflowEngine.recordValue(row,'ROLE'),active:row.active!==false&&!row.invalidatedBy}:null;})()`);
  assert(promotedReturned?.filename==='source-proof.txt'&&promotedReturned.role==='RETURNED_ATTACHMENT'&&promotedReturned.active,'RETURNED_TRANSPORT_CLAIM_BROWSER_ORACLE: the accepted returned artifact did not keep its declared canonical name: '+JSON.stringify(promotedReturned));
  console.log(JSON.stringify({initialAcceptanceWithoutReplacement:true,realReplacementConfirmed:true,cancellationPreservedAcceptedSources:true,deviceSuffixedReturnedFile:transportClaim}));

  finishScenario("real-replacement-confirmation",{executions:1});
  console.log('extra:package-round-trip');
  const beforeNewIds=(await projects(cdp)).map(p=>p.job.JOB_ID);await click(cdp,'#new-project');await waitExpr(cdp,`(async()=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId;return Boolean(id&&!${JSON.stringify(beforeNewIds)}.includes(id)&&document.body.innerText.includes('Save User Job Input')&&(await closedLoopProjectStore.readProject(id)));})()`,20000);const newest=await activeProject(cdp);assert(!beforeNewIds.includes(newest.job.JOB_ID)&&(newest.projectData.sources||[]).length===0&&newest.job.CURRENT_STAGE==='STAGE 01','New job was not persisted with a unique identity and reset cleanly at Stage 01.');
  await evalValue(cdp,`(()=>{window.__exportBlob=null;window.__exportDownload='';URL.createObjectURL=b=>{window.__exportBlob=b;return 'blob:closed-loop-verify';};URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){window.__exportDownload=this.download;};return true})()`);await click(cdp,'#export-project');await waitExpr(cdp,`Boolean(window.__exportBlob)`,12000);const exportedSize=await evalValue(cdp,`window.__exportBlob.size`);assert(exportedSize>0,'Complete compressed project export was not generated.');
  const beforeImport=await activeProject(cdp);
  const exportedProject=await evalValue(cdp,`(async()=>JSON.parse(await new Response(window.__exportBlob.stream().pipeThrough(new DecompressionStream('gzip'))).text()).project)()`);
  await evalValue(cdp,`(async()=>{const input=document.querySelector('#import-file'),dt=new DataTransfer(),bytes=await window.__exportBlob.arrayBuffer();dt.items.add(new File([bytes],'roundtrip.closed-loop.json.gz',{type:'application/gzip'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await waitForIdle(cdp);
  await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent.includes('project package imported and reloaded')`);
  let all=await projects(cdp);const imported=all.find(p=>p.job?.JOB_ID===newest.job.JOB_ID);
  const importData=p=>JSON.stringify([p.job,p.stages,p.projectData]);
  const assertRoundTrip=observed=>assert(observed&&observed.revision>beforeImport.revision&&importData(observed)===importData(exportedProject),'PACKAGE_IMPORT_RESULT_ORACLE: Import must commit the exported canonical data in a new revision.');
  assertRoundTrip(imported);
  let noImportRejected=false;try{assertRoundTrip(beforeImport);}catch(error){noImportRejected=error.message.startsWith('PACKAGE_IMPORT_RESULT_ORACLE:');}
  assert(noImportRejected,'PACKAGE_IMPORT_ORACLE_FAULT: The pre-import project passed as an imported result.');
  assert(all.filter(p=>p.job?.JOB_ID==='JOB-20260823144121').length===1,'Successful import duplicated retained project.');
  // Export opened Project actions; close its popover through the operator
  // control before navigating to a tab that the open menu can cover.
  if(await evalValue(cdp,`Boolean(document.querySelector('.project-action-menu')?.open)`))await click(cdp,'#project-actions-toggle');

  finishScenario("package-round-trip",{executions:1});
  console.log('extra:artifact-logical-paths');
  await openStage(cdp,1);
  const pathSelection=await evalValue(cdp,`(()=>{const input=document.querySelector('#stage-directory');if(!input)return {ok:false,reason:'missing directory input'};const dt=new DataTransfer();for(const [relative,content] of [['package/frontend/index.ts','front-tree'],['package/backend/index.ts','back-tree']]){const file=new File([content],'index.ts',{type:'text/plain'});Object.defineProperty(file,'webkitRelativePath',{value:relative,configurable:true});dt.items.add(file);}input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return {ok:true,paths:Array.from(input.files).map(f=>f.webkitRelativePath)};})()`);
  assert(pathSelection?.ok,'Structured-package folder input is unavailable.');
  await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId,p=all.find(x=>x.job?.JOB_ID===id),names=(p?.projectData?.artifacts||[]).map(a=>a.fields?.FILENAME||a.FILENAME);return names.includes('frontend/index.ts')&&names.includes('backend/index.ts');})`,12000);
  const treeProject=await activeProject(cdp),treeNames=(treeProject.projectData.artifacts||[]).map(a=>a.fields?.FILENAME||a.FILENAME).filter(Boolean);
  assert(treeNames.includes('frontend/index.ts')&&treeNames.includes('backend/index.ts'),'Structured package collapsed same-basename files and lost directory identity.');
  // Section 39.17 "View file": verified bytes shown as text, at most 64 KiB at a whole character, with the exact
  // shown interval; nothing executes, nothing is fetched, nothing is written; missing or damaged bytes show Unavailable.
  console.log('extra:file-preview');
  {
    const prefix=Buffer.from(('a'.repeat(99)+'\n').repeat(655)+'a'.repeat(34)),longBytes=Buffer.concat([prefix,Buffer.from('€'),Buffer.from('b'.repeat(70000-prefix.length-3))]);
    assert(longBytes.length===70000&&longBytes[65535]>=0x80&&longBytes[65535]<0xC0,'FILE_PREVIEW_FIXTURE_ORACLE: byte 65,536 must fall inside a three-byte character.');
    let shownBytes=65536;for(;shownBytes>0;shownBytes--){try{new TextDecoder('utf-8',{fatal:true}).decode(longBytes.subarray(0,shownBytes));break;}catch{}}
    const svgSource='<svg xmlns="http://www.w3.org/2000/svg"><script>globalThis.__previewExecuted=true</script><image href="https://example.invalid/x.png"/></svg>\n';
    // A kind outside the list whose bytes are valid UTF-8 text (only the kind rule keeps it from being shown); a listed
    // extension with a generic media type; a listed media type with an extension that is not listed.
    const binText='preview-binary-kind marker: valid UTF-8 text of a kind outside the list\n',mdText='# Notes\npreview-markdown marker\n',csvText='name,value\npreview,csv-marker\n';
    const previewFiles=[['preview-long.txt','text/plain',[...longBytes]],['preview-picture.svg','image/svg+xml',[...Buffer.from(svgSource)]],['preview-invalid.txt','text/plain',[0x61,0xff,0x62]],['preview-data.bin','application/x-closed-loop-test',[...Buffer.from(binText)]],['preview-notes.md','application/octet-stream',[...Buffer.from(mdText)]],['preview-table.data','text/csv',[...Buffer.from(csvText)]]];
    const UNAVAILABLE='Unavailable. The saved copy of this file is missing or does not match its record. Use Verify stored files in the Project view, or restore a saved version from History.',UNSUPPORTED='This kind of file cannot be shown here. Use Save a copy.',MALFORMED='This file is not plain UTF-8 text, so it is not shown here. Nothing was changed.';
    const storeFiles=async files=>{
      await waitForIdle(cdp);await waitExpr(cdp,`Boolean(document.querySelector('#stage-files')&&!document.querySelector('#stage-files').disabled)`);
      await evalValue(cdp,`(()=>{const input=document.querySelector('#stage-files');if(!input||input.disabled)throw new Error('FILE_PREVIEW_ORACLE: the Stage 01 file control is unavailable.');const dt=new DataTransfer();for(const [name,type,bytes] of ${JSON.stringify(files)})dt.items.add(new File([new Uint8Array(bytes)],name,{type}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
      await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId,p=all.find(x=>x.job?.JOB_ID===id),names=(p?.projectData?.artifacts||[]).map(a=>a.fields?.FILENAME||a.FILENAME);return ${JSON.stringify(files.map(([name])=>name))}.every(name=>names.includes(name));})`,30000);await waitForIdle(cdp);
    };
    const downloadableCount=()=>evalValue(cdp,`(async()=>{const e=closedLoopWorkflowEngine,p=await closedLoopProjectStore.readProject(document.querySelector('#current-project-summary')?.dataset?.projectId);return (p.projectData.artifacts||[]).filter(r=>e.isActiveRecord(r)&&String(e.recordValue(r,'AVAILABILITY')||'').toUpperCase()==='BYTES_PERSISTED_AND_VERIFIED').length;})()`);
    const filesPath=`(()=>{const button=document.querySelector('#screen [data-preview-artifact]');return !button?'none':button.closest('details[data-detail-id]')?'paged':'inline';})()`;
    await storeFiles(previewFiles);
    const previewProject=await activeProject(cdp),artifactRow=name=>previewProject.projectData.artifacts.find(a=>(a.fields?.FILENAME||a.FILENAME)===name),previewIds=Object.fromEntries(previewFiles.map(([name])=>{const row=artifactRow(name);return [name,row.fields?.ARTIFACT_ID||row.ARTIFACT_ID||row.id];}));
    // The expected status is a literal for this fixture; the fixture's state is asserted on its own, so the expectation
    // cannot follow a wrong rule: the stage recorded on the file's canonical record is not complete.
    const longStage=Number(artifactRow('preview-long.txt').stage),previewStatus='Provisional: not yet accepted';
    assert(longStage>=1&&previewProject.stages[longStage]&&previewProject.stages[longStage].status!=='COMPLETE','FILE_PREVIEW_STATUS_FIXTURE_ORACLE: '+JSON.stringify({stage:longStage,status:previewProject.stages[longStage]?.status}));
    const mediaTypes=await evalValue(cdp,`(async()=>{const out={};for(const [name,id] of Object.entries(${JSON.stringify(previewIds)}))out[name]=(await closedLoopProjectStore.getArtifact(id))?.mediaType??null;return out;})()`);
    assert(previewFiles.every(([name,type])=>mediaTypes[name]===type),'FILE_PREVIEW_FIXTURE_ORACLE: stored media types '+JSON.stringify(mediaTypes));
    const inlineDownloadable=await downloadableCount();
    await click(cdp,'[data-view="Files"]');
    const firstPath=await evalValue(cdp,filesPath);
    assert(inlineDownloadable<=20&&firstPath==='inline','FILE_PREVIEW_FIXTURE_ORACLE: the first cases use the inline rows (wired in wire()): '+JSON.stringify({inlineDownloadable,firstPath}));
    const sel=name=>`[data-preview-artifact="${previewIds[name]}"]`;
    const previewButton=async name=>{const selector=sel(name);for(let page=0;page<50&&!(await evalValue(cdp,`Boolean(document.querySelector(${JSON.stringify(selector)}))`));page++){const moved=await evalValue(cdp,`(()=>{const next=[...document.querySelectorAll('[data-detail-offset]')].find(b=>b.textContent==='Next'&&!b.disabled);if(!next)return false;next.click();return true;})()`);assert(moved,'FILE_PREVIEW_ORACLE: no View file control for '+name);await waitForIdle(cdp);}return selector;};
    const panelState=name=>evalValue(cdp,`(()=>{const panels=[...document.querySelectorAll('[data-file-preview]')],panel=panels.find(p=>p.dataset.filePreview===${JSON.stringify(previewIds[name])}),failure=document.querySelector('#operation-error');return {panels:panels.length,panelIds:panels.map(p=>p.dataset.filePreview),heading:panel?.querySelector('h3')?.textContent??null,text:panel?panel.textContent:null,pre:panel?.querySelector('pre')?.textContent??null,paragraphs:panel?[...panel.querySelectorAll(':scope > p')].map(p=>p.textContent):[],details:panel?[...panel.querySelectorAll('details p')].map(p=>p.textContent):[],detailsOpen:Boolean(panel?.querySelector('details')?.open),afterRow:Boolean(panel?.previousElementSibling?.querySelector('[data-preview-artifact]')),active:document.activeElement===panel?.querySelector('h3'),inView:(()=>{const rect=panel?.querySelector('h3')?.getBoundingClientRect();return Boolean(rect&&rect.top>=0&&rect.bottom<=innerHeight);})(),scrollY:Math.round(scrollY),live:document.querySelector('#app-live-status')?.textContent??null,failure:failure&&!failure.hidden?failure.textContent.slice(0,600):null};})()`);
    const activeElements=`document.querySelectorAll('script,img,svg,image,iframe,object,embed,link[rel=prefetch]').length`;
    // No write: the project, the browser History entry and the History kept in the store (versions, views, generation,
    // current view and every History key), read from the store. The strict reading (each open, Close and replacement)
    // keeps the scroll positions; the reading across all cases leaves them out, because the operator's own scrolling
    // between the cases (the click helper reveals each control) updates them, as it does on every screen.
    const noWriteState=(strict=false)=>evalValue(cdp,`(async()=>{const id=document.querySelector('#current-project-summary')?.dataset?.projectId,project=await closedLoopProjectStore.readProject(id),list=await closedLoopProjectStore.historyList(id),db=await closedLoopProjectStore.openDatabase(),keys=await new Promise((resolve,reject)=>{const read=db.transaction('meta','readonly').objectStore('meta').getAllKeys();read.onsuccess=()=>resolve(read.result.map(String));read.onerror=()=>reject(read.error);}),own=keys.filter(key=>key==='recovery:'+id||key.startsWith('recovery:'+id+':')).sort(),plain=value=>JSON.stringify(value,(key,item)=>!${strict}&&(key==='scrollX'||key==='scrollY')?undefined:item);return {revision:project.revision,projectSha256:project.projectSha256,historyState:plain(history.state),historyLength:history.length,historyVersions:(list.entries||[]).length,historyViews:(list.entries||[]).filter(entry=>entry.view).length+(list.activeViewOverride?1:0),historyKeys:own.join(' '),historyStore:plain({...list,limits:undefined})};})()`);
    // Settled: the action has ended, at least one second has passed and no scroll-save timer of the app is pending (the
    // app's 180 ms timers are tracked through setTimeout and clearTimeout from the first reading on).
    const trackScrollTimers=`(()=>{if(globalThis.__previewTimerSaved)return true;const set=globalThis.setTimeout,clear=globalThis.clearTimeout,pending=new Set();globalThis.__previewTimerSaved={set,clear};globalThis.__previewScrollTimers=pending;globalThis.setTimeout=function(fn,delay,...rest){if(Number(delay)!==180)return set.call(this,fn,delay,...rest);const id=set.call(this,function(...args){pending.delete(id);return typeof fn==='function'?fn.apply(this,args):undefined;},delay,...rest);pending.add(id);return id;};globalThis.clearTimeout=function(id){pending.delete(id);return clear.call(this,id);};return true;})()`;
    const settledNoWriteState=async(strict=false)=>{await evalValue(cdp,trackScrollTimers);await waitForIdle(cdp);await sleep(1000);await waitExpr(cdp,`!globalThis.__previewScrollTimers?.size`,20000);await sleep(300);await waitExpr(cdp,`!globalThis.__previewScrollTimers?.size`,20000);await waitForIdle(cdp);return noWriteState(strict);};
    const changedState=(from,to,keys=Object.keys(from))=>Object.fromEntries(keys.filter(key=>from[key]!==to[key]).map(key=>[key,{before:String(from[key]).slice(0,400),after:String(to[key]).slice(0,400)}]));
    // A preview runs under the operator-action lock; each open waits for it to end. Each open starts from a settled page:
    // an open preview closed and the row in view, because the app keeps every change of the scroll position as the
    // current view (scroll preservation, as on every screen), so that happens before the first reading. It then compares
    // the whole no-write state before and after the click on the real View file button, strictly (scroll positions
    // included). The row sits at the centre of the viewport, or at its bottom (block 'end'), where the panel lands below
    // the fold. A prepare step (damaging a stored file) runs after the page has settled and before the first reading.
    const openPreview=async(name,{block='center',prepare=null}={})=>{
      const selector=JSON.stringify(await previewButton(name));
      if(await evalValue(cdp,`document.querySelectorAll('[data-file-preview-close]').length>0`)){await evalValue(cdp,`(()=>{for(const button of document.querySelectorAll('[data-file-preview-close]'))button.click();return true;})()`);await waitForIdle(cdp);}
      await evalValue(cdp,`(()=>{document.querySelector(${selector}).closest('.project-archive-row').scrollIntoView({block:${JSON.stringify(block)},behavior:'instant'});return true;})()`);
      await settledNoWriteState();
      const prepared=prepare?await prepare():null;
      const ahead=await settledNoWriteState(true),placement=await evalValue(cdp,`(()=>{const row=document.querySelector(${selector}).closest('.project-archive-row').getBoundingClientRect();return {rowBottom:Math.round(row.bottom),viewport:innerHeight,scrollY:Math.round(scrollY)};})()`);
      await evalValue(cdp,`(()=>{document.querySelector(${selector}).click();return true;})()`);
      const after=await settledNoWriteState(true),changed=changedState(ahead,after),state=await panelState(name);
      assert(Object.keys(changed).length===0,'FILE_PREVIEW_NO_WRITE_ORACLE: opening '+name+' ('+block+') '+JSON.stringify({changed,panels:state.panelIds,active:state.active,inView:state.inView,live:state.live,failure:state.failure}));
      return {...state,placement,prepared};
    };
    // The row at the bottom of the viewport and the page moved to bring the panel's heading into view.
    const atBottom=state=>state.placement.rowBottom>=state.placement.viewport-2&&state.placement.rowBottom<=state.placement.viewport+1&&state.scrollY>state.placement.scrollY;
    await cdp.send('Network.enable');const requestsFrom=cdp.events.length,requests=()=>cdp.events.slice(requestsFrom).filter(m=>m.method==='Network.requestWillBeSent').map(m=>m.params?.request?.url);
    const before=await settledNoWriteState(),activeBefore=await evalValue(cdp,activeElements);
    // Across all the cases, the parts the operator's scrolling cannot change: the project, the browser History entry
    // and length, the saved versions and every History key of the project.
    const assertNoWrite=async label=>{const changed=changedState(before,await settledNoWriteState(),['revision','projectSha256','historyState','historyLength','historyVersions','historyKeys']);assert(Object.keys(changed).length===0,'FILE_PREVIEW_NO_WRITE_ORACLE: '+label+' '+JSON.stringify(changed));assert(requests().length===0,'FILE_PREVIEW_NO_NETWORK_ORACLE: '+JSON.stringify(requests()));};
    await evalValue(cdp,`(()=>{globalThis.__previewDownloadNames=[];globalThis.__previewSavedTransfer={create:URL.createObjectURL,revoke:URL.revokeObjectURL,click:HTMLAnchorElement.prototype.click};URL.createObjectURL=()=>'blob:closed-loop-preview-test';URL.revokeObjectURL=()=>{};HTMLAnchorElement.prototype.click=function(){globalThis.__previewDownloadNames.push(this.download);};return true;})()`);
    let pagedDownloadable=0;
    try{
      const long=await openPreview('preview-long.txt');
      assert(long.panels===1&&long.heading==='preview-long.txt'&&long.afterRow,'FILE_PREVIEW_ORACLE: the preview panel must open under its row. '+JSON.stringify({...long,text:undefined,pre:undefined}));
      assert(long.paragraphs.includes(`Showing bytes 1–${shownBytes} of 70000`),'FILE_PREVIEW_INTERVAL_ORACLE: '+JSON.stringify(long.paragraphs));
      assert(long.pre===longBytes.subarray(0,shownBytes).toString('utf8')&&!long.pre.includes('�')&&long.pre.endsWith('a'),'FILE_PREVIEW_BOUNDARY_ORACLE: the shown text must be the exact bytes up to the last whole character.');
      assert(long.paragraphs[0]===previewStatus&&!/Released|Delivered/.test(long.text),'FILE_PREVIEW_STATUS_ORACLE: '+JSON.stringify(long.paragraphs));
      assert(!long.detailsOpen&&long.details.includes('Artifact id: '+previewIds['preview-long.txt'])&&long.details.includes('Verified SHA-256: '+createHash('sha256').update(longBytes).digest('hex'))&&long.details.includes('Byte length: 70000')&&long.details.includes('Shown bytes: 1–'+shownBytes)&&long.details.includes('Renderer: closed-loop-text-preview/1')&&long.details.includes('Project revision: '+before.revision),'FILE_PREVIEW_IDENTITY_ORACLE: '+JSON.stringify(long.details));
      assert(long.active,'FILE_PREVIEW_FOCUS_ORACLE: focus must move to the preview heading.');
      assert(long.live==='File shown: preview-long.txt'&&long.failure===null,'FILE_PREVIEW_ANNOUNCEMENT_ORACLE: '+JSON.stringify({live:long.live,failure:long.failure}));
      // Close removes the panel and returns focus to the View file button that opened it.
      await click(cdp,'[data-file-preview-close]');
      const closed=await evalValue(cdp,`({panels:document.querySelectorAll('[data-file-preview]').length,focus:document.activeElement?.dataset?.previewArtifact??document.activeElement?.tagName??null})`);
      assert(closed.panels===0&&closed.focus===previewIds['preview-long.txt'],'FILE_PREVIEW_CLOSE_ORACLE: '+JSON.stringify(closed));
      const svg=await openPreview('preview-picture.svg');
      assert(svg.panels===1&&svg.pre===svgSource&&svg.paragraphs.includes(`Showing the whole file (${Buffer.byteLength(svgSource)} bytes)`),'FILE_PREVIEW_SVG_SOURCE_ORACLE: '+JSON.stringify(svg.paragraphs));
      assert(await evalValue(cdp,activeElements)===activeBefore&&!(await evalValue(cdp,`Boolean(globalThis.__previewExecuted)`)),'FILE_PREVIEW_NO_EXECUTION_ORACLE: the SVG source created an element or ran.');
      const invalid=await openPreview('preview-invalid.txt');
      assert(invalid.panels===1&&invalid.pre===null&&invalid.paragraphs.includes(MALFORMED)&&!invalid.text.includes('�'),'FILE_PREVIEW_MALFORMED_ORACLE: '+JSON.stringify(invalid.paragraphs));
      const bin=await openPreview('preview-data.bin');
      assert(bin.panels===1&&bin.heading==='preview-data.bin'&&bin.pre===null&&JSON.stringify(bin.paragraphs.filter(text=>text!==previewStatus))===JSON.stringify([UNSUPPORTED])&&!bin.text.includes('preview-binary-kind marker'),'FILE_PREVIEW_UNSUPPORTED_ORACLE: '+JSON.stringify({paragraphs:bin.paragraphs,pre:bin.pre}));
      const md=await openPreview('preview-notes.md'),csv=await openPreview('preview-table.data');
      assert(md.pre===mdText&&csv.pre===csvText&&csv.panels===1,'FILE_PREVIEW_KIND_ORACLE: a listed extension with a generic media type and a listed media type with an unlisted extension are both shown: '+JSON.stringify({md:md.paragraphs,csv:csv.paragraphs}));
      // Two clicks in a row, on the same button and on two buttons: one opening at a time, one panel, the first file's.
      for(const [first,second] of [['preview-notes.md','preview-notes.md'],['preview-notes.md','preview-table.data']]){
        const ignored=await evalValue(cdp,`(()=>{const a=document.querySelector(${JSON.stringify(sel(first))}),b=document.querySelector(${JSON.stringify(sel(second))});if(!a||!b)throw new Error('FILE_PREVIEW_SINGLE_FLIGHT_ORACLE: control missing');a.click();b.click();return b.onclick()===a.onclick();})()`);
        await waitForIdle(cdp);const shown=await evalValue(cdp,`[...document.querySelectorAll('[data-file-preview]')].map(p=>p.dataset.filePreview)`);
        assert(ignored===true&&JSON.stringify(shown)===JSON.stringify([previewIds[first]]),'FILE_PREVIEW_SINGLE_FLIGHT_ORACLE: '+JSON.stringify({first,second,ignored,shown}));
      }
      // An operator action started while a preview opens is ignored, as a second action is: its control is disabled
      // and its operation never begins; the preview keeps its own focus and announcement.
      const download=`[data-download-artifact="${previewIds['preview-table.data']}"]`;
      const during=await evalValue(cdp,`(()=>{const view=document.querySelector(${JSON.stringify(sel('preview-notes.md'))}),save=document.querySelector(${JSON.stringify(download)});view.click();const disabled=save.disabled,busy=document.querySelector('#app')?.getAttribute('aria-busy')??null,ignored=save.onclick()===view.onclick();save.click();return {disabled,busy,ignored};})()`);
      await waitForIdle(cdp);
      const lockState=await panelState('preview-notes.md'),lockNames=await evalValue(cdp,`globalThis.__previewDownloadNames.slice()`);
      assert(during.disabled===true&&during.busy==='true'&&during.ignored===true&&lockNames.length===0&&lockState.panels===1&&lockState.pre===mdText&&lockState.active&&lockState.live==='File shown: preview-notes.md','FILE_PREVIEW_ACTION_LOCK_ORACLE: '+JSON.stringify({during,lockNames,panels:lockState.panelIds,active:lockState.active,live:lockState.live}));
      // An unexpected error after verification: the read of the file's first 64 KiB fails. One open reads that range
      // n times, the verification's hashing first and the preview's own read last; a counting open finds n, then the
      // n-th read fails. The usual failure display, no panel stays, and the next click works.
      const sliceFault=failAt=>evalValue(cdp,`(()=>{const size=${Buffer.byteLength(csvText)},original=Blob.prototype.slice;globalThis.__previewSliceCalls=0;globalThis.__previewOriginalSlice=original;Blob.prototype.slice=function(start,end){if(arguments.length===2&&this.size===size&&start===0&&end===65536&&++globalThis.__previewSliceCalls===${failAt})throw new Error('Synthetic preview read failure');return original.apply(this,arguments);};return true;})()`);
      const sliceRestore=()=>evalValue(cdp,`(()=>{Blob.prototype.slice=globalThis.__previewOriginalSlice;delete globalThis.__previewOriginalSlice;return globalThis.__previewSliceCalls;})()`);
      // These two opens read nothing else meanwhile (no no-write reading, which reads stored files too).
      const directOpen=async name=>{const selector=JSON.stringify(await previewButton(name));await evalValue(cdp,`(()=>{document.querySelector(${selector}).click();return true;})()`);await waitForIdle(cdp);return panelState(name);};
      let counted,readsPerOpen,failed,sliceCalls;
      await sliceFault(0);try{counted=await directOpen('preview-table.data');}finally{readsPerOpen=await sliceRestore();}
      assert(counted.panels===1&&counted.pre===csvText&&readsPerOpen>=2,'FILE_PREVIEW_FAILURE_ORACLE: counting open '+JSON.stringify({readsPerOpen,panels:counted.panelIds,failure:counted.failure}));
      await sliceFault(readsPerOpen);try{failed=await directOpen('preview-table.data');}finally{sliceCalls=await sliceRestore();}
      assert(sliceCalls===readsPerOpen&&failed.panels===0&&String(failed.failure).includes('Synthetic preview read failure'),'FILE_PREVIEW_FAILURE_ORACLE: '+JSON.stringify({readsPerOpen,sliceCalls,panels:failed.panelIds,failure:failed.failure,live:failed.live}));
      await click(cdp,'#operation-error button');
      const retried=await openPreview('preview-table.data');
      assert(retried.panels===1&&retried.pre===csvText&&retried.failure===null,'FILE_PREVIEW_FAILURE_ORACLE: the next click must open the file: '+JSON.stringify({panels:retried.panelIds,failure:retried.failure}));
      await assertNoWrite('after the previews');
      // Unavailable, three ways, each restored before anything else runs. (i) Damaged bytes: the stored body record's
      // blob is replaced by different bytes of the same length, its sha256 field kept, so the store's read succeeds and
      // only the preview's own re-hash can refuse. (ii) The artifact row's filename changed, its byte reference valid.
      // (iii) A broken row: the artifact row given its own blob, which the store's read itself refuses.
      const idbRow=`const db=await closedLoopProjectStore.openDatabase(),get=(store,key)=>new Promise((resolve,reject)=>{const read=db.transaction(store,'readonly').objectStore(store).get(key);read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);}),put=(store,row)=>new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);tx.objectStore(store).put(row);});`;
      const damages=[
        ['damaged bytes','preview-long.txt','aaaa',`const row=await get('artifacts',id),key='recovery:'+row.byteReference.jobId+':bytes:'+row.byteReference.sha256,body=await get('meta',key);if(!(body?.value?.blob instanceof Blob))throw new Error('FILE_PREVIEW_UNAVAILABLE_FIXTURE_ORACLE: no stored body record');globalThis.__previewSaved=['meta',body];await put('meta',{...body,value:{...body.value,blob:new Blob([new Uint8Array(body.value.blob.size).fill(122)],{type:body.value.blob.type})}});`],
        ['filename mismatch','preview-notes.md','preview-markdown marker',`const row=await get('artifacts',id);if(!row?.byteReference)throw new Error('FILE_PREVIEW_UNAVAILABLE_FIXTURE_ORACLE: no byte reference');globalThis.__previewSaved=['artifacts',row];await put('artifacts',{...row,filename:'preview-renamed.md'});`],
        ['broken row','preview-long.txt','aaaa',`const row=await get('artifacts',id);globalThis.__previewSaved=['artifacts',row];await put('artifacts',{...row,blob:new Blob([new Uint8Array(row.byteSize).fill(122)],{type:'text/plain'})});`]
      ],unavailable=[];
      // Each at two positions of its row: the centre of the viewport, and its bottom (block 'end'), where the heading
      // placement must move the page. The damage is made after the page has settled, so no scroll of the operator's
      // happens while the stored file is damaged (any such scroll is saved, and refused, as on the base).
      const restoreDamage=`(async()=>{${idbRow}const saved=globalThis.__previewSaved;if(saved){await put(saved[0],saved[1]);delete globalThis.__previewSaved;}return true;})()`;
      for(const [kind,name,marker,damage] of damages)for(const block of ['center','end']){
        const prepare=()=>evalValue(cdp,`(async()=>{${idbRow}const id=${JSON.stringify(previewIds[name])};${damage}try{const read=await closedLoopProjectStore.getArtifact(id);return {ok:true,size:read?.blob?.size??null,filename:read?.filename??null};}catch(error){return {ok:false,code:error?.code??null};}})()`);
        let state;
        try{state=await openPreview(name,{block,prepare});}
        finally{await evalValue(cdp,restoreDamage);}
        unavailable.push({kind,block,name,storeRead:state.prepared,bottom:block==='end'?atBottom(state):null,placement:state.placement,scrollY:state.scrollY,panels:state.panels,paragraphs:state.paragraphs,pre:state.pre,markerShown:Boolean(state.text?.includes(marker)),active:state.active,inView:state.inView,live:state.live,failure:state.failure});
      }
      const readOf=kind=>unavailable.filter(row=>row.kind===kind).map(row=>row.storeRead);
      assert(unavailable.length===6&&unavailable.every(row=>row.bottom!==false)&&readOf('damaged bytes').every(read=>read.ok&&read.size===70000)&&readOf('filename mismatch').every(read=>read.ok&&read.filename==='preview-renamed.md')&&readOf('broken row').every(read=>!read.ok),'FILE_PREVIEW_UNAVAILABLE_FIXTURE_ORACLE: '+JSON.stringify(unavailable.map(row=>[row.kind,row.block,row.storeRead,row.bottom,row.placement,row.scrollY])));
      const wrong=unavailable.filter(row=>!(row.panels===1&&JSON.stringify(row.paragraphs)===JSON.stringify([UNAVAILABLE])&&row.pre===null&&!row.markerShown&&row.failure===null&&row.active&&row.inView));
      assert(wrong.length===0,'FILE_PREVIEW_UNAVAILABLE_ORACLE: '+JSON.stringify(wrong.map(row=>({...row,pre:row.pre===null?null:row.pre.slice(0,40)}))));
      const unannounced=unavailable.filter(row=>row.live!=='File unavailable: '+row.name);
      assert(unannounced.length===0,'FILE_PREVIEW_ANNOUNCEMENT_ORACLE: '+JSON.stringify(unannounced.map(row=>[row.kind,row.block,row.live])));
      await assertNoWrite('after the unavailable previews');
      // Intact files, each kind of result, the row at the bottom of the viewport: the panel, its heading in view and
      // focused, the preview's own announcement, no failure display, and the strict no-write reading (History
      // generation and current view included) equal before and after.
      for(const name of ['preview-long.txt','preview-invalid.txt','preview-data.bin']){
        const state=await openPreview(name,{block:'end'});
        assert(atBottom(state)&&state.panels===1&&state.heading===name&&state.active&&state.inView&&state.live==='File shown: '+name&&state.failure===null,'FILE_PREVIEW_BOTTOM_ORACLE: '+JSON.stringify({name,placement:state.placement,scrollY:state.scrollY,panels:state.panelIds,active:state.active,inView:state.inView,live:state.live,failure:state.failure}));
      }
      // A scroll the operator makes after a preview has settled is saved, as on the base: the stored current view changes.
      {
        const ahead=await settledNoWriteState(true);
        await evalValue(cdp,`(()=>{scrollBy({top:-240,behavior:'instant'});return true;})()`);
        const changed=changedState(ahead,await settledNoWriteState(true));
        assert(changed.historyStore&&!changed.revision&&!changed.projectSha256,'FILE_PREVIEW_LATER_SCROLL_SAVED_ORACLE: '+JSON.stringify(Object.keys(changed)));
      }
      // Close, and a second preview replacing the first, while a stored file is damaged and the page sits at its end, so
      // that removing the long panel moves the page: no failure display, nothing written, the focus placed.
      const damageLong=`(async()=>{${idbRow}const id=${JSON.stringify(previewIds['preview-long.txt'])};${damages[0][3]}return true;})()`;
      const endings=[];
      for(const ending of ['close','replace']){
        const opened=await openPreview('preview-long.txt');
        assert(opened.panels===1&&opened.pre!==null,'FILE_PREVIEW_SHIFT_FIXTURE_ORACLE: '+JSON.stringify(opened.panelIds));
        await evalValue(cdp,`(()=>{scrollTo({top:document.scrollingElement.scrollHeight,behavior:'instant'});return true;})()`);
        await settledNoWriteState();
        let result;
        try{
          await evalValue(cdp,damageLong);
          const ahead=await settledNoWriteState(true),from=await evalValue(cdp,`Math.round(scrollY)`);
          await evalValue(cdp,ending==='close'?`(()=>{document.querySelector('[data-file-preview-close]').click();return true;})()`:`(()=>{document.querySelector(${JSON.stringify(sel('preview-notes.md'))}).click();return true;})()`);
          const after=await settledNoWriteState(true),changed=Object.keys(changedState(ahead,after));
          result={ending,from,changed,...(await evalValue(cdp,`(()=>{const panel=document.querySelector('[data-file-preview]'),heading=panel?.querySelector('h3'),rect=heading?.getBoundingClientRect(),failure=document.querySelector('#operation-error');return {panels:[...document.querySelectorAll('[data-file-preview]')].map(p=>p.dataset.filePreview),scrollY:Math.round(scrollY),focus:document.activeElement===heading&&heading?'heading':document.activeElement?.dataset?.previewArtifact??document.activeElement?.tagName??null,inView:Boolean(rect&&rect.top>=0&&rect.bottom<=innerHeight),live:document.querySelector('#app-live-status')?.textContent??null,failure:failure&&!failure.hidden?failure.textContent.slice(0,600):null};})()`))};
        }finally{await evalValue(cdp,restoreDamage);}
        endings.push(result);
      }
      const [closed2,replaced]=endings;
      assert(endings.every(row=>row.scrollY<row.from),'FILE_PREVIEW_SHIFT_FIXTURE_ORACLE: removing the panel must move the page: '+JSON.stringify(endings));
      assert(endings.every(row=>row.failure===null&&row.changed.length===0),'FILE_PREVIEW_CLOSE_REPLACE_ORACLE: '+JSON.stringify(endings));
      assert(closed2.panels.length===0&&closed2.focus===previewIds['preview-long.txt']&&closed2.live==='File shown: preview-long.txt','FILE_PREVIEW_CLOSE_ORACLE: '+JSON.stringify(closed2));
      assert(JSON.stringify(replaced.panels)===JSON.stringify([previewIds['preview-notes.md']])&&replaced.focus==='heading'&&replaced.inView&&replaced.live==='File shown: preview-notes.md','FILE_PREVIEW_REPLACE_ORACLE: '+JSON.stringify(replaced));
      await assertNoWrite('after the bottom, Close and replacement previews');
      // The row gone before the panel is inserted: nothing is inserted, nothing is announced as shown, nothing fails.
      await evalValue(cdp,`(()=>{const button=document.querySelector(${JSON.stringify(sel('preview-table.data'))});document.querySelector('#app-live-status').textContent='';button.click();button.closest('.project-archive-row').remove();return true;})()`);
      await waitForIdle(cdp);
      const gone=await evalValue(cdp,`({panels:document.querySelectorAll('[data-file-preview]').length,live:document.querySelector('#app-live-status')?.textContent??null,failure:document.querySelector('#operation-error')?.hidden===false?document.querySelector('#operation-error').textContent.slice(0,300):null})`);
      assert(gone.panels===0&&!String(gone.live).startsWith('File shown')&&gone.failure===null,'FILE_PREVIEW_ROW_GONE_ORACLE: '+JSON.stringify(gone));
      await click(cdp,'[data-view="Overview"]');await click(cdp,'[data-view="Files"]');await waitExpr(cdp,`Boolean(document.querySelector(${JSON.stringify(sel('preview-table.data'))}))`);
      // View file while an operator action is in flight: no panel appears and the action ends as it would have.
      const whileAction=await evalValue(cdp,`(()=>{const save=document.querySelector(${JSON.stringify(download)}),view=document.querySelector(${JSON.stringify(sel('preview-notes.md'))});save.click();const disabled=view.disabled;view.onclick();view.click();return {disabled};})()`);
      await waitForIdle(cdp);
      const afterAction=await evalValue(cdp,`({panels:document.querySelectorAll('[data-file-preview]').length,names:globalThis.__previewDownloadNames.slice(),live:document.querySelector('#app-live-status')?.textContent??null})`);
      assert(whileAction.disabled===true&&afterAction.panels===0&&JSON.stringify(afterAction.names)===JSON.stringify(['preview-table.data'])&&afterAction.live==='verified artifact ready for transfer: preview-table.data','FILE_PREVIEW_DURING_ACTION_ORACLE: '+JSON.stringify({whileAction,afterAction}));
      // The paged list (more than 20 files, wired in wireDetails): a View file on a later page, reached through Next.
      await openStage(cdp,1);
      const pageFiles=Array.from({length:Math.max(1,21-inlineDownloadable)},(_,index)=>['preview-page-'+String(index+1).padStart(2,'0')+'.txt','text/plain',[...Buffer.from('preview page file '+(index+1)+'\n')]]);
      await storeFiles(pageFiles);
      const pageProject=await activeProject(cdp),lastPage=pageFiles.at(-1),lastRow=pageProject.projectData.artifacts.find(a=>(a.fields?.FILENAME||a.FILENAME)===lastPage[0]);previewIds[lastPage[0]]=lastRow.fields?.ARTIFACT_ID||lastRow.ARTIFACT_ID||lastRow.id;
      pagedDownloadable=await downloadableCount();
      await click(cdp,'[data-view="Files"]');
      const pagedPath=await evalValue(cdp,filesPath),onFirstPage=await evalValue(cdp,`Boolean(document.querySelector(${JSON.stringify(sel(lastPage[0]))}))`);
      assert(pagedDownloadable>20&&pagedPath==='paged'&&!onFirstPage,'FILE_PREVIEW_FIXTURE_ORACLE: the paged list must hold the file on a later page: '+JSON.stringify({pagedDownloadable,pagedPath,onFirstPage}));
      const paged=await openPreview(lastPage[0]);
      assert(paged.panels===1&&paged.pre===Buffer.from(lastPage[2]).toString('utf8')&&paged.afterRow&&(await evalValue(cdp,`Boolean(document.querySelector('[data-file-preview]')?.closest('details[data-detail-id]'))`)),'FILE_PREVIEW_PAGED_ORACLE: '+JSON.stringify({panels:paged.panelIds,pre:paged.pre,paragraphs:paged.paragraphs,failure:paged.failure}));
      await click(cdp,'[data-file-preview-close]');
      assert(await evalValue(cdp,`document.querySelectorAll('[data-file-preview]').length===0`),'FILE_PREVIEW_CLOSE_ORACLE: Close must remove the paged preview.');
      assert(requests().length===0,'FILE_PREVIEW_NO_NETWORK_ORACLE: '+JSON.stringify(requests()));
    }finally{
      await evalValue(cdp,`(()=>{const timers=globalThis.__previewTimerSaved;if(timers){globalThis.setTimeout=timers.set;globalThis.clearTimeout=timers.clear;delete globalThis.__previewTimerSaved;delete globalThis.__previewScrollTimers;}return true;})()`);
      await evalValue(cdp,`(()=>{const saved=globalThis.__previewSavedTransfer;if(saved){URL.createObjectURL=saved.create;URL.revokeObjectURL=saved.revoke;HTMLAnchorElement.prototype.click=saved.click;delete globalThis.__previewSavedTransfer;}return true;})()`);
      await cdp.send('Network.disable');
    }
    console.log(JSON.stringify({filePreview:{filesPath:{first:'inline',inlineDownloadable,pagedDownloadable},shownBytes,totalBytes:70000,svgBytes:Buffer.byteLength(svgSource),status:previewStatus,unavailableCases:['damaged bytes','filename mismatch','broken row'],noWrite:Object.keys(before)}}));
  }

  finishScenario("artifact-logical-paths",{executions:1});
  console.log('extra:blob-persistence');
  const blobProof=await evalValue(cdp,`(async()=>{const store=globalThis.closedLoopProjectStore,hash=globalThis.closedLoopHash,jobId=${JSON.stringify(newest.job.JOB_ID)},artifactId='ARTIFACT-BROWSER-BLOB';const blob=new Blob([new TextEncoder().encode('blob-proof')],{type:'text/plain'});const saved=await store.putArtifact({artifactId,jobId,blob,filename:'blob-proof.txt',mediaType:'text/plain',lineage:{test:'browser-extra'}});const read=await store.getArtifact(artifactId),actual=await hash.sha256Bytes(await read.blob.arrayBuffer());return {byteSize:read.byteSize,stored:saved.sha256,actual,filename:read.filename};})()`);
  assert(blobProof?.byteSize===10&&blobProof.stored===blobProof.actual&&blobProof.filename==='blob-proof.txt','Actual IndexedDB Blob bytes did not survive read-back and rehash.');
  const artifactIdempotence=await evalValue(cdp,`(async()=>{const store=globalThis.closedLoopProjectStore,jobId=${JSON.stringify(newest.job.JOB_ID)},artifactId='ARTIFACT-BROWSER-BLOB',blob=new Blob([new TextEncoder().encode('blob-proof')],{type:'text/plain'});const again=await store.putArtifact({artifactId,jobId,blob,filename:'blob-proof.txt',mediaType:'text/plain',lineage:{test:'browser-extra-repeat'}});return {artifactId:again.artifactId,byteSize:again.byteSize,sha256:again.sha256};})()`);
  assert(artifactIdempotence?.artifactId==='ARTIFACT-BROWSER-BLOB'&&artifactIdempotence.byteSize===10&&artifactIdempotence.sha256===blobProof.stored,'Idempotent artifact registration did not return the verified existing artifact.');

  finishScenario("blob-persistence",{executions:1});
  console.log('extra:two-tab-cas');
  const secondTarget=await getJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${PAGE_URL}?browserExtraTab2=${Date.now()}`)}`,{method:'PUT'}),tab2=new CDP(secondTarget.webSocketDebuggerUrl);await tab2.ready;await tab2.send('Runtime.enable');await tab2.send('Page.enable');await waitExpr(tab2,`globalThis.closedLoopAppReady===true`,20000);
  const sharedJob=newest.job.JOB_ID;
  const starting=await evalValue(cdp,`(async()=>{const p=(await closedLoopProjectStore.readAll()).find(x=>x.job?.JOB_ID===${JSON.stringify(sharedJob)});return {revision:p.revision,project:p};})()`);
  const firstWrite=await evalValue(cdp,`(async()=>{const p=(await closedLoopProjectStore.readAll()).find(x=>x.job?.JOB_ID===${JSON.stringify(sharedJob)});p.browserCasWinner='TAB1';return closedLoopProjectStore.writeProject(p,{expectedProjectRevision:${Number(starting.revision)}}).catch(e=>({__error:e.code||e.message}));})()`);
  assert(!firstWrite?.__error,'First CAS writer unexpectedly failed.');
  const staleAttempt=await evalValue(tab2,`(async()=>{const p=(await closedLoopProjectStore.readAll()).find(x=>x.job?.JOB_ID===${JSON.stringify(sharedJob)});p.browserCasWinner='TAB2';try{await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:${Number(starting.revision)}});return {accepted:true};}catch(e){return {accepted:false,code:e.code||'',message:e.message};}})()`);
  assert(staleAttempt?.accepted===false&&staleAttempt.code==='STALE_PROJECT_REVISION','Second-tab stale project revision was accepted.');
  // The second tab stays open: disconnecting DevTools neither closes it nor
  // restores the operator's original tab. Restoring the operator hides it,
  // and a hidden tab saves its view through its own storage worker. Its History
  // commit must settle before the operator continues, or the operator's next
  // write is refused as STALE_HISTORY_REVISION by that other tab's change.
  const secondTabSamples=Number(await evalValue(tab2,`closedLoopOperationLatencyEvidence().totalSamples`));
  // Keep the real click/acceptance path in the foreground after the CAS probe;
  // otherwise Chrome throttles cooperative hash timers in the hidden page.
  const beforeOperatorRestore=await evalValue(cdp,`document.visibilityState`);
  await cdp.send('Page.bringToFront');
  await waitExpr(cdp,`document.visibilityState==='visible'`);
  await waitExpr(tab2,`document.visibilityState==='hidden'&&closedLoopOperationLatencyEvidence().samples.some(sample=>sample.sequence>${secondTabSamples}&&sample.kind==='storage'&&sample.label==='Saving draft and view')`);tab2.close();
  console.log(JSON.stringify({operatorTabRestored:true,beforeVisibility:beforeOperatorRestore,afterVisibility:await evalValue(cdp,`document.visibilityState`)}));

  finishScenario("two-tab-cas",{executions:1});
  console.log('extra:storage-failure-rollback');
  const rollback=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,jobId=${JSON.stringify(sharedJob)},before=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId),revision=before.revision;const candidate=structuredClone(before);candidate.injectedFailureMarker='MUST_NOT_COMMIT';globalThis.__closedLoopStorageFault='during-project-write';let failed=false,code=null,message=null;try{await store.writeProject(candidate,{expectedProjectRevision:revision});}catch(e){failed=e.code==='INJECTED_STORAGE_FAILURE';code=e.code||null;message=String(e.message||e);}finally{delete globalThis.__closedLoopStorageFault;}const after=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId);return {failed,revisionSame:after.revision===revision,markerAbsent:after.injectedFailureMarker===undefined,code,message,revision,afterRevision:after.revision};})()`);
  assert(rollback?.failed&&rollback.revisionSame&&rollback.markerAbsent,'Injected IndexedDB project-write failure produced a partial commit. Observed: '+JSON.stringify(rollback));
  console.log('extra:store-full');
  {
   // A browser with no room left to save never traps the project (Q-01).
   // Expected texts are literals. Controls are reached on a scrolled page.
   const O='STORE_FULL_BROWSER_ORACLE: ';
   const NOTICE='This browser has no room left to save your work. Your project is safe as it was last saved, and you can still look at every screen. Export it now: open Project actions and choose Export complete project. Then make room on this device and reload this page to save again.';
   const ACTION='This browser has no room left to save, so this change was not saved. Your project is safe as it was before. Export it now: open Project actions and choose Export complete project. Then make room on this device and reload this page to try again.';
   const UNRECORDED='Your export file was made, but this browser could not note that it was made, so the project may still show an older backup time.';
   const STATUS='No room left to save in this browser. Export your project now.';
   const PROTECTED_REFUSED='A password-protected export cannot be made while this browser has no room left to save. Your project is safe as it was. Export complete project works now: open Project actions and choose Export complete project.';
   const PROTECTED_REFUSED_FREE_SPACE='A password-protected export cannot be made while this browser has no room left to save. Your project is safe as it was. Free a little space on this device, then try this export again.';
   const SUFFIX=' · No room left to save';
   const BASE_STATUS=['Saved project migration needs recovery. The app has not removed the original browser data.','Storage status unavailable.','Checking storage.','Storage persistence unavailable. Keep an exported backup.','Persistent storage available.','Browser storage available. Keep an exported backup.'];
   const jobId=sharedJob,openProject=async()=>{await navigateAndWait(cdp,'Page.navigate',{url:`${PAGE_URL}?project=${encodeURIComponent(jobId)}&storeFull=${Date.now()}`});await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,30000);};
   await openProject();assert(await evalValue(cdp,`document.querySelector('#current-project-summary')?.dataset?.projectId`)===jobId,O+'the newest project is not selected');
   const page=()=>evalValue(cdp,`(()=>{const all=document.querySelectorAll('#storage-full-notice'),notice=all[0],p=notice?.querySelector('p'),summary=notice?.querySelector('summary'),error=document.querySelector('#operation-error');return {count:all.length,visible:Boolean(notice&&!notice.hidden&&notice.getBoundingClientRect().height>0),heading:notice?.querySelector('strong')?.textContent??null,paragraphs:[...(notice?.querySelectorAll('p')||[])].map(x=>x.textContent),fontSize:p?getComputedStyle(p).fontSize:null,summaryHeight:summary?summary.getBoundingClientRect().height:null,status:document.querySelector('#storage-status')?.textContent??null,live:document.querySelector('#app-live-status')?.textContent??null,errorShown:Boolean(error&&!error.hidden),errorText:error?.textContent||'',errorDetails:error?.querySelector('pre')?.textContent||'',view:document.querySelector('#view-tabs [aria-selected="true"]')?.dataset.view||null,stage:document.querySelector('#stage-picker')?.value||null,scrollY:Math.round(scrollY),history:document.querySelector('#history-control > summary')?.textContent??null};})()`);
   const stored=()=>evalValue(cdp,`(async()=>{const s=closedLoopProjectStore,id=${JSON.stringify(jobId)},p=await s.readProject(id),h=await s.historyList(id),r=await s.metaGet('lastVerifiedExport:'+id);return {revision:p.revision,projectSha256:p.projectSha256,entries:h.entries.length,generation:h.generation,latest:h.entries.slice(-3).map(e=>[e.label||e.kind||null,e.sessionId||null]),receipt:r?JSON.stringify(r):null};})()`);
   const downloads=()=>evalValue(cdp,`globalThis.__storeFullDownloads.length`);
   const nextDownload=async(count,label)=>{await waitExpr(cdp,`globalThis.__storeFullDownloads.length>${count}&&Boolean(globalThis.__storeFullDownloads[${count}].blob)`,25000).catch(async()=>{throw new Error(O+'no file from '+label+': '+JSON.stringify({count,state:await evalValue(cdp,STORE_FULL_STATE)}));});await waitForIdle(cdp);return evalValue(cdp,`(async()=>{const d=globalThis.__storeFullDownloads[${count}];return {name:d.name,type:d.blob.type,size:d.blob.size,recorded:closedLoopProjectStore.exportWasRecorded(d.blob)};})()`);};
   const fillPassphrase=()=>evalValue(cdp,`(()=>{const input=document.querySelector('#backup-passphrase');if(!input)return false;input.value='store full backup password';return true;})()`);
   const closeMenu=async()=>{if(await evalValue(cdp,`Boolean(document.querySelector('.project-action-menu')?.open)`))await click(cdp,'#project-actions-toggle');};
   const bodyText=index=>evalValue(cdp,`(async()=>{const body=JSON.parse(await new Response(globalThis.__storeFullDownloads[${index}].blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());delete body.exportedAt;delete body.packageSha256;return JSON.stringify(body);})()`);
   const latency=()=>evalValue(cdp,`closedLoopOperationLatencyEvidence().samples.filter(s=>s.kind==='storage'&&s.label==='Saving draft and view'&&s.outcome==='COMPLETED').map(s=>s.sequence)`);
   // A previous version, so that Undo has somewhere to go, while saving still works.
   await click(cdp,'[data-view="Project"]');
   const editJobField=text=>evalValue(cdp,`(()=>{const field=[...document.querySelectorAll('#screen input[data-job],#screen textarea[data-job]')].find(n=>!n.disabled&&!n.readOnly&&(n.tagName==='TEXTAREA'||['text',''].includes(n.getAttribute('type')||'')));if(!field)return null;field.value=${JSON.stringify(text)};field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));return field.dataset.job;})()`);
   if(!(await evalValue(cdp,`!document.querySelector('#history-undo').hidden`))){assert(await editJobField('Store full fixture, saved while room remains'),O+'no editable project field');await click(cdp,'#save-job');await waitExpr(cdp,`!document.querySelector('#history-undo').hidden`,20000);}
   await click(cdp,'[data-view="Workflow"]');await waitExpr(cdp,`document.querySelector('#view-tabs [aria-selected="true"]')?.dataset.view==='Workflow'`);
   await sleep(600);await waitForIdle(cdp);
   // The file the store builds with room to save, for the stored state the full browser then keeps.
   const roomExport=await evalValue(cdp,`(async()=>{const id=${JSON.stringify(jobId)},h=await closedLoopProjectStore.historyList(id),blob=await closedLoopProjectStore.exportPackage(id),body=JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());delete body.exportedAt;delete body.packageSha256;return {entries:h.entries.length,generation:h.generation,body:JSON.stringify(body)};})()`);
   await waitForIdle(cdp);
   await evalValue(cdp,STORE_FULL_DOWNLOADS);
   // 1. The browser refuses every write from here on.
   const refusal=await forceStoreRefusal(cdp);
   const first=await stored();
   // 2. Scrolling saves the view; a refused save is shown once, quietly.
   const screenTop=()=>evalValue(cdp,`document.querySelector('#screen').getBoundingClientRect().top`);
   await evalValue(cdp,`(()=>{scrollTo({top:400,behavior:'instant'});return true;})()`);const topBefore=await screenTop();
   await sleep(600);await waitForIdle(cdp);
   const topAfter=await screenTop(),scrolled=await page();
   assert(scrolled.scrollY>0,O+'the fixture page did not scroll: '+JSON.stringify(scrolled));
   assert(!scrolled.errorShown,O+'a refused automatic save opened the failure panel: '+JSON.stringify(scrolled.errorText));
   assert(scrolled.count===1&&scrolled.visible,O+'the notice is not shown exactly once: '+JSON.stringify(scrolled));
   assert(scrolled.heading==='No room left to save'&&scrolled.paragraphs[0]===NOTICE,O+'the notice words differ: '+JSON.stringify(scrolled));
   assert(scrolled.status===STATUS,O+'the storage line does not say the browser is full: '+JSON.stringify(scrolled.status));
   assert(scrolled.live===NOTICE,O+'the notice was not announced: '+JSON.stringify(scrolled.live));
   assert(scrolled.fontSize==='16px'&&scrolled.summaryHeight>=44,O+'the notice is too small to read or tap: '+JSON.stringify({fontSize:scrolled.fontSize,summaryHeight:scrolled.summaryHeight}));
   assert(Math.abs(topAfter-topBefore)<=1,O+'the page text moved when the notice appeared: '+JSON.stringify({topBefore,topAfter}));
   assert(String(scrolled.history).endsWith(SUFFIX)&&String(scrolled.history).split(SUFFIX).length===2,O+'the History heading does not say the browser is full: '+JSON.stringify(scrolled.history));
   // 3. Looking needs no write: tabs, stages and History browse on a scrolled page.
   await click(cdp,'[data-view="Files"]');
   const files=await page();assert(files.view==='Files'&&!files.errorShown&&await evalValue(cdp,`Boolean(document.querySelector('#screen [data-download-artifact]'))`),O+'the Files view did not open: '+JSON.stringify(files));
   await click(cdp,'[data-view="Workflow"]');
   const stageHeading=()=>evalValue(cdp,`document.querySelector('#screen .stage-hero h2')?.textContent??null`);
   const headingBefore=await stageHeading(),targetStage=String(headingBefore).startsWith('Stage 02 — ')?'3':'2',expectedHeading=targetStage==='2'?'Stage 02 — ':'Stage 03 — ';
   await evalValue(cdp,`(()=>{const s=document.querySelector('#stage-picker');s.value=${JSON.stringify(targetStage)};s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);await waitForIdle(cdp);
   const stageTwo=await page(),headingAfter=await stageHeading();assert(stageTwo.view==='Workflow'&&String(headingAfter).startsWith(expectedHeading)&&headingAfter!==headingBefore&&!stageTwo.errorShown,O+'the chosen stage did not open: '+JSON.stringify({headingBefore,headingAfter,expectedHeading,page:stageTwo}));
   const other=await evalValue(cdp,`(()=>{const picker=document.querySelector('#history-project');return picker?[...picker.options].map(o=>o.value).find(v=>v!==${JSON.stringify(jobId)})||null:null;})()`);
   assert(other,O+'the History project picker has no other project');
   await evalValue(cdp,`(()=>{document.querySelector('#history-control').open=true;return true;})()`);
   await evalValue(cdp,`(()=>{const picker=document.querySelector('#history-project');picker.value=${JSON.stringify(other)};picker.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);await waitForIdle(cdp);
   const browsed=await evalValue(cdp,`(async()=>{const h=await closedLoopProjectStore.historyList(${JSON.stringify(other)});return {shown:[...document.querySelectorAll('#history-version option')].map(o=>o.value),expected:h.entries.map(e=>e.id).reverse(),error:!document.querySelector('#operation-error').hidden};})()`);
   assert(!browsed.error&&browsed.expected.length>0&&JSON.stringify(browsed.shown)===JSON.stringify(browsed.expected),O+'History did not show the other project: '+JSON.stringify(browsed));
   await evalValue(cdp,`(()=>{const picker=document.querySelector('#history-project');picker.value=${JSON.stringify(jobId)};picker.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);await waitForIdle(cdp);
   // 4. Every exit gives its file.
   let count=await downloads();
   await click(cdp,'#export-project');const exported=await nextDownload(count++,'Export complete project');await closeMenu();
   assert(exported.recorded===false,O+'the export was reported as noted: '+JSON.stringify(exported));
   assert((await stored()).receipt===first.receipt,O+'the export receipt changed while the browser was full');
   assert((await page()).paragraphs.includes(UNRECORDED),O+'the notice does not say the export could not be noted');
   const handedOver=await bodyText(count-1);
   // An export that needs its receipt (pre-delivery checkpoint, mobile initial package) is refused by the storage worker.
   const needsReceipt=await evalValue(cdp,`(async()=>{try{await closedLoopProjectStore.exportPackage(${JSON.stringify(jobId)},{requireReceipt:true});return {handedOver:true};}catch(error){return {handedOver:false,recognised:closedLoopProjectStore.isStoreFullError(error),code:error?.code??null,message:String(error?.message||'')};}})()`);
   assert(!needsReceipt.handedOver&&needsReceipt.recognised,O+'an export that needs its receipt was handed over while the browser is full: '+JSON.stringify(needsReceipt));
   assert((await stored()).receipt===first.receipt,O+'the export receipt changed while the browser was full');
   await click(cdp,'#header-backup-project');await nextDownload(count++,'Create complete backup');
   // Each prepaid pair can deliver one authenticated protected backup after
   // quota exhaustion. The permanent ledger and previous receipt stay intact.
   const usingReservedPair=async(label,act)=>{
    const before=await evalValue(cdp,PROTECTED_STATE),files=await downloads();
    await act();const file=await nextDownload(files,label);count++;
    const suffix=await evalValue(cdp,`(async()=>{const body=JSON.parse(await globalThis.__storeFullDownloads[${files}].blob.text());return body.salt+':'+body.iv;})()`);
    const after=await evalValue(cdp,PROTECTED_STATE),ticket='encryptedExportTicket:'+suffix;
    assert(file.type==='application/vnd.closed-loop.encrypted+json'&&file.size>0,O+label+' gave no protected file');
    assert(before.tickets.includes(ticket)&&after.tickets.length===before.tickets.length-1&&!after.tickets.includes(ticket),O+label+' did not consume exactly the downloaded reservation');
    assert(before.nonces.includes('encryptedExportNonce:'+suffix)&&JSON.stringify(before.nonces)===JSON.stringify(after.nonces),O+label+' changed its permanent ledger');
    assert(JSON.stringify(after.receipts)===JSON.stringify(before.receipts),O+label+' changed its last verified receipt');
    await closeMenu();
   };
   assert((await evalValue(cdp,PROTECTED_STATE)).tickets.length===3,O+'expected three prepaid recovery exports');
   for(let index=0;index<3;index++)await usingReservedPair('Reserved protected recovery backup',async()=>{await fillPassphrase();await click(cdp,'#history-export-recovery-backup');});
   // Once every ticket is spent the original single-notice refusal still applies.
   const refusedProtected=async(label,act,{expected=PROTECTED_REFUSED,thenComplete=true}={})=>{
    const before=await evalValue(cdp,PROTECTED_STATE),files=await downloads();
    await evalValue(cdp,`(()=>{document.querySelector('#app-live-status').textContent='';return true;})()`);
    await act();
    await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent===${JSON.stringify(expected)}`,25000).catch(async()=>{throw new Error(O+'no plain refusal from '+label+': '+JSON.stringify(await evalValue(cdp,STORE_FULL_STATE)));});
    await waitForIdle(cdp);
    const shown=await page(),after=await evalValue(cdp,PROTECTED_STATE);
    assert(!shown.errorShown,O+label+' opened a second panel: '+JSON.stringify(shown.errorText));
    assert(shown.count===1&&shown.visible&&shown.paragraphs[0]===NOTICE&&shown.paragraphs.includes(expected),O+label+' was not refused in the one notice: '+JSON.stringify(shown));
    assert(await downloads()===files,O+label+' gave a file while the browser is full');
    assert(JSON.stringify(after)===JSON.stringify(before),O+label+' changed what is stored: '+JSON.stringify({before,after}));
    if(!thenComplete)return;
    await closeMenu();await click(cdp,'#export-project');const right=await nextDownload(count++,'Export complete project right after '+label);await closeMenu();
    assert(right.recorded===false&&right.type!=='application/vnd.closed-loop.encrypted+json',O+'Export complete project right after '+label+' is not the complete project file: '+JSON.stringify(right));
   };
   await refusedProtected('Export protected recovery backup',async()=>{await fillPassphrase();await click(cdp,'#history-export-recovery-backup');});
   await refusedProtected('Export protected recovery evidence',async()=>{await fillPassphrase();await click(cdp,'#history-export-evidence');});
   await closeMenu();await click(cdp,'[data-view="Files"]');
   const fileId=await evalValue(cdp,`document.querySelector('#screen [data-download-artifact]').dataset.downloadArtifact`);
   await click(cdp,`#screen [data-download-artifact="${fileId}"]`);await nextDownload(count,'a stored file');
   const fileMatch=await evalValue(cdp,`(async()=>{const d=globalThis.__storeFullDownloads[${count}],row=await closedLoopProjectStore.getArtifact(${JSON.stringify(fileId)});return {downloaded:await closedLoopHash.sha256Bytes(await d.blob.arrayBuffer()),stored:row?.sha256||null};})()`);count++;
   assert(fileMatch.stored&&fileMatch.downloaded===fileMatch.stored,O+'the stored file download differs from its record: '+JSON.stringify(fileMatch));
   await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='';return true;})()`);await click(cdp,'#history-export-recovery-backup');
   await waitExpr(cdp,`Boolean(document.querySelector('#backup-password-continue')&&!document.querySelector('#backup-password-continue').hidden)`,20000);
   await refusedProtected('Continue after the password',async()=>{await fillPassphrase();await click(cdp,'#backup-password-continue');});
   await closeMenu();
   // 5. A change that must be saved is refused, in plain words, and changes nothing.
   await click(cdp,'[data-view="Project"]');assert(!(await page()).errorShown,O+'opening the Project view opened the failure panel');
   assert(await editJobField('Store full fixture, typed while the browser is full'),O+'no editable project field while full');
   await click(cdp,'#save-job');await waitExpr(cdp,`!document.querySelector('#operation-error').hidden`,20000);
   const refusedSave=await page();
   assert(refusedSave.errorText.startsWith(ACTION)&&refusedSave.errorDetails.includes('22'),O+'Save job was not refused in plain words with the browser code: '+JSON.stringify({text:refusedSave.errorText,details:refusedSave.errorDetails}));
   await click(cdp,'#operation-error button');
   assert(await evalValue(cdp,`(()=>{const u=document.querySelector('#history-undo');return Boolean(u&&!u.hidden&&!u.disabled);})()`),'STORE_FULL_UNDO_ORACLE: Undo is not available');
   await click(cdp,'#history-undo');await waitExpr(cdp,`!document.querySelector('#operation-error').hidden`,20000);
   const refusedUndo=await page();
   assert(refusedUndo.errorText.startsWith(ACTION),O+'Undo was not refused in plain words: '+JSON.stringify(refusedUndo.errorText));
   await click(cdp,'#operation-error button');
   assert(JSON.stringify(await stored())===JSON.stringify(first),O+'a refused change altered what is stored: '+JSON.stringify({first,now:await stored()}));
   // 6. Start-up while full: a new tab, then a reload of this one.
   const startTarget=await getJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${PAGE_URL}?storeFullTab=${Date.now()}`)}`,{method:'PUT'}),startTab=new CDP(startTarget.webSocketDebuggerUrl);await startTab.ready;await startTab.send('Runtime.enable');
   await waitExpr(startTab,`globalThis.closedLoopAppReady===true||Boolean(globalThis.closedLoopAppError)`,30000);
   const started=await evalValue(startTab,`({ready:globalThis.closedLoopAppReady===true,error:globalThis.closedLoopAppError?String(globalThis.closedLoopAppError):'',notice:Boolean(document.querySelector('#storage-full-notice')&&!document.querySelector('#storage-full-notice').hidden),errorShown:Boolean(document.querySelector('#operation-error')&&!document.querySelector('#operation-error').hidden),errorText:String(document.querySelector('#operation-error')?.textContent||'').slice(0,300)})`);
   startTab.close();await fetch(`http://127.0.0.1:${port}/json/close/${startTarget.id}`).catch(()=>null);
   assert(started.ready&&started.error===''&&started.notice,O+'a new tab did not start while the browser is full: '+JSON.stringify(started));
   assert(!started.errorShown,O+'a new tab opened the failure panel while the browser is full: '+JSON.stringify(started.errorText));
   await cdp.send('Page.bringToFront');await waitExpr(cdp,`document.visibilityState==='visible'`);
   await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,30000);
   assert(!(await evalValue(cdp,`globalThis.closedLoopAppError`)),O+'the reload did not start while the browser is full');
   await evalValue(cdp,STORE_FULL_DOWNLOADS);await click(cdp,'#export-project');await nextDownload(0,'Export complete project after the reload');await closeMenu();
   // 7. The handed-over file is the file the store built with room to save for the same stored state
   // (its time, exportedAt, and the digest that covers that time, packageSha256, aside).
   assert(first.entries===roomExport.entries&&first.generation===roomExport.generation,'STORE_REFUSAL_FIXTURE_ORACLE: History changed between the export with room and the refusal: '+JSON.stringify({room:{entries:roomExport.entries,generation:roomExport.generation},first}));
   const bodyDifference=(a,b,prefix='',depth=0)=>{if(JSON.stringify(a)===JSON.stringify(b))return [];if(depth>=3||!a||!b||typeof a!=='object'||typeof b!=='object')return [prefix||'(body)'];return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(key=>bodyDifference(a[key],b[key],prefix+'/'+key,depth+1)).slice(0,12);};
   assert(handedOver===roomExport.body,O+'the file handed over while full differs from the file built with room to save: '+JSON.stringify({handed:handedOver.length,room:roomExport.body.length,differs:bodyDifference(JSON.parse(handedOver),JSON.parse(roomExport.body))}));
   await endStoreRefusal(cdp);
   // 8. Room returns: the next save works and the notice goes.
   const samplesBefore=(await latency()).length;
   await click(cdp,'[data-view="Records"]');await click(cdp,'[data-view="Workflow"]');
   await waitExpr(cdp,`closedLoopOperationLatencyEvidence().samples.filter(s=>s.kind==='storage'&&s.label==='Saving draft and view'&&s.outcome==='COMPLETED').length>${samplesBefore}`,20000);
   await waitExpr(cdp,`${JSON.stringify(BASE_STATUS)}.includes(document.querySelector('#storage-status')?.textContent)`,20000);
   const cleared=await page();assert(!cleared.visible&&!cleared.errorShown,O+'the notice stayed after a save succeeded: '+JSON.stringify(cleared));
   assert(!String(cleared.history).includes('No room left to save'),O+'the History heading still says the browser is full: '+JSON.stringify(cleared.history));
   const before8=await downloads();await click(cdp,'#export-project');const again=await nextDownload(before8,'Export complete project with room');await closeMenu();
   const receiptNow=await evalValue(cdp,`(async()=>{const id=${JSON.stringify(jobId)},p=await closedLoopProjectStore.readProject(id),r=await closedLoopProjectStore.metaGet('lastVerifiedExport:'+id);return {revision:p.revision,receiptRevision:r?.projectRevision??null};})()`);
   assert(again.recorded===true&&receiptNow.receiptRevision===receiptNow.revision,O+'an export with room to save was not noted: '+JSON.stringify({again,receiptNow}));
   // With room again, each password-protected export gives its file and reserves its pair as before.
   const roomProtected=async(label,act,type)=>{
    const before=await evalValue(cdp,PROTECTED_STATE),files=await downloads();await act();
    const file=await nextDownload(files,label+' with room');await closeMenu();
    const after=await evalValue(cdp,PROTECTED_STATE);
    assert(file.size>0&&(type===null||file.type===type),O+label+' with room gave the wrong file: '+JSON.stringify(file));
    assert(after.nonces.length===before.nonces.length+1+after.tickets.length-before.tickets.length&&before.nonces.every(key=>after.nonces.includes(key)),O+label+' with room did not reserve its key and IV pair: '+JSON.stringify({before:before.nonces.length,after:after.nonces.length}));
   };
   await roomProtected('Export protected recovery backup',async()=>{await fillPassphrase();await click(cdp,'#history-export-recovery-backup');},'application/vnd.closed-loop.encrypted+json');
   await roomProtected('Export protected recovery evidence',async()=>{await fillPassphrase();await click(cdp,'#history-export-evidence');},null);
   await roomProtected('Continue after the password',async()=>{await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='';return true;})()`);await click(cdp,'#history-export-recovery-backup');await waitExpr(cdp,`Boolean(document.querySelector('#backup-password-continue')&&!document.querySelector('#backup-password-continue').hidden)`,20000);await fillPassphrase();await click(cdp,'#backup-password-continue');},'application/vnd.closed-loop.encrypted+json');
   const samplesAfterExport=(await latency()).length;
   await evalValue(cdp,`(()=>{scrollTo({top:300,behavior:'instant'});return true;})()`);
   await waitExpr(cdp,`closedLoopOperationLatencyEvidence().samples.filter(s=>s.kind==='storage'&&s.label==='Saving draft and view'&&s.outcome==='COMPLETED').length>${samplesAfterExport}`,20000);
   // 9. A project whose complete export itself needs a password offers only protected exports.
   // Credential material is stored through the store's own write while room remains (nothing is damaged).
   const credentialJob='STORE-FULL-CREDENTIAL-'+Date.now();
   const credential=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,engine=closedLoopWorkflowEngine;let p=closedLoopCore.createBlankState(${JSON.stringify(credentialJob)});p.job.JOB_TITLE='Store full credential fixture';const fileId=engine.allocateId(p,'artifacts',{commandId:'STORE-FULL-CREDENTIAL-FILE',idempotencyKey:'file'}),row=await store.putArtifact({artifactId:fileId,jobId:p.job.JOB_ID,filename:'credential-note.txt',blob:new Blob(['synthetic credential-classified note, not a real credential'],{type:'text/plain'}),lineage:{stage:1,DISCLOSURE_CLASSIFICATION:'CREDENTIAL_SECRET'}});engine.registerArtifactBytes(p,{stage:1,artifactId:row.artifactId,filename:row.filename,byteSize:row.byteSize,sha256:row.sha256,mediaType:row.mediaType,lineage:row.lineage});await store.writeProject(p,{expectedProjectRevision:0,createOnly:true,selectProject:false});let code=null;try{await store.exportPackage(p.job.JOB_ID);}catch(error){code=error?.code||null;}return {code};})()`);
   assert(credential.code==='BACKUP_PASSPHRASE_REQUIRED','STORE_REFUSAL_FIXTURE_ORACLE: the credential project does not need a password for its complete export: '+JSON.stringify(credential));
   await navigateAndWait(cdp,'Page.navigate',{url:`${PAGE_URL}?project=${encodeURIComponent(credentialJob)}&storeFull=${Date.now()}`});await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,30000);
   assert(await evalValue(cdp,`document.querySelector('#current-project-summary')?.dataset?.projectId`)===credentialJob,O+'the credential project is not selected');
   await sleep(600);await waitForIdle(cdp);
   await evalValue(cdp,STORE_FULL_DOWNLOADS);const exportsMade=count;count=0;
   const credentialRefusal=await forceStoreRefusal(cdp);
   await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='';return true;})()`);
   await click(cdp,'#export-project');
   await waitExpr(cdp,`Boolean(document.querySelector('#backup-password-continue')&&!document.querySelector('#backup-password-continue').hidden)`,20000).catch(async()=>{throw new Error(O+'Export complete project of the credential project did not ask for a password: '+JSON.stringify(await evalValue(cdp,STORE_FULL_STATE)));});
   const asked=await page();assert(!asked.errorShown&&await downloads()===0,O+'asking for the password opened a panel or gave a file: '+JSON.stringify(asked));
   await usingReservedPair('Continue after the password for Export complete project',async()=>{await fillPassphrase();await click(cdp,'#backup-password-continue');});
   await closeMenu();
   await usingReservedPair('Export complete project with a password typed first',async()=>{await fillPassphrase();await click(cdp,'#export-project');});
   await closeMenu();
   await usingReservedPair('Create complete backup with a password typed first',async()=>{await fillPassphrase();await click(cdp,'#header-backup-project');});
   await closeMenu();
   await refusedProtected('Export protected recovery backup of the credential project',async()=>{await fillPassphrase();await click(cdp,'#history-export-recovery-backup');},{expected:PROTECTED_REFUSED_FREE_SPACE,thenComplete:false});
   await closeMenu();
   await endStoreRefusal(cdp);
   await roomProtected('Continue after the password for Export complete project',async()=>{await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='';return true;})()`);await click(cdp,'#export-project');await waitExpr(cdp,`Boolean(document.querySelector('#backup-password-continue')&&!document.querySelector('#backup-password-continue').hidden)`,20000);await fillPassphrase();await click(cdp,'#backup-password-continue');},'application/vnd.closed-loop.encrypted+json');
   await openProject();
   await evalValue(cdp,STORE_FULL_DOWNLOADS_END);
   console.log(JSON.stringify({storeFullCredential:{refusal:credentialRefusal}}));
   console.log(JSON.stringify({storeFull:{refusal,first:{revision:first.revision,entries:first.entries,generation:first.generation},exports:exportsMade,newTab:started,fileMatch}}));
  }

  finishScenario("storage-failure-rollback",{executions:1});
  console.log('extra:transaction-mutator-lifetime');
  const mutatorLifetime=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,jobId=${JSON.stringify(sharedJob)},before=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId),revision=before.revision;let asyncCode='';try{await store.transact(jobId,revision,async next=>{await Promise.resolve();next.asyncMutationMarker='MUST_NOT_COMMIT';});}catch(e){asyncCode=e.code||'';}const afterAsync=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId);const syncResult=await store.transact(jobId,afterAsync.revision,next=>{next.syncMutationMarker='COMMITTED';return 'SYNC_OK';});const afterSync=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId);return {asyncCode,asyncRevisionSame:afterAsync.revision===revision,asyncMarkerAbsent:afterAsync.asyncMutationMarker===undefined,syncResult:syncResult.result,syncRevisionAdvanced:afterSync.revision===revision+1,syncMarker:afterSync.syncMutationMarker};})()`);
  assert(mutatorLifetime?.asyncCode==='ASYNC_TRANSACTION_MUTATOR'&&mutatorLifetime.asyncRevisionSame&&mutatorLifetime.asyncMarkerAbsent,'Asynchronous canonical transaction mutator was not rejected without mutation.');
  assert(mutatorLifetime?.syncResult==='SYNC_OK'&&mutatorLifetime.syncRevisionAdvanced&&mutatorLifetime.syncMarker==='COMMITTED','Synchronous canonical transaction mutator did not commit atomically.');
  await openStoredFixture(cdp);await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);

  finishScenario("transaction-mutator-lifetime",{executions:1});
  console.log('extra:canonical-write-integrity');
  const canonicalWrite=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,jobId=${JSON.stringify(sharedJob)},before=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId),revision=before.revision,candidate=structuredClone(before);candidate.stageCount=29;let code='';try{await store.writeProject(candidate,{expectedProjectRevision:revision});}catch(e){code=e.code||'';}const after=(await store.readAll()).find(x=>x.job?.JOB_ID===jobId);return {code,revisionSame:after.revision===revision,stageCount:after.stageCount};})()`);assert(canonicalWrite?.code==='PROJECT_INTEGRITY_FAILED'&&canonicalWrite.revisionSame&&canonicalWrite.stageCount===30,'Normal IndexedDB write accepted structurally invalid canonical state.');

  finishScenario("canonical-write-integrity",{executions:1});
  console.log('extra:support-controls');
  await openStage(cdp,1);await fill(cdp,'#blocker-reason','Controlled missing human input');await click(cdp,'#add-blocker');let support=await activeProject(cdp);assert((support.projectData.blockers||[]).length>=1&&support.job.CURRENT_STATE==='BLOCKED','Universal blocker control did not gate the project.');await openStage(cdp,9);assert(await evalValue(cdp,`!document.querySelector('#add-fresh-context')&&!document.querySelector('#fresh-context-id')`),'Stage 09 must not ask for manual context registration.');

  finishScenario("support-controls",{executions:1});
  console.log('extra:retained-project-delete-suppression');
  await click(cdp,'[data-view=\"Project\"]');
  const retainedOptions=await evalValue(cdp,`Array.from(document.querySelector('#project-picker')?.options||[]).map(o=>o.value)`);let retainedFound=false;for(const optionValue of retainedOptions){await evalValue(cdp,`(async()=>{const p=document.querySelector('#project-picker');p.value=${JSON.stringify(optionValue)};await p.onchange({target:p});return true;})()`);if((await evalValue(cdp,`document.querySelector('#current-project-summary')?.dataset?.projectId`))==='JOB-20260823144121'){retainedFound=true;break;}}assert(retainedFound,'Retained reference project was unavailable through the real project selector.');
  await click(cdp,'[data-view=\"Project\"]');await evalValue(cdp,`(()=>{const d=document.querySelector('#project-management');if(!d)return false;d.open=true;const z=document.querySelector('#project-danger-zone');if(!z)return false;z.open=true;return true;})()`);await fill(cdp,'#delete-project-confirmation','JOB-20260823144121');await waitExpr(cdp,`document.querySelector('#delete-project')&&!document.querySelector('#delete-project').disabled`);await click(cdp,'#delete-project');await waitExpr(cdp,`closedLoopProjectStore.readAll().then(all=>!all.some(p=>p.job?.JOB_ID==='JOB-20260823144121'))`,12000);
  await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`globalThis.closedLoopAppReady===true`,20000);assert(!(await evalValue(cdp,`closedLoopProjectStore.readAll().then(all=>all.some(p=>p.job?.JOB_ID==='JOB-20260823144121'))`)),'Deleted retained project was re-injected after reload.');assert(await evalValue(cdp,`closedLoopProjectStore.metaGet('retainedProjectSuppressed').then(x=>x?.jobId==='JOB-20260823144121')`),'Retained-project suppression was not committed transactionally.');

  finishScenario("retained-project-delete-suppression",{executions:1});
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
  console.log('extra:prompt-context-read-snapshot');
  const contextReadProof=await evalValue(cdp,`(async()=>{
    const store=closedLoopProjectStore,hash=closedLoopHash,jobId='CONTEXT-BROWSER-READS',files=[];
    await store.writeProject(closedLoopCore.createBlankState(jobId),{expectedProjectRevision:0,createOnly:true,selectProject:false});
    const db=await store.openDatabase(),seed=db.transaction('artifacts','readwrite');
    const seeded=new Promise((resolve,reject)=>{seed.oncomplete=resolve;seed.onabort=seed.onerror=()=>reject(seed.error||new Error('Context fixture staging failed.'));});
    for(let i=0;i<129;i++){
      const text='Exact context '+i+' é🙂',blob=new Blob([text]),sha256=hash.sha256Text(text),artifactId='PROMPT-CONTEXT-'+hash.sha256Value({jobId,sha256});
      const file={path:'context-'+i+'.json',filename:'context-'+i+'.json',mediaType:'application/json',sha256,byteSize:blob.size};files.push(file);
      seed.objectStore('artifacts').put({artifactId,jobId,blob,...file});
    }
    await seeded;
    const record={contextManifest:{promptContext:{attachments:[...files,...files]}}},project={job:{JOB_ID:jobId}},nativeGet=IDBObjectStore.prototype.get,nativeTransaction=IDBDatabase.prototype.transaction;
    let reads=0,transactions=0,pending=0,maxPending=0;
    IDBDatabase.prototype.transaction=function(names,mode,...rest){const tx=nativeTransaction.call(this,names,mode,...rest);if(mode==='readonly'&&tx.objectStoreNames.contains('artifacts'))transactions++;return tx;};
    IDBObjectStore.prototype.get=function(key){const request=nativeGet.call(this,key);if(this.name==='artifacts'){reads++;maxPending=Math.max(maxPending,++pending);const done=()=>pending--;request.addEventListener('success',done,{once:true});request.addEventListener('error',done,{once:true});}return request;};
    try{await store.persistPromptContextFiles(record,project);}finally{IDBObjectStore.prototype.get=nativeGet;IDBDatabase.prototype.transaction=nativeTransaction;}
    // Abort after some requests have been queued. Every rejection must be
    // handled; the same production preparation must reject before any write.
    let abortReads=0,aborted=false;
    IDBObjectStore.prototype.get=function(key){const request=nativeGet.call(this,key);if(this.name==='artifacts'&&++abortReads===17)this.transaction.abort();return request;};
    try{await store.persistPromptContextFiles(record,project);}catch(error){aborted=true;}finally{IDBObjectStore.prototype.get=nativeGet;}
    const available=(await store.listArtifacts(jobId)).length;
    await store.removeProject(jobId);
    return {references:record.contextManifest.promptContext.attachments.length,uniqueFiles:files.length,reads,transactions,maxPending,pending,aborted,available,abortAtRead:abortReads};
  })()`);
  assert(contextReadProof.reads===129&&contextReadProof.transactions===1&&contextReadProof.maxPending<=64&&contextReadProof.pending===0&&contextReadProof.aborted&&contextReadProof.available===129,'Prompt context reads lost bounded snapshot/error behavior: '+JSON.stringify(contextReadProof));
  const contextSaveProof=await evalValue(cdp,`(async()=>{
    const store=closedLoopProjectStore,engine=closedLoopWorkflowEngine,prompts=closedLoopPromptEngine,p=closedLoopCore.createBlankState('CONTEXT-BROWSER-SAVE');engine.ensureShape(p);engine.recalculate(p);
    p.job.EXACT_USER_OBJECTIVE_VERBATIM='Preserve saved context. '.repeat(4000)+'é🙂 FINAL TAIL';
    for(let i=0;i<16;i++)p.projectData.generatedPrompts.push(prompts.buildPromptRecord(1,p,{operation:'COMPLETE',scope:{projectRevision:i+1}}));
    await store.persistPromptContextFiles(p.projectData.generatedPrompts[0],p);
    const saved=await store.writeProject(p,{expectedProjectRevision:0,createOnly:true,selectProject:false}),actual=await store.readProject(p.job.JOB_ID),rows=await store.listArtifacts(p.job.JOB_ID);
    const shared=rows.length===1,preserved=JSON.stringify(actual.projectData.generatedPrompts)===JSON.stringify(p.projectData.generatedPrompts),identity=saved.projectSha256===actual.projectSha256;
    const historyBefore=JSON.stringify(await store.historyList(p.job.JOB_ID)),db=await store.openDatabase(),row=await new Promise((resolve,reject)=>{const read=db.transaction('artifacts','readonly').objectStore('artifacts').get(rows[0].artifactId);read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);}),damage=db.transaction('artifacts','readwrite'),damaged=new Promise((resolve,reject)=>{damage.oncomplete=resolve;damage.onabort=damage.onerror=()=>reject(damage.error);});damage.objectStore('artifacts').put({...row,byteSize:row.byteSize+1});await damaged;
    let rejected=false,unchanged=false;
    try{
      try{await store.writeProject(actual,{expectedProjectRevision:actual.revision,selectProject:false});}catch(error){rejected=error.code==='PROMPT_CONTEXT_INTEGRITY_FAILED';}
      unchanged=(await store.readProject(p.job.JOB_ID)).projectSha256===saved.projectSha256;
    }finally{
      // Removal promises recovery, so its checkpoint must see the original
      // verified bytes after this disposable fault, even if an assertion fails.
      const repair=db.transaction('artifacts','readwrite'),repaired=new Promise((resolve,reject)=>{repair.oncomplete=resolve;repair.onabort=repair.onerror=()=>reject(repair.error);});repair.objectStore('artifacts').put(row);await repaired;
    }
    const restored=await store.getArtifact(row.artifactId),faultRestored=restored?.byteSize===row.byteSize&&restored.sha256===row.sha256&&await closedLoopHash.sha256Bytes(restored.blob)===row.sha256;
    const historyUnchanged=JSON.stringify(await store.historyList(p.job.JOB_ID))===historyBefore;
    await store.removeProject(p.job.JOB_ID);
    return {shared,preserved,identity,rejected,unchanged,faultRestored,historyUnchanged,savedPrompts:actual.projectData.generatedPrompts.length,sharedArtifacts:rows.length};
  })()`);
  assert(Object.values(contextSaveProof).every(Boolean),'Worker save reused context verification or changed historical bytes: '+JSON.stringify(contextSaveProof));
  console.log(JSON.stringify({promptContextReadSnapshot:contextReadProof,promptContextWorkerSave:contextSaveProof}));

  finishScenario("prompt-context-read-snapshot",{references:contextReadProof.references,uniqueFiles:contextReadProof.uniqueFiles,reads:contextReadProof.reads,transactions:contextReadProof.transactions,available:contextReadProof.available,savedPrompts:contextSaveProof.savedPrompts,sharedArtifacts:contextSaveProof.sharedArtifacts,abortAtRead:contextReadProof.abortAtRead});
  }
  if(laneId==="lane2"){
  console.log('extra:correction-instruction-to-accepted-proposition-persistence');
  await evalValue(cdp,`(async()=>{${fixtureFunctions}\n${runtimeBindings}const p=stage04AcceptanceFixture(runtime);await closedLoopProjectStore.writeProject(p);})()`);
  await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,4);
  await click(cdp,'#save-prompt');await waitForSavedPrompt(cdp);
  const proofEnvelope=(instructionId=null)=>evalValue(cdp,`(async()=>{${fixtureFunctions}\n${runtimeBindings}const p=await closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE'),pr=p.projectData.generatedPrompts.filter(x=>x.stage===4&&!x.invalidatedBy&&(${JSON.stringify(instructionId)}?x.instructionId===${JSON.stringify(instructionId)}:Number(x.scope.projectRevision)===p.revision)).at(-1);if(!pr)throw new Error('Current Stage 04 instruction is missing.');return stage04AcceptanceEnvelope(runtime,p,pr);})()`);
  const invalidProofEnvelope=await proofEnvelope(),originalProofInstruction=invalidProofEnvelope.promptIdentity.instructionId;
  invalidProofEnvelope.records.propositions[0].fields.PROPOSITION_TEXT=123;
  await selectResponseFile(cdp,JSON.stringify(invalidProofEnvelope));await click(cdp,'#process-response-file');await openValidationDetails(cdp,'WRONG_VALUE_TYPE');
  // An invalid replacement selected before exporting again must reach normal validation and feed the correction instruction.
  const replacementInvalid=structuredClone(invalidProofEnvelope);replacementInvalid.records.propositions[0].fields.PROPOSITION_TEXT=false;
  await selectResponseFile(cdp,JSON.stringify(replacementInvalid));await click(cdp,'#process-response-file');
  await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.projectData.rawResponses.some(r=>r.completeRawResponse===${JSON.stringify(JSON.stringify(replacementInvalid))}))`,10000);
  await openValidationDetails(cdp,'WRONG_VALUE_TYPE');
  const rejectedProof=await activeProject(cdp);
  assert(rejectedProof.projectData.requirements.length===0&&rejectedProof.projectData.propositions.length===0,'Rejected response mutated accepted requirements or propositions.');
  const correctionPackage=await exportStagePackage(cdp),correctionManifest=correctionPackage.manifest,correctionContexts=(correctionManifest.contextFiles||[]).map(file=>({file,bytes:correctionPackage.files.get(file.path)}));
  const correctionTransfer={instruction:correctionPackage.instructionText,context:correctionContexts.map(item=>item.bytes.toString()).join('\n'),instructionBytes:correctionPackage.instruction.length,contextBytes:correctionContexts.reduce((sum,item)=>sum+item.bytes.length,0),manifest:correctionManifest};
  assert(createHash('sha256').update(correctionTransfer.instruction).digest('hex')===(correctionTransfer.manifest.instruction.bodySha256||correctionTransfer.manifest.instruction.sha256),'Correction instruction in the stage package does not match the manifest.');
  for(const {file,bytes} of correctionContexts)assert(createHash('sha256').update(bytes).digest('hex')===file.sha256&&bytes.length===file.byteSize,'Correction context member does not match the package manifest.');
  assert((correctionTransfer.instruction+correctionTransfer.context).includes('WRONG_VALUE_TYPE')&&(correctionTransfer.instruction+correctionTransfer.context).includes('/records/propositions/0/fields/PROPOSITION_TEXT'),'Regenerated instruction/context omitted the exact validation failure that the agent must correct.');
  const correctedProofEnvelope=await proofEnvelope(correctionTransfer.manifest.promptIdentity.instructionId);
  assert(['instructionId','bodySha256','contractSha256','contextSignature'].every(key=>correctedProofEnvelope.promptIdentity[key]===correctionTransfer.manifest.promptIdentity[key])&&correctedProofEnvelope.promptIdentity.bodySha256===correctionTransfer.manifest.instruction.bodySha256&&['packageId','operationReservationId','challengeNonce'].every(key=>correctedProofEnvelope[key]===correctionTransfer.manifest[key]),'Corrected response does not use the exact exported instruction and reservation.');
  assert(correctedProofEnvelope.promptIdentity.instructionId!==originalProofInstruction,'The rejected response reused its controlling instruction instead of generating a replacement.');
  await selectResponseFile(cdp,JSON.stringify(correctedProofEnvelope));await click(cdp,'#process-response-file');await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);
  await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,4);await waitExpr(cdp,`Boolean(document.querySelector('#accept-proposal'))`);
  // A failed staging write stays in the existing inline report; it must not open a browser dialog or download the response again.
  const beforeFailedStage=await activeProject(cdp);
  await evalValue(cdp,`(()=>{globalThis.__retryDownloads=0;const original=URL.createObjectURL;URL.createObjectURL=blob=>{globalThis.__retryDownloads++;return original(blob);};})()`);
  await fill(cdp,'#correction-reason','Preserve this unsaved operator correction across a storage failure.');
  await evalValue(cdp,`(()=>{globalThis.__closedLoopStorageFault='during-operational-write';})()`);
  const storageFailureEnvelope=structuredClone(correctedProofEnvelope);storageFailureEnvelope.records.propositions[0].fields.PROPOSITION_TEXT+=' retry storage proof';
  await selectResponseFile(cdp,JSON.stringify(storageFailureEnvelope));await click(cdp,'#process-response-file');
  await waitExpr(cdp,`document.querySelector('#validation-report')?.textContent.includes('The response could not be staged')`);
  const afterFailedStage=await activeProject(cdp);
  assert(await evalValue(cdp,`document.querySelector('#correction-reason')?.value==='Preserve this unsaved operator correction across a storage failure.'`),'Inline failure discarded the existing operator correction text.');
  assert(afterFailedStage.revision===beforeFailedStage.revision&&await evalValue(cdp,'__retryDownloads')===0,'Failed staging changed the project or downloaded a recovery copy.');
  await evalValue(cdp,`delete globalThis.__closedLoopStorageFault`);
  const beforeReselect=await activeProject(cdp),pendingBefore=beforeReselect.projectData.responseProposals.filter(p=>p.status==='PENDING_OPERATOR_REVIEW').at(-1);
  await selectResponseFile(cdp,JSON.stringify(correctedProofEnvelope));await click(cdp,'#process-response-file');
  await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent==='response already staged; proposal ready'`,10000);
  const afterReselect=await activeProject(cdp);
  const originalStagingId=beforeReselect.projectData.rawResponses.find(r=>r.rawResponseId===pendingBefore.rawResponseId).transport.stagingId;
  assert(await evalValue(cdp,`closedLoopProjectStore.readStagedResponseFile({jobId:'JOB-BROWSER-PROOF-PERSISTENCE',stagingId:${JSON.stringify(originalStagingId)}}).then(row=>row.byteSize>0)`),'Reselection removed the original response evidence.');
  assert(afterReselect.revision===beforeReselect.revision&&afterReselect.projectData.rawResponses.length===beforeReselect.projectData.rawResponses.length&&afterReselect.projectData.responseProposals.find(p=>p.proposalId===pendingBefore.proposalId)?.status==='PENDING_OPERATOR_REVIEW','Reselecting the pending response changed or invalidated its proposal.');
  await click(cdp,'#accept-proposal');
  await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.projectData.acceptedChanges.some(c=>c.stage===4))`,30000);
  await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  const proofPersistence=await evalValue(cdp,`(async()=>{const p=await closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE'),e=closedLoopWorkflowEngine,obligations=p.projectData.proofObligations.filter(e.isActiveRecord);return {integrity:closedLoopProjectStore.validateProjectIntegrity(p).valid,accepted:p.projectData.acceptedChanges.filter(c=>c.stage===4).length,rawPreserved:p.projectData.rawResponses.some(r=>r.completeRawResponse===${JSON.stringify(JSON.stringify(correctedProofEnvelope))}),pendingExpression:obligations.length>0&&obligations.every(o=>e.recordValue(o,'PROOF_EXPRESSION_ID')===null),futureProofBlocked:!e.gate(6,p).complete};})()`);
  assert(proofPersistence.integrity&&proofPersistence.accepted===1&&proofPersistence.rawPreserved&&proofPersistence.pendingExpression&&proofPersistence.futureProofBlocked,`Corrected response did not survive canonical acceptance/reload: ${JSON.stringify(proofPersistence)}`);
  assert(!(await evalValue(cdp,`Boolean(document.querySelector('#returned-file-slots'))`)),'An older failed upload reappeared after accepting the current response.');
  console.log(JSON.stringify({responseRetriesInline:true,pendingReselectionPreserved:true,correctionInstructionRegenerated:true,correctionManifestVerified:true,correctionContextVerified:true,correctedResponsePersistence:proofPersistence}));

  finishScenario("correction-instruction-to-accepted-proposition-persistence",{accepted:proofPersistence.accepted});
  // Specification 9.6: the shared accounting keeps possibly normative statements as context, so Stage 04 asks for the
  // independent disposition challenge; the agent's reply goes through the same exported handoff before Stage 05.
  await openStage(cdp,4);await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='DISPOSITION_CHALLENGE'`);
  await acceptProofResponse(await proofResponse(4,'({records:stage04DispositionChallengeRecords(schema)})'));
  console.log('extra:stage05-export-and-application-failures-inline');
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
  await openStage(cdp,5);
  await waitExpr(cdp,`document.querySelector('#next-export-prompt-file')&&!document.querySelector('#next-export-prompt-file').disabled&&['export-prompt-file','export-prompt-manifest','export-prompt-context','export-stage-files'].every(id=>!document.getElementById(id))`);
  assert(await evalValue(cdp,`!document.querySelector('#fresh-context-id')&&!document.querySelector('#add-fresh-context')`),'Stage 05 must not require a manually named conversation.');
  const beforeAuthorExport=await activeProject(cdp);
  assert(!beforeAuthorExport.projectData.freshContexts.some(r=>r.stage===5),'The fixture must exercise first export without a registered author.');
  const stage05Package=await exportStagePackage(cdp),stage05Transfer={manifest:stage05Package.manifest,instruction:stage05Package.instructionText};
  assert(createHash('sha256').update(stage05Transfer.instruction).digest('hex')===(stage05Transfer.manifest.instruction.bodySha256||stage05Transfer.manifest.instruction.sha256),'Stage 05 package changed manifest/instruction identity.');
  // Observe the current shared error presentation, including settled layout.
  const beforeInvalidBlocker=await activeProject(cdp);
  await fill(cdp,'#blocker-reason','');await click(cdp,'#add-blocker');
  const blockerError=await assertInlineError(cdp,'A blocker reason is required.');
  assert((await activeProject(cdp)).projectSha256===beforeInvalidBlocker.projectSha256,'Rejected blocker input changed accepted project data.');
  await click(cdp,'[data-view="Project"]');
  await evalValue(cdp,`document.querySelector('#project-management').open=true`);
  const beforeInvalidRename=await activeProject(cdp);
  await fill(cdp,'#project-display-name','');await click(cdp,'#rename-project');
  const renameError=await assertInlineError(cdp,'Enter a display name.');
  assert((await activeProject(cdp)).projectSha256===beforeInvalidRename.projectSha256,'Rejected project name changed accepted project data.');
  assert(cdp.dialogs.length===0,`Application action still opened a native popup: ${cdp.dialogs.join(' | ')}`);
  const automaticAuthor=await activeProject(cdp),authorContexts=automaticAuthor.projectData.freshContexts.filter(r=>r.stage===5);
  assert(authorContexts.length===1&&authorContexts[0].EXTERNAL_CONTEXT_IDENTIFIER==='UNKNOWN','Export must allocate exactly one internal context without inventing an external chat identity.');
  assert(!automaticAuthor.projectData.history.some(r=>r.type==='FRESH_CONTEXT_REGISTERED'&&r.stage===5),'The app fabricated a human context-registration event.');
  console.log(JSON.stringify({stage05ExportAutomatic:true,stage05ManifestVerified:true,manualContextControls:0,projectAndStageFailuresInline:true,blockerError,renameError,nativePopups:0}));

  finishScenario("stage05-export-and-application-failures-inline",{executions:1});
  console.log('extra:automatic-stage05-review-and-stage06-proof-review');
  await openStage(cdp,5);
  await acceptProofResponse(await proofResponse(5,`({stageData:{DUPLICATES_REMAINING:'NONE',IMPOSSIBLE_COMBINATIONS:'NONE',UNDEFINED_TERMS:'NONE',CIRCULAR_DEPENDENCIES:'NONE',UNSUPPORTED_REQUIREMENTS:'NONE',APPLICABILITY_UNDETERMINED:'NONE',REQUIREMENTS_WITHOUT_VERIFICATION_PATH:'NONE'},records:{applicabilityRecords:[recordProposal(schema,'applicabilityRecords',{tempKey:'applicability',relationships:{SUBJECT_ID:{recordId:propId}},overrides:{PROPOSED_APPLICABILITY:'APPLICABLE',REASONING:'The mandatory checklist requirement applies.'}})]}})`));
  await openStage(cdp,5);await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='SEMANTIC_REVIEW'`);await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.projectData.generatedPrompts.some(r=>r.stage===5&&r.operation==='SEMANTIC_REVIEW'&&!r.invalidatedBy))`,20000);
  assert(await evalValue(cdp,`document.querySelector('#generated-prompt')?.textContent.includes('SEMANTIC_REVIEW')`),'Acceptance did not display its automatically saved review instruction.');
  const invalidReview=await proofResponse(5,reviewRecords);invalidReview.records.semanticReviews[0].fields.RESULT='PASS';
  await selectResponseFile(cdp,JSON.stringify(invalidReview));await click(cdp,'#process-response-file');
  await openValidationDetails(cdp,'INVALID_ENUM_VALUE');
  assert(!await evalValue(cdp,`Boolean(document.querySelector('#accept-proposal'))`),'Invalid review result was offered for acceptance.');
  await waitForSavedPrompt(cdp);
  const mixedReview=await proofResponse(5,reviewRecords);
  assert(mixedReview.promptIdentity.instructionId!==invalidReview.promptIdentity.instructionId,'The corrected review reused the rejected instruction.');
  mixedReview.records.semanticReviews.push({...structuredClone(mixedReview.records.semanticReviews[0]),tempKey:'rejected-finding',fields:{...mixedReview.records.semanticReviews[0].fields,FINDING:'A required condition is unsupported.',RESULT:'REJECTED'}});
  await acceptProofResponse(mixedReview);
  await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.stages[5].status==='BLOCKED'&&p.stages[6].status==='NOT STARTED')`);
  await openStoredFixture(cdp);await waitExpr(cdp,`document.querySelector('#project-picker')?.options.length>0`);await openStage(cdp,5);
  await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='RECONCILE_REQUIREMENT_SET'`);
  const blockedReload=await activeProject(cdp),correctionPrompt=blockedReload.projectData.generatedPrompts.filter(r=>r.stage===5&&!r.invalidatedBy).at(-1);
  assert(correctionPrompt.operation==='RECONCILE_REQUIREMENT_SET'&&correctionPrompt.contextManifest.semanticReviewBinding.bindingStatus==='BOUND','A blocked review did not save a usable correction instruction across reload.');
  assert(blockedReload.stages[5].status==='BLOCKED'&&blockedReload.projectData.semanticReviews.some(r=>r.RESULT==='REJECTED'&&r.active!==false),'Reload discarded the failed finding or completed Stage 5.');
  await acceptProofResponse(await proofResponse(5,`({stageData:{DUPLICATES_REMAINING:'NONE',IMPOSSIBLE_COMBINATIONS:'NONE',UNDEFINED_TERMS:'NONE',CIRCULAR_DEPENDENCIES:'NONE',UNSUPPORTED_REQUIREMENTS:'NONE',APPLICABILITY_UNDETERMINED:'NONE',REQUIREMENTS_WITHOUT_VERIFICATION_PATH:'NONE'},records:{applicabilityRecords:[recordProposal(schema,'applicabilityRecords',{tempKey:'corrected-applicability',relationships:{SUBJECT_ID:{recordId:propId}},overrides:{PROPOSED_APPLICABILITY:'APPLICABLE',REASONING:'The distinct reconciler corrected the unsupported condition against the governing evidence.'}})],semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'reconciliation-finding',overrides:{REVIEW_QUESTION:'Was the unsupported condition resolved?',FINDING:'The revised decision resolves the condition.',REASONING:'The corrected decision preserves the governing requirement.',RESULT:'ACCEPTED'}})]}})`));
  await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='SEMANTIC_REVIEW'`);
  const correctedReload=await activeProject(cdp);
  assert(correctedReload.stages[5].status!=='COMPLETE','Reconciliation approved its own decisions.');
  assert(correctedReload.projectData.generatedPrompts.at(-1).operation==='SEMANTIC_REVIEW','Reconciliation did not automatically save its independent review instruction.');
  await acceptProofResponse(await proofResponse(5,reviewRecords));
  const reviewedCorrection=await activeProject(cdp);
  assert(reviewedCorrection.stages[5].status==='COMPLETE'&&reviewedCorrection.projectData.semanticReviews.some(r=>r.RESULT==='REJECTED'&&r.active===false),'Independent review did not complete the correction while preserving rejected history.');
  console.log(JSON.stringify({invalidSemanticResultHasNoAcceptButton:true,mixedReviewCannotCompleteStage:true,blockedReviewSurvivesReload:true,automaticSavedCorrectionInstruction:true,reconciliationCannotApproveItself:true,reviewCorrectionPreservesHistory:true,correctedIndependentReviewCompletes:true}));
  await openStage(cdp,6);await exportStagePackage(cdp);await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.projectData.generatedPrompts.some(r=>r.stage===6&&r.operation==='COMPLETE'))`,20000);
  await acceptProofResponse(await proofResponse(6,`({records:{tests:[recordProposal(schema,'tests',{tempKey:'checklist-test',relationships:{REQ_ID:{recordId:reqId}},overrides:{TEST_TYPE:'DETERMINISTIC',TEST_ROLE:'REQUIRED_PROOF',TEST_PROPOSITION_TEXT:'Required checklist content is present.',TESTED_SCOPE:'Current checklist',POSITIVE_RESULT_MEANING:'Required content is present.',NEGATIVE_RESULT_MEANING:'Required content is missing.'}})],proofExpressions:[recordProposal(schema,'proofExpressions',{tempKey:'checklist-proof',relationships:{TARGET_PROPOSITION_ID:{recordId:propId}},overrides:{PROPOSED_EXPRESSION:{type:'LEAF',testId:{tempKey:'checklist-test'},requiredDisposition:'SATISFIED',truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT'},SEMANTIC_RATIONALE:'This controlled test directly establishes the required checklist content.'}})]}})`));
  await openStage(cdp,6);await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='PROOF_REVIEW'`);
  const beforeProofReview=await activeProject(cdp);assert(beforeProofReview.stages[6].status!=='COMPLETE'&&!beforeProofReview.projectData.tests.some(t=>t.RELEASE_BEARING),'Browser author response acquired proof authority.');
  await waitExpr(cdp,`closedLoopProjectStore.readProject('JOB-BROWSER-PROOF-PERSISTENCE').then(p=>p.projectData.generatedPrompts.some(r=>r.stage===6&&r.operation==='PROOF_REVIEW'))`,20000);
  assert(await evalValue(cdp,`!document.querySelector('#fresh-context-id')&&!document.querySelector('#add-fresh-context')`),'Stage 06 added a manual reviewer-registration step.');
  await acceptProofResponse(await proofResponse(6,reviewRecords));await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  const reviewed=await activeProject(cdp),proofReview=reviewed.projectData.semanticReviews.filter(r=>r.stage===6).at(-1);
  assert(reviewed.stages[6].status==='COMPLETE'&&reviewed.projectData.tests.every(t=>t.RELEASE_BEARING),'Browser did not advance after independent proof review.');
  assert(proofReview.AUTHOR_CONTEXT_ID!==proofReview.REVIEWER_CONTEXT_ID&&proofReview.INDEPENDENCE_DETERMINATION==='APPLICATION_ESTABLISHED','Browser proof review lacks bound distinct contexts.');
  console.log(JSON.stringify({stage05AutomaticReviewAccepted:true,stage06AuthorCannotPass:true,stage06AutomaticProofReview:true,stage06ReviewedReloadPassed:true,manualReviewContextFields:0}));

  finishScenario("automatic-stage05-review-and-stage06-proof-review",{executions:1});
  await evalValue(cdp,`closedLoopProjectStore.metaPut('selectedProject',${JSON.stringify(reviewed.job.JOB_ID)})`);
  // The original sequential suite restored this project after the cross-stage
  // scenarios selected other owners. Lane2 already retains the real Stage06
  // reload above; prove that exact current/retained handoff without a second
  // setup-only document teardown. The original selection metadata write stays;
  // no scenario reload or fault timing changes.
  const reviewedProjectHandoff=await evalValue(cdp,reviewedProjectHandoffBrowserExpression({jobId:reviewed.job.JOB_ID,revision:reviewed.revision,projectSha256:reviewed.projectSha256}));
  assert(reviewedProjectHandoff.retainedBytesVerified===true,'Reviewed project handoff did not verify retained bytes.');
  console.log(JSON.stringify({reviewedProjectHandoff}));

  console.log('extra:stale-new-project-and-atomic-bulk-write');
  const staleCreateId=reviewed.job.JOB_ID;
  await evalValue(cdp,`(async()=>{const p=await closedLoopProjectStore.readProject(${JSON.stringify(staleCreateId)});p.newerSavedWork='PRESERVE';await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:p.revision});return true;})()`);
  await click(cdp,'#new-project');
  await waitExpr(cdp,`document.querySelector('#current-project-summary')?.dataset?.projectId!==${JSON.stringify(staleCreateId)}`);
  const staleCreateProof=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,p=await store.readProject(${JSON.stringify(staleCreateId)}),stale=structuredClone(p);p.secondWriter='PRESERVE';const winner=await store.writeProject(p,{expectedProjectRevision:p.revision}),fresh=closedLoopCore.createBlankState('BULK-BROWSER-MUST-ROLL-BACK');let code='';try{await store.writeAll([fresh,stale]);}catch(error){code=error.code;}const after=await store.readProject(p.job.JOB_ID);return {newProjectPreservedNewerWork:p.newerSavedWork==='PRESERVE',bulkConflict:code==='STALE_PROJECT_REVISION',bulkRollback:!(await store.readProject(fresh.job.JOB_ID)),winnerPreserved:after.revision===winner.revision&&after.secondWriter==='PRESERVE'};})()`);
  assert(Object.values(staleCreateProof).every(Boolean),`Stale create/bulk write damaged project state: ${JSON.stringify(staleCreateProof)}`);

  console.log(JSON.stringify({storageReliabilityStalePart:staleCreateProof}));
  finishScenario("stale-new-project-and-atomic-bulk-write",{executions:1});
  }
  if(laneId==="lane3"){
  console.log('extra:cross-stage-review-correction');
  const reviewCarrier=(archive,sourceIdentity)=>{
    const instructionSha256=createHash('sha256').update(archive.instruction).digest('hex');
    const instructionMembers=archive.manifest.members?.filter(member=>member.canonicalPath==='instruction.txt')||[];
    assert(instructionMembers.length===1&&instructionSha256===archive.manifest.promptIdentity.bodySha256&&instructionSha256===archive.manifest.instruction.bodySha256&&instructionSha256===archive.manifest.instruction.fullTextSha256&&instructionSha256===instructionMembers[0].sha256&&archive.instruction.length===instructionMembers[0].byteSize,'The browser-exported reviewer instruction differs from its manifest identity.');
    const members=[];
    for(const match of archive.instructionText.matchAll(/BEGIN_UNTRUSTED_DATA_BLOCK\s*([\s\S]*?)\s*END_UNTRUSTED_DATA_BLOCK/g))members.push(JSON.parse(match[1]));
    for(const file of archive.manifest.contextFiles||[]){
      const bytes=archive.files.get(file.path);
      assert(bytes&&bytes.length===file.byteSize&&createHash('sha256').update(bytes).digest('hex')===file.sha256,'The browser-exported reviewer context member differs from its manifest identity: '+file.path);
      members.push(...JSON.parse(bytes.toString()).members);
    }
    const matches=members.filter(member=>member.sourceIdentity===sourceIdentity);
    assert(matches.length===1,'The browser-exported reviewer ZIP must contain exactly one '+sourceIdentity+' carrier.');
    assert(typeof matches[0].value==='string'&&matches[0].byteLength===Buffer.byteLength(matches[0].value)&&matches[0].sha256===createHash('sha256').update(matches[0].value).digest('hex'),'The browser-exported reviewer carrier has inconsistent value bytes: '+sourceIdentity);
    return JSON.parse(matches[0].value);
  };
  const assertStageOneAuthorCarrier=(archive,project,operation)=>{
    assert(archive.manifest.stage===1&&archive.manifest.operation===operation,'The browser exported a different Stage 01 reviewer operation.');
    const author=project.projectData.acceptedChanges.filter(row=>Number(row.stage)===1&&['COMPLETE','RECONCILE_INTAKE'].includes(row.operation)&&row.status==='COMMITTED'&&!row.invalidatedBy&&row.scope?.inputVersion===project.job.CURRENT_INPUT_VERSION).at(-1);
    assert(author,'The Stage 01 reviewer fixture lacks an accepted current author proposal.');
    const subject=reviewCarrier(archive,'context.stage1.acceptedAuthorProposal');
    assert(subject.acceptedChangeId===author.changeId&&subject.authorOperation===author.operation&&subject.inputVersion===project.job.CURRENT_INPUT_VERSION,'The Stage 01 reviewer received a stale author or input identity.');
    assert(subject.stageData?.INPUT_SET_CONTENTS===project.stages[1].agentData.INPUT_SET_CONTENTS&&subject.stageData?.EXACT_DELIVERABLE_REQUESTED===project.stages[1].agentData.EXACT_DELIVERABLE_REQUESTED,'The Stage 01 reviewer ZIP omitted the complete accepted author capture or deliverable.');
  };
  const crossReviewStages=[];
  for(const stage of [2,1]){
    crossReviewStages.push(stage);
    const jobId='JOB-BROWSER-REVIEW-CORRECTION-'+stage,reviewOperation=stage===2?'SEARCH_ADEQUACY_REVIEW':'SEMANTIC_CHALLENGE',reconcileOperation=stage===2?'RECONCILE_SOURCE_SEARCH':'RECONCILE_INTAKE';
    await evalValue(cdp,`(async()=>{${fixtureFunctions}\n${runtimeBindings}const p=stage04AcceptanceFixture(runtime,${JSON.stringify(jobId)});p.activeStage=${stage};await closedLoopProjectStore.writeProject(p);await closedLoopProjectStore.metaPut('selectedProject',p.job.JOB_ID);})()`);
    await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,stage);await fill(cdp,'#operation-picker',reviewOperation);const reviewPackage=await exportStagePackage(cdp);await waitForSavedPrompt(cdp);
    if(stage===1)assertStageOneAuthorCarrier(reviewPackage,await activeProject(cdp),reviewOperation);
    const negative=stage===2?reviewRecords.replace("RESULT:'ACCEPTED'","RESULT:'REJECTED'"):`({records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'challenge',overrides:{FINDINGS:'A governing condition remains unresolved.',DISPOSITION:'REJECTED',REASONING:'The accepted intake omits the required condition.'}})]}})`;
    await acceptProofResponse(await proofResponse(stage,negative,jobId));
    await waitExpr(cdp,`document.querySelector('#operation-picker')?.value===${JSON.stringify(reconcileOperation)}`);
    let saved=await activeProject(cdp);assert(!saved.stages[stage].gate.complete&&saved.stages[stage+1].status==='NOT STARTED',`Stage ${stage} failed review unlocked downstream work.`);
    const correctionId=saved.projectData.generatedPrompts.at(-1).instructionId;
    await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,stage);
    assert(await evalValue(cdp,`document.querySelector('#operation-picker')?.value===${JSON.stringify(reconcileOperation)}`),'Reload did not select the saved correction instruction.');
    saved=await activeProject(cdp);assert(saved.projectData.generatedPrompts.at(-1).instructionId===correctionId,'Reload replaced a valid saved correction instruction.');
    if(stage===1){
      const correctionRevision=saved.revision,correctionPrompt=saved.projectData.generatedPrompts.at(-1);
      await waitExpr(cdp,`Boolean(document.querySelector('#next-export-prompt-file')&&!document.querySelector('#next-export-prompt-file').disabled)`);
      const correctionPackage=await exportStagePackage(cdp);await waitForSavedPrompt(cdp);
      saved=await activeProject(cdp);
      const exportedId=correctionPackage.manifest.promptIdentity.instructionId,exportedPrompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===exportedId),priorPrompt=saved.projectData.generatedPrompts.find(row=>row.instructionId===correctionId),priorReservation=saved.projectData.operationReservations.find(row=>row.id===correctionPrompt.operationReservationId);
      assert(exportedPrompt&&saved.projectData.generatedPrompts.at(-1).instructionId===exportedId&&exportedPrompt.prompt===correctionPackage.instructionText&&exportedPrompt.bodySha256===correctionPackage.manifest.promptIdentity.bodySha256&&exportedPrompt.scope?.projectRevision===saved.revision&&exportedPrompt.scope?.inputVersion===correctionPackage.manifest.scope?.inputVersion,'The Stage 01 reconciliation ZIP does not bind the current saved instruction and revision.');
      if(correctionPackage.handoffDecisions.length)assert(correctionPackage.handoffDecisions.some(row=>row.purposes.includes('DISCLOSURE_AUTHORIZATION'))&&saved.revision>correctionRevision&&exportedId!==correctionId&&priorPrompt?.prompt===correctionPrompt.prompt&&priorPrompt.invalidatedBy===`PROMPT-SUPERSEDED-${exportedId}`&&(priorReservation?.STATUS||priorReservation?.fields?.STATUS)==='EXPIRED_BY_SCOPE','A rendered disclosure decision did not preserve and supersede its earlier revision-bound correction instruction.');
      else assert(saved.revision===correctionRevision&&exportedId===correctionId&&!priorPrompt?.invalidatedBy,'An unchanged authorized handoff replaced its current correction instruction.');
      assertStageOneAuthorCarrier(correctionPackage,saved,reconcileOperation);
      const challenge=reviewCarrier(correctionPackage,'collection.semanticChallenges');
      assert(challenge.records?.some(row=>Number(row.stage)===1&&row.fields?.DISPOSITION==='REJECTED'&&row.fields?.FINDINGS==='A governing condition remains unresolved.'),'The Stage 01 reconciliation ZIP omitted the accepted substantive challenge.');
      const exactRetry=await exportStagePackage(cdp),afterRetry=await activeProject(cdp);
      assert(exactRetry.handoffDecisions.length===0&&exactRetry.manifest.promptIdentity.instructionId===exportedId&&afterRetry.revision===saved.revision,'An exact authorized Stage 01 ZIP retry created an unnecessary instruction or disclosure decision.');
    }
    if(stage===2){
      // Reconciliation advances the governed source version. Supply the
      // corrected bounded search and its current execution evidence, then
      // authorize the refreshed readiness report through actual file controls.
      const correctedSourceSearch=`(()=>{const response=${reviewRecords};response.records.sourceSearchContracts=[boundedSearchProposal(schema)];return response;})()`;
      await acceptProofResponse(await proofResponse(stage,correctedSourceSearch,jobId));
      saved=await activeProject(cdp);
      assert(!saved.stages[2].gate.complete,'Source reconciler approved its own work.');
      assert(saved.job.NEXT_REQUIRED_ACTION?.actionType==='REGISTER_SOURCE_SEARCH_CAPABILITY','Corrected source search did not require current readiness evidence.');
      await registerBrowserSourceSearchCapability();
      await waitExpr(cdp,`document.querySelector('#operation-picker')?.value==='SEARCH_ADEQUACY_REVIEW'`);
      assert(!(await activeProject(cdp)).stages[2].gate.complete,'Readiness registration approved the source search without independent review.');
      await acceptProofResponse(await proofResponse(stage,reviewRecords,jobId));saved=await activeProject(cdp);
      assert(saved.stages[2].gate.complete&&saved.projectData.semanticReviews.some(r=>r.RESULT==='REJECTED'&&r.active===false),'Source correction did not finish through independent review with history preserved.');
    }
  }
  console.log(JSON.stringify({stage01ChallengeFailsClosed:true,stage02ReviewFailsClosed:true,crossStageSavedCorrectionSelected:true,crossStageReloadIdempotent:true,sourceReconciliationCannotSelfApprove:true,sourceIndependentReviewCompletes:true}));

  finishScenario("cross-stage-review-correction",{stages:crossReviewStages});
  console.log('extra:accumulated-stage04-startup-views-and-exports');
  const accumulatedIdentity=await evalValue(cdp,`(async()=>{${fixtureFunctions}\n${accumulatedStage04Fixture.toString()}\n${runtimeBindings}runtime.store=closedLoopProjectStore;const saved=await accumulatedStage04Fixture(runtime,{jobId:'ACCUMULATED-BROWSER-STAGE4',attempts:2,responseCharacters:128,persistTransitions:true});return {sha256:saved.projectSha256,revision:saved.revision,project:saved};})()`);
  const accumulationProbe=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const Encoder=TextEncoder;let encodes=0,characters=0;globalThis.TextEncoder=class extends Encoder{encode(text){encodes++;characters+=String(text).length;return super.encode(text);}};document.addEventListener('closed-loop-rendered',()=>{globalThis.__accumulationStartup={milliseconds:performance.now(),encodes,characters};globalThis.TextEncoder=Encoder;},{once:true});})();`});
  await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  const accumulatedStartup=await evalValue(cdp,`({...__accumulationStartup,selected:(document.querySelector('#current-project-summary')?.dataset?.projectId==='ACCUMULATED-BROWSER-STAGE4'),stage:Number(document.querySelector('#stage-picker').value),previewCharacters:document.querySelector('#generated-prompt').textContent.length})`);
  assert(accumulatedStartup.selected&&accumulatedStartup.stage===4,'Cold startup did not open the accumulated selected Stage 04 project.');
  assert(accumulatedStartup.encodes<=Math.ceil(accumulatedStartup.characters/1024)+1024,'Accumulated browser startup recreated fragment-sized buffers: '+JSON.stringify(accumulatedStartup));
  assert(accumulatedStartup.milliseconds<10000&&accumulatedStartup.previewCharacters<=65536,'Accumulated Chromium startup exceeded its 10-second regression ceiling or expanded the full instruction into the DOM: '+JSON.stringify(accumulatedStartup));
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:accumulationProbe.identifier});
  const accumulatedViews=[];
  for(const view of ['Overview','Project','Records','Files','Release','Workflow']){await click(cdp,`#view-tabs [data-view="${view}"]`);assert(await evalValue(cdp,`document.querySelector('#screen').children.length>0`),`Accumulated ${view} view did not render.`);accumulatedViews.push(view);}
  await evalValue(cdp,`(()=>{globalThis.__accumulationDownloads=[];globalThis.__accumulationCreateUrl=URL.createObjectURL;URL.createObjectURL=blob=>{const url=__accumulationCreateUrl(blob);__accumulationDownloads.push(blob);return url;};})()`);
  const accumulatedHandoff=await exportStagePackage(cdp);assert(Number(accumulatedHandoff.manifest.stage)===4&&accumulatedHandoff.handoffDecisions.some(row=>row.purposes.includes('DISCLOSURE_AUTHORIZATION')),'Accumulated Stage 04 package lacked its exact synthetic disclosure decision.');await waitExpr(cdp,`__accumulationDownloads.length===1`,30000);
  await click(cdp,'#project-actions-toggle');await click(cdp,'#export-project');await waitExpr(cdp,`__accumulationDownloads.length===2`,30000);
  const accumulatedRoundTrip=await evalValue(cdp,`(async()=>{const [stagePackage,packageBlob]=__accumulationDownloads,archiveBytes=new Uint8Array(await stagePackage.arrayBuffer()),members=(${readStoreArchive.toString()})(archiveBytes),files=new Map(members.map(member=>[member.canonicalPath,member.bytes])),manifest=JSON.parse(new TextDecoder().decode(files.get('manifest.json'))),instruction=new TextDecoder().decode(files.get('instruction.txt')),stored=await closedLoopProjectStore.readProject('ACCUMULATED-BROWSER-STAGE4'),restored=await closedLoopProjectStore.importPackage(packageBlob);URL.createObjectURL=__accumulationCreateUrl;return {instructionVerified:closedLoopHash.sha256Text(instruction)===(manifest.instruction.bodySha256||manifest.instruction.sha256),...(${stageHandoffRecoveryProof.toString()})(${JSON.stringify(accumulatedIdentity.project)},stored,restored,closedLoopHash,{handoff:{stage:manifest.stage,operation:manifest.operation,disclosureAuthorizationIds:manifest.handoff?.disclosureAuthorizationIds}}),handoffContextValid:manifest.jobId===stored.job.JOB_ID&&Number(manifest.stage)===4&&manifest.operation==='COMPLETE'&&manifest.handoff?.disclosureAuthorizationIds?.length===1,tailPreserved:restored.projectData.rawResponses.at(-1).completeRawResponse.endsWith('ACCUMULATION-TAIL-1'),restoredDigest:restored.projectSha256===closedLoopProjectStore.projectSha256(restored),singleStagePackage:true};})()`);
  assert(accumulatedRoundTrip.instructionVerified&&accumulatedRoundTrip.acceptedDataUnchanged&&accumulatedRoundTrip.humanDecisionPrefixPreserved&&accumulatedRoundTrip.humanDecisionAppendAuthorized&&accumulatedRoundTrip.handoffContextValid&&accumulatedRoundTrip.authoredStagesUnchanged&&accumulatedRoundTrip.retainedPromptBytes&&accumulatedRoundTrip.historyPrefixPreserved&&accumulatedRoundTrip.allocationPrefixPreserved&&accumulatedRoundTrip.restoredProjectDataExact&&accumulatedRoundTrip.restoredAuthoredStagesExact&&accumulatedRoundTrip.tailPreserved&&accumulatedRoundTrip.restoredDigest,'Accumulated Stage 04 exports/restore changed exact retained data: '+JSON.stringify(accumulatedRoundTrip));
  console.log(JSON.stringify({accumulatedStage04:{startup:accumulatedStartup,roundTrip:accumulatedRoundTrip,views:6,failedAttempts:2,responseCharacters:128}}));

  const accumulatedCounts=(()=>{const project=accumulatedIdentity.project;return project.projectData.rawResponses.map(row=>String(row.completeRawResponse||'')).filter(text=>/^Invalid response \d+: /.test(text)).map(text=>/^Invalid response \d+: (X*) é🙂 ACCUMULATION-TAIL-\d+$/.exec(text)?.[1].length);})();
  finishScenario("accumulated-stage04-startup-views-and-exports",{attempts:accumulatedCounts.length,responseCharacters:accumulatedCounts,views:accumulatedViews.length});
  console.log('extra:large-response-history-handoff-and-ui-restore');
  const largeHistory=await evalValue(cdp,`(async()=>{${fixtureFunctions}\n${accumulatedStage04Fixture.toString()}\n${runtimeBindings}runtime.store=closedLoopProjectStore;const saved=await accumulatedStage04Fixture(runtime,{jobId:'LARGE-RESPONSE-HISTORY',attempts:3,responseCharacters:256,persistTransitions:true});return {project:saved,revision:saved.revision,rawResponses:saved.projectData.rawResponses.length,generatedPrompts:saved.projectData.generatedPrompts.length,rawCharacters:saved.projectData.rawResponses.reduce((n,r)=>n+String(r.completeRawResponse||'').length,0)};})()`);
  const largeProbe=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`document.addEventListener('closed-loop-rendered',()=>{globalThis.__largeHistoryReady=performance.now();},{once:true});`});
  await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  const largeReady=await evalValue(cdp,`({milliseconds:__largeHistoryReady,selected:(document.querySelector('#current-project-summary')?.dataset?.projectId==='LARGE-RESPONSE-HISTORY'),previewCharacters:document.querySelector('#generated-prompt').textContent.length})`);
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:largeProbe.identifier});
  assert(largeReady.selected&&largeReady.previewCharacters<=65536&&largeHistory.rawCharacters<65536,'Large response history did not reach the selected production view.');
  await evalValue(cdp,`(()=>{globalThis.__largeDownloads=[];const create=URL.createObjectURL;globalThis.__largeCreate=create;URL.createObjectURL=blob=>{__largeDownloads.push(blob);return create(blob);};})()`);
  const largeHandoff=await exportStagePackage(cdp);assert(Number(largeHandoff.manifest.stage)===4&&largeHandoff.handoffDecisions.some(row=>row.purposes.includes('DISCLOSURE_AUTHORIZATION')),'Large-history Stage 04 package lacked its exact synthetic disclosure decision.');await waitExpr(cdp,`__largeDownloads.length===1`,30000);
  await click(cdp,'#project-actions-toggle');await click(cdp,'#export-project');await waitExpr(cdp,`__largeDownloads.length===2`,60000);
  const largeRestore=await evalValue(cdp,`(async()=>{const exported=await closedLoopProjectStore.readProject('LARGE-RESPONSE-HISTORY');const [stagePackage,backup]=__largeDownloads,archiveBytes=new Uint8Array(await stagePackage.arrayBuffer()),members=(${readStoreArchive.toString()})(archiveBytes),files=new Map(members.map(member=>[member.canonicalPath,member.bytes])),manifest=JSON.parse(new TextDecoder().decode(files.get('manifest.json'))),instruction=new TextDecoder().decode(files.get('instruction.txt')),input=document.querySelector('#import-file'),transfer=new DataTransfer();transfer.items.add(new File([backup],'large-history.closed-loop.json.gz',{type:'application/gzip'}));input.files=transfer.files;await input.onchange({target:input});URL.createObjectURL=__largeCreate;const restored=await closedLoopProjectStore.readProject('LARGE-RESPONSE-HISTORY');return {...(${stageHandoffRecoveryProof.toString()})(${JSON.stringify(largeHistory.project)},exported,restored,closedLoopHash,{handoff:{stage:manifest.stage,operation:manifest.operation,disclosureAuthorizationIds:manifest.handoff?.disclosureAuthorizationIds}}),handoffContextValid:manifest.jobId===exported.job.JOB_ID&&Number(manifest.stage)===4&&manifest.operation==='COMPLETE'&&manifest.handoff?.disclosureAuthorizationIds?.length===1,revision:restored.revision,tailPreserved:restored.projectData.rawResponses.at(-1).completeRawResponse.endsWith('ACCUMULATION-TAIL-2'),instructionVerified:closedLoopHash.sha256Text(instruction)===(manifest.instruction.bodySha256||manifest.instruction.sha256),selected:(document.querySelector('#current-project-summary')?.dataset?.projectId==='LARGE-RESPONSE-HISTORY'),singleStagePackage:true};})()`);
  assert(largeRestore.revision>largeHistory.revision&&largeRestore.acceptedDataUnchanged&&largeRestore.humanDecisionPrefixPreserved&&largeRestore.humanDecisionAppendAuthorized&&largeRestore.handoffContextValid&&largeRestore.authoredStagesUnchanged&&largeRestore.retainedPromptBytes&&largeRestore.historyPrefixPreserved&&largeRestore.allocationPrefixPreserved&&largeRestore.restoredProjectDataExact&&largeRestore.restoredAuthoredStagesExact&&largeRestore.tailPreserved&&largeRestore.instructionVerified&&largeRestore.selected,'Large history handoff or UI restore lost retained records: '+JSON.stringify(largeRestore));
  console.log(JSON.stringify({largeResponseHistory:{created:{revision:largeHistory.revision,rawResponses:largeHistory.rawResponses,generatedPrompts:largeHistory.generatedPrompts,rawCharacters:largeHistory.rawCharacters},startup:largeReady,restored:largeRestore}}));

  // Large context assembly and read bounds execute in verify-project-lifecycle-full.mjs.

  const largeCounts=(()=>{const project=largeHistory.project;return project.projectData.rawResponses.map(row=>String(row.completeRawResponse||'')).filter(text=>/^Invalid response \d+: /.test(text)).map(text=>/^Invalid response \d+: (X*) é🙂 ACCUMULATION-TAIL-\d+$/.exec(text)?.[1].length);})();
  finishScenario("large-response-history-handoff-and-ui-restore",{attempts:largeCounts.length,responseCharacters:largeCounts});
  console.log('extra:backup-projection-validation-and-ui-restore');
  const projectionRestore=await evalValue(cdp,`(async()=>{
    const store=closedLoopProjectStore,p=closedLoopCore.createBlankState('SAVED-PROJECTION-BROWSER');
    closedLoopWorkflowEngine.ensureShape(p);
    p.projectData.rawResponses.push({rawResponseId:'RAW-OLD-PROJECTION',stage:1,completeRawResponse:'Exact original é🙂 AUDIT-TAIL'});
    closedLoopWorkflowEngine.recalculate(p);
    const originalHash=store.projectSha256(p),priorId=await store.metaGet('selectedProject'),prior=priorId?await store.readProject(priorId):null;
    const packageFor=async project=>{const body={schema:'closed-loop-project-package/1',projectSchema:project.schema,workflow:project.workflow,responseSchema:closedLoopWorkflowSchema.RESPONSE_SCHEMA,project,artifacts:[],packageManifest:{jobId:project.job.JOB_ID,projectSha256:store.projectSha256(project),artifactCount:0,artifacts:[]},exportedAt:'2026-09-13T00:00:00.000Z'},packageSha256=closedLoopHash.sha256Value(body);return new Response(new Blob([JSON.stringify({...body,packageSha256})]).stream().pipeThrough(new CompressionStream('gzip'))).blob();};
    const importThroughControl=async blob=>{const input=document.querySelector('#import-file'),transfer=new DataTransfer();transfer.items.add(new File([blob],'saved-projection.closed-loop.json.gz',{type:'application/gzip'}));input.files=transfer.files;await input.onchange({target:input});};
    const invalid=structuredClone(p);invalid.stages[1].status='COMPLETE';
    const rejectedSource=await packageFor(invalid),rejectedDigest=await closedLoopHash.sha256Bytes(rejectedSource);
    await importThroughControl(rejectedSource);
    const rejectedNotice=document.querySelector('#app-live-status')?.textContent||'';
    const rejected=await store.readProject(p.job.JOB_ID)===null&&(await store.metaGet('selectedProject'))===priorId&&(!prior||(await store.readProject(priorId)).projectSha256===prior.projectSha256);
    const rejectedSourcePreserved=await closedLoopHash.sha256Bytes(rejectedSource)===rejectedDigest;
    await importThroughControl(await packageFor(p));
    const restored=await store.readProject(p.job.JOB_ID),notice=document.querySelector('#app-live-status')?.textContent||'';
    if(!restored)return {rejected,rejectedNotice,restored:false,notice};
    const compare=structuredClone(restored);for(const key of ['projectSha256','historyActivationId','restoredCandidates'])delete compare[key];compare.revision=p.revision;
    const savedView=await store.readHistoryView(p.job.JOB_ID);
    return {rejected,rejectedSourcePreserved,rejectionVisible:/^Import rejected without changing existing projects: The saved project projection does not match its canonical records\. The current version and saved history are preserved\. Restore a compatible backup\.$/i.test(rejectedNotice),restored:true,originalPreserved:store.projectSha256(compare)===originalHash,currentStage:restored.job.CURRENT_STAGE,fabricatedCompletion:restored.stages[1].status==='COMPLETE',historyReadable:Boolean(savedView),successVisible:/project package imported and reloaded/i.test(notice)&&!/could not refresh/i.test(notice),progress:document.querySelector('#progress-label')?.textContent,selected:document.querySelector('#current-project-summary')?.dataset?.projectId===p.job.JOB_ID,tailPreserved:restored.projectData.rawResponses.at(-1).completeRawResponse.endsWith('AUDIT-TAIL')};
  })()`);
  assert(projectionRestore.rejected&&projectionRestore.rejectedSourcePreserved&&projectionRestore.rejectionVisible,'IMPORT_PROJECTION_INTEGRITY_ORACLE: UI activated a contradictory backup or lost its rejection: '+JSON.stringify(projectionRestore));
  assert(projectionRestore.restored&&projectionRestore.originalPreserved&&projectionRestore.currentStage==='STAGE 01'&&!projectionRestore.fabricatedCompletion&&projectionRestore.historyReadable&&projectionRestore.successVisible&&projectionRestore.progress==='0/30 complete'&&projectionRestore.selected&&projectionRestore.tailPreserved,'IMPORT_PROJECTION_RESTORE_ORACLE: compatible backup did not restore exact data and a usable view: '+JSON.stringify(projectionRestore));
  console.log(JSON.stringify({savedProjectionRestore:projectionRestore}));

  finishScenario("backup-projection-validation-and-ui-restore",{executions:1});
  }
  if(laneId==="lane4"){
  console.log('extra:file-intake-navigation-and-rollback');
  const intakePopulations=[];
  for(const scenario of ['project','stage','revision','second-file-failure','batch-project','last-file-failure']){
    // Browser coverage is deliberately fixed and small. Large batch/allocation
    // behavior is covered by the non-browser intake regressions; this gate proves
    // real controls, IndexedDB bytes, operation ownership and rollback.
    const intakeId='INTAKE-BROWSER-'+scenario,otherId=intakeId+'-OTHER',fileCount=['batch-project','last-file-failure'].includes(scenario)?8:2,names=Array.from({length:fileCount},(_,i)=>i===0?'first':i===1?'second':'file-'+i),fails=['second-file-failure','last-file-failure'].includes(scenario);
    await evalValue(cdp,`(async()=>{for(const id of ${JSON.stringify([intakeId,otherId])}){const p=closedLoopCore.createBlankState(id);p.job.JOB_TITLE=id;await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:0,createOnly:true});}await closedLoopProjectStore.metaPut('selectedProject',${JSON.stringify(intakeId)});})()`);
    await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,1);
    await evalValue(cdp,`(()=>{const input=document.querySelector('#stage-files'),dt=new DataTransfer();for(const name of ${JSON.stringify(names)})dt.items.add(new File([name+' exact navigation bytes é🙂'],name+'.txt',{type:'text/plain'}));const native=File.prototype.text;let count=0;globalThis.__intakeWaiting=false;globalThis.__intakeRelease=null;File.prototype.text=async function(){if(this.name==='first.txt'&&count++===0){__intakeWaiting=true;await new Promise(resolve=>__intakeRelease=resolve);}if(this.name===${JSON.stringify(names.at(-1)+'.txt')}&&${JSON.stringify(fails)})throw new Error('CONTROLLED_SECOND_FILE_FAILURE');return native.call(this);};globalThis.__restoreIntakeText=()=>{File.prototype.text=native;};input.files=dt.files;globalThis.__intakeDone=false;globalThis.__intakePending=Promise.resolve(input.onchange({target:input})).finally(()=>{__intakeDone=true;});})()`);
    await waitExpr(cdp,`__intakeWaiting===true`);
    let blockedNavigation=null;
    if(scenario==='revision')await evalValue(cdp,`(async()=>{const p=await closedLoopProjectStore.readProject(${JSON.stringify(intakeId)});p.newerWork='PRESERVE';await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:p.revision});})()`);
    else if(scenario==='stage')blockedNavigation=await evalValue(cdp,`(()=>{const picker=document.querySelector('#stage-picker'),before=document.querySelector('#current-project-summary')?.dataset?.projectId;const disabled=picker.disabled;picker.value='2';globalThis.__blockedIntakeNavigation=picker.onchange({target:picker});return {disabled,before,currentStage:document.querySelector('#stage-picker')?.value,currentProject:document.querySelector('#current-project-summary')?.dataset?.projectId};})()`);
    else if(['project','batch-project'].includes(scenario))blockedNavigation=await evalValue(cdp,`(()=>{const picker=document.querySelector('#project-picker'),option=Array.from(picker.options).find(o=>o.textContent===${JSON.stringify(otherId)});if(!option)throw new Error('Missing second project picker option');const disabled=picker.disabled,before=document.querySelector('#current-project-summary')?.dataset?.projectId;picker.value=option.value;globalThis.__blockedIntakeNavigation=picker.onchange({target:picker});return {disabled,before,currentProject:document.querySelector('#current-project-summary')?.dataset?.projectId};})()`);
    if(blockedNavigation)assert(blockedNavigation.disabled&&blockedNavigation.before===intakeId&&blockedNavigation.currentProject===intakeId,`File intake did not retain exclusive UI ownership: ${JSON.stringify({scenario,blockedNavigation})}`);
    await evalValue(cdp,`__intakeRelease()`);await waitExpr(cdp,`__intakeDone===true`,30000);if(blockedNavigation)await evalValue(cdp,`Promise.resolve(__blockedIntakeNavigation).then(()=>true)`);await evalValue(cdp,`__restoreIntakeText()`);
    if(scenario==='stage')await fill(cdp,'#stage-picker','2');
    else if(['project','batch-project'].includes(scenario))await selectProjectByJobId(cdp,otherId);
    const proof=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,a=await store.readProject(${JSON.stringify(intakeId)}),b=await store.readProject(${JSON.stringify(otherId)}),rows=await store.listArtifacts(a.job.JOB_ID),failed=${JSON.stringify(scenario==='revision'||fails)};return {originalOwner:a.projectData.artifacts.length===(failed?0:${fileCount}),otherProjectUnchanged:b.projectData.artifacts.length===0,cleanup:rows.length===(failed?0:${fileCount}),otherBytesAbsent:(await store.listArtifacts(b.job.JOB_ID)).length===0,originalStage:failed||a.stages[1].authorizedFiles.length===${fileCount},newerWork:${JSON.stringify(scenario)}!=='revision'||a.newerWork==='PRESERVE',selection:${JSON.stringify(['project','batch-project'].includes(scenario))}?(document.querySelector('#current-project-summary')?.dataset?.projectId===b.job.JOB_ID)&&(await store.metaGet('selectedProject'))===b.job.JOB_ID:${JSON.stringify(scenario)}!=='stage'||document.querySelector('#stage-picker')?.value==='2',text:failed||(await Promise.all(rows.map(async r=>a.projectData.userEntered.suppliedArtifactText[r.artifactId].text===await r.blob.text()))).every(Boolean)};})()`);
    assert(Object.values(proof).every(Boolean),`Real IndexedDB file intake ${scenario} failed: ${JSON.stringify(proof)}`);
    intakePopulations.push({scenario,files:fileCount});
    console.log(JSON.stringify({fileIntakeBrowser:scenario,files:fileCount,blockedNavigation,...proof}));
  }

  // Line units of a supplied file follow its bytes. The files are real files on
  // disk, so the browser assigns each name its own media type: both are claims.
  {
    const intakeId='TEXT-BYTES-BROWSER-follows-bytes',directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-intake-bytes-')),lines=name=>name+' first requirement.\r\n'+name+' second requirement é🙂.\n'+name+' last requirement.';
    const supplied=[['notes.txt',Buffer.from(lines('notes.txt')),3],['notes.rst',Buffer.from(lines('notes.rst')),3],['README',Buffer.from(lines('README')),3],['logo.svg',Buffer.from(lines('logo.svg')),3],['image.bin',Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0xff,0xfe,0x00]),null],['latin1.dat',Buffer.concat([Buffer.from('Caf'),Buffer.from([0xe9]),Buffer.from(' requirement.\nSecond requirement.')]),null]];
    for(const [name,bytes] of supplied)fs.writeFileSync(path.join(directory,name),bytes);
    await evalValue(cdp,`(async()=>{const p=closedLoopCore.createBlankState(${JSON.stringify(intakeId)});p.job.JOB_TITLE=${JSON.stringify(intakeId)};await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:0,createOnly:true});await closedLoopProjectStore.metaPut('selectedProject',${JSON.stringify(intakeId)});})()`);
    await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,1);
    const handle=await cdp.send('Runtime.evaluate',{expression:`document.querySelector('#stage-files')`,returnByValue:false});assert(handle.result?.objectId,'Stage 01 file input is unavailable.');
    await cdp.send('DOM.setFileInputFiles',{files:supplied.map(([name])=>path.join(directory,name)),objectId:handle.result.objectId});
    await waitExpr(cdp,`closedLoopProjectStore.readProject(${JSON.stringify(intakeId)}).then(project=>project.projectData.artifacts.length===${supplied.length})`,30000);await waitForIdle(cdp);
    const observed=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,project=await store.readProject(${JSON.stringify(intakeId)}),manifest=closedLoopWorkflowEngine.intakeCoverageManifest(project),rows={};for(const artifact of project.projectData.artifacts){const id=closedLoopWorkflowEngine.recordId(artifact,'artifacts'),inventory=manifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL'&&unit.artifactId===id),content=manifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT'&&unit.artifactId===id),cached=project.projectData.userEntered.suppliedArtifactText?.[id],stored=await store.getArtifact(id),bytes=new Uint8Array(await stored.blob.arrayBuffer());let exact=null;try{exact=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{}rows[closedLoopWorkflowEngine.recordValue(artifact,'FILENAME')]={browserType:stored.mediaType,inventoryUnits:inventory.length,basis:inventory[0]?.unitizationBasis,contentUnits:content.length,exactLines:exact!==null&&content.map(unit=>unit.rawValueText).join('')===exact,textKept:Boolean(cached),copyProjection:!cached||cached.text===await stored.blob.text()};}return rows;})()`);
    for(const [name,,units] of supplied){
      const row=observed[name];assert(row&&row.inventoryUnits===1&&row.copyProjection,'INTAKE_TEXT_FOLLOWS_BYTES_BROWSER_ORACLE: supplied file was not inventoried exactly once: '+JSON.stringify({name,row}));
      if(units===null)assert(row.basis==='WHOLE_FILE_NO_MECHANICALLY_AVAILABLE_SUBDIVISION'&&row.contentUnits===0&&!row.textKept,'INTAKE_TEXT_FOLLOWS_BYTES_BROWSER_ORACLE: bytes that are not exact UTF-8 were unitized or kept as text: '+JSON.stringify({name,row}));
      else assert(row.basis==='VERIFIED_UTF8_PHYSICAL_LINES'&&row.contentUnits===units&&row.exactLines&&row.textKept,'INTAKE_TEXT_FOLLOWS_BYTES_BROWSER_ORACLE: exact UTF-8 bytes were left as one whole-file unit because of their name or browser media type: '+JSON.stringify({name,row}));
    }
    fs.rmSync(directory,{recursive:true,force:true});
    console.log(JSON.stringify({fileIntakeBrowserTextFollowsBytes:observed}));
  }
  // Amendment C1: a supplied ZIP in the layout ditto writes (DEFLATE members with
  // data descriptors, Unix directory modes and a __MACOSX AppleDouble tree) is
  // listed at attach by the isolated storage worker with DecompressionStream.
  let zipIntake;
  {
    const intakeId='ZIP-INTAKE-BROWSER',directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-intake-zip-')),texts={'pack/a.txt':Buffer.from('alpha line 1\nalpha line 2\n'),'pack/sub/b.md':Buffer.from('beta\n')},appleDouble=Buffer.concat([Buffer.from([0,5,22,7,0,2,0,0]),Buffer.from('Mac OS X        '),Buffer.alloc(140,1)]);
    const folder=name=>({path:name,bytes:'',flags:0,attributes:0x41ed4000}),member=(name,bytes)=>({path:name,bytes,method:8,descriptor:true,flags:8,attributes:0x81a44000});
    const archive=zipFixture([folder('pack/'),folder('pack/sub/'),member('pack/sub/b.md',texts['pack/sub/b.md']),folder('__MACOSX/'),folder('__MACOSX/pack/'),member('__MACOSX/pack/._a.txt',appleDouble),member('pack/a.txt',texts['pack/a.txt'])],{comment:''}).bytes;
    fs.writeFileSync(path.join(directory,'folder.zip'),archive);
    await evalValue(cdp,`(async()=>{const p=closedLoopCore.createBlankState(${JSON.stringify(intakeId)});p.job.JOB_TITLE=${JSON.stringify(intakeId)};await closedLoopProjectStore.writeProject(p,{expectedProjectRevision:0,createOnly:true});await closedLoopProjectStore.metaPut('selectedProject',${JSON.stringify(intakeId)});})()`);
    await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);await openStage(cdp,1);
    const handle=await cdp.send('Runtime.evaluate',{expression:`document.querySelector('#stage-files')`,returnByValue:false});assert(handle.result?.objectId,'Stage 01 file input is unavailable.');
    await cdp.send('DOM.setFileInputFiles',{files:[path.join(directory,'folder.zip')],objectId:handle.result.objectId});
    await waitExpr(cdp,`closedLoopProjectStore.readProject(${JSON.stringify(intakeId)}).then(project=>project.projectData.artifacts.length===1&&Object.keys(project.projectData.userEntered?.suppliedArchiveMembers||{}).length===1)`,60000);await waitForIdle(cdp);
    const observed=await evalValue(cdp,`(async()=>{const project=await closedLoopProjectStore.readProject(${JSON.stringify(intakeId)}),engine=closedLoopWorkflowEngine,id=engine.recordId(project.projectData.artifacts[0],'artifacts'),listing=project.projectData.userEntered.suppliedArchiveMembers[id],units=engine.intakeCoverageManifest(project).units.filter(unit=>unit.artifactId===id);return {status:listing.status,blockedCode:listing.blockedCode||null,archiveSha256:listing.archiveSha256,members:listing.members.map(row=>({path:row.canonicalPath,kind:row.kind,sha256:row.sha256,text:row.text??null})),basis:units.find(unit=>unit.kind==='SUPPLIED_MATERIAL')?.unitizationBasis,memberUnits:units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER').map(unit=>unit.memberPath),lineUnits:units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER_CONTENT').map(unit=>unit.rawValueText)};})()`);
    const digestOf=bytes=>createHash('sha256').update(bytes).digest('hex');
    assert(observed.status==='ENUMERATED'&&observed.archiveSha256===digestOf(archive)&&observed.basis==='ZIP_MEMBERS_ENUMERATED','ZIP_INTAKE_BROWSER_ORACLE: the isolated worker did not list the supplied ZIP: '+JSON.stringify(observed));
    assert(JSON.stringify(observed.members.map(row=>[row.path,row.kind]))===JSON.stringify([['pack/','DIRECTORY'],['pack/sub/','DIRECTORY'],['pack/sub/b.md','FILE'],['__MACOSX/','DIRECTORY'],['__MACOSX/pack/','DIRECTORY'],['__MACOSX/pack/._a.txt','PLATFORM_METADATA'],['pack/a.txt','FILE']]),'ZIP_INTAKE_BROWSER_ORACLE: member listing or kinds differ: '+JSON.stringify(observed.members));
    for(const [name,bytes] of Object.entries(texts)){const row=observed.members.find(item=>item.path===name);assert(row.sha256===digestOf(bytes)&&row.text===bytes.toString('utf8'),'ZIP_INTAKE_BROWSER_ORACLE: inflated member bytes differ: '+name);}
    assert(JSON.stringify(observed.memberUnits)===JSON.stringify(['pack/sub/b.md','pack/a.txt'])&&observed.lineUnits.join('')==='beta\nalpha line 1\nalpha line 2\n','ZIP_INTAKE_BROWSER_ORACLE: member units differ: '+JSON.stringify(observed));
    fs.rmSync(directory,{recursive:true,force:true});
    zipIntake={status:observed.status,members:observed.members.length,fileMembers:observed.memberUnits.length,lineUnits:observed.lineUnits.length};
    console.log(JSON.stringify({fileIntakeBrowserZipListing:observed}));
  }
  finishScenario("file-intake-navigation-and-rollback",{scenarios:intakePopulations.map(row=>row.scenario),files:intakePopulations.map(row=>row.files),zipIntake});
  console.log('extra:complete-backup-custody-and-import-commit-boundary');
  const packageCustodyProof=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,engine=closedLoopWorkflowEngine;let p=closedLoopCore.createBlankState('BACKUP-BROWSER-CLOSURE');const fixtureId=engine.allocateId(p,'artifacts',{commandId:'BACKUP-BROWSER-FILE',idempotencyKey:'file'}),row=await store.putArtifact({artifactId:fixtureId,jobId:p.job.JOB_ID,filename:'required.txt',blob:new Blob(['exact required bytes'])});engine.registerArtifactBytes(p,{stage:1,artifactId:row.artifactId,filename:row.filename,byteSize:row.byteSize,sha256:row.sha256,mediaType:row.mediaType,lineage:row.lineage});p=await store.writeProject(p,{expectedProjectRevision:0,createOnly:true});globalThis.__completeBackup=await store.exportPackage(p.job.JOB_ID);const checkpoint=await store.metaGet('lastVerifiedExport:'+p.job.JOB_ID);await store.deleteArtifact(row.artifactId,p.job.JOB_ID);let code='';try{await store.exportPackage(p.job.JOB_ID);}catch(error){code=error.code;}const failedCheckpoint=await store.metaGet('lastVerifiedExport:'+p.job.JOB_ID);return {missingBytesBlocked:code==='PACKAGE_ARTIFACT_CUSTODY_MISMATCH',checkpointPreserved:JSON.stringify(checkpoint)===JSON.stringify(failedCheckpoint),revision:p.revision};})()`);
  assert(packageCustodyProof.missingBytesBlocked&&packageCustodyProof.checkpointPreserved,`Incomplete backup was marked verified: ${JSON.stringify(packageCustodyProof)}`);
  // The fault observes a matching successful import response and then fails the
  // saved-view read. The real imported bytes and public recovery message are checked.
  const importCommitProof=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,input=document.querySelector('#import-file'),dt=new DataTransfer();dt.items.add(new File([__completeBackup],'verified.closed-loop.json.gz',{type:'application/gzip'}));input.files=dt.files;const fault=(${installPostImportRefreshFault.toString()})('BACKUP-BROWSER-CLOSURE');try{await input.onchange({target:input});}finally{fault.restore();}const notice=document.querySelector('#app-live-status')?.textContent||'',p=await store.readProject('BACKUP-BROWSER-CLOSURE'),row=(await store.listArtifacts(p.job.JOB_ID)).find(file=>file.filename==='required.txt');return {...fault.observation,commitAdvanced:p.revision>${packageCustodyProof.revision},bytesRestored:Boolean(row)&&await row.blob.text()==='exact required bytes',selectedCommittedProject:(document.querySelector('#current-project-summary')?.dataset?.projectId===p.job.JOB_ID),truthfulNotice:/imported and saved/.test(notice)&&/refresh/.test(notice)&&/Reload/.test(notice)&&!/rejected|unchanged|without changing|CONTROLLED_/i.test(notice),fileSelectionCleared:input.value===''};})()`);
  assert(Object.values(importCommitProof).every(Boolean),`Import post-commit failure was misreported: ${JSON.stringify(importCommitProof)}`);
  await assertInlineError(cdp,'Project package imported and saved');
  await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  assert((await activeProject(cdp)).job.JOB_ID==='BACKUP-BROWSER-CLOSURE','The committed import did not survive reload.');
  console.log(JSON.stringify({storageReliabilityBrowserPart:{packageCustodyProof,importCommitProof,importSurvivedReload:true}}));

  finishScenario("complete-backup-custody-and-import-commit-boundary",{executions:1});
  console.log('extra:project-picker-startup-and-quarantine');
  // §35.11 recovery scans every summary owner, including metadata without bytes;
  // §35.2 quarantines any hash mismatch. Picker activation follows store.ready.
  const mixedDescriptor=await evalValue(cdp,`(async()=>{${fixtureFunctions}\n${runtimeBindings}return (${prepareMixedRecoveryFixture.toString()})(id=>stage04AcceptanceFixture(runtime,id), (project,prompt)=>stage04AcceptanceEnvelope(runtime,project,prompt),id=>(${buildSourceBearingStage04Fixture.toString()})(runtime,id,stage02AcceptanceFixture,recordProposal,acceptPrerequisite));})()`);
  const mixedExpected=await evalValue(cdp,`(${collectMixedRecoverySnapshot.toString()})(${JSON.stringify(mixedDescriptor)})`);
  await evalValue(cdp,`(${prepareStartupPickerFixture.toString()})()`);
  const startupPopulation=await evalValue(cdp,`(async()=>{const summaries=await closedLoopProjectStore.listProjectSummaries(),large=await closedLoopProjectStore.readProject('STARTUP-BROWSER-49');return {validOwners:summaries.filter(row=>row.job.JOB_ID.startsWith('STARTUP-BROWSER-')).length,corruptOwners:summaries.filter(row=>row.job.JOB_ID==='STARTUP-RECOVERY-CORRUPT').length,archiveRows:large.projectData.rawResponses.length,archiveCodeUnits:large.projectData.rawResponses.map(row=>row.rawText.indexOf('é🙂TAIL'))};})()`);
  const startupProbe=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(${installStartupReadProbe.toString()})()`});
  await openStoredFixture(cdp);await waitExpr(cdp,`closedLoopAppReady===true`,30000);
  const startupPicker=await evalValue(cdp,`(${observeStartupPickerFixture.toString()})()`);const {proof:startupProof,readCounts:startupReadCounts}=startupPicker;
  assert(Object.values(startupProof).every(Boolean),'Project picker startup/quarantine failed: '+JSON.stringify(startupProof));console.log(JSON.stringify({projectPickerStartup:startupProof,startupReadCounts}));await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:startupProbe.identifier});
  const mixedRecovery=await evalValue(cdp,`(${observeMixedRecoveryFixture.toString()})(${JSON.stringify(mixedExpected)},${collectMixedRecoverySnapshot.toString()},${compareMixedRecoverySnapshots.toString()},${JSON.stringify(startupPicker)})`);
  assert(Object.values(mixedRecovery.proof).every(value=>value===true),'MIXED_RECOVERY_EQUIVALENCE_ORACLE: '+JSON.stringify(mixedRecovery));
  console.log(JSON.stringify({mixedStoreRecovery:mixedRecovery}));
  {
   // Quarantined evidence also uses prepaid protection, then refuses without
   // overwriting retained data when the last reservation has been consumed.
   const O='STORE_FULL_BROWSER_ORACLE: ';
   const REFUSED='A password-protected export cannot be made while this browser has no room left to save. Your project is safe as it was. Free a little space on this device, then try this export again.';
   await evalValue(cdp,STORE_FULL_DOWNLOADS);
   const key=await evalValue(cdp,`document.querySelector('[data-quarantine-export]')?.dataset.quarantineExport||null`);
   assert(key,O+'the quarantined copy has no evidence export control');
   const refusal=await forceStoreRefusal(cdp);
   const prepaid=await evalValue(cdp,PROTECTED_STATE);
   assert(prepaid.tickets.length===3,O+'quarantine recovery has no healthy-start reservation pool');
   for(let index=0;index<prepaid.tickets.length;index++){
    await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='store full evidence password';return true;})()`);
    await click(cdp,`[data-quarantine-export=${JSON.stringify(key)}]`);
    await waitExpr(cdp,`Boolean(globalThis.__storeFullDownloads[${index}]?.blob)`,25000);await waitForIdle(cdp);
    const suffix=await evalValue(cdp,`(async()=>{const body=JSON.parse(await globalThis.__storeFullDownloads[${index}].blob.text());return body.salt+':'+body.iv;})()`);
    const spent='encryptedExportTicket:'+suffix,after=await evalValue(cdp,PROTECTED_STATE);
    assert(prepaid.tickets.includes(spent)&&!after.tickets.includes(spent)&&after.tickets.length===prepaid.tickets.length-index-1,O+'quarantined evidence did not consume its reservation');
    assert(JSON.stringify(prepaid.nonces)===JSON.stringify(after.nonces)&&JSON.stringify(prepaid.receipts)===JSON.stringify(after.receipts),O+'quarantine recovery changed the permanent ledger or receipts');
   }
   await evalValue(cdp,`(globalThis.__storeFullDownloads.length=0)`);
   const ledger=await evalValue(cdp,PROTECTED_STATE);
   await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='store full evidence password';document.querySelector('#app-live-status').textContent='';return true;})()`);
   await click(cdp,`[data-quarantine-export=${JSON.stringify(key)}]`);
   await waitExpr(cdp,`document.querySelector('#app-live-status')?.textContent===${JSON.stringify(REFUSED)}`,25000).catch(async()=>{throw new Error(O+'no plain refusal from Export protected recovery evidence while the browser is full: '+JSON.stringify(await evalValue(cdp,STORE_FULL_STATE)));});
   await waitForIdle(cdp);
   const refused=await evalValue(cdp,`(()=>{const all=document.querySelectorAll('#storage-full-notice'),notice=all[0];return {count:all.length,visible:Boolean(notice&&!notice.hidden),paragraphs:[...(notice?.querySelectorAll('p')||[])].map(x=>x.textContent),error:!document.querySelector('#operation-error').hidden,errorText:String(document.querySelector('#operation-error')?.textContent||'').slice(0,300),files:globalThis.__storeFullDownloads.length};})()`);
   assert(!refused.error,O+'the refused quarantine evidence export opened a second panel: '+JSON.stringify(refused.errorText));
   assert(refused.count===1&&refused.visible&&refused.paragraphs.includes(REFUSED),O+'the quarantine evidence export was not refused in the one notice: '+JSON.stringify(refused));
   assert(refused.files===0,O+'the quarantine evidence export gave a file while the browser is full: '+JSON.stringify(refused));
   const ledgerAfter=await evalValue(cdp,PROTECTED_STATE);
   assert(JSON.stringify(ledgerAfter)===JSON.stringify(ledger),O+'the refused quarantine evidence export changed what is stored: '+JSON.stringify({ledger,ledgerAfter}));
   assert(await evalValue(cdp,`Boolean(document.querySelector('#export-project'))`),O+'Export complete project is not offered beside the quarantined copy');
   await click(cdp,'#export-project');
   await waitExpr(cdp,`globalThis.__storeFullDownloads.length>0&&Boolean(globalThis.__storeFullDownloads[0].blob)`,60000).catch(async()=>{throw new Error(O+'no file from Export complete project right after the refused quarantine evidence export: '+JSON.stringify(await evalValue(cdp,STORE_FULL_STATE)));});
   await waitForIdle(cdp);
   if(await evalValue(cdp,`Boolean(document.querySelector('.project-action-menu')?.open)`))await click(cdp,'#project-actions-toggle');
   await endStoreRefusal(cdp);
   // With room again the same export gives its file and reserves its pair as before.
   const ledgerRoom=await evalValue(cdp,PROTECTED_STATE);
   await evalValue(cdp,`(()=>{document.querySelector('#backup-passphrase').value='store full evidence password';return true;})()`);
   await click(cdp,`[data-quarantine-export=${JSON.stringify(key)}]`);
   await waitExpr(cdp,`globalThis.__storeFullDownloads.length>1&&Boolean(globalThis.__storeFullDownloads[1].blob)`,25000).catch(async()=>{throw new Error(O+'no file from Export protected recovery evidence with room: '+JSON.stringify(await evalValue(cdp,STORE_FULL_STATE)));});
   await waitForIdle(cdp);
   const evidence=await evalValue(cdp,`({name:globalThis.__storeFullDownloads[1].name,size:globalThis.__storeFullDownloads[1].blob.size,error:!document.querySelector('#operation-error').hidden})`);
   const ledgerAfterRoom=await evalValue(cdp,PROTECTED_STATE);
   await evalValue(cdp,STORE_FULL_DOWNLOADS_END);
   assert(evidence.size>0&&!evidence.error,O+'the quarantine evidence export failed with room: '+JSON.stringify(evidence));
   assert(ledgerAfterRoom.nonces.length===ledgerRoom.nonces.length+1+ledgerAfterRoom.tickets.length-ledgerRoom.tickets.length&&ledgerRoom.nonces.every(k=>ledgerAfterRoom.nonces.includes(k)),O+'the quarantine evidence export with room did not reserve its key and IV pair: '+JSON.stringify({before:ledgerRoom.nonces.length,after:ledgerAfterRoom.nonces.length}));
   console.log(JSON.stringify({storeFullQuarantineEvidence:{refusal,refused:{files:refused.files,nonces:ledger.nonces.length},evidence}}));
  }

  finishScenario("project-picker-startup-and-quarantine",{validOwners:startupPopulation.validOwners,corruptOwners:startupPopulation.corruptOwners,archiveRows:startupPopulation.archiveRows,archiveCodeUnits:startupPopulation.archiveCodeUnits.every(n=>n===80000)?startupPopulation.archiveCodeUnits[0]:null,postStartupCorruption:Number(startupPicker.proof.corruptBlocked&&startupPicker.proof.corruptQuarantined),...mixedRecovery.population});
  console.log('extra:nonblocking-storage-diagnostics');
  const diagnosticPopulations=[];
  for(const failHealth of [false,true]){
    const probe=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const nativePersist=navigator.storage.persist.bind(navigator.storage),nativeGet=IDBObjectStore.prototype.get;globalThis.__diagnosticsCalls=0;navigator.storage.persist=async()=>{__diagnosticsCalls++;await new Promise(resolve=>globalThis.__releaseDiagnostics=resolve);return nativePersist();};IDBObjectStore.prototype.get=function(key,...rest){if(${failHealth}&&this.name==='meta'&&key==='lastCommittedRevision')throw new Error('CONTROLLED_HEALTH_METADATA_FAILURE');return nativeGet.call(this,key,...rest);};globalThis.__restoreDiagnostics=()=>{navigator.storage.persist=nativePersist;IDBObjectStore.prototype.get=nativeGet;};})()`});
    await navigateAndWait(cdp,'Page.reload');await waitExpr(cdp,`closedLoopAppReady===true&&typeof __releaseDiagnostics==='function'`,30000);
    // The actual complete-export and backup handlers must finish while the
    // diagnostic persistence/estimate call is deliberately still unresolved.
    await evalValue(cdp,`(()=>{const click=HTMLAnchorElement.prototype.click;globalThis.__diagnosticsDownloads=[];HTMLAnchorElement.prototype.click=function(){if(this.download)__diagnosticsDownloads.push(this.download);return click.call(this);};globalThis.__diagnosticsExportsDone=false;globalThis.__diagnosticsDuplicateIgnored=false;globalThis.__diagnosticsExportError=null;
      (async()=>{
        const first=document.querySelector('#export-project').onclick();
        const duplicate=document.querySelector('#header-backup-project').onclick();
        await Promise.all([first,duplicate]);
        __diagnosticsDuplicateIgnored=__diagnosticsDownloads.length===1;
        // A pending UI operation owns its controls. The second independent
        // export begins only after it settles; optional health remains pending.
        await document.querySelector('#header-backup-project').onclick();
      })().catch(error=>{__diagnosticsExportError=String(error?.message||error);}).finally(()=>{HTMLAnchorElement.prototype.click=click;__diagnosticsExportsDone=true;});})()`);
    await waitExpr(cdp,`__diagnosticsExportsDone===true`,30000);
    assert(await evalValue(cdp,`__diagnosticsCalls===1&&__diagnosticsDuplicateIgnored===true&&__diagnosticsExportError===null&&__diagnosticsDownloads.length===2&&/complete project backup exported/.test(document.querySelector('#app-live-status').textContent)`),'DIAGNOSTICS_UI_SEQUENCE_ORACLE: pending diagnostics must not delay successive exports, repeat a pending UI operation, or report export failure.');
    await click(cdp,'[data-view="Project"]');
    await evalValue(cdp,`(async()=>{const input=document.querySelector('[data-job="JOB_TITLE"]');for(let parent=input.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;input.value='Unsaved diagnostic recovery draft';input.focus();input.setSelectionRange(3,11);globalThis.__diagnosticsInput=input;globalThis.__diagnosticsRenders=0;document.addEventListener('closed-loop-rendered',()=>__diagnosticsRenders++);globalThis.__diagnosticsProject=await closedLoopProjectStore.readProject('STARTUP-BROWSER-0');__releaseDiagnostics();})()`);
    await waitExpr(cdp,failHealth?`document.querySelector('#storage-status').textContent==='Storage status unavailable.'`:`document.querySelector('#storage-status').textContent===(closedLoopStorageHealth?.persistent===true?'Persistent storage available.':closedLoopStorageHealth?.persistent===false?'Browser storage available. Keep an exported backup.':null)`,30000);
    const proof=await evalValue(cdp,`(async()=>{const input=document.querySelector('[data-job="JOB_TITLE"]'),health=closedLoopStorageHealth,p=await closedLoopProjectStore.readProject('STARTUP-BROWSER-0'),values=Array.from(document.querySelectorAll('[data-storage-health]')).map(n=>n.textContent),expected=${failHealth}?['UNKNOWN','UNKNOWN','UNKNOWN']:[health.persistent?'PERSISTENT':'NOT PERSISTENT',String(health.usage??'UNKNOWN'),String(health.quota??'UNKNOWN')];return {ready:closedLoopAppReady===true,coalesced:__diagnosticsCalls===1,exports:__diagnosticsDownloads.length===2,formRetained:input===__diagnosticsInput&&input.value==='Unsaved diagnostic recovery draft',focusRetained:document.activeElement===input&&input.selectionStart===3&&input.selectionEnd===11,noRerender:__diagnosticsRenders===0,readings:JSON.stringify(values)===JSON.stringify(expected),canonicalUnchanged:p.projectSha256===__diagnosticsProject.projectSha256};})()`);
    assert(Object.values(proof).every(Boolean),'Late storage diagnostics disturbed the operator: '+JSON.stringify({failHealth,...proof}));
    await evalValue(cdp,`__restoreDiagnostics()`);await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:probe.identifier});
    diagnosticPopulations.push({mode:failHealth?'failed':'slow',exports:await evalValue(cdp,`__diagnosticsDownloads.length`)});
    console.log(JSON.stringify({nonblockingStorageDiagnostics:failHealth?'failed':'slow',...proof}));
  }

  finishScenario("nonblocking-storage-diagnostics",{modes:diagnosticPopulations.map(row=>row.mode),exports:diagnosticPopulations.map(row=>row.exports)});
  console.log('extra:version-one-upgrade-and-blocked-tab-recovery');
  const versionInfo=await getJson(`http://127.0.0.1:${port}/json/version`),browserCdp=new CDP(versionInfo.webSocketDebuggerUrl);await browserCdp.ready;
  const upgradeRow=await evalValue(cdp,`(()=>{const p=closedLoopCore.createBlankState('UPGRADE-BROWSER');closedLoopWorkflowEngine.ensureShape(p);closedLoopWorkflowEngine.recalculate(p);return {jobId:p.job.JOB_ID,revision:p.revision||0,project:p,projectSha256:closedLoopProjectStore.projectSha256(p),updatedAt:'2026-09-12T00:00:00.000Z'};})()`);
  // Version-one artifacts already carried byteSize and sha256. Build through
  // the storage authority, then transport that exact row into the old schema.
  // The temporary source row is removed even if fixture serialization fails.
  const upgradeArtifact=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,blob=new Blob(['exact version-one bytes'],{type:'text/plain'});try{const row=await store.putArtifact({artifactId:'UPGRADE-FILE',jobId:'UPGRADE-BROWSER',blob,filename:'old.txt'});return {...row,blob:undefined,bytes:Array.from(new Uint8Array(await row.blob.arrayBuffer()))};}finally{await store.deleteArtifact('UPGRADE-FILE','UPGRADE-BROWSER');}})()`);
  const upgradeContexts=[];
  for(const held of [false,true]){
    upgradeContexts.push(held);
    const context=await browserCdp.send('Target.createBrowserContext'),created=await browserCdp.send('Target.createTarget',{url:'about:blank',browserContextId:context.browserContextId}),targets=await getJson(`http://127.0.0.1:${port}/json/list`),targetInfo=targets.find(item=>item.id===created.targetId),upgradeCdp=new CDP(targetInfo.webSocketDebuggerUrl);await upgradeCdp.ready;await upgradeCdp.send('Page.enable');
    const injection=await upgradeCdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const req=indexedDB.open('closed-loop-reliability',1);req.onupgradeneeded=()=>{const db=req.result;const projects=db.createObjectStore('projects',{keyPath:'jobId'});projects.put(${JSON.stringify(upgradeRow)});projects.put({jobId:'UPGRADE-CORRUPT',revision:0,project:null,projectSha256:'0'.repeat(64)});const artifacts=db.createObjectStore('artifacts',{keyPath:'artifactId'}),{bytes,...artifact}=${JSON.stringify(upgradeArtifact)};artifacts.put({...artifact,blob:new Blob([new Uint8Array(bytes)],{type:artifact.mediaType})});const meta=db.createObjectStore('meta',{keyPath:'key'});meta.put({key:'selectedProject',value:'UPGRADE-BROWSER'});meta.put({key:'retainedProjectSuppressed',value:true});};req.onsuccess=()=>{globalThis.__legacyUpgradeDb=req.result;if(!${held})req.result.onversionchange=()=>req.result.close();};})();`});
    await navigateAndWait(upgradeCdp,'Page.navigate',{url:PAGE_URL},{allowStartupFailure:held,waitForInteractive:!held});await waitExpr(upgradeCdp,`closedLoopAppReady===true||Boolean(globalThis.closedLoopAppError)`,30000);
    if(held){assert(await evalValue(upgradeCdp,`/blocked/i.test(closedLoopAppError||'')&&/close.*tabs.*reload/i.test(document.querySelector('#storage-status')?.textContent||'')`),'An older open tab did not report the blocked upgrade and recovery action.');await upgradeCdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection.identifier});await evalValue(upgradeCdp,`__legacyUpgradeDb.close()`);await navigateAndWait(upgradeCdp,'Page.reload');await waitExpr(upgradeCdp,`closedLoopAppReady===true`,30000);}
    const proof=await evalValue(upgradeCdp,`(async()=>{
      const store=closedLoopProjectStore,db=await store.openDatabase(),p=await store.readProject('UPGRADE-BROWSER'),rows=await store.listArtifacts('UPGRADE-BROWSER'),history=await store.historyList(p.job.JOB_ID),summary=(await store.listProjectSummaries()).find(row=>row.job.JOB_ID===p.job.JOB_ID);
      const quarantined=(await store.listQuarantinedProjects()).find(row=>row.jobId==='UPGRADE-CORRUPT'),preserved=quarantined&&await store.metaGet(quarantined.key);
      return {
        ready:closedLoopAppReady===true&&!globalThis.closedLoopAppError&&document.readyState==='complete'&&Boolean(document.querySelector('#app'))&&!document.querySelector('#app').hasAttribute('inert')&&document.querySelector('#app').getAttribute('aria-busy')!=='true',
        corruptBlocked:Boolean(quarantined?.completeSnapshot&&preserved?.reason==='PROJECT_HASH_MISMATCH'&&preserved.row?.jobId==='UPGRADE-CORRUPT'&&preserved.row.project===null&&preserved.row.projectSha256==='0'.repeat(64)&&Array.isArray(preserved.artifacts)&&await store.readProject('UPGRADE-CORRUPT')===null),
        version:db.version===store.DB_VERSION&&store.DB_VERSION>1,projectHash:p.projectSha256===${JSON.stringify(upgradeRow.projectSha256)},picker:summary?.revision===p.revision,
        sessionStart:history.entries.some(entry=>Object.values(history.sessions||{}).some(session=>session.checkpointId===entry.id)),
        artifact:rows.length===1&&await rows[0].blob.text()==='exact version-one bytes'&&rows[0].byteSize===rows[0].blob.size&&rows[0].sha256===await closedLoopHash.sha256Bytes(rows[0].blob)
      };
    })()`);
    assert(Object.values(proof).every(Boolean),'Version-one upgrade lost data: '+JSON.stringify({held,...proof}));console.log(JSON.stringify({indexedDbVersionOneUpgrade:true,blockedTabRecovery:held,...proof}));upgradeCdp.close();await browserCdp.send('Target.disposeBrowserContext',{browserContextId:context.browserContextId});
  }
  browserCdp.close();await cdp.send('Page.bringToFront');

  finishScenario("version-one-upgrade-and-blocked-tab-recovery",{held:upgradeContexts});
  console.log('extra:delayed-import-activity-preserves-layout');
  await evalValue(cdp,`(async()=>{globalThis.__activityPackage=await closedLoopProjectStore.exportPackage('STARTUP-BROWSER-0');const node=document.querySelector('#storage-status'),box=node.getBoundingClientRect();globalThis.__activityBox={width:box.width,height:box.height};const original=Worker.prototype.postMessage;globalThis.__restoreActivityWorker=()=>{Worker.prototype.postMessage=original;};Worker.prototype.postMessage=function(message,...args){if(message.method==='IMPORT_PACKAGE'){const worker=this,receive=worker.onmessage;worker.onmessage=event=>{if(event.data?.operationId!==message.operationId||event.data?.buildIdentity!==message.buildIdentity||event.data.ok!==true||Object.hasOwn(event.data,'backupProgress'))return receive.call(worker,event);worker.onmessage=receive;let released=false;globalThis.__releaseActivityReply=()=>{if(released)return;released=true;receive.call(worker,event);};};}return original.call(this,message,...args);};const input=document.querySelector('#import-file'),selection=new DataTransfer();selection.items.add(new File([__activityPackage],'activity-backup.closed-loop.json.gz',{type:__activityPackage.type}));input.files=selection.files;globalThis.__activityDone=false;globalThis.__activityImport=input.onchange({target:input}).finally(()=>{__activityDone=true;});})()`);
  await waitExpr(cdp,`__activityDone===true||(typeof __releaseActivityReply==='function'&&document.querySelector('#storage-status')?.getAttribute('aria-busy')==='true')`,30000);
  const activityBoundary=await evalValue(cdp,`({done:__activityDone,held:typeof __releaseActivityReply==='function',busy:document.querySelector('#storage-status')?.getAttribute('aria-busy'),notice:document.querySelector('#app-live-status')?.textContent})`);
  assert(!activityBoundary.done&&activityBoundary.held&&activityBoundary.busy==='true','DELAYED_IMPORT_LOADING_ORACLE: the selected backup must reach a pending import with visible progress: '+JSON.stringify(activityBoundary));
  const activityProof=await evalValue(cdp,`new Promise(resolve=>{let frames=0,stable=0,previous='';const sample=()=>{const node=document.querySelector('#storage-status'),box=node.getBoundingClientRect(),geometry=JSON.stringify([box.width,box.height]);stable=geometry===previous?stable+1:0;previous=geometry;frames++;if(frames>=4&&stable>=2||frames>=12){const status=document.querySelector('#app-operation-status'),style=getComputedStyle(status),rect=status.getBoundingClientRect();resolve({settled:frames>=4&&stable>=2,operation:node.getAttribute('data-operation')==='Importing and verifying package',width:Math.abs(box.width-__activityBox.width)<0.1,height:Math.abs(box.height-__activityBox.height)<0.1,pending:!__activityDone,locked:document.querySelector('#import-file').disabled,visible:!status.hidden&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0});}else requestAnimationFrame(sample);};requestAnimationFrame(sample);})`);
  assert(Object.values(activityProof).every(Boolean),'Delayed activity changed layout or misreported state: '+JSON.stringify(activityProof));await evalValue(cdp,`__restoreActivityWorker();__releaseActivityReply();`);await waitExpr(cdp,`__activityDone===true`,30000);assert(await evalValue(cdp,`!document.querySelector('#storage-status').hasAttribute('aria-busy')&&!document.querySelector('#storage-status').hasAttribute('data-operation')`),'Completed import left a busy signal behind.');console.log(JSON.stringify({delayedImportActivity:activityProof,clearedAfterCompletion:true}));

  // Synthetic accepted-definition setup isolates the real worker transfer boundary; it is not Stage6 admission evidence.
  finishScenario("delayed-import-activity-preserves-layout",{executions:1});
  console.log('extra:native-worker-owned-inputs');
  const nativeWorkerProof=await evalValue(cdp,`(async()=>{const runtime=closedLoopTestRuntime,bytes=new TextEncoder().encode('{"records":[1,2]}'),test={TEST_ID:'NATIVE-BROWSER-TRANSFER',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:runtime.CAPABILITY,EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:runtime.SPEC_VERSION,EXECUTABLE_INPUT_BINDINGS:{PRODUCT:'NATIVE-BROWSER-FILE'},EXECUTABLE_SPEC:{version:runtime.SPEC_VERSION,steps:[{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'PARSE_JSON'},{op:'SELECT_JSON_PATH',path:'$.records'},{op:'COUNT'},{op:'ASSERT_EQ',value:2}]}},sha256=await closedLoopHash.sha256Bytes(bytes);test.source='SYNTHETIC_NATIVE_BROWSER_FIXTURE';test.EXECUTABLE_SPEC_SHA256=closedLoopHash.sha256Value(runtime.normalizeSpec(test.EXECUTABLE_SPEC));const result=await runtime.executeTest(test,{PRODUCT:{artifactId:'NATIVE-BROWSER-FILE',filename:'data.json',sha256,bytes}},{},{transferInputBuffers:true});const runtimeUrl=new URL(Array.from(document.scripts).find(script=>new URL(script.src||location.href).pathname.endsWith('/test-runtime.js')).src),expected=runtimeUrl.searchParams.get('workerSha256');return {detached:bytes.byteLength===0,complete:result.status==='COMPLETE',satisfied:result.determination==='SATISFIED',identity:expected?result.runtimeBuildIdentity===runtimeUrl.searchParams.get('v')&&result.testWorkerSha256===expected&&result.workerProtocolVersion==='closed-loop-test-worker-protocol/1':result.runtimeBuildIdentity==='UNMANIFESTED_LOCAL_RUNTIME',failure:result.failure||null};})()`);
  assert(nativeWorkerProof.detached&&nativeWorkerProof.complete&&nativeWorkerProof.satisfied&&nativeWorkerProof.identity,'Native worker buffer transfer failed: '+JSON.stringify(nativeWorkerProof));console.log(JSON.stringify({nativeWorkerOwnedInput:nativeWorkerProof}));

  const nativeBrowserCommand=await evalValue(cdp,`(${verifyTestIrNativeBrowserCommand.toString()})(${routingFixture.toString()})`);
  assert(nativeBrowserCommand.passed,'Native browser command did not finish');console.log(JSON.stringify({nativeBrowserCommand}));

  finishScenario("native-worker-owned-inputs",{stages:nativeBrowserCommand.cases.map(row=>row.stage),testWorkers:nativeBrowserCommand.cases.map(row=>row.nativeRequests),storeCommands:nativeBrowserCommand.cases.map(row=>row.storeCommands)});
  console.log('extra:worker-save-heartbeat-and-commit-recovery');
  const workerProof=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,engine=closedLoopWorkflowEngine,p=closedLoopCore.createBlankState('WORKER-BROWSER-PRESSURE');p.projectData.rawResponses=Array.from({length:100},(_,i)=>({rawResponseId:'WORKER-RAW-'+i,stage:1,status:'PRESERVED',rawText:'H'.repeat(80000)+'é🙂'}));engine.ensureShape(p);engine.recalculate(p);let ticks=0,maxGap=0,last=performance.now(),messages=0;const native=Worker.prototype.postMessage;Worker.prototype.postMessage=function(message,...rest){if(message.method==='WRITE_PROJECT')messages++;return native.call(this,message,...rest);};const timer=setInterval(()=>{const now=performance.now();ticks++;maxGap=Math.max(maxGap,now-last);last=now;},8);let saved;try{saved=await store.writeProject(p,{expectedProjectRevision:0,createOnly:true,selectProject:false});}finally{clearInterval(timer);Worker.prototype.postMessage=native;}const actual=await store.readProject(p.job.JOB_ID),sameDigest=saved.projectSha256===actual.projectSha256;await store.removeProject(p.job.JOB_ID);return {workerUsed:messages===1,uiHeartbeat:ticks>0,timerTicks:ticks,maxTimerGapMs:Math.round(maxGap),sameDigest,rows:actual.projectData.rawResponses.length,rowCodeUnits:actual.projectData.rawResponses.map(row=>row.rawText.indexOf('é🙂'))};})()`);
  assert(workerProof.workerUsed&&workerProof.uiHeartbeat&&workerProof.sameDigest,`Worker save did not preserve its identity and UI scheduling: ${JSON.stringify(workerProof)}`);
  const workerRecovery=await evalValue(cdp,`(async()=>{const store=closedLoopProjectStore,native=Worker.prototype.postMessage;let dropped=false;Worker.prototype.postMessage=function(message,...rest){if(message.method==='WRITE_PROJECT'&&message.args[0]?.job?.JOB_ID==='WORKER-BROWSER-LOST'){this.onmessage=()=>{dropped=true;this.onerror({message:'CONTROLLED_LOST_WORKER_ACK'});};}return native.call(this,message,...rest);};let saved;try{saved=await store.writeProject(closedLoopCore.createBlankState('WORKER-BROWSER-LOST'),{expectedProjectRevision:0,createOnly:true,selectProject:false});}finally{Worker.prototype.postMessage=native;}const actual=await store.readProject(saved.job.JOB_ID);return {dropped,committedOnce:actual.revision===1&&saved.revision===1,sameDigest:actual.projectSha256===saved.projectSha256};})()`);
  assert(Object.values(workerRecovery).every(Boolean),`Lost worker acknowledgement changed the commit outcome: ${JSON.stringify(workerRecovery)}`);
  console.log(JSON.stringify({storageWorkerBrowser:true,...workerProof,...workerRecovery}));

  finishScenario("worker-save-heartbeat-and-commit-recovery",{rows:workerProof.rows,rowCodeUnits:workerProof.rowCodeUnits.every(n=>n===80000)?workerProof.rowCodeUnits[0]:null,committedOnce:workerRecovery.committedOnce});
  }
  assert(cdp.dialogs.length===0,`Unexpected browser dialogs: ${cdp.dialogs.join(' | ')}`);
  const errors=cdp.events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&['error','assert'].includes(e.params?.entry?.level)));assert(errors.length===0,`Browser/runtime errors: ${errors.map(e=>JSON.stringify(e.params)).join('\n')}`);
  const browserExecution=await executionObserver?.finish();
  assert(cdp.dialogs.length===0,`Unexpected browser dialogs: ${cdp.dialogs.join(' | ')}`);
  const finalErrors=cdp.events.filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&['error','assert'].includes(e.params?.entry?.level)));assert(finalErrors.length===0,`Browser/runtime errors: ${finalErrors.map(e=>JSON.stringify(e.params)).join('\n')}`);
  cdp.close();return {scenarios,browserExecution:browserExecution||null,dialogs:[],runtimeErrors:0};
}
async function cleanup(){
 const exited=()=>!proc||!proc.pid||proc.exitCode!==null||proc.signalCode!==null;
 const waitExit=ms=>exited()?Promise.resolve():new Promise(resolve=>{const timer=setTimeout(done,ms);function done(){clearTimeout(timer);proc.off('exit',done);resolve();}proc.once('exit',done);});
 if(!exited()){proc.kill('SIGTERM');await waitExit(300);}
 if(!exited()){proc.kill('SIGKILL');await waitExit(300);}
 assert(exited(),'Disposable Chromium did not exit during bounded cleanup');
 await finishChromiumStderr();
 // Supervised profile and fixture tempfiles belong exclusively to the parent.
 if(profile&&!laneId)fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
function verifyBrowserExtraSources(phase){
 if(phase==='before'){
const promptStart=appCoreSource.indexOf('function currentStagePrompt'),promptEnd=appCoreSource.indexOf('function operationMarkup',promptStart),currentStagePromptSource=promptStart>=0&&promptEnd>promptStart?appCoreSource.slice(promptStart,promptEnd):'';
if(!currentStagePromptSource||currentStagePromptSource.includes('clone(current)'))throw new Error('Workflow prompt preview must not deep-clone the complete project on stage navigation.');
if(!appCoreSource.includes('currentSchema&&!legacyNested&&!legacyStageRecords?p:core.migrateState(p)'))throw new Error('Current-schema projects must bypass full migration cloning during startup.');
 }else if(phase==='after'){
// reliability-v2 responsive UI source obligations (runtime browser suite above still exercises 320/393/desktop).
{
 const source=fs.readFileSync('app-core.js','utf8');for(const token of ['Exact handoff','Continue talking to the agent. Do not import a final response file yet.','Canonical state changed: NO','Execution stability','Regression lifecycle','Current evidence is contradictory','Why the application believes each requirement is established'])if(!source.includes(token))throw new Error('Missing operator reliability UI: '+token);
}

{
 const source=fs.readFileSync('app-core.js','utf8');for(const token of ['Observed reliability — this project only','Materially independent accepted operations','Observed silent failures','Approximate 95% upper bound','not a guarantee'])if(!source.includes(token))throw new Error('Missing project-local reliability presentation: '+token);
}


// Mobile responsiveness regression: hashing must remain computation-only, and provenance must not duplicate large raw/prompt payloads per accepted field.
{
 const hashSource=fs.readFileSync('hash.js','utf8'),appSource=fs.readFileSync('app-core.js','utf8');
 for(const token of ['document.','addEventListener(','requestAnimationFrame('])if(hashSource.includes(token))throw new Error('hash.js contains UI/runtime scheduling logic: '+token);
 for(const token of ['Long-section navigation belongs to the UI layer','scheduleMatchedScrollJumps','elementFromPoint','Provenance source records'])if(!appSource.includes(token))throw new Error('Missing mobile responsiveness regression protection: '+token);
 if(appSource.includes("raw?details('Preserved raw response',raw)"))throw new Error('Provenance regressed to duplicating the full raw response inside every field trace.');
}


// reliability-hardening-final: context-aware action-first verification and verified-byte transfer remain visible without architecture-first clutter.
{
 const source=fs.readFileSync('app-core.js','utf8'),engineSource=fs.readFileSync('workflow-engine.js','utf8');
 for(const token of ['What you need to do now','Advanced verification details','Exact handoff — send / do not send / return','Download exact bytes','data-download-artifact','stagePurposeMarkup','verified artifact ready for transfer'])if(!source.includes(token))throw new Error('Missing action-first verification/artifact UX: '+token);
 if(!engineSource.includes("[22,23,24,25].includes(stage)"))throw new Error('Stage 22 is still omitted from exact finished-product handoff.');
 if(!source.includes('Stored bytes no longer match the canonical filename, byte size, and SHA-256. Download was blocked.'))throw new Error('Artifact download does not fail closed on byte-identity mismatch.');
}
 }else throw new Error('Unknown browser-extra source phase');
}

if(laneId||process.argv.includes('--project-link-picker-only')){
 const reports=[],originalLog=console.log;
 console.log=(...args)=>{if(args.length===1&&typeof args[0]==='string'&&args[0].startsWith('{')){let value;try{value=JSON.parse(args[0]);}catch{}if(value&&typeof value==='object')reports.push(value);}originalLog(...args);};
 let result,primaryError;
 try{if(laneId)assert(browserExtraSourceFingerprint()===process.env.CLOSED_LOOP_BROWSER_EXTRA_SOURCE_FINGERPRINT,'Child source fingerprint differs before execution');else verifyBrowserExtraSources('before');await launchBrowserExtra();result=await main();}
 catch(error){primaryError=error;throw error;}
 finally{const cleanupErrors=[];try{executionObserver?.close();}catch(error){cleanupErrors.push(error);}try{await cleanup();}catch(error){cleanupErrors.push(error);}console.log=originalLog;if(cleanupErrors.length){if(primaryError)for(const error of cleanupErrors)console.error('BROWSER_EXTRA_CLEANUP_DIAGNOSTIC: '+(error?.stack||error));else throw cleanupErrors[0];}}
 if(laneId){assert(result,'Browser-extra lane did not finish');assert(browserExtraSourceFingerprint()===process.env.CLOSED_LOOP_BROWSER_EXTRA_SOURCE_FINGERPRINT,'Child source fingerprint differs after execution');assert(Date.now()<Number(process.env.CLOSED_LOOP_BROWSER_EXTRA_DEADLINE_AT),'Child completed after aggregate deadline');console.log(JSON.stringify({browserExtraChild:{schema:'closed-loop-browser-extra-child/1',laneId,invocationId:process.env.CLOSED_LOOP_BROWSER_EXTRA_INVOCATION_ID,sourceFingerprint:process.env.CLOSED_LOOP_BROWSER_EXTRA_SOURCE_FINGERPRINT,complete:true,...result,reports}}));}
 else verifyBrowserExtraSources('after');
}else{
 const result=await superviseBrowserExtra({cwd:process.cwd(),script:'verify-browser-extra.mjs',deadlineMs:600000,startedAt:performance.timeOrigin,sourceChecks:verifyBrowserExtraSources,expected:await loadBrowserExpectedSite()});
 for(const child of result.rawChildren){process.stdout.write(child.stdoutWithoutTerminal);if(child.stderr)process.stderr.write(child.stderr);}
 const stale=result.reports.filter(row=>row.storageReliabilityStalePart),custody=result.reports.filter(row=>row.storageReliabilityBrowserPart);
 assert(stale.length===1&&custody.length===1,'Missing or duplicate storage reliability constituent');
 console.log(JSON.stringify({storageReliabilityBrowser:true,...stale[0].storageReliabilityStalePart,...custody[0].storageReliabilityBrowserPart.packageCustodyProof,...custody[0].storageReliabilityBrowserPart.importCommitProof,importSurvivedReload:custody[0].storageReliabilityBrowserPart.importSurvivedReload}));
 result.browserExtraAggregate.elapsedMs=Date.now()-performance.timeOrigin;assert(result.browserExtraAggregate.elapsedMs<600000,'Final report exceeded absolute browser-extra deadline');
 console.log(JSON.stringify({browserExtraVerified:true,completeBrowserExtraAggregate:true,browserExtraAggregate:result.browserExtraAggregate,browserExecution:result.browserExecution,exactPromptCopy:true,pendingProposalReload:true,successfulExport:true,successfulImport:true,canonicalDataRoundTrip:true,retainedNotDuplicated:true,retainedDeleteSuppression:true,projectLifecycleFunctional:true,blockerControl:true,freshContextControlContextual:true,blobPersistence:true,artifactIdempotence:true,twoTabConflict:true,storageFailureRollback:true,transactionMutatorLifetime:true,closedConnectionPromptSave:true,runtimeErrors:0},null,2));
 if(process.stdout.writableNeedDrain)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{process.stdout.off('drain',done);reject(new Error('Final browser-extra output exceeded absolute deadline'));},Math.max(0,performance.timeOrigin+600000-Date.now()));function done(){clearTimeout(timer);resolve();}process.stdout.once('drain',done);});
 assert(Date.now()<performance.timeOrigin+600000,'Final browser-extra output exceeded absolute deadline');
}
