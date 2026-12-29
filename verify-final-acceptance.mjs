import {verifySourceSearchFixtureBudget} from './test-source-search-fixture-budget.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {visualBaselineFixture} from './test-fixtures.mjs';
import {verifyNormativeCatalogConsumers} from './test-normative-catalog-consumers.mjs';
import {verifyExternalNormativeProof} from './test-external-normative-proof.mjs';
import {verifyNormativeContextApplicability} from './test-normative-context-applicability.mjs';
import {createNormativeProofFixture} from './test-normative-proof-fixture.mjs';
import {executeEvidenceProducer} from './collect-verification-evidence.mjs';
import {verifyHistoricalNormativeProofSource} from './test-normative-proof-source.mjs';
import {applyExecutedEvidence,evaluateFullRequirementProof,coverageDeclarationSha256,validateFinalNormativeProof,readExecutedEvidence,validateExecutionReceipt,aggregateExecutedEvidence,readExecutionReceipt,readExecutionReceipts,evidenceFingerprint,observationsFromReports,sha} from './verification-evidence.mjs';
import {runtimePaths} from './verified-site.mjs';
import {evaluateFinalAcceptance,CORE_COVERAGE_KEYS,SECTION49_COVERAGE_KEYS,INFORMATIONAL_TRACE_KEYS,OWNER_ACCEPTANCE_AMENDMENT,CORE_ZERO_KEYS,SECTION49_ZERO_KEYS} from './final-acceptance.mjs';
// The gate that no longer requires every requirement to be individually proven may exist
// only together with the dated owner record it names. Resolved from this file, never
// from the working directory, so the disposable fixture scopes below cannot satisfy it.
{const record=fs.readFileSync(new URL('./'+OWNER_ACCEPTANCE_AMENDMENT.recordPath,import.meta.url));assert.equal(sha(record),OWNER_ACCEPTANCE_AMENDMENT.recordSha256,'OWNER_AMENDMENT_RECORD_ORACLE: the committed record differs from the digest the gate names');assert.ok(record.toString('utf8').includes('\n"Working deployed and accepted on my iPhone. I need my app working whatever it takes. If you can do it without proving every requirement then remove that from the spec and finish the app"\n'),'OWNER_AMENDMENT_RECORD_ORACLE: the owner\'s words are missing from the record');assert.deepEqual(Object.keys(OWNER_ACCEPTANCE_AMENDMENT),['amendmentId','recordPath','recordSha256']);}
// The report-consumer controls below own a genuine current full-v3 report,
// independently of the historical singleton's bounded proof producer.
async function finalRuntimeAdmissionReceipt({currentReceiptDirectory=process.env.CLOSED_LOOP_VERIFICATION_RECEIPTS,readReceipt=readExecutionReceipt,run=executeEvidenceProducer}={}){
 const suite='verify-test-runtime-v3.mjs';
 if(currentReceiptDirectory){
  const receipt=readReceipt(currentReceiptDirectory,suite);
  if(!receipt)throw new Error('EXECUTED_EVIDENCE_ORACLE: current runtime admission receipt is missing for '+suite+'; run '+suite+' before this consumer.');
  return receipt;
 }
 // Standalone operation retains the existing complete-owner fallback pattern.
 // A configured missing, stale or corrupt receipt never reaches this branch.
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'closed-loop-final-runtime-'));
 try{return await run(suite,{directory:path.join(directory,'receipts'),evidenceDirectory:path.join(directory,'children')});}
 finally{fs.rmSync(directory,{recursive:true,force:true});}
}
// Disposable publication fixture. This proves the gate, not a physical-device run.
const normativeContextApplicability=verifyNormativeContextApplicability();
const normativeFixture=createNormativeProofFixture();
process.on('exit',()=>normativeFixture.dispose());
const historicalProofSourceControls=verifyHistoricalNormativeProofSource(normativeFixture);
// Reuse the actual validated current full-v3 report. Mutations below test only
// its finite evidence consumer; they do not stand for additional runtime runs.
const runtimeAdmissionConsumerControls=[];
const runtimeReports=(await finalRuntimeAdmissionReceipt()).reports;
const runtimeAdmissionPassed=reports=>observationsFromReports('verify-test-runtime-v3.mjs',reports).find(row=>row.checkId==='test-ir.operation-registry-admission')?.passed;
assert.equal(runtimeAdmissionPassed(runtimeReports),true,'RUNTIME_ADMISSION_CONSUMER_CONTROL_ORACLE');
for(const [name,change]of [
 ['missing-report',report=>delete report.operationRegistryAdmission],
 ['missing-operation-case',report=>report.operationRegistryAdmission.negativeCases.pop()],
 ['false-operation-rejection',report=>report.operationRegistryAdmission.negativeCases[0].result='ACCEPTED'],
 ['missing-label-case',report=>report.operationRegistryAdmission.labelCases.pop()],
 ['invalid-capability-supported',report=>report.operationRegistryAdmission.capabilityCases[0].supported=true],
 ['missing-prior-exception',report=>report.operationRegistryAdmission.preFixExceptionCases.pop()],
 ['lost-prior-malformed-result',report=>report.operationRegistryAdmission.preFixMalformedResultCompletedExecution=0],
 ['missing-registered-operation',report=>report.operationRegistryAdmission.registeredOperationIds.pop()],
 ['changed-execution',report=>report.operationRegistryAdmission.executionTraceUnchanged=false],
 ['invalid-worker-launched',report=>report.operationRegistryAdmission.workerLaunches=1],
 ['missing-ingestion-case',report=>report.operationRegistryAdmission.ingestion.results.pop()],
 ['invalid-ingestion-accepted',report=>report.operationRegistryAdmission.ingestion.results.find(row=>row.mode==='CURRENT').result='ACCEPTED'],
 ['lost-raw-history',report=>report.operationRegistryAdmission.ingestion.originalRawHistoryPreserved=false],
 ['valid-envelope-blocked',report=>report.operationRegistryAdmission.ingestion.conformingEnvelopeStillValid=false]
]){
 const reports=structuredClone(runtimeReports);change(reports.find(report=>report.verifyTestRuntimeV3==='PASS'));
 assert.equal(runtimeAdmissionPassed(reports),false,'RUNTIME_ADMISSION_CONSUMER_ORACLE: '+name);assert.equal(runtimeAdmissionPassed(runtimeReports),true);runtimeAdmissionConsumerControls.push({case:name,consumerOnly:true,actualProducerRerun:false,result:'REJECTED',restored:'PASS'});
}
const commit=normativeFixture.fingerprint.sourceCommit,visual=visualBaselineFixture(projectStoreRuntime(),{commit});
const fixture={commit,workflow:'mobile-closed-loop/30',contractProfileId:'closed-loop-completion-profile/1',projectSchema:'closed-loop-project/3',responseSchema:'closed-loop-stage-response/3',stageCount:30,stagesCompleted:30,coverageMetrics:{},section49CoverageMetrics:{},section49ZeroCountMetrics:{},section49ZeroCountInvariantCount:26,section49ZeroCountInvariantViolations:0,deployedByteIdentity:true,localChromiumAcceptance:true,deployedChromiumAcceptance:true,jobResults:{test:'success',deploy:'success',live:'success'},dataRouteClosure:'PASS',infrastructureRouteClosure:'PASS',actualIPhoneSafariAcceptance:true,mobileAcceptanceResult:'ACCEPTED',physicalIPhoneJobResult:'success',mobileAcceptanceSourceCommit:commit,mobileAcceptanceDeploymentManifestDigest:'c'.repeat(64),mobileAcceptanceOrigin:'https://closed-loop-tracker.sjones-jones917.workers.dev',mobileAcceptanceBasePath:'/closed-loop-tracker/',mobileAcceptanceTargetId:'DISPOSABLE-TARGET',mobileAcceptanceEvidenceId:'DISPOSABLE-EVIDENCE',mobileAcceptanceTestProjectId:'DISPOSABLE-PROJECT',mobileAcceptancePerformer:'DISPOSABLE-PERFORMER',mobileAcceptanceSubmitter:'DISPOSABLE-SUBMITTER',mobileAcceptancePhysicalDeviceAssertion:true,mobileAcceptanceEvidenceBasis:'HUMAN_OBSERVATION',mobileAcceptanceChallenge:'d'.repeat(64)};
fixture.mobileAcceptanceDeploymentManifestDigest=visual.comparison.deploymentManifest.manifestDigest.digest;
// Owner amendment of 2026-11-13: the per-requirement trace figure is informational.
// The independent literal inventory below fixes the 34 metrics that remain mandatory,
// so the amendment removes exactly one acceptance condition and nothing else.
const mandatoryCoverageInventory=['fieldOwnershipCoverage','applicationDerivationCoverage','typedRelationshipCoverage','acceptedAgentValueExtractionCoverage','acceptedRelationshipProvenanceCoverage','currentScopeSelectorCoverage','exactReqRunTestCoverage','applicableCurrentRegressionSuccess','mandatoryEvidenceChainCoverage','releaseArtifactIdentityCoverage','stage01RawInputAccounting','stage01RequiredFileInspectionAccounting','stage01AcceptedSemanticMappingCoverage','stage04ObligationAccounting','mandatoryEvidenceSufficiencyCoverage','contractProfileMigrationCoverage','fieldRegistryCoverage','stageOperationRegistryCoverage','stageOperationScopeMatrixCoverage','durableObjectRegistryCoverage','fileFirstPromptByteIdentityCoverage','fileFirstResponseByteCaptureCoverage','attachmentSlotMappingCoverage','semanticReviewIndependenceCoverage','dueStageObligationCoverage','activationProofCoverage','testIrDagAndRegistryIdentityCoverage','closedMetricUniverseCoverage','deliveryCandidateIdentityCoverage','terminalCommandPrerequisiteCoverage','preDeliveryCheckpointCoverage','destinationBoundAuthorizationCoverage','actualIPhoneSafariAcceptanceCoverage','canonicalDeploymentOriginCoverage'];
assert.deepEqual([...CORE_COVERAGE_KEYS,...SECTION49_COVERAGE_KEYS],mandatoryCoverageInventory,'MANDATORY_METRIC_INVENTORY_ORACLE: a mandatory metric other than the amended trace figure changed');
assert.equal(CORE_COVERAGE_KEYS.length+SECTION49_COVERAGE_KEYS.length,34);
assert.deepEqual([...INFORMATIONAL_TRACE_KEYS],['normativeRequirementTraceCoverage'],'TRACE_INFORMATIONAL_AMENDMENT_ORACLE: informational inventory');
assert.equal(CORE_ZERO_KEYS.length+SECTION49_ZERO_KEYS.length,38);
for(const [group,keys] of [['coverageMetrics',CORE_COVERAGE_KEYS],['section49CoverageMetrics',SECTION49_COVERAGE_KEYS]])for(const key of keys){fixture[key]=1;fixture[group][key]={metricId:key,universeDefinition:'Two fixed disposable assertions',derivationVersion:'gate-fixture/1',scopeHash:commit,numerator:2,denominator:2,includedIds:[key+'-1',key+'-2'],excludedIds:[],evidenceReferences:['DISPOSABLE-EXECUTED-PROOF'],value:1,disposition:'SATISFIED'};}
for(const key of CORE_ZERO_KEYS)fixture[key]=0;for(const key of SECTION49_ZERO_KEYS)fixture.section49ZeroCountMetrics[key]=0;
fixture.section49CoverageMetrics.normativeRequirementTraceCoverage={};
const normalizedNormativeReport=applyExecutedEvidence(fixture,normativeFixture.evidence);
for(const name of ['executedVerificationEvidence','normativeRequirementTrace','fullRequirementProofs','normativeRequirementTraceCoverage','registryIdentities','testIrIdentities','specificationIdentity'])fixture[name]=normalizedNormativeReport[name];
fixture.section49CoverageMetrics.normativeRequirementTraceCoverage=normalizedNormativeReport.section49CoverageMetrics.normativeRequirementTraceCoverage;
const check=(r,v=visual)=>evaluateFinalAcceptance(r,{visualBaseline:v,baselineResourceGraph:{sourceCommit:v.sourceCommit,paths:runtimePaths},executedEvidence:normativeFixture.evidence});assert.equal(check(fixture).accepted,true);
const deploymentContractIdentityCases=[];
for(const [name,mutate]of [['missing-registries',r=>delete r.registryIdentities],['missing-test-ir-identities',r=>delete r.testIrIdentities],['changed-field-registry',r=>r.registryIdentities.field.digest='0'.repeat(64)],['changed-operation-registry',r=>r.testIrIdentities.operationRegistrySha256='0'.repeat(64)]]){const changed=structuredClone(fixture);mutate(changed);assert.equal(check(changed).accepted,false,'FINAL_DEPLOYMENT_CONTRACT_IDENTITY_ORACLE');assert.equal(check(fixture).accepted,true);deploymentContractIdentityCases.push(name);}
const changedProjection=applyExecutedEvidence(fixture,normativeFixture.evidence);changedProjection.registryIdentities.field.digest='0'.repeat(64);assert.equal(check(changedProjection).accepted,false,'FINAL_DEPLOYMENT_IDENTITY_REFERENCE_ISOLATION_ORACLE');assert.equal(check(fixture).accepted,true);deploymentContractIdentityCases.push('report-cannot-mutate-private-expected-identities');
// §46.2 identifies the specification's historical source object separately
// from this candidate. These assertions fail on the former omitted projection.
const specificationManifestPath='specification/closed-loop-specification-manifest.json',specificationManifestBytes=normativeFixture.withScope(()=>fs.readFileSync(specificationManifestPath)),specificationManifest=JSON.parse(specificationManifestBytes);
// Compare with independently pinned historical fixture bytes; the current atomic
// manifest/context consumer above remains a separate full-universe check.
assert.deepEqual(fixture.specificationIdentity,{manifestPath:specificationManifestPath,manifestSha256:sha(specificationManifestBytes),sourceCommit:specificationManifest.sourceCommit,sourcePath:'specification/closed-loop-reliability-controlling-implementation-specification.txt',sourceSha256:sha(normativeFixture.withScope(()=>fs.readFileSync('specification/closed-loop-reliability-controlling-implementation-specification.txt')))},'FINAL_SPECIFICATION_IDENTITY_PROJECTION_ORACLE');
assert.notEqual(fixture.commit,fixture.specificationIdentity.sourceCommit,'FINAL_SPECIFICATION_CANDIDATE_SEPARATION_ORACLE');
const specificationIdentityCases=['current-manifest-and-source-projection','specification-source-distinct-from-candidate'];
for(const [name,mutate]of [['missing-identity',r=>delete r.specificationIdentity],...Object.keys(fixture.specificationIdentity).map(key=>['missing-'+key,r=>delete r.specificationIdentity[key]]),['wrong-manifest-path',r=>r.specificationIdentity.manifestPath='specification/wrong.json'],['wrong-manifest-digest',r=>r.specificationIdentity.manifestSha256='0'.repeat(64)],['candidate-as-specification-source',r=>r.specificationIdentity.sourceCommit=r.commit],['wrong-source-path',r=>r.specificationIdentity.sourcePath='wrong.txt'],['wrong-source-digest',r=>r.specificationIdentity.sourceSha256='0'.repeat(64)]]){const changed=structuredClone(fixture);mutate(changed);assert.equal(check(changed).accepted,false,'FINAL_SPECIFICATION_IDENTITY_ORACLE: '+name);assert.equal(check(fixture).accepted,true);specificationIdentityCases.push(name);}
const changedSpecificationProjection=applyExecutedEvidence(fixture,normativeFixture.evidence);changedSpecificationProjection.specificationIdentity.sourceCommit='0'.repeat(40);assert.equal(check(changedSpecificationProjection).accepted,false,'FINAL_SPECIFICATION_IDENTITY_REFERENCE_ISOLATION_ORACLE');assert.equal(check(fixture).accepted,true);specificationIdentityCases.push('report-cannot-mutate-private-expected-specification');
normativeFixture.withScope(()=>{
 const saved=fs.readFileSync(specificationManifestPath),directory='.specification-identity-controls';fs.mkdirSync(directory);
 try{
  for(const [name,mutate]of [['malformed-manifest-schema',m=>m.schema='wrong'],['wrong-declared-source-path',m=>m.repositoryPath='wrong.txt'],['malformed-specification-commit',m=>m.sourceCommit='not-a-commit'],['wrong-declared-source-bytes',m=>m.sha256='0'.repeat(64)],['array-specification-commit',m=>m.sourceCommit=[m.sourceCommit]],['object-specification-commit',m=>m.sourceCommit={sourceCommit:m.sourceCommit}],['null-specification-commit',m=>m.sourceCommit=null]]){
   const manifest=JSON.parse(saved);mutate(manifest);fs.writeFileSync(specificationManifestPath,JSON.stringify(manifest));
   const fingerprint=evidenceFingerprint(),aggregate=aggregateExecutedEvidence(new Map(),fingerprint),file=directory+'/evidence.json';fs.writeFileSync(file,JSON.stringify({...aggregate,evidenceSha256:sha(aggregate)}));
   assert.throws(()=>readExecutedEvidence(file,fingerprint),/acceptance specification source identity is malformed or differs/,'SPECIFICATION_SOURCE_IDENTITY_READER_ORACLE: '+name);specificationIdentityCases.push(name);
   fs.writeFileSync(specificationManifestPath,saved);assert.equal(readExecutedEvidence(normativeFixture.evidencePath,normativeFixture.fingerprint).fingerprint.sourceInputsSha256,normativeFixture.fingerprint.sourceInputsSha256);
  }
 }finally{fs.writeFileSync(specificationManifestPath,saved);fs.rmSync(directory,{recursive:true,force:true});}
});

let mutationsDetected=0;
function reject(mutate,mutateVisual=null){const r=structuredClone(fixture),v=structuredClone(visual);mutate(r);mutateVisual?.(v);assert.equal(check(r,v).accepted,false,'Invalid publication fixture was accepted.');assert.equal(check(fixture).accepted,true,'Repair failed to restore progression.');mutationsDetected++;}
// The informational trace record may be incomplete, but it can never be absent,
// altered or misreported: all ten former mutations on it remain rejected.
for(const [group,keys] of [['coverageMetrics',CORE_COVERAGE_KEYS],['section49CoverageMetrics',SECTION49_COVERAGE_KEYS],['section49CoverageMetrics',INFORMATIONAL_TRACE_KEYS]])for(const key of keys){
  for(const mutation of [r=>delete r[group][key],r=>r[group][key].numerator=r[group][key].denominator-1,r=>r[group][key].denominator=0,r=>r[group][key].includedIds=[],r=>r[group][key].includedIds=[key+'-1',key+'-1'],r=>r[group][key].evidenceReferences=[],r=>r[group][key].disposition='BLOCKED',r=>r[key]=0.5,r=>r[group][key].value=0.5,r=>delete r[group][key].derivationVersion])reject(mutation);
}
for(const key of CORE_ZERO_KEYS){reject(r=>delete r[key]);reject(r=>r[key]=1);}
for(const key of SECTION49_ZERO_KEYS){reject(r=>delete r.section49ZeroCountMetrics[key]);reject(r=>r.section49ZeroCountMetrics[key]=1);}
for(const key of ['deployedByteIdentity','localChromiumAcceptance','deployedChromiumAcceptance','actualIPhoneSafariAcceptance','mobileAcceptancePhysicalDeviceAssertion'])reject(r=>r[key]=false);
for(const key of ['test','deploy','live'])reject(r=>r.jobResults[key]='skipped');
for(const key of ['mobileAcceptanceTargetId','mobileAcceptanceEvidenceId','mobileAcceptanceTestProjectId','mobileAcceptancePerformer','mobileAcceptanceSubmitter'])reject(r=>delete r[key]);
reject(r=>r.mobileAcceptanceSourceCommit='e'.repeat(40));reject(r=>r.mobileAcceptanceEvidenceBasis='SELF_ASSERTED');reject(r=>r.mobileAcceptanceChallenge='short');
reject(()=>{},v=>v.status='OPEN');reject(()=>{},v=>v.comparedCommit='e'.repeat(40));reject(()=>{},v=>v.evidenceReferences=[]);
// §39.18 tuple and authority counterexamples use the real final publication
// helper; disposable claims do not establish actual release/device approval.
for(const change of [v=>delete v.baseline,v=>delete v.baseline.VISUAL_BASELINE_ID,v=>v.baseline.viewports[0].promptBox.height='120px',v=>delete v.comparison,v=>v.comparison.baselineSha256='f'.repeat(64),v=>v.comparison.ignoredDynamicRegionIds=['UNKNOWN'],v=>delete v.authorityRecord,v=>v.authorityRecord.source='AGENT_REPORT',v=>v.authorityReceipt.type='AGENT_REPORT'])reject(()=>{},change);
for(const change of [v=>v.baseline.extension=JSON.parse('1e400'),v=>v.baseline.deploymentManifest.extension=JSON.parse('1e400'),v=>v.unknownExtension='\ud800'])reject(()=>{},change);
reject(r=>r.mobileAcceptanceDeploymentManifestDigest='f'.repeat(64));
// The formerly green summary cannot hide 1/2 detailed evidence.
reject(r=>{r.section49CoverageMetrics.stage01RawInputAccounting.numerator=1;r.section49CoverageMetrics.stage01RawInputAccounting.value=0.5;r.stage01RawInputAccounting=1;});

// The actual runtime producer above supports a disposable one-entry universe.
// These reviewed-declaration controls are helper counterexamples; they do not
// manufacture further producer executions or upgrade any repository binding.
const normativeProofCases=[];
const healthyProof=()=>normativeFixture.withScope(()=>evaluateFullRequirementProof(normativeFixture.requirement,[normativeFixture.binding],normativeFixture.observations,normativeFixture.fingerprint));
assert.equal(healthyProof().disposition,'CONFORMANT_PROVEN');
function rejectCoverage(name,change,expectedReason){
 const binding=structuredClone(normativeFixture.binding);change(binding);
 const proof=normativeFixture.withScope(()=>evaluateFullRequirementProof(normativeFixture.requirement,[binding],normativeFixture.observations,normativeFixture.fingerprint));
 assert.equal(proof.disposition,'UNKNOWN','NORMATIVE_COVERAGE_ORACLE: '+name);assert(proof.reasons.includes(expectedReason),'NORMATIVE_COVERAGE_REASON_ORACLE: '+name+' '+JSON.stringify(proof.reasons));assert.equal(healthyProof().disposition,'CONFORMANT_PROVEN');
 normativeProofCases.push({caseId:name,boundary:'Full-coverage declaration evaluator over actual validated producer observations',result:'REJECTED_FOR_EXPECTED_REASON',expectedReason,restored:'CONFORMANT_PROVEN'});
}
for(const [name,change,reason] of [
 ['partial-binding-remains-scoped',b=>delete b.fullCoverage,'NO_REVIEWED_FULL_COVERAGE_DECLARATION'],
 ['missing-independent-review',b=>delete b.fullCoverage.review,'MISSING_OR_STALE_COVERAGE_REVIEW'],
 ['stale-source',b=>b.fullCoverage.sourceLineSha256='0'.repeat(64),'COVERAGE_SOURCE_OR_REGISTRY_MISMATCH'],
 ['stale-owner',b=>b.fullCoverage.productionOwners[0].sha256='0'.repeat(64),'MISSING_OR_STALE_PRODUCTION_OWNER'],
 ['missing-owner',b=>b.fullCoverage.productionOwners=[],'MISSING_OR_STALE_PRODUCTION_OWNER'],
 ['missing-source-clause',b=>b.fullCoverage.obligations[0].sourceText='unknown operation','INCOMPLETE_SOURCE_OBLIGATION_DECOMPOSITION'],
 ['unresolved-source-obligation',b=>b.fullCoverage.unresolvedObligations=['Unproved condition'],'UNRESOLVED_COVERAGE_OBLIGATIONS'],
 ['wrong-check',b=>b.fullCoverage.obligations[0].checks.deterministic[0].checkId='test-ir.exact-integer','REQUIRED_CURRENT_ASSERTION_MISSING_OR_WRONG_PRODUCER'],
 ['wrong-producer',b=>b.fullCoverage.obligations[0].checks.deterministic[0].suite='verify.mjs','REQUIRED_CURRENT_ASSERTION_MISSING_OR_WRONG_PRODUCER'],
 ['different-evidence-kind',b=>b.fullCoverage.obligations[0].evidenceKinds=['EXECUTED_SCHEMA_METADATA_ASSERTIONS'],'REQUIRED_EVIDENCE_KIND_NOT_OBSERVED'],
 ['missing-mutation-applicability',b=>delete b.fullCoverage.obligations[0].nonapplicable.mutation,'REQUIRED_CHECK_ROLE_UNACCOUNTED'],
 ['missing-semantic-applicability',b=>delete b.fullCoverage.obligations[0].nonapplicable.semantic,'REQUIRED_CHECK_ROLE_UNACCOUNTED'],
 ...['ACTUAL_IPHONE_SAFARI','HUMAN_OBSERVATION','VERIFIED_EXTERNAL','LOCAL_AND_DEPLOYED_BROWSER'].map(kind=>['synthetic-cannot-prove-'+kind,b=>b.fullCoverage.obligations[0].evidenceKinds=[kind],['HUMAN_OBSERVATION','VERIFIED_EXTERNAL'].includes(kind)?'REQUIRED_EVIDENCE_KIND_NOT_OBSERVED':'UNSUPPORTED_REQUIRED_EVIDENCE_KIND'])
])rejectCoverage(name,change,reason);
for(const [name,change,reason] of [
 ['self-review',review=>review.reviewer.contextId=review.author.contextId,'INCOMPLETE_OR_SELF_COVERAGE_REVIEW'],
 ['review-not-performed',review=>review.reviewPerformed=false,'INCOMPLETE_OR_SELF_COVERAGE_REVIEW'],
 ['review-has-open-finding',review=>review.findings=['Missing counterexample'],'INCOMPLETE_OR_SELF_COVERAGE_REVIEW'],
 ['review-stale-helper-input',review=>review.reviewedInputs.push({path:'test-project-store-runtime.mjs',sha256:'0'.repeat(64)}),'COVERAGE_REVIEW_INPUT_CHANGED'],
 ['review-wrong-declaration',review=>review.declarationSha256='0'.repeat(64),'COVERAGE_REVIEW_BINDING_MISMATCH'],
 ['review-missing-catalog-source',review=>review.reviewedInputs=review.reviewedInputs.filter(row=>row.path!=='verification-evidence-catalog.mjs'),'COVERAGE_REVIEW_TEST_INPUT_MISMATCH'],
 ['review-missing-test-source',review=>review.reviewedInputs=review.reviewedInputs.filter(row=>row.path!=='verify-test-runtime-limits.mjs'),'COVERAGE_REVIEW_TEST_INPUT_MISMATCH']
]){
 const review=structuredClone(normativeFixture.review);change(review);const bytes=JSON.stringify(review),binding=structuredClone(normativeFixture.binding),fingerprint=structuredClone(normativeFixture.fingerprint);binding.fullCoverage.review.sha256=sha(bytes);fingerprint.inputSha256[normativeFixture.reviewPath]=sha(bytes);
 normativeFixture.withScope(()=>{const previous=fs.readFileSync(normativeFixture.reviewPath);try{fs.writeFileSync(normativeFixture.reviewPath,bytes);const proof=evaluateFullRequirementProof(normativeFixture.requirement,[binding],normativeFixture.observations,fingerprint);assert.equal(proof.disposition,'UNKNOWN');assert(proof.reasons.includes(reason),'NORMATIVE_REVIEW_ORACLE: '+name+' '+JSON.stringify(proof.reasons));}finally{fs.writeFileSync(normativeFixture.reviewPath,previous);}});
 normativeProofCases.push({caseId:name,boundary:'Retained review record and full-coverage evaluator; controlled fingerprint is a helper input, not a newly executed receipt',result:'REJECTED_FOR_EXPECTED_REASON',expectedReason:reason});
}
for(const [name,mutateObservation] of [['missing-required-case',rows=>rows.delete('test-ir.limits-unknown-operation')],['failed-required-case',rows=>rows.get('test-ir.limits-unknown-operation').passed=false]]){
 const observations=new Map(structuredClone([...normativeFixture.observations]));mutateObservation(observations);
 const proof=normativeFixture.withScope(()=>evaluateFullRequirementProof(normativeFixture.requirement,[normativeFixture.binding],observations,normativeFixture.fingerprint));assert.equal(proof.disposition,'UNKNOWN');assert(proof.reasons.includes('REQUIRED_CURRENT_ASSERTION_MISSING_OR_WRONG_PRODUCER'),'NORMATIVE_REQUIRED_CASE_ORACLE: '+name);assert.equal(healthyProof().disposition,'CONFORMANT_PROVEN');normativeProofCases.push({caseId:name,boundary:'Full-coverage observation consumer',result:'REJECTED_FOR_EXPECTED_REASON',restored:'CONFORMANT_PROVEN'});
}
const requiresPhysical=structuredClone(normativeFixture.requirement);requiresPhysical.requiredBrowserOrPhysicalDeviceProof=['ACTUAL_IPHONE_SAFARI'];const physicalProof=normativeFixture.withScope(()=>evaluateFullRequirementProof(requiresPhysical,[normativeFixture.binding],normativeFixture.observations,normativeFixture.fingerprint));assert.equal(physicalProof.disposition,'UNKNOWN');assert(physicalProof.reasons.includes('REQUIRED_BROWSER_OR_PHYSICAL_PROOF_NOT_ESTABLISHED_BY_SYNTHETIC_RECEIPTS'));normativeProofCases.push({caseId:'mandatory-manifest-physical-proof',boundary:'Requirement proof metadata consumer',result:'SYNTHETIC_RECEIPT_INSUFFICIENT'});
const withoutCheckedEvidence=evaluateFinalAcceptance(fixture,{visualBaseline:visual,baselineResourceGraph:{sourceCommit:visual.sourceCommit,paths:runtimePaths}});
assert(withoutCheckedEvidence.blockers.some(row=>row.code==='CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED'),'NORMATIVE_FINAL_GATE_ORACLE: numeric full coverage alone passed');
// Documented pre-fix equivalent: remove only the new receipt-proof guard while
// retaining the corrected visual/metric controls. This is the former numeric
// summary acceptance boundary, not a synthetic claim that the app was released.
const finalSource=fs.readFileSync(new URL('./final-acceptance.mjs',import.meta.url),'utf8'),proofGuard="  try{validateFinalNormativeProof(report,executedEvidence);}catch(error){fail('CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED','executedVerificationEvidence');blockers.at(-1).reason=String(error.message);}";
assert.equal(finalSource.split(proofGuard).length,2,'NORMATIVE_FINAL_FAULT_ANCHOR_ORACLE');
const formerFinalSource=finalSource.replace(proofGuard,'').replaceAll("'./verification-evidence.mjs'",JSON.stringify(new URL('./verification-evidence.mjs',import.meta.url).href)).replaceAll("'./visual-baseline-submission.mjs'",JSON.stringify(new URL('./visual-baseline-submission.mjs',import.meta.url).href));
const formerFinalGate=(await import('data:text/javascript;base64,'+Buffer.from(formerFinalSource).toString('base64'))).evaluateFinalAcceptance;
assert.equal(formerFinalGate(fixture,{visualBaseline:visual,baselineResourceGraph:{sourceCommit:visual.sourceCommit,paths:runtimePaths}}).accepted,true,'NORMATIVE_FINAL_PRE_FIX_ORACLE: former numeric-only admission was not reproduced');
normativeProofCases.push({caseId:'former-numeric-only-final-acceptance',boundary:'Actual final gate with only the new normative receipt guard removed; earlier publication-summary behavior equivalent',preFixAcceptedWithoutNormativeEvidence:true,postFixRejectedWithoutNormativeEvidence:true,otherPublicationControlsRetained:true});

assert.throws(()=>validateFinalNormativeProof(fixture,structuredClone(normativeFixture.evidence)),/unchanged revalidated/,'NORMATIVE_FINAL_GATE_ORACLE: arbitrary copied evidence was treated as revalidated');
const originalDisposition=normativeFixture.evidence.fullRequirementProofs.requirements[0].disposition;normativeFixture.evidence.fullRequirementProofs.requirements[0].disposition='UNKNOWN';assert.equal(check(fixture).accepted,false,'NORMATIVE_FINAL_GATE_ORACLE: post-validation mutation passed');normativeFixture.evidence.fullRequirementProofs.requirements[0].disposition=originalDisposition;assert.equal(check(fixture).accepted,true);
for(const mutate of [r=>r.commit='0'.repeat(40),r=>r.fullRequirementProofs.requirements=[],r=>r.fullRequirementProofs.normativeManifestSha256='0'.repeat(64),r=>r.executedVerificationEvidence.fingerprint.specificationSha256='0'.repeat(64),r=>r.section49CoverageMetrics.normativeRequirementTraceCoverage.includedIds=['UNREVIEWED'],r=>r.section49CoverageMetrics.normativeRequirementTraceCoverage.numerator=0])reject(mutate);
normativeFixture.withScope(()=>{const file='test-runtime.js',bytes=fs.readFileSync(file);try{fs.appendFileSync(file,'\n');assert.throws(()=>readExecutedEvidence(normativeFixture.evidencePath),/not the current source|stale source/,'NORMATIVE_STALE_RECEIPT_ORACLE');assert.throws(()=>validateFinalNormativeProof(fixture,normativeFixture.evidence),/source changed after/,'NORMATIVE_FINAL_FRESHNESS_ORACLE');}finally{fs.writeFileSync(file,bytes);}assert.equal(check(fixture).accepted,true);});
const corruptReceipt=structuredClone(normativeFixture.receipt);corruptReceipt.observations.find(row=>row.checkId==='test-ir.limits-unknown-operation').passed=false;delete corruptReceipt.receiptSha256;corruptReceipt.receiptSha256=sha(corruptReceipt);assert.throws(()=>validateExecutionReceipt(corruptReceipt,corruptReceipt.suite,normativeFixture.fingerprint),/assertions differ from actual executed report/,'NORMATIVE_CORRUPT_RECEIPT_ORACLE');
normativeProofCases.push({caseId:'actual-receipt-final-boundary',boundary:'Real runtime producer -> current receipt read -> source/manifest/ID proof -> final gate; exact source restore permits progress',actualProducerExecuted:true,missingCopiedMutatedEvidenceRejected:true,wrongCandidateOrUniverseRejected:true,staleSourceRejected:true,corruptReceiptRejected:true,restoredProgress:true,isolatedRequirementCount:1,realReleaseProof:false});
// Owner amendment of 2026-11-13 to the definition of done: individually proving
// every normative requirement is not an acceptance condition. The same fixture
// source is re-aggregated without its producer receipt, so its one requirement is
// honestly unproven (0 of 1). The gate must accept that report when every other
// condition holds, must publish the incomplete figure unchanged, must refuse any
// report that overstates it, and must still refuse each other condition.
// Omitting the receipt is only the device that makes this disposable trace
// incomplete: the other metrics here are the fixed disposable fixture values. A
// real run without receipts leaves those metrics UNKNOWN and stays blocked on them.
const traceAmendmentCases=[];
normativeFixture.withScope(()=>{
 const directory='.trace-informational-controls';fs.mkdirSync(directory);
 try{
  const aggregate=aggregateExecutedEvidence(new Map(),normativeFixture.fingerprint),file=directory+'/evidence.json';
  fs.writeFileSync(file,JSON.stringify({...aggregate,evidenceSha256:sha(aggregate)}));
  const incompleteEvidence=readExecutedEvidence(file,normativeFixture.fingerprint);
  assert.equal(incompleteEvidence.fullRequirementProofs.requirements.length,1);
  assert.equal(incompleteEvidence.fullRequirementProofs.requirements[0].disposition,'UNKNOWN','TRACE_INFORMATIONAL_FIXTURE_ORACLE: the requirement must be honestly unproven');
  const projected=applyExecutedEvidence(fixture,incompleteEvidence),incompleteReport=structuredClone(fixture);
  for(const name of ['executedVerificationEvidence','normativeRequirementTrace','fullRequirementProofs','normativeRequirementTraceCoverage','registryIdentities','testIrIdentities','specificationIdentity'])incompleteReport[name]=structuredClone(projected[name]);
  incompleteReport.section49CoverageMetrics.normativeRequirementTraceCoverage=structuredClone(projected.section49CoverageMetrics.normativeRequirementTraceCoverage);
  const metric=incompleteReport.section49CoverageMetrics.normativeRequirementTraceCoverage;
  assert.deepEqual([metric.numerator,metric.denominator,metric.value,metric.disposition,metric.fullClauseConformanceEstablished,metric.acceptanceCondition,incompleteReport.normativeRequirementTraceCoverage],[0,1,null,'UNKNOWN',false,false,null],'TRACE_INFORMATIONAL_REPORT_ORACLE: the published figure is not the honest incomplete figure');
  const gate=(r,v=visual,evidence=incompleteEvidence)=>evaluateFinalAcceptance(r,{visualBaseline:v,baselineResourceGraph:{sourceCommit:v.sourceCommit,paths:runtimePaths},executedEvidence:evidence});
  const accepted=gate(incompleteReport);
  assert.equal(accepted.accepted,true,'TRACE_INFORMATIONAL_AMENDMENT_ORACLE: an unproven per-requirement trace blocked acceptance: '+JSON.stringify(accepted.blockers));
  assert.deepEqual(accepted.informationalTrace,{metricId:'NORMATIVE_REQUIREMENT_TRACE_COVERAGE',acceptanceCondition:false,boundToRevalidatedEvidence:true,numerator:0,denominator:1,disposition:'UNKNOWN',everyRequirementIndividuallyProven:false},'TRACE_INFORMATIONAL_REPORT_ORACLE: the gate result claims more than the evidence');
  assert.equal(check(fixture).informationalTrace.everyRequirementIndividuallyProven,true);assert.equal(check(fixture).informationalTrace.acceptanceCondition,false);
  traceAmendmentCases.push('incomplete-trace-accepted-when-every-other-condition-holds','incomplete-figure-published-unchanged-and-not-claimed-proven','complete-trace-still-reported-as-informational');
  // No report may ride on evidence it was not derived from, in either direction.
  for(const [name,result] of [['complete-claim-on-incomplete-evidence',gate(fixture)],['incomplete-report-on-other-evidence',gate(incompleteReport,visual,normativeFixture.evidence)],['missing-evidence',gate(incompleteReport,visual,null)],['copied-unvalidated-evidence',gate(incompleteReport,visual,structuredClone(incompleteEvidence))]]){
   assert.equal(result.accepted,false,'TRACE_INFORMATIONAL_BINDING_ORACLE: '+name);assert(result.blockers.some(row=>row.code==='CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED'),'TRACE_INFORMATIONAL_BINDING_ORACLE: '+name);
   assert.deepEqual([result.informationalTrace.boundToRevalidatedEvidence,result.informationalTrace.numerator,result.informationalTrace.everyRequirementIndividuallyProven],[false,null,false],'TRACE_INFORMATIONAL_BINDING_ORACLE: unbound figure echoed '+name);traceAmendmentCases.push(name);
  }
  // Every other blocker of the gate, one named counterexample each, on the
  // accepted incomplete-trace report. The exercised code set must be complete.
  const exercised=new Set();
  const refuse=(name,code,mutate,mutateVisual=null)=>{
   const r=structuredClone(incompleteReport),v=structuredClone(visual);mutate(r);mutateVisual?.(v);const result=gate(r,v);
   assert.equal(result.accepted,false,'TRACE_AMENDMENT_SCOPE_ORACLE: accepted '+name);
   assert(result.blockers.some(row=>row.code===code),'TRACE_AMENDMENT_SCOPE_ORACLE: '+name+' lost '+code+': '+JSON.stringify(result.blockers.map(row=>row.code)));
   exercised.add(code);traceAmendmentCases.push(name+':'+code);
  };
  const overstate=r=>{const m=r.section49CoverageMetrics.normativeRequirementTraceCoverage;m.numerator=m.denominator;m.value=1;m.disposition='SATISFIED';m.fullClauseConformanceEstablished=true;r.normativeRequirementTraceCoverage=1;};
  for(const [name,code,mutate,mutateVisual] of [
   ['wrong-stage-count','WRONG_ACCEPTANCE_IDENTITY',r=>r.stagesCompleted=29],
   ['malformed-commit','EXACT_COMMIT_REQUIRED',r=>r.commit='not-a-commit'],
   ['missing-core-group','METRIC_GROUP_REQUIRED',r=>delete r.coverageMetrics],
   ['missing-origin-metric','MANDATORY_METRIC_MISSING',r=>delete r.section49CoverageMetrics.canonicalDeploymentOriginCoverage],
   ['empty-universe','INVALID_OR_EMPTY_METRIC_UNIVERSE',r=>r.coverageMetrics.fieldOwnershipCoverage.denominator=0],
   ['unreconciled-ids','METRIC_IDS_DO_NOT_RECONCILE',r=>r.coverageMetrics.fieldOwnershipCoverage.includedIds=[]],
   ['missing-provenance','METRIC_PROVENANCE_REQUIRED',r=>r.coverageMetrics.fieldOwnershipCoverage.evidenceReferences=[]],
   ['contradictory-summary','CONTRADICTORY_METRIC_SUMMARY',r=>r.fieldOwnershipCoverage=0.5],
   ['incomplete-regression-success','MANDATORY_METRIC_INCOMPLETE',r=>{const m=r.coverageMetrics.applicableCurrentRegressionSuccess;m.numerator=1;m.value=0.5;r.applicableCurrentRegressionSuccess=0.5;}],
   ['incomplete-iphone-metric','MANDATORY_METRIC_INCOMPLETE',r=>r.section49CoverageMetrics.actualIPhoneSafariAcceptanceCoverage.disposition='BLOCKED_ENVIRONMENT'],
   ['core-zero-violated','ZERO_INVARIANT_NOT_PROVEN',r=>r.staleProposalsAccepted=1],
   ['section49-zero-unknown','ZERO_INVARIANT_NOT_PROVEN',r=>r.section49ZeroCountMetrics.vacuous100Metrics=null],
   ['zero-summary-mismatch','ZERO_INVARIANT_SUMMARY_MISMATCH',r=>r.section49ZeroCountInvariantViolations=1],
   ['deployed-bytes-unverified','MACHINE_PROOF_NOT_PASSED',r=>r.deployedByteIdentity=false],
   ['local-browser-unverified','MACHINE_PROOF_NOT_PASSED',r=>r.localChromiumAcceptance=false],
   ['deployed-browser-unverified','MACHINE_PROOF_NOT_PASSED',r=>r.deployedChromiumAcceptance=false],
   ['test-job-failed','PROOF_JOB_NOT_PASSED',r=>r.jobResults.test='failure'],
   ['deploy-job-skipped','PROOF_JOB_NOT_PASSED',r=>r.jobResults.deploy='skipped'],
   ['live-job-failed','PROOF_JOB_NOT_PASSED',r=>r.jobResults.live='failure'],
   ['data-route-open','ROUTE_PROOF_NOT_PASSED',r=>r.dataRouteClosure='FAIL'],
   ['iphone-not-accepted','PHYSICAL_IPHONE_ACCEPTANCE_REQUIRED',r=>r.actualIPhoneSafariAcceptance=false],
   ['iphone-result-blocked','PHYSICAL_IPHONE_ACCEPTANCE_REQUIRED',r=>r.mobileAcceptanceResult='BLOCKED_ENVIRONMENT'],
   ['wrong-deployment-origin','MOBILE_BUILD_BINDING_REQUIRED',r=>r.mobileAcceptanceOrigin='https://example.invalid'],
   ['missing-performer','MOBILE_ATTRIBUTION_REQUIRED',r=>delete r.mobileAcceptancePerformer],
   ['self-asserted-device','MOBILE_PHYSICAL_EVIDENCE_REQUIRED',r=>r.mobileAcceptanceEvidenceBasis='SELF_ASSERTED'],
   ['open-visual-baseline','APPROVED_VISUAL_BASELINE_REQUIRED',()=>{},v=>v.status='OPEN'],
   ['missing-specification-identity','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>delete r.specificationIdentity],
   ['changed-registry-identity','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>r.registryIdentities.field.digest='0'.repeat(64)],
   ['wrong-candidate','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>{r.commit='0'.repeat(40);r.mobileAcceptanceSourceCommit=r.commit;}],
   ['trace-overstated-as-complete','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',overstate],
   ['requirement-relabelled-proven','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>r.fullRequirementProofs.requirements[0].disposition='CONFORMANT_PROVEN'],
   ['trace-relabelled-acceptance-condition','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>r.section49CoverageMetrics.normativeRequirementTraceCoverage.acceptanceCondition=true],
   ['trace-figure-withheld','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>delete r.section49CoverageMetrics.normativeRequirementTraceCoverage],
   ['trace-rows-withheld','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED',r=>delete r.normativeRequirementTrace]
  ])refuse(name,code,mutate,mutateVisual);
  assert.equal(gate(incompleteReport).accepted,true,'TRACE_AMENDMENT_SCOPE_ORACLE: the unmutated incomplete-trace report must remain accepted');
  const nonObject=gate(null);assert.equal(nonObject.accepted,false);assert.equal(nonObject.blockers[0].code,'REPORT_REQUIRED');exercised.add('REPORT_REQUIRED');traceAmendmentCases.push('non-object-report:REPORT_REQUIRED');
  assert.deepEqual([...exercised].sort(),['APPROVED_VISUAL_BASELINE_REQUIRED','CONTRADICTORY_METRIC_SUMMARY','CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED','EXACT_COMMIT_REQUIRED','INVALID_OR_EMPTY_METRIC_UNIVERSE','MACHINE_PROOF_NOT_PASSED','MANDATORY_METRIC_INCOMPLETE','MANDATORY_METRIC_MISSING','METRIC_GROUP_REQUIRED','METRIC_IDS_DO_NOT_RECONCILE','METRIC_PROVENANCE_REQUIRED','MOBILE_ATTRIBUTION_REQUIRED','MOBILE_BUILD_BINDING_REQUIRED','MOBILE_PHYSICAL_EVIDENCE_REQUIRED','PHYSICAL_IPHONE_ACCEPTANCE_REQUIRED','PROOF_JOB_NOT_PASSED','REPORT_REQUIRED','ROUTE_PROOF_NOT_PASSED','WRONG_ACCEPTANCE_IDENTITY','ZERO_INVARIANT_NOT_PROVEN','ZERO_INVARIANT_SUMMARY_MISMATCH'],'TRACE_AMENDMENT_SCOPE_ORACLE: every other gate condition must remain exercised');
  // The gate source names no blocker outside that exercised inventory.
  const gateCodes=[...new Set([...finalSource.matchAll(/(?:fail\(|code:)'([A-Z0-9_]+)'/g)].map(match=>match[1]))].sort();
  assert.deepEqual(gateCodes,[...exercised].sort(),'TRACE_AMENDMENT_SCOPE_ORACLE: gate blocker inventory differs from the exercised inventory');
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
 assert.equal(check(fixture).accepted,true,'TRACE_INFORMATIONAL_AMENDMENT_ORACLE: complete fixture failed after restoration');
});

// verified-site first authenticates the successful run, complete proof bundle,
// runtime and exact Git tree. Its explicit promotion is then consumed by the
// ordinary receipt reader and collector. Exercise that latter boundary without
// rerunning the producer or representing this fixture as an actual PR artifact.
normativeFixture.withScope(()=>{
 const suite=normativeFixture.receipt.suite,receiptPath='receipts/'+suite+'.json',receiptBytes=fs.readFileSync(receiptPath),evidenceBytes=fs.readFileSync(normativeFixture.evidencePath);
 try{
  execFileSync('git',['-c','user.name=Disposable proof fixture','-c','user.email=fixture@localhost','commit','--quiet','--allow-empty','-m','Disposable identical-tree promotion']);
  const fingerprint=evidenceFingerprint(),receipt=structuredClone(normativeFixture.receipt);
  assert.notEqual(fingerprint.sourceCommit,normativeFixture.fingerprint.sourceCommit);assert.equal(fingerprint.sourceTree,normativeFixture.fingerprint.sourceTree);assert.equal(fingerprint.sourceInputsSha256,normativeFixture.fingerprint.sourceInputsSha256);
  assert.throws(()=>validateExecutionReceipt(receipt,suite,fingerprint),/different candidate revision/,'NORMATIVE_PROMOTION_ORACLE: unpromoted receipt passed a different candidate');
  receipt.promotion={sourceCommit:fingerprint.sourceCommit,sourceTree:fingerprint.sourceTree,verifiedSourceCommit:receipt.fingerprint.sourceCommit,verifiedRunId:'DISPOSABLE-VERIFIED-RUN',verifiedRunAttempt:1,proofBundleSha256:sha('DISPOSABLE authenticated artifact boundary is tested by verify-verified-site.mjs')};
  delete receipt.receiptSha256;receipt.receiptSha256=sha(receipt);fs.writeFileSync(receiptPath,JSON.stringify(receipt));
  const aggregate=aggregateExecutedEvidence(readExecutionReceipts('receipts',fingerprint),fingerprint);fs.writeFileSync(normativeFixture.evidencePath,JSON.stringify({...aggregate,evidenceSha256:sha(aggregate)}));
  const evidence=readExecutedEvidence(normativeFixture.evidencePath,fingerprint),report=applyExecutedEvidence({...fixture,commit:fingerprint.sourceCommit},evidence);
  assert.doesNotThrow(()=>validateFinalNormativeProof(report,evidence),'NORMATIVE_PROMOTION_ORACLE: valid exact-tree promoted current proof was blocked');
  assert.throws(()=>validateFinalNormativeProof({...report,commit:normativeFixture.fingerprint.sourceCommit},evidence),/different candidate/,'NORMATIVE_PROMOTION_ORACLE: report retained the old tested revision');
  const wrongTree=structuredClone(receipt);wrongTree.promotion.sourceTree='0'.repeat(40);delete wrongTree.receiptSha256;wrongTree.receiptSha256=sha(wrongTree);assert.throws(()=>validateExecutionReceipt(wrongTree,suite,fingerprint),/different candidate revision/,'NORMATIVE_PROMOTION_ORACLE: different tree reused old proof');
 }finally{
  execFileSync('git',['checkout','--quiet','--detach',normativeFixture.fingerprint.sourceCommit]);fs.writeFileSync(receiptPath,receiptBytes);fs.writeFileSync(normativeFixture.evidencePath,evidenceBytes);
 }
 assert.equal(check(fixture).accepted,true,'NORMATIVE_PROMOTION_ORACLE: original controlled candidate failed after restoration');
});
normativeProofCases.push({caseId:'same-tree-promoted-current-proof',boundary:'Actual receipt validation -> re-aggregation at distinct same-tree candidate -> readExecutedEvidence -> final normative proof guard; verified-site API/artifact authentication independently tested',unpromotedCandidateRejected:true,wrongTreeRejected:true,oldReportCandidateRejected:true,permittedCurrentPromotionAccepted:true,originalCandidateRestored:true,producerRerun:false,actualPrPromotion:false});

// Execute the actual report derivation on controlled observation records. This
// checks reporting truthfulness; the referenced intake suites independently
// execute the underlying application behavior in the same required CI.
const intakeSource=fs.readFileSync(process.env.V3_DEFINITION_SOURCE||new URL('./verify-v3-definition-of-done.mjs',import.meta.url),'utf8');
const intakeDefinitions=[
 ['stage01RequiredFileInspectionAccounting','actualStage01',['artifactIdentityBound','missingInspectionClaimRejected','missingHandoffRejected']],
 ['stage01AcceptedSemanticMappingCoverage','actualZeroLoss',['zeroLossStage01','incompleteIntakeRejected']],
 ['stage04ObligationAccounting','actualZeroLoss',['zeroLossStage04','completeStage03ResearchUnion','incompleteObligationRejected']]
];
const observationFixture={actualStage01:{stage01IntakeClosure:true,artifactIdentityBound:true,currentManifestBound:true,missingInspectionClaimRejected:true,missingHandoffRejected:true,humanAuthorityRoundTripIntegrated:true},actualZeroLoss:{zeroLossStage01:true,incompleteIntakeRejected:true,zeroLossStage04:true,completeStage03ResearchUnion:true,incompleteObligationRejected:true}};
function deriveIntake(source,observations){
 const start=source.indexOf('const executedMetricIds='),end=source.indexOf('const has=',start);assert.ok(start>=0&&end>start);
 const entries=intakeDefinitions.map(([key])=>{const line=source.split('\n').find(line=>line.trimStart().startsWith(key+':metric('));assert.ok(line,'Missing intake reporting owner: '+key);return line;});
 const runtime=createVerifierRuntime({assert,...observations,stage01Source:'',stage01Tests:'',zeroLossTests:'',ingestionTests:'',stage04Source:''});
 return createVerifierRuntime.loadScript(runtime,source.slice(start,end)+'\nglobalThis.observedIntake={'+entries.join('\n')+'};observedIntake;',{filename:'verify-v3-definition-of-done.mjs:actual-intake-metric-derivation'});
}
function checkIntakeReporting(source){
 const healthy=deriveIntake(source,observationFixture),cases=[];
 for(const [key,group,fields] of intakeDefinitions){
  assert.equal(healthy[key].value,1,'EXECUTED_INTAKE_METRIC_ORACLE: executed successful '+key+' must remain available to the status publisher.');
  assert.equal(healthy[key].evidenceBasis,'EXECUTED_SYNTHETIC_CASES');
  assert.equal(healthy[key].applicationConformanceEstablished,false,'A narrow executed case must not claim complete application conformance.');
  cases.push({caseId:key+'-executed',result:'PASS',value:healthy[key].value});
  for(const field of fields){
   const observations=structuredClone(observationFixture);observations[group][field]=false;
   const incomplete=deriveIntake(source,observations)[key];
   assert.ok(incomplete.value<1&&incomplete.disposition!=='SATISFIED','EXECUTED_INTAKE_METRIC_ORACLE: '+key+' hides failed observation '+field);
   cases.push({caseId:key+'-reject-'+field,result:'PASS',value:incomplete.value});
  }
 }
 const missingRoundTrip=structuredClone(observationFixture);missingRoundTrip.actualStage01.humanAuthorityRoundTripIntegrated=false;
 const incomplete=deriveIntake(source,missingRoundTrip).stage01AcceptedSemanticMappingCoverage;
 assert.ok(incomplete.value<1&&incomplete.disposition!=='SATISFIED','EXECUTED_INTAKE_METRIC_ORACLE: semantic mapping hides an unproved human-authority roundtrip.');
 cases.push({caseId:'semantic-mapping-reject-missing-human-authority-roundtrip',result:'PASS',value:incomplete.value});
 return cases;
}
const intakeMetricCases=checkIntakeReporting(intakeSource),intakeMetricFaults=[];
// Exercise the actual metadata reporter's derivation with all source tokens
// present and absent. Neither observation executes a behavioral case.
const definitionSource=fs.readFileSync('verify-definition-of-done-invariants.mjs','utf8');
function verifySourceInspectionReporting(source){
 const start=source.indexOf('function sourceInspectionMetric('),end=source.indexOf('const producers=',start);assert.ok(start>=0&&end>start);
 const context=createVerifierRuntime();
 createVerifierRuntime.loadScript(context,source.slice(start,end),{filename:'definition-of-done:report-derivation'});
 for(const present of [true,false]){
  const metric=context.sourceInspectionMetric('CONTROLLED_SOURCE_INSPECTION',[['scope',present],['ownership',present]],['source-only fixture']);
  assert.equal(metric.value,null,'STATIC_EVIDENCE_ORACLE: source tokens are not executed coverage');
  assert.equal(metric.disposition,'UNKNOWN','STATIC_EVIDENCE_ORACLE: unexecuted behavior is unknown');
  assert.equal(metric.applicationConformanceEstablished,false,'STATIC_EVIDENCE_ORACLE: no whole-application claim');
  assert.equal(metric.sourceInspection.matched,present?2:0);
  const counts=context.unobservedZeroCounts(['invalidWorkAccepted']);
  assert.equal(counts.invalidWorkAccepted,null,'STATIC_ZERO_COUNT_ORACLE: no executions means unknown, not zero');
 }
}
verifySourceInspectionReporting(definitionSource);
const staticEvidenceFaults=[];
for(const [fault,before,after,oracle] of [
 ['source-match-as-execution',"evidenceReferences,value:null,disposition:'UNKNOWN'","evidenceReferences,value:1,disposition:'SATISFIED'",'STATIC_EVIDENCE_ORACLE'],
 ['unobserved-count-as-zero','names.map(name=>[name,null])','names.map(name=>[name,0])','STATIC_ZERO_COUNT_ORACLE']
]){
 assert.equal(definitionSource.split(before).length,2,'STATIC_EVIDENCE_FAULT_ANCHOR_ORACLE: '+fault);
 assert.throws(()=>verifySourceInspectionReporting(definitionSource.replace(before,after)),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith(oracle),'STATIC_EVIDENCE_FAULT_DETECTION_ORACLE: '+fault);
 verifySourceInspectionReporting(definitionSource);staticEvidenceFaults.push({fault,result:'DETECTED',restored:'PASS'});
}
for(const [id,before,after] of [
 ['executed-observation-discarded',"'STAGE_01_REQUIRED_FILE_INSPECTION_ACCOUNTING'","'UNEXECUTED_INSPECTION'"],
 ['missing-file-inspection-masked','actualStage01.missingInspectionClaimRejected===true','true'],
 ['missing-intake-unit-masked','actualZeroLoss.incompleteIntakeRejected===true','true'],
 ['missing-obligation-masked','actualZeroLoss.incompleteObligationRejected===true','true']
]){
 assert.ok(intakeSource.includes(before),'Missing reporting fault anchor: '+id);
 assert.throws(()=>checkIntakeReporting(intakeSource.replace(before,after)),/EXECUTED_INTAKE_METRIC_ORACLE/);
 checkIntakeReporting(intakeSource);intakeMetricFaults.push({fault:id,result:'DETECTED',restored:'PASS'});
}

const workflow=fs.readFileSync(new URL('./.github/workflows/pages.yml',import.meta.url),'utf8');
function assertPublicationWiring(source){
  assert.match(source,/node verify-final-acceptance\.mjs/);
  assert.match(source,/const finalGate=evaluateFinalAcceptance\(report,\{visualBaseline,executedEvidence\}\)/);
  assert.match(source,/report\.finalAcceptancePublication=finalGate\.accepted/);
  assert.match(source,/report\.releaseTagEligible=finalGate\.accepted/);
  assert.match(source,/if: steps\.acceptance\.outputs\.final_acceptance == 'true'/);
  const live=source.slice(source.indexOf('\n  verify-live:'),source.indexOf('\n  publish-status:')),publication=source.slice(source.indexOf('\n  publish-status:'));
  for(const [job,text,prefix] of [['verify-live',live,'deployed'],['publish-status',publication,'reverified-deployed']]){
    assert.ok(text.includes('name: '+prefix+'-operator-journeys-${{ github.sha }}-${{ github.run_id }}'),'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: '+job+' must preserve raw observations against the exact SHA/run');
    assert.match(text,/if: always\(\)/,'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: retain failure evidence');
    for(const directory of ['recovery-browser-evidence/','mobile-capability-evidence/'])assert.ok(text.includes(directory),'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: '+directory);
  }
  assert.ok(live.includes('node verify-live.mjs 2>&1 | tee /tmp/deployed-byte-proof.log'),'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: retain raw deployed-byte proof');
  for(const prefix of ['deployed','reverified']){
    const job=source.match(new RegExp('^  '+prefix+'-operator-journey:\\n([\\s\\S]*?)(?=^  [a-z][a-z-]*:\\n|(?![\\s\\S]))','gm'))?.[0];
    assert.ok(job,'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: missing '+prefix+' dedicated job');
    assert.ok(job.includes('name: '+prefix+'-complete-operator-journey-${{ github.sha }}-${{ github.run_id }}'),'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: dedicated raw journey archive');
    assert.match(job,/if: always\(\)/,'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: dedicated failure archive');
    assert.ok(job.includes('operator-evidence/'),'DEPLOYED_JOURNEY_ARTIFACT_ORACLE: complete raw observations');
  }
}
assertPublicationWiring(workflow);
function assertRegressionEvidenceEligibility(source){
 const match=source.match(/      - name: Preserve executed regression evidence\n([\s\S]*?)(?=\n      - name:|\n  [a-z])/);assert.ok(match,'REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE: existing evidence step is missing');
 const condition=match[1].match(/        if: (.+)/)?.[1];assert.ok(condition,'REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE: evidence eligibility must be explicit');
 const evaluate=Function('always','steps','return ('+condition+');');
 for(const outcome of ['success','failure','cancelled','skipped',''])assert.equal(evaluate(()=>true,{conformance:{outcome}}),['success','failure','cancelled'].includes(outcome),'REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE: '+(outcome||'unstarted'));
 assert.match(source,/name: Execute complete conformance group\n        id: conformance\n/,'REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE: predicate must bind the actual aggregate step');
 assert.match(match[1],/if-no-files-found: error/,'REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE: missing executed evidence must fail');
}
assertRegressionEvidenceEligibility(workflow);
const regressionEvidenceFaults=[];
for(const [id,before,after] of [
 ['skipped-archive',"if: always() && (steps.conformance.outcome == 'success' || steps.conformance.outcome == 'failure' || steps.conformance.outcome == 'cancelled')",'if: always()'],
 ['lost-failure-archive'," || steps.conformance.outcome == 'failure'",''],
 ['lost-cancelled-archive'," || steps.conformance.outcome == 'cancelled'",'']
]){
 assert.ok(workflow.includes(before),'Missing evidence eligibility fault anchor: '+id);
 assert.throws(()=>assertRegressionEvidenceEligibility(workflow.replace(before,after)),/REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE/);assertRegressionEvidenceEligibility(workflow);regressionEvidenceFaults.push({fault:id,result:'DETECTED',restored:'PASS'});
}
// Mutate the named evidence step itself. Its following step has no authority
// over whether missing execution evidence is rejected.
const evidenceStep=workflow.match(/      - name: Preserve executed regression evidence\n([\s\S]*?)(?=\n      - name:|\n  [a-z])/)[0];
assert.ok(evidenceStep.includes('if-no-files-found: error'),'Missing evidence eligibility fault anchor: silent-missing-evidence');
const silentMissingEvidence=workflow.replace(evidenceStep,evidenceStep.replace('if-no-files-found: error','if-no-files-found: warn'));
assert.throws(()=>assertRegressionEvidenceEligibility(silentMissingEvidence),/REGRESSION_EVIDENCE_ELIGIBILITY_ORACLE/);
assertRegressionEvidenceEligibility(workflow);regressionEvidenceFaults.push({fault:'silent-missing-evidence',result:'DETECTED',restored:'PASS'});
function assertJourneyPublicationJoins(source){
 const oracle='DEDICATED_JOURNEY_JOIN_ORACLE';
 const jobs=new Map([...source.matchAll(/^  ([a-z][a-z-]*):\n([\s\S]*?)(?=^  [a-z][a-z-]*:\n|(?![\s\S]))/gm)].map(match=>[match[1],match[2]]));
 const job=name=>{const body=jobs.get(name);assert.ok(body,oracle+': missing '+name);return body;};
 const step=(body,name)=>{const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),match=body.match(new RegExp('      - name: '+escaped+'\\n([\\s\\S]*?)(?=\\n      - |$)'));assert.ok(match,oracle+': missing '+name);return match[1];};
 const requiredStep=(body,name)=>{const value=step(body,name);assert.doesNotMatch(value,/^        (?:if|continue-on-error):/m,oracle+': unconditional gate '+name);return value;};
 const test=job('test'),publication=job('publish-status');
 const prerequisites=['foundation','deferred-matrix','workflow-gates','conformance','test-checks','operator-journey'];
 assert.match(test,/^    if: always\(\)$/m,oracle+': join observes failed or skipped dependencies');
 assert.deepEqual(test.match(/^    needs: \[([^\]]+)\]/m)?.[1].split(',').map(name=>name.trim()),prerequisites,oracle+': test dependency inventory');
 for(const [dependency,name]of [['foundation','foundation job'],['workflow-gates','workflow gate job'],['deferred-matrix','deferred matrix job'],['conformance','conformance groups'],['test-checks','test checks job'],['operator-journey','operator journey job']]){
  assert.equal(requiredStep(test,'Require successful '+name).match(/^        run: (.+)$/m)?.[1],'test "${{ needs.'+dependency+'.result }}" = "success"',oracle+': successful '+dependency+' producer');
 }
 const local=requiredStep(test,'Validate complete local browser receipt set');
 assert.match(local,/^        run: node collect-verification-evidence\.mjs --require-browser-scope=LOCAL$/m,oracle+': complete local scope');
 assert.ok(test.indexOf('Validate complete local browser receipt set')<test.indexOf('Collect current executed assertion evidence')&&test.indexOf('Collect current executed assertion evidence')<test.indexOf('Seal verified deployment artifact'),oracle+': join before aggregate and seal');
 const publicationNeeds=['test','deploy','verify-live','deployed-operator-journey','reverified-operator-journey'];
 assert.deepEqual(publication.match(/^    needs: \[([^\]]+)\]/m)?.[1].split(',').map(name=>name.trim()),publicationNeeds,oracle+': publication dependency inventory');
 const condition=publication.match(/^    if: >-\n((?:      [^\n]+\n)+)/m)?.[1];assert.ok(condition,oracle+': explicit publication routing');
 const evaluate=Function('github','needs','always','return ('+condition.replace(/needs\.([a-z][a-z-]*)\.result/g,(_match,name)=>'needs['+JSON.stringify(name)+'].result')+');');
 const base=()=>Object.fromEntries(publicationNeeds.map(name=>[name,{result:'success'}]));
 for(const [event,required,other]of [['push',['test','deploy','verify-live','deployed-operator-journey'],'reverified-operator-journey'],['workflow_dispatch',['test','reverified-operator-journey'],'deployed-operator-journey']]){
  const github={event_name:event,ref:'refs/heads/main'},needs=base();needs[other].result='skipped';
  assert.equal(evaluate(github,needs,()=>true),true,oracle+': valid '+event+' route');
  for(const name of required)for(const result of ['failure','cancelled','skipped','',undefined]){const changed=structuredClone(needs);changed[name].result=result;assert.equal(evaluate(github,changed,()=>true),false,oracle+': '+event+' '+name+' '+result);}
  assert.equal(evaluate({...github,ref:'refs/heads/other'},needs,()=>true),false,oracle+': main only');
 }
 assert.equal(evaluate({event_name:'pull_request',ref:'refs/heads/main'},base(),()=>true),false,oracle+': no pull-request publication');
 for(const [name,event,prefix]of [['Download complete deployed operator receipt','push','deployed'],['Download complete reverified operator receipt','workflow_dispatch','reverified']]){
  const download=step(publication,name);
  assert.ok(download.includes("if: github.event_name == '"+event+"'"),oracle+': route receipt '+event);
  assert.ok(download.includes('name: '+prefix+'-operator-journey-receipt-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}'),oracle+': current attempt receipt '+event);
  assert.match(download,/path: \.verification-receipts\/browser\/DEPLOYED/,oracle+': deployed receipt destination');
 }
 const reconcile=requiredStep(publication,'Reconcile local and deployed current assertion receipts');
 assert.match(reconcile,/^          set -euo pipefail$/m,oracle+': receipt rejection terminates publication');
 for(const scope of ['LOCAL','DEPLOYED'])assert.match(reconcile,new RegExp('^          node collect-verification-evidence\\.mjs --require-browser-scope='+scope+'$','m'),oracle+': complete '+scope+' publication proof');
 assert.match(reconcile,/VERIFIED_SITE_DIR: _verified-evidence\/site/,oracle+': retained resource graph');
 assert.ok(publication.indexOf('Reconcile local and deployed current assertion receipts')<publication.indexOf('Build acceptance artifact from executed proof jobs'),oracle+': strict proof before publication');
}
assertJourneyPublicationJoins(workflow);
const journeyJoinFaults=[];
for(const [name,before,after]of [
 ['local-journey-result', 'run: test "${{ needs.operator-journey.result }}" = "success"','run: true'],
 ['checks-result','run: test "${{ needs.test-checks.result }}" = "success"','run: true'],
 ['push-journey-result',"needs.deployed-operator-journey.result == 'success'",'true'],
 ['manual-journey-result',"needs.reverified-operator-journey.result == 'success'",'true'],
 ['masked-local-producer', 'run: test "${{ needs.operator-journey.result }}" = "success"','run: test "${{ needs.operator-journey.result }}" = "success" || true'],
 ['conditional-local-join','      - name: Validate complete local browser receipt set\n','      - name: Validate complete local browser receipt set\n        if: false\n'],
 ['local-full-set','run: node collect-verification-evidence.mjs --require-browser-scope=LOCAL\n','run: node collect-verification-evidence.mjs\n'],
 ['deployed-full-set','          node collect-verification-evidence.mjs --require-browser-scope=DEPLOYED\n','          node collect-verification-evidence.mjs\n'],
 ['current-push-attempt','name: deployed-operator-journey-receipt-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}','name: deployed-operator-journey-receipt-${{ github.sha }}-${{ github.run_id }}'],
 ['current-manual-attempt','name: reverified-operator-journey-receipt-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}','name: reverified-operator-journey-receipt-${{ github.sha }}-${{ github.run_id }}']
]){
 assert.ok(workflow.includes(before),'DEDICATED_JOURNEY_JOIN_FAULT_ANCHOR: '+name);
 const mutated=workflow.replaceAll(before,after);
 assert.throws(()=>assertJourneyPublicationJoins(mutated),/DEDICATED_JOURNEY_JOIN_ORACLE/,name);journeyJoinFaults.push({fault:name,result:'DETECTED'});
}

const sourceSearchFixtureBudget=verifySourceSearchFixtureBudget();
const journeyInvocations=[...workflow.matchAll(/run_browser_verifier verify-complete-operator-journey\.mjs (\d+)m/g)];
assert.equal(journeyInvocations.length,3,'Every candidate, main and re-verification journey remains required.');
assert.ok(journeyInvocations.every(match=>Number(match[1])===330),'All existing complete journeys require the same finite 330m execution budget.');

for(const token of ['node verify-final-acceptance.mjs','const finalGate=evaluateFinalAcceptance(report,{visualBaseline,executedEvidence})','report.finalAcceptancePublication=finalGate.accepted','report.releaseTagEligible=finalGate.accepted',"if: steps.acceptance.outputs.final_acceptance == 'true'"])assert.throws(()=>assertPublicationWiring(workflow.replace(token,'')),error=>error.code==='ERR_ASSERTION');
const artifactFaults=[];
for(const prefix of ['deployed','reverified-deployed']){
 const token='name: '+prefix+'-operator-journeys-${{ github.sha }}-${{ github.run_id }}';
 assert.throws(()=>assertPublicationWiring(workflow.replace(token,'')),/DEPLOYED_JOURNEY_ARTIFACT_ORACLE/);assertPublicationWiring(workflow);artifactFaults.push({fault:'remove-'+prefix+'-archive',oracle:'DEPLOYED_JOURNEY_ARTIFACT_ORACLE',result:'DETECTED',restored:'PASS'});
}
for(const prefix of ['deployed','reverified']){
 const token='name: '+prefix+'-complete-operator-journey-${{ github.sha }}-${{ github.run_id }}';
 assert.throws(()=>assertPublicationWiring(workflow.replace(token,'')),/DEPLOYED_JOURNEY_ARTIFACT_ORACLE/);artifactFaults.push({fault:'remove-'+prefix+'-dedicated-archive',oracle:'DEPLOYED_JOURNEY_ARTIFACT_ORACLE',result:'DETECTED',restored:'PASS'});
}
const normativeCatalogConsumers=await verifyNormativeCatalogConsumers();
const externalNormativeProof=await verifyExternalNormativeProof(normativeFixture);
console.log(JSON.stringify({finalAcceptanceGate:'PASS',sourceSearchFixtureBudget,journeyJoinFaults,historicalProofSourceControls,normativeProofFixture:{sourceUniverse:normativeFixture.sourceUniverse,currentAtomicProof:normativeFixture.currentAtomicProof,syntheticConsumerControls:true},specificationIdentityCases,deploymentContractIdentityCases,normativeCatalogConsumers,externalNormativeProof,normativeContextApplicability,normativeProofCases,runtimeAdmissionConsumerControls,coverageMetrics:34,informationalTraceMetrics:1,zeroInvariants:38,mutationsDetected,metricMasksRejected:true,missingExecutedEvidenceRejected:true,incompleteRequirementTraceAccepted:true,requirementTraceOverstatementRejected:true,traceAmendmentCases,deviceAndVisualAuthorityRequired:true,repairedFixtureAccepted:true,intakeMetricCases,intakeMetricFaults,staticEvidenceFaults,artifactFaults,regressionEvidenceFaults,artifactEvidenceLimit:'Wiring and report-derivation regression only; underlying intake behavior, actual deployed artifact publication and byte verification execute separately.'}));
