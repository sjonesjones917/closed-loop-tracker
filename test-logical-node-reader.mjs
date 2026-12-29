import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import './byte-page-codec-v2.js';
import './logical-node-reader.js';
const {createLogicalReader,captureReference,TYPES}=globalThis.closedLoopLogicalNodes;
import {createLogicalFixture} from './test-logical-node-fixture.mjs';
const hashPath=new URL('./hash.js',import.meta.url),hashSource=fs.readFileSync(hashPath,'utf8');vm.runInThisContext(hashSource,{filename:hashPath.pathname});
const hash=globalThis.closedLoopHash,sha=x=>createHash('sha256').update(x).digest('hex'),encoder=new TextEncoder();
const candidatePath=new URL('./byte-page-codec-v2.js',import.meta.url),candidateSource=fs.readFileSync(candidatePath,'utf8');vm.runInThisContext(candidateSource,{filename:candidatePath.pathname});const byteV2=globalThis.closedLoopBytePagesV2;
const pinPaths=['logical-node-reader.js','test-logical-node-fixture.mjs','test-logical-node-reader.mjs','hash.js','byte-page-codec-v2.js'],sourceBefore=Object.fromEntries(pinPaths.map(path=>[path,sha(fs.readFileSync(new URL(path,import.meta.url)))]));
const fixture=options=>createLogicalFixture(hash,options);
const cases=[],started=performance.now();
async function test(id,run){try{cases.push({id,status:'PASS',...await run()});}catch(error){cases.push({id,status:'FAIL',error:{message:error.message,code:error.code,stack:error.stack}});}}
async function refuse(fn,code='LOGICAL_NODE_INVALID'){await assert.rejects(fn,error=>error.code===code);}
const drain=async iterable=>{let n=0;for await(const ignored of iterable)n++;return n;};
const collect=async iterable=>{let out='';for await(const chunk of iterable)out+=chunk;return out;}; // Small differential fixtures only.
await test('embedded-byte-v2-root-admitted-before-node-edges',async()=>{
 const f=fixture(),base={id:'1'.padStart(32,'0'),sha256:'a'.repeat(64),type:'byte-directory',byteSize:67};let textAdapterReads=0;
 const reader=createLogicalReader({hash,readNode:async ref=>f.pages.get(ref.id),streamTextBytes:async function*(){textAdapterReads++;}});
 for(const [level,byteSize] of [[9,67],[255,67],[1,7],[1,68],[1,65536]]){
  const descriptor={format:'closed-loop-private-byte-pages/2',byteLength:65537,sha256:'b'.repeat(64),root:{level,byteLength:65537,page:{...base,byteSize}}},ref=f.textDescriptor(descriptor,65537);
  await assert.rejects(()=>reader.readNode(ref),e=>e.code==='LOGICAL_NODE_INVALID','TEXT_ROOT_ADMISSION_BEFORE_EDGES');
 }
 const valid=f.textDescriptor({format:'closed-loop-private-byte-pages/2',byteLength:65537,sha256:'b'.repeat(64),root:{level:1,byteLength:65537,page:base}},65537);assert.equal((await reader.readNode(valid)).edges.length,1);assert.equal(textAdapterReads,0);
 const detached=new Uint8Array(13);structuredClone(detached.buffer,{transfer:[detached.buffer]});const r=createLogicalReader({hash,readNode:async()=>detached,streamTextBytes:async function*(){}});await assert.rejects(()=>r.readNode(f.number(1)),e=>e.code==='LOGICAL_NODE_INVALID','DETACHED_BYTE_REFUSAL');
 return {malformedDescriptors:5,actualByteV2Admission:true,adapterNotCalled:textAdapterReads===0,detachedRefused:true};
});
await test('actual-hash-owner-canonical-small-value-differential',async()=>{
 const f=fixture(),values=[null,false,true,0,1,-1,Number.MAX_SAFE_INTEGER,Number.MIN_SAFE_INTEGER,'','\ufeffleading BOM','controls\u0000\b\t\n\f\r"\\','é é 🙂 𐀀',[],{},[1,'x',null,{nested:[true,false]}],{'10':10,'2':2,'\ue000':'BMP','𐀀':'astral','__proto__':'literal'}];
 let checks=0;for(const input of values){const ref=f.value(input),expected=Array.from(hash.canonicalChunks(input)).join('');assert.equal(await collect(f.reader.canonicalChunks(ref)),expected);assert.equal(await f.reader.canonicalSha256(ref),hash.sha256Value(input));checks++;}return {checks,stats:f.reader.stats()};
});
await test('all-native-utf8-splits-and-long-escaped-output-bound',async()=>{
 let checks=0;const input='\ufeffA🙂é\u0000"\\\n終',bytes=encoder.encode(input);
 for(let chunk=1;chunk<=bytes.length;chunk++){const f=fixture(),ref=f.text(input,chunk);assert.equal(await collect(f.reader.canonicalChunks(ref)),hash.stableStringify(input));checks++;}
 const f=fixture(),large=('🙂\u0000"\\é\n').repeat(20000),ref=f.text(large,65536);assert.equal(await f.reader.canonicalSha256(ref),hash.sha256Value(large));assert.ok(f.reader.stats().maxOutputUnits<=16384);assert.ok(f.reader.stats().maxTextChunkBytes<=65536);return {checks,stats:f.reader.stats()};
});
await test('multilevel-vector-exact-every-ordinal-and-bounded-range',async()=>{
 const f=fixture(),refs=Array.from({length:400},(_,i)=>f.number(i)),root=f.arrayRefs(refs,3),got=[];
 for await(const ref of f.reader.iterateArrayRefs(root))got.push((await f.reader.readNode(ref)).value);assert.deepEqual(got,Array.from({length:400},(_,i)=>i));
 const before=f.readCount(),subset=[];for await(const ref of f.reader.iterateArrayRefs(root,{start:197,count:7}))subset.push((await f.reader.readNode(ref)).value);assert.deepEqual(subset,[197,198,199,200,201,202,203]);assert.ok(f.readCount()-before<20);const rangeReads=f.readCount()-before;
 assert.equal(await f.reader.canonicalSha256(root),hash.sha256Value(got));return {count:got.length,rangeReads,stats:f.reader.stats()};
});
await test('streamed-object-order-duplicates-cross-leaves-and-long-prefixes',async()=>{
 const f=fixture(),prefix='same-prefix-'.repeat(10000),keys=['','2','10','Z',prefix+'a',prefix+'b','\ue000','𐀀','🙂'].sort(hash.compareUnicodeScalarSequence),pairs=keys.map((key,i)=>({key:f.text(key,4093),value:f.number(i)})),root=f.objectPairs(pairs,2),expected=Object.fromEntries(keys.map((key,i)=>[key,i]));
 assert.equal(await f.reader.canonicalSha256(root),hash.sha256Value(expected));assert.equal(await drain(f.reader.iterateObjectEntries(root)),keys.length);
 await refuse(()=>drain(f.reader.iterateObjectEntries(f.objectPairs([pairs[0],pairs[1],pairs[1]],2))));
 await refuse(()=>drain(f.reader.iterateObjectEntries(f.objectPairs([pairs[1],pairs[0]],1))));return {properties:keys.length,maxKeyUnits:prefix.length+1,stats:f.reader.stats()};
});
await test('authenticated-outgoing-edge-occurrences-and-leaf-bound',async()=>{
 const f=fixture(),one=f.number(1),root=f.arrayRefs([one,one]),node=await f.reader.readNode(root),dir=await f.reader.readNode(node.directory);assert.deepEqual(dir.edges,[captureReference(one),captureReference(one)]);assert.ok(Object.isFrozen(node)&&Object.isFrozen(dir.edges));
 const key=f.text('key'),leaf=f.dir('object-directory',Array.from({length:64},()=>({key,value:one})));assert.equal((await f.reader.readNode(leaf)).edges.length,128);
 await refuse(()=>f.reader.readNode(f.dir('object-directory',Array.from({length:65},()=>({key,value:one})))));return {duplicateEdges:dir.edges.length,objectLeafEdges:128};
});
await test('numbers-and-malformed-utf8-refuse-without-legacy-normalization',async()=>{
 let checks=0;const f=fixture();for(const n of [-0,1.25,NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER+1]){assert.throws(()=>hash.sha256Value(n));await refuse(()=>f.reader.canonicalSha256(f.number(n)));checks++;}
 for(const bytes of [Uint8Array.of(0xc0,0xaf),Uint8Array.of(0xed,0xa0,0x80),Uint8Array.of(0xf0,0x9f),Uint8Array.of(0xff)]){await refuse(()=>f.reader.canonicalSha256(f.textBytes(bytes,1,1).ref));checks++;}return {checks};
});
await test('physical-hash-size-type-missing-future-and-trailing-refusals',async()=>{
 const f=fixture(),ref=f.number(7);await refuse(()=>f.reader.readNode({...ref,sha256:'0'.repeat(64)}));await refuse(()=>f.reader.readNode({...ref,byteSize:ref.byteSize+1}));await refuse(()=>f.reader.readNode({...ref,type:'true'}));await refuse(()=>f.reader.readNode({...ref,id:'f'.repeat(32)}));await refuse(()=>f.reader.readNode({...ref,type:'future'}));
 const original=f.pages.get(ref.id),changed=Buffer.from(original);changed[12]^=1;f.pages.set(ref.id,changed);await refuse(()=>f.reader.readNode(ref));f.pages.set(ref.id,original);
 const trailing=Buffer.concat([original,Buffer.from([0])]);f.pages.set(ref.id,trailing);await refuse(()=>f.reader.readNode({...ref,sha256:sha(trailing),byteSize:trailing.length}));
 const future=Buffer.from(original);future[3]=50;f.pages.set(ref.id,future);await refuse(()=>f.reader.readNode({...ref,sha256:sha(future)}));return {checks:8};
});
await test('metadata-count-level-text-identity-and-empty-refusals',async()=>{
 const f=fixture(),one=f.number(1),leaf=f.dir('vector-directory',[one]),wrong=f.put('array',[f.u64(2),f.refBytes(leaf)]);await refuse(()=>f.reader.canonicalSha256(wrong));
 const ref=f.text('x'),bytes=f.pages.get(ref.id),changed=Buffer.from(bytes);changed.writeBigUInt64LE(2n,5);f.pages.set(ref.id,changed);await refuse(()=>f.reader.canonicalSha256({...ref,sha256:sha(changed)}));
 const bad=f.textBytes(encoder.encode('x'),1,1,{sha256:'0'.repeat(64)}).ref;await refuse(()=>f.reader.canonicalSha256(bad));
 const root=f.arrayRefs([one]),rootNode=await f.reader.readNode(root);const source=f.pages.get(rootNode.directory.id),level=Buffer.from(source);level[5]=1;f.pages.set(rootNode.directory.id,level);await refuse(()=>f.reader.canonicalSha256(root));return {checks:4};
});
await test('descriptor-and-native-byte-admission-no-getters-or-iterator',async()=>{
 const f=fixture(),ref=f.number(1);let calls=0;const evil={...ref};Object.defineProperty(evil,'sha256',{get(){calls++;return ref.sha256;},enumerable:true});await refuse(()=>f.reader.readNode(evil));assert.equal(calls,0);await refuse(()=>f.reader.readNode({...ref,extra:1}));
 const raw=f.pages.get(ref.id);Object.defineProperty(raw,'length',{get(){calls++;return 1;}});Object.defineProperty(raw,Symbol.iterator,{value(){calls++;throw Error('iterator invoked');}});assert.equal((await f.reader.readNode(ref)).value,1);assert.equal(calls,0);
 const shared=fixture({nodeRead:(r,p)=>new Uint8Array(new SharedArrayBuffer(p.get(r.id).byteLength))}),sharedRef=shared.number(1);await refuse(()=>shared.reader.readNode(sharedRef));
 const proxied=fixture({nodeRead:(r,p)=>new Proxy(p.get(r.id),{get(target,key){if(key==='then')return undefined;calls++;throw Error('proxy getter');}})});await refuse(()=>proxied.reader.readNode(proxied.number(1)));assert.equal(calls,0);return {getterIteratorCalls:calls};
});
await test('late-read-abort-early-close-and-comparison-cleanup',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),controller=new AbortController(),f=fixture({nodeRead:async(ref,pages)=>{await gate;return pages.get(ref.id);}}),ref=f.number(1),pending=f.reader.readNode(ref,{signal:controller.signal});controller.abort();release();await refuse(()=>pending,'LOGICAL_NODE_CANCELLED');
 const g=fixture(),long=g.text('x'.repeat(100000),64),iterator=g.reader.streamText(long)[Symbol.asyncIterator]();await iterator.next();await iterator.return();assert.equal(g.closed(),1);
 const bad=g.objectPairs([{key:g.text('z',1),value:g.number(1)},{key:g.text('a',1),value:g.number(2)}],1);await refuse(()=>drain(g.reader.iterateObjectEntries(bad)));assert.equal(g.reader.stats().activeDirectoryFrames,0);return {lateReadRefused:true,closedSources:g.closed()};
});
await test('many-page-generated-text-hash-with-no-reconstructed-graph',async()=>{
 const bytesPerChunk=4096,chunks=2048,part=encoder.encode('x'.repeat(bytesPerChunk));let flat=createHash('sha256');for(let i=0;i<chunks;i++)flat.update(part);const contentSha=flat.digest('hex');
 const f=fixture({byteRead:async function*(descriptor){for(let i=0;i<chunks;i++)yield part;}}),ref=f.textBytes(Uint8Array.of(120),bytesPerChunk*chunks).ref,raw=f.pages.get(ref.id),patched=Buffer.from(raw);patched.writeBigUInt64LE(BigInt(bytesPerChunk*chunks),13);Buffer.from(contentSha,'hex').copy(patched,21);patched[54]=1;patched[103]=TYPES.indexOf('byte-directory');patched.writeUInt32LE(67,104);const exact={...ref,sha256:sha(patched)};f.pages.set(ref.id,patched);
 const expected=createHash('sha256').update('"');for(let i=0;i<chunks;i++)expected.update(part);expected.update('"');assert.equal(await f.reader.canonicalSha256(exact),expected.digest('hex'));
 const stats=f.reader.stats();assert.equal(stats.textBytes,bytesPerChunk*chunks);assert.ok(stats.maxTextChunkBytes<=4096&&stats.maxOutputUnits<=16384);return {streamedBytes:stats.textBytes,stats};
});
await test('actual-candidate-byte-v2-text-adapter-and-corrupt-directory',async()=>{
 const input=('\ufeff🙂text\n').repeat(20000),bytes=encoder.encode(input),pages=new Map();let next=100000n;
 const descriptor=await byteV2.encodeBytePages({byteLength:bytes.length,async read(offset,count){return bytes.subarray(offset,offset+count);}},{createDigest:hash.createSha256,async emit(event){const ref={id:(++next).toString(16).padStart(32,'0'),sha256:event.sha256,type:event.type,byteSize:event.bytes.length};pages.set(ref.id,Uint8Array.from(event.bytes));return ref;}});
 assert.equal(descriptor.format,'closed-loop-private-byte-pages/2');assert.equal(descriptor.root.page.type,'byte-directory');
 const f=fixture(),root=f.put('text',[f.u64(input.length),f.u64(descriptor.byteLength),Buffer.from(descriptor.sha256,'hex'),Buffer.from([1,descriptor.root.level]),f.refBytes(descriptor.root.page)]);
 const reader=createLogicalReader({hash,readNode:async ref=>f.pages.get(ref.id),streamTextBytes:(desc,{signal})=>byteV2.streamExactBytes(desc,{createDigest:hash.createSha256,readPage:async ref=>pages.get(ref.id),signal})});
 assert.equal(await reader.canonicalSha256(root),hash.sha256Value(input));const node=await reader.readNode(root);assert.deepEqual(node.edges,[descriptor.root.page]);
 const altered=pages.get(descriptor.root.page.id);altered[altered.length-1]^=1;await refuse(()=>reader.canonicalSha256(root),'BYTE_PAGE_INVALID');return {bytes:bytes.length,physicalPages:pages.size,provider:'isolated unadopted byte-v2 candidate',stats:reader.stats()};
});
await test('adapter-timeout-cancellation-and-all-owned-cleanup',async()=>{
 const timeout=Object.assign(new Error('synthetic bounded I/O timeout'),{code:'IO_READ_TIMEOUT'}),f=fixture({byteRead:async function*(){throw timeout;}});await assert.rejects(()=>f.reader.canonicalSha256(f.text('x')),error=>error===timeout);
 let release,entered,closed=0;const controller=new AbortController(),gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>entered=resolve),g=fixture();
 const cancelReader=createLogicalReader({hash,readNode:async ref=>g.pages.get(ref.id),streamTextBytes:()=>({[Symbol.asyncIterator](){return this;},async next(){entered();await gate;throw timeout;},async return(){closed++;return {done:true};}})}),pending=cancelReader.canonicalSha256(g.text('x'),{signal:controller.signal});
 await ready;controller.abort();release();await refuse(()=>pending,'LOGICAL_NODE_CANCELLED');assert.equal(closed,1);
 let rejectRead;const nodeController=new AbortController(),nodeGate=new Promise((resolve,reject)=>rejectRead=reject),nodeReader=createLogicalReader({hash,readNode:async()=>nodeGate,streamTextBytes:async function*(){}}),pendingNode=nodeReader.readNode(g.number(1),{signal:nodeController.signal});nodeController.abort();rejectRead(timeout);await refuse(()=>pendingNode,'LOGICAL_NODE_CANCELLED');
 let returns=0;const h=fixture(),keyA=h.text('a'),keyB=h.text('b'),object=h.objectPairs([{key:keyA,value:h.number(1)},{key:keyB,value:h.number(2)}]);let opens=0;
 const broken=createLogicalReader({hash,readNode:async ref=>h.pages.get(ref.id),streamTextBytes:()=>{const which=++opens;let n=0;return {[Symbol.asyncIterator](){return this;},async next(){if(n++===0)return {done:false,value:Uint8Array.of(which===3?98:97)};if(which===2)throw timeout;return {done:true};},async return(){returns++;if(which===2)throw Error('synthetic cleanup failure');return {done:true};}};}});
 await assert.rejects(()=>drain(broken.iterateObjectEntries(object)),error=>error===timeout);assert.equal(returns,3);assert.equal(broken.stats().activeDirectoryFrames,0);
 return {preservedIoError:true,abortAfterRejectedNext:true,abortAfterRejectedNodeRead:true,closedAfterAbort:closed,cleanupAttempts:returns};
});
await test('first-yield-backpressure-and-nested-close-after-cleanup-error',async()=>{
 const f=fixture(),input='x'.repeat(65536),root=f.arrayRefs([f.text(input)]);let pulls=0,returns=0;
 const reader=createLogicalReader({hash,readNode:async ref=>f.pages.get(ref.id),streamTextBytes:()=>({[Symbol.asyncIterator](){return this;},async next(){pulls++;return {done:false,value:encoder.encode('x'.repeat(4096))};},async return(){returns++;throw Object.assign(new Error('synthetic close failure'),{code:'CLOSE_FAILURE'});}})});
 const iterator=reader.canonicalChunks(root)[Symbol.asyncIterator](),first=await iterator.next();assert.equal(first.done,false);assert.ok(first.value.length<=16384&&pulls<=4,'FIRST_OUTPUT_BEFORE_WHOLE_TEXT');await assert.rejects(()=>iterator.return(),error=>error.code==='CLOSE_FAILURE');assert.equal(returns,1);assert.equal(reader.stats().activeDirectoryFrames,0);return {pullsBeforeFirstChunk:pulls,cleanupAttempts:returns,activeDirectoryFrames:reader.stats().activeDirectoryFrames};
});
await test('source-inputs-unchanged-through-run',async()=>{for(const path of pinPaths)assert.equal(sha(fs.readFileSync(new URL(path,import.meta.url))),sourceBefore[path]);assert.equal(sha(hashSource),sourceBefore['hash.js']);assert.equal(sha(candidateSource),sourceBefore['byte-page-codec-v2.js']);return {count:pinPaths.length};});
const sourcePins=sourceBefore;
const report={status:cases.every(x=>x.status==='PASS')?'PASS':'FAIL',scope:'Isolated pure logical canonical-subset reader; synthetic adapters plus actual integrated byte-v2 reader, no production writer/activation/native database',elapsedMs:performance.now()-started,sourcePins,cases,maxRssBytes:process.resourceUsage().maxRSS*1024};
console.log(JSON.stringify(report,null,2));process.exitCode=report.status==='PASS'?0:1;
