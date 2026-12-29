import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
if(process.env.APP_SOURCE)throw Object.assign(Error('Actual writer cleanup owner refuses runtime overrides.'),{code:'WRITER_CLEANUP_RUNTIME_OVERRIDE'});
const names=['hash.js','byte-page-codec-v2.js','logical-node-reader.js','logical-node-writer.js','test-logical-writer-cleanup.mjs'];
const sourceText=Object.fromEntries(names.map(name=>[name,name==='test-logical-writer-cleanup.mjs'?fs.readFileSync(new URL(import.meta.url),'utf8'):fs.readFileSync(name,'utf8')]));
const sha=b=>createHash('sha256').update(b).digest('hex'),inputSha256=Object.fromEntries(names.map(name=>[name,sha(sourceText[name])]));
for(const name of names.slice(0,4))vm.runInThisContext(sourceText[name],{filename:name});
const hash=globalThis.closedLoopHash,logical=globalThis.closedLoopLogicalNodes,byteCodec=globalThis.closedLoopBytePagesV2;
const originalWriter=globalThis.closedLoopLogicalWriter,source=sourceText['logical-node-writer.js'],report={schema:'clrt-logical-writer-cleanup-owner/1',actualClassic:true,actualCallbacks:true,nativeIndexedDB:false,sourceRootOverride:false,cleanupDeadlineAdded:false,inputSha256,executedSourceSha256:inputSha256['logical-node-writer.js'],cases:[],faults:[]};
const ref=(type,n)=>Object.freeze({id:n.toString(16).padStart(32,'0'),sha256:'1'.repeat(64),type,byteSize:66});
const root=ref('object',1),oldKey=ref('text',2),newKey=ref('text',3),value=ref('integer',4);
async function caught(action){try{return{thrown:false,value:await action()};}catch(value){return{thrown:true,value};}}
function load(text){vm.runInThisContext(text,{filename:'logical-node-writer.js:actual-cleanup-owner'});return globalThis.closedLoopLogicalWriter.createLogicalWriter;}
function makeWriter(create,streamText){
 return create({hash,reader:{readNode:async()=>{throw Error('UNEXPECTED_EDIT');},streamText,async *iterateObjectEntries(){yield{key:oldKey,value};}},emit:async()=>{throw Error('UNEXPECTED_EMIT');}});
}
const specs=[
 {id:'second-acquisition-failure-closes-first',oracle:'WRITER_ACQUISITION_CLEANUP_ORACLE',async run(create){
  const facts=[];for(const mode of ['stream-call','iterator-method'])for(const primary of [0,null,undefined,false,'',Object.freeze(Error('acquire'))]){
   let closed=0,opened=0;const cleanup=Error('cleanup');
   const w=makeWriter(create,key=>{if(key.id===newKey.id){if(mode==='stream-call')throw primary;return{[Symbol.asyncIterator](){throw primary;}};}return{[Symbol.asyncIterator](){opened++;return this;},next(){throw Error('UNEXPECTED_READ');},return(){closed++;throw cleanup;}};});
   const result=await caught(()=>w.setObject(root,newKey,value));facts.push({mode,type:typeof primary,preserved:result.thrown&&result.value===primary,opened,closed});
  }
  assert(facts.every(f=>f.preserved&&f.opened===1&&f.closed===1),'WRITER_ACQUISITION_CLEANUP_ORACLE');return{facts};
 }},
 {id:'falsey-primary-preserved-both-closes',oracle:'WRITER_FALSEY_PRIMARY_ORACLE',async run(create){
  const facts=[];for(const primary of [0,null,undefined,false,'',Object.freeze(Error('original'))])for(const failingSide of [0,1]){
   const closed=[],cleanup=Error('cleanup');
   const w=makeWriter(create,key=>{const side=key.id===oldKey.id?0:1;let sent=false;return{[Symbol.asyncIterator](){return this;},async next(){if(side===failingSide)throw primary;if(sent)return{done:true};sent=true;return{done:false,value:side?'b':'a'};},async return(){closed.push(side);if(side===0)throw cleanup;return{done:true};}};});
   const result=await caught(()=>w.setObject(root,newKey,value));facts.push({type:typeof primary,failingSide,preserved:result.thrown&&result.value===primary,bothClosed:closed.join(',')==='0,1'});
  }
  assert(facts.every(f=>f.preserved&&f.bothClosed),'WRITER_FALSEY_PRIMARY_ORACLE');return{facts};
 }},
 {id:'falsey-cleanup-preserved-without-primary',oracle:'WRITER_FALSEY_CLEANUP_ORACLE',async run(create){
  const facts=[];for(const cleanup of [0,null,undefined,false,'']){
   const closed=[];const w=makeWriter(create,key=>{const side=key.id===oldKey.id?0:1;let sent=false;return{[Symbol.asyncIterator](){return this;},async next(){if(sent)return{done:true};sent=true;return{done:false,value:side?'b':'a'};},return(){closed.push(side);if(side===0)throw cleanup;return Promise.resolve({done:true});}};});
   const result=await caught(()=>w.setObject(root,newKey,value));facts.push({type:typeof cleanup,preserved:result.thrown&&result.value===cleanup,bothClosed:closed.join(',')==='0,1'});
  }
  assert(facts.every(f=>f.preserved&&f.bothClosed),'WRITER_FALSEY_CLEANUP_ORACLE');return{facts};
 }},
 {id:'start-both-closes-before-await',oracle:'WRITER_ALL_CLOSES_STARTED_ORACLE',async run(create){
  const primary=Error('read'),closed=[];let resolveReturn,completed=false;const gate=new Promise(resolve=>resolveReturn=resolve);
  const w=makeWriter(create,key=>{const side=key.id===oldKey.id?0:1;return{[Symbol.asyncIterator](){return this;},async next(){throw primary;},return(){closed.push(side);return side?Promise.resolve({done:true}):gate;}};});
  const pending=caught(()=>w.setObject(root,newKey,value)).then(result=>{completed=true;return result;});
  await new Promise(resolve=>setImmediate(resolve));const before={bothStarted:closed.join(',')==='0,1',waits:!completed};resolveReturn({done:true});const result=await pending;
  assert(before.bothStarted&&before.waits&&result.thrown&&result.value===primary,'WRITER_ALL_CLOSES_STARTED_ORACLE');return before;
 }}
];
const started=performance.now();
for(const spec of specs)report.cases.push({id:spec.id,status:'PASS',...await spec.run(load(source))});
const helperStart=source.indexOf('async function closeOwned('),helperEnd=source.indexOf('async function observed(',helperStart);
assert(helperStart>=0&&helperEnd>helperStart,'WRITER_CLEANUP_HELPER_ANCHOR');
const serial="async function closeOwned(iterators,primary){const outcomes=[];for(const iterator of iterators){try{await iterator?.return?.();outcomes.push({ok:true});}catch(error){outcomes.push({ok:false,error});}}if(primary===undefined){const failure=outcomes.find(outcome=>!outcome.ok);if(failure)throw failure.error;}}\n";
function replaceOnce(text,before,after){assert.equal(text.split(before).length,2,'WRITER_CLEANUP_MUTATION_ANCHOR');return text.replace(before,after);}
const acquired="const owned=[];let a,b,x='',y='',i=0,j=0,da=false,db=false,result=0,primary;\n  try{a=reader.streamText(left,{signal})[Symbol.asyncIterator]();owned.push(a);b=reader.streamText(right,{signal})[Symbol.asyncIterator]();owned.push(b);while";
const outside="const a=reader.streamText(left,{signal})[Symbol.asyncIterator](),b=reader.streamText(right,{signal})[Symbol.asyncIterator]();let x='',y='',i=0,j=0,da=false,db=false,result=0,primary;\n  try{while";
const faults=[
 ['unowned-second-acquisition',0,replaceOnce(replaceOnce(source,acquired,outside),'closeOwned(owned,primary)','closeOwned([a,b],primary)')],
 ['unboxed-primary',1,replaceOnce(source,'primary={error};','primary=error;')],
 ['falsey-cleanup-lost',2,replaceOnce(source,'if(failure)throw failure.error;','if(failure?.error)throw failure.error;')],
 ['sequential-closes',3,source.slice(0,helperStart)+serial+source.slice(helperEnd)]
];
for(const [fault,index,changed]of faults){const spec=specs[index],outcome=await caught(()=>spec.run(load(changed)));assert(outcome.thrown&&outcome.value?.code==='ERR_ASSERTION'&&outcome.value.message.includes(spec.oracle),'WRITER_CLEANUP_INTENDED_FAULT');report.faults.push({fault,caseId:spec.id,oracle:spec.oracle,detected:true,mutantSourceSha256:sha(changed),actualFailure:{code:outcome.value.code,message:outcome.value.message}});}
load(source);
const emitted=[],pages=new Map();let next=1;
const reader=logical.createLogicalReader({hash,readNode:async ref=>pages.get(ref.id),streamTextBytes:descriptor=>byteCodec.streamExactBytes(descriptor,{createDigest:hash.createSha256,readPage:async ref=>pages.get(ref.id)})});
const writer=globalThis.closedLoopLogicalWriter.createLogicalWriter({hash,reader,emit:async event=>{const reference={id:(next++).toString(16).padStart(32,'0'),sha256:event.sha256,type:event.type,byteSize:event.bytes.length};pages.set(reference.id,event.bytes);emitted.push({reference,bytes:Buffer.from(event.bytes).toString('base64')});return reference;}});
const one=await writer.primitive(1),keyA=await writer.textFromChunks(['a']),keyB=await writer.textFromChunks(['b']),object=await writer.object([{key:keyA,value:one},{key:keyB,value:one}]);
const canonical=await reader.canonicalSha256(object);assert.equal(canonical,hash.sha256Value({a:1,b:1}),'HEALTHY_WRITER_CANONICAL_HASH');
report.cases.push({id:'healthy-exact-canonical-object',status:'PASS',pages:emitted.length,canonical,pageBytesSha256:sha(JSON.stringify(emitted))});
globalThis.closedLoopLogicalWriter=originalWriter;
report.inputSha256After=Object.fromEntries(names.map(name=>[name,sha(name==='test-logical-writer-cleanup.mjs'?fs.readFileSync(new URL(import.meta.url)):fs.readFileSync(name))]));
assert.deepEqual(report.inputSha256After,inputSha256,'WRITER_CLEANUP_SOURCES_UNCHANGED');
report.status='PASS';report.elapsedMs=performance.now()-started;report.maxRSSBytes=process.resourceUsage().maxRSS*1024;console.log(JSON.stringify(report,null,2));
