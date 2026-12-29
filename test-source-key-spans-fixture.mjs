// Actual captured classic parser + scratch capability, synthetic native events.
// No FileScratch, browser, lifecycle/lease or native throughput qualification.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const here=new URL('./',import.meta.url),sha=b=>createHash('sha256').update(b).digest('hex');
const paths=['hash.js','byte-page-codec-v2.js','logical-node-reader.js','logical-node-writer.js','json-source-preparation.js','source-scratch-store.js','project-store.js','test-source-scratch-events.mjs','test-source-key-spans.mjs','test-source-key-spans-fixture.mjs'];
const fingerprint=()=>Object.fromEntries(paths.map(p=>[p,sha(fs.readFileSync(new URL(p,here)))])),before=fingerprint();
const read=name=>fs.readFileSync(new URL(name,here),'utf8'),once=(s,a,b)=>{assert.equal(s.split(a).length,2,'EXACT_DERIVATION_ANCHOR');return s.replace(a,b);};
for(const n of ['hash.js','byte-page-codec-v2.js','logical-node-reader.js','logical-node-writer.js'])vm.runInThisContext(read(''+n),{filename:n});
const hash=closedLoopHash,bytes=closedLoopBytePagesV2,logical=closedLoopLogicalNodes,writerModule=closedLoopLogicalWriter;
const store=read('project-store.js'),start='const createPackageNumberAccumulator=(()=>{\n',end='\nreturn createJsonNumberAccumulator;\n})();';assert.equal(store.split(start).length,2);assert.equal(store.split(end).length,2);const numeric=store.slice(store.indexOf(start)+start.length,store.indexOf(end)),createPackageNumberAccumulator=vm.runInThisContext('(function(){'+numeric+'\nreturn createJsonNumberAccumulator;})()');
const source=read('json-source-preparation.js'),fault=process.argv.find(x=>x.startsWith('--fault='))?.slice(8)||null;
const controlAnchor='writer,reader,scratch,sourceText,signal});}catch(error){',controlReplacement='writer,reader,scratch,sourceText:null,signal});}catch(error){';
const baseline=once(source,controlAnchor,controlReplacement);
export const SPAN_FAULTS=Object.freeze([
 {id:'force-scratch-key-text',caseId:'utf8-utf16-escape-order-duplicates-and-overwritten-invalid-values',oracle:'VALID_KEYS_AVOID_SCRATCH_TEXT',before:controlAnchor,after:controlReplacement},
 {id:'omit-descriptor-upper-bound',caseId:'closed-descriptor-bounds-and-actual-token-validation',oracle:'DESCRIPTOR_REFUSAL_BEFORE_IO',before:'||end>size||',after:'||false||'},
 {id:'omit-closed-owner-check',caseId:'coordinates-address-only-local-blob-and-owner-lifetime',oracle:'CLOSED_SPAN_OWNER_REQUIRED',before:"if(!open)throw Object.assign(Error('Original key source owner is closed.')",after:"if(false)throw Object.assign(Error('Original key source owner is closed.')"},
 {id:'omit-second-comparator-return',caseId:'paired-comparator-falsey-primary-and-acquisition-cleanup',oracle:'ALL_ACQUIRED_RETURNS_STARTED',before:'finally{await closeOwned([a,b],primary,cleanupTimeoutMs);}'+'\n}\n\nasync function prepareJsonSource',after:'finally{await closeOwned([a],primary,cleanupTimeoutMs);}'+'\n}\n\nasync function prepareJsonSource'},
 {id:'omit-record-byte-sha',caseId:'persisted-address-integrity-and-coherent-rewrite-not-required',oracle:'UNCHANGED_SHA_ADDRESS_EDIT_REFUSED',target:'scratch',before:"if(kind==='records'&&bytes.length>16384||digest(bytes)!==row.sha256)",after:"if(kind==='records'&&bytes.length>16384)"}
]);
let executed=source,scratch=read('source-scratch-store.js');if(fault){const f=SPAN_FAULTS.find(f=>f.id===fault);assert(f,'Known span fault required');if(f.target==='scratch')scratch=once(scratch,f.before,f.after);else executed=once(executed,f.before,f.after);}
const versions={},executedSha256={};for(const[version,body]of [['baseline',baseline],['candidate',executed]]){const exposed=once(body,'return Object.freeze({createSourceCursor,createKeySourceText,prepareJsonSource,','return Object.freeze({compareSourceKeys,createSourceCursor,createKeySourceText,prepareJsonSource,');executedSha256[version]=sha(exposed);vm.runInThisContext(exposed,{filename:'actual-source-key-'+version});versions[version]=closedLoopJsonSourcePreparation.createSourcePreparation({createPackageNumberAccumulator});}
// Explicit test-only exposure of the actual run-scoped capability; no changed
// body of a scratch operation. The fixture owns and closes its seeded run.
const scratchSource=once(scratch,'return Object.freeze({withRun,cleanupAbandoned,status:','return Object.freeze({__capability:capability,withRun,cleanupAbandoned,status:');
vm.runInThisContext(scratchSource,{filename:'actual-scratch-test-exposure'});const scratchModule=closedLoopSourceScratch;
// The existing small event adapter lacks delete, required by actual sort-run
// disposal. Add only that request primitive; retain its snapshot/abort model.
const eventSource=once(read('test-source-scratch-events.mjs'),"add(row){const key=name==='rows'", "delete(key){return request('delete',name,key,()=>{assert.equal(mode,'readwrite');local.get(name).delete(encode(key));});},add(row){const key=name==='rows'");
const {database,cmp}=await import('data:text/javascript;base64,'+Buffer.from(eventSource).toString('base64'));
const runId='1'.repeat(32),stamp='2026-12-01T00:00:00.000Z';
function fixture(raw,source){const binding={byteSize:raw.length,sha256:source.sha256,sourceEncoding:source.sourceEncoding,parserIdentity:source.parser.identity,parserVersion:'1'},native=database([['control','allocator',{key:'allocator',schema:'closed-loop-source-preparation/1',tail:'0'.repeat(32)}],['runs',runId,{id:runId,schema:'closed-loop-source-preparation/1',status:'OPEN',binding,createdAt:stamp,updatedAt:stamp}]]),tracker=new Set(),controller=new AbortController(),state={open:true};
 const owner=scratchModule.createBrowserScratchOwner({indexedDB:{cmp,open(){throw Error('No native open in capability probe');}},keyRange:{only:value=>({only:value})},locks:{request(){throw Error('No Web Lock simulation claim');}},hash,databaseName:'clrt-qa-source-preparation-key-spans',ioTimeoutMs:30000});
 const actual=owner.__capability(native.db,runId,tracker,controller.signal,state),calls={};const scratch=Object.fromEntries(Object.entries(actual).map(([name,value])=>[name,typeof value==='function'?function(...args){calls[name]=(calls[name]||0)+1;return value(...args);}:value]));
 const reader=logical.createLogicalReader({hash,readNode:(ref,o)=>scratch.readPage(ref,o),streamTextBytes:(root,o)=>bytes.streamExactBytes(root,{...o,createDigest:hash.createSha256,readPage:ref=>scratch.readPage(ref,o)})}),writer=writerModule.createLogicalWriter({hash,reader,emit:scratch.emit});
 return {native,owner,tracker,state,controller,scratch,reader,writer,calls,close(){assert.equal(tracker.size,0);assert.equal(owner.status().pendingTransactions,0);state.open=false;native.rows.clear();}};
}
const sourceFor=(text,encoding='UTF-8',expected=JSON.parse(text))=>{const raw=Buffer.from(text,encoding==='UTF-8'?'utf8':'utf16le');return {raw,source:{byteSize:raw.length,sha256:sha(raw),sourceEncoding:encoding,parsedPayloadSha256:hash.sha256Value(expected),parser:{identity:encoding==='UTF-8'?'closed-loop-project-package-json-reader':'closed-loop-legacy-json-reader',version:'1'}}};};
async function execute(version,text,{expected,encoding='UTF-8',fault,readHook,sourceEdit,makeBlob}={}){const {raw,source}=sourceFor(text,encoding,expected);if(sourceEdit)sourceEdit(source);const f=fixture(raw,source);let nativeReads=0,readBytes=0,maxReadBytes=0;
 if(fault)fault(f,raw);
 const begin=performance.now();try{const result=await versions[version].verifyOriginalSourceBlob({...f,hash,blob:makeBlob?makeBlob(raw):new Blob([raw]),source,expectedJobId:'span-probe',signal:f.controller.signal,readWithDeadline:async(promise,label)=>{const value=readHook?await readHook(promise,label,nativeReads):await promise;nativeReads++;readBytes+=value.byteLength;maxReadBytes=Math.max(maxReadBytes,value.byteLength);return value;}});return {binding:result,elapsedMs:performance.now()-begin,sourceBytes:raw.length,transactions:f.native.stats.started,rowGets:f.native.stats.rowGets,calls:{...f.calls},blobReads:nativeReads,blobReadBytes:readBytes,maxBlobReadBytes:maxReadBytes,scratchStats:f.owner.status()};}
 finally{f.close();}
}

export {here,sha,read,once,fingerprint,before,versions,hash,logical,bytes,writerModule,fixture,sourceFor,execute,scratchSource,eventSource,numeric,source,baseline,executed,fault,executedSha256};
