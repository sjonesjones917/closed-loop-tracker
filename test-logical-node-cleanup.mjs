import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import './hash.js';
import vm from 'node:vm';
import './byte-page-codec-v2.js';
import './logical-node-reader.js';
import {createLogicalFixture} from './test-logical-node-fixture.mjs';
const hash=globalThis.closedLoopHash,original=globalThis.closedLoopLogicalNodes,specs=[],cases=[];let functions=original;
const path=new URL('./logical-node-reader.js',import.meta.url),source=fs.readFileSync(path,'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
async function test(id,run){specs.push({id,run});}
async function caught(action){try{await action();return {thrown:false};}catch(value){return {thrown:true,value};}}
await test('falsey-primary-callback-identity-survives-cleanup',async()=>{
 const observed=[];for(const primary of [0,null,undefined,false,'',Object.assign(Error('original'),{code:'ORIGINAL'})]){
  const f=createLogicalFixture(hash),ref=f.text('x'),cleanup=Object.assign(Error('cleanup'),{code:'CLEANUP'});let returns=0;
  const reader=functions.createLogicalReader({hash,readNode:async r=>f.pages.get(r.id),streamTextBytes:()=>({[Symbol.asyncIterator](){return this;},async next(){throw primary;},async return(){returns++;throw cleanup;}})});
  const result=await caught(()=>reader.streamText(ref).next());observed.push({primaryType:typeof primary,preserved:result.thrown&&result.value===primary,returns});
 }
 assert(observed.every(x=>x.preserved&&x.returns===1),'FALSEY_PRIMARY_IDENTITY_ORACLE');return {observed};
});
await test('falsey-cleanup-failure-without-primary-propagates',async()=>{
 const observed=[];for(const failure of [0,null,undefined,false,'']){
  const f=createLogicalFixture(hash),ref=f.text('x');let yielded=false;
  const reader=functions.createLogicalReader({hash,readNode:async r=>f.pages.get(r.id),streamTextBytes:()=>({[Symbol.asyncIterator](){return this;},async next(){if(yielded)return {done:true};yielded=true;return {done:false,value:Uint8Array.of(120)};},async return(){throw failure;}})});
  const it=reader.streamText(ref);assert.equal((await it.next()).value,'x');const result=await caught(()=>it.return());observed.push({type:typeof failure,preserved:result.thrown&&result.value===failure});
 }
 assert(observed.every(x=>x.preserved),'FALSEY_CLEANUP_IDENTITY_ORACLE');return {observed};
});
await test('all-owned-closes-start-before-awaiting-stalled-cleanup',async()=>{
 const f=createLogicalFixture(hash),text='x'.repeat(20000),ref=f.value([text]);let resolveReturn,returns=0;const gate=new Promise(resolve=>resolveReturn=resolve);
 const reader=functions.createLogicalReader({hash,readNode:async r=>f.pages.get(r.id),streamTextBytes:()=>({[Symbol.asyncIterator](){return this;},async next(){return {done:false,value:new TextEncoder().encode(text)};},return(){returns++;return gate;}})});
 const it=reader.canonicalChunks(ref);assert((await it.next()).value.length>0);assert.equal(reader.stats().activeDirectoryFrames,1);let completed=false;const closing=it.return().then(value=>{completed=true;return value;});
 await new Promise(resolve=>setImmediate(resolve));const activeWhileStalled=reader.stats().activeDirectoryFrames;assert.equal(returns,1);assert.equal(completed,false);resolveReturn({done:true});await closing;
 assert.equal(activeWhileStalled,0,'ALL_OWNED_CLOSES_INITIATED_ORACLE');assert.equal(reader.stats().activeDirectoryFrames,0);return {activeWhileStalled,completionWaitsForOwnedCleanup:true};
});

for(const spec of specs){try{cases.push({id:spec.id,status:'PASS',...await spec.run()});}catch(error){cases.push({id:spec.id,status:'FAIL',error:{code:error?.code,message:error?.message,stack:error?.stack}});}}
assert(cases.every(row=>row.status==='PASS'),'LOGICAL_CLEANUP_POSITIVE_CASES');
const begin=source.indexOf('async function closeOwned('),end=source.indexOf('\nconst hex=',begin),serial="async function closeOwned(iterators,primary){const outcomes=[];for(const iterator of iterators){try{await iterator?.return?.();outcomes.push({ok:true});}catch(error){outcomes.push({ok:false,error});}}if(primary===undefined){const failure=outcomes.find(outcome=>!outcome.ok);if(failure)throw failure.error;}}";
const controls=[
 ['falsey-primary',specs[0],'FALSEY_PRIMARY_IDENTITY_ORACLE',source.replaceAll('primary={error};','primary=error;').replace('primary={error:abort};','primary=abort;')],
 ['falsey-cleanup',specs[1],'FALSEY_CLEANUP_IDENTITY_ORACLE',source.replace('if(failure)throw failure.error;','if(failure?.error)throw failure.error;')],
 ['sequential-cleanup',specs[2],'ALL_OWNED_CLOSES_INITIATED_ORACLE',source.slice(0,begin)+serial+source.slice(end)]
],faults=[];
for(const [name,spec,oracle,changed] of controls){assert.notEqual(changed,source);vm.runInThisContext(changed);functions=globalThis.closedLoopLogicalNodes;let failure;try{await spec.run();}catch(error){failure=error;}assert.equal(failure?.code,'ERR_ASSERTION',oracle);assert(failure.message.includes(oracle),oracle);faults.push({name,caseId:spec.id,oracle,detected:true,mutantSourceSha256:sha(changed),actualFailure:{code:failure.code,message:failure.message}});}
globalThis.closedLoopLogicalNodes=original;
assert.equal(fs.readFileSync(path,'utf8'),source,'LOGICAL_CLEANUP_SOURCE_UNCHANGED');
const sourceFiles=['logical-node-reader.js','test-logical-node-cleanup.mjs','test-logical-node-fixture.mjs','hash.js','byte-page-codec-v2.js'];
console.log(JSON.stringify({status:'PASS',actualCallbacks:true,cleanupDeadlineAdded:false,sourceSha256:Object.fromEntries(sourceFiles.map(file=>[file,sha(fs.readFileSync(new URL(file,import.meta.url)))])),cases,faults},null,2));
