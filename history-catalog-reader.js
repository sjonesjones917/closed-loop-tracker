(()=>{
'use strict';
// Read-only private History catalog. Production creation, migration, pins/GC,
// complete legacy META conversion and restore activation remain disabled.
const FORMAT='closed-loop-private-history-reader/1',PAGE_LIMIT=100,PREVIEW_UNITS=160;
const invalid=message=>{throw Object.assign(new Error(message),{code:'PRIVATE_HISTORY_STORAGE_INVALID'});};
const stale=()=>{throw Object.assign(new Error('Saved History changed. Reload its pages.'),{code:'HISTORY_PAGE_STALE'});};
function fields(value,names){
 if(!value||typeof value!=='object'||Array.isArray(value))invalid('Invalid History descriptor.');
 const all=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(all),out={};
 if(keys.length!==names.length||keys.some(key=>typeof key!=='string'||!names.includes(key)))invalid('Unknown History descriptor fields.');
 for(const name of names){const descriptor=all[name];if(!descriptor||!Object.hasOwn(descriptor,'value')||!descriptor.enumerable)invalid('History descriptors require own data fields.');out[name]=descriptor.value;}return out;
}
function integer(value){if(!Number.isSafeInteger(value)||value<0||Object.is(value,-0))invalid('Invalid History count.');return value;}
function captureBinding(value,jobId){
 const row=fields(value,['schema','jobId','generation','logicalRoot','catalogRoot']);
 if(row.schema!==FORMAT)throw Object.assign(new Error('This History storage format is unavailable in this app version. Original data is preserved.'),{code:'PRIVATE_HISTORY_STORAGE_UNSUPPORTED'});
 if(typeof row.jobId!=='string'||row.jobId!==jobId)invalid('History belongs to another project.');
 return Object.freeze({...row,generation:integer(row.generation),logicalRoot:globalThis.closedLoopLogicalNodes.captureReference(row.logicalRoot),catalogRoot:globalThis.closedLoopLogicalNodes.captureReference(row.catalogRoot)});
}
const sameRef=(left,right)=>['id','sha256','type','byteSize'].every(key=>left[key]===right[key]);
const sameBinding=(left,right)=>left.jobId===right.jobId&&left.generation===right.generation&&sameRef(left.logicalRoot,right.logicalRoot)&&sameRef(left.catalogRoot,right.catalogRoot);
function captureSnapshot(value){const row=fields(value,['jobId','generation','logicalRoot','catalogRoot','total']);return snapshotOf(captureBinding({schema:FORMAT,jobId:row.jobId,generation:row.generation,logicalRoot:row.logicalRoot,catalogRoot:row.catalogRoot},row.jobId),integer(row.total));}
// Exclude the binding schema from public snapshot fields; the two domains have
// separate closed admission shapes, and neither is an integrity receipt.
function snapshotOf(binding,total){return Object.freeze({jobId:binding.jobId,generation:binding.generation,logicalRoot:binding.logicalRoot,catalogRoot:binding.catalogRoot,total});}
function createHistoryCatalogReader({reader,readBinding}){
 if(!reader||typeof reader.readNode!=='function'||typeof readBinding!=='function')throw new TypeError('History node and binding readers are required.');
 async function textEquals(ref,wanted,signal){let offset=0,equal=true;for await(const chunk of reader.streamText(ref,{signal})){if(chunk!==wanted.slice(offset,offset+chunk.length))equal=false;offset+=chunk.length;}return equal&&offset===wanted.length;}
 async function named(ref,names,signal,closed=false){
  const wanted=new Set(names),result={},max=Math.max(0,...names.map(name=>name.length));
  for await(const pair of reader.iterateObjectEntries(ref,{signal})){
   let key='',long=false;for await(const chunk of reader.streamText(pair.key,{signal})){if(key.length+chunk.length>max)long=true;if(!long)key+=chunk;}
   if(closed&&(long||!wanted.has(key)))invalid('Unknown private catalog field.');
   if(!long&&wanted.has(key)){if(Object.hasOwn(result,key))invalid('Duplicate History field.');result[key]=pair.value;}
  }
  for(const key of names)if(!Object.hasOwn(result,key))invalid('Missing History field '+key);return result;
 }
 async function number(ref,signal){const node=await reader.readNode(ref,{signal});if(node.type!=='integer')invalid('History numeric field required.');return node.value;}
 async function bool(ref,signal){const node=await reader.readNode(ref,{signal});if(typeof node.value!=='boolean')invalid('History boolean field required.');return node.value;}
 async function ordinalRef(ref,ordinal,signal){for await(const item of reader.iterateArrayRefs(ref,{start:ordinal,count:1,signal}))return item;invalid('Missing History ordinal.');}
 async function preview(ref,signal,limit=PREVIEW_UNITS){
  const node=await reader.readNode(ref,{signal});if(node.type!=='text')invalid('History text field required.');let text='',complete=true;
  for await(const chunk of reader.streamText(ref,{signal})){
   if(text.length+chunk.length<=limit){text+=chunk;continue;}
   let take=Math.max(0,limit-text.length);if(take&&take<chunk.length&&chunk.charCodeAt(take-1)>=0xd800&&chunk.charCodeAt(take-1)<=0xdbff)take--;
   text+=chunk.slice(0,take);complete=false;break;
  }
  return Object.freeze({text,truncated:!complete,complete,utf16Length:node.utf16Length});
 }
 async function open(jobId,signal){
  if(typeof jobId!=='string'||!jobId)invalid('History project identity required.');
  const binding=captureBinding(await readBinding(jobId,{signal}),jobId);
  const logical=await named(binding.logicalRoot,['schema','jobId','generation','entries'],signal),catalog=await named(binding.catalogRoot,['schema','jobId','generation','entries','flags','activeOrdinal'],signal,true);
  if(!await textEquals(logical.schema,'closed-loop-recovery/1',signal)||!await textEquals(catalog.schema,'closed-loop-private-history-index/1',signal)||!await textEquals(logical.jobId,jobId,signal)||!await textEquals(catalog.jobId,jobId,signal)||await number(logical.generation,signal)!==binding.generation||await number(catalog.generation,signal)!==binding.generation||!sameRef(logical.entries,catalog.entries))invalid('History catalog binding mismatch.');
  const entries=await reader.readNode(logical.entries,{signal}),flags=await reader.readNode(catalog.flags,{signal}),activeOrdinal=await number(catalog.activeOrdinal,signal);
  if(entries.type!=='array'||flags.type!=='array'||entries.itemCount!==flags.itemCount||!Number.isSafeInteger(activeOrdinal)||activeOrdinal<-1||activeOrdinal>=entries.itemCount)invalid('History catalog counts or active ordinal mismatch.');
  return {binding,snapshot:snapshotOf(binding,entries.itemCount),entries:logical.entries,flags:catalog.flags,total:entries.itemCount,activeOrdinal,signal};
 }
 async function unchanged(opened){const next=captureBinding(await readBinding(opened.binding.jobId,{signal:opened.signal}),opened.binding.jobId);if(!sameBinding(opened.binding,next))stale();}
 function checkedSnapshot(value,opened){const captured=captureSnapshot(value);if(!sameBinding(captured,opened.binding)||captured.total!==opened.total)stale();return captured;}
 function checkedEntry(value,opened){const entry=fields(value,['snapshot','ordinal']);checkedSnapshot(entry.snapshot,opened);integer(entry.ordinal);if(entry.ordinal>=opened.total)invalid('History selection is unavailable.');return entry.ordinal;}
 const entryReference=(opened,ordinal)=>Object.freeze({snapshot:opened.snapshot,ordinal});
 async function summary(opened,ordinal){
  const ref=await ordinalRef(opened.entries,ordinal,opened.signal),flagRef=await ordinalRef(opened.flags,ordinal,opened.signal);
  const entry=await named(ref,['id','label','createdAt','stage'],opened.signal),flags=await named(flagRef,['sessionStart','unavailable'],opened.signal,true);
  return Object.freeze({ordinal,token:'history-entry:'+opened.binding.catalogRoot.id+':'+ordinal,entryRef:entryReference(opened,ordinal),
   identifier:await preview(entry.id,opened.signal),label:await preview(entry.label,opened.signal),createdAt:await preview(entry.createdAt,opened.signal,64),stage:await number(entry.stage,opened.signal),
   sessionStart:await bool(flags.sessionStart,opened.signal),unavailable:await bool(flags.unavailable,opened.signal)});
 }
 async function readPage(jobId,{cursor=null,selectedRef=null,limit=null,signal=null}={}){
  const capturedCursor=cursor?fields(cursor,['snapshot','offset','limit']):null,capturedSelected=selectedRef?fields(selectedRef,['snapshot','ordinal']):null;
  if(capturedCursor)capturedCursor.snapshot=captureSnapshot(capturedCursor.snapshot);if(capturedSelected)capturedSelected.snapshot=captureSnapshot(capturedSelected.snapshot);
  limit=limit??capturedCursor?.limit??PAGE_LIMIT;integer(limit);if(limit<1||limit>PAGE_LIMIT)invalid('History retrieval budget must be between1 and100.');
  const opened=await open(jobId,signal),selectedOrdinal=capturedSelected?checkedEntry(capturedSelected,opened):opened.activeOrdinal>=0?opened.activeOrdinal:opened.total?opened.total-1:null;let offset=0;
  if(capturedCursor){const value=capturedCursor;checkedSnapshot(value.snapshot,opened);integer(value.offset);if(value.limit!==limit||value.offset%limit||value.offset>=Math.max(1,opened.total))invalid('Invalid History cursor.');offset=value.offset;}
  else if(selectedOrdinal!==null)offset=Math.floor((opened.total-1-selectedOrdinal)/limit)*limit;
  const entries=[];for(let ordinal=opened.total-1-offset;ordinal>=0&&entries.length<limit;ordinal--)entries.push(await summary(opened,ordinal));
  const selected=selectedOrdinal===null?null:entries.find(row=>row.ordinal===selectedOrdinal)||await summary(opened,selectedOrdinal);await unchanged(opened);
  const at=start=>Object.freeze({snapshot:opened.snapshot,offset:start,limit});
  return Object.freeze({jobId,generation:opened.binding.generation,snapshot:opened.snapshot,total:opened.total,offset,limit,entries:Object.freeze(entries),selectedRef:selected?.entryRef||null,selected,
   cursor:at(offset),newer:offset>0?at(Math.max(0,offset-limit)):null,older:offset+limit<opened.total?at(offset+limit):null,
   inspectionOnly:true,integrityReceipt:false,pinAcquired:false,productionWriterEnabled:false,readCost:'PRIVATE_PAGED_HISTORY_NO_GC_FIXTURE'});
 }
 async function* streamField(jobId,entryRef,field,{signal=null}={}){
  if(!['id','label','createdAt'].includes(field))invalid('Unsupported History disclosure field.');
  const captured=fields(entryRef,['snapshot','ordinal']);captured.snapshot=captureSnapshot(captured.snapshot);
  const opened=await open(jobId,signal),ordinal=checkedEntry(captured,opened),ref=await ordinalRef(opened.entries,ordinal,signal),selected=await named(ref,[field],signal);
  for await(const chunk of reader.streamText(selected[field],{signal})){
   for(let start=0;start<chunk.length;){let end=Math.min(start+16384,chunk.length);if(end<chunk.length&&chunk.charCodeAt(end-1)>=0xd800&&chunk.charCodeAt(end-1)<=0xdbff)end--;yield chunk.slice(start,end);start=end;}
  }
  await unchanged(opened);
 }
 return Object.freeze({readPage,streamField});
}
globalThis.closedLoopHistoryCatalog=Object.freeze({FORMAT,PAGE_LIMIT,PREVIEW_UNITS,captureBinding,createHistoryCatalogReader});
})();
