import assert from 'node:assert/strict';
import {verifyMobilePreparationUI} from './test-mobile-preparation-ui.mjs';
import {runVerifier,assertDetectedFault} from './verify-conformance-regressions.mjs';
import {syntheticMobileTargetFacts,syntheticMobileOperations} from './mobile-evidence-test-fixture.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {createHash} from 'node:crypto';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {authorizeSyntheticHandoff} from './test-handoff-authorization.mjs';
import {readStoreArchive} from './test-zip.mjs';
import {zipFixture} from './test-inbound-archive-parser.mjs';
import {verifyMobileAcceptanceEvidence} from './verify-mobile-acceptance-evidence.mjs';

// Synthetic DOM, storage and network boundaries. This executes the application
// observation code; it does not assert physical-device or external-transfer proof.
const source=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
const cases=[];
const target={...syntheticMobileTargetFacts({buildIdentity:'UNMANIFESTED_LOCAL_RUNTIME'}),challengeIssuedAt:'2026-10-06T00:00:00.000Z',challengeExpiresAt:'2026-10-07T00:00:00.000Z',challenge:'c'.repeat(64),mobileAcceptanceTargetId:'DISPOSABLE-MOBILE-TARGET',testProjectId:'DISPOSABLE-MOBILE-PROJECT',sourceCommit:'a'.repeat(40),deploymentManifestDigest:'b'.repeat(64),origin:'https://closed-loop-tracker.sjones-jones917.workers.dev',basePath:'/closed-loop-tracker/',procedureVersion:'actual-iphone-safari/1',viewport:{width:393,height:852,devicePixelRatio:3},safariUserAgent:'Mozilla/5.0 (iPhone) Safari/604.1'};
function harness(program=source){
 const metadata=new Map(),downloads=[],errors=[],nodes=new Map(),listeners=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,{id:id.slice(1),value:'',textContent:'',disabled:false,isConnected:true,hidden:false,attrs:{},getAttribute(k){return this.attrs[k]??null;},setAttribute(k,v){this.attrs[k]=v;},focus(){document.activeElement=this;},getClientRects(){return [{}];},getBoundingClientRect(){return {width:100,height:44};},classList:{add(){},remove(){},contains(){return false;}},querySelector(){return null;}});return nodes.get(id);};
 const document={currentScript:null,activeElement:null,body:{},documentElement:{scrollWidth:393,clientWidth:393},querySelector:get,querySelectorAll:()=>[],createElement:()=>({click(){downloads.push({filename:this.download,url:this.href});}})};
 const c=createVerifierRuntime({Blob,File,TextEncoder,TextDecoder,structuredClone,URL,crypto:globalThis.crypto,console,setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:fn=>fn(),document,navigator:{userAgent:target.safariUserAgent,storage:{persist:async()=>false}},location:{origin:target.origin,href:target.origin+target.basePath},innerWidth:393,innerHeight:852,devicePixelRatio:3,addEventListener:(type,fn)=>listeners.set(type,fn),getComputedStyle:()=>({fontSize:'16px',visibility:'visible'})});
 vm.runInContext(fs.readFileSync('hash.js','utf8'),c);
 vm.runInContext(program.slice(0,program.indexOf('globalThis.closedLoopAppReady=false;'))+`
  globalThis.test={install:(p,s,store)=>{current=JSON.parse(JSON.stringify(p));acceptanceSession=JSON.parse(JSON.stringify(s));projectStore=store;render=()=>{};reportActionFailure=e=>testErrors.push(String(e.message||e));engine={recordValue:(r,k)=>r.fields?.[k]};},session:()=>acceptanceSession,record:typeof recordMobileOperation==='function'?recordMobileOperation:undefined,capture:recordMobileAcceptanceReceipt,exportFile:typeof recordMobileExport==='function'?recordMobileExport:undefined,selectFile:typeof verifyMobileExportedFile==='function'?verifyMobileExportedFile:undefined,selectBackup:typeof mobileBackupSelection==='function'?mobileBackupSelection:undefined,restore:typeof recordMobileBackupRestore==='function'?recordMobileBackupRestore:undefined,save:saveAcceptanceSession,reload:()=>loadAcceptanceSession({fromReload:true}),measure:measureMobileAcceptance,probe:runMobileCapabilityProbe,exportProbe:typeof exportMobileProbeMember==='function'?exportMobileProbeMember:undefined,selectProbe:typeof selectMobileProbeMember==='function'?selectMobileProbeMember:undefined,verifyBuild:typeof verifyMobileBuild==='function'?verifyMobileBuild:undefined,markup:typeof mobileAcceptanceMarkup==='function'?mobileAcceptanceMarkup:undefined,paintFacts:typeof paintMobileDeviceFacts==='function'?paintMobileDeviceFacts:undefined,copyFacts:typeof copyMobileDeviceFacts==='function'?copyMobileDeviceFacts:undefined,startCopy:typeof startMobileDeviceFactsCopy==='function'?startMobileDeviceFactsCopy:undefined,project:()=>current};
})();`,c);
 c.testErrors=errors;
 const state={job:{JOB_ID:target.testProjectId},revision:7,projectSha256:'d'.repeat(64),projectData:{artifacts:[{fields:{AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'}}],promptRecords:[{}],responseRecords:[{}],responseValidations:[{status:'ACCEPTED'}],proposals:[{status:'ACCEPTED'}],executionPackages:[{}],backupCheckpoints:[{fields:{CUSTODY_STATE:'RESTORED'}}]},stages:{28:{derivedData:{DELIVERY_ARTIFACT_IDENTITY_VERIFIED:true}}}};
 const initialPreparation=syntheticMobileOperations(target).preparation;
 const session={version:1,initialProjectPackage:structuredClone(initialPreparation.initialProjectPackage),preparation:initialPreparation,jobId:target.testProjectId,target:structuredClone(target),buildIdentity:'UNMANIFESTED_LOCAL_RUNTIME',observations:[],exports:[],receipts:[],probe:{...target,targetId:target.mobileAcceptanceTargetId,probeId:'PROBE',result:'PASS'}};
 get('#mobile-acceptance-target-json').value=JSON.stringify(target);
 const store={ready:Promise.resolve(),metaPut:async(k,v)=>{metadata.set(k,structuredClone(v));return v;},metaGet:async k=>metadata.has(k)?vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(metadata.get(k)))+')',c):undefined};
 c.test.install(state,session,store);
 return {c,metadata,errors,nodes,downloads,listeners,store};
}
const h=harness();
await h.c.test.capture();assert.equal(h.c.test.session().receipts.length,0,'Record arrays, a ready store, and a DOM body must not fabricate executed-operation receipts.');
cases.push({caseId:'MOBILE-RECEIPTS-NO-EXECUTED-OPERATIONS',result:'PASS'});
await h.c.test.record('PROJECT_CREATED',{createdProjectId:target.testProjectId,revision:7});await h.c.test.capture();
assert.deepEqual(Array.from(h.c.test.session().receipts,r=>r.kind),['PROJECT_CREATED'],h.errors.join('; '));
h.c.test.session().observations[0].challenge='wrong';await h.c.test.capture();assert.equal(h.c.test.session().receipts.length,0,'A receipt from another target challenge was accepted.');
cases.push({caseId:'MOBILE-RECEIPT-TARGET-ISOLATION',result:'PASS'});
const bytes=new Blob(['exact exported bytes\n']);await h.c.test.exportFile('PROMPT_FILE_EXPORTED_OR_SHARED',bytes,'instruction.txt');
assert.equal(h.c.test.session().receipts.length,0,'Creating a download must not prove file transfer.');
await assert.rejects(h.c.test.selectFile([new File(['wrong'],'instruction.txt')]),/do not match/);
await h.c.test.selectFile([new File([bytes],'instruction.txt')]);await h.c.test.capture();
assert.equal(h.c.test.session().receipts.length,1);assert.equal(h.c.test.session().receipts[0].observation.sha256,await h.c.closedLoopHash.sha256Bytes(bytes));
cases.push({caseId:'MOBILE-EXPORT-BYTE-READBACK-AND-REJECTION',result:'PASS'});
// The one stage-package export is the operator's prompt-file and attachment-
// instruction export. A real authorized package from the production exporter
// proves its instruction and manifest only when the selected exported bytes
// are read back and rehashed; an export alone, other bytes, a package that
// lacks a member, or another kind of export records no member receipt.
{
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),r=projectStoreRuntime(),prompts=r.runtime.closedLoopPromptEngine;
 let project=r.core.createBlankState('MOBILE-STAGE-PACKAGE-MEMBERS');r.engine.ensureShape(project);project.job.EXACT_USER_OBJECTIVE_VERBATIM='Produce an exact text file.';r.engine.recalculate(project);
 project=await r.store.writeProject(project,{expectedProjectRevision:0});
 const reserved=r.copy(project),issued=prompts.reserveAndBuildPromptRecord(reserved,1,{operation:'COMPLETE'}).prompt;project=await r.store.writeProject(reserved,{expectedProjectRevision:project.revision,expectedStateSha256:project.projectSha256});
 const authorized=await authorizeSyntheticHandoff(r,{project,prompt:project.projectData.generatedPrompts.find(row=>row.instructionId===issued.instructionId)}),bundle=await r.store.createExecutionPackage(authorized.request);
 const zip=Buffer.from(await bundle.blob.arrayBuffer()),independent=readStoreArchive(new Uint8Array(zip)),memberBytes=name=>Buffer.from(independent.find(row=>row.canonicalPath===name).bytes);
 assert.equal(memberBytes('instruction.txt').toString('utf8'),authorized.prompt.prompt,'MOBILE_STAGE_PACKAGE_FIXTURE_ORACLE: the production package must carry the exact authorized instruction.');
 const p=harness();p.store.extractInboundArchive=blob=>r.store.extractInboundArchive(blob);
 const kinds=()=>Array.from(p.c.test.session().observations,row=>row.kind),observed=kind=>p.c.test.session().observations.findLast(row=>row.kind===kind).observation;
 await p.c.test.exportFile('LOGICAL_EXECUTION_PACKAGE_EXPORTED',bundle.blob,bundle.filename);
 assert.deepEqual(kinds(),[],'MOBILE_STAGE_PACKAGE_MEMBERS_ORACLE: an export alone must not prove the package or its members.');
 await assert.rejects(p.c.test.selectFile([new File(['other bytes'],bundle.filename)]),/do not match/);assert.deepEqual(kinds(),[],'MOBILE_STAGE_PACKAGE_MEMBERS_ORACLE: other selected bytes recorded a receipt.');
 await p.c.test.selectFile([new File([zip],bundle.filename)]);
 assert.deepEqual(kinds(),['LOGICAL_EXECUTION_PACKAGE_EXPORTED','PROMPT_FILE_EXPORTED_OR_SHARED','INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED'],'MOBILE_STAGE_PACKAGE_MEMBERS_ORACLE: selecting the exported stage package must record the package and its instruction and manifest members. '+p.errors.join('; '));
 assert.equal(observed('LOGICAL_EXECUTION_PACKAGE_EXPORTED').sha256,sha(zip));
 for(const [kind,name]of [['PROMPT_FILE_EXPORTED_OR_SHARED','instruction.txt'],['INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED','manifest.json']]){
  const o=observed(kind),bytes=memberBytes(name);
  assert.equal(o.sha256,sha(bytes),'MOBILE_STAGE_PACKAGE_MEMBER_BYTES_ORACLE: '+name+' digest is not the digest of the member in the selected package.');assert.equal(o.byteSize,bytes.length,'MOBILE_STAGE_PACKAGE_MEMBER_BYTES_ORACLE: '+name);
  assert.equal(o.filename,name);assert.equal(o.selectedFilename,bundle.filename);assert.equal(o.packageSha256,sha(zip));assert.equal(o.verification,'EXPORTED_BYTES_SELECTED_AND_REHASHED');
 }
 await p.c.test.capture();assert.deepEqual(Array.from(p.c.test.session().receipts,row=>row.kind).sort(),['INPUT_FILE_ATTACHMENT_INSTRUCTIONS_CONFIRMED','LOGICAL_EXECUTION_PACKAGE_EXPORTED','PROMPT_FILE_EXPORTED_OR_SHARED'],p.errors.join('; '));
 const partial=zipFixture([{path:'manifest.json',bytes:memberBytes('manifest.json')}]).bytes;await p.c.test.exportFile('LOGICAL_EXECUTION_PACKAGE_EXPORTED',new Blob([partial]),'partial.zip');let recorded=kinds().length;
 await assert.rejects(p.c.test.selectFile([new File([partial],'partial.zip')]),/does not contain a readable instruction\.txt/);
 assert.deepEqual(kinds().slice(recorded),['LOGICAL_EXECUTION_PACKAGE_EXPORTED'],'MOBILE_STAGE_PACKAGE_ABSENT_MEMBER_ORACLE: a member the selected package does not contain was recorded.');
 await p.c.test.exportFile('ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED',bundle.blob,'artifact.zip');recorded=kinds().length;await p.c.test.selectFile([new File([zip],'artifact.zip')]);
 assert.deepEqual(kinds().slice(recorded),['ARTIFACT_DOWNLOAD_OR_SHARE_VERIFIED'],'MOBILE_STAGE_PACKAGE_PRODUCER_ORACLE: only the stage-package export proves instruction and manifest members.');
 cases.push({caseId:'MOBILE-STAGE-PACKAGE-MEMBERS-READ-BACK-FROM-SELECTED-EXPORT',result:'PASS',productionPackage:true,independentMemberDigests:true,exportAloneRecordsNothing:true,otherBytesRejected:true,absentMemberNotRecorded:true,otherExportKindsDoNotDerive:true});
}
// The Stage 30 panel shows the facts a target must pin, read from the browser,
// and takes the performer statement through two ordinary inputs it never fills.
{
 const m=harness(),panel=m.c.test.markup(30);assert.equal(m.c.test.markup(29),'');
 for(const token of ['id="mobile-device-facts"','This device reports','id="copy-mobile-device-facts"','<input id="mobile-physical-device-assertion" type="checkbox" style="width:44px;height:44px;margin:0">','<textarea id="mobile-evidence-references" spellcheck="false"></textarea>','<span id="mobile-device-facts-state"></span>','<div id="mobile-device-facts-rows"></div>','<div class="notice" id="mobile-device-facts-status"></div>'])assert.ok(panel.includes(token),'MOBILE_PANEL_CONTROLS_ORACLE: missing '+token);
 // The panel markup is also rendered where there is no browser (other verifiers render every stage); it must read
 // nothing from one. The live facts are painted into it after each render.
 {const browserFacts=['location','navigator','innerWidth','innerHeight','devicePixelRatio'],held=Object.fromEntries(browserFacts.map(name=>[name,m.c[name]]));for(const name of browserFacts)delete m.c[name];let unaided;try{unaided=m.c.test.markup(30);}catch(error){unaided='threw: '+String(error?.message||error);}finally{Object.assign(m.c,held);}assert.equal(unaided,panel,'MOBILE_PANEL_MARKUP_WITHOUT_BROWSER_ORACLE: the Stage 30 panel markup needs a browser to render');}
 const painted=()=>{m.c.test.paintFacts();return {rows:m.nodes.get('#mobile-device-facts-rows').innerHTML,state:m.nodes.get('#mobile-device-facts-state').textContent,status:m.nodes.get('#mobile-device-facts-status').textContent};},matching=painted();
 for(const [key,value]of [['User Agent',target.safariUserAgent],['Viewport Width',393],['Viewport Height',852],['Device Pixel Ratio',3],['Origin',target.origin],['Base Path',target.basePath]])assert.ok(matching.rows.includes(`<div class="record-key">${key}</div><div class="record-value">${value}</div>`),'MOBILE_DEVICE_FACTS_ORACLE: '+key);
 assert.deepEqual([matching.state,matching.status],['Matches target','Every value matches the pinned target.'],'MOBILE_DEVICE_FACTS_LIVE_COMPARISON_ORACLE');
 for(const superseded of ['mobile-acceptance-evidence-json','prepare-mobile-actor-evidence'])assert.ok(!panel.includes(superseded),'MOBILE_PANEL_CONTROLS_ORACLE: hand-edited performer JSON remains: '+superseded);
 assert.ok(!/id="mobile-physical-device-assertion"[^>]*\bchecked\b/.test(panel),'MOBILE_PANEL_CONTROLS_ORACLE: the application ticked the performer statement.');
 m.c.innerHeight=745;const differing=painted();m.c.innerHeight=852;
 assert.ok(differing.state==='Differs from target'&&differing.status.includes('viewport height (this device reports 745; the target pins 852)'),'MOBILE_DEVICE_FACTS_LIVE_COMPARISON_ORACLE: '+JSON.stringify(differing));
 await assert.rejects(m.c.test.copyFacts(),/Clipboard is unavailable/);
 const copied=[];m.c.navigator.clipboard={writeText:async text=>{copied.push(text);}};await m.c.test.copyFacts();
 assert.deepEqual(JSON.parse(copied[0]),{origin:target.origin,basePath:target.basePath,viewport:{width:393,height:852,devicePixelRatio:3},safariUserAgent:target.safariUserAgent},'MOBILE_DEVICE_FACTS_COPY_ORACLE');
 // The clipboard write begins inside the tap, before the action yields; a refused write is reported, not announced as a copy.
 const order=[];m.c.navigator.clipboard={writeText:text=>{order.push('write');copied.push(text);return Promise.resolve();}};const started=m.c.test.startCopy();order.push('returned');
 assert.deepEqual(order,['write','returned'],'MOBILE_DEVICE_FACTS_COPY_IN_TAP_ORACLE');await m.c.test.copyFacts(started);assert.equal(copied.length,2,'MOBILE_DEVICE_FACTS_COPY_IN_TAP_ORACLE: the action must not write a second time');assert.equal(copied[1],copied[0]);
 assert.ok(source.includes("bindAction('#copy-mobile-device-facts',copyMobileDeviceFacts,'Copying device facts',{capture:startMobileDeviceFactsCopy});"),'MOBILE_DEVICE_FACTS_COPY_IN_TAP_ORACLE: the copy control must start its write when it is tapped');
 m.c.navigator.clipboard={writeText:()=>Promise.reject(new Error('refused by the browser'))};await assert.rejects(m.c.test.copyFacts(),/did not allow the copy/);
 cases.push({caseId:'MOBILE-PANEL-DEVICE-FACTS-AND-PERFORMER-INPUTS',result:'PASS',factsReadFromBrowser:true,copyUsesTargetFieldNames:true,copyStartsInsideTheTap:true,refusedCopyReported:true,performerInputsNeverPrefilled:true,handEditedJsonRemoved:true});
}
// A returned ZIP bundle maps each member to its issued slot. The archive path must record, for
// each mapped member, the operation evidence the named-slot control records, which is what the
// acceptance gate checks. A receipt that names only the slot identities is refused by that gate,
// and would be refused only after the whole device session had been submitted.
{
 const anchor="for(const mapped of returnedFiles)await recordMobileOperation('RETURNED_FILE_SLOTS_SELECTED',",begin=source.indexOf(anchor),end=source.indexOf('\n',begin);
 assert.ok(begin>=0&&source.indexOf(anchor,begin+1)<0,'MOBILE_RETURNED_ARCHIVE_SLOT_EVIDENCE_ORACLE: the returned-archive path does not record one slot receipt for each mapped member.');
 const recorded=[],mapped=[{artifactId:'ARTIFACT-RETURNED-A',sha256:'a'.repeat(64),attachmentSlotId:'SLOT-A',name:'a.txt'},{artifactId:'ARTIFACT-RETURNED-B',sha256:'b'.repeat(64),attachmentSlotId:'SLOT-B',name:'b.txt'}];
 const archivePath=createVerifierRuntime({recordMobileOperation:async(kind,observation)=>{recorded.push({kind,observation:JSON.parse(JSON.stringify(observation))});},returnedFiles:mapped,captured:{rawRecord:{rawResponseId:'RAW-RETURNED-ARCHIVE'}},inbound:{files:mapped.map(row=>({attachmentSlotId:row.attachmentSlotId}))}});
 await vm.runInContext('(async()=>{'+source.slice(begin,end)+'})()',archivePath);
 assert.deepEqual(recorded.map(row=>[row.kind,row.observation.slotId,row.observation.artifactId,row.observation.sha256,row.observation.rawResponseId,row.observation.intakeMode]),mapped.map(row=>['RETURNED_FILE_SLOTS_SELECTED',row.attachmentSlotId,row.artifactId,row.sha256,'RAW-RETURNED-ARCHIVE','ARCHIVE_MEMBERS']),'MOBILE_RETURNED_ARCHIVE_SLOT_EVIDENCE_ORACLE: each mapped member needs its own slot, artifact, digest and response identity.');
 // The gate's own operation check decides. Only its finding for this receipt is read; the
 // synthetic target and the other synthetic receipts are not presented as acceptable evidence.
 const gateFindings=observation=>{const operations=syntheticMobileOperations(target);operations.operationReceipts.find(row=>row.kind==='RETURNED_FILE_SLOTS_SELECTED').observation=observation;return verifyMobileAcceptanceEvidence({target,evidence:{...target,...operations}}).errors.filter(error=>error.code==='RECEIPT_OPERATION_EVIDENCE_INVALID').map(error=>error.message);};
 for(const row of recorded)assert.deepEqual(gateFindings(row.observation),[],'MOBILE_RETURNED_ARCHIVE_SLOT_EVIDENCE_ORACLE: the acceptance gate refuses the receipt the returned-archive path records.');
 assert.deepEqual(gateFindings({rawResponseId:'RAW-RETURNED-ARCHIVE',intakeMode:'ARCHIVE_MEMBERS',slotIds:mapped.map(row=>row.attachmentSlotId)}),['Receipt RETURNED_FILE_SLOTS_SELECTED lacks the required operation-specific observation.'],'MOBILE_RETURNED_ARCHIVE_SLOT_EVIDENCE_CONTROL_ORACLE: the gate must refuse a receipt that names only slot identities.');
 cases.push({caseId:'MOBILE-RETURNED-ARCHIVE-SLOT-EVIDENCE-MEETS-GATE',result:'PASS',productionStatementExecuted:true,mappedMembers:mapped.length,gateOperationCheckApplied:true,slotIdentityOnlyReceiptRefusedByGate:true});
}
await h.c.test.exportFile('BACKUP_EXPORTED',bytes,'backup.gz');const selected=await h.c.test.selectBackup(new File([bytes],'renamed-backup.gz'));
h.metadata.set('lastVerifiedImport',{jobId:target.testProjectId,packageSha256:'e'.repeat(64),artifactCount:0});await h.c.test.restore(selected);await h.c.test.capture();
assert(h.c.test.session().receipts.some(r=>r.kind==='BACKUP_RESTORED_FROM_EXPORTED_COPY'));
assert.equal(await h.c.test.selectBackup(new File(['corrupt'],'backup.gz')),null);
cases.push({caseId:'MOBILE-BACKUP-SELECTED-EXPORTED-BYTES',result:'PASS'});
await h.c.test.save();
const reloaded=harness();for(const [k,v] of h.metadata)reloaded.metadata.set(k,v);await reloaded.c.test.reload();await reloaded.c.test.capture();assert(reloaded.c.test.session().receipts.some(r=>r.kind==='PERSISTENCE_RELOAD_VERIFIED'));
const changed=harness();for(const [k,v] of h.metadata)changed.metadata.set(k,v);changed.c.test.project().projectSha256='0'.repeat(64);await changed.c.test.reload();assert(!changed.c.test.session().observations.some(r=>r.kind==='PERSISTENCE_RELOAD_VERIFIED'));
cases.push({caseId:'MOBILE-RELOAD-EXACT-PERSISTED-PROJECT',result:'PASS'});
h.listeners.get('error')();h.listeners.get('unhandledrejection')();await h.c.test.save();
const afterError=harness();for(const [k,v] of h.metadata)afterError.metadata.set(k,v);await afterError.c.test.reload();const measures=afterError.c.test.measure();assert.equal(measures.runtimeExceptions,1);assert.equal(measures.unhandledRejections,1);
cases.push({caseId:'MOBILE-RUNTIME-FAILURES-SURVIVE-RELOAD',result:'PASS'});
// Before actual selections the capability probe is incomplete even when every
// browser API exists. Build verification is tested independently below.
const probe=harness();probe.c.test.session().probe=null;delete probe.c.test.session().preparation;
// Invoke the actual probe with a byte-valid mock deployment graph.
const resourceBytes=new Blob(['manifested resource']);const digest=await probe.c.closedLoopHash.sha256Bytes(resourceBytes);
const manifest={sourceCommit:target.sourceCommit,buildIdentity:'UNMANIFESTED_LOCAL_RUNTIME',runtimeResources:['app-core.js','test-runtime.js','test-worker.js','project-store.js'].map(path=>({path,byteSize:resourceBytes.size,digest}))};manifest.manifestDigest={digest:probe.c.closedLoopHash.sha256Value(vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(manifest))+')',probe.c))};
probe.c.test.session().target.deploymentManifestDigest=manifest.manifestDigest.digest;probe.nodes.get('#mobile-acceptance-target-json').value=JSON.stringify(probe.c.test.session().target);
probe.c.document.querySelector('meta[name="closed-loop-build-identity"]').content='UNMANIFESTED_LOCAL_RUNTIME';
probe.c.fetch=async url=>String(url).includes('closed-loop-deployment-manifest.json')?{ok:true,json:async()=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(manifest))+')',probe.c)}:{ok:true,blob:async()=>resourceBytes};
await probe.c.test.probe();assert.equal(probe.c.test.session().probe.result,'BLOCKED');assert(probe.c.test.session().probe.missingCapabilities.includes('BACKUP_EXPORT_AND_RESTORE'));
for(const role of ['RESPONSE','RETURNED','MANIFEST']){
 await probe.c.test.exportProbe(role);const item=probe.c.test.session().exports.at(-1);
 const emitted=probe.downloads.at(-1),blob=await (await fetch(emitted.url)).blob();
 assert.equal(await probe.c.closedLoopHash.sha256Bytes(blob),item.sha256);
 await probe.c.test.selectProbe(role,[new File([blob],emitted.filename)]);
}
await probe.c.test.exportFile('BACKUP_EXPORTED',bytes,'probe-backup.gz');
const probeBackup=await probe.c.test.selectBackup(new File([bytes],'probe-backup.gz'));
probe.metadata.set('lastVerifiedImport',{jobId:target.testProjectId,packageSha256:'e'.repeat(64),artifactCount:0});await probe.c.test.restore(probeBackup);
await probe.c.test.probe();assert.equal(probe.c.test.session().probe.result,'PASS',probe.errors.join('; '));
assert.equal(probe.c.test.session().probe.persistent,false,'A denied persistence request must remain visibly denied.');
cases.push({caseId:'MOBILE-CAPABILITIES-REQUIRE-EXECUTED-FILE-OPERATIONS',result:'PASS'});
probe.c.fetch=async url=>String(url).includes('closed-loop-deployment-manifest.json')?{ok:true,json:async()=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(manifest))+')',probe.c)}:{ok:true,blob:async()=>new Blob(['corrupt'])};
await assert.rejects(probe.c.test.verifyBuild(probe.c.test.session().target),/bytes differ/);
cases.push({caseId:'MOBILE-RUNTIME-RESOURCE-BYTE-MISMATCH',result:'PASS'});
// The exact target comparison is unchanged: every single differing fact still
// refuses, and the refusal now states the reported and the pinned value.
{
 const pinned=JSON.parse(JSON.stringify(probe.c.test.session().target)),prefix='Current browser or viewport does not match the pinned mobile target. Differs: ';
 const differences=[
  [changed=>{changed.safariUserAgent='Another Agent';},`user agent (this device reports ${JSON.stringify(target.safariUserAgent)}; the target pins "Another Agent")`],
  [changed=>{changed.viewport.width=390;},'viewport width (this device reports 393; the target pins 390)'],
  [changed=>{changed.viewport.height=745;},'viewport height (this device reports 852; the target pins 745)'],
  [changed=>{changed.viewport.devicePixelRatio=2;},'device pixel ratio (this device reports 3; the target pins 2)']
 ];
 for(const [change,expected]of differences){const changed=structuredClone(pinned);change(changed);await assert.rejects(probe.c.test.verifyBuild(changed),error=>{assert.equal(error.message,prefix+expected+'.','MOBILE_TARGET_COMPARISON_VALUES_ORACLE');return true;});}
 const all=structuredClone(pinned);for(const [change]of differences)change(all);
 await assert.rejects(probe.c.test.verifyBuild(all),error=>{assert.equal(error.message,prefix+differences.map(([,expected])=>expected).join('; ')+'.','MOBILE_TARGET_COMPARISON_VALUES_ORACLE');return true;});
 await assert.rejects(probe.c.test.verifyBuild(structuredClone(pinned)),/bytes differ/,'MOBILE_TARGET_COMPARISON_EQUAL_ORACLE: equal facts must pass the comparison and reach resource verification.');
 cases.push({caseId:'MOBILE-TARGET-COMPARISON-STATES-BOTH-VALUES',result:'PASS',singleFactDifferencesRefused:4,comparisonUnchanged:true});
}
const mobilePreparationUI=await verifyMobilePreparationUI(),preparationFaults=[];
for(const [fault,oracle]of [['retain-unsaved-preparation','MOBILE_PREPARATION_FAILED_SAVE_ORACLE'],['unpin-actor-at-export','MOBILE_FROZEN_ACTOR_EXPORT_ORACLE'],['omit-preparation-export','MOBILE_EXPORTED_PREPARATION_ORACLE'],['ignore-merged-session','MOBILE_STALE_EXPORT_RUNTIME_ORACLE'],['discard-measured-accessibility-failure','MOBILE_MEASURED_FAILURE_RETAINED_ORACLE']]){
 const run=await runVerifier(process.execPath,['test-mobile-preparation-ui.mjs','--fault='+fault],{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
 assertDetectedFault(run,oracle,'Mobile preparation UI fault '+fault);preparationFaults.push({fault,oracle,result:'DETECTED',exitCode:run.status,evidencePath:run.evidencePath});
}
console.log(JSON.stringify({schema:'closed-loop-executed-cases/1',synthetic:true,environment:'Node VM; synthetic DOM, selected Files, metadata store and resource responses',physicalDeviceAcceptance:false,cases,mobilePreparationUI,preparationFaults},null,2));
