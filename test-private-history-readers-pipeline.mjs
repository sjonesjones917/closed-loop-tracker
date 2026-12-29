import assert from 'node:assert/strict';
import fs from 'node:fs';

export const PRIVATE_HISTORY_READERS_PIPELINE_STEP="      - name: Verify private History readers before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-private-history-readers.mjs\n";
export function verifyPrivateHistoryReadersPipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),owner=fs.readFileSync('verify-private-history-readers.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(PRIVATE_HISTORY_READERS_PIPELINE_STEP).length,2,'PRIVATE_HISTORY_READERS_FIRST_JOB_ORACLE');assert(foundation.indexOf(PRIVATE_HISTORY_READERS_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'PRIVATE_HISTORY_READERS_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-private-history-readers.mjs'").length,2,'PRIVATE_HISTORY_READERS_HISTORY_OWNER_ORACLE');
 const childrenStart=owner.indexOf('const children='),childrenEnd=owner.indexOf('\nconst pending=',childrenStart);
 assert(childrenStart>=0&&childrenEnd>childrenStart,'PRIVATE_HISTORY_READERS_CLEANUP_OWNER_ORACLE');
 assert.equal(owner.slice(childrenStart,childrenEnd).split("logicalCleanup:'test-logical-node-cleanup.mjs'").length,2,'PRIVATE_HISTORY_READERS_CLEANUP_OWNER_ORACLE');
 for(const file of ['test-logical-node-cleanup.mjs','test-private-history-reader.mjs','test-private-history-refusals.mjs','test-history-catalog-reader.mjs','test-logical-node-reader.mjs','test-logical-node-faults.mjs','test-logical-node-fixture.mjs','test-private-history-fixture.mjs','test-byte-page-codec-v2.mjs','test-private-history-readers-pipeline.mjs'])assert(conformance.includes("'"+file+"'"),'PRIVATE_HISTORY_READERS_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal(closure.split('verifyPrivateHistoryReadersPipeline();').length,2,'PRIVATE_HISTORY_READERS_CLOSURE_INVOCATION_ORACLE');
 return {foundationBeforeBuild:true,historyOwner:true,sourceInventory:true,closureGuard:true,cleanupOwner:true};
}
