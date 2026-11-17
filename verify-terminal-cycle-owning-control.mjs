import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const repo=process.argv[2];
if(!repo)throw new Error('Usage: node terminal-cycle-owning-control.mjs <repository>');
const load=name=>import(pathToFileURL(`${repo}/${name}`).href);
const {projectStoreRuntime}=await load('test-project-store-runtime.mjs');
const {reservedReleasePrerequisiteFixture}=await load('test-release-semantic-fixture.mjs');
const workflowSource=fs.readFileSync(`${repo}/workflow-engine.js`,'utf8');

const revisionAnchor='const projectScope={...scope(p)};delete projectScope.projectRevision;';
const selectionAnchor='const selectedRecords=terminalDerivationSources(project,families,27);';
const exclusionAnchor="excludedFamilies:['releaseGateReviews','releaseRecords','artifactIdentities','evidenceInvestigations','evidenceChains','deliveryRecords','deliveryAttempts']";
for(const [name,anchor] of Object.entries({revisionAnchor,selectionAnchor,exclusionAnchor}))assert.equal(workflowSource.split(anchor).length-1,1,`${name} must identify one production boundary.`);

function runtime(source=workflowSource){
 const r=projectStoreRuntime({sourceOverrides:{'workflow-engine.js':source}});
 return {...r,schema:r.runtime.closedLoopWorkflowSchema};
}

// Establish the earlier lifecycle as an explicit isolated prerequisite. The
// terminal and persistence operations below use their actual production owners.
function prerequisite(r,commandId){
 const storedPromise=r.store.createProject({commandId});
 return storedPromise.then(stored=>{
  const p=reservedReleasePrerequisiteFixture(r,stored.job.JOB_ID);
  for(const key of ['CURRENT_REQUIREMENTS_VERSION','CURRENT_TEST_SUITE_VERSION','CURRENT_INSTRUCTION_VERSION','CURRENT_PRODUCT_VERSION'])p.job[key]=null;
  r.engine.recalculate(p);
  r.engine.recordReleaseDetermination(p);r.engine.recalculate(p);
  const checkpoint=r.engine.createPreDeliveryCheckpoint(p,{packageId:'PACKAGE-TERMINAL-CONTROL',packageSha256:'a'.repeat(64)});
  r.engine.recordCheckpointExportAction(p,{checkpointId:r.engine.recordId(checkpoint,'backupCheckpoints'),packageSha256:'a'.repeat(64),filename:'terminal-control.zip'});
  r.engine.recalculate(p);
  assert.equal(r.store.validateProjectIntegrity(p).valid,true,'The isolated prerequisite must be canonically valid before terminal ownership is tested.');
  return {stored,p};
 });
}

// Only fixture setup enters the Map adapter directly. Both revision-changing
// commits and all subsequent reloads use the production project-store owners.
function seedPrerequisite(r,p){
 const row=r.rows.get('projects').get(p.job.JOB_ID),sha256=r.store.projectSha256(p);
 p.projectSha256=sha256;
 Object.assign(row,{revision:p.revision,project:r.copy(p),projectSha256:sha256,picker:[p.job.JOB_ID,JSON.stringify({title:p.job.JOB_TITLE,revision:p.revision,isRetainedTestProject:false,retainedSpecRevision:null,activeView:p.activeView,activeStage:p.activeStage})]});
}

async function persistedRevisionCase(source,label){
 const r=runtime(source),{p}=await prerequisite(r,`TERMINAL-REVISION-${label}`);seedPrerequisite(r,p);
 let current=await r.store.readProject(p.job.JOB_ID),preTerminalRevision=current.revision;
 const terminal=r.engine.calculateTerminal(current,{expectedRevision:preTerminalRevision});r.engine.recalculate(current);
 assert.equal(r.store.validateProjectIntegrity(current).valid,true,'Terminal calculation must leave a valid project.');
 current=await r.store.writeProject(current,{expectedProjectRevision:preTerminalRevision});
 const deliveryId=r.engine.recordId(terminal,'deliveryRecords'),terminalRevision=current.revision;
 let reloaded=await r.store.readProject(current.job.JOB_ID),record=r.engine.records(reloaded,'deliveryRecords').find(row=>r.engine.recordId(row,'deliveryRecords')===deliveryId);
 assert.ok(record,'The persisted terminal record must reload.');
 const currentAfterTerminalCommit=r.engine.terminalRecordMatches(reloaded,record,r.engine.terminalPrerequisites(reloaded));
 const changed=r.copy(reloaded);changed.job.JOB_TITLE+=` ${label}`;
 let committed;
 try{committed=await r.store.writeProject(changed,{expectedProjectRevision:reloaded.revision,mutationConfirmation:r.store.mutationImpact(reloaded,changed)});}
 catch(error){
  if(error.code!=='MUTATION_CONFIRMATION_REQUIRED'||!error.impact)throw error;
  committed=await r.store.writeProject(changed,{expectedProjectRevision:reloaded.revision,mutationConfirmation:error.impact});
 }
 reloaded=await r.store.readProject(committed.job.JOB_ID);record=r.engine.records(reloaded,'deliveryRecords',{active:false}).find(row=>r.engine.recordId(row,'deliveryRecords')===deliveryId);
 const currentAfterUnrelatedCommit=Boolean(record&&r.engine.terminalRecordMatches(reloaded,record,r.engine.terminalPrerequisites(reloaded)));
 const stillActive=Boolean(record&&r.engine.isActiveRecord(record));
 return {preTerminalRevision,terminalRevision,reloadedRevision:reloaded.revision,deliveryId,currentAfterTerminalCommit,currentAfterUnrelatedCommit,stillActive,deliveryState:record?r.engine.recordValue(record,'DELIVERY_STATE'):null};
}

function hasCycle(edges){
 const next=new Map();for(const [from,to] of edges){if(!next.has(from))next.set(from,[]);next.get(from).push(to);}
 const visiting=new Set(),visited=new Set();
 const walk=node=>{if(visiting.has(node))return true;if(visited.has(node))return false;visiting.add(node);for(const child of next.get(node)||[])if(walk(child))return true;visiting.delete(node);visited.add(node);return false;};
 return [...new Set(edges.flat())].some(walk);
}

async function cycleCase(source,label){
 const r=runtime(source),{p}=await prerequisite(r,`TERMINAL-CYCLE-${label}`),release=r.engine.records(p,'releaseRecords').at(-1);
 const releaseId=r.engine.recordId(release,'releaseRecords'),terminal=r.engine.calculateTerminal(p,{expectedRevision:p.revision}),deliveryId=r.engine.recordId(terminal,'deliveryRecords');
 const releaseBinding=r.engine.releaseCalculation(p).sourceBinding;
 const terminalSources=terminal.derivationInput.sourceBinding.records;
 const edges=[];
 if(releaseBinding.records.some(row=>row.family==='deliveryRecords'&&row.id===deliveryId))edges.push(['stage27.release','stage30.terminal']);
 if(terminalSources.some(row=>row.family==='releaseRecords'&&row.id===releaseId))edges.push(['stage30.terminal','stage27.release']);
 return {releaseId,deliveryId,edges,cycleDetected:hasCycle(edges),releaseBindsDelivery:edges.some(([from,to])=>from==='stage27.release'&&to==='stage30.terminal'),terminalBindsRelease:edges.some(([from,to])=>from==='stage30.terminal'&&to==='stage27.release'),releaseStillCurrent:r.engine.releaseRecordMatchesBinding(release,r.engine.releaseBinding(p))};
}

const revisionMutant=workflowSource.replace(revisionAnchor,'const projectScope={...scope(p),projectRevision:Number(p.revision||0)};');
const cycleMutant=workflowSource
 .replace(selectionAnchor,"const selectedRecords=[...terminalDerivationSources(project,families,27),...recordsForCurrentScope(project,'deliveryRecords').map(row=>({family:'deliveryRecords',row}))];")
 .replace(exclusionAnchor,"excludedFamilies:['releaseGateReviews','releaseRecords','artifactIdentities','evidenceInvestigations','evidenceChains','deliveryAttempts']");

const restoredRevision=await persistedRevisionCase(workflowSource,'RESTORED');
const mutatedRevision=await persistedRevisionCase(revisionMutant,'MUTANT');
assert.equal(restoredRevision.currentAfterTerminalCommit,true,'Restored production terminal must remain current after its own persisted commit.');
assert.equal(restoredRevision.currentAfterUnrelatedCommit,true,'Restored production terminal must remain current across an unrelated persisted revision.');
assert.equal(restoredRevision.stillActive,true,'Restored production terminal must remain active.');
assert.equal(mutatedRevision.currentAfterTerminalCommit,true,'The revision mutant must begin with a current persisted terminal control.');
assert.equal(mutatedRevision.currentAfterUnrelatedCommit,false,'A terminal preimage bound to project revision must self-invalidate on the next persisted revision.');

const restoredCycle=await cycleCase(workflowSource,'RESTORED');
const mutatedCycle=await cycleCase(cycleMutant,'MUTANT');
assert.equal(restoredCycle.terminalBindsRelease,true,'Stage 30 must bind the exact Stage 27 release record.');
assert.equal(restoredCycle.releaseBindsDelivery,false,'Stage 27 must exclude Stage 30 delivery outputs.');
assert.equal(restoredCycle.cycleDetected,false,'The restored Stage 27/30 dependency graph must be acyclic.');
assert.equal(mutatedCycle.releaseBindsDelivery,true,'The deliberate mutant must add Stage 30 delivery as a Stage 27 input.');
assert.equal(mutatedCycle.cycleDetected,true,'The independent graph oracle must detect the deliberate Stage 27/30 cycle.');
assert.equal(mutatedCycle.releaseStillCurrent,false,'The deliberate cycle must make the Stage 27 release stale after Stage 30 writes its own output.');

// The Stage 30 delivery record pairs AUTHORIZED_FILENAMES[i] with AUTHORIZED_ARTIFACT_IDS[i]. Two artifacts whose IDs and
// filenames sort in opposite orders must stay paired; the former separately sorted filenames must be caught as
// misaligned, and a delivery record already stored with that former order must stay current rather than be withdrawn.
const deliveryOwnerAnchor='function terminalCommandFingerprint(p,t){return terminalEvidenceHash(p,t);}';
const pairedFilenamesAnchor='names=legacyFilenameOrder?named.map(row=>row.name).sort(h.compareUnicodeScalarSequence):named.map(row=>row.name),';
const storedFormerOrderAnchor='return [current,...(h.sha256Value(legacy)===h.sha256Value(current)?[]:[legacy])].some(';
for(const [name,anchor] of Object.entries({deliveryOwnerAnchor,pairedFilenamesAnchor,storedFormerOrderAnchor}))assert.equal(workflowSource.split(anchor).length-1,1,`${name} must identify one production boundary.`);
const withDeliveryOwner=source=>source.replace(deliveryOwnerAnchor,deliveryOwnerAnchor+'globalThis.terminalDeliveryOwner=delivery;');
const formerFilenameSource=workflowSource.replace(pairedFilenamesAnchor,'names=named.map(row=>row.name).sort(h.compareUnicodeScalarSequence),');
const storedFormerRefusedSource=workflowSource.replace(storedFormerOrderAnchor,'return [current].some(');
function deliveredPairs(r,project){
 const idField=r.schema.RECORD_SCHEMAS.artifacts.idField,artifact=(id,name)=>({id,stage:21,active:true,fields:{[idField]:id,FILENAME:name,AUTHORIZED_DELIVERY_FILENAME:name,SHA256:'b'.repeat(64),BYTE_SIZE:3}});
 const p=r.copy(project),t={...r.engine.terminalPrerequisites(p),artifacts:r.copy([artifact('ARTIFACT-ZZZ','alpha.txt'),artifact('ARTIFACT-AAA','zeta.txt')])},before=Number(p.revision||0);p.revision=before+1;
 const record=r.runtime.terminalDeliveryOwner(p,t,r.copy({expectedPreconditionRevision:before,committedProjectRevision:p.revision,eventSequence:Number(p.projectData.eventSequence||0)}));
 const ids=JSON.parse(JSON.stringify(r.engine.recordValue(record,'AUTHORIZED_ARTIFACT_IDS'))),names=JSON.parse(JSON.stringify(r.engine.recordValue(record,'AUTHORIZED_FILENAMES')));
 return {p,t,record,pairs:ids.map((id,index)=>[id,names[index]])};
}
const storedFormerCurrent=(r,former)=>{const p=r.copy(former.p),record=r.engine.records(p,'deliveryRecords').find(row=>r.engine.recordId(row,'deliveryRecords')===r.engine.recordId(former.record,'deliveryRecords'));return r.engine.terminalRecordMatches(p,record,{...r.engine.terminalPrerequisites(p),artifacts:r.copy(former.t.artifacts)});};
{
 const restoredOwner=runtime(withDeliveryOwner(workflowSource)),{p:filenameProject}=await prerequisite(restoredOwner,'TERMINAL-FILENAMES');
 const paired=deliveredPairs(restoredOwner,filenameProject),former=deliveredPairs(runtime(withDeliveryOwner(formerFilenameSource)),filenameProject);
 assert.deepEqual(paired.pairs,[['ARTIFACT-AAA','zeta.txt'],['ARTIFACT-ZZZ','alpha.txt']],'TERMINAL_FILENAME_ORDER_ORACLE: a delivered filename is not at the position of its artifact ID.');
 assert.equal(restoredOwner.engine.terminalRecordMatches(paired.p,paired.record,paired.t),true,'TERMINAL_FILENAME_ORDER_ORACLE: the paired delivery record is not current.');
 assert.deepEqual(former.pairs,[['ARTIFACT-AAA','alpha.txt'],['ARTIFACT-ZZZ','zeta.txt']],'TERMINAL_FILENAME_ORDER_INTENDED_FAULT_ORACLE: the former separately sorted filenames were not reproduced as misaligned.');
 assert.equal(storedFormerCurrent(restoredOwner,former),true,'TERMINAL_STORED_FILENAME_ORDER_ORACLE: a delivery record stored with the former filename order is no longer current.');
 assert.equal(storedFormerCurrent(runtime(storedFormerRefusedSource),former),false,'TERMINAL_STORED_FILENAME_ORDER_INTENDED_FAULT_ORACLE: refusing the former order was not detected.');
 // Stages 18, 20 and 30 fill five application-owned summary fields from values the application already holds, and the
 // baseline is never claimed separate from working files unless every baseline file is a checked stored copy. Removing a
 // derivation or claiming separation without that check must be caught.
 const returnStageOf={MANDATORY_REQUIREMENT_COVERAGE:6,MANDATORY_VERIFICATION_COVERAGE:12,REGRESSION_TEST_SUCCESS:15,CRITICAL_DEFECTS:14,MAJOR_DEFECTS:14,MANDATORY_PROPOSITION_REFUTATION:14,MANDATORY_UNRESOLVED_UNKNOWNS:5,KNOWN_CORRECTNESS_AFFECTING_CONTRADICTIONS:13,KNOWN_CORRECTNESS_AFFECTING_AMBIGUITIES:13,UNEXPLAINED_CORRECTNESS_AFFECTING_EXECUTION_VARIANCE:13};
 const summaryFields=(r,project)=>{const summary={};for(const stage of [18,20,30])Object.assign(summary,JSON.parse(JSON.stringify(r.engine.deriveStageData(r.copy(project),stage))));return summary;};
 const summaryHolds=(r,summary)=>Array.isArray(summary.FAILED_CONDITIONS)&&summary.FAILED_CONDITIONS.length>0&&summary.RETURN_STAGE_FOR_EACH_FAILURE===summary.FAILED_CONDITIONS.map(condition=>condition+': Stage '+String(returnStageOf[condition]).padStart(2,'0')).join('; ')&&Array.isArray(summary.BASELINE_FILE_RECORDS)&&summary.BASELINE_FILE_RECORDS.length===0&&summary.BASELINE_PACKAGE_SEPARATED_FROM_WORKING_FILES==='UNKNOWN'&&summary.REGISTRY_HASH_OR_INTEGRITY_EVIDENCE===r.engine.registryIntegrity(r.copy(filenameProject)).hash&&/IndexedDB/.test(summary.REGISTRY_STORAGE_LOCATION)&&/append-only/.test(summary.REGISTRY_RETENTION_RULE);
 assert.equal(summaryHolds(restoredOwner,summaryFields(restoredOwner,filenameProject)),true,'FINAL_STAGE_SUMMARY_FIELDS_ORACLE: a Stage 18, 20 or 30 summary field is blank, wrong or claims an unchecked separation.');
 const summaryProducers=Object.fromEntries(['STAGE.18.RETURN_STAGE_FOR_EACH_FAILURE','STAGE.20.BASELINE_PACKAGE_SEPARATED_FROM_WORKING_FILES','STAGE.30.REGISTRY_STORAGE_LOCATION','STAGE.30.REGISTRY_RETENTION_RULE','STAGE.30.REGISTRY_HASH_OR_INTEGRITY_EVIDENCE','STAGE.30.CONTROLLING_EVIDENCE'].map(key=>[key,restoredOwner.schema.FIELD_REGISTRY[key]?.producer]));
 assert.deepEqual(summaryProducers,{'STAGE.18.RETURN_STAGE_FOR_EACH_FAILURE':'APPLICATION','STAGE.20.BASELINE_PACKAGE_SEPARATED_FROM_WORKING_FILES':'APPLICATION','STAGE.30.REGISTRY_STORAGE_LOCATION':'APPLICATION','STAGE.30.REGISTRY_RETENTION_RULE':'APPLICATION','STAGE.30.REGISTRY_HASH_OR_INTEGRITY_EVIDENCE':'APPLICATION','STAGE.30.CONTROLLING_EVIDENCE':'AGENT'},'FINAL_STAGE_SUMMARY_FIELD_OWNER_ORACLE');
 const returnStageAnchor='FAILED_CONDITIONS:failed,RETURN_STAGE_FOR_EACH_FAILURE:',separationAnchor="String(x.sha256).toLowerCase();})?'YES':'UNKNOWN'});break;}";
 for(const [name,anchor] of Object.entries({returnStageAnchor,separationAnchor}))assert.equal(workflowSource.split(anchor).length-1,1,`${name} must identify one production boundary.`);
 const summaryMutant=runtime(workflowSource.replace(returnStageAnchor,'FAILED_CONDITIONS:failed,RETURN_STAGE_REMOVED:').replace(separationAnchor,"String(x.sha256).toLowerCase();})?'YES':'YES'});break;}"));
 const mutantSummary=summaryFields(summaryMutant,filenameProject);
 assert.equal(summaryHolds(restoredOwner,mutantSummary),false,'FINAL_STAGE_SUMMARY_FIELDS_INTENDED_FAULT_ORACLE');
 assert.equal(mutantSummary.RETURN_STAGE_FOR_EACH_FAILURE,undefined,'FINAL_STAGE_SUMMARY_FIELDS_INTENDED_FAULT_ORACLE: the removed Stage 18 derivation was not reproduced.');
 assert.equal(mutantSummary.BASELINE_PACKAGE_SEPARATED_FROM_WORKING_FILES,'YES','FINAL_STAGE_SUMMARY_FIELDS_INTENDED_FAULT_ORACLE: the unchecked separation claim was not reproduced.');
}

console.log(JSON.stringify({schema:'terminal-cycle-owning-control/1',checks:[
 {checkId:'terminal-persisted-revision-current-control',passed:true,restored:restoredRevision},
 {checkId:'terminal-revision-self-invalidation-mutant-detected',passed:true,restored:restoredRevision,mutant:mutatedRevision},
 {checkId:'stage27-stage30-dependency-cycle-mutant-detected',passed:true,restored:restoredCycle,mutant:mutatedCycle}
]},null,2));
