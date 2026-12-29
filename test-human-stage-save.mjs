import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {projectStoreRuntime,bindAcceptanceUi} from './test-project-store-runtime.mjs';

// Execute the existing Save human inputs handler with its normal engine and
// transactional store. The DOM supplies declared input controls only; this is
// not a browser accessibility check or proof of a genuine person's identity.
export async function verifyHumanStageSave({sourceOverrides={}}={}){
 const r=projectStoreRuntime({sourceOverrides}),h=r.runtime.closedLoopHash,app=sourceOverrides['app-core.js']??fs.readFileSync('app-core.js','utf8'),start=app.indexOf('function prepareHumanStageFields('),end=app.indexOf('async function saveHumanAnswers(',start);
 assert(start>=0&&end>start,'HUMAN_STAGE_SAVE_HANDLER_OWNER_ORACLE');
 let current=await r.store.createProject({commandId:'SYNTHETIC-HUMAN-STAGE-SAVE'}),controls=[],renders=0,editingCopies=0;
 const copySelection=(value,copy)=>{assert.equal(copy,r.engine.copyProjectForEditing);editingCopies++;return copy(value);};
 Object.assign(r.runtime,{engine:r.engine,clone:copySelection,current,document:{querySelectorAll:()=>controls},$:()=>({value:'Synthetic operator'}),render:()=>{renders++;},persistReplacement:async next=>{current=await r.store.writeProject(next,{expectedProjectRevision:current.revision});r.runtime.current=current;}});
 vm.runInContext(app.slice(start,end)+'\nglobalThis.saveHumanStageFixture=saveHumanStageFields;',r.runtime,{filename:'app-core.js:actual-save-human-stage-inputs'});
 const savedFields=[];
 verifyEditingContainerCopy(r);
 for(const [stage,field,value]of [[1,'JOB_TITLE','  Exact title\n<value>  '],[10,'FREEZE_OWNER','  Synthetic freeze owner  ']]){
  current.activeStage=stage;r.runtime.current=current;controls=[{dataset:{humanStageField:field},value}];
  const revision=current.revision,oldInput=current.job.CURRENT_INPUT_VERSION,decisions=h.sha256Value(current.projectData.humanDecisions);
  try{await r.runtime.saveHumanStageFixture();}catch(error){assert.fail('HUMAN_STAGE_SAVE_COMMIT_ORACLE: conforming human stage input must commit: '+error.message);}
  const reloaded=await r.store.readProject(current.job.JOB_ID);
  assert.equal(reloaded.revision,revision+1,'HUMAN_STAGE_SAVE_REVISION_ORACLE');assert.equal(reloaded.stages[stage].humanData[field],value,'HUMAN_STAGE_SAVE_VERBATIM_ORACLE');
  assert.equal(editingCopies,savedFields.length+1,'Each changed stage must prepare one isolated edit snapshot');
  assert.notEqual(reloaded.job.CURRENT_INPUT_VERSION,oldInput,'HUMAN_STAGE_SAVE_INPUT_VERSION_ORACLE');
  assert.equal(h.sha256Value(reloaded.projectData.humanDecisions),decisions,'HUMAN_STAGE_SAVE_NO_INVENTED_AUTHORITY_ORACLE');
  const event=reloaded.projectData.history.findLast(row=>row.type==='HUMAN_STAGE_INPUT_RECORDED'&&row.stage===stage&&row.field===field);
  assert(event&&event.value===value&&event.identityAssurance==='SELF_ASSERTED','HUMAN_STAGE_SAVE_HISTORY_ORACLE');
  const input=reloaded.projectData.inputVersions.at(-1);assert.equal(input.payload.stageInputs[String(stage)][field],value,'HUMAN_STAGE_SAVE_VERSIONED_VALUE_ORACLE');
  assert.equal(r.store.validateProjectIntegrity(reloaded).valid,true,'HUMAN_STAGE_SAVE_INTEGRITY_ORACLE');
  current=reloaded;r.runtime.current=current;savedFields.push({stage,field,verbatim:true,committedAndReloaded:true,versioned:true,historyRetained:true});
 }
 const negatives=[];
 for(const value of [null,17,true,['wrong array'],{wrong:'object'}]){
  const candidate=r.copy(current),before=h.sha256Value(candidate);
  assert.throws(()=>r.engine.recordHumanDecision(candidate,{stage:10,field:'FREEZE_OWNER',value:r.copy(value)}),error=>error.code==='INVALID_HUMAN_STAGE_INPUT'&&error.issues.some(row=>row.path==='/stages/10/humanData/FREEZE_OWNER'),'HUMAN_STAGE_SAVE_TYPE_ORACLE');
  assert.equal(h.sha256Value(candidate),before,'HUMAN_STAGE_SAVE_REJECTION_ATOMIC_ORACLE');negatives.push(value===null?'null':Array.isArray(value)?'array':typeof value);
 }
 const before=h.sha256Value(current);assert.throws(()=>r.engine.recordHumanDecision(current,{stage:10,field:'CANDIDATE_ID',value:'invented'}),/Application-owned fields may change only/,'HUMAN_STAGE_SAVE_OWNER_ORACLE');assert.equal(h.sha256Value(current),before);
 const checkpoint=await r.store.historyList(current.job.JOB_ID);assert(checkpoint.entries.length>=3,'HUMAN_STAGE_SAVE_CHECKPOINT_ORACLE');
 const preparation=await verifyPreparationBoundary(r,current,app,sourceOverrides);
 return {preparation,humanStageSave:'PASS',savedFields,malformedTypesRejected:negatives,applicationFieldRejected:true,noUnregisteredDecisionCreated:true,rejectionPreservesState:true,renderCount:renders,actualHandler:true,actualStoreAndReload:true,synthetic:true,actualBrowser:false,sourceHashes:{appCore:createHash('sha256').update(app).digest('hex'),engine:createHash('sha256').update(sourceOverrides['workflow-engine.js']||fs.readFileSync('workflow-engine.js','utf8')).digest('hex')},scopeLimit:'Existing schema-authorized human stage input save; no new purpose, genuine human attestation, stage completion, or broader stage-field ownership conformance claimed.'};
}

// Prior UI orchestration retained verbatim as a portable differential oracle.
// It runs the current actual engine; this compares ordering/clone/persistence
// boundaries, not a historical engine or a full paged-write implementation.
const PREVIOUS_HANDLER="async function saveHumanStageFields(){const next=clone(current),stage=next.activeStage,changed=[];for(const x of document.querySelectorAll('[data-human-stage-field]')){const field=x.dataset.humanStageField,value=x.value;if(next.stages[stage].humanData[field]!==value){engine.recordHumanDecision(next,{stage,field,value,operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});changed.push(field);}}if(changed.length){engine.recordHumanInputVersion(next,changed.map(x=>`STAGE_${stage}:${x}`),'HUMAN_OPERATOR');if(current.stages[stage].status==='COMPLETE')engine.invalidateStageForAuthorityChange(next,{stage,reason:'Human-owned stage input changed after completion.',operatorLabel:$('#operator-label')?.value.trim()||'HUMAN_OPERATOR'});await persistReplacement(next);}render();}";
const PREVIOUS_HANDLER_SHA='074732b90fa0bbac8ff4d62b157a7e0b6f894e1e1d91b42aa2d87f78e56e461f';
function verifyEditingContainerCopy(r){
 const project=vm.runInContext(`(()=>{const row={body:'original text '.repeat(65536)},rows=new Array(4);rows[1]=row;rows[3]=row;return {rows,previous:row};})()`,r.runtime);
 const native=r.runtime.structuredClone;
 let nativeCalls=0;
 r.runtime.structuredClone=value=>{nativeCalls++;return structuredClone(value);};
 try{
  const saved=r.engine.copyProjectForEditing(project);
  assert.equal(nativeCalls,0,'Editing an ordinary project serialized its retained text');
  assert.notEqual(saved.rows,project.rows);
  assert.notEqual(saved.previous,project.previous);
  assert.equal(saved.previous,saved.rows[1]);assert.equal(saved.rows[1],saved.rows[3]);
  assert.equal(saved.previous.body,project.previous.body);
  assert.equal(0 in saved.rows,false);
  saved.previous.body='updated';
  assert.ok(project.previous.body.startsWith('original text'));
  const exotic=vm.runInContext('({date:new Date(123)})',r.runtime);
  assert.equal(r.engine.copyProjectForEditing(exotic).date.valueOf(),123);
  assert.equal(nativeCalls,1);
 }finally{r.runtime.structuredClone=native;}
}
function actualPreparationSource(app){const start=app.indexOf('function prepareHumanStageFields('),end=app.indexOf('async function saveHumanAnswers(',start);assert(start>=0&&end>start&&app.slice(start,end).includes('async function saveHumanStageFields('),'HUMAN_STAGE_PREPARATION_ACTUAL_OWNER_ORACLE');return app.slice(start,end);}
async function verifyPreparationBoundary(r,seed,app,sourceOverrides){
 assert.equal(createHash('sha256').update(PREVIOUS_HANDLER).digest('hex'),PREVIOUS_HANDLER_SHA);
 const h=r.runtime.closedLoopHash,originalDate=vm.runInContext('Date',r.runtime),base=Date.parse('2026-11-30T20:00:00.000Z');let ticks=0;
 class ControlledDate extends originalDate{constructor(...args){if(args.length)super(...args);else super(base+ticks++);}static now(){return base+ticks++;}}
 const sourceBefore=h.stableStringify(seed),variants=[
  {id:'unchanged',fields:[['FREEZE_OWNER',seed.stages[10].humanData.FREEZE_OWNER]]},
  {id:'one-field',fields:[['FREEZE_OWNER','  New exact owner\n🙂  ']]},
  {id:'duplicate-edit-revert',fields:[['FREEZE_OWNER','temporary'],['FREEZE_OWNER',seed.stages[10].humanData.FREEZE_OWNER]]},
  {id:'invalid-first',fields:[['FREEZE_OWNER',17]]},
  {id:'invalid-later',fields:[['FREEZE_OWNER','valid earlier input'],['FREEZE_OWNER',null]]},
  {id:'forbidden-producer',fields:[['CANDIDATE_ID','invented']]},
  {id:'completed-stage-branch',fields:[['FREEZE_OWNER','new completed-stage input']],complete:true}
 ];
 async function run(source,variant,{forbidClone=false}={}){
  const current=r.copy(seed);current.activeStage=10;if(variant.complete)current.stages[10].status='COMPLETE';
  const before=h.stableStringify(current);let candidate=null,clones=0,persisted=0,renders=0,operatorReads=0,error=null;ticks=0;
  Object.assign(r.runtime,{Date:ControlledDate,engine:r.engine,current,clone:(value,copy=r.copy)=>{clones++;if(forbidClone)throw Error('HUMAN_STAGE_NOOP_CLONE_ORACLE');return copy(value);},document:{querySelectorAll:()=>variant.fields.map(([field,value])=>({dataset:{humanStageField:field},value:r.copy(value)}))},$:()=>{operatorReads++;return{value:'  Differential operator  '};},render:()=>renders++,persistReplacement:async next=>{persisted++;candidate=next;}});
  vm.runInContext(source+'\nglobalThis.saveHumanStageFixture=saveHumanStageFields;',r.runtime,{filename:'app-core.js:preparation-differential'});
  try{await r.runtime.saveHumanStageFixture();}catch(e){error={name:e?.name,code:e?.code||null,message:e?.message,issues:e?.issues?JSON.parse(JSON.stringify(e.issues)):null};}
  assert.equal(h.stableStringify(current),before,'HUMAN_STAGE_PREPARATION_SOURCE_UNCHANGED_ORACLE');
  return{candidate:candidate?h.stableStringify(candidate):null,error,clones,persisted,renders,operatorReads,clockCalls:ticks};
 }
 const observations=[];
 try{
  for(const variant of variants){const prior=await run(PREVIOUS_HANDLER,variant),next=await run(actualPreparationSource(app),variant);const {clones:oldClones,...oldFacts}=prior,{clones:newClones,...newFacts}=next;assert.deepEqual(newFacts,oldFacts,'HUMAN_STAGE_ORDERED_PREPARATION_DIFFERENTIAL_ORACLE '+variant.id);assert.equal(oldClones,1);assert.equal(newClones,variant.id==='unchanged'?0:1,'HUMAN_STAGE_LAZY_CLONE_COUNT_ORACLE');if(variant.id.startsWith('invalid')||variant.id==='forbidden-producer')assert.equal(next.persisted,0,'HUMAN_STAGE_INVALID_BEFORE_VIEW_ORACLE');observations.push({id:variant.id,exactPriorCandidateAndError:true,cloneCalls:newClones,persistCalls:next.persisted,operatorReads:next.operatorReads,clockCalls:next.clockCalls});}
  const unchanged=await run(actualPreparationSource(app),variants[0],{forbidClone:true});assert.equal(unchanged.error,null,'HUMAN_STAGE_NOOP_CLONE_ORACLE');assert.equal(unchanged.persisted,0,'HUMAN_STAGE_NOOP_PERSISTENCE_ORACLE');assert.equal(unchanged.renders,1);
  const mutations=[
   ['eager-clone','const stage=source.activeStage,changed=[];let next=null;','const stage=source.activeStage,changed=[];let next=clone(source);','unchanged','HUMAN_STAGE_NOOP_CLONE_ORACLE'],
   ['ignore-evolving-candidate','const observed=next||source;','const observed=source;','duplicate-edit-revert','HUMAN_STAGE_ORDERED_PREPARATION_DIFFERENTIAL_ORACLE'],
   ['omit-completed-invalidation',"if(source.stages[stage].status==='COMPLETE')","if(false)",'completed-stage-branch','HUMAN_STAGE_ORDERED_PREPARATION_DIFFERENTIAL_ORACLE']
  ],detected=[];
  for(const [id,before,after,target,oracle]of mutations){assert.equal(app.split(before).length-1,1,'HUMAN_STAGE_MUTANT_ANCHOR_ORACLE '+id);const variant=variants.find(x=>x.id===target),mutant=await run(actualPreparationSource(app.replace(before,after)),variant,{forbidClone:id==='eager-clone'});let caught=false;try{if(id==='eager-clone')assert.equal(mutant.error,null,oracle);else{const prior=await run(PREVIOUS_HANDLER,variant),{clones:a,...expected}=prior,{clones:b,...actual}=mutant;assert.deepEqual(actual,expected,oracle);}}catch(error){assert(error.message.includes(oracle));caught=true;}assert(caught,'HUMAN_STAGE_MUTANT_DETECTED_ORACLE '+id);detected.push({id,oracle,detected:true});}
  assert.equal(h.stableStringify(seed),sourceBefore);
  const reviewVariant={id:'review',fields:[['FREEZE_OWNER','  Exact reviewed candidate\n🙂  ']]},prepared=await run(actualPreparationSource(app),reviewVariant),candidate=r.copy(JSON.parse(prepared.candidate));
  r.runtime.Date=originalDate;
  const bindReview=(owner,project)=>{bindAcceptanceUi(owner,project,null,{source:app});Object.assign(owner.runtime,{handoffReviewMatchesSelection:()=>false,handoffReview:null,fileSelectionDrafts:{},window:{scrollX:0,scrollY:0},operationSelection:{},runSelection:{},CSS:{escape:String},prepareHumanStageFields:()=>{throw Error('HUMAN_STAGE_CONFIRM_MUST_NOT_REPREPARE_ORACLE');}});const a=app.indexOf('function captureView('),z=app.indexOf('function selectSavedView(',a);assert(a>=0&&z>a);vm.runInContext(app.slice(a,z),owner.runtime,{filename:'app-core.js:actual-pending-review-view'});};
  bindReview(r,r.copy(seed));const impact=r.store.mutationImpact(seed,candidate),candidateBytes=h.stableStringify(candidate);
  await r.runtime.showReplacementReview({impact,next:candidate,expectedProjectRevision:seed.revision});
  const retained=await r.store.readHistoryView(seed.job.JOB_ID);assert.equal(h.stableStringify(retained.pendingMutation.next),candidateBytes,'HUMAN_STAGE_EXACT_PENDING_REVIEW_ORACLE');
  const cold=projectStoreRuntime({sourceOverrides});for(const [name,rows]of r.rows)cold.rows.set(name,new Map([...rows].map(([key,row])=>[key,cold.copy(row)])));const coldProject=await cold.store.readProject(seed.job.JOB_ID);bindReview(cold,coldProject);const coldView=await cold.store.readHistoryView(seed.job.JOB_ID),review=cold.runtime.replacementReviewFromSavedView(coldView);assert.equal(cold.runtime.closedLoopHash.stableStringify(review.next),candidateBytes,'HUMAN_STAGE_COLD_REVIEW_CANDIDATE_ORACLE');cold.runtime.replacementReview=review;
  await cold.runtime.confirm();const committed=await cold.store.readProject(seed.job.JOB_ID);assert.equal(committed.stages[10].humanData.FREEZE_OWNER,candidate.stages[10].humanData.FREEZE_OWNER,'HUMAN_STAGE_CONFIRM_EXACT_CANDIDATE_ORACLE');assert.equal(cold.runtime.closedLoopHash.stableStringify(committed.projectData.inputVersions),h.stableStringify(candidate.projectData.inputVersions),'HUMAN_STAGE_CONFIRM_INPUT_IDENTITIES_ORACLE');assert.equal(cold.runtime.closedLoopHash.stableStringify(committed.projectData.history),h.stableStringify(candidate.projectData.history),'HUMAN_STAGE_CONFIRM_EVENT_IDENTITIES_ORACLE');
  return {status:'PASS',priorHandlerSha256:PREVIOUS_HANDLER_SHA,observations,noChangeClones:0,noChangePersistence:0,implementationFaults:detected,exactPersistedReviewCandidate:true,coldReviewCandidateExact:true,confirmationDidNotReprepare:true,actualStoreReviewAndConfirmation:true,completedBranchFixtureIsNotStageCompletionAuthority:true,positiveWriteStillFullProject:true,actualBrowser:false};
 }finally{r.runtime.Date=originalDate;}
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1])console.log(JSON.stringify(await verifyHumanStageSave({sourceOverrides:process.env.HUMAN_STAGE_ENGINE_SOURCE?{'workflow-engine.js':fs.readFileSync(process.env.HUMAN_STAGE_ENGINE_SOURCE,'utf8')}:{}})));
