import assert from 'node:assert/strict';
import {artifactFixtureId} from './test-artifact-fixtures.mjs';

// This population checks required-file selection and context freshness over a
// declared canonical fixture. The separate materiality package owner exercises
// actual returned-file custody, stored ZIP bytes, and backup/import.
export function verifyComparisonArtifactInputs({fixture,engine,prompts,record,hash}){
 const cases=[],blindRunAliases=[];
 for(const stage of [13,17,19]){
  const {p,iterationId,requirementId}=fixture({iterationStage:stage===13?10:stage}),scope=prompts.scopeFor(stage,p,{},'COMPARE'),id=artifactFixtureId(engine,p,'COMPARISON-EVIDENCE-'+stage),outputId=artifactFixtureId(engine,p,'COMPARISON-OUTPUT-'+stage),unrelatedId=artifactFixtureId(engine,p,'UNRELATED-'+stage);
  for(const [artifactId,filename]of [[id,'governing.txt'],[outputId,'run-output.txt'],[unrelatedId,'unrelated.txt']])engine.registerArtifactBytes(p,{stage,artifactId,filename,mediaType:'text/plain',byteSize:5,sha256:'a'.repeat(64)});
  const evidenceId='EVIDENCE-COMPARISON-FILE-'+stage,evidence=record('evidenceRecords',stage,{KIND:'SYNTHETIC_TEST',DESCRIPTION:'Declared fixture evidence with a typed attachment dependency.',CONTENT:'The exact separately attached bytes govern this proposition.',ATTACHMENT_ID:id,STATUS:'RETAINED'},evidenceId,scope);p.projectData.evidenceRecords.push(evidence);
  const requirement=p.projectData.requirements.find(row=>row.id===requirementId);assert(requirement,'COMPARISON_ARTIFACT_CURRENT_REQUIREMENT_ORACLE');requirement.evidenceRefs=[...(requirement.evidenceRefs||[]),evidenceId];engine.refreshRecordHashes(requirement,'requirements');const run=engine.recordsForIteration(p,'runs',iterationId)[0];run.fields.OUTPUT_ARTIFACT_IDENTITIES=run.OUTPUT_ARTIFACT_IDENTITIES=outputId;engine.refreshRecordHashes(run,'runs');
  const options={stage,operation:'COMPARE',scope},handoff=engine.executionHandoff(p,options);assert.deepEqual(Array.from(handoff.send,row=>row.artifactId).sort(),[id,outputId].sort(),'COMPARISON_AUTHOR_REQUIRED_FILES_ORACLE '+stage);cases.push(stage+':author-evidence-and-run-output-exact-selection');
  // Specification 27: cross-run review is a blind-alias case at every comparison
  // (initial, corrected and confirmation). The reviewer is shown stable aliases,
  // never a true RUN_ID. Actual emitted instruction, context files and manifest.
  // Only generation readiness of the earlier stages is declared synthetic setup.
  {
   const ready=project=>{for(let n=1;n<stage;n++){project.stages[n].status='COMPLETE';project.stages[n].gate={complete:true,blocked:false,reasons:[]};}return project;};
   const q=ready(engine.clone(p)),context=engine.preparePromptContext(q,stage,{operation:'COMPARE',scope}),prompt=prompts.buildPromptRecord(stage,ready(q),context.options),files=prompts.materializePromptContextFiles(prompt,q),carried=[prompt.prompt,...files.map(file=>file.text),JSON.stringify(prompts.promptFileManifest(prompt))].join('\n'),aliases=prompt.contextManifest.blindAliasMap,runIds=engine.recordsForIteration(q,'runs',iterationId).map(row=>engine.recordId(row,'runs'));
   assert.equal(runIds.length,10,'COMPARISON_BLIND_ALIAS_SETUP_ORACLE '+stage);
   for(const runId of runIds){
    const entries=aliases.filter(row=>row.kind==='RUN_ID'&&row.canonicalId===runId);
    assert.equal(entries.length,1,'COMPARISON_BLIND_ALIAS_ORACLE '+stage+': a compared run has no single application alias.');
    assert.match(entries[0].alias,/^REVIEW-SAMPLE-[0-9A-F]{12}$/,'COMPARISON_BLIND_ALIAS_SHAPE_ORACLE '+stage);
    assert.equal(carried.includes(runId),false,'COMPARISON_BLIND_TRUE_RUN_ID_ORACLE '+stage+': a true RUN_ID was published to the cross-run reviewer.');
    assert.equal(carried.includes(entries[0].alias),true,'COMPARISON_BLIND_ALIAS_PUBLISHED_ORACLE '+stage);
   }
   assert.equal(new Set(aliases.map(row=>row.alias)).size,aliases.length,'COMPARISON_BLIND_ALIAS_UNIQUE_ORACLE '+stage);
   assert.equal(carried.includes('blindAliasMap'),false,'COMPARISON_BLIND_MAPPING_HIDDEN_ORACLE '+stage);
   const again=ready(engine.clone(p)),repeatedOptions=engine.preparePromptContext(again,stage,{operation:'COMPARE',scope}).options,repeated=prompts.buildPromptRecord(stage,ready(again),repeatedOptions).contextManifest.blindAliasMap;
   assert.deepEqual(JSON.parse(JSON.stringify(repeated)),JSON.parse(JSON.stringify(aliases)),'COMPARISON_BLIND_ALIAS_STABLE_ORACLE '+stage);
   blindRunAliases.push({stage,comparedRuns:runIds.length,aliasedComparedRuns:runIds.length,trueRunIdsPublished:0,mappingHidden:true,stableForSameInputs:true});
  }
  const absentEvidence=engine.clone(p);absentEvidence.projectData.evidenceRecords=absentEvidence.projectData.evidenceRecords.filter(row=>row.id!==evidenceId);assert.throws(()=>engine.executionHandoff(absentEvidence,options),{code:'COMPARISON_EVIDENCE_UNAVAILABLE'});cases.push(stage+':missing-required-evidence-rejected');
  for(const [name,mutate]of [['missing',q=>{q.projectData.artifacts=q.projectData.artifacts.filter(row=>row.id!==id);}],['ambiguous',q=>q.projectData.artifacts.push(engine.clone(q.projectData.artifacts.find(row=>row.id===id)))],['foreign-owner',q=>{const a=q.projectData.artifacts.find(row=>row.id===id);a.jobId='FOREIGN-JOB';engine.refreshRecordHashes(a,'artifacts');}],['stale-scope',q=>{const a=q.projectData.artifacts.find(row=>row.id===id);a.scope.candidateId='CANDIDATE-FOREIGN';engine.refreshRecordHashes(a,'artifacts');}]]){const q=engine.clone(p);mutate(q);assert.throws(()=>engine.executionHandoff(q,options),{code:'COMPARISON_ARTIFACT_UNAVAILABLE'},'COMPARISON_REQUIRED_FILE_IDENTITY_ORACLE '+stage+' '+name);cases.push(stage+':'+name+'-artifact-rejected');}
  const unavailable=engine.clone(p),a=unavailable.projectData.artifacts.find(row=>row.id===id);a.fields.AVAILABILITY=a.AVAILABILITY='UNKNOWN';engine.refreshRecordHashes(a,'artifacts');assert(engine.executionHandoff(unavailable,options).send.some(row=>row.artifactId===id&&row.availability==='UNKNOWN'),'COMPARISON_REQUIRED_FILE_NOT_SILENTLY_OMITTED_ORACLE');cases.push(stage+':unavailable-file-remains-required');
  const noReference=engine.clone(p);noReference.projectData.evidenceRecords.find(row=>row.id===evidenceId).fields.ATTACHMENT_ID=noReference.projectData.evidenceRecords.find(row=>row.id===evidenceId).ATTACHMENT_ID='NONE';engine.refreshRecordHashes(noReference.projectData.evidenceRecords.find(row=>row.id===evidenceId),'evidenceRecords');assert.deepEqual(Array.from(engine.executionHandoff(noReference,options).send,row=>row.artifactId),[outputId]);cases.push(stage+':legacy-optional-reference-omission-preserved');
 }
 return {comparisonArtifactInputs:'PASS',synthetic:true,actualStorage:false,actualBrowser:false,blindRunAliases,boundary:'Current COMPARE AUTHOR13/17/19 required artifact selection over declared canonical fixtures; exact evidence and run output identities, unavailable/missing/foreign/stale/ambiguous controls. No actual Blob or external actor claim; actual ZIP/file custody is separately tested.',cases};
}
