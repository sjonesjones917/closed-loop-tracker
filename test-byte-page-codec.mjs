import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {performance} from 'node:perf_hooks';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import './byte-page-codec.js';
const codec=globalThis.closedLoopBytePages;

const hashSource=fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8');
const context=createVerifierRuntime({TextEncoder,TextDecoder,Uint8Array,Uint32Array,ArrayBuffer,DataView,Blob});
createVerifierRuntime.loadScript(context,hashSource,{filename:'hash.js:byte-pages'});
const createDigest=context.closedLoopHash.createSha256;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const code=fs.readFileSync(new URL('./byte-page-codec.js',import.meta.url),'utf8');
const cases=[],faults=[],started=performance.now();
async function test(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{message:error.message,stack:error.stack,code:error.code}});}}
function source(bytes,onRead=()=>{}){return {byteLength:bytes.length,async read(offset,count){onRead(offset,count);return bytes.subarray(offset,offset+count);}};}
async function encode(bytes,api=codec){
 const pages=new Map(),events=[];let maxRead=0;
 const root=await api.encodeBytePages(source(bytes,(offset,count)=>{assert.ok(count<=65536,'BOUNDED_SOURCE_READ');maxRead=Math.max(maxRead,count);}),{
  createDigest,emit:async event=>{events.push({kind:event.kind,sha256:event.sha256,byteLength:event.bytes.length});pages.set(event.sha256,Uint8Array.from(event.bytes));}
 });
 return {root,pages,events,maxRead};
}
async function collect(iterable){const chunks=[];for await(const chunk of iterable)chunks.push(Buffer.from(chunk));return Buffer.concat(chunks);}
const reader=pages=>async({sha256,maxBytes})=>{const bytes=pages.get(sha256);assert.ok(bytes,'PAGE_EXISTS');assert.ok(bytes.length<=maxBytes,'BOUNDED_PAGE_READ');return bytes;};
async function rejects(operation,code='BYTE_PAGE_INVALID',oracle='REFUSAL_REQUIRED'){
 let error;try{await operation();}catch(caught){error=caught;}assert.equal(error?.code,code,oracle);return error.message;
}
function pattern(length){const bytes=new Uint8Array(length);for(let index=0;index<length;index++)bytes[index]=(index*29+Math.floor(index/65536)*17)%251;return bytes;}

await test('exact-byte-boundaries-and-independent-flat-digest',async()=>{
 const lengths=[0,1,65535,65536,65537,128*65536,128*65536+1],observed=[];
 for(const length of lengths){
  const input=pattern(length),prepared=await encode(input),output=await collect(codec.streamExactBytes(prepared.root,{createDigest,readPage:reader(prepared.pages)}));
  assert.equal(prepared.root.sha256,sha(input));assert.deepEqual(output,Buffer.from(input));
  assert.ok(Object.isFrozen(prepared.root));assert.ok(!prepared.root.root||Object.isFrozen(prepared.root.root));
  assert.ok(prepared.events.every(event=>event.byteLength<=(event.kind==='data'?65536:5127)));
  assert.equal(output.length,length);observed.push({length,rootLevel:prepared.root.root?.level??null,pageCount:prepared.pages.size,maxRead:prepared.maxRead});
 }
 return {observed};
});

await test('literal-json-invalid-text-and-original-gzip-bytes',async()=>{
 const texts=[' {"z":1.00,"a":"\\u0061","a":"a"}\r\n','not json\u0000\ud800','\ufeff{"utf8":"🙂é","line":"a\\nb"}'];
 const observed=[];
 for(const text of texts){
  const raw=Buffer.from(text),compressed=gzipSync(raw),variant=Buffer.from(compressed);variant[4]=123;variant[5]=45; // Legal alternate gzip MTIME bytes.
  assert.deepEqual(gunzipSync(variant),raw);
  for(const bytes of [raw,compressed,variant]){
   const prepared=await encode(bytes),actual=await collect(codec.streamExactBytes(prepared.root,{createDigest,readPage:reader(prepared.pages)}));
   assert.deepEqual(actual,bytes);assert.equal(prepared.root.sha256,sha(bytes));observed.push({bytes:bytes.length,sha256:sha(bytes)});
  }
  assert.notEqual(sha(compressed),sha(variant));
 }
 return {originals:observed,parseOrRecompressUsed:false};
});

await test('range-boundaries-and-no-adapter-byte-alias',async()=>{
 const input=pattern(65536*3+17),prepared=await encode(input),ranges=[[0,0],[0,1],[65535,3],[65536,65537],[input.length,0],[input.length-1,1]];
 for(const [offset,length]of ranges){
  const result=await collect(codec.streamByteRange(prepared.root,{offset,length,createDigest,readPage:reader(prepared.pages)}));assert.deepEqual(result,Buffer.from(input.subarray(offset,offset+length)));
 }
 const iterator=codec.streamByteRange(prepared.root,{offset:0,length:1,createDigest,readPage:reader(prepared.pages)}),first=await iterator.next();first.value[0]^=255;await iterator.return();
 assert.deepEqual(await collect(codec.streamExactBytes(prepared.root,{createDigest,readPage:reader(prepared.pages)})),Buffer.from(input));
 for(const options of [{offset:-1,length:1},{offset:0,length:input.length+1},{offset:1.1,length:1},{offset:0,length:Infinity}])await rejects(()=>collect(codec.streamByteRange(prepared.root,{...options,createDigest,readPage:reader(prepared.pages)})));
 return {ranges:ranges.length,consumerMutationCannotAlterBackingPage:true};
});

async function corruptRange(api){
 const prepared=await encode(pattern(65537),api),leaf=prepared.events.find(event=>event.kind==='data'),changed=prepared.pages.get(leaf.sha256);changed[0]^=255;
 return rejects(()=>collect(api.streamByteRange(prepared.root,{offset:0,length:1,createDigest,readPage:reader(prepared.pages)})),'BYTE_PAGE_INVALID','ACTUAL_PAGE_BYTE_GUARD');
}
await test('same-label-same-size-data-and-directory-corruption',async()=>{
 const data=await corruptRange(codec),prepared=await encode(pattern(65537)),rootBytes=prepared.pages.get(prepared.root.root.sha256);rootBytes[rootBytes.length-1]^=1;
 const directory=await rejects(()=>collect(codec.streamByteRange(prepared.root,{offset:0,length:1,createDigest,readPage:reader(prepared.pages)})));
 return {data,directory,labelsAndSizesUnchanged:true};
});

await test('logical-digest-separate-from-private-tree-digest',async()=>{
 const input=pattern(65537),prepared=await encode(input),wrong={...prepared.root,sha256:'0'.repeat(64)};
 // Partial range proves only its visited pages, so this succeeds honestly.
 assert.deepEqual(await collect(codec.streamByteRange(wrong,{offset:2,length:3,createDigest,readPage:reader(prepared.pages)})),Buffer.from(input.subarray(2,5)));
 const error=await rejects(()=>collect(codec.streamExactBytes(wrong,{createDigest,readPage:reader(prepared.pages)})));
 assert.equal(error,'Original byte digest mismatch');return {partialRangeDoesNotClaimFullDigest:true,fullReadRefusesWrongLogicalDigest:true};
});

await test('authenticated-malformed-directories-and-descriptors-refused',async()=>{
 const prepared=await encode(pattern(65537)),original=prepared.pages.get(prepared.root.root.sha256),mutations=[
  bytes=>{bytes[0]^=1;},bytes=>{bytes[4]=0;},bytes=>{new DataView(bytes.buffer).setUint16(5,129);},
  bytes=>{new DataView(bytes.buffer).setUint32(11,1);}, // First nonfinal child no longer full.
  bytes=>{new DataView(bytes.buffer).setUint32(7,0xffffffff);}
 ];
 for(const mutate of mutations){
  const bytes=Uint8Array.from(original);mutate(bytes);const key=sha(bytes),pages=new Map(prepared.pages);pages.set(key,bytes);
  const root={...prepared.root,root:{...prepared.root.root,sha256:key}};
  await rejects(()=>collect(codec.streamExactBytes(root,{createDigest,readPage:reader(pages)})));
 }
 for(const root of [{...prepared.root,extra:true},{...prepared.root,byteLength:-1},{...prepared.root,root:null},{...prepared.root,root:{...prepared.root.root,level:9}}])await rejects(()=>collect(codec.streamExactBytes(root,{createDigest,readPage:reader(prepared.pages)})));
 await rejects(()=>collect(codec.streamExactBytes(prepared.root,{createDigest,readPage:async()=>new Uint8Array(65537)})));
 return {authenticatedBadDirectoryCases:mutations.length,badRootCases:4,oversizedAdapterResultRefused:true};
});

await test('native-byte-bounds-ignore-fake-length-and-custom-iteration',async()=>{
 let iterations=0;
 class CustomBytes extends Uint8Array{*[Symbol.iterator](){iterations++;throw Error('CUSTOM_ITERATOR_MUST_NOT_RUN');}}
 const input=new CustomBytes([3,5,7]);Object.defineProperty(input,'byteLength',{value:0});Object.defineProperty(input,'length',{value:999999});
 const pages=new Map(),root=await codec.encodeBytePages({byteLength:3,read:async()=>input},{createDigest,emit:event=>pages.set(event.sha256,event.bytes)});
 assert.equal(root.sha256,sha(new Uint8Array([3,5,7])));assert.equal(iterations,0);
 const returned=new CustomBytes([3,5,7]);Object.defineProperty(returned,'buffer',{get(){throw Error('CUSTOM_BUFFER_MUST_NOT_RUN');}});
 assert.deepEqual(await collect(codec.streamExactBytes(root,{createDigest,readPage:async()=>returned})),Buffer.from([3,5,7]));assert.equal(iterations,0);
 const oversized=new CustomBytes(65537);Object.defineProperty(oversized,'byteLength',{value:1});
 await rejects(()=>codec.encodeBytePages({byteLength:1,read:async()=>oversized},{createDigest,emit:()=>{throw Error('MUST_NOT_EMIT_OVERSIZE');}}));
 await rejects(()=>collect(codec.streamExactBytes(root,{createDigest,readPage:async()=>oversized})));
 const proxy=new Proxy(new Uint8Array(3),{get(target,key){if(key==='byteLength')return 3;return Reflect.get(target,key,target);}});
 await rejects(()=>collect(codec.streamExactBytes(root,{createDigest,readPage:async()=>proxy})));
 if(typeof SharedArrayBuffer==='function')await rejects(()=>codec.encodeBytePages({byteLength:1,read:async()=>new Uint8Array(new SharedArrayBuffer(1))},{createDigest,emit:()=>{throw Error('MUST_NOT_EMIT_SHARED');}}));
 const detached=new Uint8Array([1]);structuredClone(detached.buffer,{transfer:[detached.buffer]});
 await rejects(()=>codec.encodeBytePages({byteLength:1,read:async()=>detached},{createDigest,emit:()=>{throw Error('MUST_NOT_EMIT_DETACHED');}}));
 return {customIteratorCalls:iterations,oversizedFakeLengthRefused:true,proxyRefused:true,sharedBufferRefused:typeof SharedArrayBuffer==='function',detachedRefused:true};
});

await test('closed-root-fields-are-snapshotted-without-accessors-or-coercion',async()=>{
 const prepared=await encode(new Uint8Array([7]));let getterCalls=0,coercions=0;
 const accessor={...prepared.root};Object.defineProperty(accessor,'byteLength',{enumerable:true,get(){getterCalls++;return getterCalls<4?1:2;}});
 await rejects(()=>collect(codec.streamByteRange(accessor,{createDigest,readPage:reader(prepared.pages)})));assert.equal(getterCalls,0,'ROOT_ACCESSOR_NOT_EXECUTED');
 const reference={...prepared.root.root};Object.defineProperty(reference,'sha256',{enumerable:true,get(){getterCalls++;return prepared.root.root.sha256;}});
 await rejects(()=>collect(codec.streamByteRange({...prepared.root,root:reference},{createDigest,readPage:reader(prepared.pages)})));assert.equal(getterCalls,0);
 const digestObject={toString(){coercions++;return prepared.root.sha256;}};
 for(const malformed of [{...prepared.root,sha256:digestObject},{...prepared.root,root:{...prepared.root.root,sha256:digestObject}}])await rejects(()=>collect(codec.streamByteRange(malformed,{createDigest,readPage:reader(prepared.pages)})));
 assert.equal(coercions,0,'ROOT_DIGEST_NOT_COERCED');
 const hidden={...prepared.root};Object.defineProperty(hidden,'hidden',{value:true});
 const symbol={...prepared.root,[Symbol('hidden')]:true};
 for(const malformed of [hidden,symbol])await rejects(()=>collect(codec.streamByteRange(malformed,{createDigest,readPage:reader(prepared.pages)})));
 const mutable={...prepared.root,root:{...prepared.root.root}};
 const actual=await collect(codec.streamByteRange(mutable,{createDigest,readPage:async request=>{mutable.byteLength=99;mutable.root.sha256='0'.repeat(64);return reader(prepared.pages)(request);}}));assert.deepEqual(actual,Buffer.from([7]));
 return {getterCalls,coercions,hiddenExtrasRefused:true,readUsesCapturedRoot:true};
});

await test('large-logical-directory-range-is-bounded-without-large-allocation',async()=>{
 // Independent binary fixture, not produced by encodeBytePages. Repeats one
 // immutable page into a16TiB logical body. This proves a bounded range only,
 // NOT full16TiB verification, native persistence or application capacity.
 const leaf=pattern(65536),pages=new Map([[sha(leaf),leaf]]);let ref={sha256:sha(leaf),byteLength:leaf.length,level:0};
 for(let level=1;level<=4;level++){
  const bytes=new Uint8Array(7+128*40),view=new DataView(bytes.buffer);bytes.set([67,76,66,49,level]);view.setUint16(5,128);
  for(let index=0;index<128;index++){const at=7+index*40;view.setUint32(at,Math.floor(ref.byteLength/2**32));view.setUint32(at+4,ref.byteLength>>>0);bytes.set(Buffer.from(ref.sha256,'hex'),at+8);}
  ref={sha256:sha(bytes),byteLength:ref.byteLength*128,level};pages.set(ref.sha256,bytes);
 }
 const root={format:codec.BYTE_PAGE_FORMAT,byteLength:ref.byteLength,sha256:'0'.repeat(64),root:ref};let reads=0;
 const result=await collect(codec.streamByteRange(root,{offset:root.byteLength-17,length:17,createDigest,readPage:async request=>{reads++;return reader(pages)(request);}}));
 assert.deepEqual(result,Buffer.from(leaf.subarray(65536-17)));assert.equal(reads,5,'DIRECTORY_RANGE_READ_COUNT');
 return {logicalBytes:root.byteLength,actualFixtureBytes:[...pages.values()].reduce((sum,bytes)=>sum+bytes.length,0),pageReads:reads,fullDigestVerified:false};
});

await test('source-and-sink-backpressure-with-no-root-on-failure',async()=>{
 const input=pattern(65537);let release,reads=0,emits=0,completed=false;
 const blocked=new Promise(resolve=>{release=resolve;});
 const pending=codec.encodeBytePages(source(input,()=>{reads++;}),{createDigest,emit:async()=>{emits++;if(emits===1)await blocked;}}).then(root=>{completed=true;return root;});
 await new Promise(resolve=>setTimeout(resolve,0));assert.equal(reads,1);assert.equal(emits,1);assert.equal(completed,false);release();await pending;
 let returned=false;const error=await rejects(async()=>{await codec.encodeBytePages({byteLength:65537,read:async()=>new Uint8Array(0)},{createDigest,emit:()=>{throw Error('MUST_NOT_EMIT');}});returned=true;});assert.equal(returned,false);
 let sinkError;try{await codec.encodeBytePages(source(input),{createDigest,emit:()=>{throw Error('SINK_FAILURE');}});}catch(error){sinkError=error;}
 assert.equal(sinkError?.message,'SINK_FAILURE');return {blockedSinkPreventsReadAhead:true,shortRead:error,sinkFailureNoRoot:true};
});

// Node unhandled-rejection observation only; no browser/native-timing claim.
async function synchronousAbortRejectionControls(api,createDigest){
 const unhandled=[],observations=[];
 const observe=error=>unhandled.push(String(error?.message||error));
 process.on('unhandledRejection',observe);
 try{
  for(const boundary of ['source-read','sink-emit','page-read']){
   const controller=new AbortController();let emissions=0,yields=0;
   const abortAndReject=()=>{controller.abort('controlled-'+boundary);return Promise.reject(new Error('REJECTED_AFTER_SYNC_ABORT:'+boundary));};
   let operation;
   if(boundary==='source-read')operation=api.encodeBytePages({byteLength:1,read:abortAndReject},{createDigest,signal:controller.signal,emit:()=>{emissions++;}});
   if(boundary==='sink-emit')operation=api.encodeBytePages({byteLength:1,read:async()=>new Uint8Array([7])},{createDigest,signal:controller.signal,emit:()=>{emissions++;return abortAndReject();}});
   if(boundary==='page-read'){
    const prepared=await api.encodeBytePages({byteLength:1,read:async()=>new Uint8Array([7])},{createDigest,emit:()=>{}});
    operation=(async()=>{for await(const chunk of api.streamExactBytes(prepared,{createDigest,signal:controller.signal,readPage:abortAndReject})){void chunk;yields++;}})();
   }
   await assert.rejects(operation,error=>error.code==='BYTE_PAGE_ABORTED','SYNC_ABORT_RETURN_CODE');
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(yields,0,'SYNC_ABORT_NO_YIELDED_BYTES');assert.equal(emissions,boundary==='sink-emit'?1:0,'SYNC_ABORT_NO_LATE_EMISSION');
   observations.push({boundary,returnedAbort:true,yieldedBytes:yields,emissions});
  }
 }finally{await new Promise(resolve=>setImmediate(resolve));process.removeListener('unhandledRejection',observe);}
 assert.deepEqual(unhandled,[],'SYNC_ABORT_REJECTED_PROMISE_OBSERVED');
 return {observations,unhandledRejections:unhandled.length};
}

await test('cancellation-ignores-late-read-and-never-emits-root',async()=>{
 const abort=new AbortController();let release,emits=0;
 const pending=codec.encodeBytePages({byteLength:1,read:()=>new Promise(resolve=>{release=resolve;})},{createDigest,signal:abort.signal,emit:()=>{emits++;}});
 abort.abort('fixture');await rejects(()=>pending,'BYTE_PAGE_ABORTED');release(new Uint8Array([1]));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(emits,0);
 const prepared=await encode(pattern(65537)),stopped=new AbortController();let reads=0;
 const iterator=codec.streamExactBytes(prepared.root,{createDigest,signal:stopped.signal,readPage:async request=>{reads++;return reader(prepared.pages)(request);}});
 await iterator.next();stopped.abort();await rejects(()=>iterator.next(),'BYTE_PAGE_ABORTED');assert.equal(reads,2);
 const synchronous=await synchronousAbortRejectionControls(codec,createDigest);
 return {lateReadEmissions:emits,cancelledReaderPageReads:reads,...synchronous};
});

async function mutant(name,from,to,run,expected){
 assert.equal(code.split(from).length,2,'UNIQUE_FAULT_ANCHOR:'+name);
 const modified=code.replace(from,to),sandbox=createVerifierRuntime({Uint8Array,Uint32Array,ArrayBuffer,DataView,AbortController});
 createVerifierRuntime.loadScript(sandbox,modified,{filename:'byte-page-codec.js:'+name});const api=sandbox.closedLoopBytePages;
 let error;try{await run(api);}catch(caught){error=caught;}
 assert.ok(error&&String(error.message).includes(expected),'INTENDED_FAULT_ORACLE:'+name+':'+String(error?.message));faults.push({name,detected:true,oracle:expected});
}
await test('decisive-removal-fault-controls',async()=>{
 await mutant('remove-actual-page-hash','if(digest(createDigest,bytes)!==ref.sha256)', 'if(false)',corruptRange,'ACTUAL_PAGE_BYTE_GUARD');
 await mutant('read-whole-body','Math.min(DATA_PAGE_BYTES,byteLength-offset)','byteLength-offset',api=>encode(pattern(65537),api),'BOUNDED_SOURCE_READ');
 await mutant('ignore-original-flat-sha','full.digest()!==root.sha256','false',async api=>{
  const prepared=await encode(pattern(65537),api);await rejects(()=>collect(api.streamExactBytes({...prepared.root,sha256:'0'.repeat(64)},{createDigest,readPage:reader(prepared.pages)})),'BYTE_PAGE_INVALID','FLAT_SHA_REQUIRED');
 },'FLAT_SHA_REQUIRED');
 await mutant('ignore-synchronous-abort-rejection','const observed=Promise.resolve(promise);observed.catch(()=>{});','const observed=promise;',api=>synchronousAbortRejectionControls(api,createDigest),'SYNC_ABORT_REJECTED_PROMISE_OBSERVED');
 return {detected:faults.length};
});

const report={schema:'clrt-byte-page-codec-test/1',status:cases.every(test=>test.status==='PASS')?'PASS':'FAIL',elapsedMs:performance.now()-started,sourceSha256:sha(code),hashSourceSha256:sha(hashSource),actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,scope:'Pure exact-byte codec and bounded paged readers; actual existing SHA implementation with independent Node byte/SHA oracles. No migration, canonical consumer, transaction admission, release or complete application memory claim.',cases,faults};
console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
