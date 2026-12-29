import assert from 'node:assert/strict';
import fs from 'node:fs';
export const CHECKPOINT_PROGRESS_PIPELINE_STEP="      - name: Verify checkpoint progress before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-checkpoint-progress.mjs\n";
export const CHECKPOINT_PROGRESS_TESTS=['test-checkpoint-deadline-owners.mjs','test-checkpoint-progress-store.mjs','test-checkpoint-progress-inputs.mjs','test-checkpoint-progress-pipeline.mjs','test-checkpoint-progress-native-adapter.mjs','test-retained-root-native.mjs','test-retained-root-native.html'];
export function verifyCheckpointProgressPipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(CHECKPOINT_PROGRESS_PIPELINE_STEP).length,2,'CHECKPOINT_PROGRESS_FIRST_JOB_ORACLE');assert(foundation.indexOf(CHECKPOINT_PROGRESS_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'CHECKPOINT_PROGRESS_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-checkpoint-progress.mjs'").length,2,'CHECKPOINT_PROGRESS_HISTORY_OWNER_ORACLE');
 for(const file of CHECKPOINT_PROGRESS_TESTS)assert(conformance.includes("'"+file+"'"),'CHECKPOINT_PROGRESS_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal(closure.split('verifyCheckpointProgressPipeline();').length,2,'CHECKPOINT_PROGRESS_CLOSURE_INVOCATION_ORACLE');
 return {foundationBeforeBuild:true,historyOwner:true,sourceInventory:true,closureGuard:true};
}
