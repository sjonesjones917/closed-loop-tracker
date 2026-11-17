import {checkedVerifier} from './verify-conformance-regressions.mjs';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';
import {recordProposal} from './test-fixtures.mjs';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {executionReports} from './verification-evidence.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';

globalThis.Event=globalThis.Event||class Event{constructor(type){this.type=type;}};
globalThis.dispatchEvent=globalThis.dispatchEvent||(()=>true);
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(globalThis,fs.readFileSync(file,'utf8'),{filename:file});
const core=globalThis.closedLoopCore,schema=globalThis.closedLoopWorkflowSchema,engine=globalThis.closedLoopWorkflowEngine,prompts=globalThis.closedLoopPromptEngine,ingestion=globalThis.closedLoopResponseIngestion,hash=globalThis.closedLoopHash;
const assert=(value,message)=>{if(!value)throw new Error(message);};

const p=core.createBlankState('JOB-STAGE01-CLOSURE');
Object.assign(p.job,{JOB_TITLE:'Intake closure',JOB_OWNER:'Operator',EXACT_USER_OBJECTIVE_VERBATIM:'Build the exact requested product.',SUPPLIED_MATERIALS_INVENTORY:'intent.txt',REQUIRED_OUTPUT_FORMAT:'Exact requested artifacts',PROHIBITED_ACTIONS:'Do not discard supplied intent.',EXPLICIT_USER_REQUIREMENTS:'Capture every supplied requirement exactly.',CURRENT_INPUT_VERSION:'INPUT-v001'});
engine.ensureShape(p);
engine.registerArtifactBytes(p,{stage:1,artifactId:artifactFixtureId(engine,p,'ARTIFACT-INTENT-001'),filename:'intent.txt',mediaType:'text/plain',byteSize:42,sha256:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',role:'HUMAN_INPUT'});
p.stages[1].authorizedFiles=[{artifactId:artifactFixtureId(engine,p,'ARTIFACT-INTENT-001')}];

const manifest=engine.intakeCoverageManifest(p);
assert(manifest.unitCount===manifest.units.length&&manifest.unitCount>0,'Stage 01 intake manifest is not a closed controlled-unit set.');
assert(JSON.stringify(manifest.units).includes(artifactFixtureId(engine,p,'ARTIFACT-INTENT-001')),'Stage 01 intake manifest does not bind the supplied artifact identity.');
const prompt={...prompts.buildPromptRecord(1,p,{operation:'COMPLETE'}),generatedAt:new Date().toISOString()};
p.projectData.generatedPrompts.push(prompt);
assert(prompt.contextManifest.intakeCoverageManifest.manifestSha256===manifest.manifestSha256,'Stage 01 prompt is not bound to the current application intake manifest.');
for(const unit of manifest.units)assert(prompt.prompt.includes(unit.unitId),`Prompt 01 omitted controlled input unit ${unit.unitId}.`);
assert(prompt.prompt.includes('INPUT_SET_CONTENTS must be a JSON STRING'),'Prompt 01 does not command the current closed Stage 01 accounting response.');
assert(prompt.prompt.includes('first semantic reader')||prompt.prompt.includes('FIRST SEMANTIC READER'),'Prompt 01 does not identify Stage 01 as the first semantic reader.');
assert(!prompt.prompt.includes('EXECUTABLE_KIND = CUSTOM_PIPELINE'),'Prompt still contains obsolete CUSTOM_PIPELINE instruction.');

const capture={schema:'closed-loop-stage01-capture/2',inputVersion:manifest.inputVersion,manifestSha256:manifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:manifest.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserved as current human-authority input.',externalInspectionClaimed:unit.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[{statementKey:`statement-${index+1}`,text:unit.rawValueText||unit.label||unit.unitId,statementClass:'CONTEXT',sourceLocation:unit.kind==='SUPPLIED_MATERIAL'?unit.sourceLocation:undefined}]}))};
assert(engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(capture)}).complete,'Complete Stage 01 intake accounting did not close: '+JSON.stringify(engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(capture)})));
const legacySchema=structuredClone(capture);legacySchema.schema='closed-loop-stage01-capture/1';
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(legacySchema)}).complete,'Stage 01 accepted a non-migrated legacy capture schema.');
const missingPassOne=structuredClone(capture);delete missingPassOne.pass1Completed;
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(missingPassOne)}).complete,'Stage 01 accepted a capture without exhaustive extraction Pass 1.');
const missingPassTwo=structuredClone(capture);delete missingPassTwo.pass2OmissionChallenge;
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(missingPassTwo)}).complete,'Stage 01 accepted a capture without omission-challenge Pass 2.');
const incompletePassTwo=structuredClone(capture);incompletePassTwo.pass2OmissionChallenge.checkedCategories=incompletePassTwo.pass2OmissionChallenge.checkedCategories.filter(value=>value!=='LATER_OVERRIDES');
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(incompletePassTwo)}).complete,'Stage 01 accepted an omission challenge that skipped a required category.');
const inspectionMissing=structuredClone(capture);const fileAccounting=inspectionMissing.units.find(unit=>manifest.units.find(source=>source.unitId===unit.sourceUnitId)?.kind==='SUPPLIED_MATERIAL');delete fileAccounting.externalInspectionClaimed;
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(inspectionMissing)}).complete,'Stage 01 accepted a required supplied file without EXTERNAL_INSPECTION_CLAIMED.');
const handoffMissing=structuredClone(p);handoffMissing.stages[1].authorizedFiles=[];const handoffManifest=engine.intakeCoverageManifest(handoffMissing);const handoffCapture={...capture,manifestSha256:handoffManifest.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:handoffManifest.units.map((source,index)=>({sourceUnitId:source.unitId,sourceRawValueSha256:source.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserved.',externalInspectionClaimed:source.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[{statementKey:`handoff-${index}`,text:source.rawValueText||source.label,statementClass:'CONTEXT',sourceLocation:source.kind==='SUPPLIED_MATERIAL'?source.sourceLocation:undefined}]}))};
assert(!engine.evaluateIntakeAccounting(handoffMissing,{capture:JSON.stringify(handoffCapture)}).complete,'Stage 01 accepted a required supplied file that was not INCLUDED_IN_HANDOFF.');
const incomplete=structuredClone(capture);incomplete.units.pop();
assert(!engine.evaluateIntakeAccounting(p,{capture:JSON.stringify(incomplete)}).complete,'Stage 01 accepted incomplete controlled-input accounting.');

// A byte-identical copy is excused only because another included copy is
// inspected. Exactly one copy per content stays a required file (handoff
// inclusion, inspection claim, verified bytes): the copy that carries the claim
// with verified bytes, otherwise the first included copy. Copies must not excuse
// each other.
function duplicateSuppliedFileOracle(runtime){
 const e=runtime.closedLoopWorkflowEngine,c=runtime.closedLoopCore,observations=[],sha='b'.repeat(64);
 const build=(caseId,copies,included)=>{
  const q=c.createBlankState('JOB-STAGE01-DUPLICATE-'+caseId);Object.assign(q.job,{JOB_TITLE:'Duplicate supplied files',EXACT_USER_OBJECTIVE_VERBATIM:'Build the exact requested product.'});e.ensureShape(q);
  const ids=Array.from({length:copies},(_,index)=>artifactFixtureId(e,q,'ARTIFACT-COPY-'+(index+1)));
  ids.forEach((artifactId,index)=>e.registerArtifactBytes(q,{stage:1,artifactId,filename:'copy-'+(index+1)+'.pdf',mediaType:'application/pdf',byteSize:42,sha256:sha,role:'HUMAN_INPUT'}));
  q.stages[1].authorizedFiles=ids.filter((_,index)=>included.includes(index)).map(artifactId=>e.clone({artifactId}));
  const units=e.intakeCoverageManifest(q),files=ids.map(artifactId=>units.units.find(unit=>unit.kind==='SUPPLIED_MATERIAL'&&unit.artifactId===artifactId));
  if(files.some(unit=>!unit)||files.some((unit,index)=>(unit.includedInHandoff===true)!==included.includes(index))||new Set(files.map(unit=>unit.artifactSha256)).size!==1)throw new Error('STAGE01_DUPLICATE_FIXTURE_ORACLE: '+caseId);
  return {q,units,files};
 };
 const evaluate=(caseId,copies,included,claimedCopies,expected)=>{
  const {q,units,files}=build(caseId,copies,included),claimed=new Set(claimedCopies.map(index=>files[index].unitId));
  const accounting={schema:'closed-loop-stage01-capture/2',inputVersion:units.inputVersion,manifestSha256:units.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:units.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserved as current human-authority input.',externalInspectionClaimed:claimed.has(unit.unitId)?true:undefined,extractedStatements:[{statementKey:`statement-${index+1}`,text:unit.rawValueText||unit.label||unit.unitId,statementClass:'CONTEXT',sourceLocation:unit.kind==='SUPPLIED_MATERIAL'?unit.sourceLocation:undefined}]}))};
  const result=e.evaluateIntakeAccounting(q,{capture:JSON.stringify(accounting)}),observed=Array.from(result.reasons),wanted=expected.map(([index,kind])=>kind==='claim'?`Stage 01 required supplied file ${files[index].artifactId} lacks the external inspection claim required to establish INSPECTION_SUPPORTED.`:`Stage 01 required supplied file ${files[index].artifactId} was not INCLUDED_IN_HANDOFF by the application.`);
  if(JSON.stringify(observed)!==JSON.stringify(wanted)||result.complete!==(wanted.length===0))throw new Error('STAGE01_DUPLICATE_SUPPLIED_FILE_ORACLE: '+caseId+' expected '+JSON.stringify(wanted)+' observed '+JSON.stringify(observed));
  observations.push({caseId,complete:result.complete,reasons:observed.length});
 };
 evaluate('single-claimed',1,[0],[0],[]);
 evaluate('single-unclaimed',1,[0],[],[[0,'claim']]);
 evaluate('two-included-none-claimed',2,[0,1],[],[[0,'claim']]);
 evaluate('two-included-first-claimed',2,[0,1],[0],[]);
 evaluate('two-included-second-claimed',2,[0,1],[1],[]);
 evaluate('three-included-none-claimed',3,[0,1,2],[],[[0,'claim']]);
 evaluate('three-included-last-claimed',3,[0,1,2],[2],[]);
 evaluate('only-second-included-unclaimed',2,[1],[],[[1,'claim']]);
 evaluate('only-second-included-claimed',2,[1],[1],[]);
 evaluate('none-included',2,[],[],[[0,'handoff'],[1,'handoff']]);
 return observations;
}
const duplicateSuppliedFileCases=duplicateSuppliedFileOracle(globalThis);
{
 const engineSource=fs.readFileSync('workflow-engine.js','utf8'),before="duplicateIncluded=Boolean(representative&&representative!==source);",after="duplicateIncluded=copies.some(other=>other!==source);";
 assert(engineSource.split(before).length===2,'STAGE01_DUPLICATE_SUPPLIED_FILE_FAULT_ANCHOR');
 const faulty=createVerifierRuntime({Event:class Event{},dispatchEvent(){}});
 for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(faulty,file==='workflow-engine.js'?engineSource.replace(before,after):fs.readFileSync(file,'utf8'),{filename:file});
 let message='';try{duplicateSuppliedFileOracle(faulty);}catch(error){message=String(error?.message||error);}
 assert(message.startsWith('STAGE01_DUPLICATE_SUPPLIED_FILE_ORACLE: two-included-none-claimed expected ')&&message.endsWith(' observed []'),'STAGE01_DUPLICATE_SUPPLIED_FILE_FAULT_NOT_DETECTED: '+(message||'the mutual exemption was not detected'));
}

const evidence=[{temporaryKey:'evidence-1',kind:'INTAKE',description:'Stage 01 intake evidence',authorityType:'AGENT_CLAIM',location:'response',content:'Complete controlled-input accounting.'}];
const envelope=captureValue=>({schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId:p.job.JOB_ID,stage:1,operation:prompt.operation,promptIdentity:{instructionId:prompt.instructionId,bodySha256:prompt.bodySha256,contractSha256:prompt.contractSha256,contextSignature:prompt.contextSignature},scope:prompt.scope,responseType:'DATA_PROPOSAL',humanInputRequests:[],stageData:{EXACT_DELIVERABLE_REQUESTED:'Exact requested product',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(captureValue)},records:{},evidence,unresolved:[],warnings:[],attachments:[]});
let invalid=envelope(incomplete);let validation=ingestion.validateEnvelope(p,invalid,{stage:1,promptRecord:prompt,rawSha256:hash.sha256Value(invalid),files:[]});
assert(validation.issues.some(issue=>issue.code==='INCOMPLETE_INTAKE_ACCOUNTING'),'Stage 01 ingestion accepted incomplete intake accounting.');
let valid=envelope(capture);validation=ingestion.validateEnvelope(p,valid,{stage:1,promptRecord:prompt,rawSha256:hash.sha256Value(valid),files:[]});
assert(!validation.issues.some(issue=>issue.code==='INCOMPLETE_INTAKE_ACCOUNTING'),`Stage 01 ingestion rejected repaired intake accounting: ${JSON.stringify(validation.issues)}`);

// Specification 6.5: Stage 01 completion is rejected when "a required human-only issue was neither asked nor explicitly
// deferred". The application compares what it holds: a unit the agent leaves as UNRESOLVED_HUMAN_AUTHORITY is admitted
// when the response asks the human (humanInputRequests), reports the human's answer from the conversation
// (humanAuthorityCandidates), Stage 01 already holds a question or a human answer, or the unit states its reason.
// Otherwise the response is returned to the agent. The stored accounting gate is unchanged, so no accepted intake is
// re-evaluated, and nothing here asks the human anything.
function humanOnlyIssueOracle(runtime){
 const ing=runtime.closedLoopResponseIngestion,h=runtime.closedLoopHash,e=runtime.closedLoopWorkflowEngine,observations=[];
 // The runtime under test receives plain data created in its own realm.
 const local=value=>(runtime===globalThis?JSON:vm.runInContext('JSON',runtime)).parse(JSON.stringify(value));
 const refusals=(project,value,extra={})=>{const response=local({...envelope(value),...extra});return ing.validateEnvelope(local(project),response,{stage:1,promptRecord:local(prompt),rawSha256:h.sha256Value(response),files:[]}).issues.filter(issue=>issue.code==='HUMAN_ONLY_ISSUE_NOT_ASKED');};
 const expect=(caseId,project,value,extra,expected)=>{const found=refusals(project,value,extra).map(issue=>issue.path);assert(JSON.stringify(found)===JSON.stringify(expected),'STAGE01_HUMAN_ONLY_ISSUE_ORACLE: '+caseId+' expected '+JSON.stringify(expected)+' observed '+JSON.stringify(found));observations.push({caseId,refusedUnits:found.length});};
 const unresolved=structuredClone(capture);unresolved.units[0].disposition='UNRESOLVED_HUMAN_AUTHORITY';delete unresolved.units[0].reason;const path='/stageData/INPUT_SET_CONTENTS/units/0';
 assert(e.evaluateIntakeAccounting(local(p),{capture:JSON.stringify(unresolved)}).complete,'STAGE01_HUMAN_ONLY_ISSUE_SETUP_ORACLE: the accounting of the unresolved unit is otherwise complete');
 expect('unasked-and-unexplained',p,unresolved,{},[path]);
 const message=refusals(p,unresolved)[0].message;assert(message.includes(unresolved.units[0].sourceUnitId)&&message.includes('humanAuthorityCandidates')&&message.includes('humanInputRequests')&&message.includes('blocking:false')&&message.includes("unit's reason"),'STAGE01_HUMAN_ONLY_ISSUE_MESSAGE_ORACLE: the agent is told each way to correct it: '+message);
 const blank=structuredClone(unresolved);blank.units[0].reason='  \n';expect('blank-reason',p,blank,{},[path]);
 const two=structuredClone(unresolved);two.units[1].disposition='UNRESOLVED_HUMAN_AUTHORITY';delete two.units[1].reason;expect('each-unit-reported',p,two,{},[path,'/stageData/INPUT_SET_CONTENTS/units/1']);
 const explained=structuredClone(unresolved);explained.units[0].reason='The human input itself states that this choice will be made later.';expect('reason-stated',p,explained,{},[]);
 expect('optional-question-asked',p,unresolved,{humanInputRequests:[{temporaryKey:'synthetic-optional',question:'Synthetic optional question?',whyRequired:'Synthetic control.',affectedStageFields:[],affectedRecords:[],answerType:'TEXT',allowedValues:[],blocking:false}]},[]);
 expect('conversation-answer-reported',p,unresolved,{humanAuthorityCandidates:[{temporaryKey:'synthetic-answer',label:'Synthetic deferred choice',value:'deferred',authorityClass:'HUMAN',claimedConversationBasis:'Synthetic control: the human said this is deferred.',externalResponsePointer:'conversation-message-1',affectedStageFields:['UNKNOWN_INFORMATION'],affectedRecords:[]}]},[]);
 for(const family of ['humanInputRequests','humanInputAnswers','humanAuthorityConfirmations']){
  const asked=structuredClone(p);asked.projectData[family]=[...(asked.projectData[family]||[]),{stage:1,synthetic:true}];expect('stage-01-'+family+'-recorded',asked,unresolved,{},[]);
  const elsewhere=structuredClone(p);elsewhere.projectData[family]=[...(elsewhere.projectData[family]||[]),{stage:2,synthetic:true}];expect('other-stage-'+family+'-does-not-count',elsewhere,unresolved,{},[path]);
 }
 const later=structuredClone(capture);later.units[0].disposition='LATER_RESOLVABLE';delete later.units[0].reason;expect('other-dispositions-untouched',p,later,{},[]);
 expect('conforming-capture',p,capture,{},[]);
 return observations;
}
{
 const observed=humanOnlyIssueOracle(globalThis);assert(observed.length===14,'STAGE01_HUMAN_ONLY_ISSUE_POPULATION_ORACLE: '+observed.length);
 const source=fs.readFileSync('response-ingestion.js','utf8'),before="if(!safe(envelope.humanInputRequests).length&&!safe(envelope.humanAuthorityCandidates).length&&![",after="if(false&&![";
 assert(source.split(before).length===2,'STAGE01_HUMAN_ONLY_ISSUE_FAULT_ANCHOR');
 const faulty=createVerifierRuntime({Event:class Event{},dispatchEvent(){}});
 for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(faulty,file==='response-ingestion.js'?source.replace(before,after):fs.readFileSync(file,'utf8'),{filename:file});
 let message='';try{humanOnlyIssueOracle(faulty);}catch(error){message=String(error?.message||error);}
 assert(message.startsWith('STAGE01_HUMAN_ONLY_ISSUE_ORACLE: unasked-and-unexplained expected ')&&message.endsWith(' observed []'),'STAGE01_HUMAN_ONLY_ISSUE_FAULT_NOT_DETECTED: '+(message||'an unasked, unexplained human-only issue was admitted'));
}

// A valid partial proposal and human confirmation cannot define a missing
// deliverable. Exercise the actual accepted-state gate, not JSON spelling.
const deliverableCompletionCases=[];
const verificationObservations=[];
for(const [caseId,value,expectedComplete] of [['omitted',undefined,false],['empty','',false],['unknown','UNKNOWN',false],['defined','Exact requested product',true]]){
  const candidate=structuredClone(p),response=envelope(capture);
  if(value===undefined)delete response.stageData.EXACT_DELIVERABLE_REQUESTED;else response.stageData.EXACT_DELIVERABLE_REQUESTED=value;
  const prepared=ingestion.prepare(candidate,{stage:1,text:JSON.stringify(response),promptRecord:prompt});
  assert(prepared.validation.valid,`DELIVERABLE_GATE_SETUP_ORACLE: ${caseId}: ${JSON.stringify(prepared.validation.issues)}`);
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'INTAKE_DELIVERABLE_FIXTURE'}),project=committed.project;
  engine.recordStageConfirmation(project,1,true,'Current intent confirmed','INTAKE_DELIVERABLE_FIXTURE',{acceptedChangeId:committed.acceptedChange.changeId,inputVersion:project.job.CURRENT_INPUT_VERSION,instructionId:committed.acceptedChange.promptId,contextSignature:committed.acceptedChange.contextSignature,operatorLabel:'INTAKE_DELIVERABLE_FIXTURE'});
  const gate=engine.gate(1,project);
  assert(gate.complete===expectedComplete,`DELIVERABLE_COMPLETION_ORACLE: ${caseId}: ${JSON.stringify(gate)}`);
  if(!expectedComplete)assert(gate.reasons.some(reason=>reason.includes('intended deliverable')),`DELIVERABLE_REASON_ORACLE: ${caseId}: ${JSON.stringify(gate)}`);
  deliverableCompletionCases.push({observationId:'stage01.deliverable.'+caseId,expected:{complete:expectedComplete},actual:{complete:gate.complete,deliverable:project.job.EXACT_DELIVERABLE_REQUESTED||null,reasons:gate.reasons}});
  verificationObservations.push({checkId:'stage01.deliverable.'+caseId,requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:557'],boundary:'Actual accepted Stage01 proposal and current human confirmation completion gate',expected:{complete:expectedComplete},observed:{complete:gate.complete},passed:true,...(!expectedComplete?{violation:'STAGE01_UNDEFINED_INTENDED_DELIVERABLE',accepted:false}:{})});
}

// Stored UTF-8 text is mechanically available and must not collapse into a
// whole-file coverage assertion. Comments and line endings remain exact bytes.
const textProject=core.createBlankState('JOB-RAW-UNITIZATION');
Object.assign(textProject.job,{EXACT_USER_OBJECTIVE_VERBATIM:'Preserve the complete supplied text.',CURRENT_INPUT_VERSION:'INPUT-v001'});engine.ensureShape(textProject);
const exactText='First requirement.\r\n# Comment remains supplied context.\nLast requirement.',textBytes=new TextEncoder().encode(exactText),textArtifactId=artifactFixtureId(engine,textProject,'raw-text');
const textMetadata={artifactId:textArtifactId,filename:'requirements.txt',mediaType:'text/plain',byteSize:textBytes.length,sha256:await hash.sha256Bytes(textBytes)};
engine.registerArtifactBytes(textProject,{stage:1,...textMetadata,role:'HUMAN_INPUT'});
textProject.stages[1].authorizedFiles=[{artifactId:textArtifactId}];
textProject.projectData.userEntered.suppliedArtifactText={[textArtifactId]:{...textMetadata,text:exactText}};
const textManifest=engine.intakeCoverageManifest(textProject),textUnits=textManifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT');
assert(textUnits.length===3,'RAW_UNITIZATION_ORACLE: available text lines were replaced by whole-file accounting.');
assert(textManifest.rawUnitizationVersion==='closed-loop-raw-units/1','RAW_UNITIZATION_VERSION_ORACLE');
assert(textUnits.map(unit=>unit.rawValueText).join('')===exactText,'RAW_UNITIZATION_BYTES_ORACLE: comments or line endings were lost.');
assert(textUnits.every(unit=>unit.artifactId===textArtifactId&&unit.sourceLocation.includes('#page=1&line=')),'RAW_UNITIZATION_LOCATION_ORACLE');
const textCapture={...structuredClone(capture),inputVersion:textManifest.inputVersion,manifestSha256:textManifest.manifestSha256,units:textManifest.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserved exactly.',externalInspectionClaimed:unit.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[{statementKey:'text-'+index,text:unit.rawValueText,statementClass:'CONTEXT',sourceLocation:unit.sourceLocation}]}))};
assert(engine.evaluateIntakeAccounting(textProject,{capture:textCapture}).complete,'RAW_UNITIZATION_ACCOUNTING_CONTROL_ORACLE');
const omittedLine=structuredClone(textCapture);omittedLine.units=omittedLine.units.filter(unit=>unit.sourceUnitId!==textUnits[1].unitId);
assert(engine.evaluateIntakeAccounting(textProject,{capture:omittedLine}).reasons.some(reason=>reason.includes('omitted controlled input unit '+textUnits[1].unitId)),'RAW_UNITIZATION_OMISSION_ORACLE');

// Specification 6.5A uses strict greater-than boundaries in bytes and units.
const fileChallengeCases=[];
const challengeCases=[
  {id:'files-20',count:20,required:false},
  {id:'files-21',count:21,required:true},
  {id:'text-bytes-at',count:1,byteSize:1048576,required:false},
  {id:'text-bytes-over',count:1,byteSize:1048577,required:true},
  {id:'stored-code-text-over',count:1,byteSize:1048577,storedText:true,extension:'.py',mediaType:'application/octet-stream',required:true},
  {id:'aggregate-bytes-at',count:5,byteSize:1048576,mediaType:'application/octet-stream',required:false},
  {id:'aggregate-bytes-over',count:5,byteSize:1048576,extraByte:true,mediaType:'application/octet-stream',required:true},
  {id:'pages-at',count:1,pages:100,required:false},
  {id:'pages-over',count:1,pages:101,required:true},
  {id:'aggregate-pages-over',count:2,pages:51,required:true},
  {id:'raw-units-at',count:0,rawUnits:500,required:false},
  {id:'raw-units-over',count:0,rawUnits:501,required:true},
  // Amendment C1 and L483: the archive and each listed file member count once; directories and platform
  // metadata do not count. A ZIP that could not be listed, or one holding a nested archive, is blocked
  // material and always requires the independent challenge (L420).
  {id:'zip-members-at',count:0,archive:{files:19,directories:3,platform:4},required:false},
  {id:'zip-members-over',count:0,archive:{files:20},required:true},
  {id:'zip-members-with-files-over',count:10,archive:{files:10},required:true},
  {id:'zip-structure-blocked',count:0,archive:{blocked:true},required:true},
  {id:'zip-nested-archive',count:0,archive:{files:1,nested:true},required:true}
];
for(const testCase of challengeCases){
  const {id,count,required}=testCase;
  let project=core.createBlankState('JOB-FILE-CHALLENGE-'+id);
  Object.assign(project.job,{JOB_TITLE:'File-count challenge',EXACT_USER_OBJECTIVE_VERBATIM:'Produce a checklist.',EXPLICIT_USER_REQUIREMENTS:'Preserve the supplied statements.',CURRENT_INPUT_VERSION:'INPUT-v001'});
  engine.ensureShape(project);
  const members=[];
  for(let index=0;index<count;index++){
    const text=testCase.storedText?'a'.repeat(testCase.byteSize):testCase.pages?Array.from({length:testCase.pages},(_,page)=>'File '+index+', page '+(page+1)).join('\f'):'Statement '+index,bytes=new TextEncoder().encode(text),artifactId=artifactFixtureId(engine,project,'count-'+index);
    members.push({stage:1,artifactId,filename:'input-'+index+(testCase.extension||(testCase.mediaType?'.bin':'.txt')),mediaType:testCase.mediaType||'text/plain',byteSize:testCase.byteSize===undefined?bytes.length:testCase.byteSize+(testCase.extraByte&&index===0?1:0),sha256:await hash.sha256Bytes(bytes),role:'HUMAN_INPUT'});
    if(testCase.pages||testCase.storedText){project.projectData.userEntered.suppliedArtifactText??={};project.projectData.userEntered.suppliedArtifactText[artifactId]={...members.at(-1),text};}
  }
  if(testCase.archive){
    const {files=0,directories=0,platform=0,nested=false,blocked=false}=testCase.archive,archiveBytes=new TextEncoder().encode('Archive bytes '+id),artifactId=artifactFixtureId(engine,project,'archive-'+id),rows=[],row=(path,kind,text='')=>rows.push({index:rows.length,rawFilename:path,canonicalPath:path,byteSize:new TextEncoder().encode(text).length,sha256:hash.sha256Text(text),crc32:0,compressionMethod:0,kind,...(kind==='FILE'?{text}:{})});
    for(let index=0;index<directories;index++)row('folder-'+index+'/','DIRECTORY');
    for(let index=0;index<platform;index++)row('__MACOSX/._member-'+index+'.txt','PLATFORM_METADATA','resource fork '+index);
    if(nested)row('inner.zip','NESTED_ARCHIVE','PK nested archive bytes');
    for(let index=0;index<files;index++)row('member-'+index+'.txt','FILE','Member statement '+index+'\n');
    members.push({stage:1,artifactId,filename:'bundle-'+id+'.zip',mediaType:'application/zip',byteSize:archiveBytes.length,sha256:await hash.sha256Bytes(archiveBytes),role:'HUMAN_INPUT'});
    project.projectData.userEntered.suppliedArchiveMembers={[artifactId]:{schema:'closed-loop-supplied-archive-members/1',parserVersion:'closed-loop-inbound-zip/1',archiveSha256:members.at(-1).sha256,archiveByteSize:archiveBytes.length,status:blocked?'BLOCKED':'ENUMERATED',...(blocked?{blockedCode:'INBOUND_ARCHIVE_CRC_MISMATCH'}:{}),members:blocked?[]:rows}};
  }
  engine.registerArtifactBytesBatch(project,members);
  project.stages[1].authorizedFiles=members.map(({artifactId})=>({artifactId}));
  if(testCase.rawUnits){
    const baseUnits=engine.intakeCoverageManifest(project).unitCount;
    project.projectData.userEntered.thresholdStatements=Array.from({length:testCase.rawUnits-baseUnits},(_,index)=>'Raw statement '+index);
    assert(engine.intakeCoverageManifest(project).unitCount===testCase.rawUnits,'CHALLENGE_UNIT_SETUP_ORACLE: '+id);
  }
  const current=engine.intakeCoverageManifest(project),accounting={...structuredClone(capture),inputVersion:current.inputVersion,manifestSha256:current.manifestSha256,units:current.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserve supplied statements.',externalInspectionClaimed:unit.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[{statementKey:'count-'+index,text:testCase.storedText&&unit.kind==='SUPPLIED_MATERIAL_CONTENT'?'The source file contains exactly 1,048,577 ASCII a characters.':unit.rawValueText,statementClass:'CONTEXT',sourceLocation:unit.sourceLocation}]}))};
  assert(engine.evaluateIntakeAccounting(project,{capture:accounting}).complete,'FILE_CHALLENGE_SETUP_ORACLE: complete accounting is required before checking the challenge gate.');
  const preparedContext=engine.preparePromptContext(project,1,{operation:'COMPLETE'}),instruction=prompts.buildPromptRecord(1,project,preparedContext.options);
  // The Stage 01 instruction explains the archive unit kinds only when a supplied ZIP is in the manifest.
  assert(instruction.prompt.includes('A unit whose kind is SUPPLIED_ARCHIVE_MEMBER is the member at memberPath')===Boolean(testCase.archive),'ZIP_INSTRUCTION_MEMBER_WORDING_ORACLE: '+id);
  assert(instruction.prompt.includes('whose unitizationBasis is ZIP_STRUCTURE_BLOCKED is a ZIP the application could not list')===Boolean(testCase.archive),'ZIP_INSTRUCTION_BLOCKED_WORDING_ORACLE: '+id);
  project.projectData.generatedPrompts.push(instruction);
  const response={...envelope(accounting),jobId:project.job.JOB_ID,operation:instruction.operation,promptIdentity:{instructionId:instruction.instructionId,bodySha256:instruction.bodySha256,contractSha256:instruction.contractSha256,contextSignature:instruction.contextSignature},scope:instruction.scope};
  const prepared=ingestion.prepare(project,{stage:1,text:JSON.stringify(response),promptRecord:instruction});
  assert(prepared.validation.valid,'FILE_CHALLENGE_SETUP_ORACLE: '+JSON.stringify(prepared.validation.issues));
  const committed=ingestion.commit(prepared.project,prepared.proposal.proposalId,{operator:'COUNT_BOUNDARY_FIXTURE'});project=committed.project;
  engine.recordStageConfirmation(project,1,true,'The represented intake matches the supplied intent.','COUNT_BOUNDARY_FIXTURE',{acceptedChangeId:committed.acceptedChange.changeId,inputVersion:project.job.CURRENT_INPUT_VERSION,instructionId:instruction.instructionId,contextSignature:instruction.contextSignature});
  const gate=engine.gate(1,project);
  assert(gate.complete===!required,'FILE_CHALLENGE_THRESHOLD_ORACLE: '+id+': '+JSON.stringify(gate));
  if(required){
    assert(gate.reasons.some(reason=>reason.includes('SEMANTIC_CHALLENGE')),'FILE_CHALLENGE_REASON_ORACLE');
    assert(engine.operationalNextAction(project,1).operation==='SEMANTIC_CHALLENGE','FILE_CHALLENGE_NEXT_ACTION_ORACLE');
    const continuation=ingestion.prepareStageContinuation(project,{stage:1});
    assert(continuation?.prompt.operation==='SEMANTIC_CHALLENGE','FILE_CHALLENGE_CONTINUATION_ORACLE');
    assert(continuation.prompt.contextManifest.semanticReviewBinding.bindingStatus==='BOUND','FILE_CHALLENGE_INDEPENDENCE_ORACLE');
    project=continuation.project||project;
    const challenge=continuation.prompt,review={...response,promptIdentity:{instructionId:challenge.instructionId,bodySha256:challenge.bodySha256,contractSha256:challenge.contractSha256,contextSignature:challenge.contextSignature},operation:challenge.operation,scope:challenge.scope,stageData:{},records:{semanticChallenges:[recordProposal(schema,'semanticChallenges',{tempKey:'count-review',overrides:{FINDINGS:'Every supplied statement is represented.',DISPOSITION:'ACCEPTED',REASONING:'An independent context compared the intake to the supplied files.'}})]}};
    Object.assign(review,{packageId:challenge.packageId,operationReservationId:challenge.operationReservationId,challengeNonce:challenge.challengeNonce});
    const transport={authority:'NONAUTHORITATIVE_TEXT_FALLBACK',materializedAsResponseFile:true,packageId:challenge.packageId,operationReservationId:challenge.operationReservationId,challengeNonce:challenge.challengeNonce,promptIdentity:review.promptIdentity};
    const reviewed=ingestion.prepare(project,{stage:1,text:JSON.stringify(review),promptRecord:challenge,transport});
    assert(reviewed.validation.valid,'FILE_CHALLENGE_REVIEW_SETUP_ORACLE: '+JSON.stringify(reviewed.validation.issues));
    const acceptedReview=ingestion.commit(reviewed.project,reviewed.proposal.proposalId,{operator:'COUNT_BOUNDARY_FIXTURE',replacementConfirmation:ingestion.acceptanceImpact(reviewed.project,reviewed.proposal.proposalId)});project=acceptedReview.project;
    engine.recordStageConfirmation(project,1,true,'The reviewed intake matches the supplied intent.','COUNT_BOUNDARY_FIXTURE',{acceptedChangeId:acceptedReview.acceptedChange.changeId,inputVersion:project.job.CURRENT_INPUT_VERSION});
    assert(engine.gate(1,project).complete,'FILE_CHALLENGE_COMPLETION_ORACLE: a current accepted independent review must close the challenge.');
  }
  if(testCase.archive){const listed=engine.intakeCoverageManifest(project).units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER').length;assert(listed===(testCase.archive.blocked?0:(testCase.archive.files||0)+(testCase.archive.nested?1:0)),'ZIP_CHALLENGE_MEMBER_UNITS_ORACLE: '+id);}
  fileChallengeCases.push({id,count,required,complete:gate.complete,result:'PASS'});
}
// Specification 6.5A: "A material uncovered unit, broad exclusion, INACCESSIBLE_OR_BLOCKED material, material
// uncertainty, contradiction, or operator request triggers regardless of size." The broad exclusion the application
// itself can observe is a supplied file whose whole content the accepted accounting disposes as
// NO_PROJECT_RELEVANT_INFORMATION. It is recorded on the accepted author change and requires the independent challenge
// whatever the size of the intake. A partial exclusion, an excluded identical copy of bytes that are otherwise used, an
// excluded human-entered unit, and intake accepted before this rule existed require nothing.
async function exclusionChallengeOracle(rt){
 const {core:c,engine:e,prompts:pr,ingestion:ing,schema:s,hash:h}=rt,local=value=>rt.parse(JSON.stringify(value)),observations=[];
 const note='Unrelated line one.\nUnrelated line two.\n',text=(name,value=note)=>({name,mediaType:'text/plain',bytes:new TextEncoder().encode(value),text:value}),isFile=unit=>Boolean(unit.artifactId);
 const cases=[
  {id:'whole-text-file-excluded',files:[text('note.txt')],exclude:isFile,required:true},
  {id:'file-content-excluded-inventory-kept',files:[text('note.txt')],exclude:unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT',required:true},
  {id:'file-without-subdivision-excluded',files:[{name:'scan.bin',mediaType:'application/octet-stream',bytes:Uint8Array.from([0,1,2,3,255,254]),text:null}],exclude:isFile,required:true},
  {id:'every-identical-copy-excluded',files:[text('note.txt'),text('note-copy.txt')],exclude:isFile,required:true},
  {id:'one-of-two-files-excluded',files:[text('used.txt','A used statement.\n'),text('note.txt')],exclude:(unit,ids)=>unit.artifactId===ids[1],required:true},
  {id:'one-line-excluded',files:[text('note.txt')],exclude:(unit,ids,units)=>unit===units.find(row=>row.kind==='SUPPLIED_MATERIAL_CONTENT'),required:false},
  {id:'inventory-only-excluded',files:[text('note.txt')],exclude:unit=>unit.kind==='SUPPLIED_MATERIAL',required:false},
  {id:'identical-copy-excluded-original-used',files:[text('note.txt'),text('note-copy.txt')],exclude:(unit,ids)=>unit.artifactId===ids[1],required:false},
  {id:'human-entered-unit-excluded',files:[text('note.txt')],exclude:(unit,ids,units)=>unit===units.find(row=>!row.artifactId),required:false},
  {id:'nothing-excluded',files:[text('note.txt')],exclude:()=>false,required:false}
 ];
 for(const testCase of cases){
  const {id,required}=testCase;
  let project=c.createBlankState('JOB-EXCLUSION-CHALLENGE-'+id);
  Object.assign(project.job,{JOB_TITLE:'Exclusion challenge',EXACT_USER_OBJECTIVE_VERBATIM:'Produce a checklist.',EXPLICIT_USER_REQUIREMENTS:'Preserve the supplied statements.',CURRENT_INPUT_VERSION:'INPUT-v001'});
  e.ensureShape(project);
  const members=[];
  for(const [index,file]of testCase.files.entries()){
   const artifactId=artifactFixtureId(e,project,'excluded-'+index);
   members.push({stage:1,artifactId,filename:file.name,mediaType:file.mediaType,byteSize:file.bytes.length,sha256:await h.sha256Bytes(file.bytes),role:'HUMAN_INPUT'});
   if(file.text!==null){project.projectData.userEntered.suppliedArtifactText??=local({});project.projectData.userEntered.suppliedArtifactText[artifactId]=local({...members.at(-1),text:file.text});}
  }
  e.registerArtifactBytesBatch(project,local(members));
  project.stages[1].authorizedFiles=local(members.map(({artifactId})=>({artifactId})));
  const current=e.intakeCoverageManifest(project),ids=members.map(member=>member.artifactId);
  assert(testCase.files.every((file,index)=>current.units.some(unit=>unit.artifactId===ids[index]&&unit.kind==='SUPPLIED_MATERIAL_CONTENT')===(file.text!==null)),'STAGE01_EXCLUSION_SETUP_ORACLE: '+id+': text files have content units and a file without subdivision has none');
  const accounting={...structuredClone(capture),inputVersion:current.inputVersion,manifestSha256:current.manifestSha256,units:current.units.map((unit,index)=>testCase.exclude(unit,ids,current.units)?{sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'NO_PROJECT_RELEVANT_INFORMATION',reason:'Unrelated to the requested checklist.',externalInspectionClaimed:unit.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[]}:{sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'RETAINED_AS_CONTEXT',reason:'Preserve supplied statements.',externalInspectionClaimed:unit.kind==='SUPPLIED_MATERIAL'?true:undefined,extractedStatements:[{statementKey:'excluded-'+index,text:unit.rawValueText,statementClass:'CONTEXT',sourceLocation:unit.sourceLocation}]})};
  assert(e.evaluateIntakeAccounting(project,{capture:JSON.stringify(accounting)}).complete,'STAGE01_EXCLUSION_SETUP_ORACLE: '+id+': complete accounting is required: '+JSON.stringify(e.evaluateIntakeAccounting(project,{capture:JSON.stringify(accounting)}).reasons));
  const preparedContext=e.preparePromptContext(project,1,local({operation:'COMPLETE'})),instruction=pr.buildPromptRecord(1,project,preparedContext.options);
  project.projectData.generatedPrompts.push(instruction);
  const response={...envelope(accounting),jobId:project.job.JOB_ID,operation:instruction.operation,promptIdentity:{instructionId:instruction.instructionId,bodySha256:instruction.bodySha256,contractSha256:instruction.contractSha256,contextSignature:instruction.contextSignature},scope:instruction.scope};
  const prepared=ing.prepare(project,{stage:1,text:JSON.stringify(response),promptRecord:instruction});
  assert(prepared.validation.valid,'STAGE01_EXCLUSION_SETUP_ORACLE: '+id+': '+JSON.stringify(prepared.validation.issues));
  const committed=ing.commit(prepared.project,prepared.proposal.proposalId,local({operator:'EXCLUSION_FIXTURE'}));project=committed.project;
  const recorded=JSON.stringify(committed.acceptedChange.omissionChallengeTriggers||[]);
  assert(recorded===JSON.stringify(required?['SUPPLIED_FILE_WITHOUT_PROJECT_RELEVANT_INFORMATION']:[]),'STAGE01_EXCLUSION_TRIGGER_RECORD_ORACLE: '+id+': recorded '+recorded);
  assert(Object.hasOwn(committed.acceptedChange,'omissionChallengeTriggers')===required,'STAGE01_EXCLUSION_TRIGGER_RECORD_ORACLE: '+id+': an accepted change without an observed trigger keeps its former shape');
  e.recordStageConfirmation(project,1,true,'The represented intake matches the supplied intent.','EXCLUSION_FIXTURE',local({acceptedChangeId:committed.acceptedChange.changeId,inputVersion:project.job.CURRENT_INPUT_VERSION,instructionId:instruction.instructionId,contextSignature:instruction.contextSignature}));
  const gate=e.gate(1,project);
  assert(gate.complete===!required,'STAGE01_EXCLUSION_CHALLENGE_ORACLE: '+id+': '+JSON.stringify(gate.reasons));
  e.recalculate(project);
  assert(project.stages[1].derivedData.SEMANTIC_CHALLENGE_STATUS===(required?'REQUIRED_REVIEW_PENDING':'NOT_REQUESTED'),'STAGE01_EXCLUSION_STATUS_ORACLE: '+id+': '+project.stages[1].derivedData.SEMANTIC_CHALLENGE_STATUS);
  if(required){
   assert(gate.reasons.includes('Stage 01 requires current independent SEMANTIC_CHALLENGE after its authored decisions.'),'STAGE01_EXCLUSION_REASON_ORACLE: '+id);
   assert(e.operationalNextAction(project,1).operation==='SEMANTIC_CHALLENGE','STAGE01_EXCLUSION_NEXT_ACTION_ORACLE: '+id);
   // Intake accepted before this rule existed carries no recorded trigger and is not reopened.
   const earlier=local(project);delete e.acceptedChanges(earlier,1).at(-1).omissionChallengeTriggers;
   assert(e.gate(1,earlier).complete,'STAGE01_EXCLUSION_EARLIER_ACCEPTANCE_ORACLE: '+id+': '+JSON.stringify(e.gate(1,earlier).reasons));
   const continuation=ing.prepareStageContinuation(project,local({stage:1}));
   assert(continuation?.prompt.operation==='SEMANTIC_CHALLENGE'&&continuation.prompt.contextManifest.semanticReviewBinding.bindingStatus==='BOUND','STAGE01_EXCLUSION_CONTINUATION_ORACLE: '+id);
   project=continuation.project||project;
   const challenge=continuation.prompt,review={...response,promptIdentity:{instructionId:challenge.instructionId,bodySha256:challenge.bodySha256,contractSha256:challenge.contractSha256,contextSignature:challenge.contextSignature},operation:challenge.operation,scope:challenge.scope,stageData:{},records:{semanticChallenges:[recordProposal(s,'semanticChallenges',{tempKey:'exclusion-review',overrides:{FINDINGS:'The excluded supplied file holds nothing relevant to the requested checklist.',DISPOSITION:'ACCEPTED',REASONING:'An independent context read the supplied file and compared it with the accepted accounting.'}})]},packageId:challenge.packageId,operationReservationId:challenge.operationReservationId,challengeNonce:challenge.challengeNonce};
   const reviewed=ing.prepare(project,local({stage:1,text:JSON.stringify(review),promptRecord:challenge,transport:{authority:'NONAUTHORITATIVE_TEXT_FALLBACK',materializedAsResponseFile:true,packageId:challenge.packageId,operationReservationId:challenge.operationReservationId,challengeNonce:challenge.challengeNonce,promptIdentity:review.promptIdentity}}));
   assert(reviewed.validation.valid,'STAGE01_EXCLUSION_REVIEW_SETUP_ORACLE: '+id+': '+JSON.stringify(reviewed.validation.issues));
   const acceptedReview=ing.commit(reviewed.project,reviewed.proposal.proposalId,{operator:'EXCLUSION_FIXTURE',replacementConfirmation:ing.acceptanceImpact(reviewed.project,reviewed.proposal.proposalId)});project=acceptedReview.project;
   e.recordStageConfirmation(project,1,true,'The reviewed intake matches the supplied intent.','EXCLUSION_FIXTURE',local({acceptedChangeId:acceptedReview.acceptedChange.changeId,inputVersion:project.job.CURRENT_INPUT_VERSION}));
   assert(e.gate(1,project).complete,'STAGE01_EXCLUSION_COMPLETION_ORACLE: '+id+': a current accepted independent review must close the challenge: '+JSON.stringify(e.gate(1,project).reasons));
  }
  observations.push({id,files:testCase.files.length,required,result:'PASS'});
 }
 return observations;
}
const exclusionChallengeCases=await exclusionChallengeOracle({core,engine,prompts,ingestion,schema,hash,parse:JSON.parse});
assert(exclusionChallengeCases.length===10,'STAGE01_EXCLUSION_POPULATION_ORACLE: '+exclusionChallengeCases.length);
// Detecting controls: the same oracle against the actual engine source with one part of the rule changed.
const exclusionChallengeFaults=[];
for(const [name,before,after,oracle]of [
 ['excluded-file-requires-nothing',"if([...excludedBytes.values()].some(Boolean))triggers.push('SUPPLIED_FILE_WITHOUT_PROJECT_RELEVANT_INFORMATION');",'','STAGE01_EXCLUSION_TRIGGER_RECORD_ORACLE: whole-text-file-excluded'],
 ['only-the-inventory-unit-counts',"(content.length?content:[file]).every(","[file].every(",'STAGE01_EXCLUSION_TRIGGER_RECORD_ORACLE: file-content-excluded-inventory-kept'],
 ['identical-copies-counted-separately',"(excludedBytes.get(bytes)??true)&&excluded","(excludedBytes.get(bytes)??false)||excluded",'STAGE01_EXCLUSION_TRIGGER_RECORD_ORACLE: identical-copy-excluded-original-used'],
 ['recorded-trigger-ignored-by-the-gate',"if((n===1||n===3)&&author&&safe(author.omissionChallengeTriggers).length)requested.add('SEMANTIC_CHALLENGE');","if(n===3&&author&&safe(author.omissionChallengeTriggers).length)requested.add('SEMANTIC_CHALLENGE');",'STAGE01_EXCLUSION_CHALLENGE_ORACLE: whole-text-file-excluded']
]){
 const source=fs.readFileSync('workflow-engine.js','utf8');assert(source.split(before).length===2,'STAGE01_EXCLUSION_FAULT_ANCHOR: '+name);
 const faulty=createVerifierRuntime({Event:class Event{},dispatchEvent(){}});
 for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(faulty,file==='workflow-engine.js'?source.replace(before,after):fs.readFileSync(file,'utf8'),{filename:file});
 let message='';try{await exclusionChallengeOracle({core:faulty.closedLoopCore,engine:faulty.closedLoopWorkflowEngine,prompts:faulty.closedLoopPromptEngine,ingestion:faulty.closedLoopResponseIngestion,schema:faulty.closedLoopWorkflowSchema,hash:faulty.closedLoopHash,parse:vm.runInContext('JSON',faulty).parse});}catch(error){message=String(error?.message||error);}
 assert(message.startsWith(oracle),'STAGE01_EXCLUSION_FAULT_NOT_DETECTED: '+name+': '+(message||'the changed rule passed every case'));
 exclusionChallengeFaults.push(name);
}
function selectHumanAuthorityReports(reports){
  const save=reports.filter(row=>Object.hasOwn(row,'humanStageSave'));
  const authority=reports.filter(row=>Object.hasOwn(row,'humanAuthorityRoundTrip'));
  assert(reports.length===2&&save.length===1&&authority.length===1,'HUMAN_AUTHORITY_REPORT_ORACLE: expected one stage-save and one authority report.');
  return {save:save[0],authority:authority[0]};
}
const humanAuthorityReports=executionReports(await checkedVerifier(process.execPath,['verify-human-authority-roundtrip.mjs'],{encoding:'utf8'}));
const {save:humanStageSave,authority:humanAuthorityRoundTrip}=selectHumanAuthorityReports(humanAuthorityReports);
for(const [name,reports] of [
  ['missing-authority',humanAuthorityReports.filter(row=>row!==humanAuthorityRoundTrip)],
  ['duplicate-authority',[...humanAuthorityReports,humanAuthorityRoundTrip]],
  ['missing-stage-save',humanAuthorityReports.filter(row=>row!==humanStageSave)]
]){let rejected=false;try{selectHumanAuthorityReports(reports);}catch(error){rejected=error.message.includes('HUMAN_AUTHORITY_REPORT_ORACLE');}assert(rejected,'HUMAN_AUTHORITY_REPORT_MUTATION_ORACLE: '+name+' was accepted.');}
assert(humanStageSave.humanStageSave==='PASS'&&humanStageSave.actualStoreAndReload===true&&humanAuthorityRoundTrip.humanAuthorityRoundTrip==='PASS'&&humanAuthorityRoundTrip.atomicCoAcceptanceStable===true&&humanAuthorityRoundTrip.unrelatedMutationFailsClosed===true&&humanAuthorityRoundTrip.returnedAttachmentNotRawInput===true,'Integrated Stage 01 human-authority regression did not report every repaired-path proof.');
console.log(JSON.stringify({stage01IntakeClosure:true,verificationObservations,artifactIdentityBound:true,currentManifestBound:true,incompleteAccountingRejected:true,missingInspectionClaimRejected:true,missingHandoffRejected:true,legacyCaptureRejected:true,missingPassOneRejected:true,missingPassTwoRejected:true,incompleteChallengeCategoriesRejected:true,humanAuthorityRoundTripIntegrated:true,fileChallengeCases,exclusionChallengeCases,exclusionChallengeFaults,deliverableCompletionCases}));
