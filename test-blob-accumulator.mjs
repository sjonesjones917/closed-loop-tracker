import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const sha=value=>createHash('sha256').update(value).digest('hex');
export async function verifyBlobAccumulator({storeSource=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8'),functionOverride=null,faultControls=true}={}){
 const start=storeSource.indexOf('function createBlobAccumulator(){'),end=storeSource.indexOf('// Decode the unchanged JSON package',start);assert(start>=0&&end>start,'BLOB_ACCUMULATOR_SOURCE_ORACLE');const candidate=functionOverride??storeSource.slice(start,end).trim();
 let largestArguments=0,failConstruction=false,remainingConstructions=Infinity;
 class CountedBlob extends Blob{constructor(parts,options){if(failConstruction||--remainingConstructions===0)throw new Error('SYNTHETIC_BLOB_CONSTRUCTION_FAILURE');largestArguments=Math.max(largestArguments,parts.length);super(parts,options);}}
 // Keep the actual native brand getter while observing only constructor args.
 Object.defineProperty(CountedBlob.prototype,'size',Object.getOwnPropertyDescriptor(Blob.prototype,'size'));
 const create=Function('Blob',candidate+'\nreturn createBlobAccumulator;')(CountedBlob),cases=[];
 for(const count of [0,1,127,128,129,16383,16384,16385]){
  largestArguments=0;const builder=create(),parts=[];let maximumParts=0;
  for(let i=0;i<count;i++){
   // Preserve the existing conversion of each string separately. Joining the
   // high/low surrogate strings first would change these exact bytes.
   const blob=new Blob([i%3===0?'\ud83d':i%3===1?'\ude42':String(i)]);parts.push(blob);builder.push(blob);maximumParts=Math.max(maximumParts,builder.retainedPartCount);
   assert(builder.retainedPartCount<=127*builder.levelCount,'BLOB_RETAINED_REFERENCE_BOUND_ORACLE');
  }
  const expected=new Blob(parts,{type:'Application/X-Test'}),actual=builder.toBlob('Application/X-Test');
  assert.equal(actual.type,expected.type);assert.equal(builder.byteLength,expected.size);assert.equal(actual.size,expected.size);assert.equal(sha(new Uint8Array(await actual.arrayBuffer())),sha(new Uint8Array(await expected.arrayBuffer())),'BLOB_EXACT_ORDER_AND_CONVERSION_ORACLE');
  assert(largestArguments<=Math.max(128,127*builder.levelCount),'BLOB_CONSTRUCTOR_ARGUMENT_BOUND_ORACLE');cases.push({id:'carry-'+count,status:'PASS',bytes:actual.size,maximumParts,levels:builder.levelCount,largestArguments});
 }
 {
  const builder=create();for(let i=0;i<20000;i++)builder.push(new Blob([],{type:'text/plain'}));assert.equal(builder.retainedPartCount,0);assert.equal(builder.byteLength,0);assert.equal(builder.toBlob().size,0);cases.push({id:'empty-parts-preserve-bytes-without-retention',status:'PASS'});
 }
 {
  const builder=create();builder.push(new Blob(['old']));const old=builder.toBlob();builder.clear();assert.equal(builder.retainedPartCount,0);assert.equal(builder.byteLength,0);builder.push(new Blob(['new']));assert.equal(await old.text(),'old');assert.equal(await builder.toBlob().text(),'new');assert.throws(()=>builder.push({size:1}),TypeError);
  class DeceptiveBlob extends Blob{get size(){return 0;}}
  builder.push(new DeceptiveBlob([' bytes']));assert.equal(await builder.toBlob().text(),'new bytes');assert.equal(builder.byteLength,9);cases.push({id:'reset-snapshots-native-brand-and-size',status:'PASS'});
 }
 {
  const builder=create();for(let i=0;i<127;i++)builder.push(new Blob(['x']));failConstruction=true;assert.throws(()=>builder.push(new Blob(['z'])),/SYNTHETIC_BLOB_CONSTRUCTION_FAILURE/);failConstruction=false;
  assert.equal(builder.byteLength,127,'BLOB_FAILED_APPEND_LENGTH_ORACLE');assert.equal(builder.retainedPartCount,127,'BLOB_FAILED_APPEND_REFERENCE_ORACLE');assert.equal(await builder.toBlob().text(),'x'.repeat(127),'BLOB_FAILED_APPEND_BYTES_ORACLE');builder.push(new Blob(['z']));assert.equal(await builder.toBlob().text(),'x'.repeat(127)+'z');cases.push({id:'failed-carry-preserves-builder-and-retries',status:'PASS'});
 }
 {
  const builder=create();for(let i=0;i<16383;i++)builder.push(new Blob(['x']));const beforeParts=builder.retainedPartCount;remainingConstructions=2;assert.throws(()=>builder.push(new Blob(['z'])),/SYNTHETIC_BLOB_CONSTRUCTION_FAILURE/);assert.equal(remainingConstructions,0);remainingConstructions=Infinity;
  assert.equal(builder.byteLength,16383,'BLOB_FAILED_SECOND_CARRY_LENGTH_ORACLE');assert.equal(builder.retainedPartCount,beforeParts,'BLOB_FAILED_SECOND_CARRY_REFERENCE_ORACLE');assert.equal(await builder.toBlob().text(),'x'.repeat(16383),'BLOB_FAILED_SECOND_CARRY_BYTES_ORACLE');builder.push(new Blob(['z']));assert.equal(await builder.toBlob().text(),'x'.repeat(16383)+'z');cases.push({id:'failed-second-carry-preserves-builder-and-retries',status:'PASS'});
 }
 const negativeControls=[];
 if(faultControls){for(const [fault,from,to,oracle]of [
  ['flat-parts-retained','if(pieces.length<128)break;','if(true)break;','BLOB_RETAINED_REFERENCE_BOUND_ORACLE'],
  ['reverse-level-order','for(let level=levels.length-1;level>=0;level--)','for(let level=0;level<levels.length;level++)','BLOB_EXACT_ORDER_AND_CONVERSION_ORACLE']
 ]){assert.equal(candidate.split(from).length,2);let caught;try{await verifyBlobAccumulator({storeSource,functionOverride:candidate.replace(from,to),faultControls:false});}catch(error){caught=error;}assert(caught?.message.includes(oracle),'BLOB_INTENDED_MUTANT_ORACLE '+fault+' '+caught?.message);negativeControls.push({fault,oracle,detected:true});}}
 return {status:'PASS',sourceSha256:sha(storeSource),functionSha256:sha(candidate),caseCount:cases.length,cases,negativeControls,functionOverride:functionOverride!==null,actualBrowser:false,boundary:'Exact private production Blob accumulator. Exact Node Blob bytes/MIME and app-owned reference/constructor-argument counts; no bound on native backing, browser heap, flattening, parsing graphs or UI latency.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await verifyBlobAccumulator(),null,2));
