(()=>{
'use strict';
// Isolated read-only canonical-subset prototype. No persistence or activation.
const MAX_NODE_BYTES=65536,MAX_EDGES=128,OUTPUT_UNITS=16384;
const TYPES=Object.freeze(['null','false','true','integer','text','array','object','vector-directory','object-directory','byte-data','byte-directory']);
const NODE_TYPES=new Set(TYPES.slice(0,9)),VALUE_TYPES=new Set(TYPES.slice(0,7));
const typed=Object.getPrototypeOf(Uint8Array.prototype),nativeTag=Object.getOwnPropertyDescriptor(typed,Symbol.toStringTag).get,nativeLength=Object.getOwnPropertyDescriptor(typed,'length').get,nativeBuffer=Object.getOwnPropertyDescriptor(typed,'buffer').get,nativeSet=typed.set,abLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const fail=message=>{throw Object.assign(new Error(message),{code:'LOGICAL_NODE_INVALID'});};
const cancelled=signal=>{if(signal?.aborted)throw Object.assign(new Error('Logical read cancelled.'),{code:'LOGICAL_NODE_CANCELLED'});};
function data(value,names){
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Expected a plain data descriptor.');
 const descriptors=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(descriptors);
 if(keys.length!==names.length||keys.some(key=>typeof key!=='string'||!names.includes(key)))fail('Unexpected descriptor fields.');
 const result={};for(const name of names){const d=descriptors[name];if(!d||!Object.hasOwn(d,'value'))fail('Accessor descriptor is forbidden.');result[name]=d.value;}return result;
}
const natural=value=>{if(!Number.isSafeInteger(value)||value<0||Object.is(value,-0))fail('Invalid nonnegative safe integer.');return value;};
const sum=(a,b)=>natural(a+b);
function captureReference(value){
 const ref=data(value,['id','sha256','type','byteSize']);
 if(typeof ref.id!=='string'||!/^[0-9a-f]{32}$/.test(ref.id)||ref.id==='0'.repeat(32)||typeof ref.sha256!=='string'||!/^[0-9a-f]{64}$/.test(ref.sha256)||!TYPES.includes(ref.type)||natural(ref.byteSize)<1||ref.byteSize>MAX_NODE_BYTES)fail('Invalid physical reference.');
 return Object.freeze(ref);
}
function bytesCopy(value,maxBytes=MAX_NODE_BYTES){
 let length,buffer;try{if(nativeTag.call(value)!=='Uint8Array')fail('Expected native Uint8Array.');length=nativeLength.call(value);buffer=nativeBuffer.call(value);abLength.call(buffer);}catch{fail('Expected nonshared native Uint8Array.');}
 if(length>maxBytes)fail('Byte window exceeds its bound.');const owned=new Uint8Array(length);try{nativeSet.call(owned,value);}catch{fail('Detached or invalid native byte view.');}return owned;
}
async function closeOwned(iterators,primary){
 const pending=iterators.map(iterator=>{try{return Promise.resolve(iterator?.return?.()).then(()=>({ok:true}),error=>({ok:false,error}));}catch(error){return Promise.resolve({ok:false,error});}});
 const outcomes=await Promise.all(pending);if(primary===undefined){const failure=outcomes.find(outcome=>!outcome.ok);if(failure)throw failure.error;}
}
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
function decode(owned,ref){
 const view=new DataView(owned.buffer),edges=[];let offset=0;
 function take(n){if(offset+n>owned.length)fail('Truncated node.');const result=owned.subarray(offset,offset+n);offset+=n;return result;}
 const u8=()=>take(1)[0],u16=()=>{take(2);return view.getUint16(offset-2,true);},u32=()=>{take(4);return view.getUint32(offset-4,true);};
 const u64=()=>{take(8);const value=view.getBigUint64(offset-8,true);if(value>BigInt(Number.MAX_SAFE_INTEGER))fail('Count exceeds exact integer representation.');return Number(value);};
 function child(){const id=hex(take(16)),sha256=hex(take(32)),type=TYPES[u8()],byteSize=u32(),value=captureReference({id,sha256,type,byteSize});edges.push(value);return value;}
 if(hex(take(4))!=='434c4e31')fail('Unknown node format.');const type=TYPES[u8()];if(!NODE_TYPES.has(type)||type!==ref.type)fail('Node type mismatch.');
 let node={type};
 if(type==='null')node.value=null;else if(type==='false')node.value=false;else if(type==='true')node.value=true;
 else if(type==='integer'){take(8);node.value=view.getFloat64(offset-8,true);if(!Number.isSafeInteger(node.value)||Object.is(node.value,-0))fail('Noncanonical number.');}
 else if(type==='text'){
  const utf16Length=u64(),byteLength=u64(),sha256=hex(take(32)),present=u8();let root=null;
  if(present===1){const level=u8(),page=child();if(page.type!==(level?'byte-directory':'byte-data')||byteLength===0||level===0&&page.byteSize!==byteLength)fail('Invalid byte root.');root=Object.freeze({page,byteLength,level});}
  else if(present!==0||byteLength!==0||utf16Length!==0)fail('Invalid empty byte root.');
  node={type,utf16Length,bytes:Object.freeze({format:'closed-loop-private-byte-pages/2',byteLength,sha256,root})};
 }else if(type==='array'||type==='object'){
  const itemCount=u64(),directory=child();if(directory.type!==(type==='array'?'vector-directory':'object-directory'))fail('Wrong logical directory type.');node={type,itemCount,directory};
 }else{
  const level=u8(),itemCount=u64(),count=u16(),max=type==='object-directory'&&level===0?64:128,items=[];
  if(count>max||level>0&&count===0||level===0&&itemCount!==count)fail('Invalid directory cardinality.');let total=0;
  for(let index=0;index<count;index++){
   if(level){const childCount=u64(),page=child();if(childCount===0||page.type!==type)fail('Invalid directory child.');total=sum(total,childCount);items.push(Object.freeze({itemCount:childCount,page}));}
   else if(type==='vector-directory'){const value=child();if(!VALUE_TYPES.has(value.type))fail('Nonvalue vector item.');items.push(value);}
   else{const key=child(),value=child();if(key.type!=='text'||!VALUE_TYPES.has(value.type))fail('Invalid object pair.');items.push(Object.freeze({key,value}));}
  }
  if(level>0&&total!==itemCount)fail('Directory count mismatch.');node={type,level,itemCount,items:Object.freeze(items)};
 }
 if(offset!==owned.length||edges.length>MAX_EDGES)fail('Trailing bytes or excess edges.');
 return Object.freeze({...node,reference:ref,edges:Object.freeze(edges)});
}
function createLogicalReader({readNode:readPhysical,streamTextBytes,hash,captureTextRoot=globalThis.closedLoopBytePagesV2?.captureByteRoot}){
 if(typeof readPhysical!=='function'||typeof streamTextBytes!=='function'||typeof hash?.createSha256!=='function'||typeof captureTextRoot!=='function')throw new TypeError('Read and digest adapters are required.');
 const createDigest=hash.createSha256;
 const counts={nodeReads:0,nodeBytes:0,textBytes:0,maxNodeBytes:0,maxTextChunkBytes:0,maxDecodedUnits:0,maxOutputUnits:0,maxDirectoryEdges:0,activeDirectoryFrames:0,maxDirectoryFrames:0,maxValueDepth:0};
 async function readNode(reference,{signal}={}){
  const ref=captureReference(reference);if(!NODE_TYPES.has(ref.type))fail('A logical node reference is required.');cancelled(signal);
  let raw;try{raw=await readPhysical(ref,{maxBytes:MAX_NODE_BYTES,signal});}catch(error){cancelled(signal);throw error;}cancelled(signal);const owned=bytesCopy(raw);
  if(owned.length!==ref.byteSize)fail('Physical byte size mismatch.');const digest=createDigest();digest.update(owned);if(digest.digest()!==ref.sha256)fail('Actual node hash mismatch.');
  counts.nodeReads++;counts.nodeBytes+=owned.length;counts.maxNodeBytes=Math.max(counts.maxNodeBytes,owned.length);
  const node=decode(owned,ref);if(node.type==='text'){try{captureTextRoot(node.bytes);}catch{fail('Embedded byte-v2 root is invalid.');}}counts.maxDirectoryEdges=Math.max(counts.maxDirectoryEdges,node.edges.length);return node;
 }
 async function* textFromNode(node,signal){
  if(node.type!=='text')fail('A text node is required.');cancelled(signal);
  const digest=createDigest(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});let length=0,units=0;
  const source=streamTextBytes(node.bytes,{maxChunkBytes:MAX_NODE_BYTES,signal}),iterator=source[Symbol.asyncIterator]?.()||source[Symbol.iterator]?.();if(!iterator)fail('Text adapter must return an iterable.');let primary;
  const decodeText=(bytes,options)=>{try{return decoder.decode(bytes,options);}catch{fail('Malformed UTF-8 text.');}};
  try{
   while(true){cancelled(signal);const item=await iterator.next();cancelled(signal);if(item.done)break;
    const bytes=bytesCopy(item.value);if(!bytes.length)fail('Empty text byte window.');length=sum(length,bytes.length);if(length>node.bytes.byteLength)fail('Text exceeded declared length.');digest.update(bytes);counts.textBytes+=bytes.length;counts.maxTextChunkBytes=Math.max(counts.maxTextChunkBytes,bytes.length);
    const text=decodeText(bytes,{stream:true});units=sum(units,text.length);counts.maxDecodedUnits=Math.max(counts.maxDecodedUnits,text.length);if(text)yield text;
   }
   cancelled(signal);const tail=decodeText();units=sum(units,tail.length);if(tail)yield tail;
  }catch(error){try{cancelled(signal);}catch(abort){primary={error:abort};throw abort;}primary={error};throw error;}
  finally{await closeOwned([iterator],primary);}
  cancelled(signal);
  if(length!==node.bytes.byteLength||units!==node.utf16Length||digest.digest()!==node.bytes.sha256)fail('Text identity mismatch.');
 }
 async function* streamText(reference,{signal}={}){const node=await readNode(reference,{signal});yield* textFromNode(node,signal);}
 async function compareText(left,right,signal){
  const a=streamText(left,{signal})[Symbol.asyncIterator](),b=streamText(right,{signal})[Symbol.asyncIterator]();let x='',y='',i=0,j=0,doneA=false,doneB=false,result=0,primary;
  try{
   while(!doneA||!doneB){
    if(i===x.length&&!doneA){const n=await a.next();cancelled(signal);doneA=n.done;x=n.value||'';i=0;}
    if(j===y.length&&!doneB){const n=await b.next();cancelled(signal);doneB=n.done;y=n.value||'';j=0;}
    if(doneA||doneB){if(!result&&doneA!==doneB)result=doneA?-1:1;if(!doneA)i=x.length;if(!doneB)j=y.length;continue;}
    while(i<x.length&&j<y.length){const u=x.codePointAt(i),v=y.codePointAt(j);if(!result&&u!==v)result=u<v?-1:1;i+=u>65535?2:1;j+=v>65535?2:1;}
   }
   return result;
  }catch(error){primary={error};throw error;}finally{await closeOwned([a,b],primary);}
 }
 async function* directory(reference,type,expectedCount,expectedLevel,start,end,signal,ancestors=new Set()){
  cancelled(signal);const ref=captureReference(reference);if(ancestors.has(ref.id))fail('Directory cycle.');ancestors.add(ref.id);
  counts.activeDirectoryFrames++;counts.maxDirectoryFrames=Math.max(counts.maxDirectoryFrames,counts.activeDirectoryFrames);
  try{
   const node=await readNode(ref,{signal});if(node.type!==type||node.itemCount!==expectedCount||expectedLevel!==null&&node.level!==expectedLevel)fail('Directory edge metadata mismatch.');
   if(node.level===0){for(let i=start;i<Math.min(end,node.items.length);i++){cancelled(signal);yield node.items[i];}}
   else{let at=0;for(const item of node.items){const next=sum(at,item.itemCount);if(start<next&&end>at)yield* directory(item.page,type,item.itemCount,node.level-1,Math.max(0,start-at),Math.min(item.itemCount,end-at),signal,ancestors);at=next;}}
  }finally{counts.activeDirectoryFrames--;ancestors.delete(ref.id);}
 }
 async function* arrayFromNode(node,{start=0,count=node.itemCount,signal}={}){
  if(node.type!=='array')fail('Array required.');natural(start);natural(count);if(start>node.itemCount)fail('Array start out of range.');const end=sum(start,Math.min(count,node.itemCount-start));
  yield* directory(node.directory,'vector-directory',node.itemCount,null,start,end,signal);
 }
 async function* iterateArrayRefs(reference,options={}){const node=await readNode(reference,options);yield* arrayFromNode(node,options);}
 async function* objectFromNode(node,signal){
  if(node.type!=='object')fail('Object required.');let previous=null;
  for await(const item of directory(node.directory,'object-directory',node.itemCount,null,0,node.itemCount,signal)){
   if(previous&&await compareText(previous,item.key,signal)>=0)fail('Object keys are duplicate or out of canonical order.');
   // The first key must also authenticate before the iterator returns it.
   if(!previous)for await(const ignored of streamText(item.key,{signal}))void ignored;
   previous=item.key;yield item;
  }
 }
 async function* iterateObjectEntries(reference,{signal}={}){const node=await readNode(reference,{signal});yield* objectFromNode(node,signal);}
 async function* quoted(node,signal){
  yield '"';for await(const text of textFromNode(node,signal)){
   for(let start=0;start<text.length;){let end=Math.min(start+2048,text.length);if(end<text.length&&text.charCodeAt(end-1)>=0xd800&&text.charCodeAt(end-1)<=0xdbff)end--;
    yield JSON.stringify(text.slice(start,end)).slice(1,-1);start=end;
   }
  }yield '"';
 }
 async function* canonicalChunks(reference,{signal}={}){
  const stack=[{kind:'value',ref:captureReference(reference)}],ancestors=new Set();let pending='',primary;
  const emit=function*(part){for(let at=0;at<part.length;){let take=Math.min(OUTPUT_UNITS-pending.length,part.length-at);if(take&&at+take<part.length&&part.charCodeAt(at+take-1)>=0xd800&&part.charCodeAt(at+take-1)<=0xdbff)take--;
   if(!take){counts.maxOutputUnits=Math.max(counts.maxOutputUnits,pending.length);yield pending;pending='';continue;}
   pending+=part.slice(at,at+take);at+=take;if(pending.length===OUTPUT_UNITS){counts.maxOutputUnits=Math.max(counts.maxOutputUnits,pending.length);yield pending;pending='';}
  }};
  try{
   while(stack.length){cancelled(signal);counts.maxValueDepth=Math.max(counts.maxValueDepth,ancestors.size);const frame=stack.at(-1);
    if(frame.kind==='literal'){stack.pop();yield* emit(frame.text);continue;}
    if(frame.kind==='text'){const item=await frame.iterator.next();cancelled(signal);if(item.done){stack.pop();ancestors.delete(frame.id);}else yield* emit(item.value);continue;}
    if(frame.kind==='array'||frame.kind==='object'){
     const item=await frame.iterator.next();cancelled(signal);if(item.done){stack.pop();ancestors.delete(frame.id);yield* emit(frame.kind==='array'?']':'}');continue;}
     if(frame.index++)yield* emit(',');if(frame.kind==='array')stack.push({kind:'value',ref:item.value});
     else{stack.push({kind:'value',ref:item.value.value},{kind:'literal',text:':'},{kind:'value',ref:item.value.key});}continue;
    }
    stack.pop();if(ancestors.has(frame.ref.id))fail('Logical cycle.');const node=await readNode(frame.ref,{signal});
    if(['null','false','true','integer'].includes(node.type)){yield* emit(node.value===null?'null':String(node.value));continue;}
    if(!VALUE_TYPES.has(node.type))fail('Not a logical value.');ancestors.add(frame.ref.id);
    if(node.type==='text')stack.push({kind:'text',id:frame.ref.id,iterator:quoted(node,signal)[Symbol.asyncIterator]()});
    else{yield* emit(node.type==='array'?'[':'{');stack.push({kind:node.type,id:frame.ref.id,index:0,iterator:(node.type==='array'?arrayFromNode(node,{signal}):objectFromNode(node,signal))[Symbol.asyncIterator]()});}
   }
   if(pending){counts.maxOutputUnits=Math.max(counts.maxOutputUnits,pending.length);yield pending;}
  }catch(error){primary={error};throw error;}finally{await closeOwned(stack.reverse().map(frame=>frame.iterator),primary);}
 }
 async function canonicalSha256(reference,options={}){const digest=createDigest();for await(const chunk of canonicalChunks(reference,options))digest.updateText(chunk);return digest.digest();}
 return Object.freeze({readNode,streamText,iterateArrayRefs,iterateObjectEntries,canonicalChunks,canonicalSha256,stats:()=>Object.freeze({...counts})});
}

globalThis.closedLoopLogicalNodes=Object.freeze({MAX_NODE_BYTES,MAX_EDGES,OUTPUT_UNITS,TYPES,captureReference,createLogicalReader});
})();
