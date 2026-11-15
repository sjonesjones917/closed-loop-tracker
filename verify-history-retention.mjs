import assert from 'node:assert/strict';
import fs from 'node:fs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
const probe=process.argv.includes('--small-bound'),{store,core,engine,copy}=projectStoreRuntime(probe?{fault:{id:'SMALL-RETENTION-BOUND',file:'project-store.js',before:'maxCheckpoints:2048',after:'maxCheckpoints:4'}}:{}),cases=[];
let p=core.createBlankState('RETENTION-BOUNDARY');engine.ensureShape(p);engine.recalculate(p);p=await store.writeProject(p,{expectedProjectRevision:0});await store.beginHistorySession('RETENTION-SESSION');const start=(await store.historyList(p.job.JOB_ID)).sessions['RETENTION-SESSION'].checkpointId;
let history=await store.historyList(p.job.JOB_ID);
for(let index=history.entries.length;index<store.HISTORY_LIMITS.maxCheckpoints;index++)await store.saveCheckpoint(p.job.JOB_ID,{expectedProjectRevision:p.revision,view:copy({activeView:'Workflow',activeStage:core.STAGES[index%core.STAGES.length].number,drafts:{'#stage-output':{value:'Unaccepted draft '+index}}})});
history=await store.historyList(p.job.JOB_ID);assert.equal(history.entries.length,store.HISTORY_LIMITS.maxCheckpoints);const before=copy(history);
await assert.rejects(store.saveCheckpoint(p.job.JOB_ID,{expectedProjectRevision:p.revision,view:copy({activeStage:1,activeView:'Workflow',drafts:{'#stage-output':{value:'Beyond the retained limit'}}})}),error=>error.code==='HISTORY_LIMIT_REACHED');assert.deepEqual(await store.historyList(p.job.JOB_ID),before);assert.deepEqual(await store.readProject(p.job.JOB_ID),p);cases.push({name:'Configured checkpoint limit blocks the next save without discarding any retained point',result:'PASS',checkpoints:history.entries.length});
p=(await store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:p.revision})).project;assert.equal(p.projectData.acceptedChanges.length,0);cases.push({name:'Session start remains restorable with the complete configured history',result:'PASS'});
const exported=await store.exportPackage(p.job.JOB_ID),fresh=projectStoreRuntime(probe?{fault:{id:'SMALL-RETENTION-BOUND',file:'project-store.js',before:'maxCheckpoints:2048',after:'maxCheckpoints:4'}}:{});let imported;try{imported=await fresh.store.importPackage(exported);}catch(error){assert.fail('RETENTION_IMPORT_ORACLE: a full retained backup cannot restore: '+error.code);}
const retained=await fresh.store.historyList(p.job.JOB_ID);assert.equal(retained.entries.length,history.entries.length);assert.equal(retained.sessions['RETENTION-SESSION'].checkpointId,start);assert.deepEqual(copy(imported.projectData),p.projectData);assert.equal((await fresh.store.restoreCheckpoint(p.job.JOB_ID,start,{expectedProjectRevision:imported.revision})).project.job.JOB_ID,p.job.JOB_ID);cases.push({name:'Backup at the checkpoint limit restores every promised entry and its session start',result:'PASS'});
// A capture of a view the operator is still in (coalesceView: a scroll stop, a
// draft change, the start and end of an action) is the current view of the
// active version and adds no checkpoint. It is one checkpoint to be: the limit
// counts it, and it is retained as its own entry before anything supersedes
// it. The representative workload has the profile of the 30-stage operator
// journey: 544 project-changing saves with about four view captures before
// each (2,101 view saves against 549 project saves). One checkpoint per
// capture needs 5 x 544 = 2,720, more than the limit; this workload may use at
// most two per project change. A quarter of that journey is saved here (136
// project changes, 544 view captures); the rate it shows is applied to all 544.
const HEADROOM_LIMIT_MESSAGE='History storage limit reached. The current project and every retained version are preserved. Export a complete backup before continuing in a new project.';
const headroomSource=fs.readFileSync('project-store.js','utf8'),headroomChecks=['function derivedProjectIntegrityIssues(project,{verifyCachedProjection=true,projectionObservedAt=null,verifyProjection=true}={}){','function assertRecoveryCompatibility(project){'];
function headroomStore(edits=[]){let source=headroomSource;for(const [before,after] of edits){assert.equal(source.split(before).length-1,1,'VIEW_HEADROOM_ANCHOR_ORACLE: '+before);source=source.replace(before,after);}return source;}
async function headroomProject(jobId,{fault=null,edits=[]}={}){
 const h=projectStoreRuntime({sourceOverrides:{'project-store.js':headroomStore(edits)},...(fault?{fault}:{})}),sha=h.runtime.closedLoopHash.sha256Value,session=jobId+'-SESSION';
 let q=h.core.createBlankState(jobId),serial=0,last=null;h.engine.ensureShape(q);h.engine.recalculate(q);q=await h.store.writeProject(q,{expectedProjectRevision:0});await h.store.beginHistorySession(session);
 const list=()=>h.store.historyList(jobId);
 // The view a retained entry itself stores, read from its snapshot bytes.
 const stored=async id=>h.copy(JSON.parse(await new Response(h.rows.get('meta').get('recovery:'+jobId+':snapshot:'+id).value.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()).view);
 return {h,jobId,sha,session,list,stored,get project(){return q;},set project(value){q=value;},
  size:async()=>(await list()).entries.length,
  start:async()=>(await list()).sessions[session].checkpointId,
  view:(change={})=>h.copy({activeView:'Workflow',activeStage:1,scrollX:'0',scrollY:String(++serial),drafts:{'#stage-output':{value:'Unaccepted draft '+serial}},...change}),
  // The writer of a current view names the view its capture replaces: the
  // active version's current view, which this writer saved or read last.
  // Another writer (continues null) names none. It also names the control
  // the operator is typing in (these views differ in that draft and in
  // position); a capture after a render names none (typedDraft null).
  current:async(value,continues,typedDraft='#stage-output')=>{if(continues===undefined)continues=last||(last=h.copy(await h.store.readHistoryView(jobId)));const id=await h.store.saveCheckpoint(jobId,{expectedProjectRevision:q.revision,view:value,coalesceView:true,supersedesViewSha256:continues?sha(continues):null,supersedesView:continues||null,typedDraft});last=value;return id;},
  retain:async(value,label)=>{const id=await h.store.saveCheckpoint(jobId,{expectedProjectRevision:q.revision,view:value,...(label?{label}:{})});last=value;return id;},
  change:async historyView=>{const next=h.copy(q);next.job.JOB_TITLE='Workload change '+(++serial);q=await h.store.writeProject(next,{expectedProjectRevision:q.revision,...(historyView?{historyView}:{})});last=historyView||null;},
  // The project was activated outside these helpers (restored or imported).
  activated(project){q=project;last=null;},
  holders:async value=>{const held=[];for(const entry of (await list()).entries)if(sha(await stored(entry.id))===sha(value))held.push(entry.id);return held;}};
}
async function viewHeadroom({fault=null,cycles=136,capturesPerChange=4,journeyChanges=544}={}){
 const s=await headroomProject('VIEW-HEADROOM',{fault}),{h,jobId}=s,limit=h.store.HISTORY_LIMITS.maxCheckpoints,same=(actual,expected,oracle)=>assert.equal(s.sha(actual),s.sha(expected),oracle);
 // The operator arrives at the place these captures show: the application retains an arrival under its own entry.
 await s.retain(s.view());
 const before=await s.list(),start=await s.start();let last,now,count,captures=0;
 // Captures of a view the operator is still in add no checkpoint and stay durable.
 for(let index=0;index<48;index++){last=s.view();captures++;await s.current(last);}
 now=await s.list();
 assert.equal(now.entries.length,before.entries.length,'VIEW_HEADROOM_COALESCED_ORACLE: 48 view captures consumed '+(now.entries.length-before.entries.length)+' checkpoints');
 assert.equal(now.activeId,before.activeId,'VIEW_HEADROOM_COALESCED_ORACLE');assert.equal(now.undoId,before.undoId,'VIEW_HEADROOM_COALESCED_ORACLE');same(now.redo,before.redo,'VIEW_HEADROOM_COALESCED_ORACLE');same(await h.store.readHistoryView(jobId),last,'VIEW_HEADROOM_DURABLE_VIEW_ORACLE');
 // A project change that does not carry that view retains it first; Undo returns to it and Redo to the change.
 const priorTitle=s.project.job.JOB_TITLE;await s.change();now=await s.list();
 assert.equal(now.entries.length,before.entries.length+2,'VIEW_HEADROOM_DEPARTING_ORACLE: a project change over a current view adds its version and that view, not '+(now.entries.length-before.entries.length));
 const departing=now.entries.at(-2);assert.equal(departing.label,'Saved view','VIEW_HEADROOM_DEPARTING_ORACLE');same(await s.stored(departing.id),last,'VIEW_HEADROOM_DEPARTING_ORACLE');assert.equal(now.undoId,departing.id,'VIEW_HEADROOM_UNDO_ORACLE: Undo must return to the view that was left');
 const undone=await h.store.restoreCheckpoint(jobId,now.undoId,{expectedProjectRevision:s.project.revision,mode:'UNDO'});same(undone.view,last,'VIEW_HEADROOM_UNDO_ORACLE');assert.equal(undone.project.job.JOB_TITLE,priorTitle,'VIEW_HEADROOM_UNDO_ORACLE');
 s.activated((await h.store.restoreCheckpoint(jobId,(await s.list()).redo[0],{expectedProjectRevision:undone.project.revision,mode:'REDO'})).project);assert.notEqual(s.project.job.JOB_TITLE,priorTitle,'VIEW_HEADROOM_UNDO_ORACLE');await s.change();
 // A complete backup carries the current view.
 last=s.view();captures++;await s.current(last);const other=projectStoreRuntime({sourceOverrides:{'project-store.js':headroomSource}});await other.store.importPackage(await h.store.exportPackage(jobId));same(h.copy(await other.store.readHistoryView(jobId)),last,'VIEW_HEADROOM_BACKUP_ORACLE');
 // The representative workload, as the application saves it: the captures, the view retained as it is left, the change carrying it.
 const workloadBase=await s.size();
 for(let cycle=0;cycle<cycles;cycle++){for(let capture=0;capture<capturesPerChange;capture++){last=s.view();captures++;await s.current(last);}await s.retain(last);await s.change(last);}
 const workloadEntries=await s.size()-workloadBase;
 assert.ok(workloadEntries<=2*cycles,'VIEW_HEADROOM_WORKLOAD_ORACLE: '+cycles+' project changes with '+capturesPerChange+' view captures each consumed '+workloadEntries+' checkpoints; at most two per change are allowed');
 const journeyCheckpoints=workloadBase+Math.ceil(workloadEntries/cycles*journeyChanges);
 assert.ok(journeyCheckpoints<=limit,'VIEW_HEADROOM_WORKLOAD_ORACLE: at '+workloadEntries+' checkpoints for '+cycles+' project changes, the '+journeyChanges+' changes of the journey need '+journeyCheckpoints+' checkpoints, more than the limit of '+limit);
 // A plain save of the current view retains exactly that view.
 last=s.view();await s.current(last);count=await s.size();const explicit=await s.retain(last);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_RETAINED_ORACLE');assert.equal(now.activeId,explicit,'VIEW_HEADROOM_RETAINED_ORACLE');assert.equal(now.activeViewOverride??null,null,'VIEW_HEADROOM_RETAINED_ORACLE');same(await s.stored(explicit),last,'VIEW_HEADROOM_RETAINED_ORACLE');
 // A plain save of a view that does not hold its draft (a cleared response) retains it first, in the same commit.
 last=s.view();await s.current(last);count=await s.size();const cleared=s.view({drafts:{'#stage-output':{value:''}}}),clearedId=await s.retain(cleared,'Cleared draft');now=await s.list();
 assert.equal(now.entries.length,count+2,'VIEW_HEADROOM_SUPERSEDED_ORACLE: a different view over a current view keeps both, not '+(now.entries.length-count));same(await s.stored(now.entries.at(-2).id),last,'VIEW_HEADROOM_SUPERSEDED_ORACLE');same(await s.stored(clearedId),cleared,'VIEW_HEADROOM_SUPERSEDED_ORACLE');assert.equal(now.entries.at(-1).label,'Cleared draft','VIEW_HEADROOM_SUPERSEDED_ORACLE');assert.equal(now.entries.at(-1).parentId,now.entries.at(-2).id,'VIEW_HEADROOM_SUPERSEDED_ORACLE');
 // Only the position differs: the later save restates it and one entry holds it.
 last=s.view();await s.current(last);count=await s.size();const moved=h.copy({...last,scrollY:'9999'});await s.retain(moved);assert.equal(await s.size(),count+1,'VIEW_HEADROOM_RESTATED_ORACLE');same(await s.stored((await s.list()).activeId),moved,'VIEW_HEADROOM_RESTATED_ORACLE');
 // Another writer (a second tab, a later session) cannot name the view its capture replaces. Its capture is
 // retained under its own entry, never as the current view of an entry that holds another writer's place.
 count=await s.size();const foreign=s.view({activeStage:2});await s.current(foreign,null);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_OWN_ENTRY_ORACLE: a capture that names no view became the current view of an entry it did not write');assert.equal(now.activeViewOverride??null,null,'VIEW_HEADROOM_OWN_ENTRY_ORACLE');same(await s.stored(now.activeId),foreign,'VIEW_HEADROOM_OWN_ENTRY_ORACLE');
 // A writer that names a view which is no longer the current one (another tab's stale view of the same place) is retained under its own entry too.
 const seen=h.copy(await h.store.readHistoryView(jobId));await s.retain(s.view({activeStage:2}));count=await s.size();const late=s.view({activeStage:2});await s.current(late,seen);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_OWN_ENTRY_ORACLE: a capture naming a view that is no longer current became the current view of another view\'s entry');assert.equal(now.activeViewOverride??null,null,'VIEW_HEADROOM_OWN_ENTRY_ORACLE');same(await s.stored(now.activeId),late,'VIEW_HEADROOM_OWN_ENTRY_ORACLE');
 // Over a current view it did not write, the first writer's view is retained first (this writer is back at its own place: an arrival is its own entry).
 await s.retain(s.view());const mine=s.view();await s.current(mine);count=await s.size();const theirs=s.view();await s.current(theirs,null);now=await s.list();
 assert.equal(now.entries.length,count+2,'VIEW_HEADROOM_OTHER_WRITER_ORACLE: another writer replaced a current view it did not write');same(await s.stored(now.entries.at(-2).id),mine,'VIEW_HEADROOM_OTHER_WRITER_ORACLE');same(await s.stored(now.entries.at(-1).id),theirs,'VIEW_HEADROOM_OTHER_WRITER_ORACLE');same(await h.store.readHistoryView(jobId),theirs,'VIEW_HEADROOM_OTHER_WRITER_ORACLE');
 // The same writer's capture that no longer holds a draft the current view held retains that view too.
 const typed=s.view();await s.current(typed);count=await s.size();const emptied=s.view({drafts:{'#stage-output':{value:''}}});await s.current(emptied);now=await s.list();
 assert.equal(now.entries.length,count+2,'VIEW_HEADROOM_DROPPED_DRAFT_ORACLE: a capture without the draft replaced or shadowed the view that held it');same(await s.stored(now.entries.at(-2).id),typed,'VIEW_HEADROOM_DROPPED_DRAFT_ORACLE');same(await h.store.readHistoryView(jobId,now.entries.at(-2).id),typed,'VIEW_HEADROOM_DROPPED_DRAFT_ORACLE: the retained draft is not what History shows for its entry');same(await s.stored(now.activeId),emptied,'VIEW_HEADROOM_DROPPED_DRAFT_ORACLE');same(await h.store.readHistoryView(jobId),emptied,'VIEW_HEADROOM_DROPPED_DRAFT_ORACLE');
 // A capture that names no typed control and shows another draft (a render rewrote the form) retains the view that held what was typed.
 const entered=s.view();await s.current(entered);count=await s.size();const rewritten=s.view();await s.current(rewritten,undefined,null);now=await s.list();
 assert.equal(now.entries.length,count+2,'VIEW_HEADROOM_REWRITTEN_FORM_ORACLE: a rewritten form replaced or shadowed the view that held what was typed');same(await s.stored(now.entries.at(-2).id),entered,'VIEW_HEADROOM_REWRITTEN_FORM_ORACLE');same(await h.store.readHistoryView(jobId,now.entries.at(-2).id),entered,'VIEW_HEADROOM_REWRITTEN_FORM_ORACLE: what was typed is not what History shows for its entry');same(await s.stored(now.activeId),rewritten,'VIEW_HEADROOM_REWRITTEN_FORM_ORACLE');same(await h.store.readHistoryView(jobId),rewritten,'VIEW_HEADROOM_REWRITTEN_FORM_ORACLE');
 // A view retained under its own entry (an arrival, a view saved as it was left) is not shadowed either: a capture that does not
 // continue it becomes its own entry, and History still shows the retained view for that entry.
 const held=s.view(),heldId=await s.retain(held);count=await s.size();const shown=s.view();await s.current(shown,held,null);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_SHADOWED_ENTRY_ORACLE: a capture that does not continue a retained view became its current view');assert.notEqual(now.activeId,heldId,'VIEW_HEADROOM_SHADOWED_ENTRY_ORACLE');same(await h.store.readHistoryView(jobId,heldId),held,'VIEW_HEADROOM_SHADOWED_ENTRY_ORACLE: History no longer shows the retained view for its entry');same(await h.store.readHistoryView(jobId),shown,'VIEW_HEADROOM_SHADOWED_ENTRY_ORACLE');
 // A current view is checked against the stored files exactly as a saved view is.
 const unfiled=s.view({fileSelections:{unfiled:{jobId,stage:1,kind:'response',files:[{artifactId:'VIEW-HEADROOM-NO-FILE',filename:'none.txt',mediaType:'text/plain',byteSize:1,sha256:'0'.repeat(64)}]}}}),refusal=error=>({code:error.code,message:error.message});
 const probeFiles=await headroomProject('VIEW-HEADROOM-FILES'),plainRefusal=await probeFiles.retain(probeFiles.view({fileSelections:{unfiled:{...unfiled.fileSelections.unfiled,jobId:'VIEW-HEADROOM-FILES'}}})).then(()=>null,refusal);
 assert.deepEqual(plainRefusal,{code:'HISTORY_FILE_INTEGRITY_FAILED',message:'A saved file selection is missing or incompatible.'},'VIEW_HEADROOM_FILE_SELECTION_ORACLE');
 now=await s.list();assert.deepEqual(await s.current(unfiled).then(()=>null,refusal),plainRefusal,'VIEW_HEADROOM_FILE_SELECTION_ORACLE: a current view was saved with a file selection a saved view is refused for');assert.deepEqual(await s.list(),now,'VIEW_HEADROOM_FILE_SELECTION_ORACLE');
 // The same check holds for a capture that continues a current view in place: here a stored current view whose file selection has
 // since become unavailable (planted directly in the stored History, then put back).
 const meta=h.rows.get('meta'),historyRow=meta.get('recovery:'+jobId),planted=s.view({fileSelections:unfiled.fileSelections});meta.set('recovery:'+jobId,{...historyRow,value:{...historyRow.value,activeViewOverride:h.copy(planted)}});now=await s.list();
 assert.deepEqual(await s.current(s.view({fileSelections:unfiled.fileSelections}),planted).then(()=>null,refusal),plainRefusal,'VIEW_HEADROOM_FILE_SELECTION_ORACLE: a capture continuing a current view in place was saved with a file selection a saved view is refused for');assert.deepEqual(await s.list(),now,'VIEW_HEADROOM_FILE_SELECTION_ORACLE');meta.set('recovery:'+jobId,historyRow);
 // A new session appends nothing and opens on the current view.
 last=s.view();await s.current(last);count=await s.size();await h.store.beginHistorySession('VIEW-HEADROOM-SECOND-SESSION');now=await s.list();
 assert.equal(now.entries.length,count,'VIEW_HEADROOM_SESSION_ORACLE: a session start consumed a checkpoint');same(await h.store.readHistoryView(jobId),last,'VIEW_HEADROOM_SESSION_ORACLE');assert.equal(now.sessions['VIEW-HEADROOM-SECOND-SESSION'].checkpointId,now.activeId,'VIEW_HEADROOM_SESSION_ORACLE');
 // A changed file set appends 'Previous project' anyway: that entry carries the current view.
 count=await s.size();await h.store.putArtifact({jobId,artifactId:'VIEW-HEADROOM-FILE',blob:new Blob(['headroom']),filename:'headroom.txt',mediaType:'text/plain',lineage:{stage:1,role:'FILE_SELECTION_RECOVERY',selectionKind:'response',promptId:null}});
 const written=s.view({drafts:{}});await s.change(written);now=await s.list();
 assert.equal(now.entries.length,count+2,'VIEW_HEADROOM_FILE_SET_ORACLE');assert.equal(now.entries.at(-2).label,'Previous project','VIEW_HEADROOM_FILE_SET_ORACLE');same(await s.stored(now.entries.at(-2).id),last,'VIEW_HEADROOM_FILE_SET_ORACLE: the current view was dropped when the file set changed');same(await s.stored(now.entries.at(-1).id),written,'VIEW_HEADROOM_FILE_SET_ORACLE');
 // An imported backup over a current view retains it.
 const backup=await h.store.exportPackage(jobId);last=s.view();await s.current(last);assert.ok((await s.list()).activeViewOverride,'VIEW_HEADROOM_IMPORT_ORACLE');s.activated(await h.store.importPackage(backup));
 assert.equal((await s.holders(last)).length,1,'VIEW_HEADROOM_IMPORT_ORACLE: an import dropped the current view of the project it replaced');await s.change(s.view());
 // Restoration retains the current view in its own transaction, then activates its destination. (Each change below carries the view
 // of the place the operator is in, as the application's writes do, so the captures after it continue that view.)
 last=s.view();await s.current(last);count=await s.size();assert.ok((await s.list()).activeViewOverride,'VIEW_HEADROOM_RESTORE_ORACLE');s.activated((await h.store.restoreCheckpoint(jobId,start,{expectedProjectRevision:s.project.revision})).project);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_RESTORE_ORACLE: a restoration dropped the current view');assert.equal(now.entries.at(-1).label,'Saved view','VIEW_HEADROOM_RESTORE_ORACLE');same(await s.stored(now.entries.at(-1).id),last,'VIEW_HEADROOM_RESTORE_ORACLE');assert.equal(now.activeId,start,'VIEW_HEADROOM_RESTORE_ORACLE');
 // Restoring the active version onto itself (a saved-version link to it) keeps its current view and needs no entry.
 await s.change(s.view());last=s.view();await s.current(last);count=await s.size();const reopened=await h.store.restoreCheckpoint(jobId,(await s.list()).activeId,{expectedProjectRevision:s.project.revision});s.activated(reopened.project);now=await s.list();
 assert.equal(now.entries.length,count,'VIEW_HEADROOM_ACTIVE_RESTORE_ORACLE: restoring the active version consumed a checkpoint');same(reopened.view,last,'VIEW_HEADROOM_ACTIVE_RESTORE_ORACLE: restoring the active version showed its entry in place of its current view');same(await h.store.readHistoryView(jobId),last,'VIEW_HEADROOM_ACTIVE_RESTORE_ORACLE');
 // A removal that is given no view retains the current view as the view of 'Before removal'; no removed project is left holding one.
 await s.change(s.view());last=s.view();await s.current(last);count=await s.size();assert.ok((await s.list()).activeViewOverride,'VIEW_HEADROOM_REMOVED_ORACLE');assert.equal(await h.store.removeProject(jobId,{expectedProjectRevision:s.project.revision}),true,'VIEW_HEADROOM_REMOVED_ORACLE');now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_REMOVED_ORACLE: a removal left the current view of the removed project without an entry');assert.equal(now.entries.at(-1).label,'Before removal','VIEW_HEADROOM_REMOVED_ORACLE');assert.equal(now.activeViewOverride??null,null,'VIEW_HEADROOM_REMOVED_ORACLE');same(await s.stored(now.entries.at(-1).id),last,'VIEW_HEADROOM_REMOVED_ORACLE');
 s.activated((await h.store.restoreCheckpoint(jobId,start)).project);now=await s.list();
 assert.equal(now.entries.length,count+1,'VIEW_HEADROOM_REMOVED_ORACLE');assert.equal((await s.holders(last)).length,1,'VIEW_HEADROOM_REMOVED_ORACLE');
 return {limit,projectChanges:cycles,viewCapturesPerChange:capturesPerChange,viewCaptures:captures,workloadCheckpoints:workloadEntries,journeyProjectChanges:journeyChanges,journeyCheckpointsAtThisRate:journeyCheckpoints,journeyHeadroomAtThisRate:limit-journeyCheckpoints,checkpoints:now.entries.length};
}
// The current view reserves the checkpoint it becomes, so it can always be
// retained: a full History refuses the capture exactly as it refuses a saved
// view, a new session never needs a checkpoint, and nothing is discarded.
async function viewHeadroomAtLimit(fault=null){
 const bound=6,edits=[['maxCheckpoints:2048','maxCheckpoints:'+bound]],refused=error=>error.code==='HISTORY_LIMIT_REACHED'&&error.message===HEADROOM_LIMIT_MESSAGE;
 // A full History.
 const full=await headroomProject('VIEW-HEADROOM-FULL',{fault,edits}),same=(actual,expected,oracle)=>assert.equal(s.sha(actual),s.sha(expected),oracle);for(let index=await full.size();index<bound;index++)await full.retain(full.view());
 let state=await full.list();assert.equal(state.entries.length,bound,'VIEW_HEADROOM_LIMIT_ORACLE');
 await assert.rejects(full.current(full.view()),refused,'VIEW_HEADROOM_LIMIT_ORACLE: a full History accepted a current view it could never retain');assert.deepEqual(await full.list(),state,'VIEW_HEADROOM_LIMIT_ORACLE: a refused capture altered History');
 await full.h.store.beginHistorySession('VIEW-HEADROOM-FULL-SECOND');assert.equal((await full.list()).entries.length,bound,'VIEW_HEADROOM_LIMIT_ORACLE: a session start at the limit needed a checkpoint');
 // One checkpoint left: the current view holds it.
 const s=await headroomProject('VIEW-HEADROOM-LAST',{fault,edits}),{h,jobId}=s,start=await s.start();for(let index=await s.size();index<bound-1;index++)await s.retain(s.view());
 const current=s.view();await s.current(current);state=await s.list();assert.equal(state.entries.length,bound-1,'VIEW_HEADROOM_LIMIT_ORACLE');assert.ok(state.activeViewOverride,'VIEW_HEADROOM_LIMIT_ORACLE');same(await h.store.readHistoryView(jobId),current,'VIEW_HEADROOM_LIMIT_ORACLE');
 // What would need a second checkpoint is refused, and nothing changes.
 await assert.rejects(s.retain(s.view({drafts:{}})),refused,'VIEW_HEADROOM_LIMIT_ORACLE');const next=h.copy(s.project);next.job.JOB_TITLE='Beyond the retained limit';await assert.rejects(h.store.writeProject(next,{expectedProjectRevision:s.project.revision}),refused,'VIEW_HEADROOM_LIMIT_ORACLE');
 assert.deepEqual(await s.list(),state,'VIEW_HEADROOM_LIMIT_ORACLE: a refused save or change altered History');assert.deepEqual(await h.store.readProject(jobId),s.project,'VIEW_HEADROOM_LIMIT_ORACLE');
 // The application still starts, on the current view.
 await h.store.beginHistorySession('VIEW-HEADROOM-LAST-SECOND');assert.equal((await s.list()).entries.length,bound-1,'VIEW_HEADROOM_LIMIT_ORACLE: a session start with a current view needed a checkpoint');same(await h.store.readHistoryView(jobId),current,'VIEW_HEADROOM_LIMIT_ORACLE');
 // Restoration retains the current view in the checkpoint it reserved.
 s.activated((await h.store.restoreCheckpoint(jobId,start,{expectedProjectRevision:s.project.revision})).project);state=await s.list();
 assert.equal(state.entries.length,bound,'VIEW_HEADROOM_LIMIT_ORACLE');same(await s.stored(state.entries.at(-1).id),current,'VIEW_HEADROOM_LIMIT_ORACLE: restoration at the limit dropped the current view');assert.equal(state.activeId,start,'VIEW_HEADROOM_LIMIT_ORACLE');
 return {bound,refusal:'HISTORY_LIMIT_REACHED'};
}
// A current view costs no derived check of the project, and retaining it
// costs no more than the plain changed-view save it replaces.
async function viewHeadroomCost(fault=null){
 const edits=headroomChecks.map(anchor=>[anchor,anchor+'globalThis.__viewHeadroomChecks=(globalThis.__viewHeadroomChecks||0)+1;']);
 const measure=async(name,steps)=>{const s=await headroomProject(name,{fault,edits}),checks=[];await s.change(s.view());for(const step of steps){s.h.runtime.__viewHeadroomChecks=0;await step(s);checks.push(s.h.runtime.__viewHeadroomChecks);}return checks;};
 let held;const plain=await measure('VIEW-HEADROOM-COST-PLAIN',[s=>s.retain(s.view())]),current=await measure('VIEW-HEADROOM-COST-CURRENT',[async s=>{held=s.view();await s.current(held);},async s=>{held=s.view();await s.current(held);},s=>s.retain(held)]);
 assert.deepEqual(current.slice(0,2),[0,0],'VIEW_HEADROOM_COST_ORACLE: a current view ran derived checks of the project: '+JSON.stringify(current));
 assert.ok(current[2]<=plain[0],'VIEW_HEADROOM_COST_ORACLE: retaining a current view ran '+current[2]+' derived checks; the plain changed-view save it replaces runs '+plain[0]);
 return {plainChangedViewChecks:plain[0],currentViewChecks:current.slice(0,2),retainingChecks:current[2]};
}
let viewHeadroomReport=null;
if(!probe){
 viewHeadroomReport=await viewHeadroom();cases.push({name:'A workload with the profile of the 30-stage journey (four view captures before each project change) uses at most two checkpoints per project change, so the whole journey fits the limit, and a current view is retained before anything supersedes it',result:'PASS',...viewHeadroomReport});
 cases.push({name:'A current view reserves its checkpoint: a full History refuses it, a session start needs none, and restoration at the limit retains it',result:'PASS',...await viewHeadroomAtLimit()});
 cases.push({name:'A current view runs no derived check and retaining it costs no more than a plain changed-view save',result:'PASS',...await viewHeadroomCost()});
 // Each implementation fault is detected by its own oracle.
 const KEPT="supersedesViewSha256===pendingViewSha256&&historyViewContinues(pendingView,view,typedDraft)",faults=[
  ['VIEW-COALESCING-DISABLED','if(viewChanged&&viewOnly&&coalesceView&&continuesReplaced&&historyCurrentViewAdmitted(','if(false&&historyCurrentViewAdmitted(',/VIEW_HEADROOM_COALESCED_ORACLE/],
  ['CURRENT-VIEW-SHADOWS-THE-VIEW-IT-RETAINS','coalesceView&&continuesReplaced&&historyCurrentViewAdmitted(','coalesceView&&historyCurrentViewAdmitted(',/VIEW_HEADROOM_DROPPED_DRAFT_ORACLE/],
  ['CURRENT-VIEW-SHADOWS-A-RETAINED-ENTRY','historyViewContinues(replacedView,view,typedDraft));','(replacedView!==pendingView||historyViewContinues(replacedView,view,typedDraft)));',/VIEW_HEADROOM_SHADOWED_ENTRY_ORACLE/],
  ['CURRENT-VIEW-DROPPED-BY-CHANGE',"  if(!pendingViewKept&&prior&&state.activeViewOverride&&(view||!viewOnly))await append(prior,'Saved view',pendingView);\n",'',/VIEW_HEADROOM_DEPARTING_ORACLE/],
  ['CURRENT-VIEW-OF-ANOTHER-WRITERS-ENTRY','||supersedesViewSha256!==(state.activeViewOverride?hash.sha256Value(state.activeViewOverride):active.viewSha256))return false;',')return false;',/VIEW_HEADROOM_OWN_ENTRY_ORACLE/],
  ['CURRENT-VIEW-OVERWRITTEN-BY-ANOTHER-WRITER',KEPT,'historyViewContinues(pendingView,view,typedDraft)',/VIEW_HEADROOM_OTHER_WRITER_ORACLE/],
  ['CURRENT-VIEW-OVERWRITTEN-BY-A-REWRITTEN-FORM','[...Object.keys(before),...Object.keys(after)].every(unchanged)&&','',/VIEW_HEADROOM_REWRITTEN_FORM_ORACLE/],
  ['CURRENT-VIEW-OVERWRITTEN-WITHOUT-ITS-DRAFT',KEPT,'supersedesViewSha256===pendingViewSha256',/VIEW_HEADROOM_DROPPED_DRAFT_ORACLE/],
  ['CURRENT-VIEW-DROPPED-BY-FILE-SET','(pendingViewKept?view:pendingView)||historyView(prior)','view||historyView(prior)',/VIEW_HEADROOM_FILE_SET_ORACLE/],
  ['CURRENT-VIEW-DROPPED-BY-IMPORT','retainedView=localState?await prepareCurrentViewRetention(id,localState):null','retainedView=null',/VIEW_HEADROOM_IMPORT_ORACLE/],
  ['CURRENT-VIEW-DROPPED-BY-RESTORATION','retainedView=keptView?null:await prepareCurrentViewRetention(jobId,state),updated=','retainedView=null,updated=',/VIEW_HEADROOM_RESTORE_ORACLE/],
  ['ACTIVE-VERSION-RESTORED-WITHOUT-ITS-CURRENT-VIEW','rebaseHistoryView(next,keptView||saved.view)','rebaseHistoryView(next,saved.view)',/VIEW_HEADROOM_ACTIVE_RESTORE_ORACLE/],
  ['CURRENT-VIEW-FILES-UNCHECKED','assertRecoveryViewFiles(jobId,view,files);fault(','fault(',/VIEW_HEADROOM_FILE_SELECTION_ORACLE/],
  ['CURRENT-VIEW-LEFT-ON-REMOVED-PROJECT','view:options.historyView||historyPendingView(await metaGet(historyKey(jobId)))||null','view:options.historyView||null',/VIEW_HEADROOM_REMOVED_ORACLE/]];
 for(const [id,before,after,oracle] of faults)await assert.rejects(viewHeadroom({fault:{id,file:'project-store.js',before,after},cycles:2}),oracle,'VIEW_HEADROOM_FAULT_ORACLE: '+id+' was not detected by its oracle');
 await assert.rejects(viewHeadroomAtLimit({id:'CURRENT-VIEW-UNRESERVED',file:'project-store.js',before:'state.entries.length+(historyPendingView(state)?1:0)>HISTORY_LIMITS.maxCheckpoints',after:'state.entries.length>HISTORY_LIMITS.maxCheckpoints'}),/VIEW_HEADROOM_LIMIT_ORACLE/,'VIEW_HEADROOM_FAULT_ORACLE: CURRENT-VIEW-UNRESERVED was not detected by its oracle');
 await assert.rejects(viewHeadroomCost({id:'CURRENT-VIEW-ROOT-CERTIFICATE-LOST',file:'project-store.js',before:'if(rootPreparation?.read.retainedRoot&&!rootPreparation.candidate)rootPreparation.verifiedContinuation=rootPreparation.read.retainedRoot;',after:''}),/VIEW_HEADROOM_COST_ORACLE/,'VIEW_HEADROOM_FAULT_ORACLE: CURRENT-VIEW-ROOT-CERTIFICATE-LOST was not detected by its oracle');
 cases.push({name:'A checkpoint per view capture, a dropped, overwritten or shadowed current view (by another writer, by an emptied draft, by a rewritten form, over a retained entry), an unreserved one and a lost root certificate are each detected',result:'PASS',faults:[...faults.map(row=>row[0]),'CURRENT-VIEW-UNRESERVED','CURRENT-VIEW-ROOT-CERTIFICATE-LOST']});
}
console.log(JSON.stringify({synthetic:true,environment:'Node VM production persistence and lifecycle transaction adapter',actualBrowser:false,configuredLimits:store.HISTORY_LIMITS,productionCheckpointLimitTested:!probe,testedWorkload:{checkpoints:history.entries.length,compressedProjectBytes:history.compressedProjectBytes,retainedFileBytes:history.retainedFileBytes,backupBytes:exported.size},representativeViewWorkload:viewHeadroomReport,fullByteCapacityTested:false,cases},null,2));
