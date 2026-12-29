// Node-only synthetic fixture builder; NOT a bounded production encoder/writer.
// value/valueAsync intentionally materialize independent small test graphs/keys.
// Default textBytes uses a synthetic byte adapter; use textDescriptor/valueAsync
// with the real v2 encoder for valid physical-byte closure fixtures.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import './byte-page-codec-v2.js';
import './logical-node-reader.js';
const {createLogicalReader,TYPES}=globalThis.closedLoopLogicalNodes;
const sha=x=>createHash('sha256').update(x).digest('hex'),encoder=new TextEncoder();
export function createLogicalFixture(hash,{nodeRead,byteRead,allocateId}={}){
 const pages=new Map(),byteSources=new Map();let serial=0n,closed=0,reads=0;
 const id=allocateId||(()=> (++serial).toString(16).padStart(32,'0'));
 const u8=n=>Buffer.from([n]),u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;},u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;};
 function refBytes(ref){const b=Buffer.alloc(53);Buffer.from(ref.id,'hex').copy(b);Buffer.from(ref.sha256,'hex').copy(b,16);b[48]=TYPES.indexOf(ref.type);b.writeUInt32LE(ref.byteSize,49);return b;}
 function put(type,payload=[]){const bytes=Buffer.concat([Buffer.from('CLN1'),u8(TYPES.indexOf(type)),...payload]),ref={id:id(),sha256:sha(bytes),type,byteSize:bytes.length};pages.set(ref.id,bytes);return ref;}
 function number(value){const b=Buffer.alloc(8);b.writeDoubleLE(value);return put('integer',[b]);}
 function textBytes(bytes,utf16Length,chunk=65536,overrides={}){
  let root=null;if(bytes.length){const page={id:id(),sha256:sha(bytes),type:bytes.length>65536?'byte-directory':'byte-data',byteSize:bytes.length>65536?67:bytes.length};root={page,byteLength:bytes.length,level:bytes.length>65536?1:0};byteSources.set(page.id,{bytes,chunk});}
  const ref=put('text',[u64(utf16Length),u64(bytes.length),Buffer.from(overrides.sha256||sha(bytes),'hex'),u8(root?1:0),...(root?[u8(root.level),refBytes(root.page)]:[])]);return {ref,root};
 }
 function textDescriptor(descriptor,utf16Length){return put('text',[u64(utf16Length),u64(descriptor.byteLength),Buffer.from(descriptor.sha256,'hex'),u8(descriptor.root?1:0),...(descriptor.root?[u8(descriptor.root.level),refBytes(descriptor.root.page)]:[])]);}
 function text(value,chunk=65536){return textBytes(encoder.encode(value),value.length,chunk).ref;}
 function dir(type,items,level=0,childCounts=null){return put(type,[u8(level),u64(childCounts?childCounts.reduce((a,b)=>a+b,0):items.length),u16(items.length),...items.flatMap((item,i)=>level?[u64(childCounts[i]),refBytes(item)]:type==='vector-directory'?[refBytes(item)]:[refBytes(item.key),refBytes(item.value)])]);}
 function aggregate(type,items,fanout=type==='vector-directory'?128:64){let layer=[];for(let i=0;i<items.length||i===0;i+=fanout){const part=items.slice(i,i+fanout);layer.push({ref:dir(type,part),count:part.length});}let level=0;while(layer.length>1){level++;const next=[];for(let i=0;i<layer.length;i+=128){const part=layer.slice(i,i+128);next.push({ref:dir(type,part.map(x=>x.ref),level,part.map(x=>x.count)),count:part.reduce((n,x)=>n+x.count,0)});}layer=next;}return layer[0];}
 function arrayRefs(refs,fanout){const d=aggregate('vector-directory',refs,fanout);return put('array',[u64(refs.length),refBytes(d.ref)]);}
 function objectPairs(pairs,fanout){const d=aggregate('object-directory',pairs,fanout);return put('object',[u64(pairs.length),refBytes(d.ref)]);}
 function value(input){if(input===null)return put('null');if(typeof input==='boolean')return put(input?'true':'false');if(typeof input==='number')return number(input);if(typeof input==='string')return text(input);if(Array.isArray(input))return arrayRefs(input.map(value));const pairs=Object.keys(input).sort(hash.compareUnicodeScalarSequence).map(key=>({key:text(key),value:value(input[key])}));return objectPairs(pairs);} // Builder deliberately materializes only independent small test objects.
 async function valueAsync(input,{encodeText}){if(typeof input==='string')return textDescriptor(await encodeText(input),input.length);if(input===null||typeof input==='boolean'||typeof input==='number')return value(input);if(Array.isArray(input)){const refs=[];for(const item of input)refs.push(await valueAsync(item,{encodeText}));return arrayRefs(refs);}const pairs=[];for(const key of Object.keys(input).sort(hash.compareUnicodeScalarSequence))pairs.push({key:textDescriptor(await encodeText(key),key.length),value:await valueAsync(input[key],{encodeText})});return objectPairs(pairs);}
 const reader=createLogicalReader({hash,readNode:async(ref,options)=>{reads++;assert.equal(options.maxBytes,65536);return nodeRead?nodeRead(ref,pages,options):pages.get(ref.id);},streamTextBytes:async function*(descriptor,options){assert.equal(options.maxChunkBytes,65536);try{if(byteRead){yield* byteRead(descriptor,byteSources,options);return;}if(!descriptor.root)return;const {bytes,chunk}=byteSources.get(descriptor.root.page.id);for(let at=0;at<bytes.length;at+=chunk)yield bytes.subarray(at,at+chunk);}finally{closed++;}}});
 return {reader,pages,byteSources,put,number,text,textBytes,textDescriptor,value,valueAsync,dir,arrayRefs,objectPairs,u64,refBytes,readCount:()=>reads,closed:()=>closed};
}
