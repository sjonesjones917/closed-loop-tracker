import assert from 'node:assert/strict';
import fs from 'node:fs';

export const BACKUP_BUFFER_PIPELINE_STEP="      - name: Verify backup buffer bounds before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-backup-buffers.mjs\n";
export function verifyBackupBufferPipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),closure=fs.readFileSync('verify-contract-closure.mjs','utf8'),owner=fs.readFileSync('verify-backup-buffers.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(BACKUP_BUFFER_PIPELINE_STEP).length,2,'BACKUP_BUFFER_FIRST_JOB_ORACLE');assert(foundation.indexOf(BACKUP_BUFFER_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'BACKUP_BUFFER_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-backup-buffers.mjs'").length,2,'BACKUP_BUFFER_HISTORY_OWNER_ORACLE');
 for(const file of ['test-base64-blob-stream.mjs','test-blob-accumulator.mjs','test-package-parser-buffers.mjs','test-package-json-numbers.mjs','test-original-source-preparation.mjs','test-source-preparation-core.mjs','test-source-preparation-faults.mjs','test-source-preparation-scratch.mjs','test-source-scratch-first-read.mjs','test-source-scratch-events.mjs','test-source-scratch-first-read-inverse.mjs','test-small-original-source.mjs','test-source-key-spans.mjs','test-source-key-spans-fixture.mjs','test-source-preparation-derivation.mjs','source-preparation-derivation-inputs.json','test-logical-writer-cleanup.mjs','test-backup-buffer-pipeline.mjs','test-backup-extension-byte-retention.mjs'])assert(conformance.includes("'"+file+"'"),'BACKUP_BUFFER_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal(closure.split('verifyBackupBufferPipeline();').length,2,'BACKUP_BUFFER_CLOSURE_INVOCATION_ORACLE');
 assert.equal(owner.split("\nconst smallRun=await preparationChild('test-small-original-source.mjs')").length,2,'BACKUP_BUFFER_SMALL_SOURCE_INVOCATION_ORACLE');
 assert.equal(owner.split("\nconst spanRun=await preparationChild('test-source-key-spans.mjs')").length,2,'BACKUP_BUFFER_SPAN_INVOCATION_ORACLE');
 assert.equal(owner.split("\nconst sourceDerivationRun=await preparationChild('test-source-preparation-derivation.mjs')").length,2,'BACKUP_BUFFER_DERIVATION_INVOCATION_ORACLE');
 return {sourceKeySpansInvocation:true,sourceDerivationInvocation:true,smallSourceInvocation:true,foundationBeforeBuild:true,historyOwner:true,sourceInventory:true,closureGuard:true};
}
