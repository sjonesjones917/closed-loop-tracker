import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Exact private production owner, real Node Response/Blob output, plus slow
// sinks that expose demand/cancellation. Host backing memory is not measured.
export async function verifyBase64BlobStream({storeSource=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8'),functionOverride=null,faultControls=true}={}){
 const start=storeSource.indexOf('async function base64BlobToBlob('),end=storeSource.indexOf('\nasync function importPackage(',start);
 assert(start>=0&&end>start,'BASE64_OWNER_SOURCE_ORACLE');
 const source=functionOverride??storeSource.slice(start,end),sha=value=>createHash('sha256').update(value).digest('hex'),cases=[];
 const decodeSource=storeSource.match(/const base64ToBytes=(.*);\n/);assert(decodeSource,'BASE64_BYTE_DECODER_SOURCE_ORACLE');const decoder=Function('return '+decodeSource[1])();
 function fixture({ResponseClass=Response,inputRead=null}={}){
  const observations={reads:0,enqueues:0,maxQueuedDecoded:0,maxDecodedChunk:0,maxOutstandingPulls:0,decodeCalls:0,labels:[]},pending=new Set();let pulls=0;
  const decode=text=>{const bytes=decoder(text);observations.decodeCalls++;observations.maxDecodedChunk=Math.max(observations.maxDecodedChunk,bytes.byteLength);pending.add(bytes);observations.maxQueuedDecoded=Math.max(observations.maxQueuedDecoded,pending.size);return bytes;};
  class ObservedBlob extends Blob{constructor(parts,options){super(parts,options);for(const part of parts)pending.delete(part);}}
  class ObservedStream extends ReadableStream{constructor(underlying,strategy){super({async pull(controller){pulls++;observations.maxOutstandingPulls=Math.max(observations.maxOutstandingPulls,pulls);try{await underlying.pull({close:()=>controller.close(),error:error=>controller.error(error),enqueue(bytes){observations.enqueues++;pending.delete(bytes);controller.enqueue(bytes);}});}finally{pulls--;}},cancel:reason=>underlying.cancel(reason)},strategy);}}
  const hash={readWithDeadline(promise,label){observations.labels.push(label);return promise;}};
  const owner=Function('hash','base64ToBytes','Blob','Response','ReadableStream',source+'\nreturn base64BlobToBlob;')(hash,decode,ObservedBlob,ResponseClass,ObservedStream);
  const input=text=>{const blob=new Blob([text]);return {size:blob.size,slice(offset,end){return {text:async()=>{observations.reads++;return inputRead?inputRead({offset,end,blob}):blob.slice(offset,end).text();}};}};};
  return {owner,input,observations};
 }
 const bytes=Uint8Array.from({length:131077},(_,i)=>(i*137+19)&255),encoded=Buffer.from(bytes).toString('base64');
 for(const [id,text,type,expected]of [
  ['empty','','',Buffer.alloc(0)],['one-byte-padded','YQ==','Application/X-TEST',Buffer.from('a')],['one-byte-unpadded','YQ','text/plain',Buffer.from('a')],['two-byte-unpadded','YWI','text/plain',Buffer.from('ab')],
  ['chunk-boundaries',encoded,'application/octet-stream',bytes],['whitespace',encoded.replace(/.{1,997}/g,part=>part+'\t \r\n\f'),'application/x-test',bytes],['non-ascii-mime',encoded,'é/type',bytes]
 ]){
  const run=fixture(),blob=await run.owner(run.input(text),type);
  assert.equal(blob.type,new Blob([],{type:type||'application/octet-stream'}).type,'BASE64_MIME_ORACLE '+id);assert.equal(blob.size,expected.length,'BASE64_LENGTH_ORACLE '+id);assert.equal(sha(new Uint8Array(await blob.arrayBuffer())),sha(expected),'BASE64_OUTPUT_ORACLE '+id);
  assert(run.observations.maxQueuedDecoded<=1,'BASE64_HANDOFF_BOUND_ORACLE '+id);assert(run.observations.maxDecodedChunk<=49152,'BASE64_CHUNK_BOUND_ORACLE');assert(run.observations.maxOutstandingPulls<=1,'BASE64_PULL_BOUND_ORACLE');
  assert.equal(run.observations.reads,Math.ceil(new Blob([text]).size/65536),'BASE64_READ_COUNT_ORACLE');assert(run.observations.labels.every(label=>label==='Reading recovered artifact'),'BASE64_READ_DEADLINE_OWNER_ORACLE');
  cases.push({id,status:'PASS',size:blob.size,sha256:sha(expected),observations:run.observations});
 }
 for(const [id,text,name,message]of [
  ['early-padding','YQ=='+encoded,'TypeError','Invalid base64 padding before the end of an artifact.'],['bad-late-character',encoded.slice(0,-4)+'!AAA','InvalidCharacterError'],['one-mod-four','A','InvalidCharacterError'],['bad-padding','AAAAA=','InvalidCharacterError'],['unicode-space',encoded+'\u00a0','InvalidCharacterError']
 ]){
  const run=fixture();await assert.rejects(run.owner(run.input(text),'text/plain'),error=>error.name===name&&(!message||error.message===message),'BASE64_ERROR_ORACLE '+id);cases.push({id,status:'PASS',errorName:name});
 }
 {
  const failure=Object.assign(new Error('SYNTHETIC_SECOND_READ_FAILURE'),{code:'TEST_READ_FAILED'}),run=fixture({inputRead:({offset,end,blob})=>{if(offset)throw failure;return blob.slice(offset,end).text();}});
  await assert.rejects(run.owner(run.input(encoded),'text/plain'),error=>error===failure,'BASE64_READ_ERROR_IDENTITY_ORACLE');assert.equal(run.observations.reads,2);cases.push({id:'source-failure-preserved',status:'PASS'});
 }
 const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};},flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 {
  const pendingRead=deferred(),finished=deferred();let reader;
  class SlowResponse{constructor(stream){reader=stream.getReader();}blob(){return finished.promise;}}
  const run=fixture({ResponseClass:SlowResponse,inputRead:()=>pendingRead.promise}),promise=run.owner(run.input(encoded),'application/octet-stream');void promise.catch(()=>{});
  await flush();assert.equal(run.observations.reads,0,'BASE64_NO_EAGER_READ_ORACLE');
  const first=reader.read();await flush();assert.equal(run.observations.reads,1,'BASE64_ONE_READ_WHILE_SINK_WAITS_ORACLE');
  const reason=new Error('SYNTHETIC_SINK_CANCEL'),cancelled=reader.cancel(reason);let settled=false;cancelled.then(()=>{settled=true;});await flush();assert.equal(settled,false,'BASE64_CANCEL_WAIT_FOR_INFLIGHT_ORACLE');
  pendingRead.resolve('A'.repeat(65536));await cancelled;assert.deepEqual(await first,{done:true,value:undefined});finished.reject(reason);await assert.rejects(promise,error=>error===reason);
  assert.equal(run.observations.enqueues,0,'BASE64_NO_LATE_ENQUEUE_ORACLE');assert.equal(run.observations.decodeCalls,0,'BASE64_NO_LATE_DECODE_ORACLE');assert.equal(run.observations.reads,1,'BASE64_NO_READ_AFTER_CANCEL_ORACLE');cases.push({id:'cancelled-slow-sink',status:'PASS',observations:run.observations});
 }
 {
  const finished=deferred();let reader;
  class SlowResponse{constructor(stream){reader=stream.getReader();}blob(){return finished.promise;}}
  const run=fixture({ResponseClass:SlowResponse}),promise=run.owner(run.input(encoded),'application/octet-stream');await flush();assert.equal(run.observations.reads,0,'BASE64_NO_EAGER_READ_ORACLE');const chunks=[];
  while(true){const step=await reader.read();if(step.done)break;chunks.push(step.value);const reads=run.observations.reads;await flush();assert.equal(run.observations.reads,reads,'BASE64_SINK_BACKPRESSURE_ORACLE');}
  finished.resolve(new Blob(chunks));const result=await promise;assert.equal(sha(new Uint8Array(await result.arrayBuffer())),sha(bytes));assert.equal(run.observations.maxOutstandingPulls,1);cases.push({id:'slow-sink-backpressure',status:'PASS',observations:run.observations});
 }
 const negativeControls=[];
 if(faultControls){
  for(const [fault,from,to,oracle]of [
   ['retain-all-decoded-parts','const result=await new Response(stream).blob();','const held=[];for await(const bytes of parts)held.push(bytes);const result=new Blob(held);','BASE64_HANDOFF_BOUND_ORACLE chunk-boundaries'],
   ['eager-buffered-pull','{highWaterMark:0}','{highWaterMark:1}','BASE64_NO_EAGER_READ_ORACLE'],
   ['ignore-cancelled-read','if(stopped)return;','','BASE64_NO_LATE_ENQUEUE_ORACLE']
  ]){
   assert.equal(source.split(from).length,fault==='ignore-cancelled-read'?3:2,'BASE64_FAULT_ANCHOR_ORACLE '+fault);let caught;
   try{await verifyBase64BlobStream({storeSource,functionOverride:source.replaceAll(from,to),faultControls:false});}catch(error){caught=error;}
   assert(caught?.message.includes(oracle),'BASE64_INTENDED_MUTANT_ORACLE '+fault+' '+caught?.message);negativeControls.push({fault,oracle,detected:true});
  }
 }
 return {status:'PASS',storeSourceSha256:sha(storeSource),functionSha256:sha(source),functionOverride:functionOverride!==null,caseCount:cases.length,cases,negativeControls,actualBrowser:false,boundary:'Exact private production decoder with real Node Response/Blob output and controlled slow/cancelled sinks. Counts buffers awaiting sink handoff, not retained references or host/browser heap; no storage activation or native performance claim.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const path=process.argv.find(arg=>arg.startsWith('--candidate-file='))?.slice(17);console.log(JSON.stringify(await verifyBase64BlobStream({functionOverride:path?fs.readFileSync(path,'utf8'):null}),null,2));}
