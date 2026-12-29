import assert from 'node:assert/strict';
import './hash.js';
import './byte-page-codec-v2.js';
import './logical-node-reader.js';
import './history-catalog-reader.js';
import {createLogicalFixture} from './test-logical-node-fixture.mjs';
const hash=globalThis.closedLoopHash,bytes=globalThis.closedLoopBytePagesV2,nodes=globalThis.closedLoopLogicalNodes,catalog=globalThis.closedLoopHistoryCatalog;
export async function seedPrivateHistory(count=237,{long=false}={}){
 let serial=0n;const allocateId=()=> (++serial).toString(16).padStart(32,'0'),pages=new Map(),f=createLogicalFixture(hash,{allocateId}),encoder=new TextEncoder();
 const encodeText=async value=>{const source=encoder.encode(value);return bytes.encodeBytePages({byteLength:source.length,read:async(offset,count)=>source.subarray(offset,offset+count)},{createDigest:hash.createSha256,emit:async event=>{const ref={id:allocateId(),sha256:event.sha256,type:event.type,byteSize:event.bytes.length};pages.set(ref.id,Uint8Array.from(event.bytes));return ref;}});};
 const value=input=>f.valueAsync(input,{encodeText}),object=async entries=>f.objectPairs(await Promise.all(Object.keys(entries).sort(hash.compareUnicodeScalarSequence).map(async key=>({key:await value(key),value:entries[key]}))));
 const actual=[],entryRefs=[],flags=[];
 for(let i=0;i<count;i++){
  const entry={id:'id-'+i,label:long&&i===count-1?'🙂 label '.repeat(24000):'Version '+i,createdAt:'2026-01-01T00:00:00.000Z',stage:1,unknown:{preserve:'metadata '+i}};actual.push(entry);entryRefs.push(await value(entry));flags.push(await value({sessionStart:i===17,unavailable:i===19}));
 }
 const jobId='PAGED-HISTORY',generation=12,entries=f.arrayRefs(entryRefs),flagArray=f.arrayRefs(flags),job=await value(jobId),gen=await value(generation);
 const logicalRoot=await object({schema:await value('closed-loop-recovery/1'),jobId:job,generation:gen,entries,unknown:await value({preserve:['unchanged',false,42]})});
 const catalogRoot=await object({schema:await value('closed-loop-private-history-index/1'),jobId:job,generation:gen,entries,flags:flagArray,activeOrdinal:await value(count?count-1:-1)});
 for(const [key,value]of f.pages)pages.set(key,Uint8Array.from(value));let binding={schema:catalog.FORMAT,jobId,generation,logicalRoot,catalogRoot},reads=0,bytesRead=0,bindingReads=0,maxPhysical=0;
 const reader=nodes.createLogicalReader({hash,readNode:async ref=>{reads++;const value=pages.get(ref.id);assert(value,'ACTUAL_PAGE_EXISTS');bytesRead+=value.length;maxPhysical=Math.max(maxPhysical,value.length);return value;},streamTextBytes:descriptor=>bytes.streamExactBytes(descriptor,{createDigest:hash.createSha256,readPage:async page=>{reads++;const value=pages.get(page.id);assert(value,'ACTUAL_BYTE_PAGE_EXISTS');assert(value.length<=page.byteSize);bytesRead+=value.length;maxPhysical=Math.max(maxPhysical,value.length);return value;}})});
 const api=catalog.createHistoryCatalogReader({reader,readBinding:async owner=>{bindingReads++;assert.equal(owner,jobId);return binding;}});
 return {api,reader,pages,actual,jobId,get binding(){return binding;},set binding(value){binding=value;},stats:()=>({reads,bytesRead,bindingReads,maxPhysical})};
}
