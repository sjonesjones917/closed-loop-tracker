import {verifyStage11AcceptedBoundary} from './test-accepted-run-correction-journey.mjs';
import {verifyOperationalResponseMetricControls} from './test-operational-response-metrics.mjs';
import {verifyAcceptedExternalResponseMetrics} from './test-accepted-external-response-metrics.mjs';
import {projectStoreRuntime,bindArtifactFixture} from './test-project-store-runtime.mjs';
import {canonicalFixtureRecord,reviewApplicabilityFixture,stage02AcceptanceFixture} from './test-fixtures.mjs';
import {buildUnchangedConfirmationFixture} from './stage19-fixture.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

// §31 safety: diagnostic event proxies do not establish closed observation universes.
function verifyOperationalMetricSafetyControls(source=fs.readFileSync('workflow-engine.js','utf8'),uiSource=fs.readFileSync('app-core.js','utf8')){
 const r=createVerifierRuntime({Event:globalThis.Event||class Event{},dispatchEvent:()=>true});for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js'])createVerifierRuntime.loadScript(r,fs.readFileSync(file,'utf8'),{filename:file});createVerifierRuntime.loadScript(r,source,{filename:'workflow-engine.js'});const e=r.closedLoopWorkflowEngine,p=r.closedLoopCore.createBlankState('METRIC-SAFETY-CONTROL');e.ensureShape(p);const cases=[],failures=[],check=(id,fn)=>{try{fn();cases.push({caseId:id,passed:true});}catch(error){failures.push({caseId:id,message:error.message});}};
 const unknown=(state)=>{const m=e.operationalMetrics(state);if(m.observedSilentFailures!==null||m.silentFailureObservationStatus!=='UNKNOWN')throw new Error('SILENT_FAILURE_UNIVERSE_UNKNOWN_ORACLE');if(m.humanCorrectionFrequency!==null||m.humanCorrectionFrequencyStatus!=='UNKNOWN')throw new Error('HUMAN_CORRECTION_UNIVERSE_UNKNOWN_ORACLE');if(m.zeroFailure95PercentUpperBound!==null)throw new Error('RULE_OF_THREE_EXISTING_SUPPRESSION_ORACLE');return m;};
 check('existing-rule-of-three-suppression',()=>{if(e.operationalMetrics(p).zeroFailure95PercentUpperBound!==null)throw new Error('RULE_OF_THREE_EXISTING_SUPPRESSION_ORACLE');});
 check('empty-history-universe-unproved',()=>unknown(p));
 // Use the actual authoritative human-change command writer; SELF_ASSERTED is preserved.
 e.invalidateStageForAuthorityChange(p,{stage:1,reason:'Literal human governing input correction.',operatorLabel:'SYNTHETIC HUMAN'});check('actual-human-event-with-empty-denominator-unproved',()=>{const row=p.projectData.history.find(x=>x.type==='STAGE_AUTHORITY_CHANGED');if(row?.identityAssurance!=='SELF_ASSERTED')throw new Error('HUMAN_EVENT_METADATA_PRESERVED_ORACLE');unknown(p);});
 e.recordMigratedAcceptedChange(p,{changeId:'MIGRATED-SAFETY-1',stage:1,migrationSchema:'LITERAL-HISTORICAL-CONTROL'});check('migration-is-not-correction-universe',()=>{const m=unknown(p);if(m.operationalMetricProxies?.acceptedChangeInvalidationRatio!==1)throw new Error('CORRECTION_PROXY_ARITHMETIC_PRESERVED_ORACLE');if(p.projectData.acceptedChanges[0].source!=='DETERMINISTIC_MIGRATION')throw new Error('MIGRATION_WRITER_METADATA_PRESERVED_ORACLE');});
 e.recordMigratedAcceptedChange(p,{changeId:'MIGRATED-SAFETY-2',stage:1,migrationSchema:'LITERAL-HISTORICAL-CONTROL'});check('migration-does-not-improve-observed-human-frequency',()=>{const m=unknown(p);if(m.operationalMetricProxies?.acceptedChangeInvalidationRatio!==0.5)throw new Error('MIGRATION_DILUTION_DIAGNOSTIC_ORACLE');});
 p.projectData.history.push({type:'BASELINE_FROZEN',eventSequence:10});p.projectData.defects.push({id:'DEFECT-SAFETY',active:true,eventSequence:11,fields:{DEFECT_ID:'DEFECT-SAFETY',STATUS:'CONFIRMED'}});check('post-baseline-defect-is-not-silent-discovery-evidence',()=>{const m=unknown(p);if(m.operationalMetricProxies?.postBaselineActiveConfirmedDefects!==1)throw new Error('POST_BASELINE_PROXY_PRESERVED_ORACLE');});
 check('other-project-not-inferred-empty-observation-universe',()=>unknown(r.closedLoopCore.createBlankState('OTHER-METRIC-PROJECT')));
 // §31 defect timing (v3): attribution-only discovery time, earliest-freeze partition, result-linkage final verification, UNKNOWN whenever attribution, baseline provenance or linkage is unresolved.
 const realm=rows=>createVerifierRuntime.loadScript(r,'('+JSON.stringify(rows)+')');
 const timing=()=>{const t=r.closedLoopCore.createBlankState('DEFECT-TIMING-PROJECT');e.ensureShape(t);const job=t.job.JOB_ID;
  // real pipeline shape: defect rows originate at Stage 13/14; final-verification linkage comes from Stage 22-25 result rows naming DEFECT_ID
  t.projectData.defects.push(...realm([{id:'DEF-A',stage:14,active:true,fields:{DEFECT_ID:'DEF-A',STATUS:'CONFIRMED'}},{id:'DEF-B',stage:13,active:true,fields:{DEFECT_ID:'DEF-B',STATUS:'CONFIRMED'}},{id:'DEF-C',stage:14,active:true,fields:{DEFECT_ID:'DEF-C',STATUS:'CONFIRMED'}},{id:'DEF-D',stage:14,active:true,fields:{DEFECT_ID:'DEF-D',STATUS:'CONFIRMED'}}]));
  t.projectData.acceptedChanges.push(...realm([
   {changeId:'ACC-1',jobId:job,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:3,canonicalRecordIds:['DEF-A']},
   {changeId:'ACC-2',jobId:job,stage:13,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:4,canonicalRecordIds:['DEF-B']},
   {changeId:'ACC-2b',jobId:job,stage:16,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:8,canonicalRecordIds:['DEF-B']},
   {changeId:'ACC-3',jobId:job,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:9,canonicalRecordIds:['DEF-C']},
   {changeId:'ACC-4',jobId:job,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:11,canonicalRecordIds:['DEF-D']}]));
  t.projectData.adversarialResults.push(...realm([{id:'ADV-1',stage:24,active:false,fields:{ADVERSARIAL_RESULT_ID:'ADV-1',DETERMINATION:'VIOLATED'},relationships:{DEFECT_ID:'DEF-C'}}]));
  t.projectData.history.push(...realm([{type:'BASELINE_FROZEN',eventSequence:6,baselineId:'BAS-1',stage:20}]));
  return t;};
 const dt=state=>{const m=e.operationalMetrics(state);return [m.defectsBeforeBaselineMetric,m.defectsAfterBaselineMetric,m.defectsDuringFinalVerificationMetric];};
 const im=state=>{const m=e.operationalMetrics(state);return [m.blockedCapabilitiesMetric,m.evidenceInsufficiencyFailuresMetric,m.independenceViolationsMetric];};
 const integrity=()=>{const t=r.closedLoopCore.createBlankState('INTEGRITY-METRIC-PROJECT');e.ensureShape(t);
  t.projectData.tests.push(...realm([{id:'TEST-U',stage:6,active:true,fields:{TEST_ID:'TEST-U',EXECUTION_MODE:'UNAVAILABLE',REQUIRED_CAPABILITY:'none available'}},{id:'TEST-D',stage:6,active:true,fields:{TEST_ID:'TEST-D',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'application runtime'}},{id:'TEST-X',stage:6,active:false,fields:{TEST_ID:'TEST-X',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'shell'}}]));
  t.projectData.deterministicResults.push(...realm([{id:'DR-OK',stage:22,active:true,fields:{DETERMINISTIC_RESULT_ID:'DR-OK',DETERMINATION:'SATISFIED',EXACT_EVIDENCE:'observed output equals expected output byte for byte'}},{id:'DR-NONE',stage:22,active:false,fields:{DETERMINISTIC_RESULT_ID:'DR-NONE',DETERMINATION:'SATISFIED'}}]));
  const runs=[],contexts=[];for(let i=1;i<=10;i++){runs.push({id:'RUN-'+i,stage:11,active:true,scope:{iterationId:'IT-1',candidateId:'CAND-1'},fields:{RUN_ID:'RUN-'+i,ITERATION_ID:'IT-1',CANDIDATE_ID:'CAND-1',CONTEXT_ID:'CTX-'+i,CONTAMINATION_CHECK:'NONE'}});contexts.push({id:'CTX-'+i,stage:11,active:true,scope:{iterationId:'IT-1',candidateId:'CAND-1'},fields:{CONTEXT_ID:'CTX-'+i,RUN_ID:'RUN-'+i,EXTERNAL_CONTEXT_IDENTIFIER:'external-'+i,CONTAMINATION_STATUS:'NONE',AUTHORIZED_PROJECT_INPUTS:[]}});}
  t.projectData.runs.push(...realm(runs));t.projectData.freshContexts.push(...realm(contexts));return t;};
 const rr=(rows,{eventOrder=null}={})=>{const t=r.closedLoopCore.createBlankState('RELEASE-REVERSAL-PROJECT');e.ensureShape(t);t.projectData.releaseRecords.push(...realm(rows.map(([id,productId,determination,,active])=>({id,stage:27,active:active!==false,fields:{RELEASE_ID:id,PRODUCT_ID:productId,DETERMINATION:determination}}))));const events=(eventOrder||rows.map(row=>row[0])).map(id=>rows.find(row=>row[0]===id)).filter(row=>row[3]!==undefined).map(([id,,determination,eventSequence])=>({type:'RELEASE_DETERMINATION_CALCULATED',eventId:'EVENT-'+String(eventSequence).padStart(9,'0'),eventSequence,recordId:id,determination}));t.projectData.history.push(...realm(events));return t;},rrm=state=>e.operationalMetrics(state).releaseReversalsMetric;
 check('defect-timing-attributed-partition',()=>{const [b,a,f]=dt(timing());if(b.value!==2||b.disposition!=='SATISFIED'||b.countedIds.join()!=='DEF-A,DEF-B')throw new Error('DEFECT_TIMING_BEFORE_BASELINE_ORACLE');if(a.value!==2||a.countedIds.join()!=='DEF-C,DEF-D')throw new Error('DEFECT_TIMING_AFTER_BASELINE_ORACLE');if(f.value!==1||f.countedIds.join()!=='DEF-C'||!f.evidenceReferences.includes('adversarialResults:ADV-1'))throw new Error('DEFECT_TIMING_FINAL_VERIFICATION_ORACLE');if(b.denominator!==4||b.referenceBaselineId!=='BAS-1'||b.referenceBaselineSequence!==6||b.baselineFreezeEventCount!==1||f.finalVerificationWindow.lastStage!==25||f.finalVerificationWindow.reviewStatus!=='PENDING_INDEPENDENT_REVIEW')throw new Error('DEFECT_TIMING_UNIVERSE_SHAPE_ORACLE');});
 check('defect-timing-earliest-change-wins-over-later-update',()=>{const [b]=dt(timing());if(!b.countedIds.includes('DEF-B')||!b.evidenceReferences.includes('acceptedChanges:ACC-2')||b.evidenceReferences.includes('acceptedChanges:ACC-2b'))throw new Error('DEFECT_TIMING_CREATION_ATTRIBUTION_ORACLE');});
 check('defect-timing-unattributed-defect-is-unknown',()=>{const t=timing();t.projectData.defects.push(...realm([{id:'DEF-U',stage:14,active:true,eventSequence:2,fields:{DEFECT_ID:'DEF-U',STATUS:'CONFIRMED'}}]));for(const c of dt(t)){if(c.value!==null||c.disposition!=='UNKNOWN'||c.unknownIds.join()!=='DEF-U'||c.unknownEntries[0].reason!=='NO_COMMITTED_ACCEPTED_CHANGE_ATTRIBUTION')throw new Error('DEFECT_TIMING_UNATTRIBUTED_UNKNOWN_ORACLE');}
  t.projectData.acceptedChanges.push(...realm([{changeId:'ACC-U',jobId:t.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:12,canonicalRecordIds:['DEF-U']}]));const [,a]=dt(t);if(a.value!==3||a.disposition!=='SATISFIED')throw new Error('DEFECT_TIMING_ATTRIBUTION_RESTORES_ORACLE');});
 check('defect-timing-invalidated-creation-and-other-job-are-unknown',()=>{const t=timing();t.projectData.defects.push(...realm([{id:'DEF-I',stage:14,active:true,fields:{DEFECT_ID:'DEF-I',STATUS:'CONFIRMED'}},{id:'DEF-O',stage:14,active:true,fields:{DEFECT_ID:'DEF-O',STATUS:'CONFIRMED'}}]));
  t.projectData.acceptedChanges.push(...realm([{changeId:'ACC-I',jobId:t.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:5,invalidatedBy:'ACC-X',canonicalRecordIds:['DEF-I']},{changeId:'ACC-I2',jobId:t.job.JOB_ID,stage:16,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:10,canonicalRecordIds:['DEF-I']},{changeId:'ACC-O',jobId:'OTHER-JOB',stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:5,canonicalRecordIds:['DEF-O']}]));
  const [b]=dt(t);if(b.disposition!=='UNKNOWN'||b.unknownIds.join()!=='DEF-O'||b.unknownEntries.find(x=>x.id==='DEF-O').reason!=='NO_COMMITTED_ACCEPTED_CHANGE_ATTRIBUTION')throw new Error('DEFECT_TIMING_INVALID_ATTRIBUTION_UNKNOWN_ORACLE');
  const i=b.attributions.find(x=>x.id==='DEF-I');if(!b.countedIds.includes('DEF-I')||!i||i.changeId!=='ACC-I'||i.eventSequence!==5||i.attributionInvalidated!==true||i.invalidatingId!=='ACC-X'||!b.invalidatedAttributionIds.includes('DEF-I'))throw new Error('DEFECT_TIMING_INVALID_ATTRIBUTION_UNKNOWN_ORACLE');});
 check('defect-timing-real-downstream-invalidation-retains-discovery',()=>{const t=timing();t.projectData.eventSequence=11;e.invalidateDownstream(t,13,'CHG-X','Stage 13 comparison revised');const rows=t.projectData.defects;if(!rows.filter(x=>x.id!=='DEF-B').every(x=>x.active===false&&x.validity==='INVALIDATED'&&x.invalidatedBy==='CHG-X')||!t.projectData.acceptedChanges.filter(x=>x.changeId!=='ACC-2').every(x=>x.invalidatedBy==='CHG-X'))throw new Error('DEFECT_TIMING_REAL_INVALIDATION_FIXTURE_PRECONDITION');
  const [b,a,f]=dt(t);if(b.disposition!=='SATISFIED'||b.value!==2||a.value!==2||f.value!==1||b.countedIds.join()!=='DEF-A,DEF-B'||a.countedIds.join()!=='DEF-C,DEF-D'||f.countedIds.join()!=='DEF-C'||b.historicalConfirmedIds.join()!=='DEF-A,DEF-C,DEF-D'||b.invalidatedAttributionIds.join()!=='DEF-A,DEF-C,DEF-D')throw new Error('DEFECT_TIMING_REAL_INVALIDATION_RETENTION_ORACLE');
  const c=b.attributions.find(x=>x.id==='DEF-C');if(c.eventSequence!==9||c.invalidatingId!=='CHG-X'||c.rowValidity!=='INVALIDATED'||c.rowInvalidatedBy!=='CHG-X'||b.attributions.find(x=>x.id==='DEF-B').attributionInvalidated!==false)throw new Error('DEFECT_TIMING_REAL_INVALIDATION_ATTRIBUTION_ORACLE');});
 check('defect-timing-real-authority-change-retains-discovery',()=>{const t=timing();t.projectData.eventSequence=11;for(const row of t.projectData.defects)if(row.stage===14)row.sourceProposalId='PROP-'+row.id;for(const change of t.projectData.acceptedChanges)if(change.stage===14)change.proposalId='PROP-'+change.canonicalRecordIds[0];const event=e.invalidateStageForAuthorityChange(t,{stage:14,reason:'Operator corrected the Stage 14 authority.'});
  if(!t.projectData.defects.filter(x=>x.stage===14).every(x=>x.active===false&&x.validity==='INVALIDATED'&&x.invalidatedBy===event.eventId)||!t.projectData.acceptedChanges.filter(x=>x.stage===14).every(x=>x.invalidatedBy===event.eventId))throw new Error('DEFECT_TIMING_AUTHORITY_FIXTURE_PRECONDITION');
  const [b,a,f]=dt(t);if(b.disposition!=='SATISFIED'||b.value!==2||a.value!==2||f.value!==1||b.attributions.find(x=>x.id==='DEF-D').invalidatingId!==event.eventId||b.invalidatedAttributionIds.join()!=='DEF-A,DEF-C,DEF-D')throw new Error('DEFECT_TIMING_AUTHORITY_RETENTION_ORACLE');});
 check('defect-timing-rework-recommit-keeps-earliest-discovery',()=>{const t=timing();t.projectData.eventSequence=11;e.invalidateDownstream(t,13,'CHG-X','Stage 13 comparison revised');
  t.projectData.defects.push(...realm([{id:'DEF-C',stage:14,active:true,fields:{DEFECT_ID:'DEF-C',STATUS:'CONFIRMED'}},{id:'DEF-E',stage:14,active:true,fields:{DEFECT_ID:'DEF-E',STATUS:'CONFIRMED'}}]));t.projectData.acceptedChanges.push(...realm([{changeId:'ACC-3b',jobId:t.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:14,canonicalRecordIds:['DEF-C','DEF-E']}]));
  const [b,a]=dt(t);const c=a.attributions.find(x=>x.id==='DEF-C');if(a.denominator!==5||a.value!==3||a.countedIds.join()!=='DEF-C,DEF-D,DEF-E'||c.changeId!=='ACC-3'||c.eventSequence!==9||c.attributionInvalidated!==true||c.rowValidity!=='ACTIVE'||b.historicalConfirmedIds.includes('DEF-C')||a.attributions.find(x=>x.id==='DEF-E').attributionInvalidated!==false)throw new Error('DEFECT_TIMING_REWORK_EARLIEST_DISCOVERY_ORACLE');
  const d=timing();d.projectData.defects.push(...realm([{id:'DEF-C',stage:14,active:true,fields:{DEFECT_ID:'DEF-C',STATUS:'CONFIRMED'}}]));d.projectData.acceptedChanges.push(...realm([{changeId:'ACC-3c',jobId:d.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:2,canonicalRecordIds:['DEF-C']}]));const [b2,a2]=dt(d);if(a2.denominator!==4||!b2.countedIds.includes('DEF-C')||a2.countedIds.includes('DEF-C')||b2.attributions.find(x=>x.id==='DEF-C').changeId!=='ACC-3c')throw new Error('DEFECT_TIMING_REWORK_SINGLE_COUNT_ORACLE');});
 check('defect-timing-conflicting-provenance-is-unknown',()=>{const t=timing();t.projectData.acceptedChanges.push(...realm([{changeId:'ACC-1x',jobId:t.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:3,canonicalRecordIds:['DEF-A']}]));const [b]=dt(t);if(b.disposition!=='UNKNOWN'||b.unknownIds.join()!=='DEF-A'||b.unknownEntries[0].reason!=='CONFLICTING_ATTRIBUTION_SEQUENCE')throw new Error('DEFECT_TIMING_CONFLICTING_SEQUENCE_ORACLE');
  const s=timing();for(const row of s.projectData.defects)if(row.id==='DEF-D')row.active=false;s.projectData.defects.push(...realm([{id:'DEF-D',stage:14,active:false,fields:{DEFECT_ID:'DEF-D',STATUS:'REJECTED'}}]));const [b2]=dt(s);if(b2.disposition!=='UNKNOWN'||b2.unknownIds.join()!=='DEF-D'||b2.unknownEntries[0].reason!=='CONFLICTING_HISTORICAL_STATUS'||!b2.includedIds.includes('DEF-D'))throw new Error('DEFECT_TIMING_CONFLICTING_STATUS_ORACLE');
  const ok=timing();for(const row of ok.projectData.defects)if(row.id==='DEF-D')row.active=false;ok.projectData.defects.push(...realm([{id:'DEF-D',stage:14,active:true,fields:{DEFECT_ID:'DEF-D',STATUS:'REJECTED'}}]));const [b3]=dt(ok);if(b3.disposition!=='SATISFIED'||b3.denominator!==3||b3.includedIds.includes('DEF-D'))throw new Error('DEFECT_TIMING_ACTIVE_STATUS_WINS_ORACLE');});
 check('defect-timing-repeated-freeze-keeps-earliest-partition',()=>{const t=timing();t.projectData.history.push(...realm([{type:'BASELINE_FROZEN',eventSequence:20,baselineId:'BAS-2',stage:20}]));const [b,a]=dt(t);if(b.value!==2||a.value!==2||!a.countedIds.includes('DEF-C')||b.referenceBaselineId!=='BAS-1'||b.referenceBaselineSequence!==6||b.baselineFreezeEventCount!==2||b.latestBaselineId!=='BAS-2')throw new Error('DEFECT_TIMING_EARLIEST_FREEZE_PARTITION_ORACLE');});
 check('defect-timing-missing-or-incomplete-freeze-is-unknown',()=>{const t=timing();t.projectData.history.length=0;const [b]=dt(t);if(b.value!==null||b.disposition!=='UNKNOWN'||b.unknownIds.length!==4||!b.unknownEntries.every(x=>x.reason==='NO_BASELINE_FREEZE_EVENT')||b.baselineFreezeEventCount!==0)throw new Error('DEFECT_TIMING_NO_FREEZE_UNKNOWN_ORACLE');
  const t2=timing();t2.projectData.history.push(...realm([{type:'BASELINE_FROZEN',eventSequence:2,stage:20}]));const [b2]=dt(t2);if(b2.disposition!=='UNKNOWN'||!b2.unknownEntries.every(x=>x.reason==='BASELINE_FREEZE_PROVENANCE_INCOMPLETE'))throw new Error('DEFECT_TIMING_FREEZE_PROVENANCE_UNKNOWN_ORACLE');});
 check('defect-timing-unresolved-linkage-is-unknown',()=>{const t=timing();t.projectData.meaningResults.push(...realm([{id:'MR-GHOST',stage:23,active:true,fields:{MEANING_RESULT_ID:'MR-GHOST',DEFECT_ID:'DEF-GHOST'}}]));const [b,,f]=dt(t);if(b.disposition!=='SATISFIED'||f.disposition!=='UNKNOWN'||f.value!==null||f.unknownEntries[0].reason!=='LINKED_DEFECT_NOT_IN_UNIVERSE')throw new Error('DEFECT_TIMING_UNRESOLVED_LINKAGE_ORACLE');
  const t3=timing();t3.projectData.deterministicResults.push(...realm([{id:'DR-OUT',stage:17,active:true,fields:{DETERMINISTIC_RESULT_ID:'DR-OUT',DEFECT_ID:'DEF-D'}}]));const [,,f3]=dt(t3);if(f3.value!==1||f3.countedIds.includes('DEF-D'))throw new Error('DEFECT_TIMING_WINDOW_ORACLE');});
 check('defect-timing-violated-result-without-linkage-is-unknown',()=>{for(const row of [{id:'MR-NOLINK',stage:23,active:true,fields:{MEANING_RESULT_ID:'MR-NOLINK',DETERMINATION:'VIOLATED'}},{id:'MR-HIST',stage:23,active:false,fields:{MEANING_RESULT_ID:'MR-HIST',DETERMINATION:'VIOLATED'}},{id:'DR-APP',stage:22,active:true,source:'APPLICATION_TEST_RUNTIME',fields:{DETERMINISTIC_RESULT_ID:'DR-APP',APPLICATION_DETERMINATION:'VIOLATED'}}]){const t=timing();t.projectData[row.id.startsWith('DR')?'deterministicResults':'meaningResults'].push(...realm([row]));const [b,a,f]=dt(t);if(b.disposition!=='SATISFIED'||a.disposition!=='SATISFIED'||f.disposition!=='UNKNOWN'||f.value!==null||f.unknownIds.length!==1||!f.unknownIds[0].endsWith(':'+row.id)||f.unknownEntries[0].reason!=='VIOLATED_RESULT_WITHOUT_DEFECT_LINKAGE')throw new Error('DEFECT_TIMING_VIOLATED_UNLINKED_UNKNOWN_ORACLE');}
  const ok=timing();ok.projectData.meaningResults.push(...realm([{id:'MR-PASS',stage:23,active:true,fields:{MEANING_RESULT_ID:'MR-PASS',DETERMINATION:'SATISFIED'}},{id:'MR-OUT',stage:17,active:true,fields:{MEANING_RESULT_ID:'MR-OUT',DETERMINATION:'VIOLATED'}}]));const [,,f]=dt(ok);if(f.value!==1||f.disposition!=='SATISFIED')throw new Error('DEFECT_TIMING_VIOLATED_UNLINKED_SCOPE_ORACLE');});
 check('defect-timing-known-excluded-linkage-and-historical-confirmed-escape',()=>{const t=timing();t.projectData.defects.push(...realm([{id:'DEF-R',stage:14,active:true,fields:{DEFECT_ID:'DEF-R',STATUS:'REJECTED'}},{id:'DEF-H',stage:14,active:false,fields:{DEFECT_ID:'DEF-H',STATUS:'CONFIRMED'}},{id:'DEF-V',stage:14,active:false,fields:{DEFECT_ID:'DEF-V',STATUS:'CONFIRMED'}},{id:'DEF-V',stage:14,active:true,fields:{DEFECT_ID:'DEF-V',STATUS:'DUPLICATE'}}]));t.projectData.acceptedChanges.push(...realm([{changeId:'ACC-H',jobId:t.job.JOB_ID,stage:14,responseType:'DATA_PROPOSAL',status:'COMMITTED',eventSequence:10,canonicalRecordIds:['DEF-H']}]));t.projectData.meaningResults.push(...realm([{id:'MR-R',stage:23,active:false,fields:{MEANING_RESULT_ID:'MR-R',DETERMINATION:'VIOLATED',DEFECT_ID:'DEF-R'}}]));const [b,a,f]=dt(t);
  if(b.denominator!==5||!b.includedIds.includes('DEF-H')||b.includedIds.includes('DEF-R')||b.includedIds.includes('DEF-V')||b.historicalConfirmedIds.join()!=='DEF-H'||a.value!==3||!a.countedIds.includes('DEF-H'))throw new Error('DEFECT_TIMING_HISTORICAL_CONFIRMED_UNIVERSE_ORACLE');
  if(f.disposition!=='SATISFIED'||f.value!==1||!f.excludedIds.some(x=>x.id==='meaningResults:MR-R'&&x.reason==='LINKED_DEFECT_NOT_CONFIRMED:REJECTED'&&x.defectId==='DEF-R'))throw new Error('DEFECT_TIMING_KNOWN_EXCLUDED_LINKAGE_ORACLE');});
 check('defect-timing-later-freeze-provenance-does-not-invalidate-reference',()=>{const t=timing();t.projectData.history.push(...realm([{type:'BASELINE_FROZEN',eventSequence:20,stage:20}]));const [b,a]=dt(t);if(b.disposition!=='SATISFIED'||b.value!==2||a.value!==2||b.referenceBaselineId!=='BAS-1'||b.referenceBaselineSequence!==6||b.baselineFreezeEventCount!==2||b.latestBaselineId!==null)throw new Error('DEFECT_TIMING_REFERENCE_PROVENANCE_ORACLE');
  const t2=timing();t2.projectData.history.push(...realm([{type:'BASELINE_FROZEN',baselineId:'BAS-X',stage:20}]));const [b2]=dt(t2);if(b2.disposition!=='UNKNOWN'||!b2.unknownEntries.every(x=>x.reason==='BASELINE_FREEZE_PROVENANCE_INCOMPLETE'))throw new Error('DEFECT_TIMING_UNORDERED_FREEZE_UNKNOWN_ORACLE');});
 check('defect-timing-overview-shows-values-and-unknown',()=>{const render=state=>{const m=e.operationalMetrics(state),ctx=createVerifierRuntime({current:state,core:{STAGES:[]},engine:{workflowProgressState:()=>({completedStageCount:0,resolvedHistoricalStages:[],workflowComplete:false}),openBlockers:()=>[],operationalMetrics:()=>m},canonicalCurrentStage:()=>1,statusClass:()=>'',label:x=>x||'',esc:x=>String(x||''),safe:x=>Array.isArray(x)?x:[],nextActionMarkup:()=>'',stageList:()=>''}),start=uiSource.indexOf('function overview('),end=uiSource.indexOf('\nfunction ',start+1);createVerifierRuntime.loadScript(ctx,uiSource.slice(start,end)+';globalThis.metricSafetyOverview=overview;');return ctx.metricSafetyOverview();};
  const attributed=render(timing());for(const expected of ['Defects caught before baseline: <strong>2</strong>','Defects found after baseline: <strong>2</strong>','Defects found during final verification: <strong>1</strong>','reference baseline BAS-1, freeze event #6, 1 freeze event)','Stage 22–25 result records (window pending independent review)','retained and flagged, not discarded'])if(!attributed.includes(expected))throw new Error('DEFECT_TIMING_UI_VALUE_ORACLE');const invalidatedState=timing();invalidatedState.projectData.eventSequence=11;e.invalidateDownstream(invalidatedState,13,'CHG-X','test');const invalidatedText=render(invalidatedState);if(!invalidatedText.includes('(3 retained after invalidation)')||!invalidatedText.includes('Defects found after baseline: <strong>2</strong>'))throw new Error('DEFECT_TIMING_UI_RETAINED_ATTRIBUTION_ORACLE');
  if(attributed.includes('Observed silent failures: <strong>2</strong>')||attributed.includes('Observed silent failures: <strong>1</strong>'))throw new Error('DEFECT_TIMING_UI_PROXY_NOT_RELABELLED_ORACLE');
  const reversal=render(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED',9]]));for(const expected of ['Release reversals: <strong>1</strong>','Release determinations: <strong>2</strong>','Products: <strong>1</strong>','counted once per approval, including before final delivery'])if(!reversal.includes(expected))throw new Error('RELEASE_REVERSAL_UI_VALUE_ORACLE');if(!render(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED']])).includes('Release reversals: <strong>UNKNOWN</strong>')||!render(rr([])).includes('Release reversals: <strong>UNKNOWN</strong>'))throw new Error('RELEASE_REVERSAL_UI_UNKNOWN_ORACLE');
  const integrityText=render(integrity());for(const expected of ['Blocked capabilities: <strong>1</strong>','Evidence-insufficiency failures: <strong>1</strong>','Independence violations: <strong>0</strong>','Capability, evidence and independence — this project only'])if(!integrityText.includes(expected))throw new Error('INTEGRITY_UI_VALUE_ORACLE');const blankText=render((()=>{const s=r.closedLoopCore.createBlankState('INTEGRITY-UI-BLANK');e.ensureShape(s);return s;})());for(const label of ['Blocked capabilities','Evidence-insufficiency failures','Independence violations'])if(!blankText.includes(label+': <strong>UNKNOWN</strong>'))throw new Error('INTEGRITY_UI_UNKNOWN_ORACLE');
  const unattributed=timing();unattributed.projectData.defects.push(...realm([{id:'DEF-U',stage:14,active:true,fields:{DEFECT_ID:'DEF-U',STATUS:'CONFIRMED'}}]));const text=render(unattributed);for(const label of ['Defects caught before baseline','Defects found after baseline','Defects found during final verification'])if(!text.includes(label+': <strong>UNKNOWN</strong>'))throw new Error('DEFECT_TIMING_UI_UNKNOWN_ORACLE');
  const blank=r.closedLoopCore.createBlankState('UI-DEFECT-TIMING-BLANK');e.ensureShape(blank);const empty=render(blank);if(!empty.includes('Defects caught before baseline: <strong>UNKNOWN</strong>')||!empty.includes('(no baseline freeze event yet)'))throw new Error('DEFECT_TIMING_UI_EMPTY_UNKNOWN_ORACLE');});
 check('release-reversal-counts-withdrawn-approval-before-delivery',()=>{const m=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED',9]],{eventOrder:['REL-2','REL-1']}));if(m.value!==1||m.disposition!=='SATISFIED'||m.countedIds.join()!=='REL-2'||m.denominator!==2||m.reversals.length!==1||m.reversals[0].approvalReleaseId!=='REL-1'||m.reversals[0].approvalSequence!==5||m.reversals[0].revocationReleaseId!=='REL-2'||m.reversals[0].revocationSequence!==9||m.reversals[0].productId!=='P1')throw new Error('RELEASE_REVERSAL_WITHDRAWN_APPROVAL_ORACLE');if(!m.excludedIds.some(x=>x.id==='REL-1'&&x.reason==='ALLOWING_DETERMINATION_LATER_WITHDRAWN')||!m.evidenceReferences.includes('history:EVENT-000000005')||!m.evidenceReferences.includes('releaseRecords:REL-2'))throw new Error('RELEASE_REVERSAL_EVIDENCE_ORACLE');});
 check('release-reversal-re-approval-then-revocation-counts-each',()=>{const m=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','REJECTED',9,false],['REL-3','P1','ACCEPTED',12,false],['REL-4','P1','BLOCKED',15]]));if(m.value!==2||m.countedIds.join()!=='REL-2,REL-4'||m.reversals.map(x=>x.approvalReleaseId).join()!=='REL-1,REL-3')throw new Error('RELEASE_REVERSAL_REAPPROVAL_ORACLE');const once=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','ACCEPTED',8,false],['REL-3','P1','REJECTED',9]]));if(once.value!==1||once.reversals[0].approvalReleaseId!=='REL-2'||!once.excludedIds.some(x=>x.id==='REL-1'&&x.reason==='ALLOWING_DETERMINATION'))throw new Error('RELEASE_REVERSAL_LATEST_OPEN_APPROVAL_ORACLE');});
 check('release-reversal-repeated-non-allowing-counts-once',()=>{const none=rrm(rr([['REL-1','P1','BLOCKED',2,false],['REL-2','P1','ACCEPTED',5]]));if(none.value!==0||none.disposition!=='SATISFIED'||!none.excludedIds.some(x=>x.id==='REL-1'&&x.reason==='NON_ALLOWING_WITHOUT_PRIOR_APPROVAL'))throw new Error('RELEASE_REVERSAL_NO_PRIOR_APPROVAL_ORACLE');const m=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED',9,false],['REL-3','P1','BLOCKED',12,false],['REL-4','P1','REJECTED',15]]));if(m.value!==1||m.countedIds.join()!=='REL-2'||!['REL-3','REL-4'].every(id=>m.excludedIds.some(x=>x.id===id&&x.reason==='NON_ALLOWING_WITHOUT_PRIOR_APPROVAL')))throw new Error('RELEASE_REVERSAL_REPEATED_NON_ALLOWING_ORACLE');});
 check('release-reversal-different-products-not-paired',()=>{const m=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P2','BLOCKED',9]]));if(m.value!==0||m.disposition!=='SATISFIED'||m.productIds.join()!=='P1,P2'||!m.excludedIds.some(x=>x.id==='REL-1'&&x.reason==='ALLOWING_DETERMINATION')||!m.excludedIds.some(x=>x.id==='REL-2'&&x.reason==='NON_ALLOWING_WITHOUT_PRIOR_APPROVAL'))throw new Error('RELEASE_REVERSAL_PRODUCT_BOUNDARY_ORACLE');const both=rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P2','ACCEPTED',6,false],['REL-3','P2','REJECTED',9,false],['REL-4','P1','BLOCKED',10]]));if(both.value!==2||both.reversals.map(x=>x.productId+':'+x.approvalReleaseId+'>'+x.revocationReleaseId).join()!=='P2:REL-2>REL-3,P1:REL-1>REL-4')throw new Error('RELEASE_REVERSAL_PER_PRODUCT_PAIRING_ORACLE');});
 check('release-reversal-missing-order-or-product-is-unknown',()=>{const expect=(m,reason,id)=>{if(m.value!==null||m.disposition!=='UNKNOWN'||!m.unknownEntries.some(x=>x.reason===reason&&(id===undefined||x.id===id)))throw new Error('RELEASE_REVERSAL_PROVENANCE_UNKNOWN_ORACLE:'+reason);};
  expect(rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED']])),'NO_DETERMINATION_EVENT','REL-2');
  expect(rrm(rr([['REL-1','UNKNOWN','ACCEPTED',5,false],['REL-2','P1','BLOCKED',9]])),'PRODUCT_LINKAGE_MISSING','REL-1');
  const unordered=rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','BLOCKED',9]]);delete unordered.projectData.history[1].eventSequence;expect(rrm(unordered),'DETERMINATION_EVENT_ORDER_MISSING','REL-2');
  const ghost=rr([['REL-1','P1','ACCEPTED',5]]);ghost.projectData.history.push(...realm([{type:'RELEASE_DETERMINATION_CALCULATED',eventId:'EVENT-000000007',eventSequence:7,recordId:'REL-GHOST',determination:'BLOCKED'}]));expect(rrm(ghost),'DETERMINATION_EVENT_RECORD_MISSING','history:EVENT-000000007');
  expect(rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','UNDETERMINED',9]])),'UNDETERMINED_AFTER_APPROVAL','REL-2');
  expect(rrm(rr([['REL-1','P1','ACCEPTED',5,false],['REL-2','P1','WITHDRAWN',9]])),'UNRECOGNIZED_DETERMINATION:WITHDRAWN','REL-2');
  const dup=rr([['REL-1','P1','ACCEPTED',5]]);dup.projectData.history.push(...realm([{type:'RELEASE_DETERMINATION_CALCULATED',eventId:'EVENT-000000008',eventSequence:8,recordId:'REL-1',determination:'ACCEPTED'}]));expect(rrm(dup),'DUPLICATE_DETERMINATION_EVENTS','REL-1');
  const fine=rrm(rr([['REL-1','P1','UNDETERMINED',5,false],['REL-2','P1','ACCEPTED',9]]));if(fine.value!==0||fine.disposition!=='SATISFIED'||!fine.excludedIds.some(x=>x.id==='REL-1'&&x.reason==='UNDETERMINED_WITHOUT_PRIOR_APPROVAL'))throw new Error('RELEASE_REVERSAL_UNDETERMINED_SCOPE_ORACLE');});
 check('blocked-capabilities-counts-unavailable-definitions',()=>{const [b]=im(integrity());if(b.value!==1||b.disposition!=='SATISFIED'||b.denominator!==3||b.countedIds.join()!=='TEST-U'||!b.excludedIds.some(x=>x.id==='TEST-D'&&x.reason==='EXECUTABLE_MODE:APPLICATION_DETERMINISTIC')||!b.excludedIds.some(x=>x.id==='TEST-X'))throw new Error('BLOCKED_CAPABILITIES_COUNT_ORACLE');
  const t=integrity();t.projectData.tests.push(...realm([{id:'TEST-M',stage:6,active:true,fields:{TEST_ID:'TEST-M',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL'}},{id:'TEST-E',stage:6,active:true,fields:{TEST_ID:'TEST-E',REQUIRED_CAPABILITY:'shell'}}]));const [b2]=im(t);if(b2.value!==null||b2.disposition!=='UNKNOWN'||b2.unknownIds.join()!=='TEST-E,TEST-M'||b2.unknownEntries.find(x=>x.id==='TEST-M').reason!=='CAPABILITY_IDENTITY_MISSING'||b2.unknownEntries.find(x=>x.id==='TEST-E').reason!=='EXECUTION_MODE_MISSING')throw new Error('BLOCKED_CAPABILITIES_UNKNOWN_ORACLE');});
 check('evidence-insufficiency-counts-evaluator-failures',()=>{const [,v]=im(integrity());if(v.value!==1||v.disposition!=='SATISFIED'||v.denominator!==2||v.countedIds.join()!=='deterministicResults:DR-NONE'||!Array.isArray(v.insufficiencyReasons['deterministicResults:DR-NONE'])||!v.insufficiencyReasons['deterministicResults:DR-NONE'].some(x=>/No substantive evidence/.test(x))||!v.excludedIds.some(x=>x.id==='deterministicResults:DR-OK'&&x.reason==='EVIDENCE_SUFFICIENT'))throw new Error('EVIDENCE_INSUFFICIENCY_COUNT_ORACLE');
  const t=integrity();t.projectData.meaningResults.push(...realm([{id:'MR-1',stage:23,active:true,fields:{MEANING_RESULT_ID:'MR-1',DETERMINATION:'SATISFIED',EXACT_EVIDENCE:'meaning compared'}}]));const [,v2]=im(t);if(v2.value!==2||!v2.countedIds.includes('meaningResults:MR-1'))throw new Error('EVIDENCE_INSUFFICIENCY_MEANING_FIELDS_ORACLE');});
 check('independence-violations-counts-affected-runs',()=>{const [,,i]=im(integrity());if(i.value!==0||i.disposition!=='SATISFIED'||i.denominator!==10||i.iterationDeterminations['IT-1'].determination!=='APPLICATION_ESTABLISHED'||!i.excludedIds.every(x=>x.reason==='INDEPENDENCE_ESTABLISHED'))throw new Error('INDEPENDENCE_ESTABLISHED_ORACLE');
  const t=integrity();t.projectData.freshContexts.find(x=>x.id==='CTX-2').fields.EXTERNAL_CONTEXT_IDENTIFIER='external-1';const [,,i2]=im(t);if(i2.value!==2||i2.disposition!=='SATISFIED'||i2.countedIds.join()!=='RUN-1,RUN-2'||i2.iterationDeterminations['IT-1'].determination!=='VIOLATED'||!i2.excludedIds.some(x=>x.id==='RUN-3'&&x.reason==='ITERATION_VIOLATION_NOT_ATTRIBUTED_TO_RUN'))throw new Error('INDEPENDENCE_VIOLATION_COUNT_ORACLE');
  const t3=integrity();t3.projectData.runs.push(...realm([{id:'RUN-OLD',stage:11,active:false,scope:{iterationId:'IT-1',candidateId:'CAND-1'},fields:{RUN_ID:'RUN-OLD',ITERATION_ID:'IT-1',CANDIDATE_ID:'CAND-1',CONTEXT_ID:'CTX-OLD',CONTAMINATION_CHECK:'NONE'}}]));const [,,i3]=im(t3);if(i3.value!==0||i3.denominator!==11||!i3.excludedIds.some(x=>x.id==='RUN-OLD'&&x.reason==='RETAINED_RUN_NOT_IN_CURRENT_EVALUATION'))throw new Error('INDEPENDENCE_RETAINED_RUN_ORACLE');});
 check('independence-not-established-is-unknown',()=>{const t=integrity();t.projectData.runs.find(x=>x.id==='RUN-4').rawResponseId='RAW-MISSING';const [,,i]=im(t);if(i.value!==null||i.disposition!=='UNKNOWN'||i.iterationDeterminations['IT-1'].determination!=='UNKNOWN'||i.unknownIds.length!==10||!i.unknownEntries.every(x=>x.reason==='INDEPENDENCE_NOT_ESTABLISHED'&&x.iterationId==='IT-1'))throw new Error('INDEPENDENCE_UNKNOWN_ORACLE');
  const t2=integrity();t2.projectData.runs.push(...realm([{id:'RUN-NOIT',stage:11,active:true,fields:{RUN_ID:'RUN-NOIT',CONTEXT_ID:'CTX-Z',CONTAMINATION_CHECK:'NONE'}}]));const [,,i2]=im(t2);if(i2.disposition!=='UNKNOWN'||!i2.unknownEntries.some(x=>x.id==='RUN-NOIT'&&x.reason==='ITERATION_LINKAGE_MISSING'))throw new Error('INDEPENDENCE_LINKAGE_UNKNOWN_ORACLE');});
 check('integrity-empty-universes-are-unknown',()=>{const t=r.closedLoopCore.createBlankState('INTEGRITY-EMPTY');e.ensureShape(t);for(const c of im(t)){if(c.denominator!==0||c.value!==null||c.disposition!=='UNKNOWN'||!c.emptyUniverseReason)throw new Error('INTEGRITY_EMPTY_UNIVERSE_ORACLE');}});
 check('release-reversal-empty-universe-is-unknown',()=>{const m=rrm(rr([]));if(m.denominator!==0||m.value!==null||m.disposition!=='UNKNOWN'||!m.emptyUniverseReason||m.reversals.length!==0)throw new Error('RELEASE_REVERSAL_EMPTY_UNIVERSE_ORACLE');});
 check('defect-timing-empty-universe-is-unknown',()=>{const t=r.closedLoopCore.createBlankState('DEFECT-TIMING-EMPTY');e.ensureShape(t);for(const c of dt(t)){if(c.denominator!==0||c.value!==null||c.disposition!=='UNKNOWN'||!c.emptyUniverseReason)throw new Error('DEFECT_TIMING_EMPTY_UNIVERSE_ORACLE');}});
 check('actual-overview-shows-unknown',()=>{const state=r.closedLoopCore.createBlankState('UI-METRIC-PROJECT');e.ensureShape(state);const m=e.operationalMetrics(state),ctx=createVerifierRuntime({current:state,core:{STAGES:[]},engine:{workflowProgressState:()=>({completedStageCount:0,resolvedHistoricalStages:[],workflowComplete:false}),openBlockers:()=>[],operationalMetrics:()=>({...m,materiallyIndependentAcceptedOperations:1})},canonicalCurrentStage:()=>1,statusClass:()=>'',label:x=>x||'',esc:x=>String(x||''),safe:x=>Array.isArray(x)?x:[],nextActionMarkup:()=>'',stageList:()=>''}),start=uiSource.indexOf('function overview('),end=uiSource.indexOf('\nfunction ',start+1);createVerifierRuntime.loadScript(ctx,uiSource.slice(start,end)+';globalThis.metricSafetyOverview=overview;');const text=ctx.metricSafetyOverview();if(!text.includes('Observed silent failures: <strong>UNKNOWN</strong>')||text.includes('Zero silent failures observed'))throw new Error('METRIC_SAFETY_UI_UNKNOWN_ORACLE');});
 // §31 scalar operational counts are exact record-derived counts over every retained row (inactive rows included, as the producer reads them). Rows are built inside the verifier realm so the canonical hasher sees plain objects. CHARACTERIZATION only: pins the current counting rule, asserts no semantic conformance.
 const scalar=r.closedLoopCore.createBlankState('SCALAR-METRIC-PROJECT');e.ensureShape(scalar);
 scalar.projectData.artifactIdentities.push(...realm([{id:'AID-SAFETY-1',stage:28,active:true,fields:{ARTIFACT_IDENTITY_ID:'AID-SAFETY-1',EXACT_HASH_MATCH:'TRUE',EXACT_SIZE_MATCH:'TRUE'}},{id:'AID-SAFETY-2',stage:28,active:true,fields:{ARTIFACT_IDENTITY_ID:'AID-SAFETY-2',EXACT_HASH_MATCH:'FALSE',EXACT_SIZE_MATCH:'TRUE'}},{id:'AID-SAFETY-3',stage:28,active:true,fields:{ARTIFACT_IDENTITY_ID:'AID-SAFETY-3',EXACT_HASH_MATCH:'TRUE',EXACT_SIZE_MATCH:'FALSE'}},{id:'AID-SAFETY-4',stage:28,active:false,fields:{ARTIFACT_IDENTITY_ID:'AID-SAFETY-4',EXACT_HASH_MATCH:'FALSE',EXACT_SIZE_MATCH:'FALSE'}}]));
 scalar.projectData.regressionExecutions.push(...realm([{id:'REX-SAFETY-1',stage:15,active:true,fields:{REGRESSION_EXECUTION_ID:'REX-SAFETY-1',PHASE:'PRE_CORRECTION',RESULT:'FAILED'}},{id:'REX-SAFETY-2',stage:17,active:true,fields:{REGRESSION_EXECUTION_ID:'REX-SAFETY-2',PHASE:'POST_CORRECTION',RESULT:'VIOLATED'}},{id:'REX-SAFETY-3',stage:17,active:true,fields:{REGRESSION_EXECUTION_ID:'REX-SAFETY-3',PHASE:'POST_CORRECTION',RESULT:'SATISFIED'}},{id:'REX-SAFETY-4',stage:19,active:false,fields:{REGRESSION_EXECUTION_ID:'REX-SAFETY-4',PHASE:'POST_CORRECTION',RESULT:'FAIL'}}]));
 check('artifact-identity-mismatch-count-characterization',()=>{if(e.operationalMetrics(scalar).artifactIdentityMismatches!==3)throw new Error('ARTIFACT_IDENTITY_MISMATCH_COUNT_ORACLE');});
 check('regression-recurrence-count-characterization',()=>{if(e.operationalMetrics(scalar).regressionRecurrences!==2)throw new Error('REGRESSION_RECURRENCE_COUNT_ORACLE');});
 return {passed:failures.length===0,cases,failures,synthetic:true,actualBrowser:false,closedMetricUniversesProved:false,boundary:'Two §31 unknown observation populations, already suppressed zero-failure bound, and the three attribution-based §31 defect-timing carriers (earliest-freeze partition, result-linkage final verification over stages 22-25 pending review) with UNKNOWN whenever attribution, reference-freeze provenance, linkage or universe is unresolved or conflicting or a VIOLATED in-window result names no defect, historical discovery attribution retained and flagged through real downstream and authority invalidation and same-id rework, and known-excluded linkage to non-confirmed defects plus inactive confirmed escapes resolved across all defect-row statuses, including their extracted-overview display, and the §31 release-reversal carrier (approved determination withdrawn by a later non-allowing determination of the same product, ordered by recorded determination events, counted once per approval, UNKNOWN when order, product linkage or vocabulary is unresolved) with its extracted-overview display; the legacy silent-failure proxy is retained and not relabelled; two CHARACTERIZATION controls that pin the current counting rules of the §31 scalar proxies (artifact identity mismatches count inactive rows and non-TRUE values including UNKNOWN; regression recurrences count every non-PRE_CORRECTION failed execution) without asserting their semantic conformance, and the three §31 integrity carriers (blocked capabilities from the UNAVAILABLE execution-mode rule, evidence-insufficiency failures from the engine evidence evaluator, independence violations from the RUN_BATCH context-independence evaluation; UNKNOWN for missing mode/capability identity, missing iteration linkage or unestablished independence) with their extracted-overview display; actual command/migration writers and extracted overview, no closed observation universe or whole-metric conformance.'};
}
function verifyOperationalMetricSafetyFaultControls(source=fs.readFileSync('workflow-engine.js','utf8'),uiSource=fs.readFileSync('app-core.js','utf8')){
 const faults=[];for(const [name,before,after,expectedCase,oracle]of [
 ['silent-zero','observedSilentFailures:null','observedSilentFailures:0','empty-history-universe-unproved','SILENT_FAILURE_UNIVERSE_UNKNOWN_ORACLE'],
 ['human-zero','humanCorrectionFrequency:null','humanCorrectionFrequency:0','empty-history-universe-unproved','HUMAN_CORRECTION_UNIVERSE_UNKNOWN_ORACLE'],
 ['bound-favorable','zeroFailure95PercentUpperBound:null','zeroFailure95PercentUpperBound:0.3','existing-rule-of-three-suppression','RULE_OF_THREE_EXISTING_SUPPRESSION_ORACLE']]){
 const at=source.indexOf('function metrics(p){'),body=source.slice(at);if(at<0||body.split(before).length!==2)throw new Error('METRIC_SAFETY_FAULT_ANCHOR:'+name);const result=verifyOperationalMetricSafetyControls(source.slice(0,at)+body.replace(before,after),uiSource);
 if(!result.failures.some(row=>row.caseId===expectedCase&&row.message===oracle))throw new Error('METRIC_SAFETY_FAULT_NOT_DETECTED:'+name);faults.push({name,expectedCase,oracle,detected:true});}
  // Defect-timing producers live in defectTimingMetrics (base engine); anchor them in the whole source.
 for(const [name,before,after,expectedCase,oracle]of [
 ['timing-redates-invalidated-creation',"if(change?.jobId!==jobId||change.status!=='COMMITTED'||change.responseType!=='DATA_PROPOSAL'||!Number.isInteger(change.eventSequence))continue;","if(change?.jobId!==jobId||change.status!=='COMMITTED'||change.responseType!=='DATA_PROPOSAL'||!Number.isInteger(change.eventSequence)||change.invalidatedBy)continue;",'defect-timing-real-downstream-invalidation-retains-discovery','DEFECT_TIMING_REAL_INVALIDATION_RETENTION_ORACLE'],
 ['timing-discards-invalidated-discovery',"attributions.push({id,changeId:attributed.changeId,","if(attributed.invalidatedBy){unknownEntries.push({id,reason:'CREATION_ATTRIBUTION_INVALIDATED'});continue;}attributions.push({id,changeId:attributed.changeId,",'defect-timing-real-authority-change-retains-discovery','DEFECT_TIMING_AUTHORITY_RETENTION_ORACLE'],
 ['timing-tolerates-conflicting-sequence',"else if(change.eventSequence===previous.eventSequence&&change.changeId!==previous.changeId)previous.conflicting=true;","",'defect-timing-conflicting-provenance-is-unknown','DEFECT_TIMING_CONFLICTING_SEQUENCE_ORACLE'],
 ['timing-ignores-job-boundary',"if(change?.jobId!==jobId||change.status!=='COMMITTED'","if(change.status!=='COMMITTED'",'defect-timing-invalidated-creation-and-other-job-are-unknown','DEFECT_TIMING_INVALID_ATTRIBUTION_UNKNOWN_ORACLE'],
 ['timing-latest-change-wins',"if(previous===undefined||change.eventSequence<previous.eventSequence)","if(previous===undefined||change.eventSequence>previous.eventSequence)",'defect-timing-earliest-change-wins-over-later-update','DEFECT_TIMING_CREATION_ATTRIBUTION_ORACLE'],
 ['timing-partitions-by-latest-freeze',"reference=earliestFreeze&&typeof earliestFreeze.baselineId==='string'&&earliestFreeze.baselineId.length>0?earliestFreeze:null;","reference=latestFreeze&&typeof latestFreeze.baselineId==='string'&&latestFreeze.baselineId.length>0?latestFreeze:null;",'defect-timing-repeated-freeze-keeps-earliest-partition','DEFECT_TIMING_EARLIEST_FREEZE_PARTITION_ORACLE'],
 ['timing-final-verification-from-defect-stage',"if(linkage.has(id)){finalVerification.push(id);for(const ref of linkage.get(id))attributionEvidence.add(ref);}","finalVerification.push(id);",'defect-timing-attributed-partition','DEFECT_TIMING_FINAL_VERIFICATION_ORACLE'],
 ['timing-final-window-widened',"if(!(stage>=DEFECT_TIMING_FINAL_VERIFICATION_WINDOW.first&&stage<=DEFECT_TIMING_FINAL_VERIFICATION_WINDOW.last))continue;","",'defect-timing-unresolved-linkage-is-unknown','DEFECT_TIMING_WINDOW_ORACLE'],
 ['timing-violated-unlinked-guard-removed',"if(!defectId){if(controlledOutcome(claimedDetermination(collection,record))==='VIOLATED')unresolvedLinkage.push({id:resultRef,reason:'VIOLATED_RESULT_WITHOUT_DEFECT_LINKAGE'});continue;}","if(!defectId)continue;",'defect-timing-violated-result-without-linkage-is-unknown','DEFECT_TIMING_VIOLATED_UNLINKED_UNKNOWN_ORACLE'],
 ['timing-drops-historical-confirmed-escape',"if(!confirmedDefectRecord(record))continue;universe.push(id);","if(!confirmedDefectRecord(record)||record.active===false)continue;universe.push(id);",'defect-timing-known-excluded-linkage-and-historical-confirmed-escape','DEFECT_TIMING_HISTORICAL_CONFIRMED_UNIVERSE_ORACLE'],
 ['reversal-counts-repeated-non-allowing',"openApproval.delete(productKey(row));","",'release-reversal-repeated-non-allowing-counts-once','RELEASE_REVERSAL_REPEATED_NON_ALLOWING_ORACLE'],
 ['reversal-ignores-product-boundary',"const productKey=row=>row.productId,","const productKey=row=>'*',",'release-reversal-different-products-not-paired','RELEASE_REVERSAL_PRODUCT_BOUNDARY_ORACLE'],
 ['reversal-counts-non-allowing-without-approval',"if(!open){excluded.push({id:row.id,reason:'NON_ALLOWING_WITHOUT_PRIOR_APPROVAL'});continue;}","if(!open)open=row;",'release-reversal-repeated-non-allowing-counts-once','RELEASE_REVERSAL_NO_PRIOR_APPROVAL_ORACLE'],
 ['reversal-uses-history-array-order',"ordered.sort((a,b)=>a.eventSequence-b.eventSequence);","",'release-reversal-counts-withdrawn-approval-before-delivery','RELEASE_REVERSAL_WITHDRAWN_APPROVAL_ORACLE'],
 ['reversal-tolerates-missing-determination-event',"for(const id of includedIds)if(!seen.has(id))unknownEntries.push({id,reason:'NO_DETERMINATION_EVENT'});","",'release-reversal-missing-order-or-product-is-unknown','RELEASE_REVERSAL_PROVENANCE_UNKNOWN_ORACLE:NO_DETERMINATION_EVENT'],
 ['identity-mismatch-ignores-size',"!truth(recordValue(r,'EXACT_HASH_MATCH'))||!truth(recordValue(r,'EXACT_SIZE_MATCH'))","!truth(recordValue(r,'EXACT_HASH_MATCH'))",'artifact-identity-mismatch-count-characterization','ARTIFACT_IDENTITY_MISMATCH_COUNT_ORACLE'],
 ['recurrence-counts-pre-correction',"upper(recordValue(r,'PHASE'))!=='PRE_CORRECTION'&&['VIOLATED','FAILED','FAIL']","['VIOLATED','FAILED','FAIL']",'regression-recurrence-count-characterization','REGRESSION_RECURRENCE_COUNT_ORACLE'],
 ['capability-counts-every-non-deterministic-mode',"if(mode==='UNAVAILABLE'){blocked.push(id);continue;}","if(mode!=='APPLICATION_DETERMINISTIC'){blocked.push(id);continue;}",'blocked-capabilities-counts-unavailable-definitions','BLOCKED_CAPABILITIES_COUNT_ORACLE'],
 ['capability-tolerates-missing-mode',"if(!mode){testUnknown.push({id,reason:'EXECUTION_MODE_MISSING'});continue;}","",'blocked-capabilities-counts-unavailable-definitions','BLOCKED_CAPABILITIES_UNKNOWN_ORACLE'],
 ['evidence-ignores-evaluator',"if(!sufficiency.sufficient){insufficient.push(id);insufficiencyReasons[id]=[...sufficiency.reasons];}","if(false){insufficient.push(id);insufficiencyReasons[id]=[...sufficiency.reasons];}",'evidence-insufficiency-counts-evaluator-failures','EVIDENCE_INSUFFICIENCY_COUNT_ORACLE'],
 ['independence-counts-unaffected-runs',"if(ev.determination==='VIOLATED'){if(affected.has(id))violations.push(id);else runExcluded.push({id,reason:'ITERATION_VIOLATION_NOT_ATTRIBUTED_TO_RUN'});}","if(ev.determination==='VIOLATED'){violations.push(id);}",'independence-violations-counts-affected-runs','INDEPENDENCE_VIOLATION_COUNT_ORACLE'],
 ['independence-treats-unestablished-as-established',"else if(ev.determination==='UNKNOWN')runUnknown.push({id,reason:'INDEPENDENCE_NOT_ESTABLISHED',iterationId});","",'independence-not-established-is-unknown','INDEPENDENCE_UNKNOWN_ORACLE'],
 ['timing-all-freeze-provenance-required',"reference=earliestFreeze&&typeof earliestFreeze.baselineId==='string'&&earliestFreeze.baselineId.length>0?earliestFreeze:null;","reference=earliestFreeze&&freezes.every(row=>typeof row.baselineId==='string'&&row.baselineId.length>0)?earliestFreeze:null;",'defect-timing-later-freeze-provenance-does-not-invalidate-reference','DEFECT_TIMING_REFERENCE_PROVENANCE_ORACLE']]){
 if(source.split(before).length!==2)throw new Error('METRIC_SAFETY_FAULT_ANCHOR:'+name);const result=verifyOperationalMetricSafetyControls(source.replace(before,after),uiSource);
 if(!result.failures.some(row=>row.caseId===expectedCase&&row.message===oracle))throw new Error('METRIC_SAFETY_FAULT_NOT_DETECTED:'+name);faults.push({name,expectedCase,oracle,detected:true});}
 return faults;
}
if(process.argv.includes('--operational-metric-safety-only')){const report=verifyOperationalMetricSafetyControls();if(report.passed)report.owningFaults=verifyOperationalMetricSafetyFaultControls();console.log(JSON.stringify({operationalMetricSafety:report},null,2));process.exit(report.passed?0:1);}
globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const core=globalThis.closedLoopCore,schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine,prompts=globalThis.closedLoopPromptEngine,ingestion=globalThis.closedLoopResponseIngestion,store=globalThis.closedLoopProjectStore,hash=globalThis.closedLoopHash;
if(!core||!schema||!engine||!prompts||!ingestion||!store)throw new Error('Responsible-layer modules failed to load.');
const assert=(value,message)=>{if(!value)throw new Error(message);};
const record=(collection,stage,fields={},id)=>{const def=schema.RECORD_SCHEMAS[collection],recordId=id||`${def.prefix}-TEST`;return {id:recordId,stage,active:true,fields:{...fields,[def.idField]:recordId},...fields,[def.idField]:recordId};};
function project(jobId='JOB-FINAL-VERIFY'){
  const p=core.createBlankState(jobId);p.job.JOB_ID=jobId;p.job.JOB_TITLE='Final verification fixture';p.job.EXACT_USER_OBJECTIVE_VERBATIM='Synthetic implementation-verification project only.';p.job.CURRENT_INPUT_VERSION='INPUT-v001';engine.ensureShape(p);engine.recalculate(p);return p;
}
function deliveryCandidate(p,artifactIds,filenames){
  const candidate=record('deliveryCandidateSets',25,{ARTIFACT_IDS:artifactIds,AUTHORIZED_FILENAMES:Object.fromEntries(artifactIds.map((id,index)=>[id,filenames[index]])),BYTE_LENGTHS:Object.fromEntries(artifactIds.map((id,index)=>[id,index+1])),SHA256_VALUES:Object.fromEntries(artifactIds.map((id,index)=>[id,String.fromCharCode(97+index)])),STATUS:'FROZEN'},'DELIVERY-CANDIDATE-TEST');
  artifactIds.forEach((id,index)=>p.projectData.artifacts.push(record('artifacts',21,{FILENAME:filenames[index],BYTE_SIZE:index+1,SHA256:String.fromCharCode(97+index),AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'},id)));
  p.projectData.deliveryCandidateSets.push(candidate);p.job.CURRENT_DELIVERY_CANDIDATE_SET_ID=candidate.id;return candidate;
}
function prompt(p,stage){const r={...prompts.buildPromptRecord(stage,p,engine.preparePromptContext(p,stage).options),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(r);return r;}
function acceptStage1Fixture(p){
  const stage=1,pr=prompt(p,stage),manifest=pr.contextManifest.intakeCoverageManifest;
  const capture={schema:'closed-loop-stage01-capture/2',inputVersion:manifest.inputVersion,manifestSha256:manifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:manifest.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Accepted Stage 01 prerequisite fixture preserves current human authority.',extractedStatements:[{statementKey:'STAGE1-'+String(index+1),text:unit.rawValueText||unit.label||unit.unitId,statementClass:'CONTEXT'}]}))};
  const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{EXACT_DELIVERABLE_REQUESTED:'Verify accepted response refinement.',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)},records:{},evidence:[{temporaryKey:'stage1-evidence',kind:'INTAKE',description:'Accepted Stage 01 fixture evidence',authorityType:'AGENT_CLAIM',location:'verify-complete.mjs',content:'Every controlled Stage 01 input unit is accounted for.'}],unresolved:[],warnings:[],attachments:[]};
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(envelope),promptRecord:pr});
  assert(prepared.validation.valid,`Accepted Stage 01 fixture response rejected: ${JSON.stringify(prepared.validation.issues)}`);
  assert(prepared.proposal?.status==='PENDING_OPERATOR_REVIEW','Accepted Stage 01 fixture did not create a reviewable proposal.');
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY',reviewNote:'Establish the real Stage 01 prerequisite for Stage 02 refinement.'});
  const next=committed.project,acceptedChange=committed.acceptedChange;
  assert(acceptedChange?.changeId&&engine.acceptedChanges(next,1).length===1,'Accepted Stage 01 fixture did not create one canonical Stage 01 change.');
  next.projectData.stageConfirmations.push({confirmationId:'CONFIRM-STAGE1-REFINEMENT',stage:1,acceptedChangeId:acceptedChange.changeId,inputVersion:next.job.CURRENT_INPUT_VERSION,confirmed:true,operator:'VERIFY',deviceTimestamp:new Date().toISOString()});
  engine.recalculate(next);
  assert(next.stages[1].status==='COMPLETE'&&engine.evaluateIntakeAccounting(next).complete,'Accepted Stage 01 fixture did not remain complete after recalculation.');
  return next;
}

// Formal-state meanings remain exact and no Stage 31 exists.
assert(JSON.stringify(engine.STAGE_STATES)===JSON.stringify(['NOT STARTED','IN PROGRESS','BLOCKED','READY','COMPLETE']),'Stage tracker states changed.');
assert(JSON.stringify(engine.FORMAL_STATES)===JSON.stringify(['UNKNOWN','NONE','NOT APPLICABLE','TRUE','FALSE','SATISFIED','VIOLATED','UNDETERMINED','ACCEPTED','REJECTED','BLOCKED']),'Formal states changed.');
assert(core.STAGES.length===30&&!core.STAGES[30],'Stage 31 exists.');

// Verification definitions explicitly separate execution responsibility and unavailable capability fails closed.
{
  const def=schema.RECORD_SCHEMAS.tests;
  for(const field of ['EXECUTION_MODE','REQUIRED_CAPABILITY','ARTIFACT_REQUIREMENTS'])assert(def.required.includes(field)&&def.fieldDefinitions[field]?.producer===schema.PRODUCER.AGENT,`Missing required TEST execution field ${field}.`);
  const p=project('JOB-TEST-EXECUTION');
  Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});
  const scope={inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-SET-v001',requirementsVersion:'REQUIREMENTS-v001'};
  p.projectData.requirements.push({id:'REQ-EXEC-1',stage:4,active:true,scope,fields:{REQ_ID:'REQ-EXEC-1',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}});
  p.projectData.tests.push({id:'TEST-EXEC-1',stage:6,active:true,scope:{...scope,testSuiteVersion:'TEST-SUITE-v001'},fields:{TEST_ID:'TEST-EXEC-1',REQ_ID:'REQ-EXEC-1',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'UNAVAILABLE',REQUIRED_CAPABILITY:'specialized-capability-not-present',ARTIFACT_REQUIREMENTS:'NONE',INPUTS:'controlled input',TOOLS:'specialized system',PROCEDURE:'execute controlled verification',EXPECTED_RESULT:'satisfied',FAILURE_CONDITION:'required result not established',EVIDENCE_TO_PRESERVE:'execution evidence',STATUS:'READY'},relationships:{REQ_ID:'REQ-EXEC-1'}});
  const plan=engine.testExecutionPlan(p);
  assert(plan.total===1&&plan.unavailableTestIds.includes('TEST-EXEC-1'),'Execution plan did not identify unavailable mandatory capability.');
  const g=engine.gate(6,p);
  assert(g.reasons.some(reason=>reason.includes('unavailable execution capability')),'Stage 06 did not fail closed on unavailable mandatory execution capability.');
}


// APPLICATION_DETERMINISTIC cannot satisfy Stage 06 unless an actual application-native executor is registered.
{
  assert(JSON.stringify(engine.applicationTestCapabilities())===JSON.stringify(['CLOSED_LOOP_TEST_IR']),'Application-native capability registry must contain only the exact Closed Loop Test IR capability.');
  const p=project('JOB-NATIVE-EXECUTOR-TRUTH');
  Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});
  const scope={inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-SET-v001',requirementsVersion:'REQUIREMENTS-v001'};
  p.projectData.requirements.push({id:'REQ-NATIVE-1',stage:4,active:true,scope,fields:{REQ_ID:'REQ-NATIVE-1',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}});
  p.projectData.tests.push({id:'TEST-NATIVE-1',stage:6,active:true,scope:{...scope,testSuiteVersion:'TEST-SUITE-v001'},fields:{TEST_ID:'TEST-NATIVE-1',REQ_ID:'REQ-NATIVE-1',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'NONEXISTENT_NATIVE_EXECUTOR',ARTIFACT_REQUIREMENTS:'NONE',INPUTS:'canonical input',TOOLS:'application',PROCEDURE:'native check',EXPECTED_RESULT:'satisfied',FAILURE_CONDITION:'not satisfied',EVIDENCE_TO_PRESERVE:'derived evidence',STATUS:'READY'},relationships:{REQ_ID:'REQ-NATIVE-1'}});
  const plan=engine.testExecutionPlan(p);
  assert(plan.unsupportedApplicationTestIds.includes('TEST-NATIVE-1'),'Execution plan did not identify unsupported application-native test execution.');
  const g=engine.gate(6,p);
  assert(g.reasons.some(reason=>reason.includes('without a registered application-native executor')),'Stage 06 accepted an APPLICATION_DETERMINISTIC test with no actual executor.');
}

// Stage 06 continuously rechecks exact required artifact custody from canonical evidence and current verified bytes.
{
  const p=project('JOB-TEST-ARTIFACT-CURRENT');
  Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'SOURCE-SET-v001',CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});
  const scope={inputVersion:'INPUT-v001',sourceSetVersion:'SOURCE-SET-v001',requirementsVersion:'REQUIREMENTS-v001'};
  p.projectData.requirements.push({id:'REQ-ART-1',stage:4,active:true,scope,fields:{REQ_ID:'REQ-ART-1',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'}});
  p.projectData.tests.push({id:'TEST-ART-1',stage:6,active:true,scope:{...scope,testSuiteVersion:'TEST-SUITE-v001'},fields:{TEST_ID:'TEST-ART-1',REQ_ID:'REQ-ART-1',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'exact tool',ARTIFACT_REQUIREMENTS:'fixture.bin',INPUTS:'controlled',TOOLS:'exact tool',PROCEDURE:'execute',EXPECTED_RESULT:'pass',FAILURE_CONDITION:'fail',EVIDENCE_TO_PRESERVE:'report',STATUS:'READY'},relationships:{REQ_ID:'REQ-ART-1'},evidenceRefs:['EVIDENCE-ART-1']});
  p.projectData.evidenceRecords.push({id:'EVIDENCE-ART-1',stage:6,active:true,fields:{EVIDENCE_ID:'EVIDENCE-ART-1',ATTACHMENT_ID:'ARTIFACT-ART-1',STATUS:'PRESERVED'}});
  let plan=engine.testExecutionPlan(p);assert(plan.missingArtifactTestIds.includes('TEST-ART-1'),'A TEST with a missing canonical artifact was reported ready.');assert(engine.gate(6,p).reasons.some(reason=>reason.includes('missing or no longer application-verified')),'Stage 06 did not fail closed after required artifact bytes became unavailable.');
  p.projectData.artifacts.push({id:'ARTIFACT-ART-1',stage:6,active:true,fields:{ARTIFACT_ID:'ARTIFACT-ART-1',AVAILABILITY:'METADATA_ONLY'}});plan=engine.testExecutionPlan(p);assert(plan.missingArtifactTestIds.includes('TEST-ART-1'),'Metadata-only artifact incorrectly satisfied TEST custody.');
  p.projectData.artifacts[0].fields.AVAILABILITY='BYTES_PERSISTED_AND_VERIFIED';plan=engine.testExecutionPlan(p);assert(!plan.missingArtifactTestIds.includes('TEST-ART-1')&&plan.items[0].artifactIds.includes('ARTIFACT-ART-1'),'Verified current artifact bytes did not satisfy TEST custody.');
}

// Inline evidence has no file identity. Historical sentinels must not become
// phantom artifacts; the real-reference negative cases above remain required.
{
  const p=project('JOB-INLINE-EVIDENCE');
  Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'SOURCE-1',CURRENT_REQUIREMENTS_VERSION:'REQS-1',CURRENT_TEST_SUITE_VERSION:'TESTS-1'});
  p.activeStage=6;const scope=engine.currentScope(p);
  p.projectData.requirements.push({...record('requirements',4,{MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'},'REQ-INLINE'),scope});
  const t={...record('tests',6,{REQ_ID:'REQ-INLINE',TEST_TYPE:'MEANING',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'Independent review',ARTIFACT_REQUIREMENTS:'The future generated output',STATUS:'READY',VERIFICATION_PHASE:'PREPRODUCT_ITERATION',EARLIEST_EXECUTABLE_STAGE:12,REQUIRED_BY_STAGE:12,PER_RUN_REQUIRED:true,FINAL_PRODUCT_REQUIRED:false,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}},'TEST-INLINE'),scope,evidenceRefs:['EVIDENCE-INLINE']};
  p.projectData.tests.push(t);
  const ev={...record('evidenceRecords',6,{ATTACHMENT_ID:'UNKNOWN',CONTENT:'Design reasoning preserved inline.',STATUS:'PRESERVED'},'EVIDENCE-INLINE'),scope};p.projectData.evidenceRecords.push(ev);
  for(const missing of ['UNKNOWN','NONE','NOT APPLICABLE','PENDING','UNASSIGNED','',null]){
    ev.fields.ATTACHMENT_ID=ev.ATTACHMENT_ID=missing;
    const item=engine.testExecutionPlan(p).items[0];
    assert(item.artifactIds.length===0,`Optional attachment sentinel ${missing} became a file identity.`);
    assert(!engine.gate(6,p).reasons.some(x=>x.includes('exact artifact bytes')),'Future input requirements incorrectly blocked test design.');
  }
  t.fields.STATUS=t.STATUS='BLOCKED';
  assert(engine.coverageMetrics(p).requirementsWithTests===0,'A non-ready test counted as ready requirement coverage.');
  t.fields.STATUS=t.STATUS='READY';
  assert(engine.coverageMetrics(p).requirementsWithTests===1,'A ready test disappeared from requirement coverage.');
}

// Only a current, independently reviewed applicability decision can reduce coverage.
{
 const p=project('JOB-APPLICABLE-COVERAGE');Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'S1',CURRENT_RESEARCH_VERSION:'RESEARCH1',CURRENT_REQUIREMENTS_VERSION:'R1'});
 const runtime={engine,schema,prompts,ingestion};
 for(let stage=1;stage<6;stage++){p.stages[stage].status='COMPLETE';p.stages[stage].gate={complete:true,blocked:false,reasons:[]};}
 const req=canonicalFixtureRecord(runtime,p,'requirements',{MANDATORY_OPTIONAL_STATUS:'MANDATORY',OBLIGATION:'Controlled optional applicability.',STATUS:'ACTIVE'});
 const prop=canonicalFixtureRecord(runtime,p,'propositions',{REQUIREMENT_ID:req.id,PROPOSITION_TEXT:'Controlled obligation applies.'});
 canonicalFixtureRecord(runtime,p,'applicabilityRecords',{SUBJECT_ID:prop.id,PROPOSED_APPLICABILITY:'NOT_APPLICABLE',SELECTED_APPLICABILITY:'NOT_APPLICABLE',REASONING:'The controlled review establishes that the applicability condition is absent.'});
 assert(engine.mandatoryRequirements(p).length===1,'Unreviewed applicability reduced mandatory coverage.');
 reviewApplicabilityFixture(runtime,p);
 assert(engine.mandatoryRequirements(p).length===0,'Reviewed NOT_APPLICABLE requirement still counted as missing test coverage.');
 const review=p.projectData.semanticReviews.at(-1),reviewer=engine.recordValue(review,'REVIEWER_CONTEXT_ID');
 review.fields.REVIEWER_CONTEXT_ID=review.REVIEWER_CONTEXT_ID=engine.recordValue(review,'AUTHOR_CONTEXT_ID');
 assert(engine.mandatoryRequirements(p).length===1,'Self-review reduced mandatory coverage.');
 review.fields.REVIEWER_CONTEXT_ID=review.REVIEWER_CONTEXT_ID=reviewer;review.scope={...review.scope,requirementsVersion:'OLD'};
 assert(engine.mandatoryRequirements(p).length===1,'Stale review reduced current mandatory coverage.');
}

// A per-run handoff must not request a future product test's files or reports.
{
  const p=project('JOB-HANDOFF-PHASE-SELECTION');
  Object.assign(p.job,{CURRENT_SOURCE_SET_VERSION:'SOURCE-1',CURRENT_REQUIREMENTS_VERSION:'REQS-1',CURRENT_TEST_SUITE_VERSION:'TESTS-1',CURRENT_ITERATION:'ITERATION-1',CURRENT_CANDIDATE_ID:'CANDIDATE-1'});
  const scope=engine.currentScope(p);
  for(const [id,phase,stage] of [['RUN','PREPRODUCT_ITERATION',12],['FINAL','FINAL_PRODUCT_MEANING',23]]){
    p.projectData.tests.push({...record('tests',6,{REQ_ID:'REQ-1',TEST_TYPE:'MEANING',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'Independent review',ARTIFACT_REQUIREMENTS:'NONE',EVIDENCE_TO_PRESERVE:id+'-REPORT',STATUS:'READY',VERIFICATION_PHASE:phase,EARLIEST_EXECUTABLE_STAGE:stage,REQUIRED_BY_STAGE:stage,PER_RUN_REQUIRED:id==='RUN',FINAL_PRODUCT_REQUIRED:id==='FINAL',DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'}},'TEST-'+id),scope});
  }
  for(const [stage,operation] of [[12,'COMPLETE'],[17,'VERIFY'],[19,'VERIFY']]){
    const handoff=engine.executionHandoff(p,{stage,operation});
    assert(handoff.expectBack.some(x=>x.filenameOrPattern==='RUN-REPORT'),`Stage ${stage} lost the due per-run report.`);
    assert(!handoff.expectBack.some(x=>x.filenameOrPattern==='FINAL-REPORT'),`Stage ${stage} requested a future product report.`);
  }
}

// Invalid canonical relationship is rejected before mutation.
{
  let p=project('JOB-BAD-REL');const stage=3;p.job.CURRENT_SOURCE_SET_VERSION='SYNTHETIC-SOURCES';p=stage02AcceptanceFixture({core,schema,engine,prompts,ingestion},p.job.JOB_ID,{project:p});const canonicalBefore={acceptedChanges:engine.clone(p.projectData.acceptedChanges),research:engine.clone(p.projectData.research)};const pr=prompt(p,stage);
  const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{},records:{research:[{tempKey:'research-1',fields:{PASS_NUMBER:'1',EXACT_PORTION_EXAMINED:'Controlled source portion',FINDING_CLASSIFICATION:'FACT',SOURCE_EVIDENCE:'Controlled evidence'},relationships:{SOURCE_ID:{recordId:'SOURCE-DOES-NOT-EXIST'}},evidenceRefs:['evidence-1']}]},evidence:[{temporaryKey:'evidence-1',kind:'WORKFLOW_EVIDENCE',description:'Relationship validation fixture',location:'synthetic test',content:'controlled'}],unresolved:[],warnings:[],attachments:[]};
  const text=JSON.stringify(e),prepared=ingestion.prepare(p,{stage,text,promptRecord:pr});
  assert(prepared.proposal===null&&prepared.rawRecord.completeRawResponse===text,'Wrong-source rejection lost its exact raw bytes or created a proposal.');
  assert(!prepared.validation.valid&&prepared.validation.issues.some(x=>x.code==='UNRESOLVED_RELATIONSHIP'),'Invalid relationship was not rejected.');
  assert(hash.sha256Value({acceptedChanges:prepared.project.projectData.acceptedChanges,research:prepared.project.projectData.research})===hash.sha256Value(canonicalBefore),'Invalid relationship partially mutated canonical state.');
}

// Structured blocking human question blocks the stage until answered and versions User Job Input.
{
  let p=project('JOB-HUMAN-GATE'),stage=1,pr=prompt(p,stage);
  const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'HUMAN_INPUT_REQUIRED',humanAuthorityCandidates:[],humanInputRequests:[{temporaryKey:'question-1',question:'Which jurisdiction controls this job?',whyRequired:'Jurisdiction is human-authority input.',affectedStageFields:['EXACT_DELIVERABLE_REQUESTED'],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}],stageData:{},records:{},evidence:[],unresolved:[],warnings:[],attachments:[]};
  const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});assert(prepared.validation.valid,'Valid clarification envelope rejected.');
  p=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'}).project;engine.recalculate(p);
  assert(engine.unresolvedHumanRequests(p,1).length===1,'Blocking human question was not discoverable by the gate.');const humanGate=engine.gate(1,p);assert(humanGate.blocked===true,`Stage 01 gate returned blocked=${humanGate.blocked} with an unresolved blocking question.`);engine.recalculate(p);assert(p.stages[1].status==='BLOCKED',`Blocking human question left Stage 01 in ${p.stages[1].status}, not BLOCKED.`);
  const request=p.projectData.humanInputRequests.at(-1),before=p.job.CURRENT_INPUT_VERSION;
  p=ingestion.answerHumanInput(p,{[request.requestId]:'United States'},{operator:'VERIFY'}).project;
  assert(engine.unresolvedHumanRequests(p,1).length===0&&p.job.CURRENT_INPUT_VERSION!==before,'Human answer did not resolve question and version User Job Input.');
}

// A stale Stage 01 confirmation — including on retained/imported projects — must never hide the required confirmation route.
{
  let p=acceptStage1Fixture(project('JOB-STAGE01-CONFIRMATION-DEADLOCK'));p.isRetainedTestProject=true;const stale=p.projectData.stageConfirmations.filter(item=>Number(item.stage)===1&&!item.invalidatedBy).at(-1);assert(stale,'Stage 01 confirmation fixture is missing.');stale.inputVersion='INPUT-vSTALE';engine.recalculate(p);const gate=engine.gate(1,p),action=engine.operationalNextAction(p,1);assert(!gate.complete&&gate.reasons.includes('Human confirmation bound to the current accepted change and input version is required.'),'Stale confirmation did not reproduce the Stage 01 confirmation gate.');assert(action.actionType==='CONFIRM_STAGE_ONE_INTENT'&&action.primaryButton==='Confirm represented intent','Stage 01 did not route the confirmation requirement to the human operator.');const latest=engine.acceptedChanges(p,1).at(-1);engine.recordStageConfirmation(p,1,true,'Current intent confirmed.','VERIFY',{acceptedChangeId:latest.changeId,inputVersion:p.job.CURRENT_INPUT_VERSION,operatorLabel:'VERIFY'});assert(engine.gate(1,p).complete&&p.stages[1].status==='COMPLETE','Current bound Stage 01 confirmation did not complete the gate.');
}

// Confirmation must not be presented as the next action while another Stage 01 blocker still controls progression.
{
  const staleConfirmation=p=>{const item=p.projectData.stageConfirmations.filter(row=>Number(row.stage)===1&&!row.invalidatedBy).at(-1);if(!item)throw new Error('Stage 01 confirmation fixture is missing.');item.inputVersion='INPUT-vSTALE-EDGE';engine.recalculate(p);return p;};
  {const p=staleConfirmation(acceptStage1Fixture(project('JOB-STAGE01-CONFIRM-BLOCKER')));p.projectData.blockers.push({id:'BLOCKER-STAGE01-EDGE',stage:1,source:'HUMAN_DECISION',active:true,fields:{BLOCKER_ID:'BLOCKER-STAGE01-EDGE',STATUS:'OPEN'}});engine.recalculate(p);const gate=engine.gate(1,p),action=engine.operationalNextAction(p,1);assert(gate.reasons.some(reason=>reason.includes('open mandatory blocker')),'Stage 01 blocker fixture did not block the gate.');assert(action.actionType!=='CONFIRM_STAGE_ONE_INTENT','Stage 01 incorrectly offered intent confirmation while a mandatory blocker remained open.');}
  {const p=staleConfirmation(acceptStage1Fixture(project('JOB-STAGE01-CONFIRM-EXECUTION-FAILURE')));p.projectData.executionFailures.push({id:'EXECUTION-FAILURE-STAGE01-EDGE',stage:1,status:'OPEN',active:true});engine.recalculate(p);const gate=engine.gate(1,p),action=engine.operationalNextAction(p,1);assert(gate.reasons.some(reason=>reason.includes('accepted execution failure')),'Stage 01 execution-failure fixture did not block the gate.');assert(action.actionType!=='CONFIRM_STAGE_ONE_INTENT','Stage 01 incorrectly offered intent confirmation while an execution failure remained unresolved.');}
}

// Human authority changes must invalidate the stage whose accepted result depended on that authority.
{
  const appSource=fs.readFileSync('app-core.js','utf8');
  const stageOneConfirmationSource=appSource.slice(appSource.indexOf('function stageConfirmationMarkup'),appSource.indexOf('function acceptedStageMarkup'));
  assert(stageOneConfirmationSource.includes("displayedStageAction(n).actionType!=='CONFIRM_STAGE_ONE_INTENT'"),'Stage 01 confirmation control is not driven by the canonical next-action state.');
  assert(!stageOneConfirmationSource.includes('isRetainedTestProject'),'Retained/imported project origin still suppresses a mandatory Stage 01 confirmation control.');
  assert(appSource.includes("CONFIRM_STAGE_ONE_INTENT:'Human operator'"),'Stage 01 confirmation next action is not assigned to the human operator.');
  const seeded=project('JOB-ACTUAL-INTENT-CONTROL');engine.recordHumanInputVersion(seeded,['EXACT_USER_OBJECTIVE_VERBATIM']);const accepted=acceptStage1Fixture(seeded),acceptedInput=accepted.job.CURRENT_INPUT_VERSION;
  accepted.projectData.userEntered.clarifications.push({stage:core.STAGES[1].number,operation:schema.STAGE_CONTRACTS[core.STAGES[1].number].operations[0],answer:'Scoped later clarification.'});engine.recordHumanInputVersion(accepted,['CLARIFICATION']);engine.recalculate(accepted);
  const ui={current:accepted,engine,clone:structuredClone,render:()=>{},announce:()=>{},reportActionFailure:error=>{throw error;},$:()=>({value:'SYNTHETIC'}),canonicalCurrentStage:()=>2,focusAfterAction:()=>{},requestAnimationFrame:fn=>fn(),document:{querySelector:()=>null,querySelectorAll:()=>[{dataset:{job:'EXACT_USER_OBJECTIVE_VERBATIM'},type:'text',value:'Changed exact deliverable.'}]}};
  ui.persistReplacement=async next=>{ui.current=next;};
  const confirmStart=appSource.indexOf('async function confirmStageOne('),confirmEnd=appSource.indexOf('async function savePromptRecord(',confirmStart);await createVerifierRuntime.loadScript(createVerifierRuntime(ui),appSource.slice(confirmStart,confirmEnd)+'\nconfirmStageOne();');
  const confirmed=ui.current.projectData.stageConfirmations.at(-1);assert(confirmed.acceptedChangeId===engine.acceptedChanges(ui.current,1).at(-1).changeId&&confirmed.inputVersion===acceptedInput&&engine.gate(1,ui.current).complete,'The actual intent confirmation control did not bind the accepted change and its compatible input version.');
  const saveStart=appSource.indexOf('async function saveJob('),saveEnd=appSource.indexOf('async function saveHumanStageFields(',saveStart);await createVerifierRuntime.loadScript(createVerifierRuntime(ui),appSource.slice(saveStart,saveEnd)+'\nsaveJob();');
  assert(!engine.gate(1,ui.current).complete&&engine.acceptedChanges(ui.current,1).length===0,'Saving changed project inputs through the actual UI did not invalidate the prior intake acceptance.');
  assert(appSource.includes("nextActionMarkup(true,n)"),'Stage 01 confirmation is not surfaced as the primary next action in Workflow.');

  assert(appSource.includes("invalidateStageForAuthorityChange(next,{stage,reason:'Human-owned stage input changed after completion.'"),'Completed human-decision stages are not reopened when their authority changes.');
  assert(!appSource.includes("invalidateDownstream(next,1,id,'User Job Input changed after Stage 01 completion.'"),'User Job Input edits still preserve stale Stage 01 acceptance.');
  assert(!appSource.includes("invalidateDownstream(next,stage,id,'Human-owned stage input changed after completion.'"),'Human stage edits still preserve stale current-stage acceptance.');
  const p=project('JOB-HUMAN-AUTHORITY-CHANGE');
  p.stages[1].status='COMPLETE';p.stages[1].agentData={EXACT_DELIVERABLE_REQUESTED:'OLD DELIVERABLE'};p.stages[1].acceptedData={EXACT_DELIVERABLE_REQUESTED:'OLD DELIVERABLE'};p.stages[1].acceptedDataChangeIds=['CHANGE-STAGE1-OLD'];p.stages[1].acceptedResponseIds=['CHANGE-STAGE1-OLD'];p.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE1-OLD',stage:1,status:'COMMITTED',responseType:'DATA_PROPOSAL',rawResponseId:'RAW-STAGE1-OLD'});p.projectData.stageConfirmations.push({confirmationId:'CONFIRM-STAGE1-OLD',stage:1,acceptedChangeId:'CHANGE-STAGE1-OLD',confirmed:true});
  p.stages[2].status='COMPLETE';const source=record('sources',2,{TITLE:'Old source',ISSUING_ORGANIZATION_OR_AUTHOR:'Authority',SOURCE_TYPE:'OFFICIAL_STANDARD',PUBLICATION_ORIGIN:'Authority',URL_REFERENCE:'https://example.invalid/old',AUTHORITY_LEVEL:'PRIMARY',AUTHORITY_ROLE:'GOVERNING',RELEVANCE:'old',APPLICABLE_PORTIONS:'old',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT SUPERSEDED',CONTROLLING_STATE:'CONTROLLING'},'SOURCE-OLD-INPUT');p.projectData.sources.push(source);engine.invalidateStageForAuthorityChange(p,{stage:1,reason:'User Job Input changed after Stage 01 completion.',operatorLabel:'VERIFY'});
  assert(p.stages[1].status!=='COMPLETE'&&!Object.keys(p.stages[1].agentData||{}).length&&!Object.keys(p.stages[1].acceptedData||{}).length,'Stage 01 remained complete with stale normalized input.');assert(p.projectData.acceptedChanges[0].invalidatedBy&&p.projectData.stageConfirmations[0].invalidatedBy,'Old Stage 01 acceptance or confirmation remained current.');assert(source.active===false&&source.invalidatedBy,'Stage 02 evidence remained current after Stage 01 authority changed.');
  const q=project('JOB-STAGE-HUMAN-AUTHORITY');q.stages[10].status='COMPLETE';q.stages[10].humanData={FREEZE_OWNER:'NEW OWNER'};q.stages[10].agentData={HASHES_RECORDED_WHERE_PRACTICAL:'TRUE'};q.stages[10].acceptedData={HASHES_RECORDED_WHERE_PRACTICAL:'TRUE'};q.stages[10].acceptedDataChangeIds=['CHANGE-STAGE10-OLD'];q.projectData.acceptedChanges.push({changeId:'CHANGE-STAGE10-OLD',stage:10,status:'COMMITTED',responseType:'DATA_PROPOSAL',rawResponseId:'RAW-STAGE10-OLD'});q.stages[11].status='COMPLETE';const run=record('runs',11,{ITERATION_ID:'ITERATION-X',CANDIDATE_ID:'CANDIDATE-X',CONTEXT_ID:'CONTEXT-X',CONTAMINATION_CHECK:'NONE',COMPLETE_OUTPUT:'old output'},'RUN-OLD-HUMAN-AUTHORITY');q.projectData.runs.push(run);engine.invalidateStageForAuthorityChange(q,{stage:10,reason:'Human-owned stage input changed after completion.',operatorLabel:'VERIFY'});
  assert(q.stages[10].status!=='COMPLETE'&&q.stages[10].humanData.FREEZE_OWNER==='NEW OWNER','Stage 10 human authority was lost or stale Stage 10 completion remained current.');assert(!Object.keys(q.stages[10].agentData||{}).length&&!Object.keys(q.stages[10].acceptedData||{}).length&&q.projectData.acceptedChanges[0].invalidatedBy,'Old Stage 10 agent acceptance remained current after human authority changed.');assert(run.active===false&&run.invalidatedBy,'Stage 11 dependent run remained current after Stage 10 authority changed.');
}

// Explicit workflow gates cannot be bypassed by manual assertions.
{
  const p=project('JOB-GATES');
  assert(!engine.gate(8,p).complete&&engine.gate(8,p).reasons.some(r=>/Stage 7|verification|accepted/i.test(r)),'Stage 08 can complete without prerequisite evidence.');
  for(let i=0;i<9;i++)p.projectData.runs.push(record('runs',11,{CONTEXT_ID:`CTX-${i}`,CONTAMINATION_CHECK:'NONE',CANDIDATE_ID:'CANDIDATE-X',COMPLETE_OUTPUT:'output'},`RUN-${i}`));
  assert(engine.gate(11,p).reasons.some(r=>/Exactly ten current runs|Exactly 10 independent runs/i.test(r)),'Stage 11 does not enforce exactly ten runs.');
  assert(!engine.gate(12,p).complete&&engine.gate(12,p).reasons.some(r=>/ten runs|coverage|REQ × RUN × TEST/i.test(r)),'Stage 12 verification matrix gate is bypassable.');
  assert(engine.convergenceMetrics(p).converged===false,'Run count/empty state incorrectly establishes convergence.');
  assert(!engine.gate(20,p).complete&&engine.gate(20,p).reasons.some(r=>/unchanged confirmation/i.test(r)),'Stage 20 does not require unchanged confirmation.');
}


// The former hand-seeded purported positive is counterfeit provenance and must
// remain rejected; actual accepted Stage11/12 boundary coverage follows.
{
  const p=project('JOB-STAGE11-BOUNDARY');
  p.job.CURRENT_ITERATION='ITERATION-STAGE11';p.stages[10].status='COMPLETE';
  p.projectData.iterations.push(record('iterations',10,{CANDIDATE_ID:'CANDIDATE-STAGE11',STATUS:'FROZEN'},'ITERATION-STAGE11'));
  p.projectData.candidateFreezes.push(record('candidateFreezes',10,{ITERATION_ID:'ITERATION-STAGE11',COMPONENT_HASHES:{'ARTIFACT-STAGE11':'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},STATUS:'FROZEN'},'CANDIDATE-STAGE11'));
  for(let i=0;i<10;i++){
    const run=record('runs',11,{ITERATION_ID:'ITERATION-STAGE11',CANDIDATE_ID:'CANDIDATE-STAGE11',CONTEXT_ID:`CONTEXT-STAGE11-${i}`,CONTAMINATION_CHECK:'NONE',COMPLETE_OUTPUT:`output-${i}`},`RUN-STAGE11-${i}`);
    run.scope={iterationId:'ITERATION-STAGE11',candidateId:'CANDIDATE-STAGE11'};p.projectData.runs.push(run);
    const context=record('freshContexts',11,{EXTERNAL_CONTEXT_IDENTIFIER:`external-stage11-${i}`,ITERATION_ID:'ITERATION-STAGE11',RUN_ID:`RUN-STAGE11-${i}`},`CONTEXT-STAGE11-${i}`);context.scope={iterationId:'ITERATION-STAGE11',candidateId:'CANDIDATE-STAGE11'};p.projectData.freshContexts.push(context);
    p.projectData.acceptedChanges.push({changeId:`CHANGE-STAGE11-${i}`,stage:11,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:'EXECUTE_RUN',rawResponseId:`RAW-STAGE11-${i}`,scope:{iterationId:'ITERATION-STAGE11',candidateId:'CANDIDATE-STAGE11',runId:`RUN-STAGE11-${i}`,contextId:`CONTEXT-STAGE11-${i}`}});
    p.projectData.rawResponses.push({rawResponseId:`RAW-STAGE11-${i}`,stage:11});p.projectData.outputReceipts.push({receiptId:`RECEIPT-STAGE11-${i}`,rawResponseId:`RAW-STAGE11-${i}`,stage:11,iteration:'ITERATION-STAGE11',runId:`RUN-STAGE11-${i}`,contextId:`CONTEXT-STAGE11-${i}`});
  }
  const stage11=engine.gate(11,p);
  assert(!stage11.complete&&stage11.reasons.some(reason=>reason.includes('exact accepted proposal')),'STAGE11_COUNTERFEIT_PROVENANCE_REJECTED_ORACLE');
}

// Stage11 completion uses actual accepted provenance without subsequent Stage12 results.
const stage11AcceptedBoundary = await verifyStage11AcceptedBoundary();
console.log(JSON.stringify({stage11AcceptedBoundary}));

// Current-scope selection excludes historical scoped records.
{
  const p=project('JOB-SCOPE');p.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v002';p.job.CURRENT_TEST_SUITE_VERSION='TEST-SUITE-v002';p.job.CURRENT_ITERATION='ITERATION-2';
  const current=record('requirements',4,{OBLIGATION:'current',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'yes',INTENDED_VERIFICATION_METHOD:'test',EXPECTED_EVIDENCE:'e',FAILURE_CONDITION:'f',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-CURRENT');current.scope={inputVersion:'INPUT-v001',requirementsVersion:'REQUIREMENTS-v002'};
  const stale=record('requirements',4,{OBLIGATION:'stale',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'yes',INTENDED_VERIFICATION_METHOD:'test',EXPECTED_EVIDENCE:'e',FAILURE_CONDITION:'f',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-STALE');stale.scope={inputVersion:'INPUT-v001',requirementsVersion:'REQUIREMENTS-v001'};p.projectData.requirements.push(current,stale);
  const ids=engine.recordsForCurrentScope(p,'requirements').map(x=>engine.recordId(x,'requirements'));assert(ids.includes('REQ-CURRENT')&&!ids.includes('REQ-STALE'),'Historical scope satisfied current selector.');
  const unscoped=record('requirements',4,{OBLIGATION:'unscoped historical',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'yes',INTENDED_VERIFICATION_METHOD:'test',EXPECTED_EVIDENCE:'e',FAILURE_CONDITION:'f',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-UNSCOPED');delete unscoped.scope;p.projectData.requirements.push(unscoped);const partial=record('requirements',4,{OBLIGATION:'partial historical',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'yes',INTENDED_VERIFICATION_METHOD:'test',EXPECTED_EVIDENCE:'e',FAILURE_CONDITION:'f',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-PARTIAL');partial.scope={requirementsVersion:'REQUIREMENTS-v002'};p.projectData.requirements.push(partial);const scopedIds=engine.recordsForCurrentScope(p,'requirements').map(x=>engine.recordId(x,'requirements'));assert(!scopedIds.includes('REQ-UNSCOPED'),'Unscoped historical record satisfied current selector.');assert(!scopedIds.includes('REQ-PARTIAL'),'Partially scoped historical record satisfied current selector.');
}
// A fabricated release cannot reach artifact comparison, regardless of picker order.
// Exact byte matching and reversed-picker success use the real lifecycle in
// verify-stage28-artifact-delivery-intent.mjs.
{
  const p=project('JOB-ORDER');p.projectData.releaseRecords.push(record('releaseRecords',27,{DETERMINATION:'ACCEPTED'},'RELEASE-ORDER'));const binding=engine.releaseBinding(p),release=p.projectData.releaseRecords[0];release.source='APPLICATION_DERIVATION';release.derivationKey='stage27.release';release.releaseEvidenceSha256=release.fields.CONTROLLING_EVIDENCE=release.fields.RELEASE_ID=release.RELEASE_ID=release.id;release.releaseEvidenceSha256=release.fields.CONTROLLING_EVIDENCE=binding.evidenceDigest;release.fields.PRODUCT_ID=release.PRODUCT_ID=binding.productId;release.fields.BASELINE_ID=release.BASELINE_ID=binding.baselineId;
  deliveryCandidate(p,['A','B'],['a.bin','b.bin']);
  const audited=[{artifactId:'A',name:'a.bin',size:1,sha256:'a'},{artifactId:'B',name:'b.bin',size:2,sha256:'b'}];const delivery=[{artifactId:'B',name:'b.bin',size:2,sha256:'b'},{artifactId:'A',name:'a.bin',size:1,sha256:'a'}];
  let rejected=false;try{engine.verifyArtifactIdentity(p,audited.map((x)=>({...x,byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:x.artifactId,byteSize:x.size,sha256:x.sha256}})),delivery.map((x)=>({...x,byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:x.artifactId,byteSize:x.size,sha256:x.sha256}})));}catch(error){rejected=/current bound Stage 27/.test(String(error.message));}assert(rejected,'Fabricated ACCEPTED release bypassed current Stage 27 binding.');
}
// Material upstream change invalidates downstream records and release authorization.
{
  const p=project('JOB-INVALIDATION');
  p.stages[2].status='COMPLETE';p.stages[2].acceptedResponseIds=['RAW-1'];
  p.stages[3].status='COMPLETE';p.stages[3].acceptedResponseIds=['RAW-2'];
  const src=record('sources',2,{TITLE:'Synthetic independent source',ISSUING_ORGANIZATION_OR_AUTHOR:'Authority',SOURCE_TYPE:'OFFICIAL_STANDARD',PUBLICATION_ORIGIN:'Authority',URL_REFERENCE:'https://example.invalid/source',AUTHORITY_LEVEL:'PRIMARY',AUTHORITY_ROLE:'GOVERNING',RELEVANCE:'fixture',APPLICABLE_PORTIONS:'fixture',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT SUPERSEDED',CONTROLLING_STATE:'CONTROLLING'},'SOURCE-TEST');
  const res=record('research',3,{PASS_NUMBER:1,EXACT_PORTION_EXAMINED:'portion',FINDING_CLASSIFICATION:'FACT',SOURCE_EVIDENCE:'evidence'},'RESEARCH-TEST');
  p.projectData.sources.push(src);p.projectData.research.push(res);p.release.authorization='AUTHORIZED';p.release.authorizedArtifactIds=['FILE-1'];
  engine.invalidateDownstream(p,1,'CHANGESET-VERIFY','Controlled upstream correction');
  assert(src.active===false&&src.invalidatedBy==='CHANGESET-VERIFY'&&res.active===false&&res.invalidatedBy==='CHANGESET-VERIFY','Dependent records were not invalidated.');
  assert(p.release.authorization==='NOT AUTHORIZED'&&p.release.authorizedArtifactIds.length===0,'Upstream invalidation did not revoke release authorization.');
}

// Missing or fabricated Stage 27 release authority blocks identity verification.
{
  const p=project('JOB-IDENTITY');let threw=false;try{engine.verifyArtifactIdentity(p,[{artifactId:'A',name:'x.bin',size:3,sha256:'aaa'}],[{artifactId:'A',name:'x.bin',size:3,sha256:'aaa'}]);}catch{threw=true;}assert(threw,'Stage 28 ran before an ACCEPTED Stage 27 determination.');
  p.projectData.releaseRecords.push(record('releaseRecords',27,{DETERMINATION:'ACCEPTED'},'RELEASE-TEST'));
  deliveryCandidate(p,['A'],['x.bin']);
  let staleRejected=false;try{engine.verifyArtifactIdentity(p,[{artifactId:'A',name:'x.bin',size:3,sha256:'aaa',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:'A',byteSize:3,sha256:'aaa'}}],[{artifactId:'A',name:'x.bin',size:4,sha256:'bbb',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:'A',byteSize:4,sha256:'bbb'}}]);}catch(error){staleRejected=/current bound Stage 27/.test(String(error.message));}assert(staleRejected&&p.release.authorization==='NOT AUTHORIZED','Stale fabricated release was accepted.');
}

// Missing evidence-chain links remain missing; the application does not invent them.
{
  const p=project('JOB-CHAIN');const req=record('requirements',4,{OBLIGATION:'Synthetic mandatory requirement',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',USER_INPUT_RELATIONSHIP:'User Job Input',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'observable',INTENDED_VERIFICATION_METHOD:'deterministic',EXPECTED_EVIDENCE:'evidence',FAILURE_CONDITION:'missing',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-TEST');req.scope=engine.currentScope(p);p.projectData.requirements.push(req);
  const chains=engine.constructEvidenceChains(p);assert(chains.length===1&&chains[0].STATUS==='INCOMPLETE'&&chains[0].MISSING_LINKS.length>0,'Missing evidence links were fabricated as complete.');
}

// Persistence failure after a fully prepared accepted project rolls back exact prior bytes.
{
  class MemoryStorage{constructor(){this.m=new Map();}getItem(k){return this.m.has(k)?this.m.get(k):null;}setItem(k,v){this.m.set(k,String(v));}removeItem(k){this.m.delete(k);}}
  const storage=new MemoryStorage(),priorProject=project('JOB-STORAGE'),prior=[priorProject];store.writeAll(prior,storage);const priorBytes=storage.getItem(store.STORE_KEY);
  const changed=JSON.parse(JSON.stringify(priorProject));changed.projectData.acceptedChanges.push({changeId:'ACCEPTED-TEST',stage:2,status:'COMMITTED'});
  globalThis.__closedLoopStorageFault='after-final-write';let failed=false;try{store.writeAll([changed],storage);}catch{failed=true;}finally{delete globalThis.__closedLoopStorageFault;}
  assert(failed&&storage.getItem(store.STORE_KEY)===priorBytes,'Storage failure during accepted-state persistence did not roll back exact prior state.');
}


// Accepted-response refinement removes all current same-stage canonical authority.
{
  const p=acceptStage1Fixture(project('JOB-REFINEMENT-CANONICAL')),stage=2,source=record('sources',2,{TITLE:'Accepted source'},'SOURCE-REFINE');
  p.stages[1].status='COMPLETE';p.stages[1].gate={complete:true,blocked:false,reasons:[]};
  source.sourceProposalId='PROPOSAL-REFINE';source.rawResponseId='RAW-REFINE';source.scope={inputVersion:p.job.CURRENT_INPUT_VERSION};p.projectData.sources.push(source);
  p.projectData.acceptedChanges.push({changeId:'CHANGE-REFINE',stage,status:'COMMITTED',responseType:'DATA_PROPOSAL',proposalId:'PROPOSAL-REFINE',rawResponseId:'RAW-REFINE',promptId:'INSTRUCTION-REFINE',operation:'COMPLETE',scope:{},canonicalRecordIds:['SOURCE-REFINE']});
  p.projectData.responseProposals.push({proposalId:'PROPOSAL-REFINE',stage,status:'COMMITTED',rawResponseId:'RAW-REFINE',promptId:'INSTRUCTION-REFINE',scope:{},envelope:{operation:'COMPLETE',scope:{}}});
  p.stages[2].agentData={SOURCE_APPLICABILITY_DETERMINATION:'SOURCES_IDENTIFIED'};p.stages[2].acceptedData={...p.stages[2].agentData};p.stages[2].acceptedDataChangeIds=['CHANGE-REFINE'];p.stages[2].acceptedResponseIds=['RAW-REFINE'];p.stages[2].currentPromptId='INSTRUCTION-REFINE';
  const reason='The accepted source analysis omitted an applicable authority and must be replaced completely.';engine.invalidateAcceptedResponse(p,{stage:2,rawResponseId:'RAW-REFINE',reason,operatorLabel:'VERIFY'});
  assert(engine.records(p,'sources',{stage:2}).length===0,'Invalidated accepted response left same-stage canonical source active.');assert(engine.acceptedChanges(p,2).length===0,'Invalidated accepted change retained current stage authority.');assert(Object.keys(p.stages[2].agentData||{}).length===0&&p.stages[2].acceptedDataChangeIds.length===0&&p.stages[2].acceptedResponseIds.length===0,'Invalidated stage retained accepted agent state.');const replacement=prompts.buildPromptRecord(2,p);assert(replacement.prompt.includes(reason),'Replacement prompt omitted accepted-result refinement reason.');assert(replacement.contextManifest.acceptedResultRefinements?.some(x=>x.reason===reason),'Replacement prompt identity did not bind the refinement reason.');
}

console.log(JSON.stringify({finalRequirementRegression:true,formalStates:true,noStage31:true,invalidRelationshipRejected:true,humanQuestionGate:true,stage8PrerequisiteGate:true,tenRunGate:true,verificationMatrixGate:true,convergenceStrict:true,unchangedConfirmationGate:true,downstreamInvalidation:true,preReleaseIdentityBlocked:true,fabricatedReleaseIdentityVerificationBlocked:true,evidenceChainNoFabrication:true,acceptedStateStorageRollback:true},null,2));

// Refining one accepted run restores only that reservation and preserves unrelated accepted lanes.
{
 let p=project('JOB-SCOPED-ACCEPTED-REFINEMENT'),stage=11;const bytes=new TextEncoder().encode('refinement-candidate');engine.registerArtifactBytes(p,{stage:10,artifactId:artifactFixtureId(engine,p,'ARTIFACT-REFINE'),filename:'refine.bin',mediaType:'application/octet-stream',byteSize:bytes.byteLength,sha256:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'});const refineSelection=engine.recordRegisteredHumanDecision(p,{stage:10,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:hash.sha256Value([artifactFixtureId(engine,p,'ARTIFACT-REFINE')]),value:[artifactFixtureId(engine,p,'ARTIFACT-REFINE')],operatorLabel:'VERIFY'}),frozen=engine.freezeCandidate(p,{stage:10,artifactIds:[artifactFixtureId(engine,p,'ARTIFACT-REFINE')],selectionDecisionId:engine.recordId(refineSelection,'humanDecisions'),operatorLabel:'VERIFY'}),iterationId=engine.recordId(frozen.iteration,'iterations'),candidateId=engine.recordId(frozen.candidate,'candidateFreezes');
 const slots=engine.reserveRunBatch(p,{stage,iterationId,count:10});for(const slot of slots){const run=engine.records(p,'runs').find(r=>engine.recordId(r,'runs')===slot.runId);assert(engine.recordValue(run,'CANDIDATE_ID')===candidateId,'Scoped refinement fixture did not reserve the canonical iteration candidate.');}
 const acceptLane=(slot,label)=>{p.stages[10].status='COMPLETE';p.stages[10].gate={complete:true,blocked:false,reasons:[]};const pr={...prompts.buildPromptRecord(stage,p,{scope:{runId:slot.runId,contextId:slot.contextId}}),generatedAt:new Date().toISOString()};p.projectData.generatedPrompts.push(pr);const fields={FRESH_CONTEXT_RECORD:slot.contextId,CONTAMINATION_CHECK:'NONE',TOOL_CONFIGURATION:'CONTROLLED',EXECUTION_STATUS:'COMPLETED',COMPLETE_OUTPUT:`output-${label}`};const e={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},scope:pr.scope,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{},records:{runs:[{targetId:slot.runId,fields,relationships:{},evidenceRefs:['lane-evidence']}]},evidence:[{temporaryKey:'lane-evidence',kind:'WORKFLOW_EVIDENCE',description:'lane evidence',location:'fixture',content:`lane-${label}`}],unresolved:[],warnings:[],attachments:[]};const prepared=ingestion.prepare(p,{stage,text:JSON.stringify(e),promptRecord:pr});assert(prepared.validation.valid,`Scoped lane ${label} rejected: ${JSON.stringify(prepared.validation.issues)}`);const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'VERIFY'});p=committed.project;return committed.acceptedChange;};
 const changeA=acceptLane(slots[0],'A'),changeB=acceptLane(slots[1],'B');const runBBefore=engine.records(p,'runs',{active:true}).find(r=>engine.recordId(r,'runs')===slots[1].runId);assert(runBBefore?.status==='COMPLETED','Run B was not completed before refinement.');
 engine.invalidateAcceptedResponse(p,{stage,rawResponseId:changeA.rawResponseId,reason:'Run A needs a more complete answer.',operatorLabel:'VERIFY'});engine.recalculate(p);
 const runA=engine.records(p,'runs',{active:true}).find(r=>engine.recordId(r,'runs')===slots[0].runId),runB=engine.records(p,'runs',{active:true}).find(r=>engine.recordId(r,'runs')===slots[1].runId);assert(engine.recordValue(runA,'EXECUTION_STATUS')==='RESERVED'&&runA?.status!=='COMPLETED','Refined Run A reservation was not restored.');assert(runB?.status==='COMPLETED','Unrelated Run B was invalidated by Run A refinement.');assert(!changeB.invalidatedBy&&engine.acceptedChanges(p,stage).some(c=>c.changeId===changeB.changeId),'Unrelated accepted Run B change was invalidated.');assert(p.projectData.generatedPrompts.some(x=>x.scope?.runId===slots[1].runId&&!x.invalidatedBy),'Unrelated Run B prompt was invalidated.');
}
assert(fs.readFileSync('app-core.js','utf8').includes('No accepted response matches this operation.'),'Refinement UI does not target the selected operation/run scope.');

// Operator recovery: exact run-batch reservation is idempotent and partial batches fail closed.
{
 const p=project('JOB-RUN-BATCH-IDEMPOTENT');engine.registerArtifactBytes(p,{stage:10,artifactId:artifactFixtureId(engine,p,'ARTIFACT-IDEMPOTENT'),filename:'candidate.bin',mediaType:'application/octet-stream',byteSize:1,sha256:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'});const idempotentSelection=engine.recordRegisteredHumanDecision(p,{stage:10,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:hash.sha256Value([artifactFixtureId(engine,p,'ARTIFACT-IDEMPOTENT')]),value:[artifactFixtureId(engine,p,'ARTIFACT-IDEMPOTENT')],operatorLabel:'VERIFY'}),frozen=engine.freezeCandidate(p,{stage:10,artifactIds:[artifactFixtureId(engine,p,'ARTIFACT-IDEMPOTENT')],selectionDecisionId:engine.recordId(idempotentSelection,'humanDecisions'),operatorLabel:'VERIFY'}),iterationId=engine.recordId(frozen.iteration,'iterations'),candidateId=engine.recordId(frozen.candidate,'candidateFreezes');
 const first=engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10}),events=p.projectData.history.filter(x=>x.type==='RUN_BATCH_RESERVED').length;
 const second=engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10});
 assert(first.length===10&&second.length===10&&engine.records(p,'runs',{stage:11}).length===10&&engine.records(p,'freshContexts',{stage:11}).length===10,'Repeated run-batch reservation allocated duplicate slots.');assert(p.projectData.history.filter(x=>x.type==='RUN_BATCH_RESERVED').length===events,'Idempotent reservation created another reservation event.');
 engine.records(p,'runs',{stage:11})[0].active=false;let threw=false;try{engine.reserveRunBatch(p,{stage:11,iterationId,candidateId,count:10});}catch{threw=true;}assert(threw,'Partial active batch was silently topped up.');
}

// Human-created blockers have an authority-matched inverse and cannot close application blockers.
{
 const p=project('JOB-HUMAN-BLOCKER-RESOLUTION'),human=engine.createHumanBlocker(p,{stage:1,reason:'Missing human prerequisite.',operatorLabel:'VERIFY'});assert(engine.openBlockers(p).some(x=>engine.recordId(x,'blockers')===human.id),'Human blocker did not open.');const resolved=engine.resolveHumanBlocker(p,{blockerId:human.id,resolutionEvidence:'Prerequisite supplied and reviewed.',operatorLabel:'VERIFY'});assert(engine.recordValue(resolved,'STATUS')==='RESOLVED'&&!engine.openBlockers(p).some(x=>engine.recordId(x,'blockers')===human.id),'Human blocker did not resolve.');
 const agent=record('blockers',1,{STATUS:'OPEN',CLOSURE:'OPEN'},'BLOCKER-AGENT');agent.source='APPLICATION_DISPOSITION';p.projectData.blockers.push(agent);let rejected=false;try{engine.resolveHumanBlocker(p,{blockerId:'BLOCKER-AGENT',resolutionEvidence:'not authorized',operatorLabel:'VERIFY'});}catch{rejected=true;}assert(rejected,'Human control resolved a non-human blocker.');
}

console.log(JSON.stringify({scopedAcceptedResultRefinement:true},null,2));


// Exact unchanged-confirmed candidate artifact identity controls Stage 20 baseline bytes.
{
  const {p,cand19,iter19}=buildUnchangedConfirmationFixture('JOB-BASELINE-EXACT-CANDIDATE');
  const artifactId=artifactFixtureId(engine,p,'ARTIFACT-CANDIDATE');
  const authorizationDecision=engine.recordRegisteredHumanDecision(p,{stage:20,purpose:'BASELINE_AUTHORIZATION',targetFamily:'candidateFreezes',targetId:cand19,value:'AUTHORIZED',operatorLabel:'VERIFY'});
  const before=hash.sha256Value(p);let rejected=false;
  try{engine.freezeBaseline(p,{artifactIds:['ARTIFACT-DIFFERENT'],authorizationDecisionId:engine.recordId(authorizationDecision,'humanDecisions'),operatorLabel:'VERIFY'});}catch(error){rejected=/exact artifact set/i.test(String(error.message));}
  assert(rejected,'Stage 20 accepted a baseline artifact set different from the unchanged-confirmed candidate.');assert(hash.sha256Value(p)===before,'Rejected exact-candidate selection mutated canonical state.');
  const baseline=engine.freezeBaseline(p,{authorizationDecisionId:engine.recordId(authorizationDecision,'humanDecisions'),operatorLabel:'VERIFY'});
  assert(JSON.stringify(engine.recordValue(baseline,'IMMUTABLE_ARTIFACT_RECORDS'))===JSON.stringify([artifactId]),'Stage 20 did not derive baseline artifacts from the unchanged-confirmed candidate manifest.');
  assert(engine.recordValue(baseline,'APPROVED_VERSIONS').candidateId===cand19&&engine.recordValue(baseline,'APPROVED_VERSIONS').iterationId===iter19,'Stage 20 baseline lost the exact unchanged-confirmation candidate/iteration identity.');
  assert(engine.recordValue(baseline,'HUMAN_AUTHORIZATION')===engine.recordId(authorizationDecision,'humanDecisions'),'Stage 20 baseline did not reference the exact BASELINE_AUTHORIZATION human decision.');
}


// Current-boundary regressions.
{
 const p=project('JOB-STAGE5-VERSION');p.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v001';p.projectData.requirementResolutions.push(record('requirementResolutions',5,{DEFECT_TYPE:'NONE',GOVERNING_EVIDENCE:'review',RESOLUTION:'No requirement change required.',CHANGED_REQUIREMENT_REFS:[],AFFECTED_DOWNSTREAM_WORK:'NONE',STATUS:'RESOLVED'},'RESOLUTION-STAGE5'));const result=engine.registerStageVersion(p,5,'CHANGE-STAGE5');assert(result===null&&p.job.CURRENT_REQUIREMENTS_VERSION==='REQUIREMENTS-v001','Stage 05 created a requirements version without a replacement requirement set.');
}
{
 const p=project('JOB-ITERATION-OP-SCOPE'),ops=['FREEZE','EXECUTE_RUN','VERIFY','COMPARE','ROOT_CAUSE','REGRESSION','CORRECT'];p.projectData.iterations.push(record('iterations',17,{CANDIDATE_ID:'CANDIDATE-OLD',STATUS:'FROZEN'},'ITERATION-OLD'));for(const op of ops)p.projectData.acceptedChanges.push({changeId:`CHANGE-OLD-${op}`,stage:17,status:'COMMITTED',responseType:'DATA_PROPOSAL',operation:op,scope:{iterationId:'ITERATION-OLD',candidateId:'CANDIDATE-OLD'}});const current=record('iterations',17,{CANDIDATE_ID:'CANDIDATE-NEW',STATUS:'FROZEN'},'ITERATION-NEW');current.scope={iterationId:'ITERATION-NEW',candidateId:'CANDIDATE-NEW'};p.projectData.iterations.push(current);const ev=engine.evaluateIteration(p,'ITERATION-NEW','CORRECTED');assert(ev.reasons.some(r=>/Required stage operations are missing/.test(r)),'A new Stage 17 iteration borrowed accepted operations from an older iteration.');
}
{
 const p=project('JOB-REGRESSION-SCOPE');p.job.CURRENT_ITERATION='ITERATION-NEW';const iteration=record('iterations',17,{CANDIDATE_ID:'CANDIDATE-NEW',STATUS:'FROZEN'},'ITERATION-NEW');iteration.scope={iterationId:'ITERATION-NEW',candidateId:'CANDIDATE-NEW'};p.projectData.iterations.push(iteration);const defect=record('defects',14,{SEVERITY:'CRITICAL',STATUS:'CONFIRMED'},'DEFECT-SCOPE');p.projectData.defects.push(defect);const reg=record('regressions',15,{DEFECT_ID:'DEFECT-SCOPE',ACTIVE_RETIRED_STATE:'ACTIVE'},'REG-SCOPE');p.projectData.regressions.push(reg);const old=record('regressionExecutions',17,{REG_ID:'REG-SCOPE',ITERATION_ID:'ITERATION-OLD',PHASE:'POST_CORRECTION',RESULT:'PASSED'},'REG-EXEC-OLD');old.scope={iterationId:'ITERATION-OLD',candidateId:'CANDIDATE-OLD'};p.projectData.regressionExecutions.push(old);assert(engine.unresolvedMaterialDefects(p).some(x=>engine.recordId(x,'defects')==='DEFECT-SCOPE'),'A stale regression success resolved a current material defect.');
}
{
 const p=project('JOB-IDENTITY-RECOVERY');p.projectData.releaseRecords.push(record('releaseRecords',27,{DETERMINATION:'ACCEPTED'},'RELEASE-IDENTITY-RECOVERY'));deliveryCandidate(p,['A'],['a.bin']);const audited=[{artifactId:'A',name:'a.bin',size:3,sha256:'aaa',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:'A',byteSize:3,sha256:'aaa'}}],bad=[{artifactId:'A',name:'a.bin',size:4,sha256:'bbb',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:'A',byteSize:4,sha256:'bbb'}}],good=[{artifactId:'A',name:'a.bin',size:3,sha256:'aaa',byteVerificationReceipt:{source:'APPLICATION_BYTE_REHASH',receiptId:'TEST-RECEIPT',artifactId:'A',byteSize:3,sha256:'aaa'}}];let rejected=false;try{engine.verifyArtifactIdentity(p,audited,bad);}catch(error){rejected=/current bound Stage 27/.test(String(error.message));}assert(rejected,'A stale Stage 27 release was accepted during identity recovery.');
}
console.log(JSON.stringify({stage5RequirementVersionIsolation:true,iterationOperationIsolation:true,currentRegressionClosure:true,staleReleaseIdentityRecoveryBlocked:true},null,2));


// reliability-v2: derived execution routing, independence, evidence, contradictions, and stability.
{
 const p=project('JOB-RELIABILITY-V2');p.job.CURRENT_REQUIREMENTS_VERSION='REQUIREMENTS-v001';p.job.CURRENT_TEST_SUITE_VERSION='TEST-SUITE-v001';p.job.AVAILABLE_TOOLS='CAP-EXTERNAL_AGENT_TOOL; CAP-EXTERNAL_SYSTEM';const scope=engine.currentScope(p);for(const capability of ['CAP-EXTERNAL_AGENT_TOOL','CAP-EXTERNAL_SYSTEM']){const c=record('externalCapabilities',0,{CAPABILITY_ID:capability,CAPABILITY_CLAIM:capability,FRESHNESS_STATUS:'CURRENT',STATUS:'CURRENT',AUTHORIZED:true,PERMISSIONS_READY:true,INPUTS_TRANSFERABLE:true,ROUTE_USABLE:true,EVIDENCE_OBTAINABLE:true},capability);c.scope={inputVersion:p.job.CURRENT_INPUT_VERSION};p.projectData.externalCapabilities.push(c);}
 const req=record('requirements',4,{MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'},'REQ-V2');req.scope={...scope};p.projectData.requirements.push(req);
 const modes=[['EXTERNAL_AGENT_TOOL','SEND_TO_TOOL_AGENT'],['INDEPENDENT_AGENT_REVIEW','SEND_TO_INDEPENDENT_REVIEWER'],['HUMAN_INSPECTION','HUMAN_INSPECTION'],['EXTERNAL_SYSTEM','USE_EXTERNAL_SYSTEM'],['UNAVAILABLE','BLOCKED']];for(const [mode,action] of modes){const t=record('tests',6,{REQ_ID:'REQ-V2',TEST_TYPE:'MEANING',EXECUTION_MODE:mode,REQUIRED_CAPABILITY:'CAP-'+mode,ARTIFACT_REQUIREMENTS:'NONE',EVIDENCE_TO_PRESERVE:'objective evidence',STATUS:'READY'},'TEST-'+mode);t.scope={...scope};p.projectData.tests.push(t);}
 const plan=engine.testExecutionPlan(p);for(const [mode,action] of modes){const item=plan.items.find(x=>x.executionMode===mode);assert(item.operatorAction===action||mode==='UNAVAILABLE'&&item.operatorAction==='BLOCKED','Execution routing failed for '+mode);assert(Boolean(item.executorClass),'Executor class missing for '+mode);}
 const unavailable=plan.items.find(x=>x.executionMode==='UNAVAILABLE');assert(!unavailable.executableNow&&unavailable.blockingReason,'UNAVAILABLE test did not fail closed.');const missing=record('tests',6,{REQ_ID:'REQ-V2',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'CAP-NOT-PRESENT',ARTIFACT_REQUIREMENTS:'NONE',EVIDENCE_TO_PRESERVE:'objective evidence',STATUS:'READY'},'TEST-MISSING-CAPABILITY');missing.scope={...scope};p.projectData.tests.push(missing);const missingPlan=engine.testExecutionPlan(p).items.find(x=>x.testId==='TEST-MISSING-CAPABILITY');assert(!missingPlan.executableNow&&missingPlan.operatorAction==='BLOCKED'&&/not affirmatively available/i.test(missingPlan.blockingReason),'Unproven external capability did not fail closed.');
}
{
 const p=project('JOB-INDEPENDENCE-V2');const art=record('artifacts',10,{FILENAME:'candidate.bin',TYPE:'application/octet-stream',BYTE_SIZE:1,SHA256:'a'.repeat(64),STORAGE_REFERENCE:'indexeddb:ART-V2',AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'},'ART-V2');p.projectData.artifacts.push(art);const v2Selection=engine.recordRegisteredHumanDecision(p,{stage:10,purpose:'CANDIDATE_COMPONENT_SELECTION',targetFamily:'artifacts',targetId:hash.sha256Value(['ART-V2']),value:['ART-V2'],operatorLabel:'VERIFY'}),frozen=engine.freezeCandidate(p,{stage:10,artifactIds:['ART-V2'],selectionDecisionId:engine.recordId(v2Selection,'humanDecisions'),operatorLabel:'VERIFY'}),iid=engine.recordId(frozen.iteration,'iterations'),cid=engine.recordId(frozen.candidate,'candidateFreezes'),slots=engine.reserveRunBatch(p,{stage:11,iterationId:iid,candidateId:cid,count:10});for(let i=0;i<slots.length;i++){const ctx=engine.records(p,'freshContexts').find(x=>engine.recordId(x,'freshContexts')===slots[i].contextId);ctx.fields.EXTERNAL_CONTEXT_IDENTIFIER='external-'+i;ctx.EXTERNAL_CONTEXT_IDENTIFIER='external-'+i;ctx.fields.CONTAMINATION_STATUS='NONE';ctx.CONTAMINATION_STATUS='NONE';ctx.fields.AUTHORIZED_PROJECT_INPUTS=[];ctx.AUTHORIZED_PROJECT_INPUTS=[];const run=engine.records(p,'runs').find(x=>engine.recordId(x,'runs')===slots[i].runId);run.fields.CONTAMINATION_CHECK='NONE';run.CONTAMINATION_CHECK='NONE';}
 let ev=engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:iid});assert(ev.determination==='APPLICATION_ESTABLISHED','Ten distinct contexts were not application-established.');const ctx2=engine.records(p,'freshContexts')[1];ctx2.fields.EXTERNAL_CONTEXT_IDENTIFIER='external-0';ctx2.EXTERNAL_CONTEXT_IDENTIFIER='external-0';ev=engine.evaluateContextIndependence(p,{role:'RUN_BATCH',iterationId:iid});assert(ev.determination==='VIOLATED','Duplicate external context was not detected.');
}
{
 const p=project('JOB-EVIDENCE-V2'),t=record('tests',6,{REQ_ID:'REQ-E',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'sha256',ARTIFACT_REQUIREMENTS:'exact bytes',EVIDENCE_TO_PRESERVE:'byte hash',STATUS:'READY'},'TEST-E'),r=record('deterministicResults',22,{TEST_ID:'TEST-E',ACTUAL_RESULT:'same',DETERMINATION:'SATISFIED',EVIDENCE:'agent says same'},'RESULT-E');assert(!engine.evaluateEvidenceSufficiency(p,{test:t,result:r}).sufficient,'Prose satisfied a byte test.');
 // The synthetic positive byte control uses the production custody authority.
 // Metadata and a claimed hash alone cannot establish §§17.6/25 byte evidence.
 const blob=new Blob(['Controlled byte evidence'],{type:'application/octet-stream'}),artifactId=artifactFixtureId(engine,p,'BYTE-EVIDENCE'),digest=await hash.sha256Bytes(blob);
 engine.registerArtifactBytes(p,{stage:22,artifactId,filename:'x.bin',mediaType:blob.type,byteSize:blob.size,sha256:digest});
 const e=record('evidenceRecords',22,{KIND:'TOOL_OUTPUT',DESCRIPTION:'Synthetic application byte fixture',LOCATION:'native fixture store',CONTENT:'sha256 output',ATTACHMENT_ID:artifactId,STATUS:'PRESERVED'},'EVIDENCE-E');p.projectData.evidenceRecords.push(e);r.evidenceRefs=['EVIDENCE-E'];
 assert(!engine.evaluateEvidenceSufficiency(p,{test:t,result:r}).sufficient,'Metadata-only evidence satisfied a byte test.');
 const byteStore=await bindArtifactFixture([]);await byteStore.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'x.bin',mediaType:blob.type});const stored=await byteStore.getArtifact(artifactId);
 assert(stored.jobId===p.job.JOB_ID&&stored.byteSize===blob.size&&await hash.sha256Bytes(stored.blob)===digest,'The synthetic byte fixture did not retain exact actual bytes.');
 assert(engine.evaluateEvidenceSufficiency(p,{test:t,result:r}).sufficient,'Verified byte-backed evidence was not sufficient.');
}
{
 const p=project('JOB-CONTRADICTION-V2');p.job.CURRENT_REQUIREMENTS_VERSION='R1';p.job.CURRENT_TEST_SUITE_VERSION='T1';const scope=engine.currentScope(p);const t=record('tests',6,{REQ_ID:'REQ-C',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'TEST_TOOL',ARTIFACT_REQUIREMENTS:'NONE',STATUS:'READY'},'TEST-C');t.scope={...scope};p.projectData.tests.push(t);const d=record('deterministicResults',22,{REQ_ID:'REQ-C',TEST_ID:'TEST-C',DETERMINATION:'SATISFIED'},'DET-C'),m=record('meaningResults',23,{REQ_ID:'REQ-C',TEST_ID:'TEST-C',DETERMINATION:'VIOLATED'},'MEAN-C');d.scope={...scope};m.scope={...scope};p.projectData.deterministicResults.push(d);p.projectData.meaningResults.push(m);assert(engine.detectCurrentContradictions(p).some(x=>x.type==='DETERMINISTIC_MEANING_CONFLICT'),'Cross-method contradiction was not detected.');
}
console.log(JSON.stringify({reliabilityV2Execution:true,reliabilityV2Independence:true,reliabilityV2Evidence:true,reliabilityV2Contradictions:true},null,2));


// reliability-v2-final: result-consuming gates reject epistemically insufficient evidence at the earliest responsible stage.
{
 const source=fs.readFileSync('workflow-engine.js','utf8');for(const token of ['Meaning review \'','Adversarial result \'','Representation inspection \'','Stage 26 audit \'','Current process/product evidence contains unresolved contradictions'])assert(source.includes(token),'Missing local evidence/contradiction gate: '+token);
}


// reliability-hardening-final: Stage 22 exact product handoff, cross-stage product-artifact equivalence, epistemic evidence, and release contradictions.
let stage22ProductArtifactEquivalence;
{
 const p=project('JOB-STAGE22-PRODUCT-HANDOFF');p.job.CURRENT_PRODUCT_ID='PRODUCT-HANDOFF';const scope={...engine.currentScope(p),productId:'PRODUCT-HANDOFF'};
 const productRecord=record('products',21,{PRODUCT_ID:'PRODUCT-HANDOFF',PRODUCT_VERSION:'PRODUCT-v001',BASELINE_ID:'BASELINE-HANDOFF',EXECUTION_ID:'EXEC-HANDOFF',PRODUCTION_CONTEXT_ID:'CTX-HANDOFF',INSTRUCTION_VERSION:'INSTRUCTION-v001',GENERATED_ARTIFACT_INVENTORY:['ARTIFACT-HANDOFF-A','ARTIFACT-HANDOFF-B'],STATUS:'COMPLETED'},'PRODUCT-HANDOFF');productRecord.scope=scope;productRecord.completionState='COMPLETED';p.projectData.products.push(productRecord);
 const artifact=(id,filename,byteSize,sha256,productId='PRODUCT-HANDOFF')=>{const row=record('artifacts',21,{FILENAME:filename,TYPE:'application/octet-stream',VERSION:'v1',BYTE_SIZE:byteSize,SHA256:sha256,ROLE:'FINISHED_PRODUCT',STORAGE_REFERENCE:'indexeddb:'+id,AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED'},id);row.scope={...scope,productId};return row;};
 p.projectData.artifacts.push(artifact('ARTIFACT-HANDOFF-A','finished-product-a.bin',4,'a'.repeat(64)),artifact('ARTIFACT-HANDOFF-B','finished-product-b.bin',7,'b'.repeat(64)),artifact('ARTIFACT-FOREIGN','foreign-product.bin',9,'f'.repeat(64),'PRODUCT-OTHER'));
 const exact=row=>({artifactId:row.artifactId,filename:row.filename,byteSize:row.byteSize,sha256:row.sha256,availability:row.availability,role:row.role}),sort=rows=>rows.map(exact).sort((a,b)=>a.artifactId.localeCompare(b.artifactId)),expected=[{artifactId:'ARTIFACT-HANDOFF-A',filename:'finished-product-a.bin',byteSize:4,sha256:'a'.repeat(64),availability:'BYTES_PERSISTED_AND_VERIFIED',role:'FINISHED_PRODUCT'},{artifactId:'ARTIFACT-HANDOFF-B',filename:'finished-product-b.bin',byteSize:7,sha256:'b'.repeat(64),availability:'BYTES_PERSISTED_AND_VERIFIED',role:'FINISHED_PRODUCT'}],observed=Object.fromEntries([22,23,24,25].map(stage=>[stage,sort(engine.executionHandoff(p,{stage,operation:'COMPLETE'}).send)])),cases=[],check=(caseId,fn)=>{fn();cases.push({caseId,passed:true});},same=(actual,want,oracle)=>assert(hash.stableStringify(actual)===hash.stableStringify(want),oracle);
 check('stage22-literal-current-product-artifact-set',()=>same(observed[22],expected,'STAGE22_LITERAL_PRODUCT_ARTIFACT_SET_ORACLE'));
 for(const stage of [23,24,25])check('stage22-stage'+stage+'-exact-product-artifact-equivalence',()=>same(observed[22],observed[stage],'STAGE22_STAGE'+stage+'_PRODUCT_ARTIFACT_EQUIVALENCE_ORACLE'));
 check('foreign-product-excluded-from-stages22-through25',()=>assert(Object.values(observed).every(rows=>!rows.some(row=>row.artifactId==='ARTIFACT-FOREIGN')),'FOREIGN_PRODUCT_ARTIFACT_EXCLUSION_ORACLE'));
 const mustReject=(caseId,mutate,oracle)=>check(caseId,()=>{const changed=structuredClone(observed);mutate(changed);let rejected=false;try{same(changed[22],expected,oracle);for(const stage of [23,24,25])same(changed[22],changed[stage],oracle);}catch(error){rejected=error.message===oracle;}assert(rejected,oracle+'_FAULT_NOT_DETECTED');});
 mustReject('missing-stage22-product-member-detected',changed=>changed[22].pop(),'STAGE22_MISSING_PRODUCT_MEMBER_ORACLE');
 mustReject('changed-stage23-product-byte-identity-detected',changed=>{changed[23][0].sha256='c'.repeat(64);},'STAGE23_CHANGED_PRODUCT_BYTE_IDENTITY_ORACLE');
 mustReject('foreign-stage25-product-member-detected',changed=>{changed[25].push({artifactId:'ARTIFACT-FOREIGN',filename:'foreign-product.bin',byteSize:9,sha256:'f'.repeat(64),availability:'BYTES_PERSISTED_AND_VERIFIED',role:'FINISHED_PRODUCT'});},'STAGE25_FOREIGN_PRODUCT_MEMBER_ORACLE');
 stage22ProductArtifactEquivalence={passed:true,cases,stagesCompared:[22,23,24,25],expectedArtifactIds:expected.map(row=>row.artifactId),synthetic:true,actualArtifactBytesRead:false,fullClauseProof:false,boundary:'Application-derived executionHandoff product-artifact metadata for one current two-artifact product, the three exact Stage 22 to Stage 23-25 comparisons, foreign-product exclusion, and three independently perturbed observation controls.'};
}
{
 const p=project('JOB-EPISTEMIC-EFFECTIVE'),scope=engine.currentScope(p),req=record('requirements',4,{OBLIGATION:'Meaning must be established.',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'},'REQ-EPISTEMIC'),test=record('tests',6,{REQ_ID:'REQ-EPISTEMIC',TEST_TYPE:'MEANING',EXECUTION_MODE:'INDEPENDENT_AGENT_REVIEW',REQUIRED_CAPABILITY:'semantic review',ARTIFACT_REQUIREMENTS:'NONE',INPUTS:'product',TOOLS:'independent reviewer',PROCEDURE:'compare meaning',EXPECTED_RESULT:'SATISFIED',FAILURE_CONDITION:'meaning differs',EVIDENCE_TO_PRESERVE:'meaning comparison',STATUS:'READY'},'TEST-EPISTEMIC'),evidence=record('evidenceRecords',23,{KIND:'REVIEW_NOTE',DESCRIPTION:'generic note',AUTHORITY_TYPE:'INDEPENDENT_REVIEWER',LOCATION:'review',CONTENT:'review performed',STATUS:'PRESERVED'},'EVIDENCE-EPISTEMIC'),result=record('meaningResults',23,{REQ_ID:'REQ-EPISTEMIC',TEST_ID:'TEST-EPISTEMIC',PRODUCT_LOCATION:'',EXTERNAL_SOURCE_EVIDENCE:'',REQUIRED_MEANING:'required meaning',OBSERVED_MEANING:'required meaning',EVIDENCE_BASED_COMPARISON:'SATISFIED',DETERMINATION:'SATISFIED'},'MEAN-EPISTEMIC');req.scope=scope;test.scope=scope;evidence.scope=scope;result.scope=scope;result.evidenceRefs=['EVIDENCE-EPISTEMIC'];p.projectData.requirements.push(req);p.projectData.tests.push(test);p.projectData.evidenceRecords.push(evidence);p.projectData.meaningResults.push(result);const effective=engine.evaluateResultConsistency('meaningResults',result,test,p);assert(effective.determination==='UNDETERMINED'&&effective.reasons.some(x=>x.includes('PRODUCT_LOCATION')),'A structurally present but epistemically insufficient meaning result remained effectively satisfied.');
}
{
 const p=project('JOB-RELEASE-CONTRADICTIONS'),scope=engine.currentScope(p),release=record('releaseRecords',27,{DETERMINATION:'ACCEPTED'},'RELEASE-CONFLICT');release.scope=scope;p.projectData.releaseRecords.push(release);const blocker=record('blockers',27,{MISSING_ITEM_TYPE:'EVIDENCE',MISSING_FACT_INPUT_AUTHORITY_EVIDENCE_CAPABILITY_DECISION_RULE:'missing proof',WHY_WORK_CANNOT_CONTINUE:'release proof missing',ATTEMPTED_RESOLUTIONS:'none',DOWNSTREAM_WORK_STOPPED:'STAGE 27',STATUS:'OPEN'},'BLOCKER-CONFLICT');blocker.scope=scope;p.projectData.blockers.push(blocker);assert(engine.detectCurrentContradictions(p).some(x=>x.type==='ACCEPTED_RELEASE_WITH_BLOCKER'),'Accepted release plus current blocker was not surfaced as a contradiction.');p.projectData.blockers.length=0;p.release.authorization='AUTHORIZED';p.release.authorizedArtifactIds=['ARTIFACT-STALE'];assert(engine.detectCurrentContradictions(p).some(x=>x.type==='STALE_DELIVERY_AUTHORIZATION'),'Stale delivery authorization was not surfaced as a contradiction.');
}

// Generic subject-neutral Test IR is a real registered application-native route, not a prose-only capability claim.
assert(schema.TEST_IR.version==='closed-loop-test-spec/1','Test IR version changed.');
assert(schema.TEST_IR.capability==='CLOSED_LOOP_TEST_IR','Test IR capability changed.');
assert(schema.TEST_IR.operations.includes('PARSE_JSON')&&schema.TEST_IR.operations.includes('BYTE_COMPARE'),'Required generic Test IR operations are missing.');
assert(!schema.TEST_IR.operations.some(op=>/JAVASCRIPT|PYTHON|SHELL/i.test(op)),'Unsafe arbitrary-code Test IR operation registered.');
assert(JSON.stringify(schema.STAGE_OPERATIONS[19])===JSON.stringify(['CONFIRM_FREEZE','EXECUTE_RUN','VERIFY','COMPARE','REGRESSION_VERIFY','CONFIRM','EXECUTE_FAILURE_TEST','EXECUTE_REGRESSION']),'Stage 19 operation contract is incomplete.');
{
  const r=projectStoreRuntime(),engine=r.engine,schema=r.runtime.closedLoopWorkflowSchema,runtime={engine,schema},p=r.core.createBlankState('JOB-NATIVE-STAGE22-NO-AGENT');engine.ensureShape(p);
  Object.assign(p.job,{CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001',CURRENT_SOURCE_SET_VERSION:'SOURCE-v001',CURRENT_RESEARCH_VERSION:'RESEARCH-v001'});
  const req=canonicalFixtureRecord(runtime,p,'requirements',{OBLIGATION:'Native deterministic proposition',MANDATORY_OPTIONAL_STATUS:'MANDATORY',STATUS:'ACTIVE'});
  const native=canonicalFixtureRecord(runtime,p,'tests',{REQ_ID:req.id,TEST_TYPE:'DETERMINISTIC',VERIFICATION_PHASE:'FINAL_PRODUCT_DETERMINISTIC',EARLIEST_EXECUTABLE_STAGE:22,REQUIRED_BY_STAGE:22,PER_RUN_REQUIRED:false,FINAL_PRODUCT_REQUIRED:true,DELIVERY_REQUIRED:false,TARGET_AVAILABILITY_CONDITION:{type:'PHASE_TARGET'},EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',ARTIFACT_REQUIREMENTS:'NONE',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_INPUT_BINDINGS:{PRODUCT:'ARTIFACT-NATIVE-22'},EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'HASH_SHA256'},{op:'ASSERT_EQ',value:'0'.repeat(64)}]},INPUTS:'current product',TOOLS:'Closed Loop Test IR',PROCEDURE:'hash exact bytes',EXPECTED_RESULT:'expected hash',FAILURE_CONDITION:'hash differs',EVIDENCE_TO_PRESERVE:'application-native execution evidence',STATUS:'READY'});
  assert(engine.finalProductTestSelection(p,22).reasons.length,'A product pointer without bytes authorized Stage 22.');
  const product=canonicalFixtureRecord(runtime,p,'products',{STATUS:'COMPLETED',PRODUCT_VERSION:'PRODUCT-v001',GENERATED_ARTIFACT_INVENTORY:[],FAILURES:'NONE',DEVIATIONS:'NONE'});product.completionState='COMPLETED';
  Object.assign(p.job,{CURRENT_PRODUCT_ID:product.id,CURRENT_PRODUCT_VERSION:'PRODUCT-v001'});
  const blob=new Blob(['Native Stage22 exact bytes']),artifactId=engine.allocateId(p,'artifacts',{payload:r.copy({purpose:'STAGE22_NATIVE'})}),sha256=await r.runtime.closedLoopHash.sha256Bytes(blob);
  engine.registerArtifactBytes(p,r.copy({stage:21,artifactId,filename:'native-stage22.txt',mediaType:'text/plain',byteSize:blob.size,sha256,lineage:{productId:product.id}}));
  product.fields.GENERATED_ARTIFACT_INVENTORY=product.GENERATED_ARTIFACT_INVENTORY=[artifactId];engine.refreshRecordHashes(product,'products');
  native.fields.EXECUTABLE_INPUT_BINDINGS=native.EXECUTABLE_INPUT_BINDINGS=r.copy({PRODUCT:artifactId});engine.refreshRecordHashes(native,'tests');
  await r.store.putArtifact({artifactId,jobId:p.job.JOB_ID,blob,filename:'native-stage22.txt',mediaType:'text/plain'});
  assert(engine.finalProductTestSelection(p,22).tests.length===1,'Canonical byte-backed Stage22 test was not selected.');
  const nativeGate=engine.gate(22,p);
  assert(!nativeGate.reasons.some(x=>/No validated agent response has been accepted/.test(x)),'Native-only Stage 22 still requires an external accepted response.');
  native.fields.EXECUTION_MODE=native.EXECUTION_MODE='EXTERNAL_AGENT_TOOL';native.fields.REQUIRED_CAPABILITY=native.REQUIRED_CAPABILITY='external deterministic tool';engine.refreshRecordHashes(native,'tests');
  const externalGate=engine.gate(22,p);
  assert(externalGate.reasons.some(x=>/No validated agent response has been accepted/.test(x)),'Stage 22 stopped requiring an accepted response when an external deterministic executor is required.');
}
{
  const native={fields:{EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_INPUT_BINDINGS:{PRODUCT:'ARTIFACT-TEST'},EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'HASH_SHA256'},{op:'ASSERT_EQ',value:'0'.repeat(64)}]}}};
  assert(schema.validateTestIRTest(native).valid===true,'Valid native Test IR test was rejected.');
  assert(engine.applicationTestCapabilities().includes('CLOSED_LOOP_TEST_IR'),'Closed Loop Test IR is not registered as an application-native capability.');
}
console.log(JSON.stringify({stage22ProductHandoff:true,stage22ProductArtifactEquivalence,epistemicEffectiveEvidence:true,releaseContradictions:true},null,2));


// stage04-captured-input-regression-v3
{
  const p=project('JOB-STAGE04-CAPTURED-INPUT');
  p.job.SUPPLIED_MATERIALS_INVENTORY=JSON.stringify([{type:'FILE',exactNameOrReference:'design-input.pdf'}]);
  p.job.EXACT_USER_OBJECTIVE_VERBATIM='CAPTURED-HUMAN-INTENT-SENTINEL';
  p.stages[1].agentData={EXACT_DELIVERABLE_REQUESTED:'CAPTURED-STAGE01-DELIVERABLE-SENTINEL',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:'design-input.pdf accounted for during intake'};
  const handoff=engine.executionHandoff(p,{stage:4,operation:'COMPLETE'});
  assert(handoff.send.length===0&&handoff.expectBack.length===0,'Stage 04 filename metadata incorrectly became a file-transfer contract.');
  assert(!Object.prototype.hasOwnProperty.call(handoff,'conversationMaterials'),'Stage 04 still exposes the obsolete filename-derived conversation-material handoff.');
  const next=engine.operationalNextAction(p,4);
  const assertCapturedInputAction=action=>assert(!/design-input\.pdf|provide the original|send the stage 04 instruction with/i.test(JSON.stringify(action)),'STAGE04_ACTION_REUSE_ORACLE: Stage 04 next action re-requests previously supplied material.');
  assertCapturedInputAction(next);
  let forbiddenActionRejected=false;
  try{assertCapturedInputAction({...next,explanation:'Send the Stage 04 instruction with design-input.pdf.'});}catch(error){forbiddenActionRejected=error.message.startsWith('STAGE04_ACTION_REUSE_ORACLE:');}
  assert(forbiddenActionRejected,'STAGE04_ACTION_ORACLE_FAULT: an original-material request escaped the next-action assertion.');
  assertCapturedInputAction(next);
  const appSource=fs.readFileSync('app-core.js','utf8');
  assert(!appSource.includes('Send the Stage 04 instruction with the required material.'),'Stage 04 UI still contains the repeated attachment instruction.');
}
console.log(JSON.stringify({stage04CapturedInputReuse:true}));
{
  const p=project('JOB-EXECUTION-ROUTING-HARDENING');
  Object.assign(p.job,{CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001',CURRENT_PRODUCT_ID:'PRODUCT-ROUTE'});
  const req=record('requirements',4,{OBLIGATION:'Native deterministic route',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',USER_INPUT_RELATIONSHIP:'User input',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'true',INTENDED_VERIFICATION_METHOD:'DETERMINISTIC',EXPECTED_EVIDENCE:'native',FAILURE_CONDITION:'false',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-ROUTE');req.scope=engine.currentScope(p);p.projectData.requirements.push(req);
  const artifact=record('artifacts',22,{FILENAME:'product.json',TYPE:'application/json',VERSION:'1',BYTE_SIZE:2,SHA256:'0'.repeat(64),ROLE:'PRODUCT',STORAGE_REFERENCE:'idb',AVAILABILITY:'BYTES_PERSISTED_AND_VERIFIED',NOTES:''},'ARTIFACT-ROUTE');artifact.scope={...engine.currentScope(p),productId:'PRODUCT-ROUTE'};p.projectData.artifacts.push(artifact);
  const test=record('tests',6,{REQ_ID:'REQ-ROUTE',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',ARTIFACT_REQUIREMENTS:'NONE',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_INPUT_BINDINGS:{PRODUCT:{source:'CURRENT_PRODUCT',filename:'product.json'}},EXECUTABLE_SPEC:{version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'ASSERT_EQ',value:2}]},INPUTS:'product',TOOLS:'runtime',PROCEDURE:'read bytes',EXPECTED_RESULT:'2',FAILURE_CONDITION:'not 2',EVIDENCE_TO_PRESERVE:'application evidence',STATUS:'READY'},'TEST-ROUTE');test.scope=engine.currentScope(p);p.projectData.tests.push(test);
  p.activeStage=22;
  assert(!engine.testExecutionPlan(p).items.find(x=>x.testId==='TEST-ROUTE')?.executableNow,'Native Test IR route accepted a canonical test without its application-owned specification hash.');
  // Match the application-owned normalized specification identity written at ingestion.
  test.EXECUTABLE_SPEC_SHA256=test.fields.EXECUTABLE_SPEC_SHA256=hash.sha256Value(globalThis.closedLoopTestRuntime.normalizeTestSpec(test));
  const item=engine.testExecutionPlan(p).items.find(x=>x.testId==='TEST-ROUTE');assert(item&&item.executableNow&&item.userAction==='RUN_IN_APP','Native Test IR route was not executable in-app.');assert(item.returnRequirements.structuredResponse===false&&item.handoff.expectBack.length===0&&item.handoff.send.length===0,'Native Test IR incorrectly requires external response/file handoff.');
  artifact.AVAILABILITY=artifact.fields.AVAILABILITY='METADATA_ONLY';const blocked=engine.testExecutionPlan(p).items.find(x=>x.testId==='TEST-ROUTE');assert(blocked&&!blocked.executableNow&&blocked.operatorAction==='BLOCKED','Native Test IR did not fail closed after verified bytes became unavailable.');
}
{
  const p=project('JOB-CAPABILITY-NEGATION');p.job.AVAILABLE_TOOLS='SolidWorks import capability is UNAVAILABLE';Object.assign(p.job,{CURRENT_REQUIREMENTS_VERSION:'REQUIREMENTS-v001',CURRENT_TEST_SUITE_VERSION:'TEST-SUITE-v001'});const req=record('requirements',4,{OBLIGATION:'External import',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',USER_INPUT_RELATIONSHIP:'User input',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'imports',INTENDED_VERIFICATION_METHOD:'EXTERNAL',EXPECTED_EVIDENCE:'report',FAILURE_CONDITION:'fails',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-CAP');req.scope=engine.currentScope(p);p.projectData.requirements.push(req);const test=record('tests',6,{REQ_ID:'REQ-CAP',TEST_TYPE:'DETERMINISTIC',EXECUTION_MODE:'EXTERNAL_AGENT_TOOL',REQUIRED_CAPABILITY:'SOLIDWORKS',ARTIFACT_REQUIREMENTS:'NONE',INPUTS:'file',TOOLS:'SolidWorks',PROCEDURE:'import',EXPECTED_RESULT:'no errors',FAILURE_CONDITION:'error',EVIDENCE_TO_PRESERVE:'report',STATUS:'READY'},'TEST-CAP');test.scope=engine.currentScope(p);p.projectData.tests.push(test);const item=engine.testExecutionPlan(p).items[0];assert(item&&!item.executableNow&&item.blockingReason.includes('not affirmatively available'),'Negated capability text was incorrectly treated as available.');
}
{
  const p=project('JOB-STAGE7-FAIL-CLOSED');const req=record('requirements',4,{OBLIGATION:'Reject invalid input',REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',USER_INPUT_RELATIONSHIP:'User input',APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'reject',INTENDED_VERIFICATION_METHOD:'MUTATION',EXPECTED_EVIDENCE:'execution',FAILURE_CONDITION:'accept',SEVERITY:'MAJOR',STATUS:'ACTIVE'},'REQ-MUT');p.projectData.requirements.push(req);const mutation=record('failureTests',7,{REQ_ID:'REQ-MUT',VIOLATION_MODE:'INVALID',FIXTURE:'fixture',EXPECTED_REJECTION:'REJECT',ACTUAL_RESULT:'ACCEPTED',EVIDENCE:'validator accepted invalid fixture',VALIDATOR_DEFECT_ID:'DEFECT-VAL'},'MUTATION-1');p.projectData.failureTests.push(mutation);p.projectData.acceptedChanges.push({changeId:'CHANGE-7',stage:7});p.stages[6].status='COMPLETE';const g=engine.gate(7,p);assert(!g.complete&&g.reasons.some(x=>/remains blocked until the validator is corrected/i.test(x)),'Stage 07 completed while a known-invalid fixture was still accepted.');
}
console.log(JSON.stringify({nativeHandoffNoExternalReturn:true,capabilityNegation:true,stage7AcceptedInvalidBlocks:true},null,2));

// Stage 23/24 reviewer independence is application-established from canonical context identity when observable.
{
  const p=project('JOB-REVIEWER-INDEPENDENCE');
  const production=record('freshContexts',21,{EXTERNAL_CONTEXT_IDENTIFIER:'production-session',ROLE:'PRODUCTION',AUTHORIZED_PROJECT_INPUTS:['baseline'],TOOL_AVAILABILITY:'available',CONTAMINATION_STATUS:'NONE',EVIDENCE:'registered',USABILITY_DETERMINATION:'USABLE'},'CONTEXT-PRODUCTION');
  const reviewer=record('freshContexts',23,{EXTERNAL_CONTEXT_IDENTIFIER:'production-session',ROLE:'MEANING_REVIEWER',AUTHORIZED_PROJECT_INPUTS:['product','requirement'],TOOL_AVAILABILITY:'available',CONTAMINATION_STATUS:'NONE',EVIDENCE:'registered',USABILITY_DETERMINATION:'USABLE'},'CONTEXT-REVIEWER');
  p.projectData.freshContexts.push(production,reviewer);
  let result=engine.evaluateContextIndependence(p,{role:'MEANING_REVIEW',reviewerContextId:'CONTEXT-REVIEWER',productionContextId:'CONTEXT-PRODUCTION'});
  assert(result.determination==='VIOLATED','Reviewer reused the production external context but independence was not violated.');
  reviewer.fields.EXTERNAL_CONTEXT_IDENTIFIER=reviewer.EXTERNAL_CONTEXT_IDENTIFIER='meaning-review-session';
  result=engine.evaluateContextIndependence(p,{role:'MEANING_REVIEW',reviewerContextId:'CONTEXT-REVIEWER',productionContextId:'CONTEXT-PRODUCTION'});
  assert(result.determination==='APPLICATION_ESTABLISHED','Distinct canonical production/reviewer contexts were not application-established.');
  for(const item of [production,reviewer])item.fields.EXTERNAL_CONTEXT_IDENTIFIER=item.EXTERNAL_CONTEXT_IDENTIFIER='UNKNOWN';
  result=engine.evaluateContextIndependence(p,{role:'MEANING_REVIEW',reviewerContextId:'CONTEXT-REVIEWER',productionContextId:'CONTEXT-PRODUCTION'});
  assert(result.determination==='APPLICATION_ESTABLISHED','Missing external chat names were mistaken for context reuse.');
  result=engine.evaluateContextIndependence(p,{role:'MEANING_REVIEW',reviewerContextId:'CONTEXT-PRODUCTION',productionContextId:'CONTEXT-PRODUCTION'});
  assert(result.determination==='VIOLATED','An unnamed canonical context was allowed to review its own product.');
  reviewer.fields.AUTHORIZED_PROJECT_INPUTS=reviewer.AUTHORIZED_PROJECT_INPUTS=['product','prior reviewer conclusion'];
  result=engine.evaluateContextIndependence(p,{role:'MEANING_REVIEW',reviewerContextId:'CONTEXT-REVIEWER',productionContextId:'CONTEXT-PRODUCTION'});
  assert(result.determination==='VIOLATED','Prohibited prior-review material did not invalidate reviewer independence.');
}

// Reliability measurement counts completed application-established independent operations, never reserved runs.
{
  const p=project('JOB-OPERATIONAL-METRICS');
  p.job.CURRENT_ITERATION='ITERATION-METRICS';
  p.job.CURRENT_CANDIDATE_ID='CANDIDATE-METRICS';
  const scope={...engine.currentScope(p),iterationId:'ITERATION-METRICS',candidateId:'CANDIDATE-METRICS'};
  for(let i=0;i<10;i++){
    const runId=`RUN-METRICS-${i+1}`,contextId=`CONTEXT-METRICS-${i+1}`;
    const run=record('runs',11,{ITERATION_ID:'ITERATION-METRICS',CANDIDATE_ID:'CANDIDATE-METRICS',CONTEXT_ID:contextId,FRESH_CONTEXT_RECORD:'reserved',CONTAMINATION_CHECK:'NONE',TOOL_CONFIGURATION:'same',EXECUTION_STATUS:'RESERVED',COMPLETE_OUTPUT:''},runId);run.scope=scope;
    const context=record('freshContexts',11,{ITERATION_ID:'ITERATION-METRICS',RUN_ID:runId,EXTERNAL_CONTEXT_IDENTIFIER:`external-metrics-${i+1}`,ROLE:'PRODUCTION_RUN',AUTHORIZED_PROJECT_INPUTS:['candidate'],TOOL_AVAILABILITY:'available',CONTAMINATION_STATUS:'NONE',EVIDENCE:'registered',USABILITY_DETERMINATION:'USABLE'},contextId);context.scope=scope;
    p.projectData.runs.push(run);p.projectData.freshContexts.push(context);
  }
  let metrics=engine.operationalMetrics(p);assert(metrics.materiallyIndependentAcceptedOperations===0,'Reserved runs were falsely counted as materially independent accepted operations.');
  for(const run of p.projectData.runs){run.fields.EXECUTION_STATUS=run.EXECUTION_STATUS='COMPLETED';run.fields.COMPLETE_OUTPUT=run.COMPLETE_OUTPUT='controlled output';}
  metrics=engine.operationalMetrics(p);assert(metrics.materiallyIndependentAcceptedOperations===10,'Ten completed application-established run contexts did not count as ten independent accepted operations.');
}
const acceptedExternalResponseMetrics=verifyAcceptedExternalResponseMetrics();
console.log(JSON.stringify({reviewerIndependenceAuthority:true,truthfulOperationalMetrics:true,acceptedExternalResponseMetrics},null,2));

await import('./verify-spec-residual-closure.mjs');

await import('./verify-operation-scope-classification.mjs');

const operationalMetricSafety=verifyOperationalMetricSafetyControls();assert(operationalMetricSafety.passed,'OPERATIONAL_METRIC_SAFETY_CONTROLS_ORACLE');operationalMetricSafety.owningFaults=verifyOperationalMetricSafetyFaultControls();console.log(JSON.stringify({operationalMetricSafety}));

const operationalResponseMetrics=verifyOperationalResponseMetricControls();
console.log(JSON.stringify({operationalResponseMetrics},null,2));
