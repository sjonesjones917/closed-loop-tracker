import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import './hash.js';
import './byte-page-codec-v2.js';
import './logical-node-reader.js';
import './history-catalog-reader.js';
import {seedPrivateHistory as seed} from './test-private-history-fixture.mjs';
const hash=globalThis.closedLoopHash,bytes=globalThis.closedLoopBytePagesV2,nodes=globalThis.closedLoopLogicalNodes,catalog=globalThis.closedLoopHistoryCatalog;
const sha=value=>createHash('sha256').update(value).digest('hex');
const cases=[],started=performance.now();
async function test(id,fn){try{cases.push({id,status:'PASS',...await fn()});}catch(error){cases.push({id,status:'FAIL',error:{message:error.message,code:error.code,stack:error.stack}});}}
await test('actual-byte-and-node-pages-all-ordinals-total-and-selection',async()=>{
 const f=await seed(),before=[...f.pages].map(([id,value])=>[id,sha(value)]);let page=await f.api.readPage(f.jobId),all=[],count=0;const selected=page.selectedRef;
 do{assert(page.entries.length<=100);assert.equal(page.total,237);assert.equal(page.inspectionOnly,true);assert.equal(page.integrityReceipt,false);assert.equal(page.pinAcquired,false);assert.deepEqual(page.selectedRef,selected);all.push(...page.entries.map(row=>row.ordinal));count++;page=page.older?await f.api.readPage(f.jobId,{cursor:page.older,selectedRef:selected}):null;}while(page);
 assert.deepEqual(all,Array.from({length:237},(_,i)=>236-i));assert.deepEqual([...f.pages].map(([id,value])=>[id,sha(value)]),before);assert(f.stats().maxPhysical<=65536);
 return {total:all.length,pageCount:count,...f.stats()};
});
await test('long-preview-and-exact-streamed-full-disclosure',async()=>{
 const f=await seed(2,{long:true}),page=await f.api.readPage(f.jobId);assert(page.entries[0].label.truncated);assert(page.entries[0].label.text.length<=160);assert(!page.entries[0].label.complete);let exact='',chunks=0;
 for await(const chunk of f.api.streamField(f.jobId,page.selectedRef,'label')){assert(chunk.length<=16384);exact+=chunk;chunks++;}assert.equal(exact,f.actual[1].label);assert(chunks>1);
 return {previewUnits:page.entries[0].label.text.length,fullUnits:exact.length,chunks};
});
await test('wrong-root-generation-and-opaque-token-refuse',async()=>{
 const f=await seed(3),page=await f.api.readPage(f.jobId);const cases=[{...page.cursor,snapshot:{...page.snapshot,generation:11}},{...page.cursor,snapshot:{...page.snapshot,logicalRoot:{...page.snapshot.logicalRoot,id:'f'.repeat(32)}}}];
 for(const cursor of cases)await assert.rejects(()=>f.api.readPage(f.jobId,{cursor}),e=>e.code==='HISTORY_PAGE_STALE');
 await assert.rejects(()=>f.api.readPage(f.jobId,{selectedRef:{snapshot:page.snapshot,ordinal:99}}),e=>e.code==='PRIVATE_HISTORY_STORAGE_INVALID');
 f.binding={...f.binding,generation:13};await assert.rejects(()=>f.api.readPage(f.jobId,{cursor:page.cursor}),e=>e.code==='PRIVATE_HISTORY_STORAGE_INVALID');
});
await test('same-label-page-corruption-and-unknown-format-never-empty',async()=>{
 const f=await seed(3),original=f.pages.get(f.binding.logicalRoot.id);f.pages.set(f.binding.logicalRoot.id,Uint8Array.from(original,x=>x^1));await assert.rejects(()=>f.api.readPage(f.jobId),e=>e.code==='LOGICAL_NODE_INVALID');f.pages.set(f.binding.logicalRoot.id,original);
 assert.equal((await f.api.readPage(f.jobId)).total,3);f.binding={...f.binding,schema:'closed-loop-private-history-reader/99'};await assert.rejects(()=>f.api.readPage(f.jobId),e=>e.code==='PRIVATE_HISTORY_STORAGE_UNSUPPORTED');
});
await test('closed-descriptors-do-not-execute-accessors',async()=>{
 const f=await seed(1),page=await f.api.readPage(f.jobId);let getters=0;const cursor={...page.cursor};Object.defineProperty(cursor,'offset',{enumerable:true,get(){getters++;return 0;}});
 await assert.rejects(()=>f.api.readPage(f.jobId,{cursor}),e=>e.code==='PRIVATE_HISTORY_STORAGE_INVALID');assert.equal(getters,0);
});
const sourceInputs=['./byte-page-codec-v2.js','./logical-node-reader.js','./history-catalog-reader.js','./hash.js','./test-logical-node-fixture.mjs'];
const report={status:cases.every(row=>row.status==='PASS')?'PASS':'FAIL',scope:'Actual pure byte-v2/logical/catalog readers with seeded in-memory physical pages. No production History creation, native IDB, pin/GC, restore or broader META conversion claim.',elapsedMs:performance.now()-started,maxRSSBytes:process.resourceUsage().maxRSS*1024,sourceSha256:Object.fromEntries(sourceInputs.map(file=>[file,sha(fs.readFileSync(new URL(file,import.meta.url)))])),cases};
console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
