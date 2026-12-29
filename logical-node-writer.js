// Isolated classic derivative; production adoption is separately gated.
(()=>{
'use strict';
const builder=(()=>{
// BEGIN EXACT DERIVED BODY: logical-writer/byte-stream-builder.mjs
// Pure unknown-length stream producer for the EXISTING byte-v2 representation.
// No publication, pin, transaction or source authority is established here.
const codec=globalThis.closedLoopBytePagesV2;
const fail=message=>{throw Object.assign(new Error(message),{code:'LOGICAL_WRITE_INVALID'});};
const cancelled=signal=>{if(signal?.aborted)throw Object.assign(new Error('Byte preparation cancelled.'),{code:'LOGICAL_WRITE_CANCELLED'});};
const natural=n=>{if(!Number.isSafeInteger(n)||n<0)fail('Invalid exact byte count.');return n;};
const typed=Object.getPrototypeOf(Uint8Array.prototype),tag=Object.getOwnPropertyDescriptor(typed,Symbol.toStringTag).get,length=Object.getOwnPropertyDescriptor(typed,'byteLength').get,offset=Object.getOwnPropertyDescriptor(typed,'byteOffset').get,buffer=Object.getOwnPropertyDescriptor(typed,'buffer').get,abLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get,set=typed.set;
function ownedByteWindow(value,max=65536){try{if(tag.call(value)!=='Uint8Array')fail('Native Uint8Array required.');const n=length.call(value),b=buffer.call(value),at=offset.call(value);abLength.call(b);if(n>max)fail('Input byte window exceeds retrieval bound.');const result=new Uint8Array(n);set.call(result,new Uint8Array(b,at,n));return result;}catch(error){if(error.code==='LOGICAL_WRITE_INVALID')throw error;fail('Nonshared native byte window required.');}}
function createByteStreamBuilder({hash,emit,signal}){
 if(typeof hash?.createSha256!=='function'||typeof emit!=='function')throw new TypeError('Digest and sink required.');
 const full=hash.createSha256(),pending=[];let buffer=new Uint8Array(65536),used=0,total=0,finished=false,busy=false;
 const stats={emittedPages:0,maxBufferedBytes:0,maxPendingPerLevel:0};
 async function page(bytes,byteLength,level){cancelled(signal);const digest=hash.createSha256();digest.update(bytes);const sha256=digest.digest(),type=level?'byte-directory':'byte-data',promise=Promise.resolve(emit({type,sha256,bytes}));promise.catch(()=>{});cancelled(signal);const ref=codec.capturePhysicalReference(await promise);cancelled(signal);if(ref.sha256!==sha256||ref.type!==type||ref.byteSize!==bytes.length)fail('Sink returned a different physical page.');stats.emittedPages++;return Object.freeze({page:ref,byteLength,level});}
 async function directory(children,level){if(level>8)fail('Byte directory level exceeds existing format.');const bytes=new Uint8Array(7+children.length*60),view=new DataView(bytes.buffer);bytes.set([67,76,66,50,level]);view.setUint16(5,children.length);let count=0;
  const hex=(at,text)=>{for(let i=0;i<text.length;i+=2)bytes[at+i/2]=parseInt(text.slice(i,i+2),16);};
  for(let i=0;i<children.length;i++){const child=children[i],at=7+60*i;count=natural(count+child.byteLength);view.setUint32(at,Math.floor(child.byteLength/0x100000000));view.setUint32(at+4,child.byteLength>>>0);hex(at+8,child.page.id);hex(at+24,child.page.sha256);view.setUint32(at+56,child.page.byteSize);}return page(bytes,count,level);
 }
 async function push(ref){const list=pending[ref.level]??=[];list.push(ref);stats.maxPendingPerLevel=Math.max(stats.maxPendingPerLevel,list.length);if(list.length===128){pending[ref.level]=[];await push(await directory(list,ref.level+1));}}
 async function append(value){if(finished||busy)fail('Stream must be open with one producer.');busy=true;try{cancelled(signal);const bytes=ownedByteWindow(value);total=natural(total+bytes.length);full.update(bytes);for(let at=0;at<bytes.length;){const take=Math.min(65536-used,bytes.length-at);buffer.set(bytes.subarray(at,at+take),used);used+=take;at+=take;stats.maxBufferedBytes=Math.max(stats.maxBufferedBytes,used);if(used===65536){const ready=buffer;buffer=new Uint8Array(65536);used=0;await push(await page(ready,65536,0));}}}catch(error){finished=true;buffer=null;throw error;}finally{busy=false;}}
 async function finish(){if(finished||busy)fail('Stream must be open with one producer.');finished=true;busy=true;try{cancelled(signal);if(used)await push(await page(buffer.slice(0,used),used,0));buffer=null;let root=null;
  for(let level=0;level<pending.length;level++){const list=pending[level];if(!list?.length)continue;if(list.length===1&&!pending.slice(level+1).some(rows=>rows?.length)){root=list[0];break;}pending[level]=[];await push(await directory(list,level+1));}
  cancelled(signal);return codec.captureByteRoot({format:codec.BYTE_PAGE_FORMAT,byteLength:total,sha256:full.digest(),root});
 }finally{busy=false;}}
 return Object.freeze({append,finish,stats:()=>Object.freeze({...stats})});
}
// END EXACT DERIVED BODY: logical-writer/byte-stream-builder.mjs
return Object.freeze({createByteStreamBuilder,ownedByteWindow});
})();
const writer=(()=>{
const {createByteStreamBuilder,ownedByteWindow}=builder;
// BEGIN EXACT DERIVED BODY: logical-writer/logical-node-writer.mjs
// Isolated pure page producer. emit is a backpressured staging sink, never an
// activation authority. Source/read roots must remain pinned by the caller.
const logical=globalThis.closedLoopLogicalNodes,byteCodec=globalThis.closedLoopBytePagesV2;
const {TYPES,captureReference}=logical,VALUE_TYPES=new Set(TYPES.slice(0,7));
const invalid=message=>{throw Object.assign(new Error(message),{code:'LOGICAL_WRITE_INVALID'});};
const cancel=signal=>{if(signal?.aborted)throw Object.assign(new Error('Logical preparation cancelled.'),{code:'LOGICAL_WRITE_CANCELLED'});};
const natural=n=>{if(!Number.isSafeInteger(n)||n<0||Object.is(n,-0))invalid('Invalid exact count.');return n;};
const same=(a,b)=>['id','sha256','type','byteSize'].every(key=>a[key]===b[key]);
function pair(input){if(!input||typeof input!=='object')invalid('Object pair required.');const fields=Object.getOwnPropertyDescriptors(input),keys=Reflect.ownKeys(fields);if(keys.length!==2||!keys.includes('key')||!keys.includes('value')||!Object.hasOwn(fields.key,'value')||!Object.hasOwn(fields.value,'value'))invalid('Closed own-data key/value pair required.');return {key:captureReference(fields.key.value),value:valueRef(fields.value.value)};}
function valueRef(input){const ref=captureReference(input);if(!VALUE_TYPES.has(ref.type))invalid('Logical value reference required.');return ref;}
async function closeOwned(iterators,primary){
 const pending=iterators.map(iterator=>{try{return Promise.resolve(iterator?.return?.()).then(()=>({ok:true}),error=>({ok:false,error}));}catch(error){return Promise.resolve({ok:false,error});}});
 const outcomes=await Promise.all(pending);if(primary===undefined){const failure=outcomes.find(outcome=>!outcome.ok);if(failure)throw failure.error;}
}
async function observed(promise,signal){const p=Promise.resolve(promise);p.catch(()=>{});cancel(signal);try{const result=await p;cancel(signal);return result;}catch(error){cancel(signal);throw error;}}
function makeBytes(type,length,write){const bytes=new Uint8Array(length),view=new DataView(bytes.buffer);bytes.set([67,76,78,49,TYPES.indexOf(type)]);let at=5;
 const writer={u8(n){view.setUint8(at,n);at++;},u16(n){view.setUint16(at,n,true);at+=2;},u64(n){view.setBigUint64(at,BigInt(natural(n)),true);at+=8;},number(n){view.setFloat64(at,n,true);at+=8;},hex(text){for(let i=0;i<text.length;i+=2)bytes[at++]=parseInt(text.slice(i,i+2),16);},ref(input){const r=captureReference(input);this.hex(r.id);this.hex(r.sha256);this.u8(TYPES.indexOf(r.type));view.setUint32(at,r.byteSize,true);at+=4;}};write(writer);if(at!==length||length>65536)invalid('Internal page encoding bound.');return bytes;}
function createLogicalWriter({reader,hash,emit}){
 if(!reader||typeof reader.readNode!=='function'||typeof reader.streamText!=='function'||typeof hash?.createSha256!=='function'||typeof emit!=='function')throw new TypeError('Reader, hash and bounded page sink required.');
 const stats={emittedPages:0,emittedBytes:0,maxEmittedBytes:0,maxPendingRefsPerLevel:0,maxDirectoryFrames:0,maxTextReadBytes:0};
 async function page(type,bytes,signal){cancel(signal);const d=hash.createSha256();d.update(bytes);const sha256=d.digest(),ref=captureReference(await observed(emit({type,sha256,bytes}),signal));if(ref.type!==type||ref.sha256!==sha256||ref.byteSize!==bytes.length)invalid('Sink returned another physical page.');stats.emittedPages++;stats.emittedBytes+=bytes.length;stats.maxEmittedBytes=Math.max(stats.maxEmittedBytes,bytes.length);return ref;}
 async function primitive(value,{signal}={}){
  if(value===null)return page('null',makeBytes('null',5,()=>{}),signal);
  if(typeof value==='boolean'){const type=value?'true':'false';return page(type,makeBytes(type,5,()=>{}),signal);}
  if(!Number.isSafeInteger(value)||Object.is(value,-0))invalid('Only canonical primitive numbers, booleans and null are admitted here.');return page('integer',makeBytes('integer',13,w=>w.number(value)),signal);
 }
 async function textFromChunks(chunks,{signal}={}){
  const builder=createByteStreamBuilder({hash,signal,emit:async event=>page(event.type,event.bytes,signal)}),encoder=new TextEncoder();let carry='',utf16Length=0;
  for await(const chunk of chunks){cancel(signal);if(typeof chunk!=='string'||chunk.length>16384)invalid('Decoded text chunks must be primitive strings of at most16384 units.');let text=carry+chunk;carry='';if(text.length){const last=text.charCodeAt(text.length-1);if(last>=0xd800&&last<=0xdbff){carry=text.slice(-1);text=text.slice(0,-1);}}
   for(let i=0;i<text.length;i++){const unit=text.charCodeAt(i);if(unit>=0xd800&&unit<=0xdbff){const low=text.charCodeAt(++i);if(!(low>=0xdc00&&low<=0xdfff))invalid('Unpaired UTF16 surrogate.');}else if(unit>=0xdc00&&unit<=0xdfff)invalid('Unpaired UTF16 surrogate.');}
   utf16Length=natural(utf16Length+text.length);if(text)await builder.append(encoder.encode(text));
  }
  if(carry)invalid('Final unpaired UTF16 surrogate.');const captured=await builder.finish(),length=54+(captured.root?54:0);
  return page('text',makeBytes('text',length,w=>{w.u64(utf16Length);w.u64(captured.byteLength);w.hex(captured.sha256);w.u8(captured.root?1:0);if(captured.root){w.u8(captured.root.level);w.ref(captured.root.page);}}),signal);
 }
 async function text(source,{signal}={}){
  const byteLength=natural(source?.byteLength);if(typeof source?.read!=='function')invalid('Exact UTF8 source required.');
  async function* decoded(){const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});for(let at=0;at<byteLength;){const count=Math.min(65536,byteLength-at),bytes=ownedByteWindow(await observed(source.read(at,count),signal));if(bytes.length!==count)invalid('Wrong text byte window.');stats.maxTextReadBytes=Math.max(stats.maxTextReadBytes,count);let chunk;try{chunk=decoder.decode(bytes,{stream:true});}catch{invalid('Malformed UTF8 text.');}for(let start=0;start<chunk.length;start+=16384)yield chunk.slice(start,start+16384);at+=count;}let tail;try{tail=decoder.decode();}catch{invalid('Malformed final UTF8 text.');}if(tail)yield tail;}
  return textFromChunks(decoded(),{signal});
 }
 async function directory(type,items,level,signal){
  if(!Number.isSafeInteger(level)||level<0||level>255)invalid('Directory level is outside the private format.');const max=level?128:type==='object-directory'?64:128;if(items.length>max||level&&items.length===0)invalid('Directory page fanout exceeded.');
  let count=level?items.reduce((n,item)=>natural(n+natural(item.itemCount)),0):items.length;
  const bytes=makeBytes(type,16+items.length*(level?61:type==='object-directory'?106:53),w=>{w.u8(level);w.u64(count);w.u16(items.length);for(const item of items)if(level){if(!item.itemCount||item.page.type!==type)invalid('Invalid directory edge.');w.u64(item.itemCount);w.ref(item.page);}else if(type==='object-directory'){if(item.key.type!=='text')invalid('Object key is not text.');w.ref(item.key);w.ref(valueRef(item.value));}else w.ref(valueRef(item));});
  return Object.freeze({page:await page(type,bytes,signal),itemCount:count,level});
 }
 async function aggregate(type,dir,signal){return page(type,makeBytes(type,66,w=>{w.u64(dir.itemCount);w.ref(dir.page);}),signal);}
 async function compare(left,right,signal){
  const owned=[];let a,b,x='',y='',i=0,j=0,da=false,db=false,result=0,primary;
  try{a=reader.streamText(left,{signal})[Symbol.asyncIterator]();owned.push(a);b=reader.streamText(right,{signal})[Symbol.asyncIterator]();owned.push(b);while(!da||!db){if(i===x.length&&!da){const n=await observed(a.next(),signal);da=n.done;x=n.value||'';i=0;}if(j===y.length&&!db){const n=await observed(b.next(),signal);db=n.done;y=n.value||'';j=0;}if(da||db){if(!result&&da!==db)result=da?-1:1;if(!da)i=x.length;if(!db)j=y.length;continue;}while(i<x.length&&j<y.length){const u=x.codePointAt(i),v=y.codePointAt(j);if(!result&&u!==v)result=u<v?-1:1;i+=u>65535?2:1;j+=v>65535?2:1;}}return result;}catch(error){primary={error};throw error;}finally{await closeOwned(owned,primary);}
 }
 async function fromRefs(type,iterable,{signal}={}){
  const dirType=type==='array'?'vector-directory':'object-directory',leafMax=type==='array'?128:64,pending=[],leaf=[];let previous=null;
  async function push(ref){const list=pending[ref.level]??=[];list.push(ref);stats.maxPendingRefsPerLevel=Math.max(stats.maxPendingRefsPerLevel,list.length);if(list.length===128){pending[ref.level]=[];await push(await directory(dirType,list,ref.level+1,signal));}}
  for await(const item of iterable){cancel(signal);if(type==='object'){const {key,value}=pair(item);if(key.type!=='text')invalid('Object key is not text.');if(previous&&await compare(previous,key,signal)>=0)invalid('Object keys must be unique and canonically ordered.');if(!previous)for await(const chunk of reader.streamText(key,{signal}))void chunk;previous=key;leaf.push({key,value});}else leaf.push(valueRef(item));
   if(leaf.length===leafMax){await push(await directory(dirType,leaf,0,signal));leaf.length=0;}}
  if(leaf.length||pending.length===0)await push(await directory(dirType,leaf,0,signal));
  let root;
  for(let level=0;level<pending.length;level++)if(pending[level]?.length){const list=pending[level];pending[level]=[];if(list.length===1&&!pending.slice(level+1).some(values=>values?.length)){root=list[0];break;}await push(await directory(dirType,list,level+1,signal));}
  if(!root)invalid('No complete directory root.');return aggregate(type,root,signal);
 }
 async function edit(reference,index,value,{insert=false,signal}={}){
  const ref=valueRef(reference),replacement=value&&typeof value==='object'&&Object.hasOwn(value,'key')?pair(value):valueRef(value);natural(index);
  const root=await observed(reader.readNode(ref,{signal}),signal);if(!['array','object'].includes(root.type)||index>root.itemCount||!insert&&index===root.itemCount)invalid('Logical edit range is unavailable.');const type=root.type==='array'?'vector-directory':'object-directory',ancestors=new Set();
  async function visit(current,expectedCount,expectedLevel,ordinal){
   if(ancestors.has(current.id))invalid('Directory cycle.');ancestors.add(current.id);stats.maxDirectoryFrames=Math.max(stats.maxDirectoryFrames,ancestors.size);
   try{const node=await observed(reader.readNode(current,{signal}),signal);if(node.type!==type||node.itemCount!==expectedCount||expectedLevel!==null&&node.level!==expectedLevel)invalid('Directory metadata differs from parent.');let items=[...node.items];
    if(!node.level){if(!insert){const old=items[ordinal];if(root.type==='array'?same(old,replacement):same(old.key,replacement.key)&&same(old.value,replacement.value))return [{page:current,itemCount:node.itemCount,level:node.level,unchanged:true}];items[ordinal]=replacement;}else items.splice(ordinal,0,replacement);}
    else{let at=0,which=0;for(;which<items.length-1;which++){if(ordinal<=at+items[which].itemCount-Number(!insert))break;at=natural(at+items[which].itemCount);}const prior=items[which],changed=await visit(prior.page,prior.itemCount,node.level-1,ordinal-at);if(changed.length===1&&changed[0].unchanged)return [{page:current,itemCount:node.itemCount,level:node.level,unchanged:true}];items.splice(which,1,...changed.map(({page,itemCount})=>({page,itemCount})));}
    const max=node.level?128:root.type==='array'?128:64;if(items.length<=max)return [await directory(type,items,node.level,signal)];const split=Math.ceil(items.length/2);return [await directory(type,items.slice(0,split),node.level,signal),await directory(type,items.slice(split),node.level,signal)];
   }finally{ancestors.delete(current.id);}
  }
  const changed=await visit(root.directory,root.itemCount,null,index);if(changed.length===1&&changed[0].unchanged)return ref;const dir=changed.length===1?changed[0]:await directory(type,changed,changed[0].level+1,signal);return aggregate(root.type,dir,signal);
 }
 async function setObject(reference,key,value,{signal,insert=true}={}){
  const root=valueRef(reference),wanted=captureReference(key),next=valueRef(value);if(root.type!=='object'||wanted.type!=='text')invalid('Object and text key required.');let index=0,found=null,compared=false;
  for await(const pair of reader.iterateObjectEntries(root,{signal})){const order=await compare(pair.key,wanted,signal);compared=true;if(order>=0){if(!order)found=pair;break;}index++;}
  if(!found&&!insert)invalid('Object field does not exist.');if(!compared)for await(const chunk of reader.streamText(wanted,{signal}))void chunk;return edit(root,index,{key:found?.key||wanted,value:next},{insert:!found,signal});
 }
 async function setPath(reference,steps,replacement,{signal}={}){
  let current=valueRef(reference),next=valueRef(replacement);cancel(signal);const stack=[],seen=new Set();
  for await(const step of steps){
   cancel(signal);if(!step||typeof step!=='object')invalid('Path step required.');const fields=Object.getOwnPropertyDescriptors(step),keys=Reflect.ownKeys(fields);if(keys.length!==2||!Object.hasOwn(fields.kind||{},'value'))invalid('Closed data path step required.');const kind=fields.kind.value,name=kind==='index'?'index':kind==='key'?'key':null;if(!name||!Object.hasOwn(fields[name]||{},'value')||!keys.includes(name))invalid('Unknown path step.');const selector=kind==='index'?natural(fields.index.value):captureReference(fields.key.value);
   if(seen.has(current.id))invalid('Logical cycle in path.');seen.add(current.id);const node=await observed(reader.readNode(current,{signal}),signal);let selected,index=0;
   if(kind==='index'){if(node.type!=='array'||selector>=node.itemCount)invalid('Array path is unavailable.');for await(const ref of reader.iterateArrayRefs(current,{start:selector,count:1,signal})){selected=ref;break;}stack.push({root:current,index:selector});}
   else{if(node.type!=='object'||selector.type!=='text')invalid('Object path is unavailable.');for await(const entry of reader.iterateObjectEntries(current,{signal})){const order=await compare(entry.key,selector,signal);if(!order){selected=entry.value;stack.push({root:current,index,key:entry.key});break;}if(order>0)break;index++;}}
   if(!selected)invalid('Path field is absent.');current=selected;
  }
  for(let index=stack.length-1;index>=0;index--){const frame=stack[index];next=await edit(frame.root,frame.index,frame.key?{key:frame.key,value:next}:next,{signal});}cancel(signal);return next;
 }
 async function arrayEdit(root,index,value,{signal}={},insert=false){root=valueRef(root);value=valueRef(value);if(root.type!=='array')invalid('Array required.');return edit(root,index,value,{signal,insert});}
 return Object.freeze({primitive,text,textFromChunks,array:(refs,options)=>fromRefs('array',refs,options),object:(pairs,options)=>fromRefs('object',pairs,options),replaceArray:(root,index,value,options)=>arrayEdit(root,index,value,options,false),insertArray:(root,index,value,options)=>arrayEdit(root,index,value,options,true),appendArray:async(root,value,{signal}={})=>{root=valueRef(root);value=valueRef(value);if(root.type!=='array')invalid('Array required.');const node=await observed(reader.readNode(root,{signal}),signal);return edit(root,node.itemCount,value,{signal,insert:true});},setObject,setPath,stats:()=>Object.freeze({...stats})});
}
// END EXACT DERIVED BODY: logical-writer/logical-node-writer.mjs
return Object.freeze({createLogicalWriter});
})();
globalThis.closedLoopLogicalWriter=Object.freeze({createLogicalWriter:writer.createLogicalWriter,ownedByteWindow:builder.ownedByteWindow});
})();
