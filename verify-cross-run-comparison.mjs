import {verifyTenRunPopulation,prepareTenRunPopulationFixture} from './test-ten-run-population.mjs';
import {prepareComparisonVariancePrerequisite} from './test-comparison-variance-prerequisite.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {reviewProofFixture,reviewApplicabilityFixture,recordProposal,evidence} from './test-fixtures.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {runVerifier,assertDetectedFault} from './verify-conformance-regressions.mjs';
import {verifyComparisonMatrixOutput} from './test-comparison-matrix-output.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const comparisonMatrixOnly=process.argv.includes('--comparison-matrix-only');
if(comparisonMatrixOnly&&(process.argv.slice(2).length!==1||process.env.CLOSED_LOOP_COMPARISON_SETUP))throw new Error('COMPARISON_MATRIX_MODE_ORACLE: matrix-only requires fresh local prerequisites and no other selector.');

if(process.argv.includes('--materiality-stage19-only')){const {verifyComparisonMaterialityStage19}=await import('./test-comparison-materiality-stage19.mjs');console.log(JSON.stringify(await verifyComparisonMaterialityStage19()));process.exit(0);}
if(process.argv.includes('--materiality-retry-package-only')){const {verifyComparisonMaterialityPackage}=await import('./test-comparison-materiality-package.mjs');console.log(JSON.stringify(await verifyComparisonMaterialityPackage({stopAfterRetry:true})));process.exit(0);}
if(process.argv.includes('--materiality-package-only')){const {verifyComparisonMaterialityPackage}=await import('./test-comparison-materiality-package.mjs');console.log(JSON.stringify(await verifyComparisonMaterialityPackage()));process.exit(0);}
if(process.argv.includes('--projection-recovery-only')){const {verifyStage13ProjectionRecovery}=await import('./test-stage13-projection-recovery.mjs');console.log(JSON.stringify(await verifyStage13ProjectionRecovery()));process.exit(0);}

// The complete package journey has a distinct checked producer. Its default
// receipt must exist before this bounded comparison owner starts. Focused
// mutation/restoration populations never consume or replace that prerequisite.
const focusedComparisonInvocation=comparisonMatrixOnly||process.argv.slice(2).some(argument=>argument.startsWith('--comparison-fault=')||['--blind-alias-control','--comparison-control','--stability-aggregate-control','--scheduled-iteration-controls','--materiality-only','--variance-prerequisite-only','--ten-run-population-only'].includes(argument));
let packageProofModule,packageProof;
if(!focusedComparisonInvocation){
 packageProofModule=await import('./comparison-materiality-package-proof.mjs');
 packageProof=packageProofModule.readCurrentComparisonPackageProof();
 console.log(JSON.stringify(packageProofModule.verifyComparisonPackageProofControls(packageProof.receipt,packageProof.fingerprint)));
 console.log(JSON.stringify(await packageProofModule.verifyComparisonPackagePreparationRouting()));
}

// Inject one fault into an in-memory module copy, never into retained source.
// Children execute this same existing gate with hard bounds and named oracles.
const comparisonFaults=[
 {"id":"COMPARISON-MATERIALITY-ROLE-CONTRACT","file":"prompt-engine.js","from":"comparisonMode==='AUTHOR'?modeContract.collectionsByStage[Number(stage)]:modeContract.collections","to":"comparisonMode==='AUTHOR'?op.agentWritableCollections:modeContract.collections","oracle":"MATERIALITY_AUTHOR_PUBLISHED_COLLECTIONS_ORACLE","materiality":true},
 {"id":"COMPARISON-MATERIALITY-UI-STALE","file":"app-core.js","from":"if(record.contextManifest?.comparisonMaterialityBinding&&!engine.comparisonMaterialityBindingCurrent(current,record.contextManifest.comparisonMaterialityBinding))return false;","to":"","oracle":"MATERIALITY_UI_STALE_PROMPT_ORACLE","materiality":true},
 {"id":"COMPARISON-MATERIALITY-RETRY","file":"prompt-engine.js","from":"if([13,17,19].includes(Number(stage))&&operation==='COMPARE'&&['MATERIALITY_REVIEW','MATERIALITY_RECONCILE'].includes(comparisonMaterialityBinding?.mode)){const context=","to":"if(false){const context=","oracle":"MATERIALITY_REVIEW_RETRY_INPUT_ISOLATION_ORACLE","materiality":true},
 {"id":"COMPARISON-REQUIRED-FILE-SELECTION","file":"workflow-engine.js","from":"if([13,17,19].includes(Number(stage))&&op==='COMPARE'){","to":"if(false){","oracle":"COMPARISON_AUTHOR_REQUIRED_FILES_ORACLE","artifacts":true},
 {"id":"COMPARISON-MATERIALITY-SELF-EXEMPT","file":"workflow-engine.js","from":"if(materiality&&!materiality.complete)reasons.push(...materiality.reasons);","to":"if(false)reasons.push(...materiality.reasons);","oracle":"COMPARISON_AUTHOR_CANNOT_EXEMPT_ORACLE","materiality":true},
 {"id":"COMPARISON-MATERIALITY-DISAGREEMENT","file":"workflow-engine.js","from":"requiresReconciliation=disagreed&&!resolved;","to":"requiresReconciliation=false;","oracle":"MATERIALITY_DISAGREEMENT_RECONCILIATION_ORACLE","materiality":true},
 {"id":"COMPARISON-MATERIALITY-BINDING","file":"workflow-engine.js","from":"function comparisonMaterialityBindingCurrent(project,binding){","to":"function comparisonMaterialityBindingCurrent(project,binding){return true;","oracle":"MATERIALITY_BINDING_ORACLE","materiality":true},
 {"id":"COMPARISON-MATERIALITY-AUTHOR-MODE","file":"response-ingestion.js","from":"else if(safe(envelope.records?.materialityReviews).length||stageNumber!==19&&safe(envelope.records?.semanticReviews).length)issues.push(issue('COMPARISON_MATERIALITY_MODE_REQUIRED'","to":"else if(false)issues.push(issue('COMPARISON_MATERIALITY_MODE_REQUIRED'","oracle":"COMPARISON_AUTHOR_MODE_ORACLE","materiality":true},
 {"id":"ITERATION-STAGE13-ALL-MANDATORY","file":"workflow-engine.js","from":"case 13:{\n      requireAccepted();\n      const diagnostic=initialRunDiagnosticState(project);","to":"case 13:{\n      requireAccepted();\n      if(mandatoryRequirements(project).some(req=>!evaluateCrossRunComparison(project).dueRequirementIds.includes(requirementId(req))))reasons.push('Controlled former all-mandatory Stage13 comparison.');\n      const diagnostic=initialRunDiagnosticState(project);","oracle":"STAGE13_FUTURE_GATE_ORACLE","scheduled":true},
 {"id":"ITERATION-MATRIX-FIXED12","file":"workflow-engine.js","from":"const timing=testDueState(project,test,evaluationStage,{perRunOnly:true,iterationId});","to":"const timing=testDueState(project,test,12,{perRunOnly:true,iterationId});","oracle":"ITERATION_DUE_STAGE_MATRIX_ORACLE","scheduled":true},
 {"id":"ITERATION-CORRECTED-ALL-MANDATORY","file":"workflow-engine.js","from":"if(mode==='CORRECTED'){","to":"if(mode==='CORRECTED'){for(const requirement of mandatoryRequirements(project,scope))if(!comparisons.some(row=>recordValue(row,'REQ_ID')===requirementId(requirement)))reasons.push('Controlled former all-mandatory comparison requirement.');","oracle":"ITERATION_FUTURE_GATE_ORACLE","scheduled":true},
 {"id":"ITERATION-NO-DEFECT-ALL-MANDATORY","file":"workflow-engine.js","from":"if(comparison.clean&&defects.length===0)out.add('ROOT_CAUSE');","to":"if(comparison.clean&&comparison.dueRequirementIds.length===mandatoryRequirements(project,scopeForIteration(project,iterationId)).length&&defects.length===0)out.add('ROOT_CAUSE');","oracle":"ITERATION_FUTURE_NO_DEFECT_CONTINUATION_ORACLE","scheduled":true},
 {"id":"ITERATION-CONFIRMATION-ALL-MANDATORY","file":"workflow-engine.js","from":"const ev=evaluateIteration(project,iterationId,'UNCHANGED_CONFIRMATION');","to":"for(const requirement of mandatoryRequirements(project,scopeForIteration(project,iterationId)))if(!evaluateCrossRunComparison(project,iterationId).dueRequirementIds.includes(requirementId(requirement)))reasons.push('Controlled former all-mandatory confirmation comparison.');const ev=evaluateIteration(project,iterationId,'UNCHANGED_CONFIRMATION');","oracle":"CONFIRMATION_FUTURE_GATE_ORACLE","scheduled":true},
 {"id":"ITERATION-CONFIRMATION-ALL-REGRESSIONS","file":"workflow-engine.js","from":"regressions=regressionSelection.tests,regExec=currentRegressionExecutions(project,confirmationIterationId)","to":"regressions=activeRegressions(project),regExec=currentRegressionExecutions(project,confirmationIterationId)","oracle":"CONFIRMATION_FUTURE_SUMMARY_ORACLE","scheduled":true},
 {"id":"ITERATION-CONVERGENCE-EARLY-FRONTIER","file":"workflow-engine.js","from":"coverage=coverageMetrics(project,iterationId,{stage:18}),material=","to":"coverage=coverageMetrics(project,iterationId),material=","oracle":"ITERATION_CONVERGENCE_FRONTIER_ORACLE","scheduled":true},
 {"id":"STABILITY-REPEATED-GROUP-MAPPING","file":"workflow-engine.js","from":"REPEATED_FAILURE_GROUPS:stability.repeatedFailureGroupCount","to":"REPEATED_FAILURE_GROUPS:stability.repeatedDefectCount","oracle":"STABILITY_DEFECT_AGGREGATE_ORACLE"},
 {"id":"COMPARISON-ATOMIC-DEFECT-BINDING","file":"workflow-engine.js","from":"const defectIds=sorted([...explicitDefectIds,...coacceptedDefectIds]);","to":"const defectIds=sorted(explicitDefectIds);","oracle":"COMPARISON_ATOMIC_DEFECT_HANDOFF_ORACLE"},
 {"id":"COMPARISON-ATOMIC-DEFECT-MEMBERSHIP","file":"workflow-engine.js","from":"    const coacceptedDefectIds=defects.filter(defect=>String(recordValue(defect,'REQ_ID')||defect.relationships?.REQ_ID||'')===reqId&&receipts.some(change=>change.proposalId===defect.sourceProposalId&&change.rawResponseId===defect.rawResponseId&&safe(change.canonicalRecordIds).includes(recordId(defect,'defects')))).map(defect=>recordId(defect,'defects'));","to":"    const coacceptedDefectIds=defects.filter(defect=>String(recordValue(defect,'REQ_ID')||defect.relationships?.REQ_ID||'')===reqId&&receipts.some(change=>change.proposalId===defect.sourceProposalId&&change.rawResponseId===defect.rawResponseId&&true)).map(defect=>recordId(defect,'defects'));","oracle":"COMPARISON_ATOMIC_HANDOFF_BINDING_ORACLE"},
 {"id":"COMPARISON-ATOMIC-DEFECT-PROVENANCE","file":"workflow-engine.js","from":"    const coacceptedDefectIds=defects.filter(defect=>String(recordValue(defect,'REQ_ID')||defect.relationships?.REQ_ID||'')===reqId&&receipts.some(change=>change.proposalId===defect.sourceProposalId&&change.rawResponseId===defect.rawResponseId&&safe(change.canonicalRecordIds).includes(recordId(defect,'defects')))).map(defect=>recordId(defect,'defects'));","to":"    const coacceptedDefectIds=defects.filter(defect=>String(recordValue(defect,'REQ_ID')||defect.relationships?.REQ_ID||'')===reqId&&receipts.some(change=>true&&change.rawResponseId===defect.rawResponseId&&safe(change.canonicalRecordIds).includes(recordId(defect,'defects')))).map(defect=>recordId(defect,'defects'));","oracle":"COMPARISON_ATOMIC_HANDOFF_BINDING_ORACLE"},
 {"id":"COMPARISON-CORRECTED-DEFECT-AUTHORING","file":"workflow-schema.js","from":"agentWritableCollections:['comparisons','defects'],allowedStageData:[]","to":"agentWritableCollections:['comparisons'],allowedStageData:[]","expectedMatches":2,"oracle":"COMPARISON_ATOMIC_DEFECT_CONTRACT_ORACLE"},
 {"id":"COMPARISON-PRODUCTION-BINDING","file":"workflow-engine.js","from":"evaluateCrossRunComparison,__stage13CrossRunClosureVersion:","to":"__stage13CrossRunClosureVersion:","oracle":"PRODUCTION_COMPARISON_BINDING_ORACLE"},
 {"id":"COMPARISON-MISSING-TUPLE","file":"workflow-engine.js","from":"if(count!==1)reasons.push('Exactly one current verification record is required for '","to":"if(false)reasons.push('Exactly one current verification record is required for '","oracle":"Missing required run verification was not rejected."},
 {"id":"COMPARISON-MISSING-CONTRACT","file":"workflow-engine.js","from":"if(!contracts[testId])reasons.push('Test '","to":"if(false)reasons.push('Test '","oracle":"Missing frozen expected-variance contract was not rejected."},
 {"id":"COMPARISON-UNKNOWN-AUTHORIZATION","file":"workflow-engine.js","from":"if(authorizedVariance==='UNKNOWN')reasons.push('Comparison '","to":"if(false)reasons.push('Comparison '","oracle":"UNKNOWN variance authorization did not block Stage 13."},
 {"id":"COMPARISON-NONRESOLVING-DEFECT","file":"workflow-engine.js","from":"if(!supportedDefect(id,reqId))reasons.push('Comparison '","to":"if(false)reasons.push('Comparison '","oracle":"A nonexistent defect marker authorized prohibited variance."},
 {"id":"COMPARISON-MUTATING-READ","file":"workflow-engine.js","from":"const version='closed-loop-cross-run-comparison/2',reasons=[]","to":"const mutated=project.projectData.comparisons[0];if(mutated)mutated.fields.__injectedReadCount=(mutated.fields.__injectedReadCount||0)+1;const version='closed-loop-cross-run-comparison/2',reasons=[]","oracle":"Comparison evaluation rewrote an accepted record."},
 {"id":"COMPARISON-SUPERSESSION","file":"response-ingestion.js","from":"if(!schema.RECORD_SCHEMAS[item.kind])continue;","to":"if(item.kind==='comparisons'||!schema.RECORD_SCHEMAS[item.kind])continue;","oracle":"COMPARISON_REPLACEMENT_CURRENT_ORACLE"},
 {"id":"VERIFICATION-INDEPENDENT-BATCH","file":"response-ingestion.js","from":"if(fieldsReplaced&&(recordsReplaced||!entries.length&&sameLane))","to":"if(operation==='VERIFY'&&sameLane||fieldsReplaced&&(recordsReplaced||!entries.length&&sameLane))","oracle":"VERIFICATION_PARTIAL_BATCH_IMPACT_ORACLE"},
 {"id":"VERIFICATION-SCOPED-REFINEMENT","file":"workflow-engine.js","from":"const affected=scoped?[selected]:current.filter(sameLane),dependentWork=","to":"const affected=current.filter(sameLane),dependentWork=","oracle":"VERIFICATION_SCOPED_REFINEMENT_ORACLE"},
 {"id":"VERIFICATION-INDEPENDENT-PROMPT","file":"workflow-engine.js","from":"&&(!scoped||!retainedPromptIds.has(item.instructionId||item.promptId))","to":"","oracle":"VERIFICATION_INDEPENDENT_PROVENANCE_ORACLE"},
 {"id":"VERIFICATION-INDEPENDENT-PROPOSAL","file":"workflow-engine.js","from":"||!scoped&&pending.status==='ACCEPTED'","to":"||pending.status==='ACCEPTED'","oracle":"VERIFICATION_INDEPENDENT_PROVENANCE_ORACLE"},
 {"id":"VERIFICATION-INTRA-STAGE-DEPENDENCY","file":"workflow-engine.js","from":"if(!changed.size||start<0)return [];","to":"if(true)return [];","oracle":"VERIFICATION_SAME_STAGE_DEPENDENCY_ORACLE"},
 {"id":"COMPARISON-UNCONFIRMED-ACCEPTANCE","file":"response-ingestion.js","from":"if(impact.requiresConfirmation&&confirmation?.confirmationKey!==impact.confirmationKey)","to":"if(false)","oracle":"COMPARISON_UNCONFIRMED_ORACLE"},
 {"id":"UI-ADDITIONAL-BATCH-MISLABEL","file":"app-core.js","from":"impact.replaces.length?'This will replace selected accepted work.':'This will add the proposed records.'","to":"'This will replace selected accepted work.'","oracle":"ADDITIONAL_BATCH_CONFIRMATION_ORACLE"},
 {"id":"UI-SAME-STAGE-DEPENDENCY","file":"app-core.js","from":"names=impact.affected.map","to":"names=impact.affected.filter(item=>item.stage!==acceptanceStage).map","oracle":"SAME_STAGE_CONFIRMATION_ORACLE"},
 {"id":"SCOPED-BATCH-DUPLICATE","file":"response-ingestion.js","from":"if(target&&seen.has(target))issues.push","to":"if(false)issues.push","oracle":"SCOPED_BATCH_DUPLICATE_ORACLE"}
];
const selectedComparisonFault=process.argv.find(arg=>arg.startsWith('--comparison-fault='))?.split('=')[1];
const injectedComparisonFault=selectedComparisonFault&&comparisonFaults.find(fault=>fault.id===selectedComparisonFault);
if(selectedComparisonFault&&!injectedComparisonFault)throw new Error('Unknown comparison fault.');
const explicitOwnerArgument=process.argv.find(arg=>arg.startsWith('--comparison-owner='))?.split('=')[1];
const independentFaultOwnerMap={"COMPARISON-MATERIALITY-ROLE-CONTRACT":"materiality13","COMPARISON-MATERIALITY-UI-STALE":"materiality13","COMPARISON-MATERIALITY-RETRY":"materiality13","COMPARISON-REQUIRED-FILE-SELECTION":"artifacts","COMPARISON-MATERIALITY-SELF-EXEMPT":"materiality13","COMPARISON-MATERIALITY-DISAGREEMENT":"materiality13","COMPARISON-MATERIALITY-BINDING":"materiality13","COMPARISON-MATERIALITY-AUTHOR-MODE":"materiality13","ITERATION-STAGE13-ALL-MANDATORY":"scheduled","ITERATION-MATRIX-FIXED12":"scheduled","ITERATION-CORRECTED-ALL-MANDATORY":"scheduled","ITERATION-NO-DEFECT-ALL-MANDATORY":"scheduled","ITERATION-CONFIRMATION-ALL-MANDATORY":"scheduled","ITERATION-CONFIRMATION-ALL-REGRESSIONS":"scheduled","ITERATION-CONVERGENCE-EARLY-FRONTIER":"scheduled","STABILITY-REPEATED-GROUP-MAPPING":"core-model","COMPARISON-ATOMIC-DEFECT-BINDING":"core-atomic","COMPARISON-ATOMIC-DEFECT-MEMBERSHIP":"core-atomic","COMPARISON-ATOMIC-DEFECT-PROVENANCE":"core-atomic","COMPARISON-CORRECTED-DEFECT-AUTHORING":"core-atomic","COMPARISON-PRODUCTION-BINDING":"core-model","COMPARISON-MISSING-TUPLE":"core-model","COMPARISON-MISSING-CONTRACT":"core-model","COMPARISON-UNKNOWN-AUTHORIZATION":"core-model","COMPARISON-NONRESOLVING-DEFECT":"core-model","COMPARISON-MUTATING-READ":"core-model","COMPARISON-SUPERSESSION":"core-replacement","VERIFICATION-INDEPENDENT-BATCH":"core-verification","VERIFICATION-SCOPED-REFINEMENT":"core-verification","VERIFICATION-INDEPENDENT-PROMPT":"core-verification","VERIFICATION-INDEPENDENT-PROPOSAL":"core-verification","VERIFICATION-INTRA-STAGE-DEPENDENCY":"core-verification","COMPARISON-UNCONFIRMED-ACCEPTANCE":"core-replacement","UI-ADDITIONAL-BATCH-MISLABEL":"core-verification","UI-SAME-STAGE-DEPENDENCY":"core-verification","SCOPED-BATCH-DUPLICATE":"core-duplicate"};
const faultOwner=injectedComparisonFault?independentFaultOwnerMap[injectedComparisonFault.id]:null;
const explicitOwner=explicitOwnerArgument||faultOwner||(comparisonMatrixOnly?'matrix':null);
if(explicitOwner&&!(comparisonMatrixOnly&&explicitOwner==='matrix')&&!['materiality13','materiality17','artifacts','scheduled','core-model','core-verification','core-replacement','core-duplicate','core-atomic'].includes(explicitOwner))throw new Error('COMPARISON_OWNER_SELECTION_ORACLE');
if(faultOwner&&explicitOwner!==faultOwner)throw new Error('COMPARISON_FAULT_OWNER_BINDING_ORACLE');

const comparisonSourceHashes={},comparisonDigest=source=>createHash('sha256').update(source).digest('hex');
function assertSourceAnchor(source,anchor){if(source.split(anchor).length!==2)throw new Error('COMPARISON_OWNER_EXPOSURE_ORACLE: exact unchanged closure anchor required.');}
function comparisonModuleSource(file){
 let source=fs.readFileSync(file,'utf8');comparisonSourceHashes[file]=comparisonDigest(source);
 if(injectedComparisonFault?.file===file){
  if(source.split(injectedComparisonFault.from).length-1!==(injectedComparisonFault.expectedMatches||1))throw new Error('FAULT_ANCHOR_ORACLE: exact single fault location required.');
  source=source.replace(injectedComparisonFault.from,injectedComparisonFault.to);
 }
 if(file==='prompt-engine.js'){const anchor='globalThis.closedLoopPromptEngine=Object.freeze({';assertSourceAnchor(source,anchor);source=source.replace(anchor,'globalThis.__comparisonBlindAliases=blindReviewAliasEntries;\n'+anchor);}
 if(file==='workflow-engine.js'){const anchor='globalThis.closedLoopWorkflowEngine=Object.freeze({';assertSourceAnchor(source,anchor);source=source.replace(anchor,'globalThis.__comparisonFixtureOwners=Object.freeze({acceptedOperationSet,confirmationDetermination});\n'+anchor);}
 return source;
}

globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
const comparisonRuntimeFiles=['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js','app-core.js'],comparisonRuntimeSources=Object.fromEntries(comparisonRuntimeFiles.map(file=>[file,comparisonModuleSource(file)]));
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(globalThis,comparisonRuntimeSources[file],{filename:file});

const core=globalThis.closedLoopCore;
const schema=globalThis.closedLoopWorkflowSchema;
const hash=globalThis.closedLoopHash;
const engine=globalThis.closedLoopWorkflowEngine;
const assert=(value,message)=>{if(!value)throw new Error(message);};
assert(typeof engine.evaluateCrossRunComparison==='function','PRODUCTION_COMPARISON_BINDING_ORACLE: actual production modules do not expose the comparison authority.');
for(const stage of [13,17,19]){
 const state={projectData:{runs:[{id:'RUN-FIRST',fields:{RUN_ID:'RUN-FIRST'}},{id:'RUN-SECOND',fields:{RUN_ID:'RUN-SECOND'}},{id:'RUN-OLD',fields:{RUN_ID:'RUN-OLD'},active:false},{id:'RUN-INVALID',fields:{RUN_ID:'RUN-INVALID'},invalidatedBy:'CHANGE-OLD'}]}},scope={contextId:'CONTEXT-COMPARISON'};
 const aliases=globalThis.__comparisonBlindAliases(stage,state,'COMPARE',scope,null);
 assert(aliases.length===2&&aliases.every(row=>row.kind==='RUN_ID'&&row.alias.startsWith('REVIEW-SAMPLE-')),'CROSS_RUN_BLIND_ALIAS_ORACLE: Stage '+stage);
 assert(hash.stableStringify(aliases)===hash.stableStringify(globalThis.__comparisonBlindAliases(stage,state,'COMPARE',scope,null)),'CROSS_RUN_BLIND_ALIAS_STABILITY_ORACLE');
 if(stage!==13)assert(globalThis.__comparisonBlindAliases(stage,state,'EXECUTE_RUN',scope,null).length===0,'CROSS_RUN_ALIAS_OPERATION_BOUNDARY_ORACLE');
}
if(process.argv.includes('--blind-alias-control')){console.log(JSON.stringify({crossRunBlindAliases:'PASS',stages:[13,17,19]}));process.exit(0);}
const sha='b'.repeat(64);
function record(collection,stage,fields,id,scope){const definition=schema.RECORD_SCHEMAS[collection],all={...fields,[definition.idField]:id},value={id,stage,active:true,scope:{...scope},fields:all,...all};engine.refreshRecordHashes(value,collection);return value;}
// Both admitted requirements remain in the closed stability universe. The
// future requirement has no due per-run proof: ten UNDETERMINED determinations
// agree with each other without establishing satisfaction.
function assertClosedStabilityUniverse(stability,{requirementId,scheduledRequirementId,scheduledTestId},disagrees=false){
 const universe=[requirementId,scheduledRequirementId].sort(hash.compareUnicodeScalarSequence);assert(universe.every(Boolean)&&new Set(universe).size===2,'CLOSED_STABILITY_UNIVERSE_ORACLE: exact two admitted requirement identities required.');
 const sameIds=(actual,expected)=>hash.stableStringify([...actual].sort(hash.compareUnicodeScalarSequence))===hash.stableStringify([...expected].sort(hash.compareUnicodeScalarSequence));
 assert(sameIds(Object.keys(stability.requirementStability),universe),'CLOSED_STABILITY_UNIVERSE_ORACLE: requirement population changed.');
 const future=stability.requirementStability[scheduledRequirementId],futureTest=stability.testStability[scheduledTestId];
 assert(future.satisfied===0&&future.violated===0&&future.undetermined===10&&future.agreementRate===1,'SCHEDULED_REQUIREMENT_UNDETERMINED_ORACLE: future agreement is not satisfaction.');
 assert(futureTest&&futureTest.satisfied===0&&futureTest.violated===0&&futureTest.undetermined===0&&futureTest.agreementRate===0,'SCHEDULED_REQUIREMENT_UNDETERMINED_ORACLE: future test has not executed.');
 const complete=disagrees?[scheduledRequirementId]:universe,disagreement=disagrees?[requirementId]:[];
 assert(stability.requirementsWithCompleteAgreement===complete.length&&stability.requirementsWithDisagreement===disagreement.length&&sameIds(stability.completeAgreementRequirementIds,complete)&&sameIds(stability.disagreementRequirementIds,disagreement),'CLOSED_STABILITY_UNIVERSE_ORACLE: exact complete-agreement and disagreement populations required.');
}
const comparisonMaterialityVarianceContract={dimensions:['output-result'],allowedVariance:'Whitespace-only presentation differences which cannot change proposition truth.'};

function comparisonPhysicalManifest(){
 const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split(String.fromCharCode(0)).filter(Boolean);
 const buffer=Buffer.alloc(1024*1024);
 return Object.fromEntries(files.map(name=>{
  const digest=createHash('sha256');let bytes=0;const descriptor=fs.openSync(name,'r');
  try{
   for(;;){const count=fs.readSync(descriptor,buffer,0,buffer.length,null);if(count===0)break;digest.update(buffer.subarray(0,count));bytes+=count;}
  }finally{fs.closeSync(descriptor);}
  return [name,{bytes,sha256:digest.digest('hex'),executable:Boolean(fs.statSync(name).mode&0o111)}];
 }));
}
function comparisonSourceIdentity(){return {commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),tree:execFileSync('git',['rev-parse','HEAD^{tree}'],{encoding:'utf8'}).trim()};}
function readComparisonInvocationSetup(descriptor){
 const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&JSON.stringify(Object.keys(value).sort())===JSON.stringify([...keys].sort()),digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
 assert(exactKeys(descriptor,['schema','invocationId','path','bytes','sha256','sourceIdentity','physicalManifestSha256'])&&descriptor.schema==='closed-loop-comparison-invocation-setup/1'&&uuid(descriptor.invocationId)&&Number.isSafeInteger(descriptor.bytes)&&descriptor.bytes>0&&digest(descriptor.sha256)&&digest(descriptor.physicalManifestSha256),'COMPARISON_SHARED_SETUP_DESCRIPTOR_ORACLE');
 assert(exactKeys(descriptor.sourceIdentity,['commit','tree'])&&Object.values(descriptor.sourceIdentity).every(value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value)),'COMPARISON_SHARED_SETUP_IDENTITY_ORACLE');
 assert(typeof descriptor.path==='string'&&path.isAbsolute(descriptor.path)&&path.resolve(descriptor.path)===descriptor.path&&path.basename(descriptor.path)==='invocation-setup.json'&&path.basename(path.dirname(descriptor.path)).startsWith('closed-loop-comparison-'),'COMPARISON_SHARED_SETUP_PATH_ORACLE');
 const file=fs.lstatSync(descriptor.path),folder=fs.lstatSync(path.dirname(descriptor.path));
 assert(file.isFile()&&!file.isSymbolicLink()&&folder.isDirectory()&&!folder.isSymbolicLink()&&(file.mode&0o777)===0o600&&(folder.mode&0o777)===0o700,'COMPARISON_SHARED_SETUP_MODE_ORACLE');
 const bytes=fs.readFileSync(descriptor.path);assert(bytes.length===descriptor.bytes&&comparisonDigest(bytes)===descriptor.sha256,'COMPARISON_SHARED_SETUP_BYTES_ORACLE');
 const payload=JSON.parse(bytes);
 assert(exactKeys(payload,['schema','invocationId','sourceIdentity','physicalSourceManifest','scope','setups'])&&payload.schema===descriptor.schema&&uuid(payload.invocationId)&&payload.invocationId===descriptor.invocationId&&JSON.stringify(payload.sourceIdentity)===JSON.stringify(descriptor.sourceIdentity)&&JSON.stringify(payload.sourceIdentity)===JSON.stringify(comparisonSourceIdentity()),'COMPARISON_SHARED_SETUP_IDENTITY_ORACLE');
 assert(comparisonDigest(JSON.stringify(payload.physicalSourceManifest))===descriptor.physicalManifestSha256&&JSON.stringify(payload.physicalSourceManifest)===JSON.stringify(comparisonPhysicalManifest()),'COMPARISON_SHARED_SETUP_SOURCE_ORACLE');
 assert(exactKeys(payload.setups,['base','additional','materiality','scheduled'])&&payload.setups.base&&payload.setups.additional&&payload.setups.materiality&&exactKeys(payload.setups.scheduled,['13','17','18','19','25']),'COMPARISON_SHARED_SETUP_POPULATION_ORACLE');
 return payload;
}

const sharedSetupDescriptor=process.env.CLOSED_LOOP_COMPARISON_SETUP?JSON.parse(process.env.CLOSED_LOOP_COMPARISON_SETUP):null;
let comparisonVarianceBase,comparisonVarianceAdditionalBase,comparisonVarianceMaterialityBase,comparisonVarianceScheduledBases;
if(sharedSetupDescriptor){
 assert(Boolean(explicitOwner),'COMPARISON_SHARED_SETUP_OWNER_ORACLE');
 const payload=readComparisonInvocationSetup(sharedSetupDescriptor);
 ({base:comparisonVarianceBase,additional:comparisonVarianceAdditionalBase,materiality:comparisonVarianceMaterialityBase,scheduled:comparisonVarianceScheduledBases}=payload.setups);
}else{
comparisonVarianceBase=await prepareComparisonVariancePrerequisite({sourceOverrides:comparisonRuntimeSources}),comparisonVarianceAdditionalBase=await prepareComparisonVariancePrerequisite({sourceOverrides:comparisonRuntimeSources,additionalTest:true}),comparisonVarianceMaterialityBase=await prepareComparisonVariancePrerequisite({sourceOverrides:comparisonRuntimeSources,varianceContract:comparisonMaterialityVarianceContract}),comparisonVarianceScheduledBases={};
for(const requiredByStage of [13,17,18,19,25])comparisonVarianceScheduledBases[requiredByStage]=await prepareComparisonVariancePrerequisite({sourceOverrides:comparisonRuntimeSources,scheduledRequirement:requiredByStage===25?{VERIFICATION_PHASE:'FINAL_REPRESENTATION',EARLIEST_EXECUTABLE_STAGE:25,REQUIRED_BY_STAGE:25,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false}:{VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:requiredByStage,REQUIRED_BY_STAGE:requiredByStage,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false}});

}
function createComparisonInvocationSetup(){
 const strip=({engine,hash,schema,runtime,...value})=>value,invocationId=randomUUID(),schema='closed-loop-comparison-invocation-setup/1';
 const payload={schema,invocationId,sourceIdentity:comparisonSourceIdentity(),physicalSourceManifest:comparisonPhysicalManifest(),scope:'Fresh baseline prerequisite state only; selected mutated owners execute their actual assertions; no mutated prerequisite admission or cold lifecycle claim.',setups:{base:strip(comparisonVarianceBase),additional:strip(comparisonVarianceAdditionalBase),materiality:strip(comparisonVarianceMaterialityBase),scheduled:Object.fromEntries(Object.entries(comparisonVarianceScheduledBases).map(([stage,value])=>[stage,strip(value)]))}};
 const bytes=Buffer.from(JSON.stringify(payload)),folder=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-comparison-')),file=path.join(folder,'invocation-setup.json');try{fs.writeFileSync(file,bytes,{mode:0o600});}catch(error){fs.rmSync(folder,{recursive:true,force:true});throw error;}
 return {schema,invocationId,path:file,bytes:bytes.length,sha256:comparisonDigest(bytes),sourceIdentity:payload.sourceIdentity,physicalManifestSha256:comparisonDigest(JSON.stringify(payload.physicalSourceManifest))};
}
function fixture({iterationStage=10,additionalTest=false,scheduledRequirement=null,varianceContract=null,missingVarianceContractBeforeFreeze=false}={}){
 const source=scheduledRequirement?comparisonVarianceScheduledBases[scheduledRequirement.REQUIRED_BY_STAGE]:additionalTest?comparisonVarianceAdditionalBase:varianceContract!==null?comparisonVarianceMaterialityBase:comparisonVarianceBase;assert(source,'COMPARISON_VARIANCE_SCHEDULED_BASE_ORACLE');const p=engine.clone(source.p),freezeStage=iterationStage===19?17:iterationStage,runStage=iterationStage===10?11:iterationStage,verificationStage=iterationStage===10?12:iterationStage,comparisonStage=iterationStage===10?13:iterationStage,requirementId=source.requirementId,mainTestId=source.testId,additionalTestId=source.additionalTestId,test=engine.recordsForCurrentScope(p,'tests').find(row=>engine.recordId(row,'tests')===mainTestId),req=engine.recordsForCurrentScope(p,'requirements').find(row=>engine.recordId(row,'requirements')===requirementId),prop=engine.recordsForCurrentScope(p,'propositions').find(row=>engine.recordId(row,'propositions')===source.propositionId);
 assert(test&&req&&prop&&engine.expectedVarianceContractState(p,test).complete,'COMPARISON_VARIANCE_FIXTURE_CURRENT_ORACLE');
 const scheduledTestId=source.scheduledTestId||null,scheduledRequirementId=source.scheduledRequirementId||null;
 if(varianceContract!==null)assert(hash.stableStringify(engine.recordValue(test,'EXPECTED_VARIANCE_CONTRACT'))===hash.stableStringify(varianceContract),'COMPARISON_VARIANCE_MATERIALITY_CONTRACT_ORACLE');
 // This labelled negative corrupts only a copy of genuinely admitted setup.
 // Valid materiality-contract selection above retains its exact-value guard.
 if(missingVarianceContractBeforeFreeze){test.fields.EXPECTED_VARIANCE_CONTRACT=test.EXPECTED_VARIANCE_CONTRACT={};engine.refreshRecordHashes(test,'tests');}
 engine.registerArtifactBytes(p,{stage:10,artifactId:artifactFixtureId(engine,p,'ARTIFACT-STAGE17-CANDIDATE'),filename:'candidate.bin',mediaType:'application/octet-stream',byteSize:1,sha256:sha});const decision=engine.recordRegisteredHumanDecision(p,{stage:freezeStage,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:hash.sha256Value([artifactFixtureId(engine,p,'ARTIFACT-STAGE17-CANDIDATE')]),value:[artifactFixtureId(engine,p,'ARTIFACT-STAGE17-CANDIDATE')],operatorLabel:'STAGE17_VERIFIER'});const frozen=engine.freezeCandidate(p,{stage:freezeStage,artifactIds:[artifactFixtureId(engine,p,'ARTIFACT-STAGE17-CANDIDATE')],selectionDecisionId:engine.recordId(decision,'humanDecisions'),operatorLabel:'STAGE17_VERIFIER'});let selectedIteration=frozen.iteration;const candidateId=engine.recordId(frozen.candidate,'candidateFreezes');if(iterationStage===19){p.stages[18].status='COMPLETE';selectedIteration=engine.beginUnchangedConfirmationIteration(p,{candidateId,operatorLabel:'CONTROLLED_COMPARISON_FIXTURE'});}const iterationId=engine.recordId(selectedIteration,'iterations'),scope={...engine.scopeForIteration(p,iterationId),requirementsVersion:p.job.CURRENT_REQUIREMENTS_VERSION,testSuiteVersion:p.job.CURRENT_TEST_SUITE_VERSION,instructionVersion:p.job.CURRENT_INSTRUCTION_VERSION};
 const slots=engine.reserveRunBatch(p,{stage:runStage,iterationId,candidateId,count:10});
 for(let i=0;i<slots.length;i++){
  const run=engine.records(p,'runs').find(item=>engine.recordId(item,'runs')===slots[i].runId),generator=engine.records(p,'freshContexts').find(item=>engine.recordId(item,'freshContexts')===slots[i].contextId);generator.fields.EXTERNAL_CONTEXT_IDENTIFIER=generator.EXTERNAL_CONTEXT_IDENTIFIER=`generator-stage17-${i+1}`;generator.fields.CONTAMINATION_STATUS=generator.CONTAMINATION_STATUS='NONE';generator.fields.AUTHORIZED_PROJECT_INPUTS=generator.AUTHORIZED_PROJECT_INPUTS=['candidate'];run.fields.CONTAMINATION_CHECK=run.CONTAMINATION_CHECK='NONE';run.fields.EXECUTION_STATUS=run.EXECUTION_STATUS='COMPLETED';run.status='COMPLETED';
  const verifier=record('freshContexts',verificationStage,{EXTERNAL_CONTEXT_IDENTIFIER:`verifier-stage17-${i+1}`,ROLE:'Independent run verifier',ITERATION_ID:iterationId,RUN_ID:slots[i].runId,AUTHORIZED_PROJECT_INPUTS:['target run','target requirement','target test'],CONTAMINATION_STATUS:'NONE'},`CONTEXT-STAGE17-VERIFY-${i+1}`,{...scope,runId:slots[i].runId,contextId:`CONTEXT-STAGE17-VERIFY-${i+1}`});p.projectData.freshContexts.push(verifier);
  const observation=record('evidenceRecords',verificationStage,{KIND:'REVIEW_NOTE',AUTHORITY_TYPE:'INDEPENDENT_REVIEWER',DESCRIPTION:'Independent verification observation',CONTENT:`Run ${i+1} satisfies the proposition.`,STATUS:'PRESERVED'},`EVIDENCE-STAGE17-${i+1}`,scope);p.projectData.evidenceRecords.push(observation);
  const verification=record('verification',verificationStage,{REQ_ID:requirementId,RUN_ID:slots[i].runId,TEST_ID:mainTestId,VERIFIER_CONTEXT_ID:verifier.id,OBSERVED_RESULT:'SATISFIED',EXPECTED_RESULT:'SATISFIED',DETERMINATION:'SATISFIED'},`VERIFY-STAGE17-${i+1}`,{...scope,runId:slots[i].runId});verification.evidenceRefs=[observation.id];p.projectData.verification.push(verification);
 }
 const comparison=record('comparisons',comparisonStage,{REQ_ID:requirementId,RUN_DETERMINATIONS:'All ten current runs SATISFIED under the frozen expected-variance contract.',INTERPRETATION_VARIANCE:'NONE',OUTPUT_VARIANCE:'NONE',AUTHORIZED_VARIANCE:'TRUE',INCONCLUSIVE_TESTS:'NONE',REPEATED_FAILURE_PATTERNS:'NONE',UNIQUE_FAILURES:'NONE',CORRECTNESS_AFFECTING_VARIANCE:'FALSE',DEFECT_IDS:'NONE',EVIDENCE:'All ten current verification records and their preserved evidence were compared; no run or evidence was discarded.'},'COMPARISON-STAGE17',{...scope});p.projectData.comparisons.push(comparison);p.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE17-COMPARE',stage:comparisonStage,status:'COMMITTED',responseType:'DATA_PROPOSAL',scope:{...scope}});
 for(let stage=7;stage<=12;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
 return {p,iterationId,comparisonStage,comparison:p.projectData.comparisons.find(r=>r.id===comparison.id),test,testId:mainTestId,additionalTestId,scheduledTestId,scheduledRequirementId,requirementId,variancePrerequisite:source.prerequisite};
}

if(process.argv.includes('--variance-prerequisite-only')){
 const cases=[fixture(),fixture({iterationStage:17,scheduledRequirement:{VERIFICATION_PHASE:'FINAL_REPRESENTATION',EARLIEST_EXECUTABLE_STAGE:25,REQUIRED_BY_STAGE:25,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false}}),fixture({iterationStage:19,additionalTest:true})].map((value,index)=>{const ids=[value.testId,value.additionalTestId,value.scheduledTestId].filter(Boolean),states=ids.map(id=>engine.expectedVarianceContractState(value.p,engine.recordsForCurrentScope(value.p,'tests').find(row=>engine.recordId(row,'tests')===id)));assert(states.every(state=>state.complete),'COMPARISON_VARIANCE_CONTROL_CURRENT_ORACLE:'+index);assert(value.variancePrerequisite.actualPreparation&&value.variancePrerequisite.actualReservation&&value.variancePrerequisite.actualAcceptance,'COMPARISON_VARIANCE_CONTROL_ROUTE_ORACLE:'+index);return {caseId:['initial','corrected-scheduled','confirmation-additional'][index],iterationStage:[10,17,19][index],testCount:ids.length,frozenCarrierCount:value.variancePrerequisite.carrierIds.length,actualPreparation:true,actualReservation:true,actualAcceptance:true,actualExternalActor:false,passed:true};});
 console.log(JSON.stringify({comparisonVariancePrerequisite:true,synthetic:true,actualBrowser:false,actualExternalActor:false,fullComparisonExecuted:false,cases}));process.exit(0);
}

if(!explicitOwner){
const tenRunPopulationFixture=await prepareTenRunPopulationFixture();
const tenRunPopulation=verifyTenRunPopulation({fixture:()=>tenRunPopulationFixture,engine:tenRunPopulationFixture.engine,hash:tenRunPopulationFixture.hash});
console.log(JSON.stringify({tenRunPopulation}));
if(process.argv.includes('--ten-run-population-only'))process.exit(0);

}
// These controls exercise the real calculation/command owners using the
// existing declared canonical comparison fixture. They do not claim that its
// missing raw-run receipts or prior stage lineage were established by actors.
function scheduledIterationControls(){
 const observations=[],owners=globalThis.__comparisonFixtureOwners;
 const future={VERIFICATION_PHASE:'FINAL_REPRESENTATION',EARLIEST_EXECUTABLE_STAGE:25,REQUIRED_BY_STAGE:25,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false};
 const perRun=stage=>({VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:stage,REQUIRED_BY_STAGE:stage,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false});
 const markComparison=f=>{f.p.projectData.acceptedChanges.find(row=>row.changeId==='CHANGE-STAGE17-COMPARE').operation='COMPARE';return f;};
 const completeScheduledCells=f=>{
  for(const original of [...f.p.projectData.verification]){const fields={...original.fields,REQ_ID:f.scheduledRequirementId,TEST_ID:f.scheduledTestId},copy=record('verification',original.stage,fields,original.id+'-SCHEDULED',original.scope);copy.evidenceRefs=[...original.evidenceRefs];f.p.projectData.verification.push(copy);}
  f.p.projectData.comparisons.push(record('comparisons',f.comparisonStage,{...f.comparison.fields,REQ_ID:f.scheduledRequirementId},'COMPARISON-SCHEDULED',f.comparison.scope));
 };
 {
  const f=fixture({scheduledRequirement:future}),before=hash.sha256Value(f.p.projectData.tests.find(row=>row.id===f.scheduledTestId)),gate=engine.gate(13,f.p);
  assert(gate.complete&&gate.reasons.length===0,'STAGE13_FUTURE_GATE_ORACLE: a future-only requirement added an early comparison gate blocker.');
  f.p.projectData.verification.pop();assert(!engine.gate(13,f.p).complete,'STAGE13_DUE_MISSING_GATE_ORACLE: removing a due verification did not block the comparison gate.');
  assert(hash.sha256Value(f.p.projectData.tests.find(row=>row.id===f.scheduledTestId))===before,'STAGE13_FUTURE_PRESERVATION_ORACLE');
  observations.push({caseId:'FUTURE-REPRESENTATION-13',stage:13,futureRequirementRetained:true,noExtraEarlyBlocker:true,missingDueVerificationBlocked:true,priorStageFlagsAreFixtureSetup:true});
 }
 for(const stage of [17,19]){
  const base=markComparison(fixture({iterationStage:stage})),f=markComparison(fixture({iterationStage:stage,scheduledRequirement:future})),test=f.p.projectData.tests.find(row=>row.id===f.scheduledTestId),before=hash.sha256Value(test),model=engine.evaluateCrossRunComparison(f.p,f.iterationId),mode=stage===17?'CORRECTED':'UNCHANGED_CONFIRMATION';
  assert(model.complete&&model.clean&&model.requiredTupleCount===10&&JSON.stringify(model.dueRequirementIds)===JSON.stringify([f.requirementId]),'ITERATION_FUTURE_COMPARISON_ORACLE');
  const operations=[...owners.acceptedOperationSet(f.p,stage,{iterationId:f.iterationId})];
  if(stage===17)assert(operations.includes('ROOT_CAUSE'),'ITERATION_FUTURE_NO_DEFECT_CONTINUATION_ORACLE');
  if(stage===17){
   f.p.projectData.regressions.push(record('regressions',15,{...recordProposal(schema,'regressions').fields,...future,ACTIVE_RETIRED_STATE:'ACTIVE'},'REG-FUTURE-CONVERGENCE',engine.currentScope(f.p)));
   const derived=engine.deriveStageData(f.p,18);assert(derived.TOTAL_STILL_APPLICABLE_REGRESSION_TESTS===0&&derived.SUCCESSFUL_REGRESSION_TESTS===0&&derived.MANDATORY_REQUIREMENTS_WITH_AFFIRMATIVE_APPLICABLE_VERIFICATION===1,'CONVERGENCE_FUTURE_COUNTS_ORACLE: future registrations were counted as verified successes.');
  }
  const baseline=engine.evaluateIteration(base.p,base.iterationId,mode),evaluation=engine.evaluateIteration(f.p,f.iterationId,mode);
  assert(JSON.stringify(evaluation.reasons)===JSON.stringify(baseline.reasons),'ITERATION_FUTURE_GATE_ORACLE: a future-only requirement added an early iteration blocker.');
  // Both genuine admitted prerequisites include the separately scheduled requirement.
  // Their differential equality alone cannot detect a blocker shared by both copies.
  // Pin only this fixture's real missing actor receipts/operations/correction lineage;
  // no future-only requirement may introduce a sixth (or fourth) reason.
  const expectedFixtureReasons=value=>[
   'Every current run requires exactly one accepted run-bound raw response and receipt: '+value.runs.join(', ')+'.',
   'Required stage operations are missing: '+(stage===17?'EXECUTE_RUN, VERIFY, REGRESSION, CORRECT.':'EXECUTE_RUN, VERIFY, REGRESSION_VERIFY.'),
   ...(stage===17?['The corrected iteration must bind one distinct current prior Stage 10/17 iteration or the declared failed Stage 19 confirmation.','The corrected iteration is not bound to a current responsible correction changeset from Stage 16/17.']:[]),
   'Every current run must retain the exact accepted proposal, original response bytes, output receipt, and matching canonical submitted fields: '+value.runs.join(', ')+'.'
  ];
  assert(JSON.stringify(baseline.reasons)===JSON.stringify(expectedFixtureReasons(baseline))&&JSON.stringify(evaluation.reasons)===JSON.stringify(expectedFixtureReasons(evaluation)),'ITERATION_FUTURE_GATE_ORACLE: only the explicitly declared canonical fixture limitations may block this iteration.');

  assert(evaluation.complete===false&&evaluation.reasons.some(reason=>reason.includes('accepted run-bound raw response')),'ITERATION_FIXTURE_LIMIT_ORACLE: canonical setup must not masquerade as an accepted actor journey.');
  if(stage===19){
   const baselineDetermination=owners.confirmationDetermination(base.p,{CONFIRMATION_ITERATION_ID:base.iterationId}),determination=owners.confirmationDetermination(f.p,{CONFIRMATION_ITERATION_ID:f.iterationId});
   assert(JSON.stringify(determination.reasons)===JSON.stringify(baselineDetermination.reasons),'CONFIRMATION_FUTURE_GATE_ORACLE');
   const expectedConfirmationReasons=value=>[...expectedFixtureReasons(value),'Stage 19 requires a current independently bound requirement-discovery challenge.'];
   assert(baselineDetermination.determination==='UNDETERMINED'&&determination.determination==='UNDETERMINED'&&JSON.stringify(baselineDetermination.reasons)===JSON.stringify(expectedConfirmationReasons(baseline))&&JSON.stringify(determination.reasons)===JSON.stringify(expectedConfirmationReasons(evaluation)),'CONFIRMATION_FUTURE_GATE_ORACLE: only the declared fixture and missing independent challenge may block confirmation.');

   const reg=record('regressions',15,{...recordProposal(schema,'regressions').fields,...future,ACTIVE_RETIRED_STATE:'ACTIVE'},'REG-SCHEDULED',engine.currentScope(f.p));f.p.projectData.regressions.push(reg);
   const regBefore=hash.sha256Value(reg),selection=engine.regressionExecutionSelection(f.p,19,{iterationId:f.iterationId,perRunOnly:true});
   assert(selection.tests.length===0&&selection.future.some(row=>row.id===reg.id),'CONFIRMATION_SCHEDULED_FIXTURE_ORACLE');
   const confirmation=engine.recordUnchangedConfirmation(f.p);
   assert(confirmation.COMPARISON_RESULTS==='SATISFIED'&&confirmation.REGRESSION_RESULTS==='SATISFIED'&&confirmation.NEW_FAILURE_CASES==='NONE','CONFIRMATION_FUTURE_SUMMARY_ORACLE');
   assert(confirmation.DETERMINATION==='UNDETERMINED','CONFIRMATION_FIXTURE_LIMIT_ORACLE: summaries do not supply missing execution authority.');
   assert(hash.sha256Value(f.p.projectData.regressions.find(row=>row.id===reg.id))===regBefore,'CONFIRMATION_FUTURE_PRESERVATION_ORACLE');
  }
  assert(hash.sha256Value(f.p.projectData.tests.find(row=>row.id===test.id))===before,'ITERATION_FUTURE_PRESERVATION_ORACLE');
  const deadline=engine.testDueState(f.p,test,25);assert(deadline.blocking&&!deadline.dueNow,'ITERATION_FUTURE_DEADLINE_ORACLE: absent final representation target became satisfied.');
  observations.push({caseId:'FUTURE-REPRESENTATION-'+stage,stage,requiredTuples:10,futureRequirementRetained:true,noExtraEarlyBlocker:true,noFullIterationCompletionClaim:true,missingTargetBlocksAt25:true});
 }
 for(const stage of [17,19]){
  const f=markComparison(fixture({iterationStage:stage,scheduledRequirement:perRun(stage)})),model=engine.evaluateCrossRunComparison(f.p,f.iterationId),matrix=engine.verificationMatrix(f.p,f.iterationId);
  assert(matrix.evaluationStage===stage&&matrix.expected.length===20&&matrix.missing.length===10&&!model.complete&&!model.clean,'ITERATION_DUE_STAGE_MATRIX_ORACLE: newly due ten-cell requirement was omitted.');
  assert(model.reasons.some(reason=>reason.includes(f.scheduledRequirementId)),'ITERATION_DUE_STAGE_MISSING_ORACLE');
  completeScheduledCells(f);const complete=engine.evaluateCrossRunComparison(f.p,f.iterationId);
  assert(complete.complete&&complete.clean&&complete.requiredTupleCount===20,'ITERATION_DUE_STAGE_CONFORMING_ORACLE');
  const current=f.p.projectData.comparisons.find(row=>row.id==='COMPARISON-SCHEDULED');current.fields.AUTHORIZED_VARIANCE=current.AUTHORIZED_VARIANCE='UNKNOWN';engine.refreshRecordHashes(current,'comparisons');
  assert(!engine.evaluateCrossRunComparison(f.p,f.iterationId).complete,'ITERATION_DUE_STAGE_UNKNOWN_ORACLE');
  observations.push({caseId:'NEWLY-DUE-PER-RUN-'+stage,stage,expectedTuples:20,missingTuplesRejected:10,conformingComparisonAccepted:true,unknownComparisonBlocked:true});
 }
 // Retained deadline13/18 declarations cannot disappear from their actual
 // comparison/convergence frontier. Stage6 route admissibility is separate.
 for(const [iterationStage,frontier]of [[10,13],[17,18]]){
  const f=fixture({iterationStage,scheduledRequirement:perRun(frontier)}),earlier=engine.verificationMatrix(f.p,f.iterationId),due=engine.verificationMatrix(f.p,f.iterationId,{stage:frontier}),comparison=engine.evaluateCrossRunComparison(f.p,f.iterationId,{stage:frontier});
  assert(earlier.expected.length===10&&due.expected.length===20&&due.missing.length===10&&!comparison.complete,'ITERATION_RELEVANT_FRONTIER_ORACLE');
  f.p.activeStage=30;assert(JSON.stringify(engine.verificationMatrix(f.p,f.iterationId).expected)===JSON.stringify(earlier.expected),'ITERATION_SELECTED_SCOPE_ORACLE: opening a later stage changed an earlier matrix.');
  if(frontier===18)assert(engine.convergenceMetrics(f.p).comparisonComplete===false&&engine.convergenceMetrics(f.p).verificationCoverage===0.5,'ITERATION_CONVERGENCE_FRONTIER_ORACLE');
  observations.push({caseId:'RETAINED-PER-RUN-FRONTIER-'+frontier,iterationStage,frontier,earlierRequiredTuples:10,currentRequiredTuples:20,laterUiStageDoesNotChangeEarlierMatrix:true,missingDueWorkBlocked:true,newDefinitionAdmissionNotClaimed:true});
 }
 for(const owner of ['17',null,0,28]){
  const f=fixture({iterationStage:17}),iteration=f.p.projectData.iterations.find(row=>row.id===f.iterationId);iteration.stage=owner;
  const matrix=engine.verificationMatrix(f.p,f.iterationId);assert(matrix.evaluationStage===null&&matrix.timingBlockers.some(row=>row.valid===false)&&!engine.evaluateCrossRunComparison(f.p,f.iterationId).complete,'ITERATION_UNKNOWN_OWNER_ORACLE');
 }
 return {scheduledIterationControls:'PASS',boundary:'actual shared matrix/comparison/gate/iteration/confirmation owners with declared canonical fixtures; no actor lifecycle, browser or durable-store claim',observations,unknownIterationOwnerControls:4,futureRegistrationsNotCountedAsSuccessful:true,sourceHashes:{...comparisonSourceHashes}};
}
const scheduledIterationReport=(!explicitOwner||explicitOwner==='scheduled')&&(!injectedComparisonFault||injectedComparisonFault.scheduled)?scheduledIterationControls():null;
if(scheduledIterationReport)console.log(JSON.stringify(scheduledIterationReport));
if(process.argv.includes('--scheduled-iteration-controls')||injectedComparisonFault?.scheduled||explicitOwner==='scheduled')process.exit(0);

const {verifyComparisonMateriality}=await import('./test-comparison-materiality.mjs');
const comparisonMateriality=(!explicitOwner||explicitOwner.startsWith('materiality'))&&(!selectedComparisonFault||injectedComparisonFault.materiality)?verifyComparisonMateriality({fixture,engine,prompts:globalThis.closedLoopPromptEngine,ingestion:globalThis.closedLoopResponseIngestion,schema,hash,recordProposal,evidence,appSource:comparisonModuleSource('app-core.js'),stageSelection:explicitOwner==='materiality13'?13:explicitOwner==='materiality17'?17:null}):null;
if(comparisonMateriality)console.log(JSON.stringify(comparisonMateriality));
if(explicitOwner?.startsWith('materiality'))process.exit(0);
if((!explicitOwner||explicitOwner==='artifacts')&&(!selectedComparisonFault||injectedComparisonFault?.artifacts)){const {verifyComparisonArtifactInputs}=await import('./test-comparison-artifact-inputs.mjs');console.log(JSON.stringify(verifyComparisonArtifactInputs({fixture,engine,prompts:globalThis.closedLoopPromptEngine,record,hash})));}
if(process.argv.includes('--materiality-only')||explicitOwner==='artifacts')process.exit(0);
if(!explicitOwner||explicitOwner==='core-model'){
const base=fixture();let model=engine.evaluateCrossRunComparison(base.p);assert(model.reasons.length===0,`Positive Stage 13 model failed: ${model.reasons.join(' | ')}`);assert(model.runIds.length===10&&model.requiredTupleCount===10,'Stage 13 did not derive exactly ten required run tuples.');assert(model.facts[base.requirementId].ALL_TEN_SATISFIED===true&&model.facts[base.requirementId].SATISFIED_COUNT===10,'Application did not derive all-ten satisfaction.');assert(model.facts[base.requirementId].EXPECTED_VARIANCE_CONTRACT_SHA256.length===1,'Frozen expected-variance contract hash was not bound to the comparison model.');let gate=engine.gate(13,base.p);assert(gate.complete,`Positive Stage 13 gate failed: ${gate.reasons.join(' | ')}`);const storedBefore=hash.sha256Value(base.comparison);engine.evaluateCrossRunComparison(base.p);assert(hash.sha256Value(base.comparison)===storedBefore,'Comparison evaluation rewrote an accepted record.');let derived=engine.deriveStageData(base.p,13);assert(derived.REQUIREMENTS_SATISFIED_BY_ALL_TEN.length===1&&derived.PROHIBITED_OUTPUT_VARIANCES.length===0&&derived.REQUIRED_VERIFICATION_TUPLE_COUNT===10,'Stage 13 derived data does not represent the proven ten-run comparison.');const baseStability=engine.executionStability(base.p,base.iterationId),baseReqStability=baseStability.requirementStability[base.requirementId],baseTestStability=baseStability.testStability[base.testId];assert(baseStability.runCount===10,'Shared stability evaluator did not use exactly ten current runs.');assert(baseReqStability.satisfied===10&&baseReqStability.violated===0&&baseReqStability.undetermined===0&&baseReqStability.agreementRate===1,'Ten identical requirement determinations did not produce exact 1.0 agreement.');assert(baseTestStability.satisfied===10&&baseTestStability.violated===0&&baseTestStability.undetermined===0&&baseTestStability.agreementRate===1,'Ten identical test determinations did not produce exact 1.0 agreement.');assertClosedStabilityUniverse(baseStability,base);

// The defect aggregates are application calculations over an explicit
// population, not values copied from the authored comparison prose.
const stabilityAggregateObservations=[],stabilityAggregateRunIds=[];
{
 const {p,iterationId,requirementId}=fixture(),runs=engine.recordsForIteration(p,'runs',iterationId).map(row=>engine.recordId(row,'runs'));
 stabilityAggregateRunIds.push(...runs);
 assert(runs.length===10,'STABILITY_DEFECT_FIXTURE_ORACLE');
 const empty=engine.executionStability(p,iterationId);assert(empty.totalDistinctDefects===0&&empty.repeatedDefectCount===0&&empty.repeatedFailureGroupCount===0&&empty.uniqueDefectCount===0&&Object.keys(empty.newDefectsByRun).length===10&&Object.values(empty.newDefectsByRun).every(value=>value===0),'STABILITY_EMPTY_DEFECT_AGGREGATE_ORACLE');
 const scope=engine.scopeForIteration(p,iterationId),add=(id,runId,failure,expectation,other={})=>{const row=record('defects',13,{REQ_ID:requirementId,RUN_ID:runId,OBSERVED_FAILURE:failure,EXPECTED_CONDITION:expectation,SEVERITY:'MAJOR',STATUS:'CONFIRMED'},id,other.scope||scope);if(other.active===false)row.active=false;p.projectData.defects.push(row);return row;};
 add('DEFECT-REPEAT-A',runs[0],'Missing required terminal LF','Nine exact bytes');
 const singleton=engine.executionStability(p,iterationId);assert(singleton.totalDistinctDefects===1&&singleton.repeatedDefectCount===0&&singleton.repeatedFailureGroupCount===0&&singleton.uniqueDefectCount===1&&singleton.newDefectsByRun[runs[0]]===1,'STABILITY_SINGLETON_DEFECT_AGGREGATE_ORACLE');
 add('DEFECT-REPEAT-B',runs[1],'Missing required terminal LF','Nine exact bytes');
 add('DEFECT-UNIQUE-A',runs[0],'Wrong first character','Required first character');
 add('DEFECT-UNIQUE-B',runs[2],'Extra forbidden field','Closed output fields');
 add('DEFECT-HISTORICAL',runs[0],'Historical different failure','Historical expectation',{scope:{...scope,iterationId:'UNRELATED-HISTORICAL-ITERATION'}});
 add('DEFECT-INACTIVE',runs[0],'Inactive different failure','Inactive expectation',{active:false});
 const actual=engine.executionStability(p,iterationId),derived=engine.deriveStageData(p,13),expected={totalDistinctDefects:3,repeatedDefectCount:2,repeatedFailureGroupCount:1,uniqueDefectCount:2,newDefectsByRun:Object.fromEntries(runs.map((id,index)=>[id,index===0?2:index===2?1:0])),derivedRepeatedFailureGroups:1,derivedUniqueFailures:2};
 const observed={totalDistinctDefects:actual.totalDistinctDefects,repeatedDefectCount:actual.repeatedDefectCount,repeatedFailureGroupCount:actual.repeatedFailureGroupCount,uniqueDefectCount:actual.uniqueDefectCount,newDefectsByRun:actual.newDefectsByRun,derivedRepeatedFailureGroups:derived.REPEATED_FAILURE_GROUPS,derivedUniqueFailures:derived.UNIQUE_FAILURES};
 assert(hash.stableStringify(observed)===hash.stableStringify(expected),'STABILITY_DEFECT_AGGREGATE_ORACLE: '+JSON.stringify({expected,observed}));
 assert(derived.STABILITY_SUMMARY.totalDistinctDefects===3&&derived.STABILITY_SUMMARY.repeatedDefectCount===2&&!Object.hasOwn(derived.STABILITY_SUMMARY,'repeatedFailureGroupCount')&&derived.STABILITY_SUMMARY.uniqueDefectCount===2,'STABILITY_DERIVED_DEFECT_SUMMARY_ORACLE');
 p.projectData.defects.reverse();assert(hash.stableStringify(engine.executionStability(p,iterationId).newDefectsByRun)===hash.stableStringify(expected.newDefectsByRun),'STABILITY_DISCOVERY_ORDER_ORACLE');
 stabilityAggregateObservations.push({checkId:'stage13.application-defect-stability-aggregates',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:3509'],boundary:'Actual executionStability and deriveStageData from independently declared current defect population',expected,observed,passed:true,scopeLimit:'Current canonical defect population deliberately seeded; initial application freeze/reservation and shared computation are real; no external actor, prior-stage lifecycle or defect semantic confirmation claimed.'});
 p.projectData.defects=[];for(const [index,runId] of runs.entries())add('DEFECT-TEN-'+index,runId,'Repeated failure','Same expected condition');
 add('DEFECT-WRONG-RUN','RUN-OTHER','Other population failure','Other expectation');p.projectData.defects.reverse();
 const repeated=engine.executionStability(p,iterationId);assert(repeated.totalDistinctDefects===1&&repeated.repeatedDefectCount===10&&runs.every((id,index)=>repeated.newDefectsByRun[id]===(index===0?1:0)),'STABILITY_TEN_RUN_NOVELTY_ORACLE');
 add('DEFECT-NO-RUN','','Unattributed failure','Unattributed expectation');const unattributed=engine.executionStability(p,iterationId);assert(unattributed.totalDistinctDefects===2&&!Object.hasOwn(unattributed.newDefectsByRun,'UNASSIGNED')&&Object.values(unattributed.newDefectsByRun).reduce((a,b)=>a+b,0)===1,'STABILITY_UNATTRIBUTED_NOVELTY_ORACLE');
}
if(process.argv.includes('--stability-aggregate-control')){console.log(JSON.stringify({stage13StabilityAggregates:'PASS',verificationObservations:stabilityAggregateObservations,stabilityAggregateRunIds}));process.exit(0);}

{const {p}=fixture();p.projectData.verification.pop();const m=engine.evaluateCrossRunComparison(p);assert(m.reasons.some(reason=>reason.includes('found 0')),'Missing required run verification was not rejected.');}
{const {p}=fixture();const duplicate=JSON.parse(JSON.stringify(p.projectData.verification[0]));duplicate.id='VERIFY-STAGE17-DUPLICATE';duplicate.fields.VERIFICATION_ID=duplicate.VERIFICATION_ID='VERIFY-STAGE17-DUPLICATE';p.projectData.verification.push(duplicate);const m=engine.evaluateCrossRunComparison(p);assert(m.reasons.some(reason=>reason.includes('found 2')),'Duplicate required run verification was not rejected.');}
{const {p,test}=fixture();test.fields.EXPECTED_VARIANCE_CONTRACT=test.EXPECTED_VARIANCE_CONTRACT={};engine.refreshRecordHashes(test,'tests');const m=engine.evaluateCrossRunComparison(p);assert(m.reasons.some(reason=>reason.includes('EXPECTED_VARIANCE_CONTRACT')),'Missing frozen expected-variance contract was not rejected.');}
{const {p,comparison,requirementId}=fixture();comparison.fields.AUTHORIZED_VARIANCE=comparison.AUTHORIZED_VARIANCE='UNKNOWN';engine.refreshRecordHashes(comparison,'comparisons');const g=engine.gate(13,p);assert(!g.complete&&g.blocked&&g.reasons.some(reason=>reason.includes('UNKNOWN variance authorization')),'UNKNOWN variance authorization did not block Stage 13.');}
{const {p,comparison,requirementId}=fixture();comparison.fields.OUTPUT_VARIANCE=comparison.OUTPUT_VARIANCE='Correctness-affecting output divergence';comparison.fields.AUTHORIZED_VARIANCE=comparison.AUTHORIZED_VARIANCE='FALSE';comparison.fields.CORRECTNESS_AFFECTING_VARIANCE=comparison.CORRECTNESS_AFFECTING_VARIANCE='TRUE';comparison.fields.DEFECT_IDS=comparison.DEFECT_IDS='NONE';engine.refreshRecordHashes(comparison,'comparisons');let g=engine.gate(13,p);assert(!g.complete&&g.reasons.some(reason=>reason.includes('DEFECT_IDS handoff')),'Prohibited correctness-affecting variance without defect handoff was not rejected.');comparison.fields.DEFECT_IDS=comparison.DEFECT_IDS='STAGE14-DEFECT-HANDOFF-1';engine.refreshRecordHashes(comparison,'comparisons');g=engine.gate(13,p);assert(!g.complete&&g.reasons.some(reason=>reason.includes('does not resolve')),'A nonexistent defect marker authorized prohibited variance.');const defect=record('defects',13,{REQ_ID:requirementId,OBSERVED_FAILURE:'Correctness-affecting output divergence',EXPECTED_CONDITION:'No prohibited variance',EVIDENCE:'Current preserved comparison evidence',SEVERITY:'MAJOR',STATUS:'OPEN'},'STAGE14-DEFECT-HANDOFF-1',engine.scopeForIteration(p,engine.evaluateCrossRunComparison(p).iterationId));defect.evidenceRefs=[p.projectData.evidenceRecords.find(row=>row.id==='EVIDENCE-STAGE17-1').id];engine.refreshRecordHashes(defect,'defects');p.projectData.defects.push(defect);g=engine.gate(13,p);assert(g.complete,`Current evidence-linked defect did not close comparison handoff: ${g.reasons.join(' | ')}`);const d=engine.deriveStageData(p,13);assert(d.PROHIBITED_OUTPUT_VARIANCES.includes('COMPARISON-STAGE17')&&d.CORRECTNESS_AFFECTING_DISAGREEMENTS.includes('COMPARISON-STAGE17'),'Prohibited/correctness-affecting variance was not application-derived into Stage 13 data.');}
{const {p,iterationId,testId,requirementId,scheduledRequirementId,scheduledTestId}=fixture();const row=p.projectData.verification[0];row.fields.OBSERVED_RESULT=row.OBSERVED_RESULT='VIOLATED';row.fields.DETERMINATION=row.DETERMINATION='VIOLATED';engine.refreshRecordHashes(row,'verification');const g=engine.gate(13,p),m=engine.evaluateCrossRunComparison(p),stability=engine.executionStability(p,iterationId),req=stability.requirementStability[requirementId],test=stability.testStability[testId];assert(m.facts[requirementId].ANY_VIOLATION===true,'Application did not derive a violated run.');assert(!g.reasons.some(reason=>reason.includes('Derived comparison contains a violation')),'Legacy Stage 13 logic still blocks any violated run instead of routing it forward.');assert(req.satisfied===9&&req.violated===1&&req.undetermined===0&&req.agreementRate===0.9,'Nine-of-ten requirement agreement with one violation did not produce exact 0.9 agreement.');assert(test.satisfied===9&&test.violated===1&&test.undetermined===0&&test.agreementRate===0.9,'Nine-of-ten test agreement with one violation did not produce exact 0.9 agreement.');assertClosedStabilityUniverse(stability,{requirementId,scheduledRequirementId,scheduledTestId},true);}
{const {p,iterationId,testId,requirementId,scheduledRequirementId,scheduledTestId}=fixture();const row=p.projectData.verification[0];row.fields.OBSERVED_RESULT=row.OBSERVED_RESULT='UNDETERMINED';row.fields.DETERMINATION=row.DETERMINATION='UNDETERMINED';engine.refreshRecordHashes(row,'verification');const g=engine.gate(13,p),stability=engine.executionStability(p,iterationId),req=stability.requirementStability[requirementId],test=stability.testStability[testId];assert(!g.complete&&g.blocked&&g.reasons.some(reason=>reason.includes('application-derived UNDETERMINED')),'UNDETERMINED run truth did not fail closed at Stage 13.');assert(req.satisfied===9&&req.violated===0&&req.undetermined===1&&req.agreementRate===0.9,'Nine-of-ten requirement agreement with one undetermined result did not produce exact 0.9 agreement.');assert(test.satisfied===9&&test.violated===0&&test.undetermined===1&&test.agreementRate===0.9,'Nine-of-ten test agreement with one undetermined result did not produce exact 0.9 agreement.');assertClosedStabilityUniverse(stability,{requirementId,scheduledRequirementId,scheduledTestId},true);}

console.log(JSON.stringify({controllerStage:'17',applicationStage:'13',crossRunComparison:'PASS',requiredRunCount:10,requiredTupleCount:10,expectedVarianceContractBound:true,applicationOwnedAggregateFacts:true,verificationObservations:stabilityAggregateObservations,stabilityAggregateRunIds,stabilityArithmetic:{tenOfTen:1,nineOfTen:0.9,violationCountExact:true,undeterminedCountExact:true,closedAgreementUniverse:true},prohibitedVarianceDefectHandoffEnforced:true,unknownVarianceBlocked:true,undeterminedTruthBlocked:true,violatedTruthRoutedForward:true,noRunOrEvidenceDiscarded:true,isolatedDisposableProject:true,closureVersion:engine.__stage13CrossRunClosureVersion}));


// These fixtures use the production freeze/reservation builders for each
// iteration class. They prove comparison policy, not a seeded complete journey.
const iterationPolicyCases=[];
for(const iterationStage of [10,17,19]){
 const f=fixture({iterationStage}),before=hash.sha256Value(f.p);
 const valid=engine.evaluateCrossRunComparison(f.p,f.iterationId);
 assert(valid.complete&&valid.clean,'ITERATION_COMPARISON_VALID_ORACLE: '+iterationStage+' '+valid.reasons.join(' | '));
 assert(hash.sha256Value(f.p)===before,'COMPARISON_PURE_READ_ORACLE: comparison changed accepted source records.');
 const row=engine.recordsForIteration(f.p,'comparisons',f.iterationId)[0];
 row.fields.ALL_TEN_SATISFIED=row.ALL_TEN_SATISFIED=false;
 assert(engine.evaluateCrossRunComparison(f.p,f.iterationId).facts[f.requirementId].ALL_TEN_SATISFIED,'COMPARISON_NATIVE_FACT_ORACLE: caller-declared aggregate replaced actual verification.');
 row.fields.AUTHORIZED_VARIANCE=row.AUTHORIZED_VARIANCE='UNKNOWN';
 const changed=engine.evaluateCrossRunComparison(f.p,f.iterationId);
 assert(!changed.complete&&changed.reasons.some(reason=>reason.includes('UNKNOWN variance authorization')),'ITERATION_COMPARISON_UNKNOWN_ORACLE: '+iterationStage);
 row.fields.AUTHORIZED_VARIANCE=row.AUTHORIZED_VARIANCE='TRUE';
 assert(engine.evaluateCrossRunComparison(f.p,f.iterationId).clean,'COMPARISON_RETRY_ORACLE: corrected content did not receive fresh evaluation.');
 const missing=fixture({iterationStage,missingVarianceContractBeforeFreeze:true}),badContract=engine.evaluateCrossRunComparison(missing.p,missing.iterationId);
 assert(!badContract.complete&&badContract.reasons.some(reason=>reason.includes('EXPECTED_VARIANCE_CONTRACT')),'COMPARISON_FROZEN_CONTRACT_ORACLE: corrupted contract before candidate freeze passed at '+iterationStage);
 const independent=engine.clone(f.p),oldIteration=engine.records(independent,'iterations').find(item=>engine.recordId(item,'iterations')===f.iterationId);
 // A foreign initial-iteration record must not replace the explicitly selected
 // corrected/confirmation universe, even when it is the latest Stage 10 entry.
 if(iterationStage!==10){const decoy=engine.clone(oldIteration);decoy.id='FOREIGN-INITIAL-ITERATION';decoy.fields.ITERATION_ID=decoy.ITERATION_ID=decoy.id;decoy.stage=10;decoy.scope={...decoy.scope,iterationId:decoy.id};independent.projectData.iterations.push(decoy);const selected=engine.evaluateCrossRunComparison(independent,f.iterationId);assert(selected.iterationId===f.iterationId&&selected.complete,'COMPARISON_SELECTED_ITERATION_ORACLE: another frozen iteration supplied or replaced selected evidence.');}
 iterationPolicyCases.push({iterationStage,comparisonStage:f.comparisonStage,currentValid:true,unknownBlocked:true,missingContractBeforeFreezeBlocked:true,retryFresh:true,acceptedRecordsUnchanged:true});
}
console.log(JSON.stringify({caseId:'COMPARISON-ITERATION-POLICY',result:'PASS',synthetic:true,actualBrowser:false,cases:iterationPolicyCases}));

// Scope-level acceptance must replace only the same logical observation while
// retaining accepted independent cells. Exercise real response preparation and
// commit, not an assignment that bypasses the transaction boundary.
}
const ingestion=globalThis.closedLoopResponseIngestion,prompts=globalThis.closedLoopPromptEngine;
function prepareObservation(project,{stage,operation,collection,rows,label,scope={},expectValid=true,additionalRecords={}}){
 const context=engine.preparePromptContext(project,stage,{operation,scope}),prompt=prompts.buildPromptRecord(stage,project,context.options);project.projectData.generatedPrompts.push(prompt);
 const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:project.job.JOB_ID,stage,operation,promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},scope:prompt.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records:{[collection]:rows,...additionalRecords},evidence:[evidence(label)],unresolved:[],warnings:[],attachments:[]};
 const prepared=ingestion.prepare(project,{stage,text:JSON.stringify(envelope),promptRecord:prompt});
 if(expectValid)assert(prepared.validation.valid,'ACCEPTANCE_FIXTURE_VALID_ORACLE: '+JSON.stringify(prepared.validation.issues));return prepared;
}
function comparisonProposal(label,authorized='TRUE',requirementId){
 return recordProposal(schema,'comparisons',{tempKey:label,relationships:{REQ_ID:{recordId:requirementId}},overrides:{RUN_DETERMINATIONS:'All ten current runs SATISFIED.',INTERPRETATION_VARIANCE:'NONE',OUTPUT_VARIANCE:'NONE',AUTHORIZED_VARIANCE:authorized,INCONCLUSIVE_TESTS:'NONE',REPEATED_FAILURE_PATTERNS:'NONE',UNIQUE_FAILURES:'NONE',CORRECTNESS_AFFECTING_VARIANCE:'FALSE',EVIDENCE:'All ten preserved current verification observations: '+label}});
}
if(!explicitOwner||explicitOwner==='core-verification'){
for(const iterationStage of [10,17,19]){
 const f=fixture({additionalTest:true,iterationStage}),stage=iterationStage===10?12:iterationStage;let p=f.p;
 for(let number=1;number<stage;number++){p.stages[number].status='COMPLETE';p.stages[number].gate={complete:true,blocked:false,reasons:[]};}
 const upstreamStages=Object.fromEntries(Object.entries(engine.clone(p.stages)).filter(([number])=>Number(number)<stage));
 const runId=engine.recordValue(p.projectData.verification[0],'RUN_ID');
 p.projectData.verification=p.projectData.verification.filter(row=>engine.recordValue(row,'RUN_ID')!==runId);p.projectData.comparisons=[];
 p.projectData.acceptedChanges=p.projectData.acceptedChanges.filter(change=>change.changeId!=='CHANGE-STAGE17-COMPARE');
 const makeRow=(testId,label,targetRunId=runId)=>recordProposal(schema,'verification',{tempKey:label,relationships:{REQ_ID:{recordId:f.requirementId},RUN_ID:{recordId:targetRunId},TEST_ID:{recordId:testId}},overrides:{OBSERVED_RESULT:'SATISFIED',EXPECTED_RESULT:'SATISFIED',DETERMINATION:'SATISFIED',EXACT_EVIDENCE:'Preserved independently reviewed observation '+label}});
 const sharedVerifierContextId=engine.preparePromptContext(p,stage,{operation:'VERIFY',scope:{runId}}).options.scope.contextId;
 const first=prepareObservation(p,{stage,operation:'VERIFY',collection:'verification',rows:[makeRow(f.testId,'independent-first')],label:'independent-first',scope:{runId,contextId:sharedVerifierContextId}});
 let result=ingestion.commit(first.project,first.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:ingestion.acceptanceImpact(first.project,first.proposal.proposalId)});p=result.project;
 const originalChange=result.acceptedChange.changeId,originalRaw=result.acceptedChange.rawResponseId;Object.assign(p.stages,engine.clone(upstreamStages));
 const second=prepareObservation(p,{stage,operation:'VERIFY',collection:'verification',rows:[makeRow(f.additionalTestId,'independent-second')],label:'independent-second',scope:{runId,contextId:sharedVerifierContextId}}),impact=ingestion.acceptanceImpact(second.project,second.proposal.proposalId);
 assert(!impact.replaces.some(item=>item.id===originalChange),'VERIFICATION_PARTIAL_BATCH_IMPACT_ORACLE: a disjoint same-run test batch must not replace the earlier accepted batch.');
 result=ingestion.commit(second.project,second.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:impact});p=result.project;
 assert(engine.acceptedChanges(p,stage).some(change=>change.changeId===originalChange),'VERIFICATION_PARTIAL_BATCH_HISTORY_ORACLE: disjoint batch invalidated an earlier accepted response.');
 const rows=engine.recordsForIteration(p,'verification',f.iterationId).filter(row=>engine.recordValue(row,'RUN_ID')===runId);
 assert(rows.length===2&&new Set(rows.map(row=>engine.recordValue(row,'TEST_ID'))).size===2,'VERIFICATION_PARTIAL_BATCH_RECORDS_ORACLE: independent cells were not both current.');
 const independentChange=result.acceptedChange.changeId,independentRecord=rows.find(row=>engine.recordValue(row,'TEST_ID')===f.additionalTestId);
 // A composite stage can already contain comparison work. Correcting a
 // verification must invalidate that dependent operation inside the same stage.
 if(stage===f.comparisonStage){Object.assign(p.stages,engine.clone(upstreamStages));const compared=prepareObservation(p,{stage,operation:'COMPARE',collection:'comparisons',rows:[comparisonProposal('partial-batch-comparison','TRUE',f.requirementId)],label:'partial-batch-comparison'});p=ingestion.commit(compared.project,compared.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:ingestion.acceptanceImpact(compared.project,compared.proposal.proposalId)}).project;}
 const independentAcceptance=engine.acceptedChanges(p,stage).find(change=>change.changeId===independentChange);
 const independentTrace=project=>({change:project.projectData.acceptedChanges.find(row=>row.changeId===independentChange),proposal:project.projectData.responseProposals.find(row=>row.proposalId===independentAcceptance.proposalId),prompt:project.projectData.generatedPrompts.find(row=>(row.instructionId||row.promptId)===independentAcceptance.promptId)}),preservedTrace=independentTrace(p);
 assert(preservedTrace.change&&preservedTrace.proposal&&preservedTrace.prompt,'VERIFICATION_PROVENANCE_FIXTURE_ORACLE: independent acceptance provenance must actually exist.');const traceBefore=hash.sha256Value(preservedTrace);
 const refined=engine.clone(p);engine.invalidateAcceptedResponse(refined,{stage,rawResponseId:originalRaw,reason:'Correct only the first independent observation.',operatorLabel:'CONTROLLED_COMPARISON_FIXTURE'});
 assert(engine.acceptedChanges(refined,stage).some(change=>change.changeId===independentChange)&&engine.recordsForIteration(refined,'verification',f.iterationId).some(row=>row.id===independentRecord.id),'VERIFICATION_SCOPED_REFINEMENT_ORACLE: correcting the selected response invalidated an independent accepted batch.');
 assert(hash.sha256Value(independentTrace(refined))===traceBefore,'VERIFICATION_INDEPENDENT_PROVENANCE_ORACLE: correcting one batch invalidated the independent accepted change, proposal, or prompt.');
 if(stage===f.comparisonStage)assert(engine.recordsForIteration(refined,'comparisons',f.iterationId).length===0&&!engine.acceptedChanges(refined,stage).some(change=>change.operation==='COMPARE'&&change.scope?.iterationId===f.iterationId),'VERIFICATION_SAME_STAGE_DEPENDENCY_ORACLE: correction left a comparison current after its verification input was withdrawn.');
 if(stage===f.comparisonStage){
  // An independent missing tuple adds records but invalidates its already
  // authored dependent comparison. The actual UI must describe that impact.
  Object.assign(p.stages,engine.clone(upstreamStages));
  const anotherRunId=engine.records(p,'runs').map(row=>engine.recordId(row,'runs')).find(id=>id!==runId);
  const additional=prepareObservation(p,{stage,operation:'VERIFY',collection:'verification',rows:[makeRow(f.additionalTestId,'independent-additional',anotherRunId)],label:'independent-additional',scope:{runId:anotherRunId}}),additionalImpact=ingestion.acceptanceImpact(additional.project,additional.proposal.proposalId);
  assert(additionalImpact.replaces.length===0&&additionalImpact.requiresConfirmation&&additionalImpact.affected.some(item=>item.stage===stage),'ADDITIONAL_BATCH_IMPACT_ORACLE: independent addition must preserve accepted records and identify dependent comparison work.');
  const candidate=ingestion.commit(additional.project,additional.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:additionalImpact}),source=comparisonModuleSource('app-core.js'),start=source.indexOf('function replacementConfirmationMarkup('),end=source.indexOf('\nfunction proposalMarkup(',start);
  assert(start>=0&&end>start,'ACTUAL_CONFIRMATION_OWNER_ORACLE: production markup owner was not found.');
  const ui=createVerifierRuntime({current:additional.project,replacementReview:{impact:additionalImpact,next:candidate.project,acceptance:{stage}},core,engine,esc:value=>String(value),stageDisplayTitle:value=>value.title||''});
  createVerifierRuntime.loadScript(ui,source.slice(start,end),{filename:'app-core.js:replacementConfirmationMarkup'});const markup=ui.replacementConfirmationMarkup(stage),introduction=markup.match(/<h3>[^<]*<\/h3><p>([^<]*)<\/p>/)?.[1]||'';
  assert(introduction&&!/will replace|replaces the accepted/i.test(introduction),'ADDITIONAL_BATCH_CONFIRMATION_ORACLE: the UI falsely describes an independent addition as replacing accepted work.');
  assert(markup.includes('Stage '+String(stage).padStart(2,'0')+':'),'SAME_STAGE_CONFIRMATION_ORACLE: the UI hides dependent work in the current composite stage.');
  console.log(JSON.stringify({caseId:'ADDITIONAL-BATCH-CONFIRMATION',iterationStage,stage,result:'PASS',synthetic:true,actualBrowser:false,introduction}));
 }
 console.log(JSON.stringify({caseId:'VERIFICATION-INDEPENDENT-PARTIAL-BATCHES',iterationStage,stage,result:'PASS',synthetic:true,actualBrowser:false}));
}
}
if(!explicitOwner||explicitOwner==='core-replacement'){
for(const iterationStage of [10,17,19]){
 const f=fixture({iterationStage}),stage=f.comparisonStage;let p=f.p;
 for(let number=1;number<stage;number++){p.stages[number].status='COMPLETE';p.stages[number].gate={complete:true,blocked:false,reasons:[]};}
 const upstreamStages=Object.fromEntries(Object.entries(engine.clone(p.stages)).filter(([number])=>Number(number)<stage));
 p.projectData.comparisons=[];p.projectData.acceptedChanges=p.projectData.acceptedChanges.filter(change=>change.changeId!=='CHANGE-STAGE17-COMPARE');
 const first=prepareObservation(p,{stage,operation:'COMPARE',collection:'comparisons',rows:[comparisonProposal('original-unknown','UNKNOWN',f.requirementId)],label:'original-unknown'});
 let result=ingestion.commit(first.project,first.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:ingestion.acceptanceImpact(first.project,first.proposal.proposalId)});p=result.project;
 const originalId=result.acceptedChange.canonicalRecordIds.find(id=>engine.records(p,'comparisons').some(row=>row.id===id));
 assert(!engine.evaluateCrossRunComparison(p,f.iterationId).complete,'COMPARISON_ACCEPTED_UNKNOWN_ORACLE: accepted UNKNOWN comparison unexpectedly passed.');
 // Restore only this focused fixture's declared upstream prerequisites after
 // recalculation; accepted observations and the stage under test are untouched.
 Object.assign(p.stages,engine.clone(upstreamStages));
 const second=prepareObservation(p,{stage,operation:'COMPARE',collection:'comparisons',rows:[comparisonProposal('corrected-known','TRUE',f.requirementId)],label:'corrected-known'}),impact=ingestion.acceptanceImpact(second.project,second.proposal.proposalId),before=hash.sha256Value(second.project);
 assert(impact.requiresConfirmation,'COMPARISON_REPLACEMENT_CONFIRMATION_ORACLE: replacement was not confirmed.');
 let blocked=false;try{ingestion.commit(second.project,second.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE'});}catch(error){blocked=/CONFIRMATION/.test(error.code||'');}
 assert(blocked&&hash.sha256Value(second.project)===before,'COMPARISON_UNCONFIRMED_ORACLE: unanswered replacement changed accepted work.');
 result=ingestion.commit(second.project,second.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:impact});p=result.project;
 const current=engine.recordsForIteration(p,'comparisons',f.iterationId),facts=engine.evaluateCrossRunComparison(p,f.iterationId);
 assert(current.length===1&&current[0].id!==originalId&&facts.complete&&facts.clean,'COMPARISON_REPLACEMENT_CURRENT_ORACLE: confirmed correction must leave one usable current comparison; '+JSON.stringify({count:current.length,reasons:facts.reasons}));
 assert(p.projectData.comparisons.some(row=>row.id===originalId&&!engine.isActiveRecord(row)),'COMPARISON_REPLACEMENT_HISTORY_ORACLE: previous comparison was not retained as superseded history.');
 console.log(JSON.stringify({caseId:'COMPARISON-REPLACEMENT-ACCEPTANCE',iterationStage,stage,result:'PASS',synthetic:true,actualBrowser:false}));
}

}
if(!explicitOwner||explicitOwner==='core-duplicate'){
{
 const f=fixture();f.p.projectData.comparisons=[];f.p.projectData.acceptedChanges=f.p.projectData.acceptedChanges.filter(change=>change.changeId!=='CHANGE-STAGE17-COMPARE');
 const duplicate=prepareObservation(f.p,{stage:f.comparisonStage,operation:'COMPARE',collection:'comparisons',rows:[comparisonProposal('duplicate-one','TRUE',f.requirementId),comparisonProposal('duplicate-two','TRUE',f.requirementId)],label:'duplicate-targets',expectValid:false});
 assert(!duplicate.validation.valid&&duplicate.validation.issues.some(issue=>issue.code==='DUPLICATE_SCOPED_OBSERVATION'),'SCOPED_BATCH_DUPLICATE_ORACLE: two proposed current observations for the same target must be rejected before acceptance.');
 const valid=prepareObservation(f.p,{stage:f.comparisonStage,operation:'COMPARE',collection:'comparisons',rows:[comparisonProposal('single-target','TRUE',f.requirementId)],label:'single-target'});
 assert(valid.validation.valid,'SCOPED_BATCH_SINGLE_CONTROL_ORACLE: removing the duplicate must restore valid intake.');
 console.log(JSON.stringify({caseId:'SCOPED-BATCH-DUPLICATE',result:'PASS',synthetic:true,actualBrowser:false}));
}

}
if(!explicitOwner||explicitOwner==='core-atomic'){
// A newly reported defect has no canonical ID before response allocation.
// Its exact atomic acceptance is the relationship authority, not a guessed ID.
for(const iterationStage of [10,17,19]){
 const f=fixture({iterationStage}),stage=f.comparisonStage;let p=f.p;
 for(let number=1;number<stage;number++){p.stages[number].status='COMPLETE';p.stages[number].gate={complete:true,blocked:false,reasons:[]};}
 p.projectData.comparisons=[];p.projectData.acceptedChanges=p.projectData.acceptedChanges.filter(change=>change.changeId!=='CHANGE-STAGE17-COMPARE');
 const compare=comparisonProposal('atomic-failure-handoff','TRUE',f.requirementId);Object.assign(compare.fields,{OUTPUT_VARIANCE:'A recorded output omitted a required byte.',AUTHORIZED_VARIANCE:'FALSE',CORRECTNESS_AFFECTING_VARIANCE:'TRUE',DEFECT_IDS:'NONE'});
 const defect=recordProposal(schema,'defects',{tempKey:'new-output-defect',overrides:{OBSERVED_FAILURE:'A recorded output omitted a required byte.',EXPECTED_CONDITION:'The exact required bytes are preserved.',EVIDENCE:'Preserved current run and its verification.',SEVERITY:'MAJOR'},relationships:{REQ_ID:{recordId:f.requirementId},RUN_ID:{recordId:engine.recordId(engine.recordsForIteration(p,'runs',f.iterationId)[0],'runs')}}});
 const prepared=prepareObservation(p,{stage,operation:'COMPARE',collection:'comparisons',rows:[compare],additionalRecords:{defects:[defect]},label:'atomic-defect-handoff',expectValid:false});
 assert(prepared.validation.valid,'COMPARISON_ATOMIC_DEFECT_CONTRACT_ORACLE: '+stage+' '+JSON.stringify(prepared.validation.issues));
 const accepted=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'CONTROLLED_COMPARISON_FIXTURE',replacementConfirmation:ingestion.acceptanceImpact(prepared.project,prepared.proposal.proposalId)});p=accepted.project;
 const current=engine.recordsForIteration(p,'comparisons',f.iterationId)[0],created=engine.recordsForIteration(p,'defects',f.iterationId)[0],before=hash.sha256Value(p),evaluated=engine.evaluateCrossRunComparison(p,f.iterationId);
 assert(evaluated.complete&&!evaluated.clean,'COMPARISON_ATOMIC_DEFECT_HANDOFF_ORACLE: a comparison and evidence-backed same-requirement defect committed together must close analysis, not establish correctness; '+JSON.stringify(evaluated.reasons));
 assert(hash.sha256Value(p)===before&&engine.recordValue(current,'DEFECT_IDS')==='NONE','COMPARISON_ATOMIC_HANDOFF_READ_ORACLE: evaluation must preserve accepted authored fields.');
 const acceptanceId=accepted.acceptedChange.changeId,canonicalId=engine.recordId(created,'defects');
 for(const invalidation of ['acceptance-membership','wrong-requirement','missing-evidence','foreign-provenance']){
  const invalid=engine.clone(p),bad=invalid.projectData.defects.find(row=>engine.recordId(row,'defects')===canonicalId),receipt=invalid.projectData.acceptedChanges.find(row=>row.changeId===acceptanceId);
  if(invalidation==='acceptance-membership')receipt.canonicalRecordIds=receipt.canonicalRecordIds.filter(id=>id!==canonicalId);
  if(invalidation==='wrong-requirement')bad.fields.REQ_ID=bad.REQ_ID=bad.relationships.REQ_ID='UNRELATED-REQUIREMENT';
  if(invalidation==='missing-evidence')bad.evidenceRefs=[];
  if(invalidation==='foreign-provenance')bad.sourceProposalId='OTHER-ACCEPTANCE';
  engine.refreshRecordHashes(bad,'defects');
  const rejected=engine.evaluateCrossRunComparison(invalid,f.iterationId);
  assert(!rejected.complete,'COMPARISON_ATOMIC_HANDOFF_BINDING_ORACLE: '+invalidation+' supplied a false defect handoff at '+stage);
 }
 console.log(JSON.stringify({caseId:'COMPARISON-ATOMIC-DEFECT-HANDOFF',iterationStage,stage,result:'PASS',synthetic:true,actualBrowser:false,acceptedDefectId:canonicalId,notClean:true,authoredFieldsPreserved:true}));
}

}
if(explicitOwner?.startsWith('core-'))process.exit(0);

async function verifyComparisonFaultMatrix(){
 const setup=createComparisonInvocationSetup(),rawRuns=[],faultResults=[],restoredOwners=['materiality13','materiality17','artifacts','scheduled','core-model','core-verification','core-replacement','core-duplicate','core-atomic'],started=Date.now(),suiteBoundMs=300000;
 // These two complete 93-case restoration journeys measured 24–30 seconds on
 // Node 22.23.3. The disagreement mutation reached its intended assertion in
 // 19s with the actual evidence preload. These complete-child allowances are
 // distinct from product-operation latency assertions; other children keep 15s.
 const execute=async(args,operationOwner,index)=>{
  const remaining=suiteBoundMs-(Date.now()-started);assert(remaining>0,'COMPARISON_FAULT_SUITE_DEADLINE_ORACLE: fault matrix exceeded its hard bound.');
  const childBoundMs=args[0]==='--comparison-fault=COMPARISON-MATERIALITY-DISAGREEMENT'?30000:args[0]==='--comparison-control'&&['materiality13','materiality17'].includes(operationOwner)?60000:15000,timeoutMs=Math.min(childBoundMs,remaining);
  const child=await runVerifier(process.execPath,['verify-cross-run-comparison.mjs',...args],{timeout:timeoutMs,maxBuffer:16*1024*1024,env:{CLOSED_LOOP_COMPARISON_SETUP:JSON.stringify(setup)}});
  const run={command:[process.execPath,'verify-cross-run-comparison.mjs',...args],operationOwner,setupSha256:setup.sha256,timeoutMs,exitCode:child.status,signal:child.signal,error:child.error?String(child.error):null,stdout:child.stdout||'',stderr:child.stderr||''};rawRuns[index]=run;
  assert(!run.error&&!run.signal&&child.outcome!=='TIMEOUT','COMPARISON_FAULT_EXECUTION_ORACLE: a timeout or execution failure is not fault detection.');return run;
 };
 try{
  async function phase(entries,offset,work,concurrency=2){let next=0,failure=null;await Promise.allSettled(Array.from({length:concurrency},async()=>{while(!failure&&next<entries.length){const local=next++;try{await work(entries[local],offset+local);}catch(error){failure=error;}}}));if(failure)throw failure;}
  const verifyFault=async(fault,index)=>{const operationOwner=independentFaultOwnerMap[fault.id],run=await execute(['--comparison-fault='+fault.id],operationOwner,index);assertDetectedFault(run,fault.oracle,'COMPARISON_FAULT_DETECTION_ORACLE: '+fault.id+' did not fail at its intended invariant.');faultResults[index]={faultId:fault.id,owner:'production',operationOwner,file:fault.file,originalSha256:comparisonSourceHashes[fault.file],injectedSha256:comparisonDigest(fs.readFileSync(fault.file,'utf8').replace(fault.from,fault.to)),caughtBy:fault.oracle,result:'PASS'};};
  // This mutation reaches the disagreement assertion only after its valid
  // author/review prefix. Keep it isolated from competing children so that
  // contention does not consume its narrowly calibrated 30s allowance.
  const isolatedFaultIndex=comparisonFaults.findIndex(fault=>fault.id==='COMPARISON-MATERIALITY-DISAGREEMENT');
  assert(isolatedFaultIndex>=0,'COMPARISON_ISOLATED_FAULT_POPULATION_ORACLE');
  await phase(comparisonFaults.slice(0,isolatedFaultIndex),0,verifyFault);
  await phase([comparisonFaults[isolatedFaultIndex]],isolatedFaultIndex,verifyFault,1);
  await phase(comparisonFaults.slice(isolatedFaultIndex+1),isolatedFaultIndex+1,verifyFault);
  await phase(restoredOwners,comparisonFaults.length,async(owner,index)=>{const restored=await execute(['--comparison-control','--comparison-owner='+owner],owner,index);assert(restored.exitCode===0,'COMPARISON_RESTORED_CONTROL_ORACLE: '+owner+' did not return to green.');},1);
  for(const[file,digest]of Object.entries(comparisonSourceHashes))assert(comparisonDigest(fs.readFileSync(file,'utf8'))===digest,'COMPARISON_SOURCE_RESTORED_ORACLE: retained source changed during fault injection.');
  readComparisonInvocationSetup(setup);fs.rmSync(path.dirname(setup.path),{recursive:true,force:true});
  assert(rawRuns.length===45&&Date.now()-started<=suiteBoundMs,'COMPARISON_COMPLETE_MATRIX_ORACLE');
  return {caseId:'COMPARISON-IMPLEMENTATION-FAULTS',result:'PASS',synthetic:true,actualBrowser:false,childBoundSeconds:15,materialityControlBoundSeconds:60,materialityDisagreementBoundSeconds:30,suiteBoundSeconds:300,elapsedMs:Date.now()-started,maxConcurrentChildren:2,restoredConcurrency:1,temporarySetupRemoved:true,faults:faultResults,rawRuns,restoredOwners,setup,sourceRestored:true};
 }catch(error){console.log(JSON.stringify({caseId:'COMPARISON-IMPLEMENTATION-FAULTS',result:'FAIL',faults:faultResults,rawRuns,setup,failure:String(error.stack||error)}));throw error;}
 finally{fs.rmSync(path.dirname(setup.path),{recursive:true,force:true});}
}

if(!selectedComparisonFault&&!process.argv.includes('--comparison-control')){
 console.log(JSON.stringify(await verifyComparisonMatrixOutput()));
 console.log(JSON.stringify(await verifyComparisonFaultMatrix()));
 if(comparisonMatrixOnly){await new Promise((resolve,reject)=>process.stdout.write(JSON.stringify({comparisonFaultMatrixOnly:true,fullComparisonProducer:false,packageJourneyExecuted:false,freshPrerequisiteVariants:8,scope:'All 36 injected faults and nine restored owners only; default package, recovery, and Stage19 producers remain separately required.'})+'\n',error=>error?reject(error):resolve()));process.exit(0);}
}

// Recovery runs once in the default parent, never in each injected-fault child.
if(!selectedComparisonFault&&!process.argv.includes('--comparison-control')){const {verifyStage13ProjectionRecovery}=await import('./test-stage13-projection-recovery.mjs');console.log(JSON.stringify(await verifyStage13ProjectionRecovery()));}

if(!selectedComparisonFault&&!process.argv.includes('--comparison-control')){
 const current=packageProofModule.readCurrentComparisonPackageProof();
 if(current.provenance.receiptSha256!==packageProof.provenance.receiptSha256)throw new Error('MATERIALITY_PACKAGE_OWNER_RECEIPT_ORACLE: prerequisite changed during comparison execution.');
 console.log(JSON.stringify(current.report));
 console.log(JSON.stringify({comparisonMaterialityPackagePrerequisite:current.provenance,comparisonPackageCurrentBinding:current.currentBinding}));
}

if(!selectedComparisonFault&&!process.argv.includes('--comparison-control')){const {verifyComparisonMaterialityStage19}=await import('./test-comparison-materiality-stage19.mjs');console.log(JSON.stringify(await verifyComparisonMaterialityStage19()));}
