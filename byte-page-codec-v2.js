(()=>{
'use strict';
// Isolated v2 candidate: physical addresses are separate from content digests.
// Pure, private byte representation. No database/root publication, migration,
// canonical hash or wire-format change. Store readers own adapter I/O.
// Hash factory: the existing closedLoopHash.createSha256 (update/digest).
const BYTE_PAGE_FORMAT='closed-loop-private-byte-pages/2';
const DATA_PAGE_BYTES=65536;
const DIRECTORY_FANOUT=128;
const MAX_DIRECTORY_LEVEL=8; // Hostile-tree bound; exceeds safe-length needs.
const HEADER_BYTES=7, ENTRY_BYTES=60, MAGIC=[67,76,66,50];
const DIRECTORY_PAGE_BYTES=HEADER_BYTES+DIRECTORY_FANOUT*ENTRY_BYTES;
const HEX=/^[0-9a-f]{64}$/;
const NativeBytes=Uint8Array,typedArrayPrototype=Object.getPrototypeOf(NativeBytes.prototype);
const nativeByteLength=Object.getOwnPropertyDescriptor(typedArrayPrototype,'byteLength').get;
const nativeByteOffset=Object.getOwnPropertyDescriptor(typedArrayPrototype,'byteOffset').get;
const nativeBuffer=Object.getOwnPropertyDescriptor(typedArrayPrototype,'buffer').get;
const nativeTag=Object.getOwnPropertyDescriptor(typedArrayPrototype,Symbol.toStringTag).get;
const nativeArrayBufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const nativeSet=NativeBytes.prototype.set;

function invalid(message){return Object.assign(new Error(message),{code:'BYTE_PAGE_INVALID'});}
function cancelled(signal){if(signal?.aborted)throw Object.assign(new Error('Byte-page operation cancelled.'),{code:'BYTE_PAGE_ABORTED',cause:signal.reason});}
function integer(value,label){if(!Number.isSafeInteger(value)||value<0)throw invalid('Invalid '+label);return value;}
function digest(createDigest,bytes){const hash=createDigest();hash.update(bytes);const result=hash.digest();if(!HEX.test(result))throw invalid('Invalid SHA-256 implementation result');return result;}
function capacity(level){return Math.min(Number.MAX_SAFE_INTEGER,DATA_PAGE_BYTES*DIRECTORY_FANOUT**level);}
function capturedFields(value,keys,label){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getOwnPropertyNames(value).length!==keys.length||Object.getOwnPropertySymbols(value).length)throw invalid('Invalid '+label);
 const snapshot=Object.create(null);
 for(const key of keys){const field=Object.getOwnPropertyDescriptor(value,key);if(!field||!field.enumerable||!Object.hasOwn(field,'value'))throw invalid('Invalid '+label+' field');snapshot[key]=field.value;}
 return snapshot;
}
function physicalReference(value){
 value=capturedFields(value,['id','sha256','type','byteSize'],'physical page reference');
 if(typeof value.id!=='string'||!(/^[0-9a-f]{32}$/).test(value.id)||value.id==='0'.repeat(32)||typeof value.sha256!=='string'||!HEX.test(value.sha256)||!['byte-data','byte-directory'].includes(value.type))throw invalid('Invalid physical page identity');
 integer(value.byteSize,'physical page size');
 if(!value.byteSize||value.byteSize>(value.type==='byte-data'?DATA_PAGE_BYTES:DIRECTORY_PAGE_BYTES)||value.type==='byte-directory'&&(value.byteSize<HEADER_BYTES+ENTRY_BYTES||(value.byteSize-HEADER_BYTES)%ENTRY_BYTES!==0))throw invalid('Invalid physical page bounds');
 return Object.freeze({id:value.id,sha256:value.sha256,type:value.type,byteSize:value.byteSize});
}
function reference(value){
 value=capturedFields(value,['page','byteLength','level'],'page reference');
 const page=physicalReference(value.page);
 integer(value.byteLength,'page length');integer(value.level,'page level');
 if(!value.byteLength||value.level>MAX_DIRECTORY_LEVEL||value.byteLength>capacity(value.level)||page.type!==(value.level?'byte-directory':'byte-data')||!value.level&&page.byteSize!==value.byteLength)throw invalid('Invalid page bounds');
 return Object.freeze({page,byteLength:value.byteLength,level:value.level});
}
function descriptor(value){
 value=capturedFields(value,['format','byteLength','sha256','root'],'byte root');
 if(value.format!==BYTE_PAGE_FORMAT||typeof value.sha256!=='string'||!HEX.test(value.sha256))throw invalid('Invalid byte root format/digest');
 integer(value.byteLength,'byte length');
 const root=value.root===null?null:reference(value.root);
 if((value.byteLength===0)!==(root===null)||root&&root.byteLength!==value.byteLength)throw invalid('Root length mismatch');
 return Object.freeze({format:BYTE_PAGE_FORMAT,byteLength:value.byteLength,sha256:value.sha256,root});
}
function setLength(view,offset,value){view.setUint32(offset,Math.floor(value/0x100000000));view.setUint32(offset+4,value>>>0);}
function getLength(view,offset){return integer(view.getUint32(offset)*0x100000000+view.getUint32(offset+4),'child length');}
function hexInto(bytes,offset,hex){for(let index=0;index<hex.length/2;index++)bytes[offset+index]=parseInt(hex.slice(index*2,index*2+2),16);}
function hexFrom(bytes,offset,length=32){let text='';for(let index=0;index<length;index++)text+=bytes[offset+index].toString(16).padStart(2,'0');return text;}
function directory(children,level){
 const bytes=new Uint8Array(HEADER_BYTES+children.length*ENTRY_BYTES),view=new DataView(bytes.buffer);
 bytes.set(MAGIC);bytes[4]=level;view.setUint16(5,children.length);
 let total=0;
 for(let index=0;index<children.length;index++){
  const child=children[index];total=integer(total+child.byteLength,'directory length');
  const at=HEADER_BYTES+index*ENTRY_BYTES;setLength(view,at,child.byteLength);hexInto(bytes,at+8,child.page.id);hexInto(bytes,at+24,child.page.sha256);view.setUint32(at+56,child.page.byteSize);
 }
 return {bytes,byteLength:total};
}
function parseDirectory(bytes,parent){
 if(bytes.byteLength<HEADER_BYTES||bytes.byteLength>DIRECTORY_PAGE_BYTES||MAGIC.some((value,index)=>bytes[index]!==value)||bytes[4]!==parent.level)throw invalid('Invalid directory header');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),count=view.getUint16(5);
 if(!count||count>DIRECTORY_FANOUT||bytes.byteLength!==HEADER_BYTES+count*ENTRY_BYTES)throw invalid('Invalid directory size');
 const children=[];let total=0;
 for(let index=0;index<count;index++){
  const at=HEADER_BYTES+index*ENTRY_BYTES,level=parent.level-1;
  const child=reference({page:{id:hexFrom(bytes,at+8,16),sha256:hexFrom(bytes,at+24),type:level?'byte-directory':'byte-data',byteSize:view.getUint32(at+56)},byteLength:getLength(view,at),level});
  // Every subtree but the final one is full in this fixed-stride format.
  if(index<count-1&&child.byteLength!==capacity(child.level))throw invalid('Nonfinal child is not full');
  total=integer(total+child.byteLength,'directory total');children.push(child);
 }
 if(total!==parent.byteLength)throw invalid('Directory length mismatch');
 return children;
}
function ownedBytes(value,maxLength){
 // Native accessors ignore forged own length/buffer fields and reject Proxies.
 // Reject SharedArrayBuffer: concurrent external mutation cannot be snapshotted
 // by an ordinary copy with the immutable-source guarantee used by this API.
 try{
  if(nativeTag.call(value)!=='Uint8Array')throw invalid('Reader must return Uint8Array bytes');
  const length=nativeByteLength.call(value),offset=nativeByteOffset.call(value),buffer=nativeBuffer.call(value);
  nativeArrayBufferLength.call(buffer);
  if(length>maxLength)throw invalid('Reader must return a bounded Uint8Array');
  const copy=new NativeBytes(length);nativeSet.call(copy,new NativeBytes(buffer,offset,length));return copy;
 }catch(error){if(error?.code==='BYTE_PAGE_INVALID')throw error;throw invalid('Reader must return bounded, nonshared native bytes');}
}
async function waitFor(promise,signal){
 // Source/sink calls are evaluated before entering this helper. Observe their
 // result before an already-aborted signal can throw, including a callback
 // that aborts synchronously and returns a rejected promise in the same turn.
 const observed=Promise.resolve(promise);observed.catch(()=>{});
 cancelled(signal);
 if(!signal)return await observed;
 let onAbort;
 try{return await Promise.race([observed,new Promise((resolve,reject)=>{
  onAbort=()=>reject(Object.assign(new Error('Byte-page operation cancelled.'),{code:'BYTE_PAGE_ABORTED',cause:signal.reason}));
  signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();
 })]);}finally{signal.removeEventListener('abort',onAbort);}
}

/** Prepare exact bytes with backpressure. source={byteLength,read(offset,count)}.
 * emit({type,sha256,bytes}) receives each bounded page and returns its exact
 * allocated physical reference. The caller owns staging,
 * I/O deadlines and disposal after failure. The returned root is NOT authority
 * or an activation receipt. No root is returned after an incomplete/cancelled
 * read or sink. Caller must pin/snapshot its source against concurrent changes.
 * No digest-keyed Map or complete directory is retained here. At most127 child
 * references per level, one <=64KiB data buffer, one <=7687B directory buffer per level,
 * and a constant-size full SHA state are retained (adapter/sink memory excluded).
 */
async function encodeBytePages(source,{createDigest,emit,signal}={}){
 const byteLength=integer(source?.byteLength,'source length');
 if(typeof source?.read!=='function'||typeof createDigest!=='function'||typeof emit!=='function')throw new TypeError('Byte source, digest factory and page sink are required.');
 cancelled(signal);
 const full=createDigest(),pending=[];
 async function emitPage(bytes,length,level){
  cancelled(signal);const sha256=digest(createDigest,bytes),type=level?'byte-directory':'byte-data',byteSize=bytes.byteLength;
  const page=physicalReference(await waitFor(emit({type,sha256,bytes}),signal));cancelled(signal);
  if(page.sha256!==sha256||page.type!==type||page.byteSize!==byteSize)throw invalid('Sink returned a different page identity');
  return reference({page,byteLength:length,level});
 }
 async function push(ref){
  const level=ref.level,list=pending[level]??=[];list.push(ref);
  if(list.length===DIRECTORY_FANOUT){
   if(level>=MAX_DIRECTORY_LEVEL)throw invalid('Directory depth exceeded');
   pending[level]=[];const page=directory(list,level+1);
   await push(await emitPage(page.bytes,page.byteLength,level+1));
  }
 }
 for(let offset=0;offset<byteLength;){
  cancelled(signal);const count=Math.min(DATA_PAGE_BYTES,byteLength-offset);
  const bytes=ownedBytes(await waitFor(source.read(offset,count),signal),count);cancelled(signal);
  if(bytes.byteLength!==count)throw invalid('Source read length mismatch');
  full.update(bytes);await push(await emitPage(bytes,count,0));offset+=count;
 }
 let root=null;
 // Bottom-up carry leaves only one root. Bounds are independent of page count.
 for(let level=0;level<pending.length;level++){
  const list=pending[level];if(!list?.length)continue;
  const higher=pending.slice(level+1).some(entries=>entries?.length);
  if(list.length===1&&!higher){root=list[0];break;}
  if(level>=MAX_DIRECTORY_LEVEL)throw invalid('Directory depth exceeded');
  pending[level]=[];const page=directory(list,level+1);
  await push(await emitPage(page.bytes,page.byteLength,level+1));
 }
 cancelled(signal);
 return descriptor({format:BYTE_PAGE_FORMAT,byteLength,sha256:full.digest(),root});
}

/** Range streaming verifies every visited directory and data page against its
 * actual bytes. It does not claim full-body SHA verification for a partial read.
 * readPage receives the exact {id,sha256,type,byteSize}; adapters must bound their own allocation
 * and I/O. Returned chunks never alias the adapter's page data.
 */
async function* streamByteRange(value,{offset=0,length,createDigest,readPage,signal}={}){
 const root=descriptor(value);integer(offset,'range offset');length??=root.byteLength-offset;integer(length,'range length');
 if(offset>root.byteLength||length>root.byteLength-offset)throw invalid('Range exceeds body');
 if(typeof createDigest!=='function'||typeof readPage!=='function')throw new TypeError('Digest factory and page reader are required.');
 cancelled(signal);if(!length)return;
 const end=offset+length,stack=[{ref:root.root,start:0}];
 while(stack.length){
  cancelled(signal);const {ref,start}=stack.pop(),maxBytes=ref.level?DIRECTORY_PAGE_BYTES:DATA_PAGE_BYTES;
  const bytes=ownedBytes(await waitFor(readPage(ref.page),signal),maxBytes);cancelled(signal);
  if(bytes.byteLength!==ref.page.byteSize||digest(createDigest,bytes)!==ref.page.sha256)throw invalid('Page byte size or digest mismatch');
  if(!ref.level){
   if(bytes.byteLength!==ref.byteLength)throw invalid('Data page length mismatch');
   yield bytes.subarray(Math.max(0,offset-start),Math.min(bytes.length,end-start));
  }else{
   const children=parseDirectory(bytes,ref);let childEnd=start+ref.byteLength;
   for(let index=children.length-1;index>=0;index--){
    const child=children[index],childStart=childEnd-child.byteLength;
    if(childStart<end&&childEnd>offset)stack.push({ref:child,start:childStart});
    childEnd=childStart;
   }
  }
 }
 cancelled(signal);
}

/** A complete iteration additionally checks the unchanged flat original SHA.
 * Bytes yielded before the final digest check are tentative; import/activation
 * must not publish them before iteration completes successfully. An early break
 * is only a partial read and supplies no verification receipt.
 */
async function* streamExactBytes(value,options={}){
 const root=descriptor(value),full=options.createDigest?.();
 if(!full)throw new TypeError('Digest factory is required.');
 let length=0;
 for await(const bytes of streamByteRange(root,{...options,offset:0,length:root.byteLength})){
  full.update(bytes);length+=bytes.byteLength;yield bytes;
 }
 if(length!==root.byteLength||full.digest()!==root.sha256)throw invalid('Original byte digest mismatch');
}
// Synchronous bounded admission inspector. The publisher hashes and compares
// these exact bytes independently. This only describes their actual edges;
// it neither pins children nor proves their transitive logical lengths.
function inspectBytePage(type,input){
 if(!['byte-data','byte-directory'].includes(type))throw invalid('Invalid physical page type');
 const bytes=ownedBytes(input,type==='byte-data'?DATA_PAGE_BYTES:DIRECTORY_PAGE_BYTES);
 if(type==='byte-data'){
  if(!bytes.byteLength)throw invalid('Empty data page');
  return Object.freeze({level:0,byteLength:bytes.byteLength,children:Object.freeze([])});
 }
 if(bytes.byteLength<HEADER_BYTES+ENTRY_BYTES||bytes.byteLength>DIRECTORY_PAGE_BYTES||(bytes.byteLength-HEADER_BYTES)%ENTRY_BYTES!==0)throw invalid('Invalid directory size');
 const level=bytes[4],view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let byteLength=0;
 if(!level||level>MAX_DIRECTORY_LEVEL)throw invalid('Invalid directory level');
 for(let at=HEADER_BYTES;at<bytes.byteLength;at+=ENTRY_BYTES)byteLength=integer(byteLength+getLength(view,at),'directory length');
 const children=parseDirectory(bytes,{level,byteLength});
 return Object.freeze({level,byteLength,children:Object.freeze(children.map(child=>child.page))});
}
globalThis.closedLoopBytePagesV2=Object.freeze({BYTE_PAGE_FORMAT,DATA_PAGE_BYTES,DIRECTORY_FANOUT,MAX_DIRECTORY_LEVEL,DIRECTORY_PAGE_BYTES,captureByteRoot:descriptor,capturePhysicalReference:physicalReference,inspectBytePage,encodeBytePages,streamByteRange,streamExactBytes});
})();
