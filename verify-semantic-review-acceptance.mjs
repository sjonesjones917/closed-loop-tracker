import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import vm from 'node:vm';
import {stage01AcceptanceFixture,stage04AcceptanceFixture,stage04AcceptanceEnvelope,boundedSearchProposal,registerFixtureSourceSearchCapability,recordProposal,evidence,acceptPrerequisite,acceptStage04DispositionChallenge} from './test-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';

globalThis.dispatchEvent=()=>true;
// Each row restores one former Stage 02 current-conflict decision.
const sourceConflictFaults=Object.freeze({
 "source-conflict-gate-current":["const conflicts = currentSourceConflicts(project).filter(row => Number(row.stage) === 2);", "const conflicts = recordsForCurrentScope(project, 'sourceConflicts').filter(row => Number(row.stage) === 2);"],
 "source-conflict-derived-current":["conflicts=currentSourceConflicts(project),unresolved=", "conflicts=recordsForCurrentScope(project,'sourceConflicts'),unresolved="],
 "source-conflict-omission-retires":["  const at = row => order.get(recordId(row, 'sourceConflicts')) ?? -1, stated = rows.filter(row => Number(row.stage) === 2 && order.has(recordId(row, 'sourceConflicts')));\n  const text = value => String(value || '').normalize('NFC').replace(/[\\u00AD\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]/g, '').trim().replace(/\\s+/g, ' ').toUpperCase();\n  const claim = row => { const parts = ['CONFLICTING_PROPOSITION', 'SOURCE_A_AUTHORITY', 'SOURCE_B_AUTHORITY'].map(name => text(recordValue(row, name))); return parts.every(Boolean) ? JSON.stringify([parts[0], ...parts.slice(1).sort()]) : ''; };\n  return rows.filter(row => !stated.includes(row) || !claim(row) || !stated.some(later => at(later) > at(row) && claim(later) === claim(row)));", "  const at = (row, family) => order.get(recordId(row, family)) ?? -1, stated = rows.filter(row => Number(row.stage) === 2 && order.has(recordId(row, 'sourceConflicts')));\n  const latest = Math.max(-1, ...recordsForCurrentScope(project, 'sources').filter(row => Number(row.stage) === 2).map(row => at(row, 'sources')), ...stated.map(row => at(row, 'sourceConflicts')));\n  return rows.filter(row => !stated.includes(row) || at(row, 'sourceConflicts') === latest);"],
 "source-conflict-proposition-only-key":["  const text = value => String(value || '').normalize('NFC').replace(/[\\u00AD\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]/g, '').trim().replace(/\\s+/g, ' ').toUpperCase();\n  const claim = row => { const parts = ['CONFLICTING_PROPOSITION', 'SOURCE_A_AUTHORITY', 'SOURCE_B_AUTHORITY'].map(name => text(recordValue(row, name))); return parts.every(Boolean) ? JSON.stringify([parts[0], ...parts.slice(1).sort()]) : ''; };", "  const claim = row => String(recordValue(row, 'CONFLICTING_PROPOSITION') || '').trim().replace(/\\s+/g, ' ').toUpperCase();"]
});
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js','project-store.js']){
 let source=fs.readFileSync(file,'utf8');
 for(const [name,[before,after]] of Object.entries(sourceConflictFaults))if(file==='workflow-engine.js'&&process.argv.includes('--fault='+name)){assert.ok(source.includes(before),'The source-conflict fault must reach the current owner: '+name);source=source.replace(before,after);}
 if(file==='workflow-schema.js'&&process.argv.includes('--fault=source-search-completeness')){const anchor='function sourceSearchContractIssues(fields){';assert.ok(source.includes(anchor));source=source.replace(anchor,anchor+'return [];');}
 if(file==='workflow-schema.js'&&process.argv.includes('--fault=stage04-review-subjects')){const before="DISPOSITION_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts','requirements']";assert.ok(source.includes(before),'Stage04 disposition withholding fault must reach the repaired read owner.');source=source.replace(before,before.replace(",'requirements'",''));}
 if(file==='workflow-schema.js'&&process.argv.includes('--fault=stage04-atomicity-subjects')){const before="ATOMICITY_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts','requirements','propositions']";assert.ok(source.includes(before),'Stage04 atomicity withholding fault must reach the repaired read owner.');source=source.replace(before,before.replace(",'propositions'",''));}
 if(file==='workflow-engine.js'&&process.argv.includes('--fault=source-search-bindings')){const guard="reasons.push(...sourceSearchCapabilityState(project, contract).reasons);";assert.ok(source.includes(guard));source=source.replace(guard,'');}
 if(file==='response-ingestion.js'&&process.argv.includes('--fault=review-independence-basis')){const after="review.fields.INDEPENDENCE_DIMENSIONS=clone(independence.dimensions||[{dimension:'APPLICATION_SESSION_DISTINCTNESS',required:true,basis:review.fields.INDEPENDENCE_DETERMINATION,evidence:[reviewer,author].filter(Boolean)},...['APPLICATION_INPUT_ISOLATION','USER_TRANSFER_CONFORMITY','EXTERNAL_CONTEXT_IDENTIFIER_DISTINCTNESS','PROVIDER_CONTEXT_INDEPENDENCE','EXECUTOR_OR_REVIEWER_ROLE_SEPARATION','ENVIRONMENT_INDEPENDENCE'].map(dimension=>({dimension,required:false,basis:'UNKNOWN',evidence:[],limitation:'Not evaluated for this review stage.'}))]);";assert.equal(source.split(after).length,2,'The independence-basis fault must reach the current owner.');source=source.replace(after,'review.fields.INDEPENDENCE_DIMENSIONS=clone(independence.dimensions||[]);');}
 if(file==='workflow-engine.js'&&process.argv.includes('--fault=resolution-resolved-at-commit')){const after="requirementResolutions:Object.freeze({STATUS:'PROPOSED'})";assert.equal(source.split(after).length,2,'The resolution-status fault must reach the current owner.');source=source.replace(after,"requirementResolutions:Object.freeze({STATUS:'RESOLVED'})");}
 if(file==='workflow-engine.js'&&process.argv.includes('--fault=resolution-status-not-reviewed')){const after='refreshApplicability(p);refreshResolutionStatus(p);';assert.equal(source.split(after).length,2,'The resolution-review fault must reach the current owner.');source=source.replace(after,'refreshApplicability(p);');}
 if(file==='workflow-engine.js'&&process.argv.includes('--fault=resolution-application-status-kept')){const after="||current==='RESOLVED'&&(applicationSet||=applicationSetResolutionIds(p)).has(rid(r,'requirementResolutions'))";assert.equal(source.split(after).length,2,'The application-set resolution fault must reach the current owner.');source=source.replace(after,'');}
 if(file==='workflow-engine.js'&&process.argv.includes('--fault=review-request-invalidates')){const anchor='  if(author?.operation===policy.reconcileOperation';assert.ok(source.includes(anchor));source=source.replace(anchor,"  for(const prompt of safe(p.projectData.generatedPrompts).filter(row=>Number(row.stage)===n&&!row.invalidatedBy&&policy.reviewOperations.includes(row.operation)))requested.add(prompt.operation);\n"+anchor);}
 createVerifierRuntime.loadScript(globalThis,source,{filename:file});
}
const core=closedLoopCore,schema=closedLoopWorkflowSchema,engine=closedLoopWorkflowEngine,prompts=closedLoopPromptEngine,ingestion=closedLoopResponseIngestion,hash=closedLoopHash;
const runtime={core,schema,engine,prompts,ingestion};
// Specification 8.1/8.3 and 14.5: SOURCE_APPLICABILITY_DETERMINATION is an
// application calculation over accepted current execution and independent
// adequacy review. These literal outcomes are independent of that calculator.
// One real Stage01 prefix is reused immutably. Synthetic external claims are
// explicit; retained-state mutations below are helper/gate faults, not admitted
// responses or evidence that a real source search occurred.
async function verifySourceApplicabilityCalculation(){
  assert.equal(typeof engine.sourceApplicabilityState,'function','SOURCE_APPLICABILITY_OWNER_ORACLE: application calculation owner is missing.');
  // Sections13.2/34.3 require activation into the current registered owner.
  // Keep a literal expected identity so silently retaining a legacy receipt fails.
  const currentProjectionId='closed-loop-derivation/project-current-projection/21';
  assert.equal(schema.PROJECT_PROJECTION_DERIVATION_CONTRACT.id,currentProjectionId,'SOURCE_APPLICABILITY_CURRENT_REGISTRY_ORACLE');
  const results=[],base=stage01AcceptanceFixture(runtime,'JOB-SOURCE-APPLICABILITY-CALCULATION');
  const stageData={AUTHORITY_HIERARCHY:'The complete controlled hermetic fixture and its declared independent synthetic authorities.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'All declared source classes, supplied references, locations and final query rounds were inspected.'};
  const reviewContent=(result='ACCEPTED')=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'applicability-adequacy',overrides:{REVIEW_QUESTION:'Does the exact current executed search establish an adequate source inventory?',FINDING:result==='ACCEPTED'?'The complete closed synthetic input universe has no omitted applicable source.':'A material search condition remains unresolved.',REASONING:'Independent synthetic review compares all declared scope/classes/locations, executed queries, cutoff, candidate dispositions, exclusions/access limitations, actual retained execution evidence, registered performer and stopping criteria. No material residual discovery risk remains in the accepted control; this is not a live external-system claim.',RESULT:result}})]}});
  const authorSearch=({search=boundedSearchProposal(schema),sources=[],conflicts=[]}={})=>accept(prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:Array.isArray(search)?search:[search],...(sources.length?{sources}:{}),...(conflicts.length?{sourceConflicts:conflicts}:{})}})));
  const reviewSearch=(project,result='ACCEPTED')=>accept(prepare(project,2,'SEARCH_ADEQUACY_REVIEW',()=>reviewContent(result)));
  const fullyReviewed=options=>{let project=authorSearch(options);registerFixtureSourceSearchCapability(runtime,project);return reviewSearch(project);};
  const record=(caseId,variants,boundary)=>results.push({caseId,status:'PASS',variants,boundary});
  const expect=(project,expected,label,{stageComplete=expected!=='UNDETERMINED'}={})=>{
    const before=hash.sha256Value(project),state=engine.sourceApplicabilityState(project);
    assert.equal(state.determination,expected,'SOURCE_APPLICABILITY_ORACLE: '+label+' '+JSON.stringify(state));
    assert.equal(hash.sha256Value(project),before,'SOURCE_APPLICABILITY_PURITY_ORACLE: '+label);
    assert.equal(engine.gate(2,project).complete,stageComplete,'SOURCE_APPLICABILITY_GATE_ORACLE: '+label);
    return state;
  };
  const current=(project,family)=>engine.recordsForCurrentScope(project,family);
  const set=(row,family,key,value)=>{row.fields[key]=value;row[key]=value;engine.refreshRecordHashes(row,family);};
  const blank=structuredClone(base);expect(blank,'UNDETERMINED','blank canonical search');
  // Deliberate retained-label fault: neither live agentData nor acceptedData
  // can become the new application's semantic input.
  for(const container of ['agentData','acceptedData']){const labeled=structuredClone(base);labeled.stages[2][container]??={};labeled.stages[2][container].SOURCE_APPLICABILITY_DETERMINATION='NO_APPLICABLE_EXTERNAL_SOURCE';expect(labeled,'UNDETERMINED','unsupported retained '+container+' label');}
  record('blank-or-label-only',['blank','agentData-label','acceptedData-label'],'Nonmutating calculator and Stage02 gate; isolated label faults do not claim admission.');

  const missing=accept(prepare(structuredClone(base),2,'COMPLETE',()=>({stageData})));
  expect(missing,'UNDETERMINED','accepted author without search contract');
  const two=[boundedSearchProposal(schema),boundedSearchProposal(schema)];two[1].tempKey='second-search';two[1].fields.ADEQUACY_RATIONALE+=' This distinct second contract duplicates the governed search scope and cannot replace the exactly-one-current-contract obligation.';
  expect(authorSearch({search:two}),'UNDETERMINED','two accepted current contracts');
  record('contract-missing-or-multiple',['zero','two'],'Reserved author response, admission, acceptance, calculator and gate.');

  for(const [name,value]of [['omitted',undefined],['null',null],['wrong-type',{}]]){
    const search=boundedSearchProposal(schema);if(value===undefined)delete search.fields.DATE_OR_VERSION_CUTOFF;else search.fields.DATE_OR_VERSION_CUTOFF=value;
    const rejected=prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:[search]}}));
    assert.equal(rejected.validation.valid,false,'SOURCE_APPLICABILITY_COMPONENT_ORACLE: '+name);
    assert(rejected.validation.issues.some(issue=>issue.path==='/records/sourceSearchContracts/0/fields/DATE_OR_VERSION_CUTOFF'),'SOURCE_APPLICABILITY_COMPONENT_REASON_ORACLE: '+name);
    assert.equal(rejected.project.projectData.rawResponses.at(-1).completeRawResponse,rejected.text);
  }
  const acceptedAuthor=authorSearch(),capable=structuredClone(acceptedAuthor);registerFixtureSourceSearchCapability(runtime,capable);
  const complete=reviewSearch(structuredClone(capable));
  const malformed=structuredClone(complete),malformedSearch=current(malformed,'sourceSearchContracts')[0];delete malformedSearch.fields.DATE_OR_VERSION_CUTOFF;delete malformedSearch.DATE_OR_VERSION_CUTOFF;engine.refreshRecordHashes(malformedSearch,'sourceSearchContracts');expect(malformed,'UNDETERMINED','retained required component deleted');
  record('missing-or-invalid-component',['omitted','null','wrong-type','retained-missing'],'Admission and raw retention; separately labeled retained-state calculator/gate fault. Existing nine-field missing-component oracle remains unchanged.');

  const conditional=boundedSearchProposal(schema);conditional.fields.EXCLUSIONS=[];conditional.fields.ACCESS_LIMITATIONS=[];delete conditional.fields.JURISDICTION_OR_SYSTEM_SCOPE;
  conditional.fields.UNRESOLVED_DISCOVERY_RISK='Residual clerical uncertainty about a non-governing label remains; the independently reviewed complete input universe establishes that it cannot change any governing obligation.';
  conditional.fields.ADEQUACY_RATIONALE='The explicitly closed synthetic scope has no jurisdiction or external system. All seven generic source classes were considered, every declared location was inspected, query saturation and authority-chain closure are evidenced, and every candidate has a disposition. No exclusions or inaccessible locations exist. Independent review determines whether residual uncertainty is material.';
  const conditionalComplete=fullyReviewed({search:conditional});expect(conditionalComplete,'NO_APPLICABLE_EXTERNAL_SOURCE','typed empty arrays and conditional jurisdiction');
  record('typed-empty-arrays-with-supported-scope',['omitted-jurisdiction','empty-exclusions','empty-access-limitations'],'Actual author/capability/independent-review acceptance plus calculator/gate.');

  const absentEvidence=structuredClone(complete),absentSearch=current(absentEvidence,'sourceSearchContracts')[0];set(absentSearch,'sourceSearchContracts','EXECUTION_EVIDENCE_IDS',[]);absentSearch.evidenceRefs=[];engine.refreshRecordHashes(absentSearch,'sourceSearchContracts');
  expect(absentEvidence,'UNDETERMINED','missing canonical search execution evidence');
  record('unexecuted-plan-or-evidence-missing',['execution-evidence-removed'],'Isolated loss of canonical execution links after a supported control; calculator/gate fault, not accepted malformed work.');
  expect(capable,'UNDETERMINED','capability does not replace independent review');
  record('capability-alone',['registered-capability-without-review'],'Actual registration followed by calculator/gate.');
  const unsupportedReview=reviewSearch(structuredClone(acceptedAuthor));expect(unsupportedReview,'UNDETERMINED','review without registered capability');
  const unknownRoute=structuredClone(acceptedAuthor);registerFixtureSourceSearchCapability(runtime,unknownRoute,{checks:{route:'UNKNOWN'}});expect(reviewSearch(unknownRoute),'UNDETERMINED','accepted review of UNKNOWN route');
  record('review-alone-no-capability',['missing','UNKNOWN-route'],'Actual accepted independent review cannot waive absent or UNKNOWN registered support.');

  const completeState=expect(complete,'NO_APPLICABLE_EXTERNAL_SOURCE','fully supported empty inventory');
  assert.equal(completeState.sourceIds.length,0);assert(completeState.authorChangeId&&completeState.contractId&&completeState.reviewId&&completeState.evidenceIds.length,'SOURCE_APPLICABILITY_PROVENANCE_ORACLE');
  assert.equal(Object.hasOwn(complete.stages[2].agentData,'SOURCE_APPLICABILITY_DETERMINATION'),false,'SOURCE_APPLICABILITY_OMISSION_ORACLE');
  const noSourceResearch=accept(prepare(structuredClone(complete),3,'COMPLETE',()=>({stageData:{EXCEPTIONS_AND_EDGE_CONDITIONS:'NONE',CONFLICTING_OR_INVALIDATING_MATERIAL:'NONE',RESEARCH_GAPS_AND_BLOCKERS:'NONE',SECOND_CONFLICT_AND_EXCEPTION_PASS_COMPLETED:true,LATEST_PASS_NUMBER:2,NEW_MATERIAL_CATEGORY_FOUND_IN_LATEST_PASS:false}})));
  assert.equal(engine.gate(3,noSourceResearch).complete,true,'SOURCE_APPLICABILITY_STAGE03_EMPTY_ORACLE');
  assert.equal(current(noSourceResearch,'research').length,0,'SOURCE_APPLICABILITY_NO_INVENTED_SOURCE_ORACLE');
  const stage04Prompt=prompts.reserveAndBuildPromptRecord(noSourceResearch,4,{operation:'COMPLETE'}).prompt;assert(stage04Prompt.instructionId,'SOURCE_APPLICABILITY_STAGE04_HANDOFF_ORACLE');
  record('fully-supported-reviewed-empty-inventory',['agent-field-omitted','current-independent-review','Stage03-empty-research','Stage04-prompt'],'Actual acceptance and Stage03/04 continuation; synthetic search claims remain explicitly identified.');

  const source=(tempKey,title)=>recordProposal(schema,'sources',{tempKey,overrides:{TITLE:title,ISSUING_ORGANIZATION_OR_AUTHOR:'Independent synthetic fixture authority',SOURCE_TYPE:'PUBLIC_WEBSITE',PUBLICATION_ORIGIN:'Independent authority fixture publication',URL_REFERENCE:'https://example.invalid/independent-fixture-authority/'+tempKey,AUTHORITY_LEVEL:'Controlling within the synthetic fixture',AUTHORITY_ROLE:'Governing synthetic checklist condition',RELEVANCE:'Explicitly supplies a synthetic governing condition.',APPLICABLE_PORTIONS:'The complete single synthetic condition.',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT_SUPERSEDED',CONTROLLING_STATE:'CONTROLLING'}});
  const withSources=fullyReviewed({sources:[source('authority-a','Independent source A')]}),sourceState=expect(withSources,'APPLICABLE_SOURCES_ESTABLISHED','legitimate reviewed inventory');
  assert.deepEqual([...sourceState.sourceIds].sort(),current(withSources,'sources').map(row=>engine.recordId(row,'sources')).sort());
  const missingResearch=accept(prepare(structuredClone(withSources),3,'COMPLETE',()=>({stageData:{EXCEPTIONS_AND_EDGE_CONDITIONS:'NONE',CONFLICTING_OR_INVALIDATING_MATERIAL:'NONE',RESEARCH_GAPS_AND_BLOCKERS:'NONE',SECOND_CONFLICT_AND_EXCEPTION_PASS_COMPLETED:true,LATEST_PASS_NUMBER:2,NEW_MATERIAL_CATEGORY_FOUND_IN_LATEST_PASS:false}})));
  assert.equal(engine.gate(3,missingResearch).complete,false,'SOURCE_APPLICABILITY_NONEMPTY_RESEARCH_ORACLE');
  assert(engine.gate(3,missingResearch).reasons.some(reason=>reason.includes('Research is missing for source')),'SOURCE_APPLICABILITY_NONEMPTY_RESEARCH_REASON_ORACLE');
  record('fully-supported-reviewed-sources',['one-inspected-source','Stage03-cannot-omit-source-research'],'Actual source authoring, registration, independent review and Stage03 completeness boundary.');

  for(const result of ['REJECTED','PARTIAL','UNKNOWN','DISAGREED'])expect(reviewSearch(structuredClone(capable),result),'UNDETERMINED','accepted review '+result);
  const mixed=reviewContent();mixed.records.semanticReviews.push({...recordProposal(schema,'semanticReviews',{tempKey:'mixed-unknown',overrides:{REVIEW_QUESTION:'Is a second governing condition exhausted?',FINDING:'The condition is unresolved.',REASONING:'An accepted finding cannot erase a distinct UNKNOWN finding.',RESULT:'UNKNOWN'}})});
  expect(accept(prepare(structuredClone(capable),2,'SEARCH_ADEQUACY_REVIEW',()=>mixed)),'UNDETERMINED','mixed current accepted and UNKNOWN findings');
  record('negative-or-unknown-review',['REJECTED','PARTIAL','UNKNOWN','DISAGREED','mixed-ACCEPTED-UNKNOWN'],'Actual independent-review acceptance and current calculator/gate.');

  const conflicting=fullyReviewed({sources:[source('authority-a','Independent source A'),source('authority-b','Independent source B')],conflicts:[recordProposal(schema,'sourceConflicts',{tempKey:'unresolved-authority-conflict',relationships:{SOURCE_A:{tempKey:'authority-a'},SOURCE_B:{tempKey:'authority-b'}},overrides:{CONFLICTING_PROPOSITION:'The two synthetic authorities require mutually exclusive wording.',SOURCE_A_AUTHORITY:'Independent authority A',SOURCE_B_AUTHORITY:'Independent authority B',AUTHORITY_RESOLUTION_RULE:'No applicable precedence has yet been established.',CONTROLLING_SOURCE_OBJECTIVELY_ESTABLISHED:'FALSE',RESOLUTION:'Unresolved; do not pick a favorable authority.',RESOLUTION_STATUS:'UNRESOLVED',AFFECTED_WORK:'The synthetic checklist wording.',EVIDENCE:'Exact conflicting synthetic provisions are retained.'}})]});
  expect(conflicting,'UNDETERMINED','unresolved source conflict despite ACCEPTED review');
  const blocked=accept(prepare(structuredClone(complete),2,'COMPLETE',()=>({responseType:'BLOCKED',evidence:[],unresolved:[{temporaryKey:'source-access-blocker',kind:'MISSING_CAPABILITY',description:'The required source archive is inaccessible.',whyBlocking:'The mandatory search cannot be completed without the archive.',affectedStageFields:[],affectedRecords:[],blocking:true}]})));
  expect(blocked,'UNDETERMINED','accepted explicit blocker');
  const human=accept(prepare(structuredClone(complete),2,'COMPLETE',()=>({responseType:'HUMAN_INPUT_REQUIRED',evidence:[],humanInputRequests:[{temporaryKey:'source-human-scope',question:'Which governing jurisdiction applies?',whyRequired:'The synthetic task does not define a necessary jurisdiction.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:true}]})));
  expect(human,'UNDETERMINED','accepted blocking human clarification');
  record('source-conflict-or-explicit-blocker',['unresolved-conflict','accepted-blocker','blocking-human-input'],'Actual admitted/accepted negative records, calculator and gate; no hand-edited gates.');

  const failed=accept(prepare(structuredClone(complete),2,'COMPLETE',()=>({responseType:'EXECUTION_FAILED',evidence:[],unresolved:[{temporaryKey:'search-tool-failure',kind:'TOOL_FAILURE',description:'Required synthetic source inspection failed.',whyBlocking:'The planned source inspection was not completed.',affectedStageFields:[],affectedRecords:[],blocking:true}]})));
  expect(failed,'UNDETERMINED','accepted execution failure');assert(failed.projectData.executionFailures.some(row=>Number(row.stage)===2&&!row.resolvedBy&&!row.invalidatedBy));
  record('accepted-execution-failure',['TOOL_FAILURE'],'Actual failure response admission/acceptance plus calculator/gate.');

  const mutations=[
    ['search-scope',complete,p=>set(current(p,'sourceSearchContracts')[0],'sourceSearchContracts','PROJECT_SCOPE','A materially different current synthetic scope.')],
    ['source-content',withSources,p=>set(current(p,'sources')[0],'sources','APPLICABLE_PORTIONS','A new governing condition not included in the accepted review.')],
    ['review-scope',complete,p=>{current(p,'semanticReviews')[0].scope.sourceSetVersion='SOURCE-SET-OUTSIDE-REVIEW';}],
    ['review-target',complete,p=>set(current(p,'semanticReviews')[0],'semanticReviews','REVIEWED_RECORD_IDS',[])],
    ['review-hash',complete,p=>{const row=current(p,'semanticReviews')[0];set(row,'semanticReviews','REVIEWED_HASHES',engine.recordValue(row,'REVIEWED_HASHES').map(()=> '0'.repeat(64)));}],
    ['capability-rebound',complete,p=>registerFixtureSourceSearchCapability(runtime,p)],
    ['report-bytes',complete,p=>{const capability=current(p,'externalCapabilities').at(-1),basis=JSON.parse(engine.recordValue(capability,'VERIFICATION_BASIS')),row=p.projectData.evidenceRecords.find(row=>engine.recordId(row,'evidenceRecords')===basis.evidenceId);assert(row,'SOURCE_APPLICABILITY_TAMPER_SETUP_ORACLE');row.fields.APPLICATION_EVIDENCE_CONTENT+=' ';}]
  ];
  for(const [name,sourceProject,mutate]of mutations){const p=structuredClone(sourceProject);mutate(p);expect(p,'UNDETERMINED','stale/tampered '+name);}
  record('source-or-search-mutation',mutations.map(([name])=>name),'Capability renewal is an actual command; other mutations are explicitly isolated currentness faults on a valid retained control.');

  const cap=current(complete,'externalCapabilities').at(-1),env=current(complete,'environmentManifests').find(row=>engine.recordId(row,'environmentManifests')===engine.recordValue(cap,'ENVIRONMENT_MANIFEST_ID')),expiry=Date.parse(engine.recordValue(env,'EXTERNAL_CLAIMS').validUntil);
  for(const time of [expiry,expiry+1]){
    const clock=projectStoreRuntime({storageWorker:false,environment:{Date:class extends Date{constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}}}}),p=clock.copy(complete);
    assert.equal(clock.engine.sourceApplicabilityState(p).determination,'UNDETERMINED','SOURCE_APPLICABILITY_EXPIRY_ORACLE');assert.equal(clock.engine.gate(2,p).complete,false,'SOURCE_APPLICABILITY_EXPIRY_GATE_ORACLE');
    const action=clock.engine.operationalNextAction(p,2);
    assert.equal(action.actionType,'REGISTER_SOURCE_SEARCH_CAPABILITY');
    assert.match(action.heading,/renew.*expired/i);
    assert(action.explanation.includes('report expired at '+engine.recordValue(env,'EXTERNAL_CLAIMS').validUntil),'SOURCE_APPLICABILITY_EXPIRY_GUIDANCE');
    assert.match(action.explanation,/fresh independent review/);
    const changed=clock.copy(p),other=clock.engine.recordsForCurrentScope(changed,'environmentManifests').find(row=>clock.engine.recordId(row,'environmentManifests')===engine.recordId(env,'environmentManifests'));
    clock.engine.recordValue(other,'EXTERNAL_CLAIMS').reportedBy+=' (changed)';
    assert.equal(clock.engine.sourceSearchCapabilityState(changed,clock.engine.recordsForCurrentScope(changed,'sourceSearchContracts')[0]).reportExpiredAt,undefined,'Never attribute an expiry to an unbound report.');
  }
  record('expired-readiness',['at-validUntil','after-validUntil'],'Actual retained capability lease under controlled VM clock; no declaration of real external readiness.');
  const repeated=structuredClone(complete);prompts.reserveAndBuildPromptRecord(repeated,2,{operation:'SEARCH_ADEQUACY_REVIEW'});expect(repeated,'NO_APPLICABLE_EXTERNAL_SOURCE','pending repeat independent review');
  record('pending-repeat-review',['new-reservation-unchanged-inputs'],'Actual new review reservation preserves the prior current accepted determination.');
  assert.equal(engine.recordValue(current(capable,'sourceSearchContracts')[0],'UNRESOLVED_DISCOVERY_RISK'),'NONE');expect(capable,'UNDETERMINED','NONE keyword without review');
  record('risk-keyword-not-proof',['NONE-without-review'],'Shared genuinely registered but unreviewed prefix; no extra prerequisite execution.');
  expect(conditionalComplete,'NO_APPLICABLE_EXTERNAL_SOURCE','nonmaterial residual-risk prose');
  record('nonmaterial-residual-risk-prose',['nonempty-not-NONE-review-accepted'],'Shared genuinely accepted conditional scope control; no keyword vocabulary imposed.');

  const published=prompts.reserveAndBuildPromptRecord(structuredClone(base),2,{operation:'COMPLETE'}).prompt,descriptor=JSON.parse(published.prompt.split('RESPONSE CONTRACT DEFINITIONS\n')[1].split('\n\nEND HASHED INSTRUCTION BODY')[0]);
  assert.equal(Object.hasOwn(descriptor.stageData,'SOURCE_APPLICABILITY_DETERMINATION'),false,'SOURCE_APPLICABILITY_PUBLISHED_OWNER_ORACLE');
  const rejected=prepare(structuredClone(base),2,'COMPLETE',()=>({stageData:{...stageData,SOURCE_APPLICABILITY_DETERMINATION:'NO_APPLICABLE_EXTERNAL_SOURCE'},records:{sourceSearchContracts:[boundedSearchProposal(schema)]}}));
  assert.equal(rejected.validation.valid,false,'SOURCE_APPLICABILITY_AGENT_WRITE_ORACLE');
  assert(rejected.validation.issues.some(issue=>issue.code==='FIELD_OWNERSHIP_VIOLATION'&&issue.path==='/stageData/SOURCE_APPLICABILITY_DETERMINATION'),'SOURCE_APPLICABILITY_AGENT_WRITE_REASON_ORACLE');
  assert.equal(rejected.project.projectData.rawResponses.at(-1).completeRawResponse,rejected.text);assert.equal(engine.acceptedChanges(rejected.project,2).length,0);assert.equal(current(rejected.project,'sourceSearchContracts').length,0);
  record('new-agent-summary-write',['descriptor-omission','exact-ownership-rejection','raw-preserved','canonical-unchanged'],'Final exported descriptor and actual response admission; valid omission already accepted above.');

  const fixtureBytes=fs.readFileSync(new URL('./verification/source-applicability-legacy4-20261011.json.gz',import.meta.url));
  assert.equal(createHash('sha256').update(fixtureBytes).digest('hex'),'92b30d3d0b2a6954f1dd7b5dc28fe9f68b15f739cbcc454ae91feb704a888261','SOURCE_APPLICABILITY_LEGACY_GZIP_ORACLE');
  const decoded=gunzipSync(fixtureBytes);assert.equal(createHash('sha256').update(decoded).digest('hex'),'f2b6904821ca57b3b3faa5d1e33dc0a9218bfec8b296f40b8a1a79ac2f264ef0','SOURCE_APPLICABILITY_LEGACY_CONTENT_ORACLE');
  const fixture=JSON.parse(decoded);assert.equal(fixture.schema,'source-applicability-legacy4-fixture/1');assert.equal(fixture.synthetic,true);
  const decode=value=>{if(value?.$fixtureBlob)return new Blob([Buffer.from(value.$fixtureBlob.base64,'base64')],{type:value.$fixtureBlob.type});if(Array.isArray(value))return value.map(decode);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,decode(v)]));return value;};
  const legacyTime=Date.parse(fixture.capturedAt),legacyResults=[];
  for(const [name,expected,caseId]of [['unsupported','UNDETERMINED','legacy-historical-label'],['supported','NO_APPLICABLE_EXTERNAL_SOURCE','legacy-supported-canonical-search']]){
    const old=fixture.carriers[name],r=projectStoreRuntime({storageWorker:false,environment:{Date:class extends Date{constructor(...args){super(...(args.length?args:[legacyTime]));}static now(){return legacyTime;}}}});
    for(const [store,rows]of decode(old.rows))r.rows.set(store,new Map(rows.map(([key,value])=>[key,r.copy(value)])));
    const original=r.copy(r.rows.get('projects').get(old.jobId).project),priorHistory=new Map(r.rows.get('meta'));
    assert.equal(original.projectData.applicationProjection.receipt.derivationId,'closed-loop-derivation/project-current-projection/4');
    const p=await r.store.readProject(old.jobId);
    assert.equal(p.projectData.applicationProjection.receipt.derivationId,currentProjectionId,'SOURCE_APPLICABILITY_NAMED_ACTIVATION_ORACLE');
    assert.equal(p.revision,old.revision+1);assert.equal(r.engine.sourceApplicabilityState(p).determination,expected);assert.equal(r.engine.gate(2,p).complete,name==='supported');
    for(const row of old.raw)assert.equal(p.projectData.rawResponses.find(saved=>saved.rawResponseId===row.id)?.completeRawResponse,row.text,'SOURCE_APPLICABILITY_LEGACY_RAW_ORACLE');
    for(const family of ['sourceSearchContracts','sources','evidenceRecords','semanticReviews'])assert.deepEqual(p.projectData[family],original.projectData[family],'SOURCE_APPLICABILITY_LEGACY_CANONICAL_PRESERVATION_ORACLE: '+family);
    for(const [key,value]of priorHistory)if(key.includes(':snapshot:')||key.includes(':bytes:'))assert.deepEqual(r.rows.get('meta').get(key),value,'SOURCE_APPLICABILITY_LEGACY_HISTORY_ORACLE: '+key);
    const event=p.projectData.history.find(row=>row.type==='APPLICATION_PROJECTION_DERIVATION_ACTIVATED'&&row.previousDerivationId==='closed-loop-derivation/project-current-projection/4');assert(event,'SOURCE_APPLICABILITY_LEGACY_EVENT_ORACLE');assert.equal(event.sourceProjectSha256,old.projectSha256);assert.equal(event.historicalProvenanceClaimed,false);
    const again=await r.store.readProject(old.jobId);assert.equal(again.projectSha256,p.projectSha256,'SOURCE_APPLICABILITY_LEGACY_IDEMPOTENCY_ORACLE');
    const archived=p.projectData.migrationArchives.find(row=>row.kind==='LEGACY_SOURCE_APPLICABILITY_AGENT_SUMMARY'&&row.sourceProjectSha256===old.projectSha256);
    assert(archived&&archived.operational===false,'SOURCE_APPLICABILITY_AUDIT_ARCHIVE_ORACLE');
    for(const carrier of ['agentData','acceptedData']){assert.equal(Object.hasOwn(p.stages[2][carrier],'SOURCE_APPLICABILITY_DETERMINATION'),false,'SOURCE_APPLICABILITY_LIVE_LABEL_REMOVAL_ORACLE');if(Object.hasOwn(original.stages[2][carrier],'SOURCE_APPLICABILITY_DETERMINATION'))assert(archived.values.some(row=>row.sourcePointer==='/stages/2/'+carrier+'/SOURCE_APPLICABILITY_DETERMINATION'&&row.value===original.stages[2][carrier].SOURCE_APPLICABILITY_DETERMINATION),'SOURCE_APPLICABILITY_ARCHIVED_VALUE_ORACLE');}
    const oldCheckpoint=priorHistory.get('recovery:'+old.jobId).value.activeId,restored=(await r.store.restoreCheckpoint(old.jobId,oldCheckpoint,{expectedProjectRevision:p.revision})).project;
    assert.equal(restored.projectData.applicationProjection.receipt.derivationId,currentProjectionId,'SOURCE_APPLICABILITY_LEGACY_RESTORE_ORACLE');assert.equal(r.engine.sourceApplicabilityState(restored).determination,expected);assert.equal(r.engine.gate(2,restored).complete,name==='supported');
    for(const raw of old.raw)assert.equal(restored.projectData.rawResponses.find(saved=>saved.rawResponseId===raw.id)?.completeRawResponse,raw.text,'SOURCE_APPLICABILITY_RESTORE_RAW_ORACLE');
    const backup=await r.store.exportPackage(old.jobId),destination=projectStoreRuntime({storageWorker:false,environment:{Date:class extends Date{constructor(...args){super(...(args.length?args:[legacyTime]));}static now(){return legacyTime;}}}}),imported=await destination.store.importPackage(backup);
    assert.equal(imported.projectData.applicationProjection.receipt.derivationId,currentProjectionId,'SOURCE_APPLICABILITY_BACKUP_IMPORT_ORACLE');assert.equal(destination.engine.sourceApplicabilityState(imported).determination,expected);assert.equal(destination.engine.gate(2,imported).complete,name==='supported');
    for(const raw of old.raw)assert.equal(imported.projectData.rawResponses.find(saved=>saved.rawResponseId===raw.id)?.completeRawResponse,raw.text,'SOURCE_APPLICABILITY_IMPORT_RAW_ORACLE');
    assert.equal((await destination.store.readProject(old.jobId)).projectSha256,imported.projectSha256,'SOURCE_APPLICABILITY_IMPORT_COLD_READ_ORACLE');
    legacyResults.push({name,previousDerivationId:'closed-loop-derivation/project-current-projection/4',currentDerivationId:p.projectData.applicationProjection.receipt.derivationId,sourceProjectSha256:old.projectSha256,determination:expected,originalRawCount:old.raw.length,auditArchivePreserved:true,originalCheckpointRestored:true,backupImported:true});
    record(caseId,[name,'named-/4-to-/7','original-raw-and-canonical-retained','audit-only-archive','idempotent-cold-read','original-checkpoint-restore','backup-export-import'],'Actual saved /4 store carrier produced through original author/capability/review owners, then named current cold-read activation under an explicit retained fixture clock; Map adapter only.');
  }
  assert.deepEqual(results.map(row=>row.caseId),['blank-or-label-only','contract-missing-or-multiple','missing-or-invalid-component','typed-empty-arrays-with-supported-scope','unexecuted-plan-or-evidence-missing','capability-alone','review-alone-no-capability','fully-supported-reviewed-empty-inventory','fully-supported-reviewed-sources','negative-or-unknown-review','source-conflict-or-explicit-blocker','accepted-execution-failure','source-or-search-mutation','expired-readiness','pending-repeat-review','risk-keyword-not-proof','nonmaterial-residual-risk-prose','new-agent-summary-write','legacy-historical-label','legacy-supported-canonical-search']);
  return {sourceApplicabilityCalculation:'PASS',syntheticExternalClaims:true,cases:results,legacy:{fixtureSha256:'f2b6904821ca57b3b3faa5d1e33dc0a9218bfec8b296f40b8a1a79ac2f264ef0',fixtureClock:fixture.capturedAt,sourceSha256:fixture.sourceSha256,results:legacyResults},boundary:'Current production reservation/admission/acceptance, capability command, independent-review and Stage02/03/04 consumers; explicitly scoped retained-state faults and original /4→/7 Map-store activation. No real agent, external-system or native browser claim.'};
}

// A Stage 02 conflict is a statement about the source set it was recorded
// against. Actual author, independent review and reconciliation responses
// through the production prepare/commit path; synthetic external claims. The
// stored-state control derives the unchanged canonical records with the former
// current-conflict decisions restored in a separate runtime.
async function verifySourceConflictClosure(){
  const base=stage01AcceptanceFixture(runtime,'JOB-SOURCE-CONFLICT-CLOSURE'),cases=[];
  const stageData={AUTHORITY_HIERARCHY:'The complete controlled hermetic fixture and its declared independent synthetic authorities.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'All declared source classes, supplied references, locations and final query rounds were inspected.'};
  const source=(tempKey,title)=>recordProposal(schema,'sources',{tempKey,overrides:{TITLE:title,ISSUING_ORGANIZATION_OR_AUTHOR:'Independent synthetic fixture authority',SOURCE_TYPE:'PUBLIC_WEBSITE',PUBLICATION_ORIGIN:'Independent authority fixture publication',URL_REFERENCE:'https://example.invalid/independent-fixture-authority/'+tempKey,AUTHORITY_LEVEL:'Controlling within the synthetic fixture',AUTHORITY_ROLE:'Governing synthetic checklist condition',RELEVANCE:'Explicitly supplies a synthetic governing condition.',APPLICABLE_PORTIONS:'The complete single synthetic condition.',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT_SUPERSEDED',CONTROLLING_STATE:'CONTROLLING'}});
  const pair=()=>[source('authority-a','Independent source A'),source('authority-b','Independent source B')];
  const conflict=(status,relationships={SOURCE_A:{tempKey:'authority-a'},SOURCE_B:{tempKey:'authority-b'}},{proposition='The two synthetic authorities require mutually exclusive wording.',tempKey='authority-conflict',authorities=['Independent authority A','Independent authority B']}={})=>recordProposal(schema,'sourceConflicts',{tempKey,relationships,overrides:{CONFLICTING_PROPOSITION:proposition,SOURCE_A_AUTHORITY:authorities[0],SOURCE_B_AUTHORITY:authorities[1],AUTHORITY_RESOLUTION_RULE:status==='RESOLVED'?'Authority A is the later controlling revision by its own retained supersession clause.':'No applicable precedence has yet been established.',CONTROLLING_SOURCE_OBJECTIVELY_ESTABLISHED:status==='RESOLVED'?'TRUE':'FALSE',RESOLUTION:status==='RESOLVED'?'Authority A controls; the retained supersession clause is the evidence.':'Unresolved; do not pick a favorable authority.',RESOLUTION_STATUS:status,AFFECTED_WORK:'The synthetic checklist wording.',EVIDENCE:'Exact conflicting synthetic provisions are retained.'}});
  const author=(project,operation,records)=>accept(prepare(project,2,operation,()=>({stageData,records:{sourceSearchContracts:[boundedSearchProposal(schema)],...records}})));
  const review=(project,result)=>{registerFixtureSourceSearchCapability(runtime,project);return accept(prepare(project,2,'SEARCH_ADEQUACY_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'conflict-adequacy',overrides:{REVIEW_QUESTION:'Does the exact current source inventory and conflict set establish adequate governing sources?',FINDING:result==='ACCEPTED'?'The current inventory and conflict dispositions are adequate.':'The disagreement between the two authorities is real and unresolved.',REASONING:'Independent synthetic comparison of the declared scope, executed search, current sources and current conflict records; this is not a live external-system claim.',RESULT:result}})]}})));};
  const ids=(project,family)=>engine.recordsForCurrentScope(project,family).filter(row=>Number(row.stage)===2).map(row=>engine.recordId(row,family));
  const conflictReason='A current external-source conflict remains unresolved.';
  const observe=project=>{const gate=engine.gate(2,project),derived=engine.deriveStageData(project,2);return {gate,unresolved:derived.UNRESOLVED_CONTROLLING_CONFLICTS};};
  const latestConflict=project=>engine.recordId(engine.recordsForCurrentScope(project,'sourceConflicts').at(-1),'sourceConflicts');
  // An accepted author response records a real UNRESOLVED disagreement; the
  // independent review rejects it and routes to the existing correction.
  const authored=author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED')]});
  const originalConflict=latestConflict(authored);
  const rejected=review(authored,'REJECTED');
  assert.equal(rejected.job.NEXT_REQUIRED_ACTION.operation,'RECONCILE_SOURCE_SEARCH','SOURCE_CONFLICT_SETUP_ORACLE: the rejected review must route to reconciliation.');
  assert.deepEqual(observe(rejected).unresolved,[originalConflict],'SOURCE_CONFLICT_SETUP_ORACLE: the authored UNRESOLVED conflict must control before correction.');
  const sources=ids(rejected,'sources');
  const closes=(label,project)=>{
    const before=hash.sha256Value(project),state=observe(project);
    assert.equal(hash.sha256Value(project),before,'SOURCE_CONFLICT_PURITY_ORACLE: '+label);
    assert.equal(state.gate.complete,true,'SOURCE_CONFLICT_CLOSURE_GATE_ORACLE: '+label+' '+JSON.stringify(state.gate.reasons));
    assert.deepEqual(state.unresolved,[],'SOURCE_CONFLICT_CLOSURE_DERIVED_ORACLE: '+label);
    assert.equal(project.stages[2].gate.complete,true,'SOURCE_CONFLICT_CLOSURE_GATE_ORACLE: stored '+label);
  };
  // The correction restates the same disagreement as resolved with evidence,
  // with and without restating the unchanged source set.
  const restatedReconciled=author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{sources:pair(),sourceConflicts:[conflict('RESOLVED')]}),restated=latestConflict(restatedReconciled);
  // A reconciliation that changed the conflict set is never reviewed by the
  // earlier independent result.
  const pending=observe(restatedReconciled);
  assert.equal(pending.gate.complete,false,'SOURCE_CONFLICT_REVIEW_STALE_ORACLE: reconciliation approved itself.');
  assert(pending.gate.reasons.includes('Stage 02 requires current independent SEARCH_ADEQUACY_REVIEW after its authored decisions.'),'SOURCE_CONFLICT_REVIEW_STALE_ORACLE: '+JSON.stringify(pending.gate.reasons));
  assert.equal(engine.sourceSearchAdequacyState(restatedReconciled).complete,false,'SOURCE_CONFLICT_REVIEW_STALE_ORACLE: adequacy reused the rejected review.');
  const restatedProject=review(restatedReconciled,'ACCEPTED');
  assert([].concat(engine.recordValue(engine.recordsForCurrentScope(restatedProject,'semanticReviews').at(-1),'REVIEWED_RECORD_IDS')||[]).includes(restated),'SOURCE_CONFLICT_REVIEW_TARGET_ORACLE: the independent review must bind the restated conflict.');
  closes('resolved by restatement',restatedProject);
  const conflictOnly=review(author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{sourceConflicts:[conflict('RESOLVED',{SOURCE_A:{recordId:sources[0]},SOURCE_B:{recordId:sources[1]}})]}),'ACCEPTED');
  assert.deepEqual(ids(conflictOnly,'sources'),sources,'SOURCE_CONFLICT_SETUP_ORACLE: a conflict-only correction keeps the source set.');
  closes('resolved by conflict-only restatement',conflictOnly);
  cases.push({caseId:'resolved-by-restatement',variants:['sources-restated','conflict-only'],result:'PASS'});
  // Leaving a real conflict out never closes it: not after the sources were
  // replaced, not after the same pair was restated, not after a second author
  // response; and restating one conflict cannot retire another.
  const blocksOn=(label,project,open,oracle='SOURCE_CONFLICT_OMISSION_ORACLE')=>{
    const state=observe(project);
    assert.equal(state.gate.complete,false,oracle+': '+label);
    assert(state.gate.reasons.includes(conflictReason),oracle+': '+label+' '+JSON.stringify(state.gate.reasons));
    assert.deepEqual(state.unresolved,open,oracle+': derived '+label);
  };
  const replaced=review(author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{sources:[source('authority-a','Independent source A only')]}),'ACCEPTED');
  blocksOn('source set replaced without restating the conflict',replaced,[originalConflict]);
  const sameSources=review(author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{sources:[source('authority-a','Independent source A'),source('authority-b','Independent source B corrected title')]}),'ACCEPTED');
  blocksOn('sources restated without the conflict',sameSources,[originalConflict]);
  const twice=review(author(author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED')]}),'COMPLETE',{sources:pair()}),'ACCEPTED');
  blocksOn('second author response omits the conflict',twice,engine.recordsForCurrentScope(twice,'sourceConflicts').map(row=>engine.recordId(row,'sourceConflicts')));
  const two=author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED',undefined,{proposition:'Real conflict one: the authorities set different limits.',tempKey:'conflict-one'}),conflict('UNRESOLVED',undefined,{proposition:'Second conflict: the authorities use different units.',tempKey:'conflict-two'})]});
  const [firstReal]=engine.recordsForCurrentScope(two,'sourceConflicts').map(row=>engine.recordId(row,'sourceConflicts')),twoSources=ids(two,'sources');
  const partial=review(author(review(two,'REJECTED'),'RECONCILE_SOURCE_SEARCH',{sourceConflicts:[conflict('RESOLVED',{SOURCE_A:{recordId:twoSources[0]},SOURCE_B:{recordId:twoSources[1]}},{proposition:'Second conflict: the authorities use different units.',tempKey:'conflict-two'})]}),'ACCEPTED');
  blocksOn('only the second of two conflicts restated',partial,[firstReal]);
  cases.push({caseId:'omitted-conflict-keeps-blocking',variants:['sources-replaced','same-sources-restated','second-COMPLETE','other-conflict-restated'],result:'PASS'});
  // A restatement retires only the conflict with the same proposition between
  // the same two authorities; one response cannot retire its own twin.
  const shared='The sources disagree.',cd={SOURCE_A:{tempKey:'authority-c'},SOURCE_B:{tempKey:'authority-d'}};
  const collided=author(structuredClone(base),'COMPLETE',{sources:[...pair(),source('authority-c','Independent source C'),source('authority-d','Independent source D')],sourceConflicts:[conflict('UNRESOLVED',undefined,{proposition:shared,tempKey:'shared-ab'}),conflict('UNRESOLVED',cd,{proposition:shared,tempKey:'shared-cd',authorities:['Independent authority C','Independent authority D']})]});
  const collidedIds=engine.recordsForCurrentScope(collided,'sourceConflicts').map(row=>engine.recordId(row,'sourceConflicts')),collidedSources=ids(collided,'sources');
  const collision=review(author(review(collided,'REJECTED'),'RECONCILE_SOURCE_SEARCH',{sourceConflicts:[conflict('RESOLVED',{SOURCE_A:{recordId:collidedSources[0]},SOURCE_B:{recordId:collidedSources[1]}},{proposition:'the sources  disagree.',tempKey:'shared-ab'})]}),'ACCEPTED');
  blocksOn('same proposition between other authorities',collision,[collidedIds[1]],'SOURCE_CONFLICT_COLLISION_ORACLE');
  const twins=review(author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED',undefined,{tempKey:'twin-open'}),conflict('RESOLVED',undefined,{tempKey:'twin-closed'})]}),'ACCEPTED');
  blocksOn('same key twice in one response',twins,[engine.recordsForCurrentScope(twins,'sourceConflicts')[0]].map(row=>engine.recordId(row,'sourceConflicts')),'SOURCE_CONFLICT_COLLISION_ORACLE');
  cases.push({caseId:'restatement-keyed-by-authority-pair',variants:['same-proposition-other-authorities','same-response-twins'],result:'PASS'});
  // Text that differs only invisibly (NFD form, zero-width space, no-break
  // space, soft hyphen) names the same conflict.
  const accented='Les autorités divergent sur la durée.',accentedAuthorities=['Autorité A','Autorité B'];
  const accentedRejected=review(author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED',undefined,{proposition:accented,authorities:accentedAuthorities})]}),'REJECTED');
  const variant=accented.normalize('NFD').replace('divergent','diver​gent').replace('sur la','sur la'),variantAuthorities=accentedAuthorities.map(name=>name.normalize('NFD').replace('Auto','Auto\u00ad')).reverse();
  assert.notEqual(variant,accented,'SOURCE_CONFLICT_SETUP_ORACLE: the Unicode restatement must differ in bytes.');
  closes('restated with invisibly different text',review(author(accentedRejected,'RECONCILE_SOURCE_SEARCH',{sources:pair(),sourceConflicts:[conflict('RESOLVED',undefined,{proposition:variant,authorities:variantAuthorities})]}),'ACCEPTED'));
  cases.push({caseId:'restatement-normalized-text',variants:['NFD','zero-width-space','no-break-space','soft-hyphen','authority-order'],result:'PASS'});
  // Compatibility forms carry meaning: a superscript power is not a digit.
  const powered=author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED',undefined,{proposition:'The limit is 10\u00b2 mg.',tempKey:'power'}),conflict('UNRESOLVED',undefined,{proposition:'The limit is 102 mg.',tempKey:'digits'})]});
  const poweredIds=engine.recordsForCurrentScope(powered,'sourceConflicts').map(row=>engine.recordId(row,'sourceConflicts'));
  const poweredResolved=review(author(review(powered,'REJECTED'),'RECONCILE_SOURCE_SEARCH',{sources:pair(),sourceConflicts:[conflict('RESOLVED',undefined,{proposition:'The limit is 102 mg.',tempKey:'digits'})]}),'ACCEPTED');
  blocksOn('superscript power and digits are different conflicts',poweredResolved,[poweredIds[0]],'SOURCE_CONFLICT_COLLISION_ORACLE');
  cases.push({caseId:'compatibility-forms-stay-distinct',variants:['superscript-two-versus-digit-two'],result:'PASS'});
  // After the sources were replaced, the agent closes the conflict by
  // recording it again with the same proposition (case and spacing ignored).
  const replacedRestated=review(author(structuredClone(replaced),'RECONCILE_SOURCE_SEARCH',{sourceConflicts:[conflict('RESOLVED',{},{proposition:'  the two synthetic AUTHORITIES require   mutually exclusive wording. '})]}),'ACCEPTED');
  closes('restated after the sources were replaced',replacedRestated);
  cases.push({caseId:'restated-after-source-set-replaced',result:'PASS'});
  // The latest accepted statement still reports the disagreement, either by
  // restating it or by correcting only the search over the same sources.
  const still=review(author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED')]}),'ACCEPTED'),restatedOpen=latestConflict(still);
  const unchanged=review(author(structuredClone(rejected),'RECONCILE_SOURCE_SEARCH',{}),'ACCEPTED');
  for(const [label,project,open] of [['restated UNRESOLVED',still,restatedOpen],['search-only correction',unchanged,originalConflict]]){
    const state=observe(project);
    assert.equal(state.gate.complete,false,'SOURCE_CONFLICT_STILL_UNRESOLVED_ORACLE: '+label);
    assert(state.gate.reasons.includes(conflictReason),'SOURCE_CONFLICT_STILL_UNRESOLVED_ORACLE: '+label+' '+JSON.stringify(state.gate.reasons));
    assert.deepEqual(state.unresolved,[open],'SOURCE_CONFLICT_STILL_UNRESOLVED_ORACLE: derived '+label);
  }
  cases.push({caseId:'latest-statement-unresolved-blocks',variants:['restated-UNRESOLVED','search-only-correction'],result:'PASS'});
  // A project saved by the former derivation is stuck with these exact
  // canonical records; the current derivation reopens it complete without
  // another response, review or operator action.
  const former=createVerifierRuntime({dispatchEvent:()=>true,Event:globalThis.Event});
  for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js']){let text=fs.readFileSync(file,'utf8');if(file==='workflow-engine.js')for(const [before,after] of ['source-conflict-gate-current','source-conflict-derived-current'].map(name=>sourceConflictFaults[name])){assert.ok(text.includes(before),'SOURCE_CONFLICT_STORED_STATE_ORACLE: former decision anchor');text=text.replace(before,after);}createVerifierRuntime.loadScript(former,text,{filename:'former-source-conflict:'+file});}
  for(const [label,project] of [['resolved by restatement',restatedProject],['restated after the sources were replaced',replacedRestated]]){
    const stored=JSON.parse(createVerifierRuntime.loadScript(former,'(()=>{const p=JSON.parse('+JSON.stringify(JSON.stringify(project))+');closedLoopWorkflowEngine.recalculate(p);return JSON.stringify(p);})()',{filename:'former-source-conflict:stored'}));
    assert.equal(stored.stages[2].gate.complete,false,'SOURCE_CONFLICT_STORED_STATE_ORACLE: former derivation must reproduce the stuck state: '+label);
    assert(stored.stages[2].gate.reasons.includes(conflictReason)&&stored.stages[2].derivedData.UNRESOLVED_CONTROLLING_CONFLICTS.includes(originalConflict),'SOURCE_CONFLICT_STORED_STATE_ORACLE: former stuck reason '+label);
    const canonical=p=>hash.sha256Value(['sources','sourceConflicts','sourceSearchContracts','semanticReviews','acceptedChanges','rawResponses'].map(family=>p.projectData[family]));
    const records=canonical(stored);engine.recalculate(stored);
    assert.equal(canonical(stored),records,'SOURCE_CONFLICT_STORED_STATE_ORACLE: derivation changed canonical records '+label);
    assert.equal(engine.sourceSearchAdequacyState(stored).complete,true,'SOURCE_CONFLICT_STORED_STATE_ORACLE: the saved independent review must remain current '+label);
    assert.equal(stored.stages[2].gate.complete,true,'SOURCE_CONFLICT_STORED_STATE_ORACLE: '+label+' '+JSON.stringify(stored.stages[2].gate.reasons));
    assert.deepEqual(stored.stages[2].derivedData.UNRESOLVED_CONTROLLING_CONFLICTS,[],'SOURCE_CONFLICT_STORED_STATE_ORACLE: derived '+label);
  }
  {const recalculated=structuredClone(replaced);engine.recalculate(recalculated);blocksOn('stored state without a restatement',recalculated,[originalConflict]);}
  cases.push({caseId:'stored-stuck-state-derives-unstuck',variants:['resolved-by-restatement','restated-after-source-set-replaced','unrestated-stays-blocked'],result:'PASS'});
  // An accepted review of a set that still contains the UNRESOLVED conflict
  // cannot approve the author's later corrected set.
  const accepted=review(author(structuredClone(base),'COMPLETE',{sources:pair(),sourceConflicts:[conflict('UNRESOLVED')]}),'ACCEPTED');
  assert.equal(observe(accepted).gate.complete,false,'SOURCE_CONFLICT_STILL_UNRESOLVED_ORACLE: accepted review waived the conflict.');
  const reauthored=author(accepted,'COMPLETE',{sources:pair(),sourceConflicts:[conflict('RESOLVED')]});registerFixtureSourceSearchCapability(runtime,reauthored);
  assert.equal(engine.sourceSearchAdequacyState(reauthored).complete,false,'SOURCE_CONFLICT_REVIEW_STALE_ORACLE: the earlier accepted review approved the changed set.');
  assert.equal(engine.gate(2,reauthored).complete,false,'SOURCE_CONFLICT_REVIEW_STALE_ORACLE: changed set completed without review.');
  assert.equal(engine.operationalNextAction(reauthored,2).operation,'SEARCH_ADEQUACY_REVIEW','SOURCE_CONFLICT_REVIEW_STALE_ORACLE: the changed set must route to independent review.');
  closes('re-authored after review',review(reauthored,'ACCEPTED'));
  cases.push({caseId:'review-stale-after-changed-set',result:'PASS'});
  return {sourceConflictClosure:'PASS',syntheticExternalClaims:true,cases};
}
if(process.argv.includes('--source-conflict-closure-only')){console.log(JSON.stringify({semanticReviewAcceptance:'PASS',sourceConflictClosure:await verifySourceConflictClosure()}));process.exit(0);}
if(process.argv.includes('--source-applicability-only')){const sourceApplicabilityCalculation=await verifySourceApplicabilityCalculation();console.log(JSON.stringify({semanticReviewAcceptance:'PASS',sourceApplicabilityCalculation}));process.exit(0);}
let author=stage04AcceptanceFixture(runtime,'JOB-SEMANTIC-REVIEW-ACCEPTANCE');
// Specification9.6/37Stage04: the independent reviewer must receive the
// authored decision or truth conditions it is reviewing, not only their IDs.
// Expected member families and semantic keys come from that reviewed subject.
// Values come from the actual accepted author result, independently of prompt
// selection. Parse the final transported envelopes, including context files.
const stage04ReviewSubjectObservations=[];
function stage04ReviewSubjectOracle(project,prompt){
 const operation=prompt.operation,required=operation==='DISPOSITION_CHALLENGE'?['requirements']:['ATOMICITY_CHALLENGE','RECONCILE_REQUIREMENTS'].includes(operation)?['requirements','propositions']:[];
 if(!required.length)return;
 const fields={requirements:['OBLIGATION','MANDATORY_OPTIONAL_STATUS','APPLICABILITY','USER_INPUT_RELATIONSHIP','OBSERVABLE_SATISFACTION_CONDITION','INTENDED_VERIFICATION_METHOD','EXPECTED_EVIDENCE','FAILURE_CONDITION'],propositions:['PROPOSITION_TEXT','REQUIREMENT_ID','SUBJECT_AND_SCOPE_DESCRIPTION','SATISFACTION_MEANING','FAILURE_MEANING']},members=[];
 for(const match of prompt.prompt.matchAll(/BEGIN_UNTRUSTED_DATA_BLOCK\n([^\n]+)\nEND_UNTRUSTED_DATA_BLOCK/g))members.push(JSON.parse(match[1]));
 const files=prompts.materializePromptContextFiles(prompt,project);
 for(const file of files){assert.equal(createHash('sha256').update(file.text,'utf8').digest('hex'),file.sha256,'STAGE04_REVIEW_SUBJECT_ORACLE: materialized context differs from its manifest digest.');members.push(...JSON.parse(file.text).members);}
 const observed={operation,contextFiles:files.length,subjects:{}};
 for(const family of required){
  const expected=project.projectData[family].filter(row=>Number(row.stage)===4&&row.active!==false&&!row.invalidatedBy&&row.scope?.inputVersion===project.job.CURRENT_INPUT_VERSION&&row.scope?.requirementsVersion===project.job.CURRENT_REQUIREMENTS_VERSION);
  assert(expected.length>0,'STAGE04_REVIEW_SUBJECT_ORACLE: otherwise valid authored '+family+' targets must exist.');
  const found=members.filter(member=>member.sourceIdentity==='collection.'+family);
  assert.equal(found.length,1,'STAGE04_REVIEW_SUBJECT_ORACLE: '+operation+' must publish current authored '+family+' semantic content.');
  const rows=JSON.parse(found[0].value).records;
  const expectedIds=Array.from(expected,row=>row.id).sort(),actualIds=rows.map(row=>row.id).sort();
  assert.deepEqual(actualIds,expectedIds,'STAGE04_REVIEW_SUBJECT_ORACLE: current authored '+family+' target selection differs.');
  for(const row of expected){const actual=rows.find(item=>item.id===row.id);for(const key of fields[family])assert.deepEqual(actual.fields[key],row.fields[key],'STAGE04_REVIEW_SUBJECT_ORACLE: '+operation+' omitted or changed authored '+family+'.'+key);}
  observed.subjects[family]=actualIds;
 }
 if(['DISPOSITION_CHALLENGE','ATOMICITY_CHALLENGE'].includes(operation)){
  assert.equal(prompt.contextManifest.semanticReviewBinding.bindingStatus,'BOUND','STAGE04_REVIEW_SUBJECT_ORACLE: current review must bind the distinct author and reviewer.');
  assert.notEqual(prompt.contextManifest.semanticReviewBinding.authorContextId,prompt.contextManifest.semanticReviewBinding.reviewerContextId,'STAGE04_REVIEW_SUBJECT_ORACLE: author cannot approve its own work.');
 }
 stage04ReviewSubjectObservations.push(observed);
}

function prepare(project,stage,operation,content){
  const prompt=prompts.reserveAndBuildPromptRecord(project,stage,{operation}).prompt;
  if(stage===4)stage04ReviewSubjectOracle(project,prompt);
  const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:project.job.JOB_ID,stage,operation,promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,scope:prompt.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],humanAuthorityCandidates:[],stageData:{},records:{},evidence:[evidence('review-evidence')],unresolved:[],warnings:[],attachments:[],...content(prompt)};
  const text=JSON.stringify(envelope),transport={authority:'NONAUTHORITATIVE_TEXT_FALLBACK',materializedAsResponseFile:true,packageId:prompt.packageId,operationReservationId:prompt.operationReservationId,challengeNonce:prompt.challengeNonce,promptIdentity:envelope.promptIdentity};
  const prepared=ingestion.prepare(project,{stage,promptRecord:prompt,text,transport});if(prepared.validation.valid)assert.equal(engine.operationalNextAction(prepared.project,stage).actionType,'REVIEW_PROPOSAL',`Stage ${stage} replaced a pending proposal with another instruction.`);return {...prepared,text};
}
function accept(prepared){assert.equal(prepared.validation.valid,true,JSON.stringify(prepared.validation.issues));const impact=ingestion.acceptanceImpact(prepared.project,prepared.proposal.proposalId);if(impact.requiresConfirmation)assert.throws(()=>ingestion.commit(prepared.project,prepared.proposal.proposalId),error=>error.code==='REPLACEMENT_CONFIRMATION_REQUIRED');return ingestion.commit(prepared.project,prepared.proposal.proposalId,{replacementConfirmation:impact}).project;}
// Specification9.6: an explicit INAPPLICABLE disposition always requires
// a separate challenge; the author cannot approve that reduction itself.
for(const dispositionSource of ['evidence','requirement']){
const dispositionProject=stage04AcceptanceFixture(runtime,'JOB-INAPPLICABLE-CHALLENGE-'+dispositionSource);
const inapplicablePrepared=prepare(dispositionProject,4,'COMPLETE',prompt=>{
 const envelope=stage04AcceptanceEnvelope(runtime,dispositionProject,prompt),item=envelope.evidence.find(row=>row.kind==='OBLIGATION_DISPOSITION');
 assert.ok(item,'INAPPLICABLE_SETUP_ORACLE: an independently identifiable disposition is required.');
 if(dispositionSource==='requirement')envelope.records.requirements[0].fields.APPLICABILITY='INAPPLICABLE';
 else{const content=JSON.parse(item.content);content.disposition='inapplicable';content.reason='The compiler proposes that this supplied context is outside the current requirement scope.';item.content=JSON.stringify(content);}
 return envelope;
});
const inapplicableAccepted=accept(inapplicablePrepared);
assert.equal(engine.gate(4,inapplicableAccepted).complete,false,'INAPPLICABLE_CHALLENGE_ORACLE: the compiler approved its own inapplicable disposition.');
assert.equal(engine.operationalNextAction(inapplicableAccepted,4).operation,'DISPOSITION_CHALLENGE','INAPPLICABLE_CONTINUATION_ORACLE');
const dispositionReviewed=accept(prepare(inapplicableAccepted,4,'DISPOSITION_CHALLENGE',()=>({records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'independent-disposition-review',overrides:{FINDINGS:'The explicitly identified disposition is consistent with the supplied context.',DISPOSITION:'ACCEPTED',REASONING:'The independent reviewer compared the exact authored disposition and governing context.'}})]}})));
assert.equal(engine.gate(4,dispositionReviewed).complete,true,'INAPPLICABLE_REVIEW_COMPLETION_ORACLE');
}

// Combining two distinct application obligation IDs is a mechanical merge
// trigger. Semantic equivalence must be assessed by the independent challenger.
const mergeProject=stage04AcceptanceFixture(runtime,'JOB-MERGED-OBLIGATIONS');
const mergedPrepared=prepare(mergeProject,4,'COMPLETE',prompt=>{
 const envelope=stage04AcceptanceEnvelope(runtime,mergeProject,prompt),index=envelope.evidence.findIndex(row=>row.kind==='OBLIGATION_DISPOSITION');
 assert.ok(index>=0,'MERGE_SETUP_ORACLE');
 const second=JSON.parse(envelope.evidence[index].content).obligationId;
 envelope.records.requirements[0].fields.USER_INPUT_RELATIONSHIP+=' '+second;envelope.evidence.splice(index,1);return envelope;
});
// The shared accounting also keeps possibly normative statements as context; its independent disposition challenge is answered first.
const mergedAccepted=acceptStage04DispositionChallenge(runtime,accept(mergedPrepared));
assert.equal(engine.gate(4,mergedAccepted).complete,false,'MERGED_OBLIGATION_CHALLENGE_ORACLE: a compiler approved its own merge.');
assert.equal(engine.operationalNextAction(mergedAccepted,4).operation,'ATOMICITY_CHALLENGE','MERGED_OBLIGATION_CONTINUATION_ORACLE');
const mergeReviewed=accept(prepare(mergedAccepted,4,'ATOMICITY_CHALLENGE',()=>({records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'independent-merge-review',overrides:{FINDINGS:'The independent reviewer assessed the merged obligation identities and exact source context.',DISPOSITION:'ACCEPTED',REASONING:'The semantic equivalence decision is recorded in the independent review context.'}})]}})));
assert.equal(engine.gate(4,mergeReviewed).complete,true,'MERGED_OBLIGATION_REVIEW_COMPLETION_ORACLE');

// Specification 8.4: "Stage 03 MUST independently challenge extraction completeness when triggered by ... conflicting
// provisions"; 26.5: "APPLICATION owns trigger". A source conflict recorded in the current source set is the trigger the
// application itself can observe. It is recorded on the accepted author change when the research is accepted; the
// researcher cannot approve its own extraction over it. Without a conflict record nothing is demanded, whatever the
// author's prose says, and research accepted before this rule (no recorded trigger) is not reopened.
function stage03ConflictChallengeJourney(rt){
 const {schema:s,engine:e}=rt,json=value=>JSON.stringify(value),copy=value=>JSON.parse(JSON.stringify(value));
 const reason='Stage 03 requires current independent SEMANTIC_CHALLENGE after its authored decisions.';
 const authority=key=>recordProposal(s,'sources',{tempKey:key,overrides:{TITLE:'Stage 03 trigger '+key,ISSUING_ORGANIZATION_OR_AUTHOR:'Independent synthetic fixture authority '+key,SOURCE_TYPE:'OFFICIAL_STANDARD',PUBLICATION_ORIGIN:'Independent synthetic fixture publication',URL_REFERENCE:'https://example.invalid/stage03-trigger/'+key,AUTHORITY_LEVEL:'PRIMARY',AUTHORITY_ROLE:'GOVERNING',RELEVANCE:'Supplies one controlled governing provision.',APPLICABLE_PORTIONS:'Complete controlled source',INSPECTION_STATUS:'INSPECTED',CURRENCY_STATUS:'CURRENT',SUPERSESSION_STATUS:'NOT_SUPERSEDED',CONTROLLING_STATE:'CONTROLLING'}});
 const conflict=recordProposal(s,'sourceConflicts',{tempKey:'trigger-conflict',relationships:{SOURCE_A:{tempKey:'trigger-authority-a'},SOURCE_B:{tempKey:'trigger-authority-b'}},overrides:{CONFLICTING_PROPOSITION:'The two synthetic authorities state the same obligation with different limits.',SOURCE_A_AUTHORITY:'Independent synthetic fixture authority trigger-authority-a',SOURCE_B_AUTHORITY:'Independent synthetic fixture authority trigger-authority-b',AUTHORITY_RESOLUTION_RULE:'The more specific statement controls within this closed fixture.',CONTROLLING_SOURCE_OBJECTIVELY_ESTABLISHED:'TRUE',RESOLUTION:'The specific statement controls; both are retained.',RESOLUTION_STATUS:'RESOLVED',AFFECTED_WORK:'The controlled checklist obligation.',EVIDENCE:'Both exact synthetic provisions are retained.'}});
 const sourceSet=(jobId,withConflict)=>{
  let project=acceptPrerequisite(rt,stage01AcceptanceFixture(rt,jobId),2,{stageData:{AUTHORITY_HIERARCHY:'The two declared independent synthetic authorities govern the closed fixture.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'The bounded search inspected both declared synthetic authorities.'},records:{sources:[authority('trigger-authority-a'),authority('trigger-authority-b')],...(withConflict?{sourceConflicts:[conflict]}:{}),sourceSearchContracts:[boundedSearchProposal(s)]}}).project;
  registerFixtureSourceSearchCapability(rt,project);
  project=acceptPrerequisite(rt,project,2,{operation:'SEARCH_ADEQUACY_REVIEW',records:{semanticReviews:[recordProposal(s,'semanticReviews',{tempKey:'trigger-search-review',overrides:{REVIEW_QUESTION:'Was the bounded fixture search executed adequately?',FINDING:'The closed fixture input universe is exhausted.',REASONING:'Compared the declared source classes, locations, executed query evidence, stopping criteria, source dispositions, exclusions and residual risk with the controlled fixture scope.',RESULT:'ACCEPTED'}})]}}).project;
  assert.equal(e.gate(2,project).complete,true,'STAGE03_CONFLICT_SETUP_ORACLE: the Stage 02 source set must be complete: '+e.gate(2,project).reasons.join(' | '));
  assert.equal(e.recordsForCurrentScope(project,'sourceConflicts').length,withConflict?1:0,'STAGE03_CONFLICT_SETUP_ORACLE: recorded conflict population');
  return project;
 };
 const research=(project,prose={})=>acceptPrerequisite(rt,project,3,{stageData:{EXCEPTIONS_AND_EDGE_CONDITIONS:'NONE',CONFLICTING_OR_INVALIDATING_MATERIAL:'NONE',RESEARCH_GAPS_AND_BLOCKERS:'NONE',SECOND_CONFLICT_AND_EXCEPTION_PASS_COMPLETED:true,LATEST_PASS_NUMBER:2,NEW_MATERIAL_CATEGORY_FOUND_IN_LATEST_PASS:false,...prose},records:{research:e.recordsForCurrentScope(project,'sources').map((row,index)=>recordProposal(s,'research',{tempKey:'trigger-research-'+index,relationships:{SOURCE_ID:{recordId:e.recordId(row,'sources')}},overrides:{PASS_NUMBER:'2',EXACT_PORTION_EXAMINED:'Complete controlled source',FINDING_CLASSIFICATION:'CONTROLLING_INPUT',SOURCE_EVIDENCE:'Exact synthetic source statement retained in the accepted Stage 02 inventory.',SATURATION_STATUS:'SATURATED'}}))}}).project;
 const challenge=(project,disposition)=>acceptPrerequisite(rt,copy(project),3,{operation:'SEMANTIC_CHALLENGE',records:{semanticChallenges:[recordProposal(s,'semanticChallenges',{tempKey:'trigger-challenge-'+disposition.toLowerCase(),overrides:{FINDINGS:disposition==='ACCEPTED'?'The independent source inspection found no omitted or reduced provision.':'The independent source inspection found a provision the research does not carry.',DISPOSITION:disposition,REASONING:'Both declared synthetic authorities and their recorded conflict were inspected independently of the author research.'}})]}}).project;
 const author=project=>e.acceptedChanges(project,3).filter(row=>row.operation==='COMPLETE').at(-1);
 // A recorded conflict: the trigger is recorded and the stage waits for the independent challenge.
 const conflicted=research(sourceSet('JOB-STAGE03-CONFLICT-CHALLENGE',true));
 assert.equal(json(author(conflicted).omissionChallengeTriggers),json(['CONFLICTING_PROVISIONS']),'STAGE03_CONFLICT_TRIGGER_RECORD_ORACLE: the accepted research must carry the trigger the application observed');
 assert.equal(e.gate(3,conflicted).complete,false,'STAGE03_CONFLICT_CHALLENGE_REQUIRED_ORACLE: research over a recorded source conflict completed on the researcher\'s own response');
 assert.equal(e.gate(3,conflicted).reasons.includes(reason),true,'STAGE03_CONFLICT_CHALLENGE_REQUIRED_ORACLE: '+json(e.gate(3,conflicted).reasons));
 assert.equal(e.operationalNextAction(conflicted,3).operation,'SEMANTIC_CHALLENGE','STAGE03_CONFLICT_CHALLENGE_ROUTE_ORACLE');
 const restored=copy(conflicted);
 assert.equal(e.gate(3,restored).complete,false,'STAGE03_CONFLICT_CHALLENGE_REQUIRED_ORACLE: a stored and reopened project must keep the requirement');
 const challenged=challenge(conflicted,'ACCEPTED');
 assert.equal(e.gate(3,challenged).complete,true,'STAGE03_CONFLICT_CHALLENGE_COMPLETION_ORACLE: an accepted independent challenge of the current research must complete Stage 03: '+e.gate(3,challenged).reasons.join(' | '));
 const rejected=challenge(conflicted,'REJECTED');
 assert.equal(e.gate(3,rejected).complete,false,'STAGE03_CONFLICT_CHALLENGE_FINDING_ORACLE: a negative challenge finding completed Stage 03');
 assert.equal(e.operationalNextAction(rejected,3).operation,'RECONCILE_RESEARCH','STAGE03_CONFLICT_CHALLENGE_FINDING_ORACLE: a negative finding must route to reconciliation');
 // No conflict record: nothing is demanded, and the author's own prose about conflicts or gaps is not a trigger.
 const plain=research(sourceSet('JOB-STAGE03-NO-CONFLICT',false),{CONFLICTING_OR_INVALIDATING_MATERIAL:'The author reports that two provisions appear to conflict.',RESEARCH_GAPS_AND_BLOCKERS:'The author reports one section without findings.'});
 assert.equal(Object.hasOwn(author(plain),'omissionChallengeTriggers'),false,'STAGE03_NO_TRIGGER_ORACLE: no trigger may be recorded without a source conflict record');
 assert.equal(e.gate(3,plain).complete,true,'STAGE03_NO_TRIGGER_ORACLE: research without a recorded source conflict must complete without a challenge: '+e.gate(3,plain).reasons.join(' | '));
 // Research accepted before this rule carries no recorded trigger: it stays complete and its bytes are not rewritten.
 const earlier=copy(conflicted);delete author(earlier).omissionChallengeTriggers;const earlierBytes=json(earlier.projectData.acceptedChanges);
 assert.equal(e.gate(3,earlier).complete,true,'STAGE03_EARLIER_ACCEPTANCE_ORACLE: research accepted before the trigger existed was reopened: '+e.gate(3,earlier).reasons.join(' | '));
 e.recalculate(earlier);
 assert.equal(json(earlier.projectData.acceptedChanges),earlierBytes,'STAGE03_EARLIER_ACCEPTANCE_ORACLE: recalculation rewrote an earlier accepted change');
 assert.equal(earlier.stages[3].gate.complete,true,'STAGE03_EARLIER_ACCEPTANCE_ORACLE: the stored gate of an earlier acceptance changed');
 return {triggerRecorded:true,challengeRequired:true,acceptedChallengeCompletes:true,negativeFindingReconciles:true,noConflictNoChallenge:true,authorProseIsNotATrigger:true,earlierAcceptanceUnchanged:true};
}
const stage03ConflictChallenge=stage03ConflictChallengeJourney(runtime);
// Detecting controls: the same journey against the actual sources with one statement removed, in an isolated context.
const stage03ConflictChallengeFaults=[];
for(const [name,file,statement,oracle]of [
 ['conflict-does-not-require-challenge','workflow-engine.js',"if((n===1||n===3)&&author&&safe(author.omissionChallengeTriggers).length)requested.add('SEMANTIC_CHALLENGE');",/STAGE03_CONFLICT_CHALLENGE_REQUIRED_ORACLE/],
 ['observed-trigger-not-recorded','response-ingestion.js',"if(omissionChallengeTriggers.length)acceptedChange.omissionChallengeTriggers=omissionChallengeTriggers;",/STAGE03_CONFLICT_TRIGGER_RECORD_ORACLE/]
]){
 const context=createVerifierRuntime({TextEncoder,TextDecoder,Event:class Event{constructor(type){this.type=type;}},dispatchEvent:()=>true});
 for(const name of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js']){let source=fs.readFileSync(name,'utf8');if(name===file){assert.equal(source.split(statement).length,2,'STAGE03_CONFLICT_FAULT_ANCHOR: '+name);source=source.replace(statement,'');}vm.runInContext(source,context,{filename:name});}
 assert.throws(()=>stage03ConflictChallengeJourney({core:context.closedLoopCore,schema:context.closedLoopWorkflowSchema,engine:context.closedLoopWorkflowEngine,prompts:context.closedLoopPromptEngine,ingestion:context.closedLoopResponseIngestion}),oracle,'STAGE03_CONFLICT_FAULT_UNDETECTED: '+name);
 stage03ConflictChallengeFaults.push(name);
}

// Specification 9.6: "Stage 04 independently challenges ... every nonnormative disposition arising from language that
// could be normative". The application holds which obligations are possibly normative by their recorded origin and class
// (for the accepted Stage 01 exact deliverable, by the field it came from). When the accepted Stage 04 author change keeps
// one of them as retained nonnormative context, maps it to no requirement, and no obligation of identical text is mapped,
// the trigger is recorded at acceptance and the stage waits for the independent DISPOSITION_CHALLENGE (an agent reply).
// A Stage 04 change accepted before this rule carries no recorded trigger and is not reopened.
function stage04NormativeContextChallengeJourney(rt){
 const {schema:s,engine:e,prompts:pe,ingestion:ig}=rt,json=value=>JSON.stringify(value),copy=value=>e.clone(value);
 // Project copies are made by the engine's own realm so a restamped record hashes as a plain object.
 const reason='Stage 04 requires current independent DISPOSITION_CHALLENGE after its authored decisions.',trigger='NORMATIVE_OBLIGATION_RETAINED_AS_CONTEXT';
 const respond=(project,operation,{records={},evidenceRows=[]}={})=>{
  const pr=pe.reserveAndBuildPromptRecord(project,4,{operation}).prompt;
  const envelope={schema:s.RESPONSE_SCHEMA,contractProfileId:s.CONTRACT_PROFILE_ID,jobId:project.job.JOB_ID,stage:4,operation:pr.operation,promptIdentity:{instructionId:pr.instructionId,bodySha256:pr.bodySha256,contractSha256:pr.contractSha256,contextSignature:pr.contextSignature},packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce,scope:pr.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{},records,evidence:[evidence('stage-4-'+operation),...evidenceRows],unresolved:[],warnings:[],attachments:[]};
  const prepared=ig.prepare(project,{stage:4,text:JSON.stringify(envelope),promptRecord:pr,transport:{authority:'NONAUTHORITATIVE_TEXT_FALLBACK',packageId:pr.packageId,operationReservationId:pr.operationReservationId,challengeNonce:pr.challengeNonce}});
  assert.equal(prepared.validation.valid,true,'STAGE04_CONTEXT_SETUP_ORACLE: '+json(prepared.validation.issues));
  return ig.commit(prepared.project,prepared.proposal.proposalId,{replacementConfirmation:ig.acceptanceImpact(prepared.project,prepared.proposal.proposalId)}).project;
 };
 // Each selected obligation becomes its own requirement (no merge); every other obligation, and each also selected by
 // `alsoContext`, is retained as context. Expected outcomes below are literal, not derived from the trigger owner.
 const author=(project,mapped,{operation='COMPLETE',alsoContext=()=>false,blocked=()=>false}={})=>{
  const items=e.obligationManifest(project).items,records={requirements:[],propositions:[]},rows=[];
  for(const [index,item] of items.filter(mapped).entries()){
   records.requirements.push(recordProposal(s,'requirements',{tempKey:'req-'+index,overrides:{OBLIGATION:item.text,REQUIREMENT_TYPE:'FUNCTIONAL',MANDATORY_OPTIONAL_STATUS:'MANDATORY',USER_INPUT_RELATIONSHIP:item.obligationId,APPLICABILITY:'APPLICABLE',OBSERVABLE_SATISFACTION_CONDITION:'The stated obligation is met.',INTENDED_VERIFICATION_METHOD:'DETERMINISTIC_AND_INDEPENDENT_CONTENT_REVIEW',EXPECTED_EVIDENCE:'Canonical verification evidence',FAILURE_CONDITION:'The stated obligation is not met.',SEVERITY:'MAJOR'}}));
   records.propositions.push(recordProposal(s,'propositions',{tempKey:'prop-'+index,relationships:{REQUIREMENT_ID:{tempKey:'req-'+index}},overrides:{PROPOSITION_TEXT:item.text,SUBJECT_AND_SCOPE_DESCRIPTION:'The current checklist and requirement scope.',SATISFACTION_MEANING:'The stated obligation is met.',FAILURE_MEANING:'The stated obligation is not met.'}}));
  }
  for(const [index,item] of items.entries())if(!mapped(item)||alsoContext(item))rows.push({temporaryKey:'context-'+index,kind:'OBLIGATION_DISPOSITION',description:'Authored obligation disposition',authorityType:'AGENT_CLAIM',location:'Stage 04 obligation accounting',content:JSON.stringify(blocked(item)&&!mapped(item)?{obligationId:item.obligationId,disposition:'blocked',reason:'The obligation cannot be established yet.'}:{obligationId:item.obligationId,disposition:'retained nonnormative context',reason:'Retained as descriptive context.'})});
  return respond(project,operation,{records,evidenceRows:rows});
 };
 const challenge=(project,disposition)=>respond(copy(project),'DISPOSITION_CHALLENGE',{records:{semanticChallenges:[recordProposal(s,'semanticChallenges',{tempKey:'context-challenge-'+disposition.toLowerCase(),overrides:{FINDINGS:disposition==='ACCEPTED'?'Each obligation retained as context is descriptive and creates no requirement.':'A statement retained as context is a requirement the accounting does not carry.',DISPOSITION:disposition,REASONING:'The independent reviewer compared every authored disposition with the exact supplied statements.'}})]}});
 const authored=project=>e.acceptedChanges(project,4).filter(row=>['COMPLETE','RECONCILE_REQUIREMENTS'].includes(row.operation)).at(-1);
 const recorded=project=>authored(project).omissionChallengeTriggers;
 const captured=text=>item=>item.origin==='STAGE01_CAPTURED_HUMAN_AUTHORITY'&&item.text===text,raw=text=>item=>item.origin==='CURRENT_USER_JOB_INPUT'&&item.text===text;
 const deliverable=item=>item.origin==='STAGE01_ACCEPTED_JOB_DEFINITION'&&item.provenance?.field==='EXACT_DELIVERABLE_REQUESTED';
 const title=captured('Response acceptance persistence'),objective=captured('Produce a verified checklist.'),stated=captured('The checklist must contain the required verified content.');
 const any=(...selectors)=>item=>selectors.some(select=>select(item));
 const fixture=(id,options)=>stage04AcceptanceFixture(rt,id,options);
 // Every possibly normative obligation mapped: the raw lines, the NONE assumptions and the Stage 03 summaries stay context.
 const accounted=author(fixture('JOB-STAGE04-CONTEXT-ACCOUNTED'),any(title,objective,stated,deliverable));
 assert.equal(recorded(accounted),undefined,'STAGE04_CONTEXT_EXCLUDED_ORACLE: raw lines, assumptions or summaries kept as context recorded a trigger');
 assert.equal(e.gate(4,accounted).complete,true,'STAGE04_CONTEXT_EXCLUDED_ORACLE: a fully accounted Stage 04 did not complete: '+e.gate(4,accounted).reasons.join(' | '));
 // A captured REQUIREMENT kept as context, unmapped, with no mapped twin: recorded, and the stage waits for the challenge.
 const dropped=author(fixture('JOB-STAGE04-CONTEXT-DROPPED'),any(title,stated,deliverable));
 assert.equal(json(recorded(dropped)),json([trigger]),'STAGE04_CONTEXT_TRIGGER_RECORD_ORACLE: the accepted accounting must carry the trigger the application observed');
 assert.equal(e.gate(4,dropped).complete,false,'STAGE04_CONTEXT_CHALLENGE_REQUIRED_ORACLE: a requirement kept as context completed on the author\'s own accounting');
 assert.equal(e.gate(4,dropped).reasons.includes(reason),true,'STAGE04_CONTEXT_CHALLENGE_REQUIRED_ORACLE: '+json(e.gate(4,dropped).reasons));
 assert.equal(e.operationalNextAction(e.clone(dropped),4).operation,'DISPOSITION_CHALLENGE','STAGE04_CONTEXT_CHALLENGE_ROUTE_ORACLE');
 assert.equal(e.gate(4,copy(dropped)).complete,false,'STAGE04_CONTEXT_CHALLENGE_REQUIRED_ORACLE: a stored and reopened project must keep the requirement');
 // The same statement mapped through its identical raw line: a twin is mapped, nothing is demanded.
 const twin=author(fixture('JOB-STAGE04-CONTEXT-TWIN'),any(title,raw('Produce a verified checklist.'),stated,deliverable));
 assert.equal(recorded(twin),undefined,'STAGE04_CONTEXT_TWIN_ORACLE: an identical-text twin is mapped, yet a trigger was recorded');
 assert.equal(e.gate(4,twin).complete,true,'STAGE04_CONTEXT_TWIN_ORACLE: '+e.gate(4,twin).reasons.join(' | '));
 // Mapped and also kept as context: the obligation is carried by a requirement, nothing is demanded.
 const both=author(fixture('JOB-STAGE04-CONTEXT-MAPPED-TOO'),any(title,objective,stated,deliverable),{alsoContext:objective});
 assert.equal(recorded(both),undefined,'STAGE04_CONTEXT_MAPPED_ORACLE: a mapped obligation also kept as context recorded a trigger');
 assert.equal(e.gate(4,both).complete,true,'STAGE04_CONTEXT_MAPPED_ORACLE: '+e.gate(4,both).reasons.join(' | '));
 // The accepted exact deliverable is decided by its recorded origin (its class is UNCLASSIFIED, like the NONE assumptions).
 const deliverableDropped=author(fixture('JOB-STAGE04-CONTEXT-DELIVERABLE'),any(title,objective,stated));
 assert.equal(e.obligationManifest(deliverableDropped).items.find(deliverable).classification,'UNCLASSIFIED','STAGE04_CONTEXT_DELIVERABLE_ORACLE: the stored class of the exact deliverable changed');
 assert.equal(json(recorded(deliverableDropped)),json([trigger]),'STAGE04_CONTEXT_DELIVERABLE_ORACLE: the exact deliverable kept as context recorded no trigger');
 // A statement the Stage 01 capture classed CONTEXT is an excluded class; the same statement classed REQUIREMENT is not.
 const capture=JSON.parse(stage01AcceptanceFixture(rt,'JOB-STAGE04-CONTEXT-CLASS').stages[1].agentData.INPUT_SET_CONTENTS);
 for(const unit of capture.units)for(const statement of unit.extractedStatements)if(statement.text==='Response acceptance persistence')statement.statementClass='CONTEXT';
 const contextClass=author(fixture('JOB-STAGE04-CONTEXT-CLASS',{stageData:{INPUT_SET_CONTENTS:JSON.stringify(capture)}}),any(objective,stated,deliverable));
 assert.equal(e.obligationManifest(contextClass).items.find(title).classification,'CONTEXT','STAGE04_CONTEXT_CLASS_SETUP_ORACLE');
 assert.equal(recorded(contextClass),undefined,'STAGE04_CONTEXT_CLASS_ORACLE: a CONTEXT-class statement kept as context recorded a trigger');
 assert.equal(e.gate(4,contextClass).complete,true,'STAGE04_CONTEXT_CLASS_ORACLE: '+e.gate(4,contextClass).reasons.join(' | '));
 const requirementClass=author(fixture('JOB-STAGE04-CONTEXT-REQUIREMENT-CLASS'),any(objective,stated,deliverable));
 assert.equal(json(recorded(requirementClass)),json([trigger]),'STAGE04_CONTEXT_CLASS_ORACLE: the same statement classed REQUIREMENT recorded no trigger');
 // Stage 04 accepted before this rule carries no recorded trigger: it stays complete and its bytes are not rewritten.
 const earlier=copy(dropped);delete authored(earlier).omissionChallengeTriggers;const earlierBytes=json(earlier.projectData.acceptedChanges);
 assert.equal(e.gate(4,earlier).complete,true,'STAGE04_CONTEXT_EARLIER_ACCEPTANCE_ORACLE: Stage 04 accepted before the trigger existed was reopened: '+e.gate(4,earlier).reasons.join(' | '));
 e.recalculate(earlier);
 assert.equal(json(earlier.projectData.acceptedChanges),earlierBytes,'STAGE04_CONTEXT_EARLIER_ACCEPTANCE_ORACLE: recalculation rewrote an earlier accepted change');
 assert.equal(earlier.stages[4].gate.complete,true,'STAGE04_CONTEXT_EARLIER_ACCEPTANCE_ORACLE: the stored gate of an earlier acceptance changed');
 // The independent challenge: accepted completes Stage 04; a negative finding routes to reconciliation.
 const challenged=challenge(dropped,'ACCEPTED');
 assert.equal(e.gate(4,challenged).complete,true,'STAGE04_CONTEXT_CHALLENGE_COMPLETION_ORACLE: an accepted independent challenge must complete Stage 04: '+e.gate(4,challenged).reasons.join(' | '));
 const rejected=challenge(dropped,'REJECTED');
 assert.equal(e.gate(4,rejected).complete,false,'STAGE04_CONTEXT_CHALLENGE_FINDING_ORACLE: a negative challenge finding completed Stage 04');
 assert.equal(e.operationalNextAction(e.clone(rejected),4).operation,'RECONCILE_REQUIREMENTS','STAGE04_CONTEXT_CHALLENGE_FINDING_ORACLE: a negative finding must route to reconciliation');
 // Reconciliation recomputes the trigger from its own accepted accounting.
 const reconciledDropped=author(copy(rejected),any(title,stated,deliverable),{operation:'RECONCILE_REQUIREMENTS'});
 assert.equal(authored(reconciledDropped).operation,'RECONCILE_REQUIREMENTS','STAGE04_CONTEXT_RECONCILE_SETUP_ORACLE');
 assert.equal(json(recorded(reconciledDropped)),json([trigger]),'STAGE04_CONTEXT_RECONCILE_ORACLE: a reconciliation that still keeps the requirement as context recorded no trigger');
 const reconciledMapped=author(copy(rejected),any(title,objective,stated,deliverable),{operation:'RECONCILE_REQUIREMENTS'});
 assert.equal(recorded(reconciledMapped),undefined,'STAGE04_CONTEXT_RECONCILE_ORACLE: a reconciliation that maps the requirement kept the earlier trigger');
 // A possibly normative obligation disposed "blocked", unmapped and with no mapped twin, is challenged the same way:
 // nothing downstream reads a blocked disposition, so without the challenge the obligation would leave unseen.
 const blockedTrigger='NORMATIVE_OBLIGATION_BLOCKED';
 const blockedDropped=author(fixture('JOB-STAGE04-BLOCKED-DROPPED'),any(title,stated,deliverable),{blocked:objective});
 assert.equal(e.obligationManifest(blockedDropped).items.filter(objective).length,1,'STAGE04_BLOCKED_SETUP_ORACLE');
 assert.equal(json(recorded(blockedDropped)),json([blockedTrigger]),'STAGE04_BLOCKED_TRIGGER_RECORD_ORACLE: a requirement disposed blocked must carry the trigger the application observed');
 assert.equal(e.gate(4,blockedDropped).complete,false,'STAGE04_BLOCKED_CHALLENGE_REQUIRED_ORACLE: a requirement disposed blocked completed on the author\'s own accounting');
 assert.equal(e.gate(4,blockedDropped).reasons.includes(reason),true,'STAGE04_BLOCKED_CHALLENGE_REQUIRED_ORACLE: '+json(e.gate(4,blockedDropped).reasons));
 assert.equal(e.operationalNextAction(e.clone(blockedDropped),4).operation,'DISPOSITION_CHALLENGE','STAGE04_BLOCKED_CHALLENGE_ROUTE_ORACLE');
 const blockedTwin=author(fixture('JOB-STAGE04-BLOCKED-TWIN'),any(title,raw('Produce a verified checklist.'),stated,deliverable),{blocked:objective});
 assert.equal(recorded(blockedTwin),undefined,'STAGE04_BLOCKED_TWIN_ORACLE: an identical-text twin is mapped, yet a trigger was recorded');
 assert.equal(e.gate(4,blockedTwin).complete,true,'STAGE04_BLOCKED_TWIN_ORACLE: '+e.gate(4,blockedTwin).reasons.join(' | '));
 const blockedChallenged=challenge(blockedDropped,'ACCEPTED');
 assert.equal(e.gate(4,blockedChallenged).complete,true,'STAGE04_BLOCKED_CHALLENGE_COMPLETION_ORACLE: '+e.gate(4,blockedChallenged).reasons.join(' | '));
 // The challenge instruction names the blocked obligation; without the blocked trigger it carries no such sentence.
 const blockedId=e.obligationManifest(blockedDropped).items.find(objective).obligationId,blockedSentence=`disposed ${blockedId} as blocked with no requirement: review every blocked disposition as well`;
 assert.equal(pe.reserveAndBuildPromptRecord(copy(blockedDropped),4,{operation:'DISPOSITION_CHALLENGE'}).prompt.prompt.includes(blockedSentence),true,'STAGE04_BLOCKED_CHALLENGE_PROMPT_ORACLE: the challenge instruction does not name the blocked obligation');
 assert.equal(pe.reserveAndBuildPromptRecord(copy(dropped),4,{operation:'DISPOSITION_CHALLENGE'}).prompt.prompt.includes('as blocked with no requirement'),false,'STAGE04_BLOCKED_CHALLENGE_PROMPT_CONTROL_ORACLE: an instruction without the blocked trigger changed');
 // A negative finding on the blocked obligation routes to reconciliation, as for the context case.
 const blockedRejected=challenge(blockedDropped,'REJECTED');
 assert.equal(e.gate(4,blockedRejected).complete,false,'STAGE04_BLOCKED_CHALLENGE_FINDING_ORACLE: a negative challenge finding completed Stage 04');
 assert.equal(e.operationalNextAction(e.clone(blockedRejected),4).operation,'RECONCILE_REQUIREMENTS','STAGE04_BLOCKED_CHALLENGE_FINDING_ORACLE: a negative finding must route to reconciliation');
 return {triggerRecorded:true,challengeRequired:true,acceptedChallengeCompletes:true,negativeFindingReconciles:true,mappedTwinNoChallenge:true,mappedAndContextNoChallenge:true,excludedClassesNoChallenge:true,exactDeliverableByOrigin:true,earlierAcceptanceUnchanged:true,reconciliationRecomputes:true,blockedDispositionChallenged:true,blockedMappedTwinNoChallenge:true,blockedChallengeNamed:true,blockedNegativeFindingReconciles:true};
}
const stage04NormativeContextChallenge=stage04NormativeContextChallengeJourney(runtime);
// Detecting controls: the same journey against the actual sources with one decision removed or reverted, in an isolated context.
const stage04NormativeContextChallengeFaults=[];
for(const [name,file,before,after,oracle]of [
 ['context-trigger-not-observed','workflow-engine.js',"if(number===4&&stage04NormativeObligationRetainedAsContext(project,scope))triggers.push('NORMATIVE_OBLIGATION_RETAINED_AS_CONTEXT');",'',/STAGE04_CONTEXT_TRIGGER_RECORD_ORACLE/],
 ['context-trigger-not-challenged','workflow-engine.js',"if(n===4&&author&&safe(author.omissionChallengeTriggers).includes('NORMATIVE_OBLIGATION_RETAINED_AS_CONTEXT'))requested.add('DISPOSITION_CHALLENGE');",'',/STAGE04_CONTEXT_CHALLENGE_REQUIRED_ORACLE/],
 ['context-twin-ignored','workflow-engine.js',"&&!mappedText.has(String(item.text).trim())",'',/STAGE04_CONTEXT_TWIN_ORACLE/],
 ['context-deliverable-by-class','workflow-engine.js',"STAGE01_ACCEPTED_JOB_DEFINITION:item=>item.provenance?.field==='EXACT_DELIVERABLE_REQUESTED'","STAGE01_ACCEPTED_JOB_DEFINITION:item=>item.classification==='STAGE01_JOB_DEFINITION'",/STAGE04_CONTEXT_DELIVERABLE_ORACLE/],
 ['context-replaced-version-read','workflow-engine.js',"const accounting=evaluateObligationAccounting(view),","const accounting=evaluateObligationAccounting(project),",/STAGE04_CONTEXT_RECONCILE_ORACLE/],
 ['blocked-trigger-not-observed','workflow-engine.js',"if(number===4&&stage04NormativeObligationRetainedAsContext(project,scope,'blocked'))triggers.push('NORMATIVE_OBLIGATION_BLOCKED');",'',/STAGE04_BLOCKED_TRIGGER_RECORD_ORACLE/],
 ['blocked-trigger-not-challenged','workflow-engine.js',"if(n===4&&author&&safe(author.omissionChallengeTriggers).includes('NORMATIVE_OBLIGATION_BLOCKED'))requested.add('DISPOSITION_CHALLENGE');",'',/STAGE04_BLOCKED_CHALLENGE_REQUIRED_ORACLE/],
 ['blocked-challenge-not-named','prompt-engine.js',"if(!(author?.omissionChallengeTriggers||[]).includes('NORMATIVE_OBLIGATION_BLOCKED'))return '';","return '';",/STAGE04_BLOCKED_CHALLENGE_PROMPT_ORACLE/],
 ['context-class-ignored','workflow-engine.js',"STAGE01_CAPTURED_HUMAN_AUTHORITY:item=>['REQUIREMENT','CONSTRAINT','PROHIBITION','REQUESTED_OUTPUT','ACCEPTANCE_CONDITION','DECISION'].includes(item.classification)","STAGE01_CAPTURED_HUMAN_AUTHORITY:()=>true",/STAGE04_CONTEXT_CLASS_ORACLE/]
]){
 const context=createVerifierRuntime({TextEncoder,TextDecoder,Event:class Event{constructor(type){this.type=type;}},dispatchEvent:()=>true});
 for(const source of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js']){let text=fs.readFileSync(source,'utf8');if(source===file){assert.equal(text.split(before).length,2,'STAGE04_CONTEXT_FAULT_ANCHOR: '+name);text=text.replace(before,after);}vm.runInContext(text,context,{filename:source});}
 assert.throws(()=>stage04NormativeContextChallengeJourney({core:context.closedLoopCore,schema:context.closedLoopWorkflowSchema,engine:context.closedLoopWorkflowEngine,prompts:context.closedLoopPromptEngine,ingestion:context.closedLoopResponseIngestion}),oracle,'STAGE04_CONTEXT_FAULT_UNDETECTED: '+name);
 stage04NormativeContextChallengeFaults.push(name);
}

// Reuse the same accepted merge after serialization, and exercise an actual
// accepted authored response large enough to require manifest-bound context.
const restoredMerge=JSON.parse(JSON.stringify(mergedAccepted));
assert.equal(engine.operationalNextAction(restoredMerge,4).operation,'ATOMICITY_CHALLENGE','STAGE04_REVIEW_SUBJECT_ORACLE: restored merge lost its required review.');
const restoredChallenge=restoredMerge.projectData.generatedPrompts.filter(row=>row.stage===4&&row.operation==='ATOMICITY_CHALLENGE'&&!row.invalidatedBy).at(-1);
assert(restoredChallenge,'STAGE04_REVIEW_SUBJECT_ORACLE: the restored version must retain its exact reserved instruction without re-execution.');
stage04ReviewSubjectOracle(restoredMerge,restoredChallenge);
const pressureProject=stage04AcceptanceFixture(runtime,'JOB-MERGED-OBLIGATIONS-CONTEXT-FILE');
const pressurePrepared=prepare(pressureProject,4,'COMPLETE',prompt=>{
 const envelope=stage04AcceptanceEnvelope(runtime,pressureProject,prompt),index=envelope.evidence.findIndex(row=>row.kind==='OBLIGATION_DISPOSITION'),second=JSON.parse(envelope.evidence[index].content).obligationId;
 envelope.records.requirements[0].fields.USER_INPUT_RELATIONSHIP+=' '+second;envelope.evidence.splice(index,1);
 envelope.records.requirements[0].fields.OBSERVABLE_SATISFACTION_CONDITION='Required content is present. '+'é'.repeat(45000)+' REQUIREMENT-CONDITION-TAIL';
 envelope.records.propositions[0].fields.SATISFACTION_MEANING='The required verified content is present. '+'é'.repeat(45000)+' PROPOSITION-CONDITION-TAIL';
 return envelope;
});
const pressureAccepted=acceptStage04DispositionChallenge(runtime,accept(pressurePrepared));
assert.equal(engine.operationalNextAction(pressureAccepted,4).operation,'ATOMICITY_CHALLENGE','STAGE04_REVIEW_SUBJECT_ORACLE: bounded authored pressure must trigger the current required challenge.');
const pressureChallenge=prompts.reserveAndBuildPromptRecord(pressureAccepted,4,{operation:'ATOMICITY_CHALLENGE'}).prompt;
stage04ReviewSubjectOracle(pressureAccepted,pressureChallenge);
assert(stage04ReviewSubjectObservations.at(-1).contextFiles>0,'STAGE04_REVIEW_SUBJECT_ORACLE: pressure did not exercise materialized context.');
{
// Published /80 handoffs omit reviewed Stage04 subjects. The shared /81
// revision already invalidates those instructions; no preparation-only version
// bump is needed. Exercise the actual saved-continuation freshness owner.
const previousSchemaSource=fs.readFileSync('workflow-schema.js','utf8').replace("DISPOSITION_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts','requirements']","DISPOSITION_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts']").replace("ATOMICITY_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts','requirements','propositions']","ATOMICITY_CHALLENGE:Object.freeze({readCollections:['research','candidateRequirements','sources','evidenceRecords','sourceConflicts']");
const previousPromptSource=fs.readFileSync('prompt-engine.js','utf8').replace(/const PROMPT_ENGINE_VERSION='[^']+';/,"const PROMPT_ENGINE_VERSION='closed-loop-prompt-engine/80';"),previous=projectStoreRuntime({sourceOverrides:{'workflow-schema.js':previousSchemaSource,'prompt-engine.js':previousPromptSource}}),previousRuntime={core:previous.core,schema:previous.runtime.closedLoopWorkflowSchema,engine:previous.engine,prompts:previous.prompts,ingestion:previous.ingestion};
let previousProject=stage04AcceptanceFixture(previousRuntime,'JOB-STAGE04-SAVED-DEFICIENT-INSTRUCTION');
const previousAuthor=previous.prompts.reserveAndBuildPromptRecord(previousProject,4,{operation:'COMPLETE'}).prompt,previousRequest=stage04AcceptanceEnvelope(previousRuntime,previousProject,previousAuthor),previousIndex=previousRequest.evidence.findIndex(row=>row.kind==='OBLIGATION_DISPOSITION');
previousRequest.records.requirements[0].fields.USER_INPUT_RELATIONSHIP+=' '+JSON.parse(previousRequest.evidence[previousIndex].content).obligationId;previousRequest.evidence.splice(previousIndex,1);
const previousPrepared=previous.ingestion.prepare(previousProject,{stage:4,text:JSON.stringify(previousRequest),promptRecord:previousAuthor,transport:{packageId:previousAuthor.packageId,operationReservationId:previousAuthor.operationReservationId,challengeNonce:previousAuthor.challengeNonce}});
assert.equal(previousPrepared.validation.valid,true,'STAGE04_SUBJECT_FRESHNESS_ORACLE: otherwise valid old authored merge must reach review.');
previousProject=previous.ingestion.commit(previousPrepared.project,previousPrepared.proposal.proposalId,{operator:'SYNTHETIC',replacementConfirmation:previous.ingestion.acceptanceImpact(previousPrepared.project,previousPrepared.proposal.proposalId)}).project;
const previousChallenge=previous.prompts.reserveAndBuildPromptRecord(previousProject,4,{operation:'ATOMICITY_CHALLENGE'}).prompt;
assert.equal(previousChallenge.promptEngineVersion,'closed-loop-prompt-engine/80','STAGE04_SUBJECT_FRESHNESS_ORACLE: wrong deficient-generation setup.');
assert.equal(previousChallenge.contextManifest.readCollections.requirements,undefined,'STAGE04_SUBJECT_FRESHNESS_ORACLE: old controlled read defect was not present.');
const previousCapture=previous.ingestion.captureRaw(previousProject,{stage:4,text:'{',promptRecord:previousChallenge});
const currentGeneration=projectStoreRuntime(),currentRecovered=currentGeneration.copy(previousCapture.project),replacement=currentGeneration.ingestion.prepareStageContinuation(currentRecovered,{stage:4,owningTabInstance:'STAGE04-SUBJECT-FRESHNESS'});
assert.equal(replacement?.created,true,'STAGE04_SUBJECT_FRESHNESS_ORACLE: a saved deficient review was silently reused.');
assert.equal(replacement.prompt.promptEngineVersion,prompts.version,'STAGE04_SUBJECT_FRESHNESS_ORACLE: replacement uses an obsolete instruction engine.');
assert(currentRecovered.projectData.generatedPrompts.find(row=>row.instructionId===previousChallenge.instructionId)?.invalidatedBy,'STAGE04_SUBJECT_FRESHNESS_ORACLE: old deficient review remains active.');
assert.equal(currentRecovered.projectData.rawResponses.find(row=>row.rawResponseId===previousCapture.rawRecord.rawResponseId).completeRawResponse,'{','STAGE04_SUBJECT_FRESHNESS_ORACLE: original raw work changed during freshness recovery.');
stage04ReviewSubjectOracle(currentRecovered,replacement.prompt);

}
if(process.argv.includes('--stage04-review-subjects-only')){console.log(JSON.stringify({stage04ReviewSubjects:'PASS',savedDeficientInstructionReplaced:true,observations:stage04ReviewSubjectObservations,basis:'REAL_PRIOR_ACCEPTANCE_AND_CURRENT_REQUIRED_REVIEW_WITH_EXACT_EMITTED_CONTEXT',syntheticExternalOutputs:true}));process.exit(0);}

const browserAcceptanceCases=[];
async function replayBrowserAcceptance(prepared,{helperSource=fs.readFileSync('verify-browser-extra.mjs','utf8'),fault=false,requiresConfirmation}={}){
 const response=JSON.parse(prepared.text),app=application(prepared.project,response.operation,{stage:response.stage}),clicks=[];let confirmationShown=false;
 // The production ingestion fixture has already staged and validated these
 // exact bytes. Only the browser boundary is simulated for this helper test.
 const context=createVerifierRuntime({document:{visibilityState:'visible',querySelector:selector=>selector==='#accept-replacement'?(app.ui.pendingConfirmation()?{}:null):selector==='#accept-proposal'?(app.ui.proposal().includes('id="accept-proposal"')?{}:null):null},closedLoopProjectStore:{readProject:async()=>app.saved()}});
 const evaluate=async(_cdp,expression)=>createVerifierRuntime.loadScript(context,expression,{filename:'browser-extra:observed-acceptance-state'});
 const helperRuntime=createVerifierRuntime({cdp:{},console:{log(){}},assert,evalValue:evaluate,selectResponseFile:async(_cdp,text)=>assert.deepEqual(JSON.parse(text),response),click:async(_cdp,selector)=>{clicks.push(selector);if(selector==='#accept-proposal'){await app.ui.beginAcceptance();confirmationShown=Boolean(app.ui.pendingConfirmation());}else if(selector==='#accept-replacement')await app.ui.confirmReplacement();else assert.equal(selector,'#process-response-file');},waitExpr:async(_cdp,expression)=>{const value=await evaluate(_cdp,expression);if(!value)throw new Error('BROWSER_ACCEPTANCE_CONFIRMATION_ORACLE: the verifier waited for a commit while the required confirmation remained unanswered.');return value;}});
 const start=helperSource.indexOf('  const acceptProofResponse=async(response)=>'),end=helperSource.indexOf('  const reviewRecords=',start);assert.ok(start>=0&&end>start);
 createVerifierRuntime.loadScript(helperRuntime,helperSource.slice(start,end)+'\nglobalThis.acceptProof=acceptProofResponse;',{filename:'verify-browser-extra.mjs:actual-acceptance-helper'});
 const before=app.saved(),beforeSha256=hash.sha256Value(before),beforeCount=before.projectData.acceptedChanges.length,impact=ingestion.acceptanceImpact(prepared.project,prepared.proposal.proposalId);
 try{await helperRuntime.acceptProof(response);}catch(error){
  if(app.ui.pendingConfirmation()){
   assert.equal(hash.sha256Value(app.saved()),beforeSha256,'BROWSER_ACCEPTANCE_ATOMICITY_ORACLE: unanswered confirmation changed saved state.');
   assert.equal(app.saved().projectData.acceptedChanges.length,beforeCount,'The unanswered replacement changed accepted progress.');
   if(!fault)console.error(JSON.stringify({caseId:'BROWSER_ACCEPTANCE_CONFIRMATION_ORACLE',stage:response.stage,operation:response.operation,requiresConfirmation:confirmationShown,semanticImpactRequiresConfirmation:impact.requiresConfirmation,confirmationImpact:app.ui.pendingConfirmation()?.impact,clicks,acceptedProgressPreserved:true,actual:'The verifier stopped with the production in-page confirmation unanswered.'}));
  }
  throw error;
 }
 assert.equal(confirmationShown,requiresConfirmation,'BROWSER_ACCEPTANCE_REQUIRED_CONFIRMATION_ORACLE: the fixture must exercise its specified confirmation boundary.');
 assert.equal(app.saved().projectData.acceptedChanges.length,beforeCount+1,'BROWSER_ACCEPTANCE_CONFIRMATION_ORACLE: acceptance must commit once.');
 assert.equal(clicks.filter(selector=>selector==='#accept-replacement').length,Number(confirmationShown),'BROWSER_ACCEPTANCE_CONFIRMATION_ORACLE: operate exactly the required confirmation.');
 if(!fault)browserAcceptanceCases.push({caseId:'browser-helper-'+response.stage+'-'+response.operation,result:'PASS',requiresConfirmation:confirmationShown,semanticImpactRequiresConfirmation:impact.requiresConfirmation,clicks});
}

// An orphaned historical audit row is not a live saved-instruction attempt.
// Opening a backup may recalculate its old display without rewriting its audit projection.
{
  const p=core.createBlankState('JOB-ORPHAN-RESPONSE-AUDIT');engine.ensureShape(p);engine.recalculate(p);
  p.projectData.rawResponses.push({rawResponseId:'RAW-OLD-PROJECTION',stage:1,completeRawResponse:'Exact original AUDIT-TAIL'});
  engine.recalculate(p);const before=hash.sha256Value(p);
  assert.equal(ingestion.prepareStageContinuation(p,{stage:1,preview:true}),null,'An orphaned audit record requested a new live instruction.');
  assert.equal(ingestion.prepareStageContinuation(p,{stage:1}),null,'An orphaned audit record changed the saved backup projection.');
  assert.equal(hash.sha256Value(p),before,'Inspecting historical audit data mutated the project.');
}
// Requesting another review preserves accepted progress until its response is
// validated and accepted; the pending operation remains separately actionable.
for(const [stage,operation] of [[1,'SEMANTIC_CHALLENGE'],[2,'SEARCH_ADEQUACY_REVIEW'],[3,'SEMANTIC_CHALLENGE'],[4,'DISPOSITION_CHALLENGE'],[4,'ATOMICITY_CHALLENGE']]){
  let p=stage04AcceptanceFixture(runtime,'JOB-REQUESTED-REVIEW-'+stage+'-'+operation);
  if(stage===4)p=acceptStage04DispositionChallenge(runtime,accept(prepare(p,4,'COMPLETE',prompt=>stage04AcceptanceEnvelope(runtime,p,prompt))));
  assert.equal(p.stages[stage].gate.complete,true);
  const completedBefore=Object.values(p.stages).map(row=>row.status),before=hash.sha256Value(p),preview=engine.preparePromptContext(p,stage,{operation},{preview:true});
  prompts.buildPromptRecord(stage,preview.project,preview.options);
  assert.equal(hash.sha256Value(p),before,'Review preview mutated accepted work.');
  const saved=prompts.reserveAndBuildPromptRecord(p,stage,{operation}).prompt;
  assert.equal(p.stages[stage].gate.complete,true,`REVIEW_REQUEST_PROGRESS_ORACLE: requesting a Stage ${stage} review changed accepted completion.`);
  assert.deepEqual(Object.values(p.stages).map(row=>row.status),completedBefore,'Requesting a review changed existing downstream progress.');
  assert.equal(engine.operationalNextAction(p,stage).operation,operation);
  assert.equal(ingestion.prepareStageContinuation(p,{stage})?.prompt.instructionId,saved.instructionId,'Recovery replaced the requested review with another instruction.');
}
// The same failed-review rule applies to every operation using this canonical
// family, including source-search reviews before requirement compilation.
for(const result of ['REJECTED','PARTIAL','UNKNOWN','DISAGREED']){
  const sourceReview=accept(prepare(stage04AcceptanceFixture(runtime,'JOB-SOURCE-REVIEW-'+result),2,'SEARCH_ADEQUACY_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'source-review',overrides:{REVIEW_QUESTION:'Was the bounded search sufficient?',FINDING:'A required source category is unresolved.',REASONING:'The governing source category has not been exhausted.',RESULT:result}})]}})));
  assert.equal(sourceReview.stages[2].gate.complete,false,`Stage 02 ${result} review was ignored by its completion gate.`);
  assert.equal(sourceReview.stages[3].status,'NOT STARTED',`Stage 02 ${result} unlocked downstream research.`);
  assert.equal(sourceReview.job.NEXT_REQUIRED_ACTION.operation,'RECONCILE_SOURCE_SEARCH','The blocked source review has no correction route.');
  assert.equal(ingestion.prepareStageContinuation(sourceReview,{stage:2})?.prompt.operation,'RECONCILE_SOURCE_SEARCH','Stage 02 does not save its correction instruction.');
}
for(const [stage,operation] of [[1,'SEMANTIC_CHALLENGE'],[3,'SEMANTIC_CHALLENGE'],[4,'DISPOSITION_CHALLENGE'],[4,'ATOMICITY_CHALLENGE']]){
  let p=stage04AcceptanceFixture(runtime,'JOB-CHALLENGE-'+stage+'-'+operation);
  if(stage===4)p=acceptStage04DispositionChallenge(runtime,accept(prepare(p,4,'COMPLETE',prompt=>stage04AcceptanceEnvelope(runtime,p,prompt))));
  p=accept(prepare(p,stage,operation,()=>({records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'rejected-challenge',overrides:{FINDINGS:'A controlling obligation is unresolved.',DISPOSITION:'REJECTED',REASONING:'The proposed work omits the governing condition.'}})]}})));
  if(stage===1){const change=engine.acceptedChanges(p,1).at(-1);engine.recordStageConfirmation(p,1,true,'The objective is correctly represented; this does not resolve the challenge.','FIXTURE',{acceptedChangeId:change.changeId,inputVersion:p.job.CURRENT_INPUT_VERSION});}
  assert.equal(p.stages[stage].gate.complete,false,`Stage ${stage} ${operation} ignored its rejected challenge.`);
  assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,schema.SEMANTIC_STAGE_OPERATIONS[stage].reconcileOperation,`Stage ${stage} has no challenge correction route.`);
  const policy=schema.SEMANTIC_STAGE_OPERATIONS[stage],finding={records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'resolved-challenge',overrides:{REVIEW_QUESTION:'Was the challenged condition resolved?',FINDING:'The corrected work resolves the condition.',REASONING:'The governing evidence resolves the challenged decision.',RESULT:'ACCEPTED'}})]}};
  p=accept(prepare(p,stage,policy.reconcileOperation,prompt=>stage===4?stage04AcceptanceEnvelope(runtime,p,prompt):{...finding,...(stage===1?{stageData:structuredClone(p.stages[1].agentData)}:{})}));
  assert.equal(p.stages[stage].gate.complete,false,`Stage ${stage} reconciler approved its own correction.`);
  for(const op of policy.reviewOperations){
    assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,op,`Stage ${stage} did not select the next independent challenge.`);
    p=accept(prepare(p,stage,op,()=>({records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'independent-corrected-challenge',overrides:{FINDINGS:'The corrected decisions retain the governing condition.',DISPOSITION:'ACCEPTED',REASONING:'Independent comparison of the revised decisions with their governing source.'}})]}})));
  }
  if(stage===1){const change=engine.acceptedChanges(p,1).at(-1);engine.recordStageConfirmation(p,1,true,'The reviewed objective and deliverable match the represented intent.','FIXTURE',{acceptedChangeId:change.changeId,inputVersion:p.job.CURRENT_INPUT_VERSION});}
  assert.equal(p.stages[stage].gate.complete,true,`Stage ${stage} correction cannot finish after independent review.`);
  assert(p.projectData.semanticChallenges.some(r=>r.DISPOSITION==='REJECTED'&&r.active===false),'Correction erased the original challenge.');
  if(stage===1){p=accept(prepare(p,1,'COMPLETE',()=>({stageData:{...p.stages[1].agentData,EXACT_DELIVERABLE_REQUESTED:'Revised one-page checklist.'}})));const change=engine.acceptedChanges(p,1).at(-1);engine.recordStageConfirmation(p,1,true,'The revised deliverable matches the requested intent.','FIXTURE',{acceptedChangeId:change.changeId,inputVersion:p.job.CURRENT_INPUT_VERSION});assert.equal(p.stages[1].gate.complete,false,'An earlier challenge approved a new authored intake merely because its author context was reused.');assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,'SEMANTIC_CHALLENGE');}
}
const sourceSearchCompletionObservations=[];
// Specification 8.3: an accepted bounded search defines all nine unconditional
// semantic components. Jurisdiction is conditional; arrays have no invented
// minimum cardinality. This literal oracle comes from the controlling text.
{
  const required=['PROJECT_SCOPE','SOURCE_CLASSES_CONSIDERED','LOCATIONS_AND_REPOSITORIES','QUERIES_OR_STRATEGIES','DATE_OR_VERSION_CUTOFF','EXCLUSIONS','ACCESS_LIMITATIONS','ADEQUACY_RATIONALE','UNRESOLVED_DISCOVERY_RISK'];
  const base=stage01AcceptanceFixture(runtime,'JOB-SEARCH-CONTRACT-COMPONENTS'),stageData={AUTHORITY_HIERARCHY:'No external authority applies to the controlled fixture.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'The closed fixture input universe and supplied references were inspected.'};
  const omitted=[];
  for(const name of required){
    const proposal=boundedSearchProposal(schema);delete proposal.fields[name];
    const prepared=prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:[proposal]}}));
    assert.equal(prepared.validation.valid,false,'SOURCE_SEARCH_MISSING_COMPONENT_ORACLE: omitted '+name+' was accepted.');
    assert(prepared.validation.issues.some(problem=>problem.code==='MISSING_REQUIRED_FIELD'&&problem.path==='/records/sourceSearchContracts/0/fields/'+name),'SOURCE_SEARCH_MISSING_COMPONENT_REASON_ORACLE: '+name+' '+JSON.stringify(prepared.validation.issues));
    assert.equal(engine.recordsForCurrentScope(prepared.project,'sourceSearchContracts').length,0,'Invalid search changed accepted state.');
    assert.equal(prepared.project.projectData.rawResponses.at(-1).completeRawResponse,prepared.text,'Rejected partial search draft bytes were lost.');
    omitted.push(name);
  }
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.required-components',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Actual reserved Stage02 response validation before canonical acceptance; raw draft retention',expected:{rejectedMissingComponents:required,acceptedRecords:0},observed:{rejectedMissingComponents:omitted,acceptedRecords:0},passed:true,violation:'INCOMPLETE_ACCEPTED_SOURCE_SEARCH_CONTRACT',accepted:false});
  for(const name of ['SOURCE_CLASSES_CONSIDERED','LOCATIONS_AND_REPOSITORIES','QUERIES_OR_STRATEGIES','EXCLUSIONS','ACCESS_LIMITATIONS']){
    const proposal=boundedSearchProposal(schema);proposal.fields[name]=[];
    const prepared=prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:[proposal]}}));
    assert.equal(prepared.validation.valid,true,'SOURCE_SEARCH_ARRAY_CARDINALITY_ORACLE: declared typed empty '+name+' was rejected: '+JSON.stringify(prepared.validation.issues));
  }
  for(const value of [null,'',{},[]]){
    const proposal=boundedSearchProposal(schema);proposal.fields.JURISDICTION_OR_SYSTEM_SCOPE=value;
    const prepared=prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:[proposal]}}));
    assert.equal(prepared.validation.valid,false,'SOURCE_SEARCH_CONDITIONAL_TYPE_ORACLE: malformed supplied jurisdiction was accepted.');
    assert(prepared.validation.issues.some(problem=>problem.path==='/records/sourceSearchContracts/0/fields/JURISDICTION_OR_SYSTEM_SCOPE'),'Malformed supplied jurisdiction was rejected for an unrelated reason.');
  }
  const complete=boundedSearchProposal(schema);complete.fields.EXCLUSIONS=[];complete.fields.ACCESS_LIMITATIONS=[];delete complete.fields.JURISDICTION_OR_SYSTEM_SCOPE;
  complete.fields.ADEQUACY_RATIONALE='All seven source classes and supplied references were considered within this explicitly closed hermetic fixture. No legal jurisdiction or external system applies to this fixture scope. Every registered location and candidate disposition is accounted for; there are no exclusions, inaccessible locations, or material residual risk. Independent review must assess these fixture claims.';
  const emitted=prompts.reserveAndBuildPromptRecord(structuredClone(base),2,{operation:'COMPLETE'}).prompt;
  const descriptorText=emitted.prompt.split('RESPONSE CONTRACT DEFINITIONS\n')[1].split('\n\nEND HASHED INSTRUCTION BODY')[0],descriptor=JSON.parse(descriptorText);
  assert.deepEqual(descriptor.records.sourceSearchContracts.requiredAgentFields,required,'SOURCE_SEARCH_FINAL_DESCRIPTOR_ORACLE: emitted requiredness differs from controlling components.');
  assert.equal(emitted.contractSha256,hash.sha256Value(descriptor),'The final required contract is not bound to the existing instruction identity.');
  assert(emitted.prompt.includes('Include JURISDICTION_OR_SYSTEM_SCOPE where applicable; when supplied it must be a nonempty string.'),'Conditional jurisdiction instructions were not delivered.');
  assert(emitted.prompt.includes('no exclusions or access limitations are represented by [], not by omitting the component.'),'Empty-array contract instructions were not delivered.');
  // Specification 8.3 (line 686): the versioned source-class checklist derives from
  // the closed generic class set, and the contract declares six stopping criteria.
  // These literals come from the controlling text, not from the producer. The
  // reviewer and reconciliation instructions are checked by verify-stage-prompts-complete.mjs.
  const controllingSourceClasses=['governing law and regulation','standards and specifications','controlling contracts and prior agreements','authoritative technical documentation','official registries and databases','scholarly and measurement literature','project-supplied references'],controllingStoppingCriteria=['every registered location searched','query saturation, meaning no new candidate source in the final registered query round','authority-chain closure, meaning every authority cited by an accepted controlling source received a disposition','the declared date or version cutoff','a disposition for every inaccessible location','the residual-risk statement'],checklist=schema.SOURCE_SEARCH_CHECKLIST;
  assert(checklist&&Object.isFrozen(checklist)&&Object.isFrozen(checklist.sourceClasses)&&Object.isFrozen(checklist.stoppingCriteria),'SOURCE_SEARCH_CHECKLIST_CONSTANT_ORACLE: the published checklist is absent or mutable.');
  assert.equal(checklist.version,'closed-loop-source-search-checklist/1','SOURCE_SEARCH_CHECKLIST_VERSION_ORACLE');
  assert.deepEqual([...checklist.sourceClasses],controllingSourceClasses,'SOURCE_SEARCH_CHECKLIST_CLASSES_ORACLE: published classes differ from the closed generic class set.');
  assert.deepEqual([...checklist.stoppingCriteria],controllingStoppingCriteria,'SOURCE_SEARCH_CHECKLIST_CRITERIA_ORACLE: published stopping criteria differ from the declared six.');
  assert(emitted.prompt.includes('SOURCE-CLASS CHECKLIST AND DECLARED STOPPING CRITERIA — closed-loop-source-search-checklist/1'),'SOURCE_SEARCH_CHECKLIST_DELIVERY_ORACLE: the Stage 02 instruction does not name the versioned checklist.');
  for(const name of [...controllingSourceClasses,...controllingStoppingCriteria])assert(emitted.prompt.includes(name),'SOURCE_SEARCH_CHECKLIST_DELIVERY_ORACLE: the Stage 02 instruction omits '+name);
  assert(emitted.prompt.includes('independent SEARCH_ADEQUACY_REVIEW checks every class and every criterion by name before ACCEPTED'),'SOURCE_SEARCH_CHECKLIST_REVIEW_ORACLE');
  // Prose guidance only: an accepted contract is not refused for its class list.
  assert.deepEqual(schema.sourceSearchContractIssues({...boundedSearchProposal(schema).fields,SOURCE_CLASSES_CONSIDERED:['a class outside the checklist']}),[],'SOURCE_SEARCH_CHECKLIST_NO_NEW_REFUSAL_ORACLE');
  let p=accept(prepare(structuredClone(base),2,'COMPLETE',()=>({stageData,records:{sourceSearchContracts:[complete]}})));
  registerFixtureSourceSearchCapability(runtime,p);
  const review=()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'complete-contract-review',overrides:{REVIEW_QUESTION:'Does the exact closed fixture contract define and evidence an adequate executed search?',FINDING:'The complete hermetic fixture contract is adequate; no jurisdiction or external system applies.',REASONING:'Independently checked actual scope, all declared classes and locations, query/cutoff observations, candidate dispositions, the explicit no-jurisdiction basis, empty exclusions/access limitations and residual risk against the exact current contract and registered performer report. This is synthetic external-claim evidence, not live external-source execution.',RESULT:'ACCEPTED'}})]}});
  p=accept(prepare(p,2,'SEARCH_ADEQUACY_REVIEW',review));
  assert.equal(engine.gate(2,p).complete,true,'SOURCE_SEARCH_COMPLETE_CONTROL_ORACLE: complete conditionally scoped contract did not progress.');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.conditional-empty-control',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Actual accepted contract, exact performer registration, independent review and completion; emitted bound descriptor',expected:{complete:true,optionalJurisdictionOmitted:true,emptyArraysAllowed:true,requiredAgentFields:required},observed:{complete:engine.gate(2,p).complete,optionalJurisdictionOmitted:true,emptyArraysAllowed:true,requiredAgentFields:descriptor.records.sourceSearchContracts.requiredAgentFields},passed:true});
  // Model a retained legacy canonical record, then independently re-bind its
  // actual current evidence/capability and review. Staleness must not be the
  // reason the deterministic component obligation blocks completion.
  const legacy=structuredClone(p),contract=engine.recordsForCurrentScope(legacy,'sourceSearchContracts').at(-1);
  delete contract.fields.SOURCE_CLASSES_CONSIDERED;delete contract.SOURCE_CLASSES_CONSIDERED;engine.refreshRecordHashes(contract,'sourceSearchContracts');
  registerFixtureSourceSearchCapability(runtime,legacy);
  const reviewed=accept(prepare(legacy,2,'SEARCH_ADEQUACY_REVIEW',review)),actual=engine.gate(2,reviewed),capability=engine.sourceSearchCapabilityState(reviewed,engine.recordsForCurrentScope(reviewed,'sourceSearchContracts').at(-1));
  assert.equal(actual.complete,false,'SOURCE_SEARCH_RETAINED_COMPONENT_ORACLE: current reviewed legacy contract completed without a required component.');
  assert(actual.reasons.some(reason=>reason.includes('SOURCE_CLASSES_CONSIDERED')&&reason.includes('required')),'SOURCE_SEARCH_RETAINED_COMPONENT_REASON_ORACLE: '+JSON.stringify(actual.reasons));
  assert.deepEqual(capability.reasons,['SOURCE_CLASSES_CONSIDERED is required in the accepted source search contract.'],'SOURCE_SEARCH_RETAINED_CURRENT_BINDING_ORACLE: stale capability/report authority masked the component violation.');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.retained-component',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Retained canonical source search plus freshly bound actual capability and independent review',expected:{complete:false,reasons:['SOURCE_CLASSES_CONSIDERED is required in the accepted source search contract.']},observed:{complete:actual.complete,reasons:capability.reasons},passed:true,violation:'INCOMPLETE_RETAINED_SOURCE_SEARCH_CONTRACT',accepted:false});
}

{
  let p=stage01AcceptanceFixture(runtime,'JOB-MISSING-BOUNDED-SEARCH');
  p=accept(prepare(p,2,'COMPLETE',()=>({stageData:{AUTHORITY_HIERARCHY:'No external authority applies.',KNOWN_CONTROLLING_SOURCES_EXAMINED:'The actor claims no external source applies.'}})));
  const missing=engine.gate(2,p);
  assert.equal(missing.complete,false,'SOURCE_SEARCH_CONTRACT_COMPLETION_ORACLE: no-source assertion completed without a bounded search contract.');
  assert(missing.reasons.some(reason=>reason.includes('source search contract')),'SOURCE_SEARCH_CONTRACT_REASON_ORACLE');
  assert.equal(engine.operationalNextAction(p,2).operation,'COMPLETE','Missing contract must return to authoring before independent review.');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.missing',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Current reserved Stage02 response acceptance and completion gate',expected:{complete:false},observed:{complete:missing.complete},passed:true,violation:'STAGE02_COMPLETION_WITHOUT_BOUNDED_SEARCH',accepted:false});
  p=accept(prepare(p,2,'COMPLETE',()=>({stageData:structuredClone(p.stages[2].agentData),records:{sourceSearchContracts:[boundedSearchProposal(schema)]}})));
  const unsupported=engine.gate(2,p);assert.equal(unsupported.complete,false,'SOURCE_SEARCH_PERFORMER_ORACLE: a search without registered performer/capability completed.');assert.equal(engine.operationalNextAction(p,2).actionType,'REGISTER_SOURCE_SEARCH_CAPABILITY');
  const contract=engine.recordsForCurrentScope(p,'sourceSearchContracts').at(-1);assert.deepEqual(engine.recordValue(contract,'EXECUTION_EVIDENCE_IDS'),contract.evidenceRefs,'SOURCE_SEARCH_EXECUTION_EVIDENCE_ORACLE: application must resolve exact canonical evidence IDs.');assert.equal(engine.recordValue(contract,'SEARCH_PERFORMER_CAPABILITY_ID'),'UNKNOWN');
  const unsupportedReview=accept(prepare(structuredClone(p),2,'SEARCH_ADEQUACY_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'unsupported-review',overrides:{REVIEW_QUESTION:'Is this claimed search adequate?',FINDING:'The agent claims the search is complete.',REASONING:'This deliberately accepted semantic fixture must not waive missing registered capability.',RESULT:'ACCEPTED'}})]}})));
  assert.equal(engine.gate(2,unsupportedReview).complete,false,'SOURCE_SEARCH_BOUND_CAPABILITY_ORACLE: accepted independent review waived missing registered performer/capability.');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.missing-after-review',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Accepted current independently bound review and actual Stage02 completion consumer',expected:{complete:false,capabilityId:'UNKNOWN'},observed:{complete:engine.gate(2,unsupportedReview).complete,capabilityId:engine.recordValue(engine.recordsForCurrentScope(unsupportedReview,'sourceSearchContracts').at(-1),'SEARCH_PERFORMER_CAPABILITY_ID')},passed:true,violation:'SOURCE_SEARCH_COMPLETION_WITHOUT_REGISTERED_PERFORMER',accepted:false});
  registerFixtureSourceSearchCapability(runtime,p,{checks:{route:'UNKNOWN'}});assert.equal(engine.sourceSearchCapabilityState(p,engine.recordsForCurrentScope(p,'sourceSearchContracts').at(-1)).complete,false,'SOURCE_SEARCH_UNKNOWN_ROUTE_ORACLE');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.unknown-route',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Registered current source-search capability conjunction',expected:{ready:false},observed:{ready:engine.sourceSearchCapabilityState(p,engine.recordsForCurrentScope(p,'sourceSearchContracts').at(-1)).complete},passed:true,violation:'UNKNOWN_SOURCE_SEARCH_ROUTE',accepted:false});
  registerFixtureSourceSearchCapability(runtime,p);
  const unreviewed=engine.gate(2,p);assert.equal(unreviewed.complete,false,'Unreviewed source search completed.');assert.equal(engine.operationalNextAction(p,2).operation,'SEARCH_ADEQUACY_REVIEW');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.unreviewed',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:608'],boundary:'Current authored search contract completion gate',expected:{complete:false},observed:{complete:unreviewed.complete},passed:true,violation:'STAGE02_COMPLETION_WITHOUT_CURRENT_ADEQUACY_REVIEW',accepted:false});
  p=accept(prepare(p,2,'SEARCH_ADEQUACY_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'search-adequacy',overrides:{REVIEW_QUESTION:'Is the executed closed fixture search adequate?',FINDING:'No applicable external source remains.',REASONING:'Every declared location, stopping criterion and candidate disposition is accounted for without residual risk.',RESULT:'ACCEPTED'}})]}})));
  const reviewed=engine.gate(2,p);assert.equal(reviewed.complete,true,'Current independently reviewed bounded no-source search did not complete.');
  const bound=engine.recordsForCurrentScope(p,'sourceSearchContracts').at(-1),capability=engine.recordsForCurrentScope(p,'externalCapabilities').find(row=>engine.recordId(row,'externalCapabilities')===engine.recordValue(bound,'SEARCH_PERFORMER_CAPABILITY_ID')),basis=JSON.parse(engine.recordValue(capability,'VERIFICATION_BASIS'));
  assert.equal(basis.retention,'CANONICAL_UTF8_REPORT');assert.notEqual(engine.recordValue(bound,'SEARCH_PERFORMER_CAPABILITY_ID'),p.projectData.generatedPrompts.at(-1).contextManifest.semanticReviewBinding.authorContextId);
  const manifest=engine.recordsForCurrentScope(p,'environmentManifests').find(row=>engine.recordId(row,'environmentManifests')===engine.recordValue(capability,'ENVIRONMENT_MANIFEST_ID'));assert.equal(engine.recordValue(manifest,'EVIDENCE_BASES').epistemicBasis,'OPERATOR_CONFIRMED_EXTERNAL_CLAIM');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.bound-evidence',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Actual canonical execution evidence and registered operator-confirmed performer/capability writer',expected:{evidenceIdsMatch:true,capabilityRegistered:true,retention:'CANONICAL_UTF8_REPORT',basis:'OPERATOR_CONFIRMED_EXTERNAL_CLAIM'},observed:{evidenceIdsMatch:hash.stableStringify(engine.recordValue(bound,'EXECUTION_EVIDENCE_IDS'))===hash.stableStringify(bound.evidenceRefs),capabilityRegistered:capability.source==='EXTERNAL_CAPABILITY_REGISTRATION',retention:basis.retention,basis:engine.recordValue(manifest,'EVIDENCE_BASES').epistemicBasis},passed:true});
  // The complete operator journey is allowed to run for 330 minutes. Its
  // positive synthetic source-search claim must remain current throughout that
  // bounded fixture lifetime, while the real validator must reject at expiry.
  // Execute the serialized helper in the same VM shape used by browser callers;
  // the controlled clock changes only time, not identities, evidence or gates.
  const declaredJourneyBudgets=[...fs.readFileSync('.github/workflows/pages.yml','utf8').matchAll(/run_browser_verifier verify-complete-operator-journey\.mjs (\d+)m/g)].map(match=>Number(match[1])*60000);
  assert(declaredJourneyBudgets.length>0,'SOURCE_SEARCH_FIXTURE_HORIZON_ORACLE: the existing full journey must declare its hard bound.');
  const fixtureHorizon=Math.max(...declaredJourneyBudgets),registeredCapability=engine.recordsForCurrentScope(p,'externalCapabilities').at(-1),registeredEnvironment=engine.recordsForCurrentScope(p,'environmentManifests').find(row=>engine.recordId(row,'environmentManifests')===engine.recordValue(registeredCapability,'ENVIRONMENT_MANIFEST_ID')),registeredReport=engine.recordValue(registeredEnvironment,'EXTERNAL_CLAIMS'),issuedAt=Date.parse(registeredReport.observedAt)+1000;
  let fixtureTime=issuedAt;
  const clockRuntime=createVerifierRuntime({dispatchEvent:()=>true,Event:globalThis.Event,Date:class extends Date{constructor(...args){super(...(args.length?args:[fixtureTime]));}static now(){return fixtureTime;}}});
  for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(clockRuntime,fs.readFileSync(file,'utf8'),{filename:'fixture-lease:'+file});
  createVerifierRuntime.loadScript(clockRuntime,'globalThis.leaseProject=JSON.parse('+JSON.stringify(JSON.stringify(p))+');'+registerFixtureSourceSearchCapability.toString()+';globalThis.leaseReport=registerFixtureSourceSearchCapability({engine:closedLoopWorkflowEngine},leaseProject,{register:false});',{filename:'test-fixtures.mjs:serialized-source-search-capability'});
  assert.equal(createVerifierRuntime.loadScript(clockRuntime,'closedLoopHash.sha256Value(leaseReport)',{filename:'fixture-lease:exact-issued-report'}),hash.sha256Value(registeredReport),'SOURCE_SEARCH_FIXTURE_REPORT_IDENTITY_ORACLE: the serialized positive report must equal the actual registered claim governing Stage02.');
  const leaseProbe=instant=>{fixtureTime=instant;return JSON.parse(createVerifierRuntime.loadScript(clockRuntime,`(()=>{const engine=closedLoopWorkflowEngine,contract=engine.recordsForCurrentScope(leaseProject,'sourceSearchContracts').at(-1);let validated=false,error=null;try{engine.validateExternalCapabilityEvidence(leaseProject,leaseReport);validated=true;}catch(failure){error=failure.message;}const capability=engine.sourceSearchCapabilityState(leaseProject,contract),gate=engine.gate(2,leaseProject);return JSON.stringify({validated,error,capability,gate});})()`,{filename:'fixture-lease:real-validation-and-completion'}));};
  const initial=leaseProbe(issuedAt);assert.equal(initial.validated,true,'SOURCE_SEARCH_FIXTURE_CURRENT_ORACLE: the genuine positive fixture claim must validate when issued.');assert.equal(initial.capability.complete,true,'SOURCE_SEARCH_FIXTURE_CURRENT_ORACLE: the registered exact claim is not current.');assert.equal(initial.gate.complete,true,'SOURCE_SEARCH_FIXTURE_CURRENT_ORACLE: the accepted independent search must initially complete.');
  for(const elapsed of [fixtureHorizon/2+60000,fixtureHorizon-1]){const observed=leaseProbe(issuedAt+elapsed);assert.equal(observed.validated,true,'SOURCE_SEARCH_FIXTURE_HORIZON_ORACLE: a positive synthetic search claim expired inside the declared full-journey hard bound. '+observed.error);assert.equal(observed.capability.complete,true,'SOURCE_SEARCH_FIXTURE_HORIZON_ORACLE: registered performer expired inside the declared fixture horizon.');assert.equal(observed.gate.complete,true,'SOURCE_SEARCH_FIXTURE_HORIZON_ORACLE: elapsed fixture time invalidated accepted source-search completion before the declared hard bound.');sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.fixture-horizon-'+elapsed,requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:2193','specification/closed-loop-reliability-controlling-implementation-specification.txt:2646'],boundary:'Serialized authoritative synthetic fixture helper, real external capability validator and accepted Stage02 completion under a controlled VM clock',expected:{withinDeclaredHardBound:true,validated:true,capabilityComplete:true,stageComplete:true},observed:{elapsedMs:elapsed,declaredHardBoundMs:fixtureHorizon,validated:observed.validated,capabilityComplete:observed.capability.complete,stageComplete:observed.gate.complete},passed:true});}
  const expiry=Date.parse(createVerifierRuntime.loadScript(clockRuntime,'leaseReport.validUntil',{filename:'fixture-lease:exact-expiry'}));
  for(const instant of [expiry,expiry+1]){const observed=leaseProbe(instant);assert.equal(observed.validated,false,'SOURCE_SEARCH_FIXTURE_EXPIRY_ORACLE: production accepted the fixture report at or after its actual expiry.');assert.match(observed.error,/past observation time and a future expiry time/,'SOURCE_SEARCH_FIXTURE_EXPIRY_ORACLE: rejection must identify the expiry condition.');assert.equal(observed.capability.complete,false,'SOURCE_SEARCH_FIXTURE_EXPIRY_ORACLE: expired registered capability passed.');assert.equal(observed.gate.complete,false,'SOURCE_SEARCH_FIXTURE_EXPIRY_ORACLE: expired required capability completed Stage02.');assert(observed.gate.reasons.some(reason=>reason.includes('Register current source-search performer and capability evidence')),'SOURCE_SEARCH_FIXTURE_EXPIRY_ORACLE: completion must identify missing current capability.');sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.fixture-expiry-'+(instant-expiry),requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:2193','specification/closed-loop-reliability-controlling-implementation-specification.txt:2646'],boundary:'Exact positive fixture expiry boundary through production validator and accepted Stage02 completion',expected:{validated:false,capabilityComplete:false,stageComplete:false},observed:{atOrAfterExpiryMs:instant-expiry,validated:observed.validated,capabilityComplete:observed.capability.complete,stageComplete:observed.gate.complete,reasons:observed.gate.reasons},passed:true,violation:'EXPIRED_REQUIRED_SOURCE_SEARCH_CAPABILITY',accepted:false});}
  const renewed=structuredClone(p);registerFixtureSourceSearchCapability(runtime,renewed);assert.equal(engine.gate(2,renewed).complete,false,'SOURCE_SEARCH_REVIEW_FRESHNESS_ORACLE: registered new capability reused an old adequacy review.');assert.equal(engine.operationalNextAction(renewed,2).operation,'SEARCH_ADEQUACY_REVIEW');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.changed-binding',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:608'],boundary:'Changed actual capability identity versus prior independently reviewed exact contract hash',expected:{complete:false,operation:'SEARCH_ADEQUACY_REVIEW'},observed:{complete:engine.gate(2,renewed).complete,operation:engine.operationalNextAction(renewed,2).operation},passed:true,violation:'REUSED_STALE_SOURCE_SEARCH_APPROVAL',accepted:false});
  for(const corruption of ['canonical-report','operator-authorization']){const broken=structuredClone(p);if(corruption==='canonical-report'){const evidence=broken.projectData.evidenceRecords.find(row=>engine.recordId(row,'evidenceRecords')===basis.evidenceId);evidence.fields.APPLICATION_EVIDENCE_CONTENT+=' ';}else{const decision=broken.projectData.humanDecisions.find(row=>engine.recordId(row,'humanDecisions')===basis.decisionId);decision.fields.VALUE.authorized=false;}
    const actual=engine.gate(2,broken);assert.equal(actual.complete,false,'SOURCE_SEARCH_CURRENT_AUTHORITY_ORACLE: '+corruption);assert.equal(engine.sourceSearchCapabilityState(broken,engine.recordsForCurrentScope(broken,'sourceSearchContracts').at(-1)).complete,false);
    sourceSearchCompletionObservations.push({checkId:'stage02.search-capability.corrupt-'+corruption,requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:606'],boundary:'Current exact retained report and actual operator authority revalidation',expected:{complete:false,ready:false},observed:{complete:actual.complete,ready:engine.sourceSearchCapabilityState(broken,engine.recordsForCurrentScope(broken,'sourceSearchContracts').at(-1)).complete},passed:true,violation:'INVALID_CURRENT_SOURCE_SEARCH_'+corruption.toUpperCase().replaceAll('-','_'),accepted:false});
  }
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.reviewed',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:608'],boundary:'Current independently bound accepted search review completion gate',expected:{complete:true},observed:{complete:reviewed.complete},passed:true});
}

// A bounded search record requires current review authority. Historical author
// prompts without context binding return through authoring; they do not invent
// an independent identity or approve the search during project recovery.
{
  let p=stage04AcceptanceFixture(runtime,'JOB-LEGACY-SOURCE-AUTHOR');
  p=accept(prepare(p,2,'COMPLETE',()=>({stageData:structuredClone(p.stages[2].agentData),records:{sourceSearchContracts:[boundedSearchProposal(schema)]}})));
  registerFixtureSourceSearchCapability(runtime,p);assert.equal(p.stages[2].gate.complete,false);assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,'SEARCH_ADEQUACY_REVIEW');
  p.projectData.generatedPrompts.at(-1).contextManifest.semanticReviewBinding=null;engine.recalculate(p);
  const raw=p.projectData.rawResponses.map(r=>r.completeRawResponse),next=ingestion.prepareStageContinuation(p,{stage:2});
  assert.equal(next.prompt.operation,'COMPLETE');assert.equal(next.prompt.contextManifest.semanticReviewBinding.bindingStatus,'BOUND');
  assert.deepEqual(p.projectData.rawResponses.map(r=>r.completeRawResponse),raw);assert.equal(p.stages[2].gate.complete,false);
}

// A corrected source review must close through another independent review,
// preserving the original failed result and using a distinct reconciler.
{
  let p=stage04AcceptanceFixture(runtime,'JOB-SOURCE-REVIEW-CORRECTION');
  const rows=result=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'source-finding',overrides:{REVIEW_QUESTION:'Is the bounded source search adequate?',FINDING:result==='ACCEPTED'?'The corrected search resolves the identified gap.':'A required search category is missing.',REASONING:'The complete governed scope was compared with the source evidence.',RESULT:result}})]}});
  p=accept(prepare(p,2,'SEARCH_ADEQUACY_REVIEW',()=>rows('REJECTED')));
  const priorReview=p.projectData.semanticReviews.at(-1);
  // A review-only reconciliation supplies no execution evidence for the new
  // source version. Retaining the search declaration must not confer readiness
  // or permit the author to approve that stale evidence through a review flag.
  const preservedRaw=p.projectData.rawResponses.map(raw=>({id:raw.rawResponseId,text:raw.completeRawResponse}));
  const incomplete=accept(prepare(structuredClone(p),2,'RECONCILE_SOURCE_SEARCH',()=>rows('ACCEPTED')));
  assert.equal(engine.gate(2,incomplete).complete,false,'SOURCE_RECONCILIATION_STALE_EVIDENCE_ORACLE: a source search without current execution evidence completed.');
  assert.equal(engine.operationalNextAction(incomplete,2).operation,'COMPLETE','SOURCE_RECONCILIATION_CORRECTION_ROUTE_ORACLE: current execution evidence must be corrected before independent review.');
  assert(incomplete.projectData.semanticReviews.some(review=>review.rawResponseId===priorReview.rawResponseId&&review.RESULT==='REJECTED'),'SOURCE_RECONCILIATION_HISTORY_ORACLE: the rejected search review was lost.');
  assert.deepEqual(preservedRaw.map(raw=>({id:raw.id,text:incomplete.projectData.rawResponses.find(saved=>saved.rawResponseId===raw.id)?.completeRawResponse})),preservedRaw,'SOURCE_RECONCILIATION_HISTORY_ORACLE: the original review and response bytes changed.');
  p=accept(prepare(p,2,'RECONCILE_SOURCE_SEARCH',()=>{const corrected=rows('ACCEPTED');corrected.records.sourceSearchContracts=[boundedSearchProposal(schema)];return corrected;}));
  assert.equal(p.stages[2].gate.complete,false,'Source reconciliation approved itself.');
  const currentSearch=engine.recordsForCurrentScope(p,'sourceSearchContracts');
  assert.equal(currentSearch.length,1,'Reconciliation dropped the bounded search from the current source set.');
  assert.equal(currentSearch[0].scope.sourceSetVersion,p.job.CURRENT_SOURCE_SET_VERSION,'Reconciliation retained stale source-search membership.');
  assert.equal(p.job.NEXT_REQUIRED_ACTION.actionType,'REGISTER_SOURCE_SEARCH_CAPABILITY','SOURCE_RECONCILIATION_READINESS_ORACLE: a changed current source scope must refresh the capability report.');registerFixtureSourceSearchCapability(runtime,p);assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,'SEARCH_ADEQUACY_REVIEW','SOURCE_RECONCILIATION_REVIEW_PICKER_ORACLE: current registered search must route to independent review.');
  sourceSearchCompletionObservations.push({checkId:'stage02.search-contract.reconciliation-current',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:608'],boundary:'Reconciled source-set membership and independent-review continuation',expected:{currentContracts:1,operation:'SEARCH_ADEQUACY_REVIEW'},observed:{currentContracts:currentSearch.length,operation:p.job.NEXT_REQUIRED_ACTION.operation},passed:true});
  const reconciler=p.projectData.generatedPrompts.at(-1).contextManifest.semanticReviewBinding.authorContextId;
  assert.notEqual(reconciler,priorReview.AUTHOR_CONTEXT_ID);assert.notEqual(reconciler,priorReview.REVIEWER_CONTEXT_ID);
  p=accept(prepare(p,2,'SEARCH_ADEQUACY_REVIEW',()=>rows('ACCEPTED')));
  assert.equal(p.stages[2].gate.complete,true,'Corrected source search remains permanently blocked.');
  assert(p.projectData.semanticReviews.some(r=>r.RESULT==='REJECTED'&&r.active===false));
  assert.equal(closedLoopProjectStore.validateProjectIntegrity(p,{verifyDerived:false}).valid,true);
  prompts.reserveAndBuildPromptRecord(p,2,{operation:'SEARCH_ADEQUACY_REVIEW'});
  assert.equal(p.stages[2].gate.complete,true,'REVIEW_REQUEST_PROGRESS_ORACLE: a pending repeated review replaced the accepted approval.');
  assert.equal(engine.operationalNextAction(p,2).operation,'SEARCH_ADEQUACY_REVIEW');
}
const stage04Pending=prepare(author,4,'COMPLETE',prompt=>stage04AcceptanceEnvelope(runtime,author,prompt));
author=acceptStage04DispositionChallenge(runtime,accept(stage04Pending));
const propositionId=engine.recordId(engine.recordsForCurrentScope(author,'propositions')[0],'propositions');
const authorPrepared=prepare(author,5,'COMPLETE',()=>({stageData:{DUPLICATES_REMAINING:'NONE',IMPOSSIBLE_COMBINATIONS:'NONE',UNDEFINED_TERMS:'NONE',CIRCULAR_DEPENDENCIES:'NONE',UNSUPPORTED_REQUIREMENTS:'NONE',APPLICABILITY_UNDETERMINED:'NONE',REQUIREMENTS_WITHOUT_VERIFICATION_PATH:'NONE'},records:{applicabilityRecords:[recordProposal(schema,'applicabilityRecords',{tempKey:'applicability',relationships:{SUBJECT_ID:{recordId:propositionId}},overrides:{PROPOSED_APPLICABILITY:'APPLICABLE',REASONING:'The checklist requirement applies.'}})]}}));
const resolutionAuthorBase=structuredClone(author);
author=accept(authorPrepared);
const semanticReviewSelfApprovalCases=[];
// A requirement-set resolution stays PROPOSED until the Stage 05 independent review bound to it is accepted, which marks it
// RESOLVED, or records a blocking finding, which marks it UNRESOLVED. The author cannot stamp its own resolution RESOLVED.
function resolutionStatusControl(){
 const stageData={DUPLICATES_REMAINING:'NONE',IMPOSSIBLE_COMBINATIONS:'NONE',UNDEFINED_TERMS:'NONE',CIRCULAR_DEPENDENCIES:'NONE',UNSUPPORTED_REQUIREMENTS:'NONE',APPLICABILITY_UNDETERMINED:'NONE',REQUIREMENTS_WITHOUT_VERIFICATION_PATH:'NONE'};
 const withResolution=accept(prepare(structuredClone(resolutionAuthorBase),5,'COMPLETE',()=>({stageData,records:{applicabilityRecords:[recordProposal(schema,'applicabilityRecords',{tempKey:'applicability',relationships:{SUBJECT_ID:{recordId:propositionId}},overrides:{PROPOSED_APPLICABILITY:'APPLICABLE',REASONING:'The checklist requirement applies.'}})],requirementResolutions:[recordProposal(schema,'requirementResolutions',{tempKey:'resolution',overrides:{DEFECT_TYPE:'NONE',RESOLUTION:'No requirement change is needed.'}})]}})));
 const statuses=project=>engine.recordsForCurrentScope(project,'requirementResolutions').map(row=>String(engine.recordValue(row,'STATUS')));
 const reviewed=results=>accept(prepare(structuredClone(withResolution),5,'SEMANTIC_REVIEW',()=>({records:{semanticReviews:results.map((result,index)=>recordProposal(schema,'semanticReviews',{tempKey:`resolution-review-${index}`,overrides:{REVIEW_QUESTION:`Independent question ${index}`,FINDING:`Independent finding ${index}`,REASONING:`Evidence for finding ${index}.`,RESULT:result}}))}})));
 assert.deepEqual(statuses(withResolution),['PROPOSED'],'REQUIREMENT_RESOLUTION_PROPOSED_ORACLE: an authored resolution is not PROPOSED before its independent review.');
 assert.deepEqual(statuses(reviewed(['ACCEPTED','ACCEPTED'])),['RESOLVED'],'REQUIREMENT_RESOLUTION_REVIEWED_ORACLE: an accepted independent review did not mark the resolution RESOLVED.');
 assert.deepEqual(statuses(reviewed(['ACCEPTED','REJECTED'])),['UNRESOLVED'],'REQUIREMENT_RESOLUTION_REVIEWED_ORACLE: a blocking review finding did not mark the resolution UNRESOLVED.');
 // A RESOLVED status the application set must not outlive a later blocking review of the same set. The commit's extraction
 // manifest says the application created the resolution PROPOSED; a resolution stored RESOLVED at commit (the earlier rule,
 // whose manifest records RESOLVED) is kept exactly as before.
 const rereviewed=project=>accept(prepare(structuredClone(project),5,'SEMANTIC_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'resolution-rereview',overrides:{REVIEW_QUESTION:'Independent later question',FINDING:'Independent later finding',REASONING:'Evidence for the later finding.',RESULT:'REJECTED'}})]}})));
 const initialStatusEntry=project=>{const row=engine.recordsForCurrentScope(project,'requirementResolutions')[0];return {row,entries:project.projectData.extractionManifests.flatMap(manifest=>manifest.entries||[]).filter(entry=>entry.canonicalCollection==='requirementResolutions'&&entry.canonicalRecordId===row.id&&entry.canonicalField==='STATUS')};};
 {const {entries}=initialStatusEntry(withResolution);assert.deepEqual(entries.map(entry=>[entry.origin,entry.derivationKey,entry.normalizedValue]),[['APPLICATION_DERIVATION','requirementResolutions.initial.STATUS','PROPOSED']],'REQUIREMENT_RESOLUTION_INITIAL_STATUS_MANIFEST_ORACLE');}
 const appResolved=reviewed(['ACCEPTED','ACCEPTED']);assert.deepEqual(statuses(appResolved),['RESOLVED']);
 const appRereviewed=rereviewed(appResolved);assert.equal(appRereviewed.stages[5].gate.complete,false,'REQUIREMENT_RESOLUTION_REREVIEW_GATE_ORACLE');
 assert.deepEqual(statuses(appRereviewed),['UNRESOLVED'],'REQUIREMENT_RESOLUTION_REREVIEW_ORACLE: a later blocking review of the same set left an application-set RESOLVED status in place.');
 const legacy=structuredClone(withResolution);{const {row,entries}=initialStatusEntry(legacy);entries[0].normalizedValue='RESOLVED';row.fields.STATUS='RESOLVED';row.STATUS='RESOLVED';engine.refreshRecordHashes(row,'requirementResolutions');}
 const legacyResolved=accept(prepare(structuredClone(legacy),5,'SEMANTIC_REVIEW',()=>({records:{semanticReviews:['ACCEPTED','ACCEPTED'].map((result,index)=>recordProposal(schema,'semanticReviews',{tempKey:`legacy-resolution-review-${index}`,overrides:{REVIEW_QUESTION:`Independent question ${index}`,FINDING:`Independent finding ${index}`,REASONING:`Evidence for finding ${index}.`,RESULT:result}}))}})));
 assert.deepEqual(statuses(legacyResolved),['RESOLVED']);const legacyRereviewed=rereviewed(legacyResolved);assert.equal(legacyRereviewed.stages[5].gate.complete,false,'REQUIREMENT_RESOLUTION_LEGACY_GATE_ORACLE');
 assert.deepEqual(statuses(legacyRereviewed),['RESOLVED'],'REQUIREMENT_RESOLUTION_LEGACY_KEPT_ORACLE: a resolution stored RESOLVED at commit was rewritten.');
}
{
  const self=structuredClone(author),basis=engine.semanticReviewBasis(self,5),before=hash.sha256Value(self),promptCount=self.projectData.generatedPrompts.length,reservationCount=self.projectData.operationReservations.length;
  assert(basis.authorContextId,'SEMANTIC_REVIEW_SELF_APPROVAL_SETUP_ORACLE: accepted author context is missing.');
  assert.throws(()=>prompts.reserveAndBuildPromptRecord(self,5,{operation:'SEMANTIC_REVIEW',reviewerContextId:basis.authorContextId}),error=>error.message==='Semantic reviewer context is not a current application-registered reviewer context.','SEMANTIC_REVIEW_SELF_APPROVAL_REJECTION_ORACLE: the author context reserved its own semantic review.');
  assert.equal(hash.sha256Value(self),before,'SEMANTIC_REVIEW_SELF_APPROVAL_ATOMICITY_ORACLE: refusal changed canonical project state.');
  assert.equal(self.projectData.generatedPrompts.length,promptCount,'SEMANTIC_REVIEW_SELF_APPROVAL_ATOMICITY_ORACLE: refusal retained a generated prompt.');
  assert.equal(self.projectData.operationReservations.length,reservationCount,'SEMANTIC_REVIEW_SELF_APPROVAL_ATOMICITY_ORACLE: refusal retained an operation reservation.');
  semanticReviewSelfApprovalCases.push({caseId:'same-author-reviewer-context-rejected-before-proposal',status:'PASS',canonicalStateUnchanged:true,promptCreated:false,reservationCreated:false});
}
function review(results){return prepare(structuredClone(author),5,'SEMANTIC_REVIEW',()=>({records:{semanticReviews:results.map((result,index)=>recordProposal(schema,'semanticReviews',{tempKey:`review-${index}`,overrides:{REVIEW_QUESTION:`Independent question ${index}`,FINDING:`Independent finding ${index}`,REASONING:`Evidence for finding ${index}.`,RESULT:result}}))}}));}
function completeSelfApprovalControl(project){
 const acceptedReviews=engine.recordsForCurrentScope(project,'semanticReviews').filter(row=>Number(row.stage)===5&&engine.recordValue(row,'RESULT')==='ACCEPTED');
 assert.equal(acceptedReviews.length,2,'SEMANTIC_REVIEW_DISTINCT_REVIEWER_CONTROL_ORACLE: exact accepted review population changed.');
 assert(acceptedReviews.every(row=>engine.recordValue(row,'AUTHOR_CONTEXT_ID')&&engine.recordValue(row,'AUTHOR_CONTEXT_ID')!==engine.recordValue(row,'REVIEWER_CONTEXT_ID')&&engine.recordValue(row,'INDEPENDENCE_DETERMINATION')==='APPLICATION_ESTABLISHED'),'SEMANTIC_REVIEW_DISTINCT_REVIEWER_CONTROL_ORACLE: accepted review reused its author context.');
 // The record shows the one independence basis the application observed for these stages, reviewer and author
 // session distinctness, and marks every other dimension UNKNOWN instead of an empty list beside APPLICATION_ESTABLISHED.
 const observedBasisOnly=row=>{const dimensions=JSON.parse(JSON.stringify(engine.recordValue(row,'INDEPENDENCE_DIMENSIONS')??null));return Array.isArray(dimensions)&&dimensions.length===7&&new Set(dimensions.map(item=>item.dimension)).size===7&&dimensions[0].dimension==='APPLICATION_SESSION_DISTINCTNESS'&&dimensions[0].basis===engine.recordValue(row,'INDEPENDENCE_DETERMINATION')&&JSON.stringify(dimensions[0].evidence)===JSON.stringify([engine.recordValue(row,'REVIEWER_CONTEXT_ID'),engine.recordValue(row,'AUTHOR_CONTEXT_ID')])&&dimensions.slice(1).every(item=>item.basis==='UNKNOWN'&&item.required===false&&item.evidence.length===0&&item.limitation==='Not evaluated for this review stage.');};
 assert(acceptedReviews.every(observedBasisOnly),'SEMANTIC_REVIEW_INDEPENDENCE_BASIS_ORACLE: an accepted review does not show its observed basis with every other dimension UNKNOWN.');
 {const emptied=structuredClone(acceptedReviews[0]);emptied.fields.INDEPENDENCE_DIMENSIONS=[];emptied.INDEPENDENCE_DIMENSIONS=[];assert.equal(observedBasisOnly(emptied),false,'SEMANTIC_REVIEW_INDEPENDENCE_BASIS_INTENDED_FAULT_ORACLE');}
 semanticReviewSelfApprovalCases.push({caseId:'distinct-reviewer-approval-completes-stage',status:'PASS',acceptedReviewCount:acceptedReviews.length,applicationEstablished:true,stageComplete:project.stages[5].gate.complete});
 return {checkId:'semantic-review.self-approval-rejected',passed:true,cases:semanticReviewSelfApprovalCases,boundary:'Production Stage05 author reservation and acceptance, same-context review reservation refusal before proposal creation with unchanged canonical state, then distinct application-registered reviewer proposal, acceptance and completion. Synthetic actor contexts; no external provider independence or browser claim.'};
}
if(process.argv.includes('--self-approval-only')){resolutionStatusControl();const focused=accept(review(['ACCEPTED','ACCEPTED']));assert.equal(focused.stages[5].gate.complete,true,'A complete valid independent review no longer passes.');console.log(JSON.stringify({semanticReviewAcceptance:'PASS',semanticReviewSelfApproval:completeSelfApprovalControl(focused)}));process.exit(0);}

resolutionStatusControl();

// Execute the real UI acceptance handler with the production engine/ingestor.
// IndexedDB behavior remains covered by the existing local/deployed browser suite.
function application(project,operation='COMPLETE',{storageFailure=false,stage=5}={}){
  let saved=structuredClone(project);saved.activeStage=stage;
  // This UI adapter intentionally shares the host engine, ingestor and store.
  // Clone into their realm rather than the isolated VM's default realm.
  const refineButton={textContent:'Refine accepted result',disabled:false,isConnected:true},notices=[],runtime=createVerifierRuntime({crypto:globalThis.crypto,URL,structuredClone:value=>structuredClone(value),console,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:callback=>queueMicrotask(callback),
    document:{currentScript:null,querySelector:selector=>selector==='#refine-accepted-response'?refineButton:selector==='#accepted-refinement-reason'?{value:'Correct the governing condition.'}:selector==='#operator-label'?{value:'FIXTURE'}:{value:'',textContent:'',focus(){},scrollIntoView(options){assert.equal(options.block,'start','Replacement confirmation heading must be scrolled into view.');},setAttribute(){},removeAttribute(){}},querySelectorAll:()=>[]},
    closedLoopCore:core,closedLoopWorkflowSchema:schema,closedLoopWorkflowEngine:engine,closedLoopPromptEngine:prompts,closedLoopResponseIngestion:ingestion,
    closedLoopHash:{...hash,sha256Value:value=>hash.sha256Value(structuredClone(value))},closedLoopProjectStore:{...closedLoopProjectStore,replaceProject:async(next,{expectedProjectRevision,mutationConfirmation})=>{
      assert.equal(expectedProjectRevision,saved.revision,'Continuation lost the compare-and-swap revision.');
      if(storageFailure)throw new Error('CONTROLLED_CONTINUATION_STORAGE_FAILURE');
      const candidate=structuredClone(next);candidate.revision=saved.revision+1;
      const pendingIntegrity=closedLoopProjectStore.validateProjectIntegrity(candidate,{verifyDerived:false});
      assert(pendingIntegrity.issues.every(issue=>issue.startsWith('Application projection receipt is invalid: STALE_DERIVATION_RECEIPT ')),JSON.stringify(pendingIntegrity.issues));
      // Mirror prepareProjectWrite: revision-bound reservations and derived
      // projection receipts are refreshed together before integrity validation.
      engine.ensureShape(candidate);engine.reconcileReservationRevisions(candidate);engine.recalculate(candidate);
      // Production persistReplacement delegates acceptance's storage-only
      // impact to prepareProjectWrite. Keep that boundary in this adapter:
      // reconciliation can retire records even without semantic replacements.
      const impact=closedLoopProjectStore.mutationImpact(saved,next,candidate);
      if(!process.argv.includes('--fault=acceptance-storage-confirmation')&&impact.requiresConfirmation&&mutationConfirmation?.confirmationKey!==impact.confirmationKey)throw Object.assign(new Error('Review the correction and affected work before saving.'),{code:'MUTATION_CONFIRMATION_REQUIRED',impact});
      const integrity=closedLoopProjectStore.validateProjectIntegrity(candidate,{verifyDerived:false});assert.equal(integrity.valid,true,JSON.stringify(integrity.issues));
      // A returned UI object cannot mutate the separately retained store snapshot.
      saved=structuredClone(candidate);return candidate;
    }},selected:saved,operation,stage,notices});
  const source=fs.readFileSync('app-core.js','utf8');
  vm.runInContext(source.slice(0,source.indexOf('globalThis.closedLoopAppReady=false;'))+`
    core=closedLoopCore;schema=closedLoopWorkflowSchema;engine=closedLoopWorkflowEngine;ingestion=closedLoopResponseIngestion;projectStore=closedLoopProjectStore;
    current=selected;projects=[current];operationSelection[stage]=operation;
    captureCurrentView=async()=>{};captureView=()=>null;recordCommittedBoundary=async()=>{};withStorageActivity=async(label,work)=>work();render=()=>{};announce=message=>notices.push(message);reportResponseFailure=(message,error)=>{throw error||new Error(message);};reportActionFailure=error=>{throw error;};
    globalThis.ui={persistCandidate:(candidate,mutationConfirmation)=>persistReplacement(candidate,{mutationConfirmation}),beginAcceptance:()=>acceptPendingProposal(),confirmReplacement:()=>confirmReplacement(),pendingConfirmation:()=>replacementReview,accept:async()=>{await acceptPendingProposal();if(replacementReview)await confirmReplacement();},refine:()=>{const select=document.querySelector;document.querySelector=selector=>['#refine-accepted-response','#accepted-refinement-reason','#operator-label'].includes(selector)?select(selector):null;wire();document.querySelector=select;return document.querySelector('#refine-accepted-response').onclick();},restore:async()=>{current=await materializeProject(current);return current;},current:()=>current,prompt:()=>currentPromptRecord(stage),selectedOperation:()=>selectedOperation(stage),proposal:()=>proposalMarkup(stage)};
  })();`,runtime);
  return {ui:runtime.ui,notices,saved:()=>saved};
}
{
  // The same admitted Stage 04 response crosses the source-readiness expiry
  // while open, then undergoes the same current-clock recalculation as reload.
  const {project,proposal:{proposalId}}=stage04Pending;
  const capability=engine.recordsForCurrentScope(project,'externalCapabilities').at(-1),environment=engine.recordsForCurrentScope(project,'environmentManifests').find(row=>engine.recordId(row,'environmentManifests')===engine.recordValue(capability,'ENVIRONMENT_MANIFEST_ID'));
  const expiry=Date.parse(engine.recordValue(environment,'EXTERNAL_CLAIMS').validUntil);
  let time=expiry-1;
  const clock=projectStoreRuntime({storageWorker:false,environment:{Date:class extends Date{constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}}}}),pending=clock.copy(project);
  const prepareCurrent=()=>clock.ingestion.prepareAcceptanceCandidate(pending,proposalId),candidate=prepareCurrent();
  const recheck=()=>clock.ingestion.validateAcceptanceCandidate(pending,candidate.project,candidate.acceptance);
  assert.equal(recheck(),true);
  assert.match(application(pending,'COMPLETE',{stage:4}).ui.proposal(),/id="accept-proposal">/);
  time=expiry;
  const locked=error=>error.code==='UPSTREAM_STAGE_INCOMPLETE'&&error.upstreamStage===2;
  assert.throws(prepareCurrent,locked,'PENDING_PROPOSAL_EXPIRY_PRECOMMIT_ORACLE');
  assert.throws(recheck,locked,'PENDING_PROPOSAL_EXPIRY_CONFIRMATION_ORACLE');
  clock.engine.recalculate(pending);
  assert.equal(pending.stages[2].status,'BLOCKED');
  assert.equal(pending.stages[4].status,'NOT STARTED');
  const {ui,saved}=application(pending,'COMPLETE',{stage:4}),markup=ui.proposal(),before=hash.sha256Value(saved());
  assert.match(markup,/id="accept-proposal"[^>]* disabled/,'LOCKED_PROPOSAL_ACTION_ORACLE');
  assert.match(markup,/Stage 02 must be COMPLETE/);
  assert.match(markup,/id="reject-proposal">/);
  await assert.rejects(ui.beginAcceptance(),locked,'LOCKED_PROPOSAL_HANDLER_ORACLE');
  assert.equal(hash.sha256Value(saved()),before,'LOCKED_PROPOSAL_PRESERVATION_ORACLE');
}
{
  const blocked=accept(review(['REJECTED'])),first=ingestion.prepareStageContinuation(blocked,{stage:5});
  first.prompt.contextManifest.semanticReviewBinding=null; // An instruction saved by the old reconciliation path.
  const before=hash.sha256Value(blocked),plan=ingestion.prepareStageContinuation(blocked,{stage:5,preview:true});
  assert.equal(plan.needed,true,'An unbound old reconciliation instruction was reused.');
  assert.equal(hash.sha256Value(blocked),before,'Continuation preview mutated the project.');
  const replacement=ingestion.prepareStageContinuation(blocked,{stage:5});
  assert.notEqual(replacement.prompt.instructionId,first.prompt.instructionId);
  assert.equal(replacement.prompt.contextManifest.semanticReviewBinding.bindingStatus,'BOUND');
  assert(first.prompt.invalidatedBy,'The unusable instruction remained controlling.');
}
{
  const {ui,notices,saved}=application(authorPrepared.project,'COMPLETE',{storageFailure:true}),before=hash.sha256Value(saved());
  await assert.rejects(ui.accept(),/CONTROLLED_CONTINUATION_STORAGE_FAILURE/);
  assert.equal(hash.sha256Value(saved()),before,'A failed continuation save partly committed the response.');
  assert.equal(ui.current().projectData.responseProposals.at(-1).status,'PENDING_OPERATOR_REVIEW');
  assert.equal(notices.length,0,'A failed save announced success.');
}
{
  const {ui}=application(authorPrepared.project);await ui.accept();
  assert.equal(ui.current().stages[5].gate.complete,false,'Author response bypassed independent review.');
  assert.equal(ui.selectedOperation(),'SEMANTIC_REVIEW','Acceptance left the old author operation selected.');
  assert.equal(ui.prompt()?.operation,'SEMANTIC_REVIEW','Accepted Stage 5 work did not regenerate and save the next instruction.');
  assert.equal(ui.prompt().contextManifest.semanticReviewBinding.bindingStatus,'BOUND');
}

// The shared handler and saved-project recovery must also work outside Stage 05.
{
  const source=stage04AcceptanceFixture(runtime,'JOB-SOURCE-UI-RECOVERY'),prepared=prepare(source,2,'SEARCH_ADEQUACY_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'source-ui-finding',overrides:{REVIEW_QUESTION:'Is the search adequate?',FINDING:'The scope remains unresolved.',REASONING:'A required category is missing.',RESULT:'REJECTED'}})]}})),{ui}=application(prepared.project,'SEARCH_ADEQUACY_REVIEW',{stage:2});
  assert.match(ui.proposal(),/Record findings and prepare correction/);await ui.accept();
  assert.equal(ui.prompt()?.operation,'RECONCILE_SOURCE_SEARCH');assert.equal(ui.current().stages[2].gate.complete,false);
  const reopened=application(ui.current(),'SEARCH_ADEQUACY_REVIEW',{stage:2});await reopened.ui.restore();assert.equal(reopened.ui.selectedOperation(),'SEARCH_ADEQUACY_REVIEW','Restoration changed the recorded operation selection.');assert.ok(reopened.ui.current().projectData.generatedPrompts.some(prompt=>prompt.operation==='RECONCILE_SOURCE_SEARCH'&&!prompt.invalidatedBy),'The saved continuation was lost.');
  const legacy=accept(prepared),finding=legacy.projectData.semanticReviews.at(-1);finding.fields.RESULT=finding.RESULT='FAIL';engine.refreshRecordHashes(finding,'semanticReviews');engine.recalculate(legacy);
  const raw=legacy.projectData.rawResponses.map(r=>r.completeRawResponse),recovered=application(legacy,'SEARCH_ADEQUACY_REVIEW',{stage:2});await recovered.ui.restore();
  assert.ok(engine.recordsForCurrentScope(recovered.ui.current(),'semanticReviews').length>0,'Ordinary restoration silently rewrote a retained legacy result.');assert.notEqual(recovered.ui.current().stages[2].status,'COMPLETE','Unsupported review value conferred stage completion.');
  assert.equal(recovered.ui.prompt(),null,'Restoration must not expose an accepted terminal reservation as a current handoff.');assert.equal(recovered.ui.selectedOperation(),'SEARCH_ADEQUACY_REVIEW');assert.deepEqual(recovered.ui.current().projectData.rawResponses.map(r=>r.completeRawResponse),raw);
}

// Controlled refinement must save its replacement immediately, in the same
// persistence transaction, instead of leaving only an unsaved text preview.
{
  const source=stage04AcceptanceFixture(runtime,'JOB-SOURCE-REFINEMENT-INSTRUCTION'),{ui}=application(source,'COMPLETE',{stage:2});
  await ui.refine();assert(ui.prompt()&&!ui.prompt().invalidatedBy,'Controlled accepted-result refinement did not save a replacement instruction.');
  assert(ui.prompt().prompt.includes('Correct the governing condition.'),'Refinement instruction lost the operator correction reason.');
}

// A favorable row cannot hide a failed or unfinished row in the same review.
for(const result of ['REJECTED','PARTIAL','UNKNOWN','DISAGREED']){
  const prepared=review(['ACCEPTED',result]),saved=accept(prepared);
  const {ui}=application(prepared.project,'SEMANTIC_REVIEW');
  assert.match(ui.proposal(),/Record findings and prepare correction/,'A failed review is presented as an acceptance action.');
  await ui.accept();
  assert.equal(ui.selectedOperation(),'RECONCILE_REQUIREMENT_SET');
  assert.equal(ui.prompt()?.operation,'RECONCILE_REQUIREMENT_SET','Recording negative findings did not save the correction instruction.');
  assert.equal(ui.current().stages[5].gate.complete,false);
  assert.equal(saved.stages[5].gate.complete,false,`${result} was hidden by another ACCEPTED finding.`);
  assert.equal(saved.stages[6].status,'NOT STARTED',`${result} unlocked Stage 6.`);
  assert(saved.stages[5].gate.reasons.some(reason=>reason.includes(result)),`${result} is missing from the completion-gate explanation.`);
  assert.equal(saved.job.NEXT_REQUIRED_ACTION.operation,'RECONCILE_REQUIREMENT_SET',`${result} did not route to correction.`);
  assert.deepEqual(saved.projectData.semanticReviews.filter(r=>Number(r.stage)===5).map(r=>r.fields.RESULT),['ACCEPTED',result],'Stage05 review findings were rewritten.');
}

// Follow the advertised correction operation all the way back to a complete
// independent review. A correction instruction that cannot close is a defect.
{
  const blocked=accept(review(['ACCEPTED','REJECTED']));
  const corrected=prepare(blocked,5,'RECONCILE_REQUIREMENT_SET',()=>({
    stageData:structuredClone(authorPrepared.proposal.envelope.stageData),
    records:{applicabilityRecords:[recordProposal(schema,'applicabilityRecords',{tempKey:'corrected-applicability',relationships:{SUBJECT_ID:{recordId:propositionId}},overrides:{PROPOSED_APPLICABILITY:'APPLICABLE',REASONING:'The independent reconciliation resolves the challenged condition against the governing evidence.'}})],semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'reconciliation-finding',overrides:{REVIEW_QUESTION:'Was the challenged condition resolved?',FINDING:'The corrected decision resolves the challenge.',REASONING:'The changed decision preserves the governing condition.',RESULT:'ACCEPTED'}})]}
  }));
  const reconciliationPrompt=corrected.project.projectData.generatedPrompts.at(-1),priorReview=blocked.projectData.semanticReviews.at(-1);
  assert.equal(reconciliationPrompt.contextManifest.semanticReviewBinding?.bindingStatus,'BOUND','Stage 5 reconciliation has no application-bound context.');
  assert.notEqual(reconciliationPrompt.contextManifest.semanticReviewBinding.authorContextId,priorReview.AUTHOR_CONTEXT_ID,'Reconciliation reused the author context.');
  assert.notEqual(reconciliationPrompt.contextManifest.semanticReviewBinding.authorContextId,priorReview.REVIEWER_CONTEXT_ID,'Reconciliation reused the reviewer context.');
  await replayBrowserAcceptance(authorPrepared,{requiresConfirmation:false});
  await replayBrowserAcceptance(corrected,{requiresConfirmation:true});
  const verifier=fs.readFileSync('verify-browser-extra.mjs','utf8'),confirmation="if(await evalValue(cdp,`Boolean(document.querySelector('#accept-replacement'))`))await click(cdp,'#accept-replacement');";
  assert.ok(verifier.includes(confirmation),'The confirmation fault must target the actual browser helper.');
  await assert.rejects(()=>replayBrowserAcceptance(corrected,{helperSource:verifier.replace(confirmation,''),fault:true,requiresConfirmation:true}),/BROWSER_ACCEPTANCE_CONFIRMATION_ORACLE/);
  await replayBrowserAcceptance(corrected,{requiresConfirmation:true});
  browserAcceptanceCases.push({caseId:'browser-helper-skipped-confirmation-fault',result:'DETECTED',restored:'PASS'});
  const revised=accept(corrected);
  assert.equal(revised.stages[5].gate.complete,false,'Reconciliation approved its own corrected decisions.');
  assert.equal(revised.job.NEXT_REQUIRED_ACTION.operation,'SEMANTIC_REVIEW','Reconciliation loops without an independent review of the corrected decisions.');
  const rereview=prepare(revised,5,'SEMANTIC_REVIEW',()=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'corrected-independent-review',overrides:{REVIEW_QUESTION:'Do the corrected decisions meet the governing condition?',FINDING:'Every corrected decision meets the condition.',REASONING:'Independent comparison of the exact corrected target set and evidence.',RESULT:'ACCEPTED'}})]}}));
  const complete=accept(rereview);
  assert.equal(complete.stages[5].gate.complete,true,'A resolved, independently re-reviewed correction remains permanently blocked by old findings.');
  assert.equal(complete.projectData.semanticReviews.filter(r=>r.fields.RESULT==='REJECTED').length,1,'Reconciliation erased the original rejected finding.');
  assert.equal(closedLoopProjectStore.validateProjectIntegrity(complete,{verifyDerived:false}).valid,true);
}

const allowed=['ACCEPTED','REJECTED','PARTIAL','UNKNOWN','DISAGREED'];
assert.deepEqual(schema.recordResponseFieldDefinition('semanticReviews','RESULT').enumValues,allowed);
assert.deepEqual(prompts.responseContractDescriptor(5,'SEMANTIC_REVIEW').records.semanticReviews.agentFields.RESULT.enumValues,allowed,'The generated response contract differs from ingestion.');
for(const value of ['PASS','FAIL','accepted','',null]){
  const prepared=review([value]);
  assert.equal(prepared.validation.valid,false,`${String(value)} reached proposal acceptance.`);
  assert.equal(prepared.proposal,null,'An invalid result produced an actionable proposal.');
  assert(prepared.validation.issues.some(issue=>issue.path.endsWith('/RESULT')),'Missing exact invalid-result pointer.');
  assert.equal(prepared.project.projectData.rawResponses.at(-1).completeRawResponse,prepared.text,'Rejected review bytes were lost.');
  assert.deepEqual(prepared.project.projectData.semanticReviews,author.projectData.semanticReviews,'Rejected review mutated canonical findings.');
}
for(const name of ['REVIEW_QUESTION','FINDING','REASONING','RESULT']){
  const prepared=review(['ACCEPTED']);delete prepared.proposal.envelope.records.semanticReviews[0].fields[name];
  assert.throws(()=>ingestion.commit(prepared.project,prepared.proposal.proposalId),error=>error.issues?.some(issue=>issue.code==='MISSING_REQUIRED_FIELD'&&issue.path.endsWith('/'+name)),`Missing ${name} was accepted.`);
}

// Revalidation must also catch a proposal created by the previous permissive contract.
const pending=review(['ACCEPTED']);
pending.proposal.envelope.records.semanticReviews[0].fields.RESULT='PASS';
const pendingHash=hash.sha256Value(pending.project);
assert.throws(()=>ingestion.commit(pending.project,pending.proposal.proposalId),error=>error.issues?.some(issue=>issue.code==='INVALID_ENUM_VALUE'));
assert.equal(hash.sha256Value(pending.project),pendingHash,'Rejection changed the pending project.');

const passed=accept(review(['ACCEPTED','ACCEPTED']));
assert.equal(passed.stages[5].gate.complete,true,'A complete valid independent review no longer passes.');
const semanticReviewSelfApproval=completeSelfApprovalControl(passed);
assert.equal(prompts.buildPromptRecord(6,passed,{operation:'COMPLETE'}).stage,6);
const malformedReviewCases=[];
for(const field of ['REVIEWED_RECORD_IDS','REVIEWED_HASHES'])for(const [label,value]of [['missing',undefined],['null',null],['string','untrusted'],['object',{}],['non-string-member',[1]]]){
 const q=structuredClone(passed);for(const row of q.projectData.semanticReviews.filter(row=>row.stage===5)){if(value===undefined){delete row.fields[field];delete row[field];}else row.fields[field]=row[field]=structuredClone(value);}
 let actual;assert.doesNotThrow(()=>{actual=engine.evaluateApplicability(q,propositionId);},'MALFORMED_REVIEW_ORACLE: malformed review crashed evaluation.');
 assert.equal(actual,'UNKNOWN','MALFORMED_REVIEW_ORACLE: malformed review authorized applicability.');malformedReviewCases.push({field,case:label,actual});
}

assert.equal(closedLoopProjectStore.validateProjectIntegrity(passed,{verifyDerived:false}).valid,true);

// Proof-review correction uses the same continuation and independence rule.
const requirementId=engine.recordId(engine.recordsForCurrentScope(passed,'requirements')[0],'requirements');
const suite=()=>({records:{tests:[recordProposal(schema,'tests',{tempKey:'proof-test',relationships:{REQ_ID:{recordId:requirementId}},overrides:{TEST_TYPE:'DETERMINISTIC',TEST_ROLE:'REQUIRED_PROOF',TEST_PROPOSITION_TEXT:'Required checklist content is present.',TESTED_SCOPE:'Current checklist',POSITIVE_RESULT_MEANING:'Required content is present.',NEGATIVE_RESULT_MEANING:'Required content is missing.'}})],proofExpressions:[recordProposal(schema,'proofExpressions',{tempKey:'proof-expression',relationships:{TARGET_PROPOSITION_ID:{recordId:propositionId}},overrides:{PROPOSED_EXPRESSION:{type:'LEAF',testId:{tempKey:'proof-test'},requiredDisposition:'SATISFIED',truthExtraction:'ACCEPTED_ENTAILMENT',evidenceClasses:['OBSERVATION_RECORD','ACCEPTED_ENTAILMENT'],scopeBinding:'CURRENT'},SEMANTIC_RATIONALE:'This test directly establishes the checklist condition.'}})]}});
const proofFinding=result=>({records:{semanticReviews:[recordProposal(schema,'semanticReviews',{tempKey:'proof-review',overrides:{REVIEW_QUESTION:'Does the suite prove the governing proposition?',FINDING:result==='ACCEPTED'?'The corrected suite preserves the proposition.':'The required proof is unresolved.',REASONING:'Independent comparison of the exact current tests and proof expressions.',RESULT:result}})]}});
const suitePrepared=prepare(structuredClone(passed),6,'COMPLETE',suite),suiteUi=application(suitePrepared.project,'COMPLETE',{stage:6});await suiteUi.ui.accept();
assert.equal(suiteUi.ui.prompt()?.operation,'PROOF_REVIEW');
for(const result of ['REJECTED','PARTIAL','UNKNOWN','DISAGREED']){
  let p=accept(prepare(accept(suitePrepared),6,'PROOF_REVIEW',()=>proofFinding(result)));
  assert.equal(p.stages[6].gate.complete,false,`Stage 06 ${result} passed.`);
  assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,'RECONCILE_VERIFICATION_SUITE',`Stage 06 ${result} did not route to correction.`);
  p=accept(prepare(p,6,'RECONCILE_VERIFICATION_SUITE',suite));
  assert.equal(p.stages[6].gate.complete,false,'The proof reconciler approved its own suite.');
  assert.equal(p.job.NEXT_REQUIRED_ACTION.operation,'PROOF_REVIEW');
  p=accept(prepare(p,6,'PROOF_REVIEW',()=>proofFinding('ACCEPTED')));
  assert.equal(p.stages[6].gate.complete,true,'The corrected proof suite cannot complete.');
  assert(p.projectData.semanticReviews.some(r=>r.RESULT===result&&r.active===false),'The prior failed proof review was erased.');
}

// Existing invalid history remains preserved and cannot gain authority on reload.
const legacy=structuredClone(passed),legacyReview=legacy.projectData.semanticReviews.at(-1);
legacyReview.fields.RESULT=legacyReview.RESULT='FAIL';
legacyReview.fields.ACCEPTED_DISPOSITION=legacyReview.ACCEPTED_DISPOSITION='UNKNOWN';
legacyReview.fields.GATE_EFFECT=legacyReview.GATE_EFFECT='BLOCK';
engine.refreshRecordHashes(legacyReview,'semanticReviews');engine.recalculate(legacy);
assert.equal(legacy.stages[5].gate.complete,false,'A stored unrecognized result allowed completion.');
assert.equal(legacy.job.NEXT_REQUIRED_ACTION.operation,'SEMANTIC_REVIEW');
assert.match(legacy.job.NEXT_REQUIRED_ACTION.explanation,/unrecognized result/i);
assert.equal(legacyReview.fields.RESULT,'FAIL','Legacy evidence was silently normalized.');
const legacyHash=hash.sha256Value(legacy),legacyRaw=legacy.projectData.rawResponses.map(r=>r.completeRawResponse);
const legacyUi=application(legacy,'SEMANTIC_REVIEW');await legacyUi.ui.restore();
assert.ok(engine.recordsForCurrentScope(legacyUi.ui.current(),'semanticReviews').length>0,'Restoration silently discarded the saved review.');assert.deepEqual(legacyUi.ui.current().projectData,legacy.projectData,'Restoration changed working project data.');
assert.equal(legacyUi.ui.prompt(),null,'A terminal accepted instruction must remain history rather than a current handoff.');
const reloadRevision=legacyUi.ui.current().revision,reloadPrompts=structuredClone(legacyUi.ui.current().projectData.generatedPrompts);await legacyUi.ui.restore();
assert.equal(legacyUi.ui.current().revision,reloadRevision,'Opening the recovered project wrote another revision.');
assert.deepEqual(legacyUi.ui.current().projectData.generatedPrompts,reloadPrompts,'Opening the recovered project replaced its retained instructions.');
const recovered=ingestion.recoverInvalidSemanticReviews(legacy);
assert.equal(recovered.changed,true,'The legacy accepted review has no automatic recovery.');
assert.equal(hash.sha256Value(legacy),legacyHash,'Preparing recovery changed the original project.');
assert.deepEqual(recovered.project.projectData.rawResponses.map(r=>r.completeRawResponse),legacyRaw,'Automatic recovery rewrote the original responses.');
assert.equal(engine.recordsForCurrentScope(recovered.project,'semanticReviews').filter(r=>Number(r.stage)===5).length,0);
assert.equal(recovered.continuation?.prompt.operation,'SEMANTIC_REVIEW','Automatic recovery did not save its replacement instruction.');
assert.match(recovered.continuation.prompt.prompt,/unsupported RESULT values/);
assert.equal(recovered.project.stages[5].gate.complete,false);
assert.equal(recovered.project.stages[6].status,'NOT STARTED');
assert.equal(ingestion.recoverInvalidSemanticReviews(recovered.project).changed,false,'Reload repeated the repair.');
assert.equal(ingestion.prepareStageContinuation(recovered.project,{stage:5}).created,false,'Reload regenerated a controlling instruction again.');
// Recovery returns an owned transaction candidate. Its new continuation
// reservation receives a current projection receipt at the persistence owner,
// just like the UI acceptance candidate above; validate the committed result.
const recoveryUi=application(legacy,'SEMANTIC_REVIEW'),recoveryImpact=closedLoopProjectStore.mutationImpact(recoveryUi.saved(),recovered.project);
await recoveryUi.ui.persistCandidate(recovered.project,recoveryImpact);
const persistedRecovery=recoveryUi.saved();
const recoveredIntegrity=closedLoopProjectStore.validateProjectIntegrity(persistedRecovery,{verifyDerived:false});
assert.equal(recoveredIntegrity.valid,true,'SEMANTIC_REVIEW_RECOVERY_INTEGRITY_ORACLE: '+JSON.stringify(recoveredIntegrity.issues));
assert.equal(persistedRecovery.revision,legacy.revision+1,'SEMANTIC_REVIEW_RECOVERY_REVISION_ORACLE');
assert.deepEqual(persistedRecovery.projectData.rawResponses.map(r=>r.completeRawResponse),legacyRaw,'Persisting recovery rewrote the original responses.');
assert.equal(persistedRecovery.stages[5].gate.complete,false,'Persisting recovery approved unresolved findings.');
assert.equal(ingestion.recoverInvalidSemanticReviews(persistedRecovery).changed,false,'Persisted recovery was not idempotent.');
assert.equal(ingestion.prepareStageContinuation(persistedRecovery,{stage:5}).created,false,'Persisted recovery lost its exact continuation.');
engine.invalidateAcceptedResponse(legacy,{stage:5,rawResponseId:legacyReview.rawResponseId,reason:'The saved review uses an unrecognized result.'});
assert.equal(engine.recordsForCurrentScope(legacy,'semanticReviews').filter(r=>Number(r.stage)===5).length,0,'Correction left invalid Stage05 findings current.');
const replacement=prompts.reserveAndBuildPromptRecord(legacy,5,{operation:'SEMANTIC_REVIEW'}).prompt;
assert.equal(replacement.contextManifest.semanticReviewBinding.bindingStatus,'BOUND','The existing correction action cannot produce a replacement review.');
await verifySourceConflictClosure();
const sourceApplicabilityCalculation=await verifySourceApplicabilityCalculation();
console.log(JSON.stringify({semanticReviewAcceptance:'PASS',semanticReviewSelfApproval,sourceApplicabilityCalculation,stage04ReviewSubjectObservations,verificationObservations:sourceSearchCompletionObservations,inapplicableDispositionRequiresIndependentReview:true,mergedObligationsRequireIndependentReview:true,sourceConflictRequiresIndependentResearchChallenge:stage03ConflictChallenge,normativeObligationRetainedAsContextRequiresIndependentChallenge:stage04NormativeContextChallenge,normativeObligationRetainedAsContextFaultControls:stage04NormativeContextChallengeFaults,sourceConflictChallengeFaultsDetected:stage03ConflictChallengeFaults,malformedReviewCases,browserAcceptanceCases,orphanAuditIsNotLiveAttempt:true,requestedReviewPreservesAcceptedProgress:true,pendingReviewIsSeparatelyActionable:true,semanticReviewStages:[1,2,3,4,5,6],pendingProposalsPreserved:true,recordedOperationSelectionPreserved:true,commandGatesUseCurrentOwner:true,automaticNextInstruction:true,explicitLegacyRecovery:true,restorationDoesNotExecuteCorrection:true,reconciliationThenIndependentReview:true,invalidResultsRejected:true,mixedFindingsCannotPass:true,negativeFindingsRouteToCorrection:true,legacyEvidencePreserved:true,validReviewUnlocksStage6:true}));
