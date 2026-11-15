import {reviewProofFixture,canonicalFixtureRecord,acceptPrerequisite,recordProposal} from './test-fixtures.mjs';
import {verifyExternalSystemSupport} from './test-external-system-support.mjs';
import {verifyStage22ExternalResultNormalization} from './test-stage22-external-result-normalization.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {projectStoreRuntime,bindArtifactFixture} from './test-project-store-runtime.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';
import strictAssert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Exact §29 evidence API key contract. This is synthetic evaluator/storage
// coverage and does not establish an external semantic review or release.
async function verifyEvidenceApiContractControls(source=fs.readFileSync('workflow-engine.js','utf8')){
 const r=projectStoreRuntime({sourceOverrides:{'workflow-engine.js':source},storageWorker:false}),e=r.engine,h=r.runtime.closedLoopHash,p=r.core.createBlankState('JOB-EVIDENCE-API-CONTRACT');
 e.ensureShape(p);Object.assign(p.job,{CURRENT_INPUT_VERSION:'INPUT-API-1',CURRENT_REQUIREMENTS_VERSION:'REQ-API-1',CURRENT_TEST_SUITE_VERSION:'SUITE-API-1'});p.activeStage=29;
 const scope=e.currentScope(p),row=(id,fields,stage=22)=>r.copy({id,stage,active:true,scope,fields});
 const req=row('REQ-API',{REQ_ID:'REQ-API',MANDATORY_OPTIONAL_STATUS:'MANDATORY'},4),test=row('TEST-API',{TEST_ID:'TEST-API',REQ_ID:'REQ-API',TEST_TYPE:'BYTE_IDENTITY',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'byte inspection',ARTIFACT_REQUIREMENTS:'exact current bytes'},6);
 p.projectData.requirements.push(req);p.projectData.tests.push(test);
 const artifactId=artifactFixtureId(e,p,'API-CONTRACT'),blob=new Blob(['Independently expected API bytes'],{type:'application/octet-stream'}),digest=await h.sha256Bytes(blob);
 e.registerArtifactBytes(p,r.copy({stage:22,artifactId,filename:'api-contract.bin',mediaType:blob.type,byteSize:blob.size,sha256:digest}));
 const ev=row('EVIDENCE-API',{EVIDENCE_ID:'EVIDENCE-API',KIND:'BYTE_HASH',AUTHORITY_TYPE:'APPLICATION',CONTENT:'Exact controlled byte observation.',ATTACHMENT_ID:artifactId});ev.relationships=r.copy({ATTACHMENT_ID:artifactId});p.projectData.evidenceRecords.push(ev);
 const result=row('RESULT-API',{TEST_ID:'TEST-API',REQ_ID:'REQ-API',EXACT_EVIDENCE:'EVIDENCE-API'});result.evidenceRefs=r.copy(['EVIDENCE-API']);
 const actualPlan=e.testExecutionPlan(p),cases=[],failures=[];
 const equal=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error(label+': expected '+JSON.stringify(b)+' observed '+JSON.stringify(a));};
 const run=(name,fn)=>{try{fn();cases.push({caseId:name,outcome:'PASS'});}catch(error){failures.push({caseId:name,outcome:'FAIL',assertion:error.message});}};
 const evaluate=(q=p,res=result,executionPlan=actualPlan)=>e.evaluateEvidenceSufficiency(q,{requirement:req,test,result:res,executionPlan});
 run('execution-plan-accepted-with-no-canonical-mutation',()=>{const before=JSON.stringify(p),without=e.evaluateEvidenceSufficiency(p,{requirement:req,test,result}),withPlan=evaluate();equal(withPlan,without,'OPTIONAL_PLAN_CALL_ACCEPTANCE');equal(JSON.stringify(p),before,'EVALUATION_CANONICAL_STATE_UNCHANGED');});
 run('present-evidence-exact-and-deduplicated',()=>{const res=e.clone(result);res.evidenceRefs=r.copy(['EVIDENCE-API','EVIDENCE-API','EVIDENCE-MISSING']);equal(evaluate(p,res).presentEvidenceIds,['EVIDENCE-API'],'PRESENT_EVIDENCE_CANONICAL_IDS');});
 run('present-evidence-missing-reference-empty',()=>{const res=e.clone(result);res.evidenceRefs=r.copy(['EVIDENCE-MISSING']);res.fields.EXACT_EVIDENCE='EVIDENCE-MISSING';equal(evaluate(p,res).presentEvidenceIds,[],'PRESENT_EVIDENCE_MISSING');});
 run('current-artifact-metadata-only-rejected',()=>{const value=evaluate();equal(value.sufficient,false,'METADATA_ONLY_NOT_SUFFICIENT');equal(value.currentArtifactIds,[],'CURRENT_ARTIFACTS_METADATA_ONLY');});
 await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,filename:'api-contract.bin',mediaType:blob.type,blob});const stored=await r.store.getArtifact(artifactId);equal(stored.jobId,p.job.JOB_ID,'ACTUAL_STORE_JOB_ID');equal(stored.byteSize,blob.size,'ACTUAL_STORE_SIZE');equal(await h.sha256Bytes(stored.blob),digest,'ACTUAL_STORE_HASH');
 run('current-artifact-real-readback-valid',()=>{const value=evaluate();equal(value.sufficient,true,'READBACK_BYTE_SUFFICIENCY');equal(value.currentArtifactIds,[artifactId],'CURRENT_ARTIFACTS_VERIFIED_ID');equal(value.presentEvidenceIds,['EVIDENCE-API'],'CURRENT_ARTIFACT_EVIDENCE_ID');equal(value.verifiedArtifactIds,[artifactId],'LEGACY_VERIFIED_ARTIFACT_COMPATIBILITY');});
 run('current-artifact-wrong-sha-rejected',()=>{const q=e.clone(p);q.projectData.artifacts.find(x=>x.id===artifactId).fields.SHA256='b'.repeat(64);const value=evaluate(q);equal(value.sufficient,false,'WRONG_BYTE_SHA_NOT_SUFFICIENT');equal(value.currentArtifactIds,[],'CURRENT_ARTIFACTS_WRONG_SHA');});
 run('current-artifact-stale-scope-rejected',()=>{const q=e.clone(p);q.projectData.artifacts.find(x=>x.id===artifactId).scope.requirementsVersion='REQ-OLD';const value=evaluate(q);equal(value.sufficient,false,'STALE_ARTIFACT_NOT_SUFFICIENT');equal(value.currentArtifactIds,[],'CURRENT_ARTIFACTS_STALE_SCOPE');});
 return {passed:failures.length===0,cases,failures,boundary:'Unchanged exported evaluator and production storage/readback through existing transaction adapter. executionPlan call acceptance only: §29 lists it but does not specify distinct influence or supplied-plan validation rules. No browser/external reviewer/whole clause claim.'};
}
async function verifyEvidenceApiContractFaultControls(source=fs.readFileSync('workflow-engine.js','utf8')){
 const controls=[];
 for(const [name,before,after,expected]of[
  ['missing-current-artifact-key','currentArtifactIds:verifiedArtifacts.filter','incorrectArtifactIds:verifiedArtifacts.filter','current-artifact-real-readback-valid'],
  ['fabricated-present-evidence',"presentEvidenceIds:[...new Set(evidence.map(e=>recordId(e,'evidenceRecords')).filter(Boolean))]","presentEvidenceIds:['EVIDENCE-FABRICATED']",'present-evidence-exact-and-deduplicated'],
  ['metadata-as-current-artifact',"currentArtifactIds:verifiedArtifacts.filter(a=>currentArtifactIdSet.has(recordId(a,'artifacts'))).map(a=>recordId(a,'artifacts'))","currentArtifactIds:records(project,'artifacts').map(a=>recordId(a,'artifacts'))",'current-artifact-metadata-only-rejected']
 ]){
  if(source.split(before).length!==2)throw new Error('EVIDENCE_API_FAULT_ANCHOR: '+name);
  const result=await verifyEvidenceApiContractControls(source.replace(before,after));
  if(!result.failures.some(row=>row.caseId===expected))throw new Error('EVIDENCE_API_FAULT_NOT_DETECTED: '+name);
  controls.push({name,expectedCaseId:expected,detectedFailures:result.failures.map(row=>row.caseId),outcome:'DETECTED'});
 }
 return controls;
}
async function evidenceApiContractReport(){const report=await verifyEvidenceApiContractControls();if(report.passed)report.owningFaults=await verifyEvidenceApiContractFaultControls();return report;}
if(process.argv.includes('--external-system-support-only')){const report=await verifyExternalSystemSupport();console.log(JSON.stringify({externalSystemSupportControls:report.status,externalSystemSupport:report},null,2));process.exit(report.status==='PASS'?0:1);}
if(process.argv.includes('--evidence-api-contract-only')){const report=await evidenceApiContractReport();console.log(JSON.stringify({evidenceApiContractControls:report.passed?'PASS':'FAIL',synthetic:true,actualBrowser:false,evidenceApiContract:report},null,2));process.exit(report.passed?0:1);}
globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const core=globalThis.closedLoopCore,engine=globalThis.closedLoopWorkflowEngine,hash=globalThis.closedLoopHash;
const assert=(value,message)=>{if(!value)throw new Error(message);};
// §30.4–30.5: independently specified reducer controls. Duplicate current
// artifact claims are deliberate defense-in-depth fault fixtures, not admitted
// canonical projects. No byte custody, storage acceptance or release is claimed.
function canonicalContradictionOracle(runtime){
 const e=runtime.closedLoopWorkflowEngine,c=runtime.closedLoopCore,observations=[];
 const currentScope={inputVersion:'INPUT-CURRENT',sourceSetVersion:'SOURCES-CURRENT',requirementsVersion:'REQS-CURRENT',testSuiteVersion:'TESTS-CURRENT',instructionVersion:'INSTRUCTION-CURRENT'};
 const blank=()=>{const project=c.createBlankState('JOB-CANONICAL-CONTRADICTIONS');Object.assign(project.job,{CURRENT_INPUT_VERSION:'INPUT-CURRENT',CURRENT_SOURCE_SET_VERSION:'SOURCES-CURRENT',CURRENT_REQUIREMENTS_VERSION:'REQS-CURRENT',CURRENT_TEST_SUITE_VERSION:'TESTS-CURRENT',CURRENT_INSTRUCTION_VERSION:'INSTRUCTION-CURRENT'});e.ensureShape(project);return project;};
 const artifact=(id='ART-CURRENT',version='VERSION-1',lineage={rawResponseId:'RAW-1',attachmentSlotId:'SLOT-1'})=>({id,stage:8,active:true,scope:{...currentScope},source:'APPLICATION_BYTES_VERIFIED',fields:{ARTIFACT_ID:id,FILENAME:'output.txt',TYPE:'text/plain',VERSION:version,BYTE_SIZE:3,SHA256:'a'.repeat(64),ROLE:'RETURNED_ATTACHMENT',STORAGE_REFERENCE:'indexeddb:'+id,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',NOTES:JSON.stringify(lineage)}});
 const baseline=(id,scope=currentScope)=>({id,stage:20,active:true,scope:{...scope,baselineId:id},source:'CONTROLLED_CANONICAL_TARGET_FIXTURE',fields:{BASELINE_ID:id,STATUS:'FROZEN'}});
 const product=(id,baselineId,scope=currentScope)=>({id,stage:21,active:true,completionState:'COMPLETED',scope:{...scope,baselineId,productId:id,productVersion:'PRODUCT-VERSION-1'},source:'CONTROLLED_CANONICAL_TARGET_FIXTURE',fields:{PRODUCT_ID:id,PRODUCT_VERSION:'PRODUCT-VERSION-1',BASELINE_ID:baselineId,STATUS:'COMPLETED',FAILURES:'NONE',DEVIATIONS:'NONE'}});
 const observe=(caseId,project,expectedTypes,expectedSelected)=>{
  const selected={artifacts:e.recordsForCurrentScope(project,'artifacts').length,baselines:e.recordsForCurrentScope(project,'baselines').length,products:e.recordsForCurrentScope(project,'products').length};
  strictAssert.deepEqual(selected,expectedSelected,'CANONICAL_CONTRADICTION_SCOPE_ORACLE: '+caseId);
  const all=e.detectCurrentContradictions(project),observedTypes=all.filter(row=>['ARTIFACT_IDENTITY_CONFLICT','PRODUCT_BASELINE_CONFLICT'].includes(row.type)).map(row=>row.type).sort();
  observations.push({caseId,expectedTypes,observedTypes,selected,otherContradictionTypes:all.filter(row=>!['ARTIFACT_IDENTITY_CONFLICT','PRODUCT_BASELINE_CONFLICT'].includes(row.type)).map(row=>row.type),status:JSON.stringify(observedTypes)===JSON.stringify(expectedTypes)?'PASS':'FAIL'});
 };
 const artifactCase=(id,rows,expectedTypes,selected=rows.length)=>{const project=blank();project.projectData.artifacts.push(...rows);observe(id,project,expectedTypes,{artifacts:selected,baselines:0,products:0});};
 artifactCase('coherent-current-artifact',[artifact()],[]);
 artifactCase('equivalent-current-lineage-key-order',[artifact(),artifact('ART-CURRENT','VERSION-1',{attachmentSlotId:'SLOT-1',rawResponseId:'RAW-1'})],[]);
 artifactCase('incompatible-current-artifact-lineage',[artifact(),artifact('ART-CURRENT','VERSION-1',{rawResponseId:'RAW-OTHER',attachmentSlotId:'SLOT-1'})],['ARTIFACT_IDENTITY_CONFLICT']);
 artifactCase('incompatible-current-artifact-version',[artifact(),artifact('ART-CURRENT','VERSION-2')],['ARTIFACT_IDENTITY_CONFLICT']);
 // Unknown/malformed lineage is compared as a distinct claim, never repaired
 // into an empty lineage or credited as established ancestry by this reducer.
 const missing=artifact();delete missing.fields.NOTES;
 artifactCase('missing-versus-current-lineage',[artifact(),missing],['ARTIFACT_IDENTITY_CONFLICT']);
 const malformed=artifact();malformed.fields.NOTES='{not-json';
 artifactCase('malformed-versus-empty-lineage',[artifact('ART-CURRENT','VERSION-1',{}),malformed],['ARTIFACT_IDENTITY_CONFLICT']);
 artifactCase('nonobject-versus-empty-lineage',[artifact('ART-CURRENT','VERSION-1',{}),artifact('ART-CURRENT','VERSION-1','claimed lineage')],['ARTIFACT_IDENTITY_CONFLICT']);
 artifactCase('coherent-empty-application-lineage',[artifact('ART-CURRENT','VERSION-1',{}),artifact('ART-CURRENT','VERSION-1',{})],[]);
 const old=artifact('ART-HISTORICAL','VERSION-0',{rawResponseId:'RAW-OLD',attachmentSlotId:'SLOT-OLD'});old.scope.inputVersion='INPUT-HISTORICAL';old.fields.SHA256='b'.repeat(64);old.fields.BYTE_SIZE=4;
 artifactCase('historical-different-scope-version-and-lineage',[old,artifact()],[],1);
 const retired=artifact('ART-RETIRED','VERSION-0',{rawResponseId:'RAW-OLD',attachmentSlotId:'SLOT-OLD'});retired.active=false;
 artifactCase('retired-historical-version',[retired,artifact()],[],1);
 artifactCase('distinct-current-artifact-occurrences',[artifact(),artifact('ART-SECOND','VERSION-2',{rawResponseId:'RAW-2',attachmentSlotId:'SLOT-2'})],[]);
 const matching=blank();matching.projectData.baselines.push(baseline('BASELINE-CURRENT'));matching.projectData.products.push(product('PRODUCT-CURRENT','BASELINE-CURRENT'));Object.assign(matching.job,{CURRENT_BASELINE_ID:'BASELINE-CURRENT',CURRENT_PRODUCT_ID:'PRODUCT-CURRENT'});
 observe('product-matches-current-lineage-baseline',matching,[],{artifacts:0,baselines:1,products:1});
 const mismatch=blank();mismatch.projectData.baselines.push(baseline('BASELINE-CURRENT'));const claimed=product('PRODUCT-CURRENT','BASELINE-CURRENT');claimed.fields.BASELINE_ID='BASELINE-OTHER';mismatch.projectData.products.push(claimed);Object.assign(mismatch.job,{CURRENT_BASELINE_ID:'BASELINE-CURRENT',CURRENT_PRODUCT_ID:'PRODUCT-CURRENT'});
 observe('product-claims-different-current-baseline',mismatch,['PRODUCT_BASELINE_CONFLICT'],{artifacts:0,baselines:1,products:1});
 const historical=blank(),oldScope={...currentScope,inputVersion:'INPUT-HISTORICAL'};historical.projectData.baselines.push(baseline('BASELINE-HISTORICAL',oldScope),baseline('BASELINE-CURRENT'));historical.projectData.products.push(product('PRODUCT-HISTORICAL','BASELINE-HISTORICAL',oldScope),product('PRODUCT-CURRENT','BASELINE-CURRENT'));Object.assign(historical.job,{CURRENT_BASELINE_ID:'BASELINE-CURRENT',CURRENT_PRODUCT_ID:'PRODUCT-CURRENT'});
 observe('historical-product-baseline-does-not-conflict',historical,[],{artifacts:0,baselines:1,products:1});
 return {scope:'Current-canonical contradiction reducer on explicit synthetic records; current duplicate artifact claims are injected corruption, not admitted storage or release proof',syntheticCanonicalFaultFixtures:true,actualAdmission:false,actualStorage:false,actualRelease:false,wholeClauseProof:false,cases:observations};
}
const canonicalContradictions=canonicalContradictionOracle(globalThis);
if(process.argv.includes('--canonical-contradictions-only')){
 console.log(JSON.stringify({canonicalContradictions},null,2));
 strictAssert(canonicalContradictions.cases.every(row=>row.status==='PASS'),'CANONICAL_CONTRADICTION_ORACLE: '+canonicalContradictions.cases.filter(row=>row.status!=='PASS').map(row=>row.caseId).join(', '));
 process.exit(0);
}
strictAssert(canonicalContradictions.cases.every(row=>row.status==='PASS'),'CANONICAL_CONTRADICTION_ORACLE: '+canonicalContradictions.cases.filter(row=>row.status!=='PASS').map(row=>row.caseId).join(', '));

const scope={inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-SET-v001',requirementsVersion:'REQUIREMENTS-v001',testSuiteVersion:'TEST-SUITE-v001',instructionVersion:'INSTRUCTION-v001',iterationId:'ITER-1',candidateId:'CAND-1'};
const p=core.createBlankState('JOB-ADJUDICATION-INVARIANT');Object.assign(p.job,{CURRENT_INPUT_VERSION:scope.inputVersion,CURRENT_SOURCE_SET_VERSION:scope.sourceSetVersion,CURRENT_REQUIREMENTS_VERSION:scope.requirementsVersion,CURRENT_TEST_SUITE_VERSION:scope.testSuiteVersion,CURRENT_INSTRUCTION_VERSION:scope.instructionVersion,CURRENT_ITERATION:scope.iterationId});engine.ensureShape(p);
p.projectData.requirements.push({id:'REQ-1',stage:4,active:true,scope,fields:{REQ_ID:'REQ-1',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}});
p.projectData.tests.push({id:'TEST-1',stage:6,active:true,scope,fields:{TEST_ID:'TEST-1',REQ_ID:'REQ-1',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'review',ARTIFACT_REQUIREMENTS:'NONE',PROCEDURE:'Compare exact controlled outcome.',EXPECTED_RESULT:'PASSED',FAILURE_CONDITION:'FAILED',EVIDENCE_TO_PRESERVE:'Canonical execution receipt',STATUS:'READY'},relationships:{REQ_ID:'REQ-1'}});
const test=p.projectData.tests[0];
function record(collection,fields={},extra={}){return {id:`${collection}-X`,stage:extra.stage??99,active:true,scope:{...scope,...(extra.scope||{})},fields:{...fields},relationships:extra.relationships||{},evidenceRefs:extra.evidenceRefs||[],rawResponseId:extra.rawResponseId,sourceProposalId:extra.sourceProposalId,completionState:extra.completionState};}
function notSatisfied(collection,row,controlling=test){const result=engine.evaluateResultConsistency(collection,row,controlling,p);assert(result.determination!=='SATISFIED',`${collection} contradictory/missing evidence state was accepted`);return result;}
const cases=[
 ['verification',record('verification',{REQ_ID:'REQ-1',RUN_ID:'RUN-X',TEST_ID:'TEST-1',OBSERVED_RESULT:'FAILED',EXPECTED_RESULT:'PASSED',VERIFIER_CONTEXT_ID:'CTX-X',DETERMINATION:'SATISFIED'})],
 ['deterministicResults',record('deterministicResults',{TEST_ID:'TEST-1',ACTUAL_RESULT:'FAILED',EXPECTED_RESULT:'PASSED',DETERMINATION:'SATISFIED'})],
 ['meaningResults',record('meaningResults',{TEST_ID:'TEST-1',OBSERVED_MEANING:'WRONG',REQUIRED_MEANING:'RIGHT',EVIDENCE_BASED_COMPARISON:'FAILED',DETERMINATION:'SATISFIED'})],
 ['adversarialResults',record('adversarialResults',{TEST_ID:'TEST-1',ACTUAL_RESULT:'FAILED',DETERMINATION:'SATISFIED',SEVERITY:'MAJOR'})],
 ['representationInspections',record('representationInspections',{ARTIFACT_ID:'ART-X',OBSERVATIONS:'defect present',RENDERING_OPENING_EVIDENCE:'opened',DETERMINATION:'SATISFIED'})],
 ['preflightRecords',record('preflightRecords',{MULTIPLE_INTERPRETATIONS:'material ambiguity',OBJECTIVELY_VERIFIABLE:'TRUE',RESPONSIBLE_OPERATION_ASSIGNED:'TRUE',ORDER_CLEAR:'TRUE',FAILURE_BEHAVIOR_DEFINED:'TRUE',TRACEABILITY:'TRUE',DETERMINATION:'SATISFIED'})],
 ['confirmationRecords',record('confirmationRecords',{SOURCE_ITERATION_ID:'ITER-0',CONFIRMATION_ITERATION_ID:'ITER-1',ZERO_MATERIAL_CHANGES:'FALSE',NEW_DEFECTS:'1',DETERMINATION:'SATISFIED'})],
 ['processAudits',record('processAudits',{PROCESS_DETERMINATION:'SATISFIED',UNAUTHORIZED_MODIFICATION:'YES',APPROVED_INPUTS_VS_ACTUAL:'MATCH',APPROVED_INSTRUCTION_VS_ACTUAL:'MATCH',APPROVED_TOOLS_VS_ACTUAL:'MATCH',REQUIRED_TESTS_VS_EXECUTED:'MATCH',CHAIN_OF_CUSTODY:'COMPLETE',PROCESS_DEFECTS:'NONE',BLOCKERS:'NONE'})],
 ['productAudits',record('productAudits',{PRODUCT_DETERMINATION:'SATISFIED',VALIDATOR_RESULTS:'FAILED',MEANING_VERIFICATION_RESULTS:'SATISFIED',PRODUCT_DEFECTS:'NONE',BLOCKERS:'NONE'})],
 ['products',record('products',{STATUS:'COMPLETED',FAILURES:'FAILED',DEVIATIONS:'NONE'},{completionState:'COMPLETED'})],
 ['regressionExecutions',record('regressionExecutions',{REG_ID:'REG-1',PHASE:'POST_CORRECTION',RESULT:'SATISFIED'})],
 ['failureTests',record('failureTests',{EXECUTION_OUTCOME:'REJECTED_INVALID',ACTUAL_RESULT:'REJECTED',EXPECTED_REJECTION:'REJECT'})]
];
for(const [collection,row] of cases)notSatisfied(collection,row,collection==='products'||collection==='processAudits'||collection==='productAudits'||collection==='confirmationRecords'||collection==='regressionExecutions'||collection==='failureTests'?null:test);

// Claimed success can expose a contradiction, but can never establish success without the application's evidence contract.
for(const [collection,row] of cases){if(collection==='products'||collection==='regressionExecutions'||collection==='failureTests')continue;const claim=collection==='processAudits'?row.fields.PROCESS_DETERMINATION:collection==='productAudits'?row.fields.PRODUCT_DETERMINATION:row.fields.DETERMINATION;if(String(claim||'').toUpperCase()==='SATISFIED'){const contradictions=engine.detectCurrentContradictions({...p,projectData:{...p.projectData,[collection]:[row]}});assert(Array.isArray(contradictions),`${collection} contradiction scan failed`);}}

// Stage 25 requires explicit coverage inventories even when a class is empty.
// The same actual shared parser owns effective determination and stage totals.
function representationCoverageOracle(runtime){
 const e=runtime.closedLoopWorkflowEngine,c=runtime.closedLoopCore,h=runtime.closedLoopHash,s=runtime.closedLoopWorkflowSchema,scope={inputVersion:'INPUT-REP',sourceSetVersion:'SOURCE-REP',requirementsVersion:'REQUIREMENTS-REP',testSuiteVersion:'TESTS-REP',instructionVersion:'INSTRUCTION-REP',iterationId:'ITER-REP',productId:'PRODUCT-REP'};
 const project=c.createBlankState('JOB-REPRESENTATION-INVENTORIES');Object.assign(project.job,{CURRENT_INPUT_VERSION:scope.inputVersion,CURRENT_SOURCE_SET_VERSION:scope.sourceSetVersion,CURRENT_REQUIREMENTS_VERSION:scope.requirementsVersion,CURRENT_TEST_SUITE_VERSION:scope.testSuiteVersion,CURRENT_INSTRUCTION_VERSION:scope.instructionVersion,CURRENT_ITERATION:scope.iterationId,CURRENT_PRODUCT_ID:scope.productId});e.ensureShape(project);
 const fixture={engine:e,schema:s},artifact=canonicalFixtureRecord(fixture,project,'artifacts',{FILENAME:'delivery.txt',SHA256:h.sha256Text('controlled product'),BYTE_SIZE:18,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'},{stage:21,scope}),artifactId=e.recordId(artifact,'artifacts'),evidenceRow=canonicalFixtureRecord(fixture,project,'evidenceRecords',{KIND:'REPRESENTATION_INSPECTION',AUTHORITY_TYPE:'INDEPENDENT_REVIEWER',DESCRIPTION:'Controlled maintained synthetic representation inspection.',CONTENT:'Controlled inspection evidence; no physical observation claimed.'},{stage:25,scope}),evidenceId=e.recordId(evidenceRow,'evidenceRecords');
 const full={requiredPageOrViewIds:['VIEW-1'],inspectedPageOrViewIds:['VIEW-1'],requiredPackagedFileIds:['FILE-1'],openedOrTestedPackagedFileIds:['FILE-1'],requiredTransformationIds:['TRANSFORM-1'],inspectedTransformationIds:['TRANSFORM-1'],observation:'Controlled representation observation.'},keys=Object.keys(full).filter(key=>key!=='observation'),empty={...Object.fromEntries(keys.map(key=>[key,[]])),observation:full.observation};
 const row=canonicalFixtureRecord(fixture,project,'representationInspections',{ARTIFACT_ID:artifactId,REQUIRED_BY_TRACE:'Controlled representation coverage',TRANSFORMATION_CHAIN:'Controlled transformation',TRANSFORMATION_TOOLS_VERSIONS:'NONE',RENDERING_OPENING_EVIDENCE:evidenceId,OBSERVATIONS:JSON.stringify(full),DETERMINATION:'SATISFIED',EVIDENCE:evidenceId},{stage:25,scope,relationships:{ARTIFACT_ID:artifactId},evidenceRefs:[evidenceId]}),observations=[];
 const exercise=(caseId,payload,valid,field=null)=>{
  row.fields.OBSERVATIONS=row.OBSERVATIONS=JSON.stringify(payload);e.refreshRecordHashes(row,'representationInspections');const effective=e.evaluateResultConsistency('representationInspections',row,null,project),aggregate=e.representationInspectionCoverage(project);
  strictAssert.equal(effective.determination,valid?'SATISFIED':'UNDETERMINED','STAGE25_INVENTORY_ORACLE: '+caseId+' effective determination.');strictAssert.equal(aggregate.complete,valid,'STAGE25_INVENTORY_ORACLE: '+caseId+' aggregate completion.');
  if(field){const expected='OBSERVATIONS.'+field+' must be an explicitly provided array.';strictAssert(effective.reasons.includes(expected),'STAGE25_INVENTORY_ORACLE: '+caseId+' did not cite its inventory violation.');strictAssert(aggregate.reasons.some(reason=>reason.endsWith(expected)),'STAGE25_INVENTORY_ORACLE: '+caseId+' aggregate did not cite its inventory violation.');}
  observations.push({caseId,expectedValid:valid,effectiveDetermination:effective.determination,aggregateComplete:aggregate.complete,reasons:effective.reasons});
 };
 exercise('explicit-full-coverage',full,true);exercise('explicit-empty-classes',empty,true);
 exercise('all-inventories-omitted',{observation:full.observation},false,keys[0]);
 for(const key of keys){const absent={...empty};delete absent[key];exercise('missing-'+key,absent,false,key);for(const [kind,value]of [['string','NONE'],['null',null],['object',{}]])exercise(kind+'-'+key,{...empty,[key]:value},false,key);}
 exercise('required-view-uninspected',{...full,inspectedPageOrViewIds:[]},false);exercise('observation-missing',Object.fromEntries(keys.map(key=>[key,[]])),false);
 for(const key of keys)for(const [kind,value]of [['nested-array',['VIEW-1']],['object',{toString:null,valueOf:null}],['number',7],['null',null],['blank',' ']]){exercise(kind+'-item-'+key,{...full,[key]:[value]},false);strictAssert(observations.at(-1).reasons.some(reason=>reason.includes('OBSERVATIONS.'+key+' items must be nonempty STRING')),'STAGE25_ITEM_TYPE_DIAGNOSTIC_ORACLE');}
 for(const [caseId,observation]of [['object-observation',{invented:'not text'}],['throwing-observation',{toString:null,valueOf:null}],['array-observation',['text']],['null-observation',null]]){exercise(caseId,{...full,observation},false);strictAssert(observations.at(-1).reasons.includes('OBSERVATIONS.observation must be a STRING.'),'STAGE25_OBSERVATION_TYPE_DIAGNOSTIC_ORACLE');}
 exercise('matching-nested-identities',{...full,requiredPageOrViewIds:[['VIEW-1']],inspectedPageOrViewIds:[['VIEW-1']]},false);
 return observations;
}
const representationInventories=representationCoverageOracle(globalThis);
const representationGuardFault=projectStoreRuntime({fault:{id:'stage25-required-inventory-guard-bypass',file:'workflow-engine.js',before:"const shapeIssues=schema.representationObservationShapeIssues(payload);",after:"const shapeIssues=[];"}});
strictAssert.throws(()=>representationCoverageOracle(representationGuardFault.runtime),/STAGE25_INVENTORY_ORACLE: all-inventories-omitted effective determination/,'The inventory guard fault must fail its coverage oracle after valid control setup.');
const representationVerificationObservation={checkId:'stage25.observation-effective-types',boundary:'Shared representation parser through effective determination and current inventory aggregate on declared synthetic records; no admission, real rendering or release claim',caseIds:representationInventories.map(row=>row.caseId),expected:{cases:64,satisfiedControls:2,undeterminedNegatives:62,inventoryGuardFaultDetected:true},observed:{cases:representationInventories.length,satisfiedControls:representationInventories.filter(row=>row.effectiveDetermination==='SATISFIED'&&row.aggregateComplete).length,undeterminedNegatives:representationInventories.filter(row=>row.effectiveDetermination==='UNDETERMINED'&&!row.aggregateComplete).length,inventoryGuardFaultDetected:true},passed:true};
strictAssert.deepEqual(representationVerificationObservation.observed,representationVerificationObservation.expected);strictAssert.equal(new Set(representationVerificationObservation.caseIds).size,64);console.log(JSON.stringify({verificationObservations:[representationVerificationObservation]}));
if(process.argv.includes('--representation-coverage-only')){console.log(JSON.stringify({representationInventories:'PASS',observations:representationInventories,inventoryGuardFaultDetected:true,basis:'MAINTAINED_SYNTHETIC_SCHEMA_FIXTURE_REAL_SHARED_COVERAGE_PARSER'},null,2));process.exit(0);}

// Trace integrity is fail-closed: missing evidence/identity/layer linkage cannot pass RCA or changeset validation.
const badRca=record('rootCauses',{DEFECT_ID:'DEFECT-X',LAYER_TRACE:'x',EARLIEST_DEFECTIVE_LAYER:'INSTRUCTION',ROOT_CAUSE:'claim',DOWNSTREAM_INVALIDATION:'17+'});assert(!engine.validateTraceIntegrity('RCA',badRca,p).valid,'Unresolved RCA trace passed');
const badChange=record('changes',{TRIGGERING_DEFECT_IDS:'DEFECT-X',RESPONSIBLE_LAYER:'INSTRUCTION',OLD_ARTIFACT_VERSION:'v1',EXACT_MODIFICATION:'x',NEW_ARTIFACT_VERSION:'v2',DOWNSTREAM_INVALIDATION:'17+',REQUIRED_RERUNS:'all'});assert(!engine.validateTraceIntegrity('CHANGESET',badChange,p).valid&&!engine.validateTraceIntegrity('CHANGE',badChange,p).valid,'Unresolved changeset trace passed');

// Release-grade independence requires application-established context or a canonical accepted external execution receipt; a naked verifier claim is insufficient.
assert(typeof engine.releaseVerificationTrust==='function','Release-grade verification trust evaluator is not exported');
const nakedVerification=record('verification',{REQ_ID:'REQ-1',RUN_ID:'RUN-X',TEST_ID:'TEST-1',VERIFIER_CONTEXT_ID:'EXTERNAL-CTX',OBSERVED_RESULT:'PASSED',EXPECTED_RESULT:'PASSED',DETERMINATION:'SATISFIED'},{stage:19});const trust=engine.releaseVerificationTrust(p,nakedVerification);assert(trust.determination!=='APPLICATION_ESTABLISHED','Self-asserted verifier identity became release-grade evidence');

// Specification 29.4 and scenarios 27-28. Human-owned authority comes only from
// how a record was created: the application's human-observation command, for
// this exact current test. No label or reference that an external response can
// supply may stand in for it, so each such claim must fail before the command.
function humanObservationAuthorityOracle(runtime,humanTestFields){
 const e=runtime.closedLoopWorkflowEngine,c=runtime.closedLoopCore,check=(value,message)=>{if(!value)throw new Error(message);};
 const hp=c.createBlankState('JOB-HUMAN-OBSERVATION-AUTHORITY');Object.assign(hp.job,{CURRENT_INPUT_VERSION:'INPUT-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001',CURRENT_INSTRUCTION_VERSION:'INSTRUCTION-v001'});e.ensureShape(hp);hp.activeStage=22;
 // Rows are cloned by the engine under test so a fault runtime owns its own objects.
 const inspectionTest=(project,id)=>{const row=e.clone({id,stage:6,active:true,scope:e.currentScope(project),fields:{...humanTestFields,TEST_ID:id,REQ_ID:'REQ-1',FAILURE_CONDITION:'representation unacceptable',STATUS:'READY'},relationships:{REQ_ID:'REQ-1'}});project.projectData.tests.push(row);return row;};
 // The canonical shape response ingestion commits for an agent evidence item:
 // agent-owned fields, response provenance and no application source.
 const responseEvidence=(project,id,fields={})=>{const row=e.clone({id,stage:22,active:true,scope:e.currentScope(project),fields:{EVIDENCE_ID:id,KIND:'OBSERVATION',DESCRIPTION:'The agent reports that a human inspected the representation.',AUTHORITY_TYPE:'EXTERNAL_AGENT_RESPONSE',SOURCE_ID:'UNKNOWN',LOCATION:'response.json',CONTENT:'The operator opened and inspected the representation.',ATTACHMENT_ID:'UNKNOWN',SHA256:'UNKNOWN',STATUS:'PRESERVED',...fields},sourceProposalId:'PROPOSAL-HUMAN-CLAIM',rawResponseId:'RAW-HUMAN-CLAIM',temporaryKey:id});project.projectData.evidenceRecords.push(row);return row;};
 const inspectionSufficient=(project,controlling,evidenceId)=>e.evaluateEvidenceSufficiency(project,{test:controlling,result:e.clone({id:'RESULT-'+controlling.id,stage:22,active:true,scope:e.currentScope(project),fields:{TEST_ID:controlling.id,DETERMINATION:'SATISFIED',OBSERVED_RESULT:'representation acceptable',EXACT_EVIDENCE:evidenceId},relationships:{TEST_ID:controlling.id},evidenceRefs:[evidenceId]})}).sufficient;
 const inspected=inspectionTest(hp,'TEST-HUMAN'),otherInspection=inspectionTest(hp,'TEST-HUMAN-OTHER');
 for(const [caseId,fields]of [['authority-label',{AUTHORITY_TYPE:'HUMAN_OBSERVATION'}],['authority-label-case-and-space',{AUTHORITY_TYPE:' human_observation '}],['kind-label',{KIND:'HUMAN_OBSERVATION'}]])check(!inspectionSufficient(hp,inspected,responseEvidence(hp,'EVIDENCE-CLAIM-'+caseId,fields).id),'Agent-labelled human observation satisfied human inspection: '+caseId);
 const kindOnly=responseEvidence(hp,'EVIDENCE-CLAIM-kind-only',{KIND:'HUMAN_OBSERVATION'});delete kindOnly.fields.AUTHORITY_TYPE;
 check(!inspectionSufficient(hp,inspected,kindOnly.id),'Agent-labelled human observation satisfied human inspection: kind-only');
 const unbound=responseEvidence(hp,'EVIDENCE-UNBOUND-HUMAN');unbound.source='HUMAN_OBSERVATION';
 check(!inspectionSufficient(hp,inspected,unbound.id),'A human observation that the inspection command did not record for this test satisfied human inspection');
 const reported=responseEvidence(hp,'EVIDENCE-AGENT-REPORT');
 check(!inspectionSufficient(hp,inspected,reported.id),'Human inspection was sufficient before the human observation was recorded');
 const observed=e.recordHumanInspectionEvidence(hp,{testId:'TEST-HUMAN',observation:'The operator opened and inspected the representation.',evidenceDescription:'Inspected on the operator device.',operatorLabel:'VERIFY'});
 strictAssert.deepEqual(JSON.parse(JSON.stringify({source:observed.source,testId:observed.humanInspectionTestId,authority:observed.humanAuthority})),{source:'HUMAN_OBSERVATION',testId:'TEST-HUMAN',authority:{operatorLabel:'VERIFY',identityAssurance:'SELF_ASSERTED'}});
 strictAssert.equal(hp.projectData.history.filter(event=>event.type==='HUMAN_INSPECTION_OBSERVATION_RECORDED'&&event.testId==='TEST-HUMAN'&&event.evidenceId===observed.id).length,1);
 check(inspectionSufficient(hp,inspected,reported.id),'Human-owned observation did not repair human-inspection sufficiency');
 check(inspectionSufficient(hp,inspected,observed.id),'Citing the recorded human observation for its own current test broke human-inspection sufficiency');
 // A recorded observation cannot be re-attributed by citing its identity.
 check(!inspectionSufficient(hp,otherInspection,observed.id),'A human observation recorded for another test satisfied human inspection');
 const later=e.clone(hp);later.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v002';later.projectData.tests=[];
 check(!inspectionSufficient(later,inspectionTest(later,'TEST-HUMAN'),observed.id),'A human observation recorded in an earlier scope satisfied the current human inspection');
}

// Evidence-authority regressions: each invalid state must fail, then a repaired state must pass.
{
 const req=p.projectData.requirements[0];
 const byteTest=record('tests',{TEST_TYPE:'BYTE_IDENTITY',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'independent byte verifier',ARTIFACT_REQUIREMENTS:'exact product bytes',PROCEDURE:'Compare exact artifact bytes and SHA-256.',EXPECTED_RESULT:'identical bytes',EVIDENCE_TO_PRESERVE:'application-verified byte identity'});
 const proseOnlyByte=record('verification',{EXACT_EVIDENCE:'An agent claims the byte hash matches.'});
 let byteEvidence=engine.evaluateEvidenceSufficiency(p,{requirement:req,test:byteTest,result:proseOnlyByte});
 assert(!byteEvidence.sufficient&&byteEvidence.requiredEvidenceClasses.includes('APPLICATION_VERIFIED_BYTES'),'Prose or a claimed hash satisfied a byte-authority proposition');
 // This fixture is synthetic evidence. Its byte-authority control must still
 // cross the actual storage/readback boundary; a metadata availability claim
 // cannot stand in for the application-observed custody required by §§17.6,25.
 const byteBlob=new Blob(['Controlled exact product bytes'],{type:'application/octet-stream'}),artifactId=artifactFixtureId(engine,p,'BYTE-AUTHORITY'),digest=await hash.sha256Bytes(byteBlob);
 engine.registerArtifactBytes(p,{stage:22,artifactId,filename:'product.bin',mediaType:byteBlob.type,byteSize:byteBlob.size,sha256:digest});
 p.projectData.evidenceRecords.push({id:'EVIDENCE-BYTE',stage:22,active:true,scope:{...scope},fields:{EVIDENCE_ID:'EVIDENCE-BYTE',KIND:'BYTE_HASH',AUTHORITY_TYPE:'APPLICATION',DESCRIPTION:'Synthetic application-computed byte identity fixture.',CONTENT:'Verified exact bytes and SHA-256.',ATTACHMENT_ID:artifactId},relationships:{ATTACHMENT_ID:artifactId}});
 const verifiedByte=record('verification',{EXACT_EVIDENCE:'EVIDENCE-BYTE'},{evidenceRefs:['EVIDENCE-BYTE']});
 assert(!engine.evaluateEvidenceSufficiency(p,{requirement:req,test:byteTest,result:verifiedByte}).sufficient,'Metadata-only byte availability satisfied a byte-authority proposition');
 const byteStore=await bindArtifactFixture([]);await byteStore.putArtifact({artifactId,jobId:p.job.JOB_ID,filename:'product.bin',mediaType:byteBlob.type,blob:byteBlob});
 const stored=await byteStore.getArtifact(artifactId);strictAssert.equal(stored.jobId,p.job.JOB_ID);strictAssert.equal(stored.byteSize,byteBlob.size);strictAssert.equal(await hash.sha256Bytes(stored.blob),digest);
 byteEvidence=engine.evaluateEvidenceSufficiency(p,{requirement:req,test:byteTest,result:verifiedByte});
 assert(byteEvidence.sufficient,'Application-verified byte evidence did not repair byte-authority sufficiency');

 p.projectData.evidenceRecords.push({id:'EVIDENCE-MEANING',stage:23,active:true,scope:{...scope},fields:{EVIDENCE_ID:'EVIDENCE-MEANING',KIND:'MEANING_OBSERVATION',AUTHORITY_TYPE:'INDEPENDENT_REVIEWER',DESCRIPTION:'Independent meaning observation.',CONTENT:'Observed and compared the product meaning.'}});
 const meaningTest=record('tests',{TEST_TYPE:'MEANING',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'independent meaning review',ARTIFACT_REQUIREMENTS:'NONE',PROCEDURE:'Compare required and observed meaning.',EXPECTED_RESULT:'meaning matches',EVIDENCE_TO_PRESERVE:'meaning comparison'});
 const incompleteMeaning=record('meaningResults',{PRODUCT_LOCATION:'section 1',REQUIRED_MEANING:'RIGHT',OBSERVED_MEANING:'WRONG',EVIDENCE_BASED_COMPARISON:''},{stage:23,evidenceRefs:['EVIDENCE-MEANING']});
 let meaningEvidence=engine.evaluateEvidenceSufficiency(p,{requirement:req,test:meaningTest,result:incompleteMeaning});
 assert(!meaningEvidence.sufficient&&meaningEvidence.requiredEvidenceClasses.includes('MEANING_COMPARISON'),'Incomplete meaning comparison satisfied semantic evidence');
 const completeMeaning=record('meaningResults',{PRODUCT_LOCATION:'section 1',REQUIRED_MEANING:'RIGHT',OBSERVED_MEANING:'RIGHT',EVIDENCE_BASED_COMPARISON:'The observed statement has the same controlling meaning.'},{stage:23,evidenceRefs:['EVIDENCE-MEANING']});
 meaningEvidence=engine.evaluateEvidenceSufficiency(p,{requirement:req,test:meaningTest,result:completeMeaning});
 assert(meaningEvidence.sufficient,'Complete evidence-backed meaning comparison did not repair semantic sufficiency');

 const humanTest=record('tests',{TEST_TYPE:'HUMAN_INSPECTION',EXECUTION_MODE:'HUMAN_INSPECTION',REQUIRED_CAPABILITY:'human observation',ARTIFACT_REQUIREMENTS:'NONE',PROCEDURE:'A human opens and inspects the representation.',EXPECTED_RESULT:'representation acceptable',EVIDENCE_TO_PRESERVE:'human-owned observation'});
 const agentOnlyHuman=record('verification',{EXACT_EVIDENCE:'An agent claims a human inspected it.'});
 let humanEvidence=engine.evaluateEvidenceSufficiency(p,{requirement:req,test:humanTest,result:agentOnlyHuman});
 assert(!humanEvidence.sufficient&&humanEvidence.requiredEvidenceClasses.includes('HUMAN_OBSERVATION'),'Agent assertion substituted for human-owned inspection evidence');
 // The repaired state is the application's own human-observation command, never a
 // label or citation an external response can supply. Each fault row restores one
 // half of the earlier defect and must be caught by the same oracle.
 humanObservationAuthorityOracle(globalThis,humanTest.fields);
 for(const [id,before,after,expected]of [
  ['human-inspection-authority-label-admitted',"const human=humanEvidence.some(e=>{const content=","const human=evidence.some(e=>{if(upper(e?.source||recordValue(e,'AUTHORITY_TYPE')||recordValue(e,'KIND'))==='HUMAN_OBSERVATION')return true;const content=",/Agent-labelled human observation satisfied human inspection: authority-label/],
  ['human-inspection-cited-observation-admitted',"const human=humanEvidence.some(","const human=evidence.some(",/A human observation recorded for another test satisfied human inspection/]
 ]){
  strictAssert.equal(fs.readFileSync('workflow-engine.js','utf8').split(before).length,2,'HUMAN_OBSERVATION_AUTHORITY_FAULT_ANCHOR: '+id);
  const faulty=projectStoreRuntime({fault:{id,file:'workflow-engine.js',before,after},storageWorker:false});
  strictAssert.throws(()=>humanObservationAuthorityOracle(faulty.runtime,humanTest.fields),expected,'HUMAN_OBSERVATION_AUTHORITY_FAULT_NOT_DETECTED: '+id);
 }
}

// A release reduction over incomplete/contradictory canonical state can never ACCEPT.
const metrics=engine.releaseMetrics(p);assert(metrics.determination!=='ACCEPTED','Incomplete contradictory project released');

// Static lifetime guard: the release reducer must consume release-grade trust and the central adjudicator, not submitted favorable strings.
const source=fs.readFileSync('workflow-engine.js','utf8');assert(source.includes('releaseVerificationTrustFailures'),'releaseMetrics is not wired to release-grade verification trust');assert(source.includes('evaluateResultConsistency'),'Central result adjudication is missing');assert(source.includes('effectiveDetermination'),'Effective determination reducer is missing');assert(!source.includes("['SATISFIED','SUCCESS','PASSED'].includes(upper(recordValue(latest,'RESULT')))"),'Legacy regression success shortcut remains');
// Gate adjudication must not serialize the entire project on every recalculation stage.
const adjudicationHotPath=source.slice(source.indexOf('function adjudicatedClone(project){'),source.indexOf('\nfunction validateTraceIntegrity',source.indexOf('function adjudicatedClone(project){')));
assert(adjudicationHotPath&&!adjudicationHotPath.includes('clone(project)'),'Gate adjudication still deep-clones the entire project');
assert(adjudicationHotPath.includes('projectData:{...(project?.projectData||{})}'),'Gate adjudication does not use a shallow project-data view');
assert(adjudicationHotPath.includes('map(record=>clone(record))'),'Gate adjudication does not isolate only conclusion-bearing records before rewriting effective determinations');
for(const unrelated of ['rawResponses','generatedPrompts','history','responseProposals'])assert(!adjudicationHotPath.includes('copy.projectData['+JSON.stringify(unrelated)+']'),'Gate adjudication clones unrelated large provenance collection '+unrelated);

const proof={canonicalContradictions,representationInventories,inventoryGuardFaultDetected:true,semanticFalseAcceptanceInvariant:true,conclusionBearingCollections:cases.length,releaseGradeIndependence:true,traceIntegrity:true,centralAdjudication:true,byteAuthorityEvidenceRegression:true,meaningEvidenceRegression:true,humanInspectionEvidenceRegression:true};

// Capability names and human prose are claims, not capability readiness. A current canonical capability record repairs routing.
{
 const q=core.createBlankState('JOB-CAPABILITY-AFFIRMATION');engine.ensureShape(q);q.job.CURRENT_INPUT_VERSION='INPUT-v001';q.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v001';q.job.CURRENT_TEST_SUITE_VERSION='TEST-SUITE-v001';const s=engine.currentScope(q);q.projectData.requirements.push({id:'REQ-CAP',stage:4,active:true,scope:s,fields:{REQ_ID:'REQ-CAP',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}});q.projectData.tests.push({id:'TEST-CAP',stage:6,active:true,scope:s,fields:{TEST_ID:'TEST-CAP',REQ_ID:'REQ-CAP',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'SOLIDWORKS_IMPORT',ARTIFACT_REQUIREMENTS:'NONE',EVIDENCE_TO_PRESERVE:'import report',STATUS:'READY'},relationships:{REQ_ID:'REQ-CAP'}});let plan=engine.testExecutionPlan(q).items[0];assert(!plan.executableNow&&plan.operatorAction==='BLOCKED','Capability name alone established external tool availability');q.job.AVAILABLE_TOOLS='SOLIDWORKS_IMPORT';plan=engine.testExecutionPlan(q).items[0];assert(!plan.executableNow&&plan.operatorAction==='BLOCKED','Human AVAILABLE_TOOLS prose incorrectly established CAPABILITY_READY');const capabilityFields={CAPABILITY_ID:'CAPABILITY-SOLIDWORKS',CAPABILITY_CLAIM:'SOLIDWORKS_IMPORT',FRESHNESS_STATUS:'CURRENT',STATUS:'CURRENT',AUTHORIZED:true,PERMISSIONS_READY:true,INPUTS_TRANSFERABLE:true,ROUTE_USABLE:true,EVIDENCE_OBTAINABLE:true};q.projectData.externalCapabilities.push({id:'CAPABILITY-SOLIDWORKS',stage:6,active:true,scope:{inputVersion:q.job.CURRENT_INPUT_VERSION},fields:capabilityFields,...capabilityFields});plan=engine.testExecutionPlan(q).items[0];assert(plan.executableNow&&plan.operatorAction==='SEND_TO_TOOL_AGENT','Current canonical capability evidence did not restore routing');
}

const strengthenedSource=fs.readFileSync('workflow-engine.js','utf8');
assert(strengthenedSource.includes("NON_SATISFIED_EFFECTIVE_RESULT:"),'Stage 29 does not require effective result satisfaction');
assert(strengthenedSource.includes("RELEASE_NOT_ACCEPTED"),'Stage 29 does not require an accepted current release');
assert(strengthenedSource.includes("UNAUTHORIZED_ARTIFACT_IDENTITY:"),'Stage 29 explanation does not fail closed on unauthorized delivery identity');
assert(!strengthenedSource.includes("map(v=>upper(recordValue(v,'DETERMINATION')))"),'Stability diagnostics still consume submitted determinations');
console.log(JSON.stringify({...proof,affirmativeCapabilityAvailability:true,epistemicEvidenceChains:true,effectiveStability:true}));
// §29.13: invalid proof syntax must be rejected even when no observation exists.
for(const node of [{type:'LEAF',artifactId:'ARTIFACT-1'},{type:'LEAF',dependencyId:'DEP-1'},{type:'LEAF',testId:'TEST-1',observationId:'OBS-1'},{op:'LEAF',testId:'TEST-1'},{type:'ALL_OF',children:[]}]){
 const result=engine.evaluateProofExpression(core.createBlankState('JOB-PROOF-SYNTAX'),'PROP-1',node);
 if(result.reason==='EVALUATED')throw new Error('Out-of-language proof expression reached evaluation: '+JSON.stringify(node));
}
// A declared observation class cannot be supplied by an unsupported bare claim.
{const q=core.createBlankState('JOB-PROOF-EVIDENCE');engine.ensureShape(q);q.projectData.propositions.push({id:'PROP-E',active:true,fields:{PROPOSITION_ID:'PROP-E'}});q.projectData.observationRecords.push({id:'OBS-E',active:true,fields:{OBSERVATION_ID:'OBS-E',EPISTEMIC_BASIS:'SELF_ASSERTED',FRESHNESS_STATUS:'CURRENT'}});q.projectData.entailmentReviews.push({id:'ENT-E',active:true,fields:{OBSERVATION_ID:'OBS-E',TARGET_PROPOSITION_ID:'PROP-E',ACCEPTED_STATUS:'ACCEPTED',ACCEPTED_RELATION:'ESTABLISHES'}});const node={type:'LEAF',propositionId:'PROP-E',truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT'};assert(engine.evaluateProofExpression(q,'PARENT',node).truthValue==='UNKNOWN','Self-asserted observation acquired proof authority.');q.projectData.observationRecords[0].fields.EPISTEMIC_BASIS='EXTERNALLY_SUPPORTED';assert(engine.evaluateProofExpression(q,'PARENT',node).truthValue==='UNKNOWN','Observation without source evidence acquired proof authority.');}

// Independent truth-table vectors for all three operators. Each complete
// expression and its explicit timing is reviewed through production intake.
{
 const schema=closedLoopWorkflowSchema,runtime={engine,schema,prompts:closedLoopPromptEngine,ingestion:closedLoopResponseIngestion};
 const q=core.createBlankState('JOB-PROOF-TRUTH-TABLE');Object.assign(q.job,{CURRENT_INPUT_VERSION:scope.inputVersion,CURRENT_SOURCE_SET_VERSION:scope.sourceSetVersion,CURRENT_REQUIREMENTS_VERSION:scope.requirementsVersion,CURRENT_TEST_SUITE_VERSION:scope.testSuiteVersion});engine.ensureShape(q);
 const record=(family,fields,options={})=>canonicalFixtureRecord(runtime,q,family,fields,options),req=record('requirements',{MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}),subjects={};
 const observations={};
 const admitObservation=(label,subjectId,relation)=>{
  // Isolate the earlier-stage truth reducer; Stage 22 completion is a synthetic prerequisite, not tested here.
  const priorStages=engine.clone(q.stages),priorCurrentStage=q.job.CURRENT_STAGE;q.stages[22].status='COMPLETE';q.stages[22].gate={complete:true};
  const accepted=acceptPrerequisite(runtime,q,23,{records:{
   observationRecords:[recordProposal(schema,'observationRecords',{tempKey:'truth-observation-'+label,overrides:{EXTERNAL_OR_AGENT_OBSERVED_VALUE:'Synthetic truth-table observation '+label}})],
   entailmentReviews:[recordProposal(schema,'entailmentReviews',{tempKey:'truth-entailment-'+label,relationships:{OBSERVATION_ID:{tempKey:'truth-observation-'+label},TARGET_PROPOSITION_ID:{recordId:subjectId}},overrides:{ENTAILMENT_FINDING:relation}})]
  }});Object.assign(q,accepted.project);q.stages=priorStages;q.job.CURRENT_STAGE=priorCurrentStage;
  const observation=q.projectData.observationRecords.find(row=>row.temporaryKey==='truth-observation-'+label);
  const review=q.projectData.entailmentReviews.find(row=>row.temporaryKey==='truth-entailment-'+label);
  assert(engine.entailmentMetadataCurrent(q,review),'TRUTH_FIXTURE_ADMITTED_ENTAILMENT_ORACLE: '+label);
  observations[label]=observation.id;
 };
 const timing={VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:6,REQUIRED_BY_STAGE:6,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}};
 // Evidence is admitted after the prerequisite proof review below.
 for(const label of ['TRUE','FALSE','UNKNOWN']){
  const subject=record('propositions',{REQUIREMENT_ID:req.id,PROPOSITION_TEXT:label,STATUS:'CURRENT'},{relationships:{REQUIREMENT_ID:req.id}});subjects[label]=subject.id;
 }
 const leafFor=label=>({type:'LEAF',propositionId:subjects[label],truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT',proposedTiming:timing}),vectors=[];
 const add=(node,expected,label)=>{const parent=record('propositions',{REQUIREMENT_ID:req.id,PROPOSITION_TEXT:label,STATUS:'CURRENT'},{relationships:{REQUIREMENT_ID:req.id}});record('proofExpressions',{TARGET_PROPOSITION_ID:parent.id,PROPOSED_EXPRESSION:node,NORMALIZED_EXPRESSION:node,SEMANTIC_RATIONALE:'The exact operator combines independently preserved observations.'},{relationships:{TARGET_PROPOSITION_ID:parent.id}});vectors.push({node,expected,label,parentId:parent.id});return vectors.at(-1);};
 const pairs=[['TRUE','TRUE','TRUE','TRUE'],['TRUE','FALSE','FALSE','TRUE'],['TRUE','UNKNOWN','UNKNOWN','TRUE'],['FALSE','FALSE','FALSE','FALSE'],['FALSE','UNKNOWN','FALSE','UNKNOWN'],['UNKNOWN','UNKNOWN','UNKNOWN','UNKNOWN']];
 for(const [a,b,all,any]of pairs)for(const inputs of [[a,b],[b,a]])for(const [type,expected]of [['ALL_OF',all],['ANY_OF',any]])add({type,children:inputs.map(leafFor)},expected,type+' '+inputs);
 for(const [inputs,expected]of [[['TRUE','TRUE','UNKNOWN'],'TRUE'],[['TRUE','FALSE','FALSE'],'FALSE'],[['TRUE','UNKNOWN','FALSE'],'UNKNOWN'],[['UNKNOWN','UNKNOWN','UNKNOWN'],'UNKNOWN'],[['FALSE','FALSE','UNKNOWN'],'FALSE']])add({type:'AT_LEAST_K',k:2,children:inputs.map(leafFor)},expected,'Threshold '+inputs);
 const single=add(leafFor('TRUE'),'TRUE','Single current observation');
 for(let n=1;n<=5;n++){q.stages[n].status='COMPLETE';q.stages[n].gate={complete:true};}reviewProofFixture(runtime,q);
 // Synthetic downstream prerequisites only; no product execution or stage completion proof.
 const baseline=record('baselines',{STATUS:'FROZEN'});q.job.CURRENT_BASELINE_ID=baseline.id;
 const product=record('products',{BASELINE_ID:baseline.id,PRODUCT_VERSION:'TRUTH-PRODUCT-v1',STATUS:'COMPLETED'},{relationships:{BASELINE_ID:baseline.id}});q.job.CURRENT_PRODUCT_ID=product.id;q.job.CURRENT_PRODUCT_VERSION='TRUTH-PRODUCT-v1';
 for(const [label,relation]of [['TRUE','ESTABLISHES'],['FALSE','REFUTES']])admitObservation(label,subjects[label],relation);
 q.job.CURRENT_STAGE='STAGE 06';
 for(const v of vectors){assert(engine.deriveLeafTimingSchedule(q,v.parentId).resolved,'Truth table fixture omitted its reviewed timing.');assert(engine.evaluateProofExpression(q,v.parentId,v.node).truthValue===v.expected,v.label+' truth table failed.');}
 // Remove one required admission/derivation component while keeping the reviewed timing intact.
 // Restoring the exact original component must restore TRUE, without changing the production guard.
 const admittedEntailmentControls=[];
 const trueReview=q.projectData.entailmentReviews.find(row=>row.temporaryKey==='truth-entailment-TRUE');
 for(const fault of ['accepted-change','raw-response','accepted-proposal','derivation-receipt']){
  const altered=engine.clone(q),review=altered.projectData.entailmentReviews.find(row=>row.id===trueReview.id);
  let restore;
  if(fault==='derivation-receipt'){const saved=review.derivationReceipt;delete review.derivationReceipt;restore=()=>{review.derivationReceipt=saved;};}
  else{const [family,key,id]=fault==='accepted-change'?['acceptedChanges','proposalId',review.sourceProposalId]:fault==='raw-response'?['rawResponses','rawResponseId',review.rawResponseId]:['responseProposals','proposalId',review.sourceProposalId],saved=altered.projectData[family];altered.projectData[family]=saved.filter(row=>row[key]!==id);restore=()=>{altered.projectData[family]=saved;};}
  assert(engine.deriveLeafTimingSchedule(altered,single.parentId).resolved,'TRUTH_FIXTURE_FAULT_TIMING_UNCHANGED_ORACLE: '+fault);
  assert(!engine.entailmentMetadataCurrent(altered,review),'TRUTH_FIXTURE_MISSING_PROVENANCE_ORACLE: '+fault);
  assert(engine.evaluateProofExpression(altered,single.parentId,single.node).truthValue==='UNKNOWN','TRUTH_FIXTURE_UNADMITTED_UNKNOWN_ORACLE: '+fault);
  restore();assert(engine.entailmentMetadataCurrent(altered,review),'TRUTH_FIXTURE_RESTORED_PROVENANCE_ORACLE: '+fault);
  assert(engine.evaluateProofExpression(altered,single.parentId,single.node).truthValue==='TRUE','TRUTH_FIXTURE_RESTORED_TRUTH_ORACLE: '+fault);
  admittedEntailmentControls.push({fault,without:'UNKNOWN',restored:'TRUE'});
 }
 const reviewedAll=vectors.find(v=>v.node.type==='ALL_OF'&&v.expected==='FALSE'&&v.node.children.some(leaf=>leaf.propositionId===subjects.TRUE));
 const substituted={...reviewedAll.node,type:'ANY_OF'};
 assert(engine.evaluateProofExpression(q,reviewedAll.parentId,substituted).truthValue==='UNKNOWN','REVIEWED_EXPRESSION_IDENTITY_ORACLE: an unreviewed operator acquired the reviewed parent schedule.');
 assert(engine.evaluateStageProofTruth(q,reviewedAll.parentId,substituted,6)==='UNKNOWN','REVIEWED_EXPRESSION_IDENTITY_ORACLE: stage proof accepted an unreviewed operator.');
 const observation=q.projectData.observationRecords.find(row=>row.id===observations.TRUE);
 const expectUnknown=label=>assert(engine.evaluateProofExpression(q,single.parentId,single.node).truthValue==='UNKNOWN',label);
 observation.fields.FRESHNESS_STATUS='EXPIRED';expectUnknown('Expired observation supplied proof.');observation.fields.FRESHNESS_STATUS='CURRENT';
 observation.fields.EPISTEMIC_BASIS='SELF_ASSERTED';expectUnknown('Self-asserted observation supplied proof.');observation.fields.EPISTEMIC_BASIS='EXTERNALLY_SUPPORTED';
 const preserved=observation.evidenceRefs;observation.evidenceRefs=[];expectUnknown('Missing source evidence supplied proof.');observation.evidenceRefs=preserved;
 const provenance=observation.fields.RAW_OR_NATIVE_PROVENANCE;observation.fields.RAW_OR_NATIVE_PROVENANCE='';expectUnknown('Missing observation provenance supplied proof.');observation.fields.RAW_OR_NATIVE_PROVENANCE=provenance;
 assert(engine.evaluateProofExpression(q,single.parentId,single.node).truthValue==='TRUE','Restored valid current evidence did not restore proof.');
 admitObservation('CONTRADICTION',subjects.TRUE,'REFUTES');
 assert(engine.entailmentMetadataCurrent(q,q.projectData.entailmentReviews.find(row=>row.id===trueReview.id)),'TRUTH_FIXTURE_CONTRADICTION_PRIOR_SUPPORT_ORACLE');
 assert(engine.deriveLeafTimingSchedule(q,single.parentId).resolved,'TRUTH_FIXTURE_CONTRADICTION_TIMING_ORACLE');
 expectUnknown('Contradictory sufficient observations supplied proof.');
 const withoutContradiction=engine.clone(q);withoutContradiction.projectData.entailmentReviews=withoutContradiction.projectData.entailmentReviews.filter(row=>row.temporaryKey!=='truth-entailment-CONTRADICTION');
 assert(engine.evaluateProofExpression(withoutContradiction,single.parentId,single.node).truthValue==='TRUE','TRUTH_FIXTURE_CONTRADICTION_REMOVAL_RESTORES_TRUTH_ORACLE');
 const cycle={type:'ALL_OF',children:[]};cycle.children.push(cycle);assert(!engine.validateProofExpression(cycle).valid,'Cyclic object graph entered proof normalization.');let deep=leafFor('UNKNOWN');for(let i=0;i<34;i++)deep={type:'ALL_OF',children:[deep]};assert(!engine.validateProofExpression(deep).valid,'Proof depth limit was ignored.');
 const obligation=record('proofObligations',{PROPOSITION_ID:single.parentId}),prerequisite={type:'LEAF',proofObligationId:obligation.id,truthExtraction:'PROOF_OBLIGATION',evidenceClasses:['ACCEPTED_PROOF_REVIEW'],scopeBinding:'CURRENT'};assert(!engine.validateProofExpression(prerequisite,{project:q,targetPropositionId:single.parentId}).valid,'Circular prerequisite proof was accepted.');
 console.log(JSON.stringify({closedProofTruthTables:true,vectors:vectors.length,currentEvidenceRequired:true,reviewedTimingRequired:true,proofCyclesAndResourceBounds:true,admittedEntailmentControls}));
}

const evidenceApiContract=await evidenceApiContractReport();assert(evidenceApiContract.passed,'EVIDENCE_API_CONTRACT_OWNING_CONTROLS_ORACLE');console.log(JSON.stringify({evidenceApiContractControls:'PASS',synthetic:true,actualBrowser:false,evidenceApiContract}));

const externalSystemSupport=await verifyExternalSystemSupport();console.log(JSON.stringify({externalSystemSupportControls:externalSystemSupport.status,externalSystemSupport}));strictAssert.equal(externalSystemSupport.status,'PASS','EXTERNAL_SYSTEM_SUPPORT_OWNING_ORACLE');

const stage22ExternalResultNormalization=verifyStage22ExternalResultNormalization({engine,core,schema:closedLoopWorkflowSchema,hash:closedLoopHash,ingestion:closedLoopResponseIngestion,prompts:closedLoopPromptEngine});console.log(JSON.stringify({stage22ExternalResultNormalization}));strictAssert.equal(stage22ExternalResultNormalization.stage22ExternalResultNormalization,'PASS','STAGE22_EXTERNAL_NORMALIZATION_OWNING_ORACLE');
