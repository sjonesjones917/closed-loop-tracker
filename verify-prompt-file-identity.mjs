import {stage04AcceptanceFixture} from './test-fixtures.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createVerifierRuntime} from './verifier-runtime.mjs';
const runtime=createVerifierRuntime({TextEncoder,TextDecoder,Event:class Event{},dispatchEvent(){}});
for(const file of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])vm.runInContext(fs.readFileSync(file,'utf8'),runtime,{filename:file});
const {closedLoopCore:core,closedLoopWorkflowSchema:schema,closedLoopWorkflowEngine:engine,closedLoopPromptEngine:prompts}=runtime;
const p=core.createBlankState('JOB-PROMPT-FILE-IDENTITY');
Object.assign(p.job,{EXACT_USER_OBJECTIVE_VERBATIM:'Verify exact instruction bytes — café.',SUPPLIED_MATERIALS_INVENTORY:'NONE',CURRENT_INPUT_VERSION:'INPUT-FILE'});
engine.ensureShape(p);
const intake=prompts.intakeCoverageManifest(p);
p.stages[1].agentData.INPUT_SET_CONTENTS=JSON.stringify({schema:'closed-loop-stage01-capture/2',inputVersion:intake.inputVersion,manifestSha256:intake.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:intake.units.map((u,i)=>({sourceUnitId:u.unitId,sourceRawValueSha256:u.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',extractedStatements:[{statementKey:'S'+i,text:u.rawValueText||u.label,statementClass:'CONTEXT'}]}))});
Object.assign(p,stage04AcceptanceFixture({core,schema,engine,prompts,ingestion:runtime.closedLoopResponseIngestion},p.job.JOB_ID,{project:p,stageData:p.stages[1].agentData}));
let generatedOperations=0,nonExternalOperations=0,mutations=0,totalOperations=0,conditionalRejections=0;
// Section 49 zero count "Implementation-only instructions in stage prompts" (controlling specification
// Sections 0 and 0.1). Closed marker universe for text that addresses the repository implementer or names
// repository-only governance, workflow or verification material. Each marker carries one control line that
// is injected into an actual emitted instruction below to prove that this scan detects it.
// Population: the instruction emitted for each unconditional EXTERNAL_AGENT operation in this fixture.
// Conditional (deferred-subject) operations are unbound here, emit no instruction and are NOT scanned.
const implementationOnlyMarkers=[
 ['implementation-agent-address',/\bimplementation agent\b/i,'The implementation agent MUST inspect the actual repository.'],
 ['section-0-reference',/\bSection 0\b/,'Follow Section 0 before continuing.'],
 ['controlling-specification-path',/specification\/closed-loop-/,'Read specification/closed-loop-reliability-controlling-implementation-specification.txt first.'],
 ['specification-manifest-identity',/closed-loop-specification-manifest/,'Schema closed-loop-specification-manifest/1 applies.'],
 ['normative-manifest-identity',/closed-loop-normative-requirements/,'Schema closed-loop-normative-requirements/1 applies.'],
 ['requirement-evidence-bindings',/requirement-evidence-bindings/,'Update requirement-evidence-bindings.json.'],
 ['repository-workflow-file',/\.github\/workflows|pages\.yml/,'Edit .github/workflows before deployment.'],
 ['repository-verifier-file',/\b(?:verify|test|generate)-[a-z0-9-]+\.mjs\b/,'Run verify-complete.mjs and report its output.'],
 ['section-0-opening',/This is an implementation task, not an audit/i,'This is an implementation task, not an audit, discussion, or architecture exercise.'],
 ['section-0-modify-directive',/Modify the existing application directly/i,'Modify the existing application directly.'],
 ['section-0-deploy-directive',/Deploy the corrected application/i,'Deploy the corrected application.']
];
const scanImplementationOnly=text=>implementationOnlyMarkers.filter(([,pattern])=>pattern.test(text)).map(([id])=>id);
// Text that the engine copies verbatim from a stored project record is project content, not an instruction
// the application wrote. This fixture's synthetic accepted evidence records (evidence() in test-fixtures.mjs)
// name a repository file as their LOCATION, and the engine embeds those records in the context of later
// instructions. Exactly that stored field, in the one quoting form the engine emits for it, is removed
// before the scan and counted. The same file name anywhere else in an instruction is still a hit.
const implementationOnlyRecordEchoes=[{collection:'evidenceRecords',field:'LOCATION',value:'verify-full-cycle.mjs'}];
let implementationOnlyRecordEchoesRemoved=0;
const withoutStoredRecordEchoes=text=>{
 let scanned=text;
 for(const echo of implementationOnlyRecordEchoes){
  const embedded=JSON.stringify(`${JSON.stringify(echo.field)}: ${JSON.stringify(echo.value)}`).slice(1,-1),parts=scanned.split(embedded);
  if(parts.length===1)continue;
  assert.ok(p.projectData[echo.collection].some(row=>row?.fields?.[echo.field]===echo.value),'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: an excluded echo is not a stored project record value.');
  implementationOnlyRecordEchoesRemoved+=parts.length-1;scanned=parts.join('STORED-PROJECT-RECORD-FIELD');
 }
 return scanned;
};
const implementationOnlyHits=[],implementationOnlyScannedOperations=[],implementationOnlyUnscannedConditionalOperations=[];
let implementationOnlyControlInstruction=null;
for(let stage=1;stage<=30;stage++){
 if(stage>1){p.stages[stage-1].status='COMPLETE';p.stages[stage-1].gate={complete:true};}
 for(const operation of schema.STAGE_CONTRACTS[stage].operations){
  totalOperations++;
  const registry=schema.STAGE_OPERATION_REGISTRY?.[`${stage}:${operation}`];
  assert.ok(registry?.executorClass,`Missing executor classification for Stage ${stage} ${operation}.`);
  const scope=Object.fromEntries(schema.operationContract(stage,operation).scopeRequirements.map(k=>[k,k==='projectRevision'?0:k.toUpperCase()+'-IDENTITY']));
  if(registry.executorClass!=='EXTERNAL_AGENT'){
   assert.throws(
    ()=>prompts.buildPromptRecord(stage,p,{operation,scope}),
    error=>error?.code==='NON_EXTERNAL_OPERATION'&&/has no external-agent controlling prompt/.test(error.message),
    `Stage ${stage} ${operation} (${registry.executorClass}) must reject external prompt generation.`
   );
   nonExternalOperations++;
   continue;
  }
  if(registry.deferredSubjectFamily){assert.throws(()=>prompts.buildPromptRecord(stage,p,{operation,scope}),error=>error?.code==='DEFERRED_EXECUTION_UNAVAILABLE','An unbound conditional operation must not generate an executable handoff.');conditionalRejections++;implementationOnlyUnscannedConditionalOperations.push(`${stage}:${operation}`);continue;}
  const r=prompts.buildPromptRecord(stage,p,{operation,scope});
  implementationOnlyScannedOperations.push(`${stage}:${operation}`);implementationOnlyControlInstruction??=r.prompt;
  for(const id of scanImplementationOnly(withoutStoredRecordEchoes(r.prompt)))implementationOnlyHits.push(`${stage}:${operation}:${id}`);
  const bytes=Buffer.from(r.prompt,'utf8'),digest=createHash('sha256').update(bytes).digest('hex');
  assert.equal(r.bodySha256,digest,'Recorded body digest must cover the complete exported instruction.');
  assert.equal(r.fullTextSha256,digest);
  assert.equal(r.sha256,digest);
  assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(bytes),r.prompt);
  assert.ok(r.prompt.endsWith('\n'));
  assert.ok(!r.prompt.includes('\r')&&!r.prompt.startsWith('\uFEFF'));
  assert.ok(!r.prompt.includes(digest),'The prompt must not include its own hash.');
  const m=prompts.promptFileManifest(r);
  assert.equal(m.promptIdentity.bodySha256,digest);
  assert.equal(m.instruction.path,'instruction.txt');
  assert.equal(m.instruction.byteSize,bytes.length);
  assert.equal(m.instruction.sha256,digest);
  assert.match(r.prompt,/Echo its exact promptIdentity object/);
  for(const prompt of ['\uFEFF'+r.prompt,r.prompt.replace(/\n/g,'\r\n'),r.prompt.slice(0,-1),'wrapper\n'+r.prompt,r.prompt+'x']){
   assert.throws(()=>prompts.promptFileManifest({...r,prompt}),/authoritative byte identity/);mutations++;
  }
  assert.throws(()=>prompts.promptFileManifest({...r,bodySha256:'0'.repeat(64)}),/authoritative byte identity/);mutations++;
  assert.equal(prompts.promptFileManifest(r).promptIdentity.bodySha256,digest,'The repaired original remains valid.');
  generatedOperations++;
 }
}
assert.equal(totalOperations,66+conditionalRejections,'Every registered stage operation must be covered.');
assert.equal(generatedOperations,50,'Only EXTERNAL_AGENT operations may have exported prompt files.');
assert.equal(nonExternalOperations,16,'Application, human-decision, and operator-action operations must fail closed for prompt generation.');
assert.equal(implementationOnlyScannedOperations.length,generatedOperations,'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: every emitted external-agent instruction must be scanned.');
assert.equal(new Set(implementationOnlyScannedOperations).size,implementationOnlyScannedOperations.length,'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: an emitted instruction was scanned twice.');
assert.equal(implementationOnlyUnscannedConditionalOperations.length,conditionalRejections,'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: the unscanned conditional population must be exactly the rejected unbound operations.');
assert.deepEqual(implementationOnlyHits,[],'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: an emitted stage instruction contains implementation-only material.');
const implementationOnlyRecordEchoesRemovedFromInstructions=implementationOnlyRecordEchoesRemoved;
// Fault rows: the unmodified emitted instruction is clean, and each marker's control line appended to
// those exact emitted bytes is detected by that marker.
assert.deepEqual(scanImplementationOnly(withoutStoredRecordEchoes(implementationOnlyControlInstruction)),[],'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: clean control instruction was flagged.');
let implementationOnlyControlsDetected=0;
for(const [id,,control]of implementationOnlyMarkers){assert.ok(scanImplementationOnly(withoutStoredRecordEchoes(implementationOnlyControlInstruction+control+'\n')).includes(id),'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: injected control escaped marker '+id);implementationOnlyControlsDetected++;}
// The excluded value is hidden only inside its stored-record field. Named as instruction text it is a hit.
for(const echo of implementationOnlyRecordEchoes)assert.ok(scanImplementationOnly(withoutStoredRecordEchoes(implementationOnlyControlInstruction+'Run '+echo.value+' and report its output.\n')).length>0,'IMPLEMENTATION_ONLY_INSTRUCTION_ORACLE: an excluded stored value escaped the scan as instruction text: '+echo.value);
const implementationOnlyInstructionScan={population:`The instruction emitted for each of the ${implementationOnlyScannedOperations.length} unconditional EXTERNAL_AGENT operations in one synthetic project. The ${implementationOnlyUnscannedConditionalOperations.length} conditional EXTERNAL_AGENT operations are unbound in this fixture, emit no instruction and are not scanned; the ${nonExternalOperations} non-external operations have no external instruction. Stored project record fields that the engine echoes verbatim are project content and are excluded only in their exact embedded form.`,instructionsScanned:implementationOnlyScannedOperations.length,scannedOperationKeys:implementationOnlyScannedOperations,conditionalOperationsNotScanned:implementationOnlyUnscannedConditionalOperations.length,unscannedConditionalOperationKeys:implementationOnlyUnscannedConditionalOperations,nonExternalOperationsWithoutInstruction:nonExternalOperations,markerIds:implementationOnlyMarkers.map(([id])=>id),hits:implementationOnlyHits,injectedControlsDetected:implementationOnlyControlsDetected,cleanControlAccepted:true,excludedStoredRecordEchoes:implementationOnlyRecordEchoes,excludedStoredRecordEchoOccurrences:implementationOnlyRecordEchoesRemovedFromInstructions,excludedValueDetectedAsInstructionText:true};
console.log(JSON.stringify({promptFileIdentity:'PASS',totalOperations,generatedOperations,nonExternalOperations,conditionalRejections,exactExportedBytesHashed:true,manifestIdentityBound:true,noSelfReferentialHash:true,utf8LfFinalNewline:true,mutationsDetected:mutations,repairedOriginalAccepted:true,implementationOnlyInstructionScan,implementationOnlyInstructionsAbsent:implementationOnlyHits.length===0&&implementationOnlyControlsDetected===implementationOnlyMarkers.length}));
