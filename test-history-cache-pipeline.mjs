import assert from 'node:assert/strict';
import fs from 'node:fs';

export const HISTORY_CACHE_PIPELINE_STEP="      - name: Bound decoded History cache before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-history-decoded-cache.mjs\n";
export function verifyHistoryCachePipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(HISTORY_CACHE_PIPELINE_STEP).length,2,'HISTORY_CACHE_FIRST_JOB_ORACLE');
 assert.ok(foundation.indexOf(HISTORY_CACHE_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'HISTORY_CACHE_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-history-decoded-cache.mjs'").length,2,'HISTORY_CACHE_HISTORY_GROUP_ORACLE');
 for(const file of ['test-history-decoded-cache.mjs','test-history-cache-workflow.mjs','test-history-cache-pipeline.mjs'])assert.ok(conformance.includes("'"+file+"'"),'HISTORY_CACHE_SOURCE_INVENTORY_ORACLE '+file);
 return {foundationBeforeBuild:true,historyGroup:true,sourceInventory:true};
}
