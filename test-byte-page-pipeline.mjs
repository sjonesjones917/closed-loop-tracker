import assert from 'node:assert/strict';
import fs from 'node:fs';

export const BYTE_PAGE_PIPELINE_STEP="      - name: Verify bounded byte readers before dependent work\n        if: steps.reuse.outputs.reused != 'true'\n        run: node verify-byte-page-readers.mjs\n";
export function verifyBytePagePipeline({workflow=fs.readFileSync('.github/workflows/pages.yml','utf8'),conformance=fs.readFileSync('verify-conformance-regressions.mjs','utf8'),html=fs.readFileSync('index.html','utf8'),store=fs.readFileSync('project-store.js','utf8'),builder=fs.readFileSync('build-static-site.mjs','utf8')}={}){
 const start=workflow.indexOf('  foundation:\n'),tail=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:\n/),foundation=start<0?'':workflow.slice(start,tail<0?undefined:start+1+tail);
 assert.equal(foundation.split(BYTE_PAGE_PIPELINE_STEP).length,2,'BYTE_PAGE_FIRST_JOB_ORACLE');assert.ok(foundation.indexOf(BYTE_PAGE_PIPELINE_STEP)<foundation.indexOf('node build-test-project.mjs'),'BYTE_PAGE_FIRST_JOB_ORDER_ORACLE');
 const group=conformance.slice(conformance.indexOf('const historySuites='),conformance.indexOf('// [catalogued positive owner'));
 assert.equal(group.split("'verify-byte-page-readers.mjs'").length,2,'BYTE_PAGE_HISTORY_GROUP_ORACLE');
 for(const file of ['test-byte-page-codec.mjs','test-byte-page-store.mjs','test-byte-page-pipeline.mjs','byte-page-codec.js'])assert.ok(conformance.includes("'"+file+"'"),'BYTE_PAGE_SOURCE_INVENTORY_ORACLE '+file);
 assert.equal((html.match(/<script defer src="byte-page-codec\.js\?v=/g)||[]).length,1,'BYTE_PAGE_WINDOW_RUNTIME_ORACLE');
 assert.ok(html.indexOf('byte-page-codec.js')>html.indexOf('src="hash.js')&&html.indexOf('byte-page-codec.js')<html.indexOf('src="project-store.js'),'BYTE_PAGE_WINDOW_ORDER_ORACLE');
 const importLine=store.split('\n').find(line=>line.startsWith('if(STORE_WORKER){'));
 assert.ok(importLine?.includes("'hash.js','byte-page-codec.js'"),'BYTE_PAGE_WORKER_RUNTIME_ORACLE');
 assert.ok(builder.includes("'hash.js','byte-page-codec.js'"),'BYTE_PAGE_BUILD_RUNTIME_ORACLE');
 return {foundationBeforeBuild:true,historyGroup:true,sourceInventory:true,windowWorkerBuild:true};
}
