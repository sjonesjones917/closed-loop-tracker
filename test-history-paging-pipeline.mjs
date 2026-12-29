import assert from 'node:assert/strict';
import fs from 'node:fs';

export const HISTORY_PAGING_PIPELINE_STEP="      - name: Verify History paging before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-history-paging.mjs\n";
export function verifyHistoryPagingPipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(HISTORY_PAGING_PIPELINE_STEP).length,2,'HISTORY_PAGING_FIRST_JOB_ORACLE');assert(foundation.indexOf(HISTORY_PAGING_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'HISTORY_PAGING_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-history-paging.mjs'").length,2,'HISTORY_PAGING_HISTORY_OWNER_ORACLE');
 for(const file of ['test-history-paging.mjs','test-history-bounded-metadata.mjs','test-history-paging-pipeline.mjs'])assert(conformance.includes("'"+file+"'"),'HISTORY_PAGING_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal(closure.split('verifyHistoryPagingPipeline();').length,2,'HISTORY_PAGING_CLOSURE_INVOCATION_ORACLE');
 return {foundationBeforeBuild:true,historyOwner:true,sourceInventory:true,closureGuard:true};
}
