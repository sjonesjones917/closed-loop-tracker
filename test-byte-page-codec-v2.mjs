import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {createVerifierRuntime} from './verifier-runtime.mjs';

const source=fs.readFileSync(new URL('./byte-page-codec-v2.js',import.meta.url),'utf8');
const hashSource=fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
function runtime(code=source){const r=createVerifierRuntime({Uint8Array,Uint32Array,ArrayBuffer,DataView,TextEncoder,TextDecoder,Blob,AbortController});createVerifierRuntime.loadScript(r,hashSource);createVerifierRuntime.loadScript(r,code);return {api:r.closedLoopBytePagesV2,createDigest:r.closedLoopHash.createSha256};}
const {api,createDigest}=runtime(),cases=[],faults=[];
const pattern=n=>Uint8Array.from({length:n},(_,i)=>(i*31+Math.floor(i/65536)*17)%251);
const physical=(id,bytes,type)=>({id:BigInt(id).toString(16).padStart(32,'0'),sha256:sha(bytes),type,byteSize:bytes.byteLength});
const sourceOf=bytes=>({byteLength:bytes.length,read:async(offset,count)=>{assert(count<=65536,'BOUNDED_SOURCE_READ');return bytes.subarray(offset,offset+count);}});
async function collect(iter){const chunks=[];for await(const bytes of iter)chunks.push(Buffer.from(bytes));return Buffer.concat(chunks);}
async function rejected(run,oracle='BYTE_V2_REFUSAL_ORACLE',code='BYTE_PAGE_INVALID'){let error;try{await run();}catch(e){error=e;}assert.equal(error?.code,code,oracle);return error;}
async function encode(bytes,codec=api,start=0n){const pages=new Map(),events=[];let serial=start;
 const root=await codec.encodeBytePages(sourceOf(bytes),{createDigest,emit:async event=>{const ref=physical(++serial,event.bytes,event.type);assert.equal(ref.sha256,event.sha256);pages.set(ref.id,{ref,bytes:Uint8Array.from(event.bytes)});events.push(ref);return ref;}});
 return {root,pages,events};
}
const reader=pages=>async ref=>{assert(ref&&typeof ref.id==='string'&&pages.has(ref.id),'PHYSICAL_PAGE_ADDRESS_ORACLE');const row=pages.get(ref.id);assert.deepEqual({...ref},row.ref,'EXACT_PHYSICAL_REFERENCE_ORACLE');assert(row.bytes.length<=65536,'BOUNDED_PAGE_READ');return row.bytes;};
const full=(prepared,codec=api)=>collect(codec.streamExactBytes(prepared.root,{createDigest,readPage:reader(prepared.pages)}));
async function test(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{message:error.message,stack:error.stack,code:error.code}});}}

await test('boundaries-flat-sha-and-original-opaque-bytes',async()=>{
 const lengths=[0,1,65535,65536,65537,128*65536,128*65536+1],observed=[];
 for(const length of lengths){const bytes=pattern(length),p=await encode(bytes);assert.deepEqual(await full(p),Buffer.from(bytes));assert.equal(p.root.sha256,sha(bytes));assert(p.events.every(ref=>ref.byteSize<=(ref.type==='byte-data'?65536:7687)));observed.push({length,pages:p.pages.size,level:p.root.root?.level??null});}
 for(const bytes of [Buffer.from(' {"a":1.00,"a":"\\u0061"}\r\n'),Buffer.from([255,0,254]),gzipSync(Buffer.from('exact opaque bytes'))]){const p=await encode(bytes);assert.deepEqual(await full(p),bytes);assert.equal(p.root.sha256,sha(bytes));}
 return {observed};
});
await test('physical-incarnations-separate-from-logical-digest',async()=>{
 const bytes=pattern(65537),a=await encode(bytes),b=await encode(bytes,api,1000n);
 assert.notEqual(a.root.root.page.id,b.root.root.page.id);assert.notEqual(a.root.root.page.sha256,b.root.root.page.sha256);assert.equal(a.root.sha256,b.root.sha256);assert.deepEqual(await full(a),await full(b));
 assert(Object.isFrozen(a.root.root.page));return {sameOriginalDigest:true,differentPrivateTree:true,allocatorIsSynthetic:true};
});
await test('range-exactness-and-independent-output-buffers',async()=>{
 const bytes=pattern(65536*3+7),p=await encode(bytes);
 for(const [offset,length]of [[0,0],[0,1],[65535,3],[65536,65537],[bytes.length,0],[bytes.length-1,1]])assert.deepEqual(await collect(api.streamByteRange(p.root,{offset,length,createDigest,readPage:reader(p.pages)})),Buffer.from(bytes.subarray(offset,offset+length)));
 const it=api.streamByteRange(p.root,{offset:0,length:1,createDigest,readPage:reader(p.pages)}),v=await it.next();v.value[0]^=255;await it.return();assert.deepEqual(await full(p),Buffer.from(bytes));
 for(const range of [{offset:-1},{offset:0,length:bytes.length+1},{offset:0.5,length:1}])await rejected(()=>collect(api.streamByteRange(p.root,{...range,createDigest,readPage:reader(p.pages)})));
});
async function corruption(codec=api){const p=await encode(pattern(65537),codec);p.pages.get(p.events.find(ref=>ref.type==='byte-data').id).bytes[0]^=1;await rejected(()=>collect(codec.streamByteRange(p.root,{offset:0,length:1,createDigest,readPage:reader(p.pages)})),'ACTUAL_PAGE_BYTES_ORACLE');}
await test('same-label-data-directory-and-size-corruption',async()=>{
 await corruption();const p=await encode(pattern(65537));p.pages.get(p.root.root.page.id).bytes[0]^=1;await rejected(()=>full(p));
 const q=await encode(pattern(2));q.pages.get(q.root.root.page.id).bytes=new Uint8Array(3);await rejected(()=>full(q));
});
await test('authenticated-malformed-directory-and-legacy-root-refusal',async()=>{
 const p=await encode(pattern(65537));
 for(const change of [b=>b[0]^=1,b=>b[4]=0,b=>new DataView(b.buffer).setUint16(5,129),b=>new DataView(b.buffer).setUint32(11,1),b=>b.fill(0,15,31),b=>new DataView(b.buffer).setUint32(63,65537)]){
  const bytes=Uint8Array.from(p.pages.get(p.root.root.page.id).bytes);change(bytes);const ref=physical(999,bytes,'byte-directory'),pages=new Map(p.pages);pages.set(ref.id,{ref,bytes});const root={...p.root,root:{...p.root.root,page:ref}};await rejected(()=>full({root,pages}));
 }
 await rejected(()=>collect(api.streamExactBytes({...p.root,format:'closed-loop-private-byte-pages/1'},{createDigest,readPage:reader(p.pages)})));
});
await test('closed-captured-physical-reference-no-accessors',async()=>{
 const p=await encode(pattern(1));let calls=0;
 const ref={...p.root.root.page};Object.defineProperty(ref,'id',{enumerable:true,get(){calls++;return p.root.root.page.id;}});
 await rejected(()=>full({...p,root:{...p.root,root:{...p.root.root,page:ref}}}));assert.equal(calls,0);
 for(const ref of [{...p.root.root.page,extra:1},{...p.root.root.page,[Symbol('extra')]:1},{...p.root.root.page,sha256:{toString(){calls++;return p.root.root.page.sha256;}}},{...p.root.root.page,id:'0'.repeat(32)},{...p.root.root.page,byteSize:65537}])await rejected(()=>full({...p,root:{...p.root,root:{...p.root.root,page:ref}}}));assert.equal(calls,0);
 const mutable=structuredClone(p.root);assert.deepEqual(await collect(api.streamExactBytes(mutable,{createDigest,readPage:async ref=>{mutable.root.page.id='0'.repeat(32);return reader(p.pages)(ref);}})),Buffer.from(pattern(1)));
});
await test('sink-identity-metadata-is-captured-and-checked',async()=>{
 for(const change of [r=>({...r,sha256:'0'.repeat(64)}),r=>({...r,type:'byte-directory'}),r=>({...r,byteSize:2}),r=>({...r,id:'not-an-id'})])await rejected(()=>api.encodeBytePages(sourceOf(pattern(1)),{createDigest,emit:event=>change(physical(1,event.bytes,event.type))}));
});
await test('native-length-shared-detached-and-proxy-refusal',async()=>{
 let calls=0;class Bytes extends Uint8Array{*[Symbol.iterator](){calls++;throw Error('NO_ITERATOR');}}
 const bytes=new Bytes([1,2]);Object.defineProperty(bytes,'byteLength',{value:0});Object.defineProperty(bytes,'buffer',{get(){calls++;throw Error('NO_BUFFER_GETTER');}});
 const p=await encode(new Uint8Array([1,2]));assert.deepEqual(await collect(api.streamExactBytes(p.root,{createDigest,readPage:async()=>bytes})),Buffer.from([1,2]));assert.equal(calls,0);
 const detached=new Uint8Array(1);structuredClone(detached.buffer,{transfer:[detached.buffer]});
 for(const value of [new Uint8Array(65537),new Proxy(new Uint8Array(1),{}),detached,...(typeof SharedArrayBuffer==='function'?[new Uint8Array(new SharedArrayBuffer(1))]:[])])await rejected(()=>api.encodeBytePages({byteLength:1,read:async()=>value},{createDigest,emit:()=>assert.fail('MUST_NOT_EMIT') }));
});
await test('actual-directory-edges-and-raw-directory-shaped-data',async()=>{
 const p=await encode(pattern(65537)),row=p.pages.get(p.root.root.page.id),inspection=api.inspectBytePage('byte-directory',row.bytes);
 assert.equal(inspection.level,1);assert.equal(inspection.byteLength,65537);assert.deepEqual(Array.from(inspection.children,ref=>({...ref})),p.events.filter(ref=>ref.type==='byte-data'));assert(Object.isFrozen(inspection.children));
 const q=await encode(row.bytes);assert.equal(q.root.root.page.type,'byte-data');assert.equal(q.root.root.page.sha256,row.ref.sha256);assert.deepEqual(await full(q),Buffer.from(row.bytes));assert.equal(api.inspectBytePage('byte-data',row.bytes).children.length,0);
});
await test('independent-16tib-range-bounded-physical-reads',async()=>{
 const leaf=pattern(65536),pages=new Map();let serial=1,ref={page:physical(serial,leaf,'byte-data'),byteLength:leaf.length,level:0};pages.set(ref.page.id,{ref:ref.page,bytes:leaf});
 for(let level=1;level<=4;level++){const bytes=new Uint8Array(7+128*60),v=new DataView(bytes.buffer);bytes.set([67,76,66,50,level]);v.setUint16(5,128);
  for(let i=0;i<128;i++){const at=7+i*60;v.setUint32(at,Math.floor(ref.byteLength/2**32));v.setUint32(at+4,ref.byteLength>>>0);bytes.set(Buffer.from(ref.page.id,'hex'),at+8);bytes.set(Buffer.from(ref.page.sha256,'hex'),at+24);v.setUint32(at+56,ref.page.byteSize);}
  ref={page:physical(++serial,bytes,'byte-directory'),byteLength:ref.byteLength*128,level};pages.set(ref.page.id,{ref:ref.page,bytes});
 }
 const root={format:api.BYTE_PAGE_FORMAT,byteLength:ref.byteLength,sha256:'0'.repeat(64),root:ref};let reads=0;
 assert.deepEqual(await collect(api.streamByteRange(root,{offset:root.byteLength-17,length:17,createDigest,readPage:async ref=>{reads++;return reader(pages)(ref);}})),Buffer.from(leaf.subarray(65536-17)));assert.equal(reads,5);return {logicalBytes:root.byteLength,physicalFixtureBytes:[...pages.values()].reduce((n,row)=>n+row.bytes.length,0),reads,fullDigestVerified:false};
});
await test('backpressure-and-cancelled-late-read',async()=>{
 let release,reads=0,emits=0,done=false;const pause=new Promise(r=>release=r),bytes=pattern(65537);
 const work=api.encodeBytePages({byteLength:bytes.length,read:async(a,n)=>{reads++;return bytes.subarray(a,a+n);}},{createDigest,emit:async e=>{if(++emits===1)await pause;return physical(emits,e.bytes,e.type);}}).then(()=>done=true);
 await new Promise(r=>setTimeout(r,0));assert.equal(reads,1);assert.equal(done,false);release();await work;
 const abort=new AbortController();let late,outputs=0;const cancelled=api.encodeBytePages({byteLength:1,read:()=>new Promise(r=>late=r)},{createDigest,signal:abort.signal,emit:()=>outputs++});abort.abort();await rejected(()=>cancelled,'CANCELLED_READ_ORACLE','BYTE_PAGE_ABORTED');late(new Uint8Array(1));await new Promise(r=>setTimeout(r,0));assert.equal(outputs,0);
});
async function abortRace(codec=api){
 const unhandled=[],listener=error=>unhandled.push(error);process.on('unhandledRejection',listener);
 try{
  for(const target of ['source','sink','reader']){
   const abort=new AbortController(),failure=new Error('SYNTHETIC_REJECT_AFTER_SYNC_ABORT_'+target);let yielded=0;
   const fail=()=>{abort.abort('fixture');return Promise.reject(failure);};
   if(target==='reader'){
    const p=await encode(pattern(1),codec);
    await rejected(async()=>{for await(const chunk of codec.streamExactBytes(p.root,{createDigest,signal:abort.signal,readPage:fail}))yielded++;},'ABORT_RACE_RESULT_ORACLE','BYTE_PAGE_ABORTED');
   }else await rejected(()=>codec.encodeBytePages(target==='source'?{byteLength:1,read:fail}:sourceOf(pattern(1)),{createDigest,signal:abort.signal,emit:target==='sink'?fail:()=>{yielded++;}}),'ABORT_RACE_RESULT_ORACLE','BYTE_PAGE_ABORTED');
   await new Promise(resolve=>setTimeout(resolve,0));assert.equal(yielded,0,'ABORT_RACE_LATE_OUTPUT_ORACLE');assert.equal(unhandled.length,0,'ABORT_RACE_UNHANDLED_REJECTION_ORACLE '+target);
  }
 }finally{process.off('unhandledRejection',listener);}
}
await test('synchronous-abort-plus-rejected-source-sink-reader',()=>abortRace());
async function mutant(name,from,to,run,oracle){assert.equal(source.split(from).length,2,'FAULT_ANCHOR '+name);let error;try{await run(runtime(source.replace(from,to)).api);}catch(e){error=e;}assert(error?.message.includes(oracle),'INTENDED_FAULT '+name+' '+error?.message);faults.push({name,oracle,detected:true});}
await test('decisive-fault-controls',async()=>{
 await mutant('skip-actual-bytes','if(bytes.byteLength!==ref.page.byteSize||digest(createDigest,bytes)!==ref.page.sha256)','if(false)',corruption,'ACTUAL_PAGE_BYTES_ORACLE');
 await mutant('whole-source-read','Math.min(DATA_PAGE_BYTES,byteLength-offset)','byteLength-offset',codec=>encode(pattern(65537),codec),'BOUNDED_SOURCE_READ');
 await mutant('lose-physical-address','readPage(ref.page)','readPage({sha256:ref.page.sha256})',async codec=>full(await encode(pattern(1),codec),codec),'PHYSICAL_PAGE_ADDRESS_ORACLE');
 await mutant('skip-original-flat-sha','full.digest()!==root.sha256','false',async codec=>{const p=await encode(pattern(65537),codec);p.root={...p.root,sha256:'0'.repeat(64)};await rejected(()=>full(p,codec),'FLAT_SHA_ORACLE');},'FLAT_SHA_ORACLE');
 await mutant('unobserved-cancelled-rejection','observed.catch(()=>{});','',abortRace,'ABORT_RACE_UNHANDLED_REJECTION_ORACLE');
});
const result={schema:'clrt-byte-pages-v2-isolated-check/1',status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',sourceSha256:sha(source),hashSourceSha256:sha(hashSource),cases,faults,actualBrowser:false,nativeIndexedDB:false,productionWriterEnabled:false,boundary:'Isolated v2 exact-byte codec with synthetic physical addresses and in-memory page sink. No never-reuse allocator, pins, GC, native transaction, production migration or whole-application capacity claim.'};
console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
