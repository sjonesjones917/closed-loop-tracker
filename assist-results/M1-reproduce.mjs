// Synthetic audit only; loads the pinned base bytes and performs no external actions.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createVerifierRuntime} from '../verifier-runtime.mjs';
import {artifactFixtureId} from '../test-artifact-fixtures.mjs';
import {stage01AcceptanceFixture} from '../test-fixtures.mjs';
const base='ef78c7928f6f35ed6ff4be91abe081c35b371235',r=createVerifierRuntime({dispatchEvent:()=>true,Event:class{constructor(type){this.type=type;}}});
for(const f of ['workbook.js','hash.js','workflow-schema.js','test-runtime.js','workflow-engine.js','prompt-engine.js','response-ingestion.js'])createVerifierRuntime.loadScript(r,execFileSync('git',['show',base+':'+f],{encoding:'utf8',maxBuffer:20*1024*1024}),{filename:f});
const core=r.closedLoopCore,engine=r.closedLoopWorkflowEngine,hash=r.closedLoopHash,schema=r.closedLoopWorkflowSchema,prompts=r.closedLoopPromptEngine,ingestion=r.closedLoopResponseIngestion,runtime={core,engine,hash,schema,prompts,ingestion};
function project(id){const p=core.createBlankState('M1-'+id);Object.assign(p.job,{JOB_TITLE:'Synthetic audit',EXACT_USER_OBJECTIVE_VERBATIM:'Produce a checklist.',CURRENT_INPUT_VERSION:'INPUT-v001'});engine.ensureShape(p);return p;}
async function artifact(p,text,{bom=false,name='audit.txt',type='text/plain'}={}){const bytes=new TextEncoder().encode((bom?'\uFEFF':'')+text),artifactId=artifactFixtureId(engine,p,name),meta={artifactId,filename:name,mediaType:type,byteSize:bytes.length,sha256:await hash.sha256Bytes(bytes)};engine.registerArtifactBytes(p,{stage:1,...meta,role:'HUMAN_INPUT'});p.stages[1].authorizedFiles=[{artifactId}];p.projectData.userEntered.suppliedArtifactText={[artifactId]:{...meta,text:await new Blob([bytes]).text()}};return meta;}
function capture(p,disposition){const m=engine.intakeCoverageManifest(p);return {schema:'closed-loop-stage01-capture/2',inputVersion:m.inputVersion,manifestSha256:m.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:[...schema.STAGE01_OMISSION_CHALLENGE_CATEGORIES],omissionsFound:[],omissionsResolved:true},units:m.units.map((u,i)=>({sourceUnitId:u.unitId,sourceRawValueSha256:u.rawValueSha256,disposition,reason:'Synthetic audit disposition.',...(u.kind==='SUPPLIED_MATERIAL'?{externalInspectionClaimed:true}:{}),extractedStatements:disposition==='NO_PROJECT_RELEVANT_INFORMATION'?[]:[{statementKey:'s-'+i,text:u.rawValueText||u.label,statementClass:disposition==='UNRESOLVED_HUMAN_AUTHORITY'?'UNRESOLVED_HUMAN_ONLY':'CONTEXT',sourceLocation:u.sourceLocation}]}))};}
const out={base};
{
 const p=project('m00');p.job.EXACT_USER_OBJECTIVE_VERBATIM='A\n\u00a0\nB';p.job.DESIRED_SOURCE_COUNT=3;const units=engine.intakeCoverageManifest(p).units;out.m00={objectiveUnits:units.filter(u=>u.sourceLocation.startsWith('job.EXACT_USER_OBJECTIVE_VERBATIM')),countUnit:units.find(u=>u.sourceLocation==='job.DESIRED_SOURCE_COUNT')};
}
{
 const p=project('m01');await artifact(p,'gamma\ndelta\n',{bom:true});out.m01={bom:engine.intakeCoverageManifest(p).units.filter(u=>u.artifactId).map(u=>({kind:u.kind,basis:u.unitizationBasis,text:u.rawValueText}))};const q=project('m01-control');await artifact(q,'gamma\ndelta\n');out.m01.controlContentUnits=engine.intakeCoverageManifest(q).units.filter(u=>u.kind==='SUPPLIED_MATERIAL_CONTENT').length;
}
{
 const p=project('m03');await artifact(p,'x'.repeat(1048576));for(let i=0;i<11;i++){p.job.JOB_TITLE='Synthetic title '+i;engine.recordHumanInputVersion(p,['JOB_TITLE'],'SYNTHETIC_OPERATOR');}out.m03={inputVersions:p.projectData.inputVersions.length,textCopies:p.projectData.inputVersions.filter(v=>Object.values(v.payload.suppliedArtifactText||{}).some(x=>x.text.length===1048576)).length,projectJsonCharacters:JSON.stringify(p).length};
}
{
 const p=project('m05'),a=await artifact(p,'confidential fixture');engine.recordHumanInputVersion(p,['SUPPLIED_MATERIALS_INVENTORY'],'SYNTHETIC_OPERATOR');engine.withdrawStageOneSuppliedInput(p,{artifactId:a.artifactId,reason:'contains privileged fixture terms',operatorLabel:'SYNTHETIC_OPERATOR',confirmed:true});out.m05=engine.intakeCoverageManifest(p).units.filter(u=>u.sourceLocation.includes('suppliedInputChanges')).map(u=>({kind:u.kind,location:u.sourceLocation,value:u.rawValueText}));
}
for(const [id,disposition] of [['m04','NO_PROJECT_RELEVANT_INFORMATION'],['m06','UNRESOLVED_HUMAN_AUTHORITY']]){
 const p=project(id);if(id==='m04')await artifact(p,'tiny supplied file',{name:'audit.pdf',type:'application/pdf'});const c=capture(p,disposition);out[id]={accountingComplete:engine.evaluateIntakeAccounting(p,{capture:c}).complete};
 try{const accepted=stage01AcceptanceFixture(runtime,p.job.JOB_ID,{project:p,stageData:{EXACT_DELIVERABLE_REQUESTED:'A checklist',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(c)}});out[id].gate=engine.gate(1,accepted);out[id].semanticChallengeStatus=accepted.stages[1].derivedData.SEMANTIC_CHALLENGE_STATUS;out[id].humanInputRequests=accepted.projectData.humanInputRequests.length;}catch(e){out[id].error=e.message;}
}
{
 const p=project('m08');p.stages[1].agentData={EXACT_DELIVERABLE_REQUESTED:'A checklist',ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE'};p.stages[3].agentData={EXCEPTIONS_AND_EDGE_CONDITIONS:'A source exception'};out.m08=engine.obligationManifest(p).items;
 const ids=out.m08.map(o=>o.obligationId);out.m09=engine.evaluateObligationAccounting(p,{envelope:{records:{requirements:ids.map(id=>({fields:{USER_INPUT_RELATIONSHIP:id}}))},evidence:[{kind:'OBLIGATION_DISPOSITION',content:JSON.stringify({obligationId:ids[0],disposition:'blocked',reason:'Part remains blocked'})}]}}).reasons;
}
{const p=project('m13'),prepared=engine.preparePromptContext(p,1,{operation:'COMPLETE'},{preview:true}),preview={...prepared.project,revision:Number(p.revision||0)+1},draft=prompts.buildPromptRecord(1,preview,prepared.options),saved=prompts.reserveAndBuildPromptRecord(p,1,{operation:'COMPLETE'},{owningTabInstance:'SYNTHETIC_PREVIEW'}).prompt;out.m13={sameText:draft.prompt===saved.prompt,previewPackageId:draft.packageId,savedHasPackageId:Boolean(saved.packageId),previewHasReservation:Boolean(draft.operationReservationId),savedHasReservation:Boolean(saved.operationReservationId)};}
console.log(JSON.stringify(out,null,2));
