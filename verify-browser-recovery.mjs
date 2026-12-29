import {verifyManifestCurrentWorkRecoveryBrowser} from './test-manifest-current-work-recovery-browser.mjs';
import {verifyResponseRetryBrowser} from './test-response-retry-browser.mjs';
import {verifyHumanJobControls} from './test-human-job-controls.mjs';
import {downloadSyntheticHandoff} from './test-browser-handoff-authorization.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createOperatorBrowser,digest} from './operator-browser-driver.mjs';
import {readStoreArchive} from './test-zip.mjs';
import {responseFixture,OBJECTIVE} from './operator-journey-fixtures.mjs';
globalThis.dispatchEvent=()=>true;
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const engine=globalThis.closedLoopWorkflowEngine,schema=globalThis.closedLoopWorkflowSchema;
const directory=path.resolve(process.env.RECOVERY_EVIDENCE_DIR||'recovery-browser-evidence'),browser=await createOperatorBrowser({directory,captureExecution:true});
const report={basis:'SYNTHETIC_EXTERNAL_COUNTERPART_WITH_ACTUAL_BROWSER_CONTROLS_INDEXEDDB_AND_FILE_TRANSPORT',physicalDevice:false,humanIndependenceEstablished:false,cases:[],failures:[],complete:false};
const record=(name,details={})=>report.cases.push({name,...details,result:'PASS'});
async function state(){return browser.project();}
async function position(){const h=await browser.navigationHistory();return h.entries[h.currentIndex];}
async function selectRetainedVersion(checkpointId){
 assert.ok(typeof checkpointId==='string'&&checkpointId.length,'RECOVERY_CHECKPOINT_ID_REQUIRED');
 const inspectPage=()=>browser.evaluate(`(()=>{
  const picker=document.querySelector('#history-version'),ids=Array.from(picker.options,option=>option.value);
  return {found:ids.includes(${JSON.stringify(checkpointId)}),first:ids[0],
    older:document.querySelector('#history-older-page')?.disabled===false,
    newer:document.querySelector('#history-newer-page')?.disabled===false};
 })()`);
 let page=await inspectPage();
 for(const direction of ['older','newer']){
  const visits=new Map();
  while(!page.found&&page[direction]){
   // Saving the departing scroll position can stale the displayed cursor. The
   // first click refreshes that page, and the next uses its renewed controls.
   const attempts=visits.get(page.first)||0;
   assert(attempts<2,'RECOVERY_HISTORY_PAGING_DID_NOT_ADVANCE');
   visits.set(page.first,attempts+1);
   await browser.click('#history-'+direction+'-page');
   page=await inspectPage();
  }
  if(page.found)break;
 }
 assert.ok(page.found,'RECOVERY_CHECKPOINT_ABSENT_FROM_VISIBLE_HISTORY_PAGES: '+checkpointId);
 await browser.fill('#history-version',checkpointId);
 assert.equal(await browser.evaluate("document.querySelector('#history-version').value"),checkpointId,'RECOVERY_EXACT_CHECKPOINT_SELECTION');
}
async function stageFiles(){const selector=await browser.evaluate(`(()=>{for(const candidate of ['#next-export-prompt-file','#download-execution-package']){const node=document.querySelector(candidate);if(node&&!node.disabled)return candidate;}return null;})()`);assert.ok(selector,'No consolidated stage-file package control is available.');const [archive]=await downloadSyntheticHandoff(browser,selector,{syntheticProject:true});const entries=readStoreArchive(archive.bytes),manifest=JSON.parse(Buffer.from(entries.find(e=>e.canonicalPath==='manifest.json').bytes).toString()),instructionBytes=Buffer.from(entries.find(e=>e.canonicalPath==='instruction.txt').bytes);for(const member of manifest.members){const bytes=entries.find(e=>e.canonicalPath===member.canonicalPath)?.bytes;assert.ok(bytes);assert.equal(digest(bytes),member.sha256);assert.equal(bytes.length,member.byteSize);}const p=(await state()).project,prompt=p.projectData.generatedPrompts.find(row=>row.instructionId===manifest.promptIdentity.instructionId);return {schema,engine,prompt,manifest,instructionBytes,contextFiles:manifest.contextFiles.map(file=>({filename:file.path,bytes:Buffer.from(entries.find(e=>e.canonicalPath===file.path).bytes)}))};}
async function uploadValid({reloadSelection=false}={}){const files=await stageFiles(),response=responseFixture(files);await browser.selectFiles('#response-json-file',[{filename:'response.json',bytes:Buffer.from(JSON.stringify(response)+'\n')}]);if(reloadSelection){const selectedEntry=await position();await browser.reload();assert.ok((await browser.evaluate(`document.querySelector('#response-file-status').textContent`)).includes('bytes saved'));assert.equal((await state()).project.projectData.rawResponses.length,0);await browser.click('[data-view="Project"]');await browser.fill('[data-job="JOB_TITLE"]','Disposable selection continuation');await browser.click('#save-job');await browser.restoreEntry(selectedEntry.id);record('Selected response file remains unvalidated and its exact bytes survive reload and version restoration');}await browser.click('#process-response-file');assert.ok(await browser.exists('#accept-proposal'));return response;}
async function verifyPendingRestoration({failCheckpoint=false}={}){
 const prefix=failCheckpoint?'Failed departing checkpoint':'Pending departing checkpoint';
 await browser.click('#new-project');await browser.fill('[data-job="JOB_TITLE"]',prefix+' — first');await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]',OBJECTIVE);await browser.click('#save-job');
 const firstEntry=await position(),firstState=await browser.evaluate('structuredClone(history.state)');
 await browser.click('[data-view="Project"]');await browser.fill('[data-job="JOB_TITLE"]',prefix+' — second');await browser.click('#save-job');await browser.click('[data-view="Project"]');
 const before=await browser.readProject(),jobId=before.job.JOB_ID,latestDraft=prefix+' — latest uncommitted draft';let traversal;
 const titleDraftSelector=await browser.evaluate(`'#'+CSS.escape(document.querySelector('[data-job="JOB_TITLE"]').id)`);
 // Leaving a browser entry is allowed to replace that same entry with its final
 // durable checkpoint/view. Re-read the recorded destination after departure
 // instead of comparing Back navigation with the earlier, pre-departure state.
 const navigationAfterDeparture=await browser.navigationHistory(),recordedFirst=navigationAfterDeparture.entries.find(entry=>entry.id===firstEntry.id);
 assert.ok(recordedFirst,'RESTORATION_BROWSER_DESTINATION_ORACLE: recorded destination entry disappeared');
 const recordedFirstCheckpoint=new URL(recordedFirst.url).searchParams.get('version');assert.ok(recordedFirstCheckpoint,'RESTORATION_BROWSER_DESTINATION_ORACLE: recorded destination checkpoint is missing');const recordedFirstView=await browser.evaluate(`closedLoopProjectStore.readHistoryView(${JSON.stringify(jobId)},${JSON.stringify(recordedFirstCheckpoint)})`),recordedFirstState={...firstState,checkpointId:recordedFirstCheckpoint,view:recordedFirstView};
 // Hold only transaction scheduling. This barrier writes no canonical state.
 await browser.evaluate(`new Promise((resolve,reject)=>{const request=indexedDB.open(closedLoopProjectStore.DB_NAME);request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction(closedLoopProjectStore.stores.meta,'readwrite'),store=tx.objectStore(closedLoopProjectStore.stores.meta),barrier={released:false};globalThis.__restorationCaptureBarrier=barrier;const pump=()=>{const get=store.get('selectedProject');get.onerror=()=>reject(get.error);get.onsuccess=()=>{resolve(true);if(!barrier.released)pump();};};tx.oncomplete=()=>{db.close();barrier.completed=true;};tx.onabort=()=>{db.close();reject(tx.error);};pump();};})`);
 let pending,finished,result;
 try{
  await browser.fill('[data-job="JOB_TITLE"]',prefix+' — first admitted draft');await browser.fill('[data-job="JOB_TITLE"]',latestDraft);
  if(failCheckpoint)await browser.evaluate(`globalThis.__closedLoopStorageFault='before-history-checkpoint'`);
  traversal=browser.restoreEntry(firstEntry.id);
  pending=await browser.evaluate(`(async()=>{const threshold=closedLoopOperationLatencyEvidence().thresholdMs,started=performance.now();while(document.querySelector('#app').getAttribute('aria-busy')!=='true'){if(performance.now()-started>10000)throw new Error('RESTORATION_BROWSER_OWNERSHIP_ORACLE: restoration never claimed controls');await new Promise(resolve=>setTimeout(resolve,20));}await new Promise(resolve=>setTimeout(resolve,threshold+50));window.scrollTo(0,document.scrollingElement.scrollHeight);window.dispatchEvent(new Event('scroll'));const status=document.querySelector('#app-operation-status'),rect=status.getBoundingClientRect();return {thresholdMs:threshold,busy:document.querySelector('#app').getAttribute('aria-busy'),disabled:[...document.querySelectorAll('button,input,select,textarea')].every(node=>node.disabled),loading:!status.hidden&&rect.height>0&&rect.bottom>0&&rect.top<innerHeight,nativeEntry:structuredClone(history.state)};})()`);
 }finally{
  await browser.evaluate(`(()=>{if(globalThis.__restorationCaptureBarrier)globalThis.__restorationCaptureBarrier.released=true;return true;})()`);
  try{if(traversal)await traversal;}finally{await browser.evaluate('delete globalThis.__closedLoopStorageFault');}
 }
 assert.equal(pending.busy,'true','RESTORATION_BROWSER_OWNERSHIP_ORACLE');assert.equal(pending.disabled,true,'RESTORATION_BROWSER_OWNERSHIP_ORACLE');assert.equal(pending.loading,true,'RESTORATION_BROWSER_LOADING_ORACLE');assert.deepEqual(pending.nativeEntry,recordedFirstState,'RESTORATION_BROWSER_DESTINATION_ORACLE');
 finished=await browser.evaluate(`({busy:document.querySelector('#app').getAttribute('aria-busy'),loading:!document.querySelector('#app-operation-status').hidden,errorVisible:!document.querySelector('#operation-error').hidden,errorText:document.querySelector('#operation-error').textContent,title:document.querySelector('[data-job="JOB_TITLE"]')?.value||null,nativeEntry:structuredClone(history.state),latency:closedLoopOperationLatencyEvidence().samples.filter(sample=>sample.kind==='restoration').at(-1)})`);
 assert.equal(finished.busy,null);assert.equal(finished.loading,false);assert.ok(finished.latency.durationMs>=pending.thresholdMs);
 if(failCheckpoint){
  assert.deepEqual(await browser.readProject(),before,'RESTORATION_BROWSER_CHECKPOINT_FAILURE_ORACLE');assert.equal(finished.title,latestDraft,'RESTORATION_BROWSER_CHECKPOINT_FAILURE_ORACLE');assert.ok(finished.errorVisible&&finished.errorText,'RESTORATION_BROWSER_CHECKPOINT_FAILURE_ORACLE');assert.equal(finished.latency.outcome,'FAILED');
  await browser.evaluate('delete globalThis.__closedLoopStorageFault');
  const repairedDraft=latestDraft+' — retained after retry';await browser.fill('[data-job="JOB_TITLE"]',repairedDraft);
  // A normal export waits for the operator-owned departure capture and verifies actual downloaded backup bytes.
  const backup=await state(),retained=await browser.evaluate(`(async()=>{const store=closedLoopProjectStore,history=await store.historyList(${JSON.stringify(jobId)});for(const entry of history.entries.slice().reverse()){const view=await store.readHistoryView(${JSON.stringify(jobId)},entry.id);if(view?.drafts?.[${JSON.stringify(titleDraftSelector)}]?.value===${JSON.stringify(repairedDraft)})return {checkpointId:entry.id,view};}return null;})()`);
  assert.ok(retained,'RESTORATION_BROWSER_RETRY_DRAFT_ORACLE');assert.deepEqual(await browser.evaluate('structuredClone(history.state)'),recordedFirstState,'RESTORATION_BROWSER_FAILED_ENTRY_ORACLE');
  await selectRetainedVersion(recordedFirstCheckpoint);await browser.click('#history-restore');assert.equal((await browser.readProject()).job.JOB_TITLE,prefix+' — first');
  result={retainedCheckpoint:retained.checkpointId,backupSha256:digest(backup.file.bytes)};
 }else{
  assert.equal((await browser.readProject()).job.JOB_TITLE,prefix+' — first');assert.equal(finished.latency.outcome,'COMPLETED');
  const retained=await browser.evaluate(`(async()=>{const store=closedLoopProjectStore,history=await store.historyList(${JSON.stringify(jobId)});for(const entry of history.entries.slice().reverse()){const view=await store.readHistoryView(${JSON.stringify(jobId)},entry.id);if(view?.drafts?.[${JSON.stringify(titleDraftSelector)}]?.value===${JSON.stringify(latestDraft)})return {checkpointId:entry.id,view};}return null;})()`);assert.ok(retained,'RESTORATION_BROWSER_LATEST_DRAFT_ORACLE');
  await selectRetainedVersion(retained.checkpointId);await browser.click('#history-restore');assert.equal(await browser.evaluate(`document.querySelector('[data-job="JOB_TITLE"]').value`),latestDraft);await browser.reload();assert.equal(await browser.evaluate(`document.querySelector('[data-job="JOB_TITLE"]').value`),latestDraft);
  const exported=await state();await browser.selectFiles('#import-file',[{filename:'retained-draft.closed-loop.json.gz',bytes:exported.file.bytes}]);await selectRetainedVersion(retained.checkpointId);await browser.click('#history-restore');assert.equal(await browser.evaluate(`document.querySelector('[data-job="JOB_TITLE"]').value`),latestDraft);assert.equal((await browser.readProject()).job.JOB_TITLE,before.job.JOB_TITLE);
  result={retainedCheckpoint:retained.checkpointId,backupSha256:digest(exported.file.bytes)};
 }
 record(prefix+' preserves admitted drafts, recorded destinations, visible feedback and recovery through actual browser controls',{pending,finished,...result});
}

const accepted=p=>p.projectData.acceptedChanges.filter(row=>!row.invalidatedBy);
async function verifyImportedView(pendingBackup){
 await browser.click('#new-project');await browser.fill('[data-job="JOB_TITLE"]','Import destination draft fixture');await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]',OBJECTIVE);await browser.click('#save-job');
 await browser.click('[data-view="Project"]');const destinationDraft='Imported project retained unsaved draft';await browser.fill('[data-job="JOB_TITLE"]',destinationDraft);const backup=await state();
 await browser.click('#new-project');const departing=await browser.readProject();await browser.fill('[data-job="JOB_TITLE"]','Foreign departing project draft');
 await browser.selectFiles('#import-file',[{filename:backup.file.filename,bytes:backup.file.bytes}]);
 const importedView=await browser.evaluate(`(async()=>({jobId:history.state?.jobId,browserDraft:history.state?.view?.drafts?.['#job-JOB_TITLE']?.value,visibleDraft:document.querySelector('#job-JOB_TITLE')?.value,storedDraft:(await closedLoopProjectStore.readHistoryView(history.state?.jobId))?.drafts?.['#job-JOB_TITLE']?.value}))()`);
 assert.equal(importedView.jobId,backup.project.job.JOB_ID,'IMPORT_DESTINATION_IDENTITY_ORACLE');
 for(const key of ['browserDraft','visibleDraft','storedDraft'])assert.equal(importedView[key],destinationDraft,'IMPORT_DESTINATION_DRAFT_ORACLE: '+key);
 await browser.reload();assert.equal(await browser.evaluate(`document.querySelector('#job-JOB_TITLE')?.value`),destinationDraft,'IMPORT_RELOAD_DRAFT_ORACLE');
 assert.equal(await browser.evaluate(`closedLoopProjectStore.readProject(${JSON.stringify(departing.job.JOB_ID)}).then(project=>project.projectSha256)`),departing.projectSha256,'IMPORT_DEPARTING_PROJECT_ORACLE');
 record('Backup import activates the destination draft before browser history capture; reload preserves its own draft without cross-project contamination',{destinationJobId:backup.project.job.JOB_ID,departingJobId:departing.job.JOB_ID,backupSha256:backup.file.sha256,importedView});
 await browser.selectFiles('#import-file',[{filename:pendingBackup.file.filename,bytes:pendingBackup.file.bytes}]);
 assert.ok(await browser.exists('#replacement-confirmation'),'IMPORT_PENDING_CONFIRMATION_ORACLE');assert.ok(await browser.evaluate(`Boolean(history.state?.view?.pendingMutation)`),'IMPORT_BROWSER_PENDING_CONFIRMATION_ORACLE');
 assert.deepEqual((await browser.readProject()).projectData,pendingBackup.project.projectData,'IMPORT_UNACCEPTED_CANONICAL_STATE_ORACLE');
 await browser.reload();assert.ok(await browser.exists('#replacement-confirmation'),'IMPORT_RELOAD_PENDING_CONFIRMATION_ORACLE');
 assert.deepEqual((await browser.readProject()).projectData,pendingBackup.project.projectData,'IMPORT_RELOAD_UNACCEPTED_CANONICAL_STATE_ORACLE');
 record('Import and reload preserve the saved unaccepted replacement confirmation and accepted canonical state',{destinationJobId:pendingBackup.project.job.JOB_ID,backupSha256:pendingBackup.file.sha256});
}
try{
 report.manifestCurrentWorkRecovery=await verifyManifestCurrentWorkRecoveryBrowser(browser,{schema,engine});
 for(const observation of report.manifestCurrentWorkRecovery.verificationObservations)record(observation.checkId,{observation});
 record('Equivalent response transfers preserve the original proposal and current operator action',await verifyResponseRetryBrowser(browser));
 await verifyHumanJobControls(browser,record);
 await browser.click('#new-project');await browser.fill('[data-job="JOB_TITLE"]','Disposable recoverable acceptance journey');await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]',OBJECTIVE);await browser.click('#save-job');
 assert.equal(await browser.evaluate(`document.querySelector('#next-required-action')!==null`),true,'Saving project information did not open the next operation');
 assert.match(await browser.evaluate(`document.querySelector('#stage-files').closest('.panel').querySelector('.section-intro').textContent`),/No separate intent file is required/,'EMPTY_INTAKE_GUIDANCE_ORACLE');
 const unicodeFilename='re\u0301sume\u0301-中文.txt',unicodeBytes=Buffer.from('Unicode transport with exact UTF-8 bytes: é🙂\n');
 await browser.selectFiles('#stage-files',[{filename:unicodeFilename,bytes:unicodeBytes}]);
 const initial=await state(),startEntry=await position();
 assert.match(await browser.evaluate(`document.querySelector('#stage-files').closest('.panel').querySelector('.section-intro').textContent`),/1 supplied Stage 01 file is retained with verified bytes/,'RETAINED_INTAKE_GUIDANCE_ORACLE');
 const unicodeArtifact=initial.project.projectData.artifacts.find(row=>row.rawFilename===unicodeFilename);assert.ok(unicodeArtifact);assert.equal(unicodeArtifact.canonicalPath,'résumé-中文.txt');const unicodeBackupMember=initial.package.artifacts.find(row=>row.artifactId===unicodeArtifact.id);assert.equal(unicodeBackupMember.filename,unicodeFilename);assert.deepEqual(Buffer.from(unicodeBackupMember.base64,'base64'),unicodeBytes);
 record('Unicode file selection retains original filename and exact bytes in IndexedDB and exported backup',{rawFilename:unicodeFilename,canonicalPath:unicodeArtifact.canonicalPath,sha256:digest(unicodeBytes)});
 await uploadValid({reloadSelection:true});await browser.click('#accept-proposal');await browser.click('#confirm-stage-one');
 await browser.fill('#stage-picker',2);await stageFiles();const before=await state(),beforeEntry=await position();assert.equal(accepted(before.project).length,1);
 // Selection spans every registered stage. It cannot rewind accepted data.
 for(const selected of Object.keys(schema.STAGE_CONTRACTS).map(Number)){await browser.fill('#stage-picker',selected);assert.equal(await browser.evaluate(`Number(document.querySelector('#stage-picker').value)`),selected);}
 assert.deepEqual((await state()).project.projectData,before.project.projectData);record('Ordinary selection opens each of all 30 stages in the active version without changing project data');
 await browser.fill('#stage-picker',1);await browser.fill('#accepted-refinement-reason','Reassess the retained input for the same requested output.');await browser.click('#refine-accepted-response');
 const prepared=await state();assert.deepEqual(accepted(prepared.project),accepted(before.project));assert.ok(prepared.project.projectData.generatedPrompts.some(row=>row.stage===2&&!row.invalidatedBy));record('Replacement execution preserves accepted result and pending dependent work');
 await uploadValid();await browser.click('#accept-proposal');assert.ok(await browser.exists('#replacement-confirmation'));
 const confirmation=await browser.evaluate(`(()=>{const n=document.querySelector('#replacement-confirmation'),r=n.getBoundingClientRect();return {top:r.top,height:innerHeight,roundingTolerance:1/devicePixelRatio,text:n.innerText};})()`);assert.ok(confirmation.top>=-confirmation.roundingTolerance&&confirmation.top<confirmation.height&&confirmation.text.includes('Stage 02')&&confirmation.text.includes('History'),'Replacement impact was incomplete or not brought into view: '+JSON.stringify(confirmation));
 const unanswered=await state();assert.equal(accepted(unanswered.project).length,1);await browser.click('#keep-current-progress');assert.deepEqual(accepted((await state()).project),accepted(unanswered.project));
 await browser.reload();const reloaded=await state();assert.equal(accepted(reloaded.project).length,1);assert.ok(reloaded.project.projectData.responseProposals.some(row=>row.status==='PENDING_OPERATOR_REVIEW'));record('Cancellation and unanswered confirmation survive reload without accepting or invalidating');
 await browser.fill('#stage-picker',1);await browser.click('#accept-proposal');await browser.click('#accept-replacement');const after=await state(),afterEntry=await position();assert.equal(after.project.projectData.acceptedChanges.length,2);assert.ok(after.project.projectData.generatedPrompts.filter(row=>row.stage===2).every(row=>row.invalidatedBy));record('Confirmed replacement commits once and invalidates pending dependent work');
 for(const destination of [beforeEntry,afterEntry,startEntry,beforeEntry,afterEntry]){await browser.restoreEntry(destination.id);const restored=await state(),actual=restored.project,expected=destination.id===beforeEntry.id?before.project:destination.id===afterEntry.id?after.project:initial.project;assert.deepEqual(actual.projectData,expected.projectData);assert.deepEqual(actual.stages,expected.stages);const member=restored.package.artifacts.find(row=>row.artifactId===unicodeArtifact.id);assert.equal(member.filename,unicodeFilename);assert.deepEqual(Buffer.from(member.base64,'base64'),unicodeBytes);}record('Native history restores complete destination versions and exact Unicode artifact bytes across arbitrary retained-entry distances',{traversals:5});
 await browser.click('#history-undo');const undone=await state();await browser.click('#history-redo');assert.deepEqual((await state()).project.projectData,after.project.projectData);record('Undo and Redo restore project state through the same checkpoint mechanism');
 await browser.restoreEntry(beforeEntry.id);await browser.click('[data-view="Project"]');await browser.fill('[data-job="JOB_TITLE"]','Retained alternative continuation');await browser.click('#save-job');if(await browser.exists('#accept-replacement'))await browser.click('#accept-replacement');
 const branched=await state();assert.ok(branched.package.recovery.entries.some(entry=>entry.id===new URL(afterEntry.url).searchParams.get('version')));record('New continuation keeps the previous forward version in application History');
 await selectRetainedVersion(new URL(afterEntry.url).searchParams.get('version'));await browser.click('#history-restore');assert.deepEqual((await state()).project.projectData,after.project.projectData);
 const exported=await state();await browser.selectFiles('#import-file',[{filename:'recovery.closed-loop.json.gz',bytes:exported.file.bytes}]);const imported=await state();assert.deepEqual(imported.project.projectData,exported.project.projectData);for(const entry of exported.package.recovery.entries)assert.ok(imported.package.recovery.entries.some(saved=>saved.id===entry.id));record('Actual exported backup bytes restore active data and retained alternatives');
 await browser.openUrl(beforeEntry.url);assert.deepEqual((await state()).project.projectData,before.project.projectData);record('Saved-version direct link resolves the named complete version');
 const removalVersion=await state(),removalEntry=await position(),removedJobId=removalVersion.project.job.JOB_ID;
 await browser.click('[data-view="Project"]');await browser.click('#project-management>summary');await browser.click('#project-danger-zone>summary');await browser.fill('#delete-project-confirmation',removedJobId);const removalFeedback=await browser.evaluate(`({label:document.querySelector('#delete-project').textContent,explanation:document.querySelector('#project-danger-zone .notice').textContent})`);assert.doesNotMatch(removalFeedback.label,/permanent|irreversible|erase/i,'Removal must not falsely describe restorable versions as permanently erased');assert.match(removalFeedback.label,/remove/i);assert.match(removalFeedback.explanation,/History/);report.removalFeedback=removalFeedback;await browser.click('#delete-project');assert.notEqual((await state()).project.job.JOB_ID,removedJobId);
 await browser.fill('#history-project',removedJobId);await selectRetainedVersion(new URL(removalEntry.url).searchParams.get('version'));await browser.click('#history-restore');const recoveredRemoval=await state();assert.equal(recoveredRemoval.project.job.JOB_ID,removedJobId);assert.deepEqual(recoveredRemoval.project.projectData,removalVersion.project.projectData);assert.deepEqual(recoveredRemoval.project.stages,removalVersion.project.stages);record('Application History restores a removed project as its complete saved version');
 const beforeFileCorrection=await state(),beforeFileCorrectionEntry=await position(),correctionBytes=Buffer.from('Additional authoritative input for this disposable project.\n');
 // The backup observation opened Project actions. Close that owned disclosure
 // before using the Workflow tab through the actual pointer hit target.
 if(await browser.evaluate(`Boolean(document.querySelector('#project-actions-toggle')?.closest('details')?.open)`))await browser.click('#project-actions-toggle');
 await browser.click('[data-view="Workflow"]');await browser.fill('#stage-picker',1);await browser.selectFiles('#stage-files',[{filename:'additional-input.txt',bytes:correctionBytes}]);assert.ok(await browser.exists('#replacement-confirmation'));assert.ok((await browser.evaluate(`document.querySelector('#replacement-confirmation').innerText`)).includes('Stage 02'));const pendingFileCorrection=await state(),pendingFileEntry=await position();assert.deepEqual(pendingFileCorrection.project.projectData,beforeFileCorrection.project.projectData);assert.ok(pendingFileCorrection.package.artifacts.some(row=>row.filename==='additional-input.txt'&&Buffer.from(row.base64,'base64').equals(correctionBytes)));
 await browser.reload();assert.ok(await browser.exists('#replacement-confirmation'),'Reload must restore the pending in-page replacement confirmation from the saved view.');await browser.click('#keep-current-progress');assert.deepEqual((await state()).project.projectData,beforeFileCorrection.project.projectData);await selectRetainedVersion(new URL(pendingFileEntry.url).searchParams.get('version'));await browser.click('#history-restore');assert.ok(await browser.exists('#replacement-confirmation'));await browser.click('#accept-replacement');const afterFileCorrection=await state(),afterFileCorrectionEntry=await position();assert.equal(accepted(afterFileCorrection.project).filter(row=>row.stage===1).length,0);assert.ok(afterFileCorrection.project.projectData.generatedPrompts.filter(row=>row.stage===2).every(row=>row.invalidatedBy));
 await assert.rejects(selectRetainedVersion('missing-checkpoint-for-recovery-test'),/RECOVERY_CHECKPOINT_ABSENT_FROM_VISIBLE_HISTORY_PAGES/);
 for(const [entry,expected] of [[beforeFileCorrectionEntry,beforeFileCorrection],[afterFileCorrectionEntry,afterFileCorrection],[beforeFileCorrectionEntry,beforeFileCorrection]]){await selectRetainedVersion(new URL(entry.url).searchParams.get('version'));await browser.click('#history-restore');const recovered=await state();assert.deepEqual(recovered.project.projectData,expected.project.projectData);assert.deepEqual(recovered.project.stages,expected.project.stages);for(const file of expected.package.artifacts){const actual=recovered.package.artifacts.find(row=>row.artifactId===file.artifactId);assert.ok(actual);assert.deepEqual(Buffer.from(actual.base64,'base64'),Buffer.from(file.base64,'base64'));}}record('File correction confirmation, cancellation, reload, saved candidate acceptance and reversal preserve exact bytes and matching dependent progress');
 // Deliberate storage corruption is the isolated invalid input for this gate;
 // the valid state and its prerequisites arose from the preceding UI journey.
 const validRecovery=await state(),validRecoveryEntry=await position(),damagedJobId=validRecovery.project.job.JOB_ID;
 await browser.evaluate(`new Promise((resolve,reject)=>{const request=indexedDB.open('closed-loop-reliability');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction(['projects','artifacts'],'readwrite'),projects=tx.objectStore('projects'),files=tx.objectStore('artifacts'),row=projects.get(${JSON.stringify(damagedJobId)}),file=files.get(${JSON.stringify(unicodeArtifact.id)});row.onsuccess=()=>{const value=row.result;value.project.job.JOB_TITLE='Deliberately damaged disposable recovery case';projects.put(value);};file.onsuccess=()=>{const value=file.result;value.blob=new Blob(['Preserved corrupt bytes']);files.put(value);};tx.oncomplete=()=>{db.close();history.replaceState(null,'',location.pathname);resolve(true);};tx.onabort=()=>reject(tx.error);};})`);
 await browser.reload();assert.ok(await browser.exists('#quarantine-notice'));assert.ok((await browser.evaluate(`document.querySelector('#history-control > summary').textContent`)).includes('Recovery needed'));assert.notEqual((await state()).project.job.JOB_ID,damagedJobId);
 await browser.click(`[data-quarantine-history="${damagedJobId}"]`);await selectRetainedVersion(new URL(validRecoveryEntry.url).searchParams.get('version'));await browser.click('#history-restore');const restoredIntegrity=await state();assert.equal(restoredIntegrity.project.job.JOB_ID,damagedJobId);assert.deepEqual(restoredIntegrity.project.projectData,validRecovery.project.projectData);assert.deepEqual(Buffer.from(restoredIntegrity.package.artifacts.find(row=>row.artifactId===unicodeArtifact.id).base64,'base64'),unicodeBytes);assert.ok(await browser.exists('#quarantine-notice'));record('Actual IndexedDB corruption is quarantined on reload; History restores the compatible valid project and original file bytes while retaining the damaged evidence');
 await browser.click('[data-quarantine-export]');await browser.fill('#backup-passphrase','Disposable browser quarantine evidence password');const [quarantineExport]=await browser.download('#backup-password-continue');const encryptedEvidence=JSON.parse(quarantineExport.bytes);assert.equal(encryptedEvidence.schema,'closed-loop-encrypted-export/1');assert.equal(encryptedEvidence.algorithm,'AES-256-GCM');
 await browser.click('[data-quarantine-remove]');assert.equal(await browser.exists('#quarantine-notice'),false);assert.deepEqual((await state()).project.projectData,validRecovery.project.projectData);record('Recovery controls export protected evidence and remove only the damaged copy while preserving the restored project and History');
 await verifyPendingRestoration();await verifyPendingRestoration({failCheckpoint:true});await verifyImportedView(pendingFileCorrection);
 assert.deepEqual(browser.exceptions(),[]);report.browserExecution=await browser.executionEvidence();report.complete=true;
}catch(error){if(error.manifestCurrentWorkRecovery)report.manifestCurrentWorkRecovery=error.manifestCurrentWorkRecovery;report.failures.push({message:error.stack});process.exitCode=1;try{await browser.inspect(1);}catch{}}
finally{report.events=browser.events;fs.writeFileSync(path.join(directory,'recovery.json'),JSON.stringify(report,null,2)+'\n');await browser.close();}
console.log(JSON.stringify({browserRecovery:report.complete,...report},null,2));
