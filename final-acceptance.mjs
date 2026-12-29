// Repository-only Section 49 publication barrier. Never imported by the application.
// Owner amendment of 2026-11-13 to the definition of done (recorded beside the
// controlling specification in specification/owner-acceptance-amendment-20261113.txt,
// with the owner's words): individually proving every normative
// requirement is not an acceptance condition. Done means the application works, is
// deployed, and is accepted by the owner on the physical iPhone in Safari. Every
// other condition below is unchanged.
import {validateFinalNormativeProof} from './verification-evidence.mjs';
import {validateVisualBaselineEvidence} from './visual-baseline-submission.mjs';
export const CORE_COVERAGE_KEYS=Object.freeze(["fieldOwnershipCoverage", "applicationDerivationCoverage", "typedRelationshipCoverage", "acceptedAgentValueExtractionCoverage", "acceptedRelationshipProvenanceCoverage", "currentScopeSelectorCoverage", "exactReqRunTestCoverage", "applicableCurrentRegressionSuccess", "mandatoryEvidenceChainCoverage", "releaseArtifactIdentityCoverage"]);
export const SECTION49_COVERAGE_KEYS=Object.freeze(["stage01RawInputAccounting", "stage01RequiredFileInspectionAccounting", "stage01AcceptedSemanticMappingCoverage", "stage04ObligationAccounting", "mandatoryEvidenceSufficiencyCoverage", "contractProfileMigrationCoverage", "fieldRegistryCoverage", "stageOperationRegistryCoverage", "stageOperationScopeMatrixCoverage", "durableObjectRegistryCoverage", "fileFirstPromptByteIdentityCoverage", "fileFirstResponseByteCaptureCoverage", "attachmentSlotMappingCoverage", "semanticReviewIndependenceCoverage", "dueStageObligationCoverage", "activationProofCoverage", "testIrDagAndRegistryIdentityCoverage", "closedMetricUniverseCoverage", "deliveryCandidateIdentityCoverage", "terminalCommandPrerequisiteCoverage", "preDeliveryCheckpointCoverage", "destinationBoundAuthorizationCoverage", "actualIPhoneSafariAcceptanceCoverage", "canonicalDeploymentOriginCoverage"]);
// Derived from the current revalidated evidence and published exactly as it stands.
// It never blocks acceptance and is never reported as complete unless it is.
export const INFORMATIONAL_TRACE_KEYS=Object.freeze(["normativeRequirementTraceCoverage"]);
// The dated record of that owner decision. verify-final-acceptance.mjs requires the
// committed record to have exactly this digest and to carry the owner's words, so this
// gate cannot exist in the tree without its record. The gate result names it.
export const OWNER_ACCEPTANCE_AMENDMENT=Object.freeze({amendmentId:'OWNER-ACCEPTANCE-20261113-1',recordPath:'specification/owner-acceptance-amendment-20261113.txt',recordSha256:'8200486cd5e4a085198bba04467afedd99876856869c48e1f62fbd1498bfa4c3'});
export const CORE_ZERO_KEYS=Object.freeze(["unauthorizedFieldMutationsAccepted", "canonicalMutationsBeforeAcceptance", "partialCommitsAfterInjectedFailure", "staleProposalsAccepted", "crossProjectRelationshipsAccepted", "historicalScopeSatisfyingCurrentGates", "unmatchedDeliveryFilesAuthorized", "appendOnlyHistoryRewritesAccepted", "unsupportedTestIrTreatedAsExecutable", "externalAssertionsOverridingApplicationProof", "nativeExecutionReceiptsFabricatedExternally", "releaseAcceptedWithContradiction"]);
export const SECTION49_ZERO_KEYS=Object.freeze(["stage04RequestsToRepeatAcceptedUserIntent", "unrequestedUnrelatedVisualChanges", "runtimeProjectCopiesOfSpecificationText", "implementationOnlyInstructionsInStagePrompts", "requiredClipboardOrPastedResponseOperations", "promptBodyFileByteDivergences", "humanFactsAcceptedOnlyFromAgentReport", "unregisteredFieldsOrStageOperationsAccepted", "stageProjectionsOverridingCanonicalRecords", "selfApprovedSemanticReviews", "obligationsRequiredBeforeTargetAvailability", "activationDecisionsWithoutProofObligations", "stage25Stage28CandidateSetMismatches", "terminalSelfInvalidationOrDependencyCycles", "duplicateDeleteOrCloneEffects", "implicitTestIrOperandSelection", "registrySemanticDriftUnderUnchangedIdentity", "vacuous100Metrics", "unpinnedMobileAcceptanceTreatedAsComplete", "inOriginDuplicateTreatedAsExternalBackup", "authorizationRepresentedAsCompletedDelivery", "unsafeExternalActionWithoutAuthorization", "mutationFixturesAffectingCanonicalUserState", "untrustedDomOrUrlExecutionAccepted", "unexpectedDeploymentOriginAccepted", "quarantinedProjectReactivated"]);

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
const sha=/^[0-9a-f]{40}$/;
const sha256=/^[0-9a-f]{64}$/;
export function evaluateFinalAcceptance(report,{visualBaseline=null,baselineResourceGraph,executedEvidence}={}){
  const blockers=[];
  const fail=(code,path,actor='CONTROLLER')=>blockers.push({code,path,requiredActor:actor});
  if(!object(report))return {schema:'closed-loop-final-acceptance-gate/2',accepted:false,automatedChecksReady:false,blockers:[{code:'REPORT_REQUIRED',path:'/',requiredActor:'CONTROLLER'}]};
  for(const [key,expected] of Object.entries({workflow:'mobile-closed-loop/30',contractProfileId:'closed-loop-completion-profile/1',projectSchema:'closed-loop-project/3',responseSchema:'closed-loop-stage-response/3',stageCount:30,stagesCompleted:30}))if(report[key]!==expected)fail('WRONG_ACCEPTANCE_IDENTITY',key);
  if(!sha.test(report.commit||''))fail('EXACT_COMMIT_REQUIRED','commit');
  function coverage(group,keys){
    const metrics=report[group];
    if(!object(metrics)){fail('METRIC_GROUP_REQUIRED',group);return;}
    for(const key of keys){
      const m=metrics[key],path=`${group}.${key}`,actor=key==='actualIPhoneSafariAcceptanceCoverage'?'IPHONE_OPERATOR':'CONTROLLER';
      if(!object(m)){fail('MANDATORY_METRIC_MISSING',path,actor);continue;}
      const d=m.denominator,n=m.numerator,ids=m.includedIds;
      if(!Number.isSafeInteger(d)||d<=0||!Number.isSafeInteger(n)||n<0||n>d)fail('INVALID_OR_EMPTY_METRIC_UNIVERSE',path);
      if(!Array.isArray(ids)||ids.length!==d||ids.some(id=>!nonempty(id))||new Set(ids).size!==ids.length)fail('METRIC_IDS_DO_NOT_RECONCILE',path);
      if(!Array.isArray(m.excludedIds)||!nonempty(m.metricId)||!nonempty(m.universeDefinition)||!nonempty(m.derivationVersion)||!nonempty(m.scopeHash)||!Array.isArray(m.evidenceReferences)||!m.evidenceReferences.length||m.evidenceReferences.some(ref=>!nonempty(ref)))fail('METRIC_PROVENANCE_REQUIRED',path);
      if(!Number.isFinite(m.value)||m.value!==n/d||report[key]!==m.value)fail('CONTRADICTORY_METRIC_SUMMARY',path);
      if(n!==d||m.value!==1||m.disposition!=='SATISFIED')fail('MANDATORY_METRIC_INCOMPLETE',path,actor);
    }
  }
  coverage('coverageMetrics',CORE_COVERAGE_KEYS);coverage('section49CoverageMetrics',SECTION49_COVERAGE_KEYS);
  // The report must still be bound to the current revalidated executed evidence,
  // specification and contract identities, and must carry the exact derived trace
  // record. Completeness of that record is no longer required.
  try{validateFinalNormativeProof(report,executedEvidence);}catch(error){fail('CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED','executedVerificationEvidence');blockers.at(-1).reason=String(error.message);}
  for(const key of CORE_ZERO_KEYS)if(report[key]!==0)fail('ZERO_INVARIANT_NOT_PROVEN',key);
  for(const key of SECTION49_ZERO_KEYS)if(report.section49ZeroCountMetrics?.[key]!==0)fail('ZERO_INVARIANT_NOT_PROVEN',`section49ZeroCountMetrics.${key}`);
  if(report.section49ZeroCountInvariantCount!==SECTION49_ZERO_KEYS.length||report.section49ZeroCountInvariantViolations!==0)fail('ZERO_INVARIANT_SUMMARY_MISMATCH','section49ZeroCountInvariantCount');
  for(const key of ['deployedByteIdentity','localChromiumAcceptance','deployedChromiumAcceptance'])if(report[key]!==true)fail('MACHINE_PROOF_NOT_PASSED',key);
  for(const key of ['test','deploy','live'])if(report.jobResults?.[key]!=='success')fail('PROOF_JOB_NOT_PASSED',`jobResults.${key}`);
  for(const key of ['dataRouteClosure','infrastructureRouteClosure'])if(report[key]!=='PASS')fail('ROUTE_PROOF_NOT_PASSED',key);
  if(report.actualIPhoneSafariAcceptance!==true||report.mobileAcceptanceResult!=='ACCEPTED'||report.physicalIPhoneJobResult!=='success')fail('PHYSICAL_IPHONE_ACCEPTANCE_REQUIRED','actualIPhoneSafariAcceptance','IPHONE_OPERATOR');
  if(report.mobileAcceptanceSourceCommit!==report.commit||!sha256.test(report.mobileAcceptanceDeploymentManifestDigest||'')||report.mobileAcceptanceOrigin!=='https://closed-loop-tracker.sjones-jones917.workers.dev'||report.mobileAcceptanceBasePath!=='/closed-loop-tracker/')fail('MOBILE_BUILD_BINDING_REQUIRED','mobileAcceptanceSourceCommit','IPHONE_OPERATOR');
  for(const key of ['mobileAcceptanceTargetId','mobileAcceptanceEvidenceId','mobileAcceptanceTestProjectId','mobileAcceptancePerformer','mobileAcceptanceSubmitter'])if(!nonempty(report[key]))fail('MOBILE_ATTRIBUTION_REQUIRED',key,'IPHONE_OPERATOR');
  if(report.mobileAcceptancePhysicalDeviceAssertion!==true||!['HUMAN_OBSERVATION','VERIFIED_EXTERNAL'].includes(report.mobileAcceptanceEvidenceBasis)||!/^[0-9a-f]{32,}$/.test(report.mobileAcceptanceChallenge||''))fail('MOBILE_PHYSICAL_EVIDENCE_REQUIRED','mobileAcceptanceEvidenceBasis','IPHONE_OPERATOR');
  // Authority must identify the baseline, this comparison, and its actual evidence.
  // An informal statement of regular Safari use cannot synthesize this record.
  const visualValidation=validateVisualBaselineEvidence(visualBaseline,{commit:report.commit,deploymentManifestDigest:report.mobileAcceptanceDeploymentManifestDigest,baselineResourceGraph});
  if(!visualValidation.valid){fail('APPROVED_VISUAL_BASELINE_REQUIRED','visualBaseline','VISUAL_BASELINE_AUTHORITY');blockers.at(-1).issues=visualValidation.issues;}
  // Echo the trace figure only when the guard above bound it to revalidated evidence.
  const traceBound=!blockers.some(item=>item.code==='CURRENT_EXECUTED_EVIDENCE_RECORD_REQUIRED'),trace=traceBound?report.section49CoverageMetrics?.normativeRequirementTraceCoverage:null,known=object(trace);
  const informationalTrace={metricId:'NORMATIVE_REQUIREMENT_TRACE_COVERAGE',acceptanceCondition:false,boundToRevalidatedEvidence:known,numerator:known?trace.numerator:null,denominator:known?trace.denominator:null,disposition:known?trace.disposition:'UNKNOWN',everyRequirementIndividuallyProven:known&&trace.fullClauseConformanceEstablished===true};
  return {schema:'closed-loop-final-acceptance-gate/2',accepted:blockers.length===0,automatedChecksReady:!blockers.some(item=>item.requiredActor==='CONTROLLER'),coverageMetricCount:CORE_COVERAGE_KEYS.length+SECTION49_COVERAGE_KEYS.length,zeroInvariantCount:CORE_ZERO_KEYS.length+SECTION49_ZERO_KEYS.length,ownerAcceptanceAmendment:OWNER_ACCEPTANCE_AMENDMENT,informationalTrace,blockers};
}
