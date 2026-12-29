import assert from 'node:assert/strict';
// Rewire each publication call site to the original single-row writes. The
// candidate helpers remain defined but cannot publish the legacy fixture.
const changes=[
  {
    "name": "root catalog read, same await",
    "before": "    const catalog=clone((await request(meta.get('recoveryCatalog')))?.value||{});",
    "after": "    const catalog=clone((await readHistoryCatalog(meta,jobId))?.value||{});"
  },
  {
    "name": "root synchronous installation",
    "before": "    meta.put({key:historyKey(jobId),value:prepared.state,updatedAt:now()});\n    catalog[jobId]={jobId,title:prepared.state.title||'Saved project',activeId:prepared.state.activeId,activeRevision:prepared.state.activeRevision||0,removed:Boolean(prepared.state.removed)};\n    meta.put({key:'recoveryCatalog',value:catalog,updatedAt:now()});",
    "after": "    installHistoryState(meta,prepared,jobId,prepared.state,historyRow);\n    installHistoryCatalog(meta,prepared,jobId,prepared.state,catalog);"
  },
  {
    "name": "ordinary installation",
    "before": "  meta.put({key:historyKey(state.jobId),value:state,updatedAt:now()});await updateRecoveryCatalog(meta,state);fault('during-history-write');",
    "after": "  installHistoryState(meta,prepared,state.jobId,state,current);await updateRecoveryCatalog(meta,state,prepared);fault('during-history-write');"
  },
  {
    "name": "ordinary/restore catalog installation",
    "before": "async function updateRecoveryCatalog(meta,state){\n  const catalog=clone((await request(meta.get('recoveryCatalog')))?.value||{});\n  catalog[state.jobId]={jobId:state.jobId,title:state.title||'Saved project',activeId:state.activeId,activeRevision:state.activeRevision||0,removed:Boolean(state.removed)};\n  meta.put({key:'recoveryCatalog',value:catalog,updatedAt:now()});\n}",
    "after": "async function updateRecoveryCatalog(meta,state,prepared){\n  const catalog=clone((await readHistoryCatalog(meta,state.jobId))?.value||{});\n  installHistoryCatalog(meta,prepared,state.jobId,state,catalog);\n}"
  },
  {
    "name": "restore installation",
    "before": "    meta.put({key:historyKey(jobId),value:updated,updatedAt:now()});await updateRecoveryCatalog(meta,updated);",
    "after": "    historyPublicationBackend(publication).installState(meta,jobId,updated,priorHistoryLayout);await updateRecoveryCatalog(meta,updated,publication);"
  },
  {
    "name": "operational preparation",
    "before": "  assertOperationalCandidate();fault('before-project-transaction');const tx=",
    "after": "  assertOperationalCandidate();prepareHistoryPublication(prepared);fault('before-project-transaction');const tx="
  },
  {
    "name": "projection refresh preparation",
    "before": "  fault('before-project-transaction');const tx=await openTransaction([PROJECTS,META],'readwrite');\n  try{const saved=await writeProjectRow(next,tx,",
    "after": "  prepareHistoryPublication(preparedHistory);fault('before-project-transaction');const tx=await openTransaction([PROJECTS,META],'readwrite');\n  try{const saved=await writeProjectRow(next,tx,"
  },
  {
    "name": "checkpoint finalized preparation",
    "before": "  if(prepared.retainedRoot&&checkpointProject===project)return commitRootCheckpoint",
    "after": "  prepareHistoryPublication(prepared);\n  if(prepared.retainedRoot&&checkpointProject===project)return commitRootCheckpoint"
  },
  {
    "name": "unchanged write preparation",
    "before": "    return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior.projectSha256,preparedHistory,",
    "after": "    prepareHistoryPublication(preparedHistory);\n    return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior.projectSha256,preparedHistory,"
  },
  {
    "name": "canonical write finalized preparation",
    "before": "  return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior?.projectSha256||null,preparedHistory,",
    "after": "  prepareHistoryPublication(preparedHistory);\n  return {project:next,options:{...options,expectedProjectRevision:revision,expectedStateSha256:prior?.projectSha256||null,preparedHistory,"
  },
  {
    "name": "clone source finalized preparation",
    "before": "      creation={receiptKey,receipt:cloneReceipt,artifacts,sourceHistory};",
    "after": "      prepareHistoryPublication(sourceHistory);\n      creation={receiptKey,receipt:cloneReceipt,artifacts,sourceHistory};"
  },
  {
    "name": "removal finalized preparation",
    "before": "  validateDeleteReceipt(receiptKey,deletionReceipt,jobId);\n  const tx=",
    "after": "  validateDeleteReceipt(receiptKey,deletionReceipt,jobId);prepareHistoryPublication(prepared);\n  const tx="
  },
  {
    "name": "restore finalized preparation",
    "before": "  if(mode==='UNDO')updated.redo=[departingId,...state.redo.filter(id=>id!==state.activeId)];else if(mode==='REDO')updated.redo=state.redo.filter(id=>id!==checkpointId);else updated.redo=[];\n  const tx=",
    "after": "  if(mode==='UNDO')updated.redo=[departingId,...state.redo.filter(id=>id!==state.activeId)];else if(mode==='REDO')updated.redo=state.redo.filter(id=>id!==checkpointId);else updated.redo=[];\n  const publication=prepareHistoryPublication({state:updated});\n  const tx="
  },
  {
    "name": "import finalized preparation",
    "before": "  fault('before-import-transaction');const tx=",
    "after": "  prepareHistoryPublication(prepared);fault('before-import-transaction');const tx="
  }
];
export function historyPublicationCounterfactual(source){for(const {name,before,after} of [...changes].reverse()){assert.equal(source.split(after).length,2,'PUBLICATION_INVERSE_SINGLE_ANCHOR '+name);source=source.replace(after,before);}return source;}
