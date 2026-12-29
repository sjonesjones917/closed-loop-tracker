import assert from 'node:assert/strict';
import fs from 'node:fs';
export const HISTORY_PUBLICATION_PIPELINE_STEP="      - name: Verify History publication before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-history-publication.mjs\n";
export const HISTORY_PUBLICATION_TESTS=['test-history-publication.mjs','test-history-publication-faults.mjs','test-history-publication-mutations.mjs','test-history-publication-oracles.mjs','test-history-publication-runtime.mjs','test-history-publication-inverse.mjs','test-history-publication-pipeline.mjs'];
export function verifyHistoryPublicationPipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(HISTORY_PUBLICATION_PIPELINE_STEP).length,2,'HISTORY_PUBLICATION_FIRST_JOB_ORACLE');assert(foundation.indexOf(HISTORY_PUBLICATION_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'HISTORY_PUBLICATION_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-history-publication.mjs'").length,2,'HISTORY_PUBLICATION_HISTORY_OWNER_ORACLE');
 for(const file of HISTORY_PUBLICATION_TESTS)assert(conformance.includes("'"+file+"'"),'HISTORY_PUBLICATION_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal(closure.split('verifyHistoryPublicationPipeline();').length,2,'HISTORY_PUBLICATION_CLOSURE_INVOCATION_ORACLE');
 return {foundationBeforeBuild:true,historyOwner:true,sourceInventory:true,closureGuard:true};
}
