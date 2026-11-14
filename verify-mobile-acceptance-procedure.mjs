import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createOperatorBrowser,digest} from './operator-browser-driver.mjs';
import {readStoreArchive} from './test-zip.mjs';
import {zipFixture} from './test-inbound-archive-parser.mjs';
import {OBJECTIVE,responseFixture} from './operator-journey-fixtures.mjs';
import {downloadSyntheticHandoff} from './test-browser-handoff-authorization.mjs';
import {syntheticMobileTargetFacts} from './mobile-evidence-test-fixture.mjs';
import {verifyMobileAcceptanceEvidence,REQUIRED_MOBILE_RECEIPT_KINDS,MOBILE_ACCEPTANCE_ORIGIN,MOBILE_ACCEPTANCE_BASE_PATH} from './verify-mobile-acceptance-evidence.mjs';

// Controlling specification 45.1/45.2. The whole acceptance procedure is
// performed through the visible controls of a locally served build in a
// disposable Chromium profile, by a declared synthetic performer against a
// target that does not require a physical device. It proves the procedure can
// be completed and the evidence exported; it is never physical-device evidence.
// It must not run against the deployed origin and never emulates an iPhone:
// the gate must refuse this evidence for exactly its environment and nothing else.
const pageUrl=new URL(process.env.PAGE_URL||'http://127.0.0.1:4173/');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(pageUrl.hostname)&&pageUrl.origin!==MOBILE_ACCEPTANCE_ORIGIN&&process.env.CLOSED_LOOP_BROWSER_SCOPE!=='DEPLOYED','MOBILE_PROCEDURE_LOCAL_ONLY_ORACLE: this regression runs only against a locally served build.');
globalThis.dispatchEvent=()=>true;
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine;
const directory=path.resolve(process.env.MOBILE_PROCEDURE_EVIDENCE_DIR||'mobile-acceptance-procedure-evidence');
fs.mkdirSync(directory,{recursive:true});
const report={schema:'closed-loop-browser-cases/1',sourceCommit:process.env.GITHUB_SHA||null,basis:'SYNTHETIC_PERFORMER_ACTUAL_LOCAL_CHROMIUM_CONTROLS_AND_FILES',scope:'LOCAL',physicalDeviceAcceptance:false,physicalDeviceRequired:false,userAgentEmulated:false,expected:'Every one of the sixteen required operation receipts is recorded by the control the operator uses, the evidence export succeeds, and the acceptance gate refuses the evidence for exactly the environment-only reasons of a local Chromium run.',cases:[],complete:false};
const persist=()=>fs.writeFileSync(path.join(directory,'procedure.json'),JSON.stringify(report,null,2)+'\n');
const record=(name,observation={})=>{report.cases.push({name,result:'PASS',observation});persist();console.log(JSON.stringify(report.cases.at(-1)));};
const environmentCodes=({basePath,sourceCommit})=>['PHYSICAL_DEVICE_REQUIRED','TARGET_ORIGIN_INVALID',...(basePath===MOBILE_ACCEPTANCE_BASE_PATH?[]:['TARGET_BASE_PATH_INVALID']),...(/^[0-9a-f]{40}$/.test(sourceCommit)?[]:['TARGET_COMMIT_INVALID']),'TARGET_SAFARI_USER_AGENT_INVALID','SAFARI_USER_AGENT_INVALID'].sort();
const browser=await createOperatorBrowser({url:pageUrl.href,directory,width:393,height:852});
try{
 const panel=async()=>{await browser.click('[data-view="Workflow"]');await browser.fill('#stage-picker',30);};
 const stageOne=async()=>{await browser.click('[data-view="Workflow"]');await browser.fill('#stage-picker',1);};
 const live=()=>browser.evaluate(`document.querySelector('#app-live-status')?.textContent||''`);
 const refusal=()=>browser.evaluate(`(()=>{const node=document.querySelector('#operation-error');return node&&!node.hidden?node.innerText:'';})()`);
 const dismiss=async()=>{if(await browser.evaluate(`Boolean(document.querySelector('#operation-error:not([hidden]) button'))`))await browser.click('#operation-error button');};
 let target;
 const session=()=>browser.evaluate(`closedLoopProjectStore.metaGet(${JSON.stringify('stage30MobileAcceptance.v1:'+target.testProjectId)})`);
 const observations=async kind=>(await session()).observations.filter(row=>row.kind===kind);
 const passed=async kind=>{const rows=await observations(kind);assert.ok(rows.length&&rows.every(row=>row.result==='PASS'),'MOBILE_PROCEDURE_RECEIPT_ORACLE: '+kind+' was not recorded as PASS by its operator control. '+await refusal());return rows.at(-1);};
 const absent=async kind=>assert.equal((await observations(kind)).length,0,'MOBILE_PROCEDURE_NO_EARLY_RECEIPT_ORACLE: '+kind+' was recorded before its operation.');
 const closeProjectActions=async()=>{if(await browser.evaluate(`Boolean(document.querySelector('#project-actions-toggle')?.closest('details')?.open)`))await browser.click('#project-actions-toggle');};

 // Device facts: read from the panel and its copy control, never typed in.
 await browser.click('#new-project');await panel();
 const actual=await browser.evaluate(`({origin:location.origin,basePath:new URL('.',location.href).pathname,viewport:{width:innerWidth,height:innerHeight,devicePixelRatio},safariUserAgent:navigator.userAgent})`);
 assert.ok(!/(iPhone|iPod|iPad)/.test(actual.safariUserAgent),'MOBILE_PROCEDURE_NO_DEVICE_EMULATION_ORACLE: this regression never presents an iPhone user agent.');
 // Record what the control hands to the clipboard. Headless Chromium may deny
 // the system clipboard; that denial is recorded and kept from the application,
 // so this proves what was handed over, not that the system clipboard took it.
 // The refused copy is covered in verify-mobile-operation-observations.mjs.
 await browser.evaluate(`(()=>{const clipboard=navigator.clipboard,native=clipboard.writeText.bind(clipboard);globalThis.__deviceFactCopies=[];globalThis.__deviceFactClipboardDenied=false;clipboard.writeText=async text=>{globalThis.__deviceFactCopies.push(String(text));try{return await native(text);}catch(error){if(error?.name!=='NotAllowedError')throw error;globalThis.__deviceFactClipboardDenied=true;}};return true;})()`);
 assert.equal(await browser.evaluate(`document.querySelector('#mobile-device-facts').open`),false,'MOBILE_PROCEDURE_DEVICE_FACTS_ORACLE: the technical facts belong under a disclosure.');
 await browser.click('#copy-mobile-device-facts');
 const copies=await browser.evaluate('globalThis.__deviceFactCopies');assert.equal(copies.length,1,'MOBILE_PROCEDURE_DEVICE_FACTS_ORACLE: the copy control did not copy once. '+await refusal());
 const copied=JSON.parse(copies[0]);assert.deepEqual(copied,actual,'MOBILE_PROCEDURE_DEVICE_FACTS_ORACLE: copied facts differ from what this browser reports.');
 assert.equal(await live(),'Device facts copied.');
 // Every control this panel adds must itself meet the application's own touch-target floor.
 const addedControls=await browser.evaluate(`Object.fromEntries(['#mobile-device-facts > summary','#copy-mobile-device-facts','#mobile-physical-device-assertion','#mobile-evidence-references'].map(selector=>{const node=document.querySelector(selector),rect=node?.getBoundingClientRect();return [selector,node&&node.getClientRects().length?Math.min(rect.width,rect.height):null];}))`);
 for(const [selector,size]of Object.entries(addedControls))assert.ok(size!==null&&size>=Math.max(schema.UI_ACCEPTANCE_REGISTRY.measurements.minimumTouchTargetWidthPx,schema.UI_ACCEPTANCE_REGISTRY.measurements.minimumTouchTargetHeightPx),'MOBILE_PROCEDURE_ADDED_CONTROL_TOUCH_TARGET_ORACLE: '+selector+' measures '+size);
 const shown=await browser.evaluate(`(()=>{const block=document.querySelector('#mobile-device-facts');return {state:document.querySelector('#mobile-device-facts-state').textContent,rows:Object.fromEntries([...block.querySelectorAll('.record-row')].map(row=>[row.querySelector('.record-key').textContent,row.querySelector('.record-value').textContent]))};})()`);
 assert.deepEqual(shown,{state:'No target loaded',rows:{'User Agent':actual.safariUserAgent,'Viewport Width':String(actual.viewport.width),'Viewport Height':String(actual.viewport.height),'Device Pixel Ratio':String(actual.viewport.devicePixelRatio),Origin:actual.origin,'Base Path':actual.basePath}},'MOBILE_PROCEDURE_DEVICE_FACTS_ORACLE: the visible block differs from what this browser reports.');
 record('the panel shows and copies exactly the device facts this browser reports',{systemClipboardDenied:await browser.evaluate('globalThis.__deviceFactClipboardDenied'),viewport:actual.viewport,origin:actual.origin,basePath:actual.basePath});

 // The target pins the copied facts. It is synthetic and cannot be accepted.
 const manifest=await (await fetch(new URL('closed-loop-deployment-manifest.json',copied.origin+copied.basePath))).json();
 target={schema:'closed-loop-mobile-acceptance-target/1',...syntheticMobileTargetFacts({performer:'SYNTHETIC_CHROMIUM_PERFORMER',buildIdentity:manifest.buildIdentity,deviceModel:'SYNTHETIC_CHROMIUM'}),preparationId:'SYNTHETIC-PROCEDURE-PREPARATION-'+randomUUID(),...copied,sourceCommit:manifest.sourceCommit,deploymentManifestDigest:manifest.manifestDigest.digest,mobileAcceptanceTargetId:'SYNTHETIC-PROCEDURE-'+randomUUID(),challenge:(randomUUID()+randomUUID()).replaceAll('-',''),challengeIssuedAt:new Date(Date.now()-60000).toISOString(),challengeExpiresAt:new Date(Date.now()+3600000).toISOString(),testProjectId:'PROCEDURE-'+randomUUID(),procedureVersion:'actual-iphone-safari/1',deviceModel:'SYNTHETIC_CHROMIUM',iosVersion:'NOT_APPLICABLE',safariVersion:'NOT_APPLICABLE',physicalDeviceRequired:false};
 await browser.fill('#mobile-acceptance-target-json',JSON.stringify(target));
 assert.equal(await browser.evaluate(`document.querySelector('#mobile-device-facts-state').textContent`),'Matches target','MOBILE_PROCEDURE_DEVICE_FACTS_ORACLE: a target built from the copied facts must match before any tap.');
 // One pinned fact is changed in the visible draft only: the refusal must state both values.
 await browser.fill('#mobile-acceptance-target-json',JSON.stringify({...target,viewport:{...target.viewport,height:target.viewport.height+1}}));
 assert.equal(await browser.evaluate(`document.querySelector('#mobile-device-facts-state').textContent`),'Differs from target');
 await browser.click('#start-mobile-acceptance-project');
 assert.match(await refusal(),new RegExp(`viewport height \\(this device reports ${target.viewport.height}; the target pins ${target.viewport.height+1}\\)`),'MOBILE_PROCEDURE_TARGET_COMPARISON_VALUES_ORACLE');
 assert.equal(await browser.evaluate(`closedLoopProjectStore.listProjectSummaries().then(rows=>rows.some(row=>row.job.JOB_ID===${JSON.stringify(target.testProjectId)}))`),false,'MOBILE_PROCEDURE_TARGET_COMPARISON_ORACLE: a mismatched target created the pinned project.');
 await dismiss();await browser.fill('#mobile-acceptance-target-json',JSON.stringify(target));
 record('a differing pinned fact is refused with the reported and pinned values and creates nothing',{});
 await browser.click('#start-mobile-acceptance-project');await panel();
 assert.deepEqual(JSON.parse(await browser.evaluate(`document.querySelector('#mobile-acceptance-target-json').value`)),target);
 await passed('PROJECT_CREATED');await passed('DEPLOYED_BUILD_IDENTITY_VERIFIED');
 record('pinned test project created from the copied device facts',{testProjectId:target.testProjectId});

 // Capability probe: three exported members, one backup restore.
 for(const role of ['RESPONSE','RETURNED','MANIFEST']){const [file]=await browser.download(`[data-mobile-probe-export="${role}"]`);await browser.selectFiles(`[data-mobile-probe-file="${role}"]`,[{filename:file.filename,bytes:file.bytes}]);}
 {const {file}=await browser.project();await browser.selectFiles('#import-file',[{filename:file.filename,bytes:file.bytes}]);await closeProjectActions();await panel();}
 await browser.click('#run-mobile-capability-probe');assert.equal((await session()).probe?.result,'PASS','MOBILE_PROCEDURE_PROBE_ORACLE: '+await refusal());
 record('capability probe passes after the actual file and backup operations',{});

 // The real page must pass its own measurement. A failure is permanent for a
 // target, so it is taken first, immediately after the probe, and again at the end.
 const measure=async label=>{
  await browser.click('#record-mobile-acceptance-measurements');const row=(await observations('ACCESSIBILITY_AND_OVERFLOW_VERIFIED')).at(-1);
  if(row?.result!=='PASS'){const small=await browser.evaluate(`[...document.querySelectorAll('button,[role=button],input:not([type=hidden]),select,textarea,summary')].filter(node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden').map(node=>{const r=node.getBoundingClientRect();return {control:node.tagName.toLowerCase()+(node.id?'#'+node.id:''),text:(node.innerText||node.getAttribute('aria-label')||'').trim().slice(0,40),width:r.width,height:r.height};}).filter(row=>Math.min(row.width,row.height)<44)`);assert.fail('MOBILE_PROCEDURE_REAL_PAGE_MEASUREMENT_ORACLE: '+label+' measurement of the real Stage 30 page did not pass: '+JSON.stringify({observation:row?.observation,controlsUnder44Px:small}));}
  await passed('RUNTIME_EXCEPTION_CHECK_COMPLETED');return row.observation;
 };
 const firstMeasurement=await measure('first');
 record('the real Stage 30 page passes its own measurement immediately after the probe',{minimumTouchTargetPx:firstMeasurement.minimumTouchTargetPx,minimumPrimaryTextPx:firstMeasurement.minimumPrimaryTextPx,minimumSecondaryTextPx:firstMeasurement.minimumSecondaryTextPx,horizontalOverflowPx:firstMeasurement.horizontalOverflowPx});

 // Stage 01 of the pinned project: raw file intake, then the one stage-package export.
 await browser.click('[data-view="Project"]');await browser.fill('[data-job="JOB_TITLE"]','Synthetic acceptance procedure');await browser.fill('[data-job="EXACT_USER_OBJECTIVE_VERBATIM"]',OBJECTIVE);await browser.click('#save-job');
 await stageOne();await absent('RAW_FILE_INTAKE');
 await browser.selectFiles('#stage-files',[{filename:'acceptance-input.txt',bytes:Buffer.from('Synthetic supplied input for the acceptance procedure regression.\n')}]);
 await passed('RAW_FILE_INTAKE');record('raw file intake recorded at Stage 01',{});
 const exportPackage=async()=>{
  const [archive]=await downloadSyntheticHandoff(browser,'#next-export-prompt-file',{syntheticProject:true}),members=readStoreArchive(archive.bytes),bytes=name=>Buffer.from(members.find(member=>member.canonicalPath===name)?.bytes||[]),packageManifest=JSON.parse(bytes('manifest.json').toString());
  return {archive,manifest:packageManifest,manifestBytes:bytes('manifest.json'),instructionBytes:bytes('instruction.txt'),contextFiles:packageManifest.contextFiles.map(file=>({filename:file.path,bytes:bytes(file.path),sha256:digest(bytes(file.path))}))};
 };
 const response=async exported=>{const project=await browser.readProject(),prompt=project.projectData.generatedPrompts.find(row=>row.instructionId===exported.manifest.promptIdentity.instructionId);assert.ok(prompt,'The exported package names no saved instruction.');return responseFixture({schema,engine,prompt,manifest:exported.manifest,contextFiles:exported.contextFiles,instructionBytes:exported.instructionBytes});};
 const ingest=async request=>{await browser.selectFiles('#response-json-file',[{filename:'response.json',bytes:Buffer.from(JSON.stringify(request)+'\n')}]);await browser.click('#process-response-file');};
 const first=await exportPackage();
 for(const kind of ['LOGICAL_EXECUTION_PACKAGE_EXPORTED','PROMPT_FILE_EXPORTED_OR_SHARED','INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED'])await absent(kind);
 await panel();await browser.selectFiles('#mobile-export-check',[{filename:first.archive.filename,bytes:first.archive.bytes}]);
 const packageReceipt=await passed('LOGICAL_EXECUTION_PACKAGE_EXPORTED'),promptReceipt=await passed('PROMPT_FILE_EXPORTED_OR_SHARED'),attachmentReceipt=await passed('INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED');
 assert.equal(packageReceipt.observation.sha256,first.archive.sha256);
 for(const [receipt,name,bytes]of [[promptReceipt,'instruction.txt',first.instructionBytes],[attachmentReceipt,'manifest.json',first.manifestBytes]]){assert.equal(receipt.observation.sha256,digest(bytes),'MOBILE_PROCEDURE_PACKAGE_MEMBER_ORACLE: '+name+' digest is not that of the member in the downloaded package.');assert.equal(receipt.observation.byteSize,bytes.length);assert.equal(receipt.observation.packageSha256,first.archive.sha256);assert.equal(receipt.observation.selectedFilename,first.archive.filename);}
 record('one stage-package export and one re-selection record the package, prompt-file and attachment-instruction receipts',{packageFilename:first.archive.filename,packageBytes:first.archive.bytes.length,memberCount:readStoreArchive(first.archive.bytes).length});

 // A response the application stages and then rejects, followed by its recovery. A returned file
 // reaches its slot in both ways the application offers: the first attempt selects it in its named
 // slot, with bytes that are not the bytes the response declares, which validation rejects; the
 // corrected attempt returns one ZIP bundle whose members the application maps to their slots.
 await stageOne();const before=await browser.readProject();
 const returned=Buffer.from('Synthetic returned supporting file for the acceptance procedure regression.\n'),undeclared=Buffer.from('Synthetic file whose bytes are not the bytes the response declares.\n');
 const declared=exported=>{const slot=exported.manifest.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');assert.ok(slot,'MOBILE_PROCEDURE_RETURNED_SLOT_ORACLE: the Stage 01 instruction issued no returned-file slot.');return {slot,attachment:{temporaryKey:'returned-supporting-file',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'returned-supporting-file.txt',mediaType:'text/plain',byteSize:returned.length,sha256:digest(returned),required:true}};};
 const slotEvidence=(receipt,slot,bytes)=>{const o=receipt.observation;assert.equal(o.slotId,slot.attachmentSlotId,'MOBILE_PROCEDURE_RETURNED_SLOT_EVIDENCE_ORACLE: slot');assert.equal(o.sha256,digest(bytes),'MOBILE_PROCEDURE_RETURNED_SLOT_EVIDENCE_ORACLE: stored bytes');assert.ok(typeof o.artifactId==='string'&&o.artifactId&&typeof o.rawResponseId==='string'&&o.rawResponseId,'MOBILE_PROCEDURE_RETURNED_SLOT_EVIDENCE_ORACLE: '+JSON.stringify(o));};
 const firstReturn=declared(first);
 await ingest({...await response(first),attachments:[firstReturn.attachment]});
 await passed('RESPONSE_JSON_SELECTED_AND_INGESTED');await absent('RETURNED_FILE_SLOTS_SELECTED');
 await browser.selectFiles(`[data-returned-slot="${firstReturn.slot.attachmentSlotId}"]`,[{filename:'returned-supporting-file.txt',bytes:undeclared}]);
 slotEvidence(await passed('RETURNED_FILE_SLOTS_SELECTED'),firstReturn.slot,undeclared);await absent('RESPONSE_VALIDATION_REJECTED');
 await browser.click('#validate-returned-files');
 const rejected=await browser.readProject();assert.equal(rejected.projectData.acceptedChanges.length,before.projectData.acceptedChanges.length);assert.equal(await browser.exists('#accept-proposal'),false,'MOBILE_PROCEDURE_RECORDED_REJECTION_ORACLE: a response whose returned file differs from its declaration reached review.');
 assert.ok((await observations('RESPONSE_VALIDATION_REJECTED')).some(row=>row.observation.stage===1),'MOBILE_PROCEDURE_RECORDED_REJECTION_ORACLE: the wrong returned file was not recorded as a validation rejection. '+await refusal());
 await absent('VALIDATION_FAILURE_RECOVERED');
 await browser.click('#prepare-replacement-attempt');
 const second=await exportPackage(),secondReturn=declared(second),corrected=Buffer.from(JSON.stringify({...await response(second),attachments:[secondReturn.attachment]})+'\n'),responseSlot=second.manifest.attachmentSlots.find(row=>row.role==='STRUCTURED_RESPONSE');
 assert.ok(responseSlot,'MOBILE_PROCEDURE_RETURNED_SLOT_ORACLE: the Stage 01 instruction issued no structured-response slot.');
 const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
 const inbound={schema:'closed-loop-handoff-container/1',direction:'INBOUND_RESPONSE',...Object.fromEntries(['contractProfileId','jobId','stage','operation','promptIdentity','packageId','operationReservationId','challengeNonce','scope'].map(key=>[key,second.manifest[key]])),members:[{canonicalPath:'response.json',filename:'response.json',attachmentSlotId:responseSlot.attachmentSlotId,role:'STRUCTURED_RESPONSE',byteSize:corrected.length,hashAlgorithm:'SHA-256',sha256:digest(corrected),mediaType:'application/json',disclosureClassification:'INTERNAL',required:true},{canonicalPath:'files/returned-supporting-file.txt',filename:'returned-supporting-file.txt',attachmentSlotId:secondReturn.slot.attachmentSlotId,role:secondReturn.slot.role,byteSize:returned.length,hashAlgorithm:'SHA-256',sha256:digest(returned),mediaType:'text/plain',disclosureClassification:'INTERNAL',required:true}]};
 inbound.packageManifestSha256=digest(Buffer.from(canonical(inbound)));
 const bundle=zipFixture([{path:'response.json',bytes:corrected,method:8},{path:'manifest.json',bytes:Buffer.from(JSON.stringify(inbound))},{path:'files/returned-supporting-file.txt',bytes:returned,method:8}]).bytes,slotRowsBefore=(await observations('RETURNED_FILE_SLOTS_SELECTED')).length;
 await browser.selectFiles('#response-json-file',[{filename:'response-bundle.zip',bytes:bundle}]);await browser.click('#process-response-file');
 const archiveRows=(await observations('RETURNED_FILE_SLOTS_SELECTED')).slice(slotRowsBefore);
 assert.equal(archiveRows.length,1,'MOBILE_PROCEDURE_RETURNED_ARCHIVE_ORACLE: the returned ZIP bundle did not record one slot receipt for its one returned member. '+await refusal());
 assert.equal(archiveRows[0].result,'PASS');assert.equal(archiveRows[0].observation.intakeMode,'ARCHIVE_MEMBERS');slotEvidence(archiveRows[0],secondReturn.slot,returned);
 await passed('VALIDATION_FAILURE_RECOVERED');
 assert.ok(await browser.exists('#accept-proposal'),'MOBILE_PROCEDURE_PROPOSAL_ORACLE: the corrected response did not reach review. '+await refusal());
 await browser.click('#accept-proposal');await passed('PROPOSAL_REVIEWED_AND_ACCEPTED');
 assert.equal((await browser.readProject()).projectData.acceptedChanges.length,before.projectData.acceptedChanges.length+1);
 record('rejected response, recovery, returned-file slot selection by named slot and by returned ZIP bundle, and proposal acceptance recorded at Stage 01',{rejectionCause:'the file selected in the returned slot was not the declared file',recoveredBy:'returned ZIP bundle',returnedFileRole:secondReturn.slot.role});

 // Reload, stored-artifact download and re-selection, then the acceptance backup and restore.
 await browser.reload();await passed('PERSISTENCE_RELOAD_VERIFIED');
 await browser.click('[data-view="Files"]');
 const artifactId=await browser.evaluate(`document.querySelector('[data-download-artifact]')?.dataset.downloadArtifact||''`);assert.ok(artifactId,'MOBILE_PROCEDURE_ARTIFACT_ORACLE: no stored artifact is downloadable.');
 const [artifact]=await browser.download(`[data-download-artifact="${artifactId}"]`);await absent('ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED');
 await panel();await browser.selectFiles('#mobile-export-check',[{filename:artifact.filename,bytes:artifact.bytes}]);
 assert.equal((await passed('ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED')).observation.sha256,artifact.sha256);
 const {file:backup}=await browser.project();await browser.selectFiles('#import-file',[{filename:backup.filename,bytes:backup.bytes}]);await closeProjectActions();await panel();
 await passed('BACKUP_EXPORTED');assert.equal((await passed('BACKUP_RESTORED_FROM_EXPORTED_COPY')).observation.sha256,backup.sha256);
 record('reload, artifact download and the acceptance backup and restore recorded',{});

 // Final measurement and receipt capture, then the performer's own statement.
 const finalMeasurement=await measure('final');
 await browser.click('#record-mobile-acceptance-receipt');
 const captured=(await session()).receipts;assert.deepEqual(captured.map(row=>row.kind).sort(),[...REQUIRED_MOBILE_RECEIPT_KINDS].sort());assert.ok(captured.every(row=>row.result==='PASS'));
 record('all sixteen required operation receipts captured through the operator controls',{kinds:captured.map(row=>row.kind),minimumTouchTargetPx:finalMeasurement.minimumTouchTargetPx});
 const statement=()=>browser.evaluate(`({ticked:document.querySelector('#mobile-physical-device-assertion').checked,references:document.querySelector('#mobile-evidence-references').value,size:(()=>{const r=document.querySelector('#mobile-physical-device-assertion').getBoundingClientRect();return Math.min(r.width,r.height);})()})`);
 const untouched=await statement();assert.deepEqual({ticked:untouched.ticked,references:untouched.references},{ticked:false,references:''},'MOBILE_PROCEDURE_STATEMENT_NEVER_PREFILLED_ORACLE');assert.ok(untouched.size>=44,'MOBILE_PROCEDURE_STATEMENT_TOUCH_TARGET_ORACLE: '+untouched.size);
 const refusedExport=async expected=>{await browser.click('#export-mobile-acceptance-evidence');assert.match(await refusal(),expected,'MOBILE_PROCEDURE_STATEMENT_REQUIRED_ORACLE');assert.equal((await session()).exportReceipt,undefined,'MOBILE_PROCEDURE_STATEMENT_REQUIRED_ORACLE: evidence was exported without the performer statement.');await dismiss();};
 await refusedExport(/must supply the actual device observation/);
 // Synthetic performer in a disposable local profile: the tick is a test input, not a human observation.
 await browser.click('#mobile-physical-device-assertion');browser.events.push({operation:'syntheticPerformerStatementViaControls',syntheticHumanDecision:true,physicalDevice:false});
 assert.equal((await statement()).ticked,true);
 await refusedExport(/screenshot or recording references/);
 await browser.fill('#mobile-evidence-references','Synthetic reference one; not a screenshot or recording of a physical device\nSynthetic reference two; not a screenshot or recording of a physical device');
 // The references are saved with the view the page keeps for a reload. The
 // performer statement never is, so no reload or restored view can tick it.
 const savedStatement=await browser.evaluate(`(()=>{const drafts=history.state?.view?.drafts||{};return {references:drafts['#mobile-evidence-references']?.value??null,statementSaved:Object.keys(drafts).some(key=>key.includes('mobile-physical-device-assertion'))};})()`);
 assert.deepEqual(savedStatement,{references:'Synthetic reference one; not a screenshot or recording of a physical device\nSynthetic reference two; not a screenshot or recording of a physical device',statementSaved:false},'MOBILE_PROCEDURE_STATEMENT_NEVER_SAVED_ORACLE: '+JSON.stringify(savedStatement));
 record('evidence export is refused until the performer ticks the statement and names references',{});
 const [exported]=await browser.download('#export-mobile-acceptance-evidence');assert.equal(exported.filename,'mobile-acceptance-evidence.json');
 const evidence=JSON.parse(exported.bytes.toString('utf8'));
 assert.equal(evidence.physicalDeviceAssertion,true);assert.equal(evidence.evidenceBasis,'HUMAN_OBSERVATION');assert.deepEqual(evidence.screenshotOrRecordingReferences,['Synthetic reference one; not a screenshot or recording of a physical device','Synthetic reference two; not a screenshot or recording of a physical device']);
 for(const field of ['challenge','performer','identityAssurance','iosVersion','iosBuild','safariUserAgent','deviceModel','safariVersion','webkitBuild'])assert.equal(evidence[field],target[field],'MOBILE_PROCEDURE_PINNED_STATEMENT_ORACLE: '+field);
 assert.deepEqual(evidence.operationReceipts.map(row=>row.kind).sort(),[...REQUIRED_MOBILE_RECEIPT_KINDS].sort(),'MOBILE_PROCEDURE_EXPORT_ORACLE: the exported evidence does not carry exactly the sixteen required receipts.');
 const sizes={targetCharacters:JSON.stringify(target).length,evidenceCharactersAsExported:exported.bytes.toString('utf8').length,evidenceCharactersCompact:JSON.stringify(evidence).length,initialPackageBase64Characters:evidence.preparation.initialProjectPackage.base64.length};
 record('the evidence export succeeds through the visible controls with all sixteen receipts',sizes);
 // What is pasted into the two manual-run inputs: the target as its generator prints it and the evidence
 // exactly as exported. A local origin and base path are shorter than the canonical ones, so the same text
 // is measured at the canonical lengths. One manual run accepts at most 65,535 characters of inputs; whether
 // that counts the text or its JSON encoding is not established here, so the larger, encoded form must fit.
 const canonicalLengths=text=>['"basePath": ','"basePath":'].reduce((value,key)=>value.replaceAll(key+JSON.stringify(actual.basePath),key+JSON.stringify(MOBILE_ACCEPTANCE_BASE_PATH)),text.replaceAll(JSON.stringify(actual.origin),JSON.stringify(MOBILE_ACCEPTANCE_ORIGIN)));
 const pastedTarget=canonicalLengths(JSON.stringify(target,null,2)+'\n'),pastedEvidence=canonicalLengths(exported.bytes.toString('utf8')),submission={limitCharacters:65535,targetCharacters:pastedTarget.length,evidenceCharacters:pastedEvidence.length,totalCharacters:pastedTarget.length+pastedEvidence.length,totalCharactersWhenJsonEncoded:JSON.stringify({mobile_acceptance_target_json:pastedTarget,mobile_acceptance_evidence_json:pastedEvidence}).length,measuredAtCanonicalOriginAndBasePathLengths:true};
 assert.ok(submission.totalCharacters<=submission.totalCharactersWhenJsonEncoded&&submission.totalCharactersWhenJsonEncoded<=submission.limitCharacters,'MOBILE_PROCEDURE_SUBMISSION_SIZE_ORACLE: target plus exported evidence do not fit the manual-run inputs: '+JSON.stringify(submission));
 record('the target and the exported evidence together fit the manual-run inputs',submission);

 // The gate refuses this evidence for its environment only: a local origin, a
 // browser that is not Safari on an iPhone, and a target that requires no device.
 const result=verifyMobileAcceptanceEvidence({target,evidence,expected:{sourceCommit:manifest.sourceCommit,deploymentManifestDigest:manifest.manifestDigest.digest,buildIdentity:manifest.buildIdentity,runtimeResources:manifest.runtimeResources,origin:actual.origin,basePath:actual.basePath}});
 const codes=result.errors.map(error=>error.code).sort(),expectedCodes=environmentCodes({basePath:actual.basePath,sourceCommit:manifest.sourceCommit});
 assert.equal(result.accepted,false,'MOBILE_PROCEDURE_NOT_ACCEPTABLE_ORACLE: synthetic local evidence must never be accepted.');
 assert.deepEqual(codes,expectedCodes,'MOBILE_PROCEDURE_ENVIRONMENT_ONLY_REFUSAL_ORACLE: '+JSON.stringify(result.errors));
 record('the acceptance gate refuses the exported evidence for exactly the environment-only reasons',{refusalCodes:codes});
 assert.deepEqual(browser.exceptions(),[],'Runtime exception or browser dialog');
 report.complete=true;
}catch(error){
 report.cases.push({name:'procedure failure',result:'FAIL',message:String(error.stack||error),visibleState:await browser.evaluate(`document.querySelector('#operation-error:not([hidden])')?.innerText||document.querySelector('#mobile-acceptance-panel')?.innerText||document.body.innerText`).catch(()=>null)});
 try{await browser.inspect(30);}catch{}
 console.error(error);process.exitCode=1;
}finally{report.events=browser.events;persist();await browser.close();}
console.log(JSON.stringify({mobileAcceptanceProcedure:report.complete,scope:report.scope,physicalDeviceAcceptance:false,cases:report.cases.map(row=>({name:row.name,result:row.result}))}));
