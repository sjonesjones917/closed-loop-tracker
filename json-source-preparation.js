// Isolated classic derivative; production adoption is separately gated.
(()=>{
'use strict';
function createSourcePreparation({createPackageNumberAccumulator}={}){
if(typeof createPackageNumberAccumulator!=='function')throw new TypeError('Existing package numeric accumulator required.');
const ownedByteWindow=globalThis.closedLoopLogicalWriter?.ownedByteWindow;
if(typeof ownedByteWindow!=='function')throw new TypeError('Logical writer byte admission required.');
const parser=(()=>{
const createJsonNumberAccumulator=createPackageNumberAccumulator;
// BEGIN EXACT DERIVED BODY: json-ingestion/stream-json-source.mjs
// Isolated source verifier preparation. No production store imports this file.
// Scratch records are temporary data, not canonical values or publication proof.
const bad=()=>{throw Object.assign(new SyntaxError('Malformed original source JSON.'),{code:'JSON_SOURCE_SYNTAX_INVALID'});};
const encodingFailure=error=>Object.assign(new TypeError('Invalid original source encoding.'),{code:'JSON_SOURCE_ENCODING_INVALID',cause:error});
function numberStep(atom,method,text){try{return atom[method](text);}catch(error){if(error instanceof SyntaxError)error.code='JSON_SOURCE_SYNTAX_INVALID';throw error;}}
const cancelled=signal=>{if(signal?.aborted)throw Object.assign(Error('Source preparation cancelled.'),{code:'JSON_PREPARATION_CANCELLED'});};
async function wait(promise,signal){const observed=Promise.resolve(promise);observed.catch(()=>{});cancelled(signal);let listener;const abort=signal?new Promise((_,reject)=>{listener=()=>{try{cancelled(signal);}catch(error){reject(error);}};signal.addEventListener('abort',listener,{once:true});if(signal.aborted)listener();}):null;try{const value=await (abort?Promise.race([observed,abort]):observed);cancelled(signal);return value;}catch(error){cancelled(signal);throw error;}finally{if(listener)signal.removeEventListener('abort',listener);}}
const exact=n=>{if(!Number.isSafeInteger(n)||n<0)throw RangeError('Source offset exceeds exact representation.');return n;};
const invalid=(kind,start,end)=>({invalid:{kind,start,end}});
const cleanupByError=new WeakMap();
const sourceCleanupStatus=error=>error&&(typeof error==='object'||typeof error==='function')?cleanupByError.get(error)||null:null;
function cleanupNote(error,detail){if(error&&(typeof error==='object'||typeof error==='function')){const prior=cleanupByError.get(error);if(prior)detail=Object.freeze({status:prior.status==='PENDING'||detail.status==='PENDING'?'PENDING':'FAILED',failedReturns:(prior.failedReturns||0)+(detail.failedReturns||0),unsettledReturns:(prior.unsettledReturns||0)+(detail.unsettledReturns||0),timeoutMs:Math.max(prior.timeoutMs,detail.timeoutMs)});cleanupByError.set(error,detail);try{Object.defineProperty(error,'sourceCleanup',{value:detail,configurable:true});}catch{}}}
function copySourceCleanup(original,mapped){const detail=sourceCleanupStatus(original);if(detail)cleanupNote(mapped,detail);return mapped;}
async function closeOwned(iterators,primary,timeoutMs){
 const pending=[];let unsettled=0;for(const iterator of iterators.filter(Boolean)){try{const method=iterator.return;if(typeof method!=='function')continue;const promise=Promise.resolve(method.call(iterator));promise.catch(()=>{});unsettled++;pending.push(promise.then(value=>{unsettled--;return value;},reason=>{unsettled--;throw reason;}));}catch(reason){const rejected=Promise.reject(reason);rejected.catch(()=>{});pending.push(rejected);}}
 if(!pending.length)return;let timer;const timedOut=Symbol('cleanup timeout'),results=await Promise.race([Promise.allSettled(pending),new Promise(resolve=>{timer=setTimeout(()=>resolve(timedOut),timeoutMs);})]);clearTimeout(timer);let error,detail;
 if(results===timedOut){detail=Object.freeze({status:'PENDING',unsettledReturns:unsettled,timeoutMs});error=Object.assign(Error('Source iterator cleanup did not settle within its budget.'),{code:'JSON_CLEANUP_TIMEOUT'});}
 else{const failures=results.filter(result=>result.status==='rejected');if(failures.length){detail=Object.freeze({status:'FAILED',failedReturns:failures.length,timeoutMs});error=failures[0].reason;}}
 if(!detail)return;cleanupNote(primary?primary.error:error,detail);if(!primary)throw error;
}
function cleanupBudget(value){if(!Number.isSafeInteger(value)||value<1||value>30000)throw RangeError('Cleanup budget must be between1 and30000 milliseconds.');return value;}

async function createSourceCursor(chunks,{encoding='UTF-8',signal,cleanupTimeoutMs=1000}={}){
 cleanupBudget(cleanupTimeoutMs);
 if(!['UTF-8','UTF-16LE_CODE_UNITS'].includes(encoding))throw TypeError('Unsupported original-source encoding.');
 const iterator=chunks[Symbol.asyncIterator](),decoder=encoding==='UTF-8'?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}):null;
 let text='',at=0,done=false,inputBytes=0,offset=0,units=0,pendingByte=null,first=true,lowFollows=false,lastYield=performance.now(),yieldCount=0;
 async function fill(){while(at===text.length&&!done){const next=await wait(iterator.next(),signal);at=0;
   if(next.done){done=true;if(decoder){try{text=decoder.decode();}catch(error){throw encodingFailure(error);}}else{if(pendingByte!==null)throw encodingFailure(Error('Original source code units are incomplete.'));text='';}}
   else{const bytes=ownedByteWindow(next.value);inputBytes=exact(inputBytes+bytes.length);
    if(decoder){try{text=decoder.decode(bytes,{stream:true});}catch(error){throw encodingFailure(error);}}else{const pieces=[];let start=0,block=[];if(pendingByte!==null&&bytes.length){block.push(pendingByte|bytes[0]<<8);pendingByte=null;start=1;}for(let i=start;i+1<bytes.length;i+=2){block.push(bytes[i]|bytes[i+1]<<8);if(block.length===8192){pieces.push(String.fromCharCode(...block));block=[];}}if((bytes.length-start)%2)pendingByte=bytes[bytes.length-1];if(block.length)pieces.push(String.fromCharCode(...block));text=pieces.join('');}}
   // The existing UTF8 source owner uses TextDecoder's default BOM handling.
   // UTF16LE_CODE_UNITS is a raw code-unit profile and does NOT strip a BOM.
   if(first&&text.length){first=false;if(decoder&&text.charCodeAt(0)===0xfeff){at=1;offset=3;}}
  }cancelled(signal);}
 async function peek(){await fill();return at<text.length?text[at]:null;}
 async function take(){const char=await peek();if(char===null)return null;at++;units=exact(units+1);if(units%2048===0&&performance.now()-lastYield>=16){await wait(new Promise(resolve=>setTimeout(resolve,0)),signal);lastYield=performance.now();yieldCount++;}const unit=char.charCodeAt(0);
  if(!decoder)offset=exact(offset+2);else if(lowFollows){lowFollows=false;}else if(unit>=0xd800&&unit<=0xdbff){offset=exact(offset+4);lowFollows=true;}else offset=exact(offset+(unit<128?1:unit<2048?2:3));return char;}
 async function drainEncoding(){cancelled(signal);while(!done){cancelled(signal);at=text.length;await fill();}cancelled(signal);}
 async function drainRaw(){cancelled(signal);while(!done){cancelled(signal);const next=await wait(iterator.next(),signal);if(next.done)done=true;else inputBytes=exact(inputBytes+ownedByteWindow(next.value).length);}cancelled(signal);}
 async function drainFailure(original){cancelled(signal);let selected=original;if(selected?.code==='JSON_SOURCE_SYNTAX_INVALID'){try{await drainEncoding();}catch(error){selected=error;}}if(selected?.code==='JSON_SOURCE_ENCODING_INVALID'){try{await drainRaw();}catch(error){selected=error;}}if(selected!==original)throw selected;}
 return Object.freeze({peek,take,drainFailure,position:()=>offset,stats:()=>({sourceBytes:inputBytes,sourceUnits:units,consumedBytes:offset,yieldCount}),close:primary=>closeOwned([iterator],primary,cleanupTimeoutMs)});
}

async function compareText(scratch,left,right,signal,cleanupTimeoutMs=1000){
 cleanupBudget(cleanupTimeoutMs);
 let a,b,primary,x='',y='',i=0,j=0,da=false,db=false;
 async function point(iterator,side){let text=side===0?x:y,index=side===0?i:j,done=side===0?da:db;
  if(index===text.length&&!done){const n=await wait(iterator.next(),signal);text=n.value||'';index=0;done=Boolean(n.done);}
  if(side===0){x=text;i=index;da=done;}else{y=text;j=index;db=done;}return done?null:text.charCodeAt(index);}
 // Order decoded UTF16 by code point, retaining unpaired units as distinct
 // temporary keys. Valid scalar keys therefore have canonical scalar order.
 async function nextPoint(iterator,side){const high=await point(iterator,side);if(high===null)return null;if(side===0)i++;else j++;if(high<0xd800||high>0xdbff)return high;const low=await point(iterator,side);if(low>=0xdc00&&low<=0xdfff){if(side===0)i++;else j++;return 0x10000+((high-0xd800)<<10)+low-0xdc00;}return high;}
 try{a=scratch.textChunks(left,{signal})[Symbol.asyncIterator]();b=scratch.textChunks(right,{signal})[Symbol.asyncIterator]();for(;;){const l=await nextPoint(a,0),r=await nextPoint(b,1);if(l===null||r===null)return l===r?0:l===null?-1:1;if(l!==r)return l<r?-1:1;}}
 catch(error){primary={error};throw error;}finally{await closeOwned([a,b],primary,cleanupTimeoutMs);}
}

async function sortOccurrences(sequence,scratch,signal,stats,cleanupTimeoutMs,compareKey){
 const catalog=await wait(scratch.createSequence(),signal);let runCount=0,batch=[];
 const compare=async(a,b)=>(await compareKey(a.key,b.key))||(a.ordinal-b.ordinal);
 async function flush(){if(!batch.length)return;stats.maxSortRecords=Math.max(stats.maxSortRecords,batch.length);
  for(let i=1;i<batch.length;i++){const value=batch[i];let j=i-1;while(j>=0&&await compare(batch[j],value)>0){batch[j+1]=batch[j];j--;}batch[j+1]=value;}
  const run=await wait(scratch.createSequence(),signal);for(const row of batch)await wait(scratch.append(run,row),signal);await wait(scratch.append(catalog,{run}),signal);runCount++;batch=[];}
 for await(const row of scratch.records(sequence,{signal})){batch.push(row);if(batch.length===32)await flush();}await flush();
 let current=catalog;
 while(runCount>1){const next=await wait(scratch.createSequence(),signal);let nextCount=0,left=null;
  for await(const item of scratch.records(current,{signal})){if(left===null){left=item.run;continue;}const output=await merge(left,item.run);await wait(scratch.append(next,{run:output}),signal);nextCount++;left=null;}
  if(left!==null){await wait(scratch.append(next,{run:left}),signal);nextCount++;}await wait(scratch.remove(current),signal);current=next;runCount=nextCount;stats.mergePasses++;}
 let result=null;for await(const item of scratch.records(current,{signal}))result=item.run;await wait(scratch.remove(current),signal);return result;
 async function merge(left,right){const result=await wait(scratch.createSequence(),signal);let a,b,primary;
  try{a=scratch.records(left,{signal})[Symbol.asyncIterator]();b=scratch.records(right,{signal})[Symbol.asyncIterator]();let x=await wait(a.next(),signal),y=await wait(b.next(),signal);while(!x.done||!y.done){const useA=y.done||!x.done&&await compare(x.value,y.value)<=0;await wait(scratch.append(result,useA?x.value:y.value),signal);if(useA)x=await wait(a.next(),signal);else y=await wait(b.next(),signal);}}
  catch(error){primary={error};throw error;}finally{await closeOwned([a,b],primary,cleanupTimeoutMs);}await wait(scratch.remove(left),signal);await wait(scratch.remove(right),signal);return result;}
}

// Isolated source addressing owner. Coordinates are untrusted data, not custody.
function createKeySourceText({blob,encoding,readWithDeadline,signal,nativeBlobSize,nativeBlobSlice,nativeBlobArrayBuffer}){
 // Same intrinsic functions already pinned by the raw verifier; no late recapture.
 const sizeGetter=nativeBlobSize,slice=nativeBlobSlice,arrayBuffer=nativeBlobArrayBuffer;
 let heldBlob=blob,open=true;const size=sizeGetter.call(blob),local=new AbortController();
 const failure=()=>Object.assign(Error('Original key span is malformed.'),{code:'SOURCE_KEY_SPAN_INVALID'});
 const metrics={reads:0,maxReadBytes:0,maxChunkUnits:0};
 const abort=()=>local.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 function active(){if(!open)throw Object.assign(Error('Original key source owner is closed.'),{code:'SOURCE_KEY_SPAN_CLOSED'});cancelled(signal);cancelled(local.signal);}
 function capture(input){active();if(!input||typeof input!=='object')throw failure();const d=Object.getOwnPropertyDescriptors(input),keys=Reflect.ownKeys(d);if(keys.length!==4||!['kind','start','end','utf16Length'].every(k=>Object.hasOwn(d[k]||{},'value')))throw failure();const {kind,start,end,utf16Length}=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(kind!=='source-key-span'||![start,end,utf16Length].every(n=>Number.isSafeInteger(n)&&n>=0&&!Object.is(n,-0))||end>size||end-start<(encoding==='UTF-8'?2:4)||encoding==='UTF-16LE_CODE_UNITS'&&(start%2||end%2))throw failure();return {start,end,utf16Length};}
 async function* chunks(input){const span=capture(input);let cursor,primary,units=0,buffer='';
  async function* raw(){for(let offset=span.start;offset<span.end;offset+=65536){active();const end=Math.min(offset+65536,span.end),part=new Uint8Array(await wait(readWithDeadline(arrayBuffer.call(slice.call(heldBlob,offset,end)),'Reading original project key'),local.signal));active();if(part.length!==end-offset)throw failure();if(offset===span.start&&(part[0]!==34||encoding==='UTF-16LE_CODE_UNITS'&&part[1]!==0))throw failure();metrics.reads++;metrics.maxReadBytes=Math.max(metrics.maxReadBytes,part.length);yield part;}}
  try{cursor=await createSourceCursor(raw(),{encoding,signal:local.signal});if(await cursor.take()!=='"')throw failure();
   for(;;){active();let char=await cursor.take();if(char===null)throw failure();if(char==='"')break;if(char.charCodeAt(0)<32)throw failure();if(char==='\\'){char=await cursor.take();if(char==='u'){let hex='';for(let i=0;i<4;i++){const digit=await cursor.take();if(digit===null||!/[0-9a-fA-F]/.test(digit))throw failure();hex+=digit;}char=String.fromCharCode(parseInt(hex,16));}else{const escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(!Object.hasOwn(escapes,char))throw failure();char=escapes[char];}}
    buffer+=char;units++;if(buffer.length===16384){metrics.maxChunkUnits=Math.max(metrics.maxChunkUnits,buffer.length);yield buffer;buffer='';}}
   if(await cursor.peek()!==null||cursor.stats().consumedBytes!==span.end-span.start||units!==span.utf16Length)throw failure();active();if(buffer){metrics.maxChunkUnits=Math.max(metrics.maxChunkUnits,buffer.length);yield buffer;}
  }catch(error){primary={error};throw error;}finally{if(cursor)await cursor.close(primary);}
 }
 return Object.freeze({chunks,stats:()=>({...metrics}),close(){if(!open)return;open=false;heldBlob=null;local.abort();signal?.removeEventListener('abort',abort);}});
}

async function compareSourceKeys(scratch,left,right,sourceText,reader,signal,cleanupTimeoutMs){
 let a,b,primary,x='',y='',i=0,j=0,da=false,db=false;
 const input=key=>{if(typeof key.text==='string')return scratch.textChunks(key.text,{signal});if(key.valid!==true||!key.ref)throw Object.assign(Error('Malformed source-key descriptor role.'),{code:'SOURCE_KEY_SPAN_INVALID'});return sourceText.chunks(key.text);};
 async function point(iterator,side){let text=side===0?x:y,index=side===0?i:j,done=side===0?da:db;while(index===text.length&&!done){const n=await wait(iterator.next(),signal);text=n.value||'';index=0;done=Boolean(n.done);}if(side===0){x=text;i=index;da=done;}else{y=text;j=index;db=done;}return done?null:text.charCodeAt(index);}
 async function nextPoint(iterator,side){const high=await point(iterator,side);if(high===null)return null;if(side===0)i++;else j++;if(high<0xd800||high>0xdbff)return high;const low=await point(iterator,side);if(low>=0xdc00&&low<=0xdfff){if(side===0)i++;else j++;return 0x10000+((high-0xd800)<<10)+low-0xdc00;}return high;}
 try{a=input(left)[Symbol.asyncIterator]();b=input(right)[Symbol.asyncIterator]();for(;;){const l=await nextPoint(a,0),r=await nextPoint(b,1);if(l===null||r===null)return l===r?0:l===null?-1:1;if(l!==r)return l<r?-1:1;}}
 catch(error){primary={error};throw error;}finally{await closeOwned([a,b],primary,cleanupTimeoutMs);}
}

async function prepareJsonSource({chunks,encoding='UTF-8',writer,reader,scratch,sourceText=null,signal,cleanupTimeoutMs=1000}){
 cleanupBudget(cleanupTimeoutMs);const cursor=await createSourceCursor(chunks,{encoding,signal,cleanupTimeoutMs}),stats={values:0,maxDepth:0,maxStringChunkUnits:0,maxSortRecords:0,mergePasses:0,occurrences:0};let root,primary;const compareKey=(left,right)=>sourceText?compareSourceKeys(scratch,left,right,sourceText,reader,signal,cleanupTimeoutMs):compareText(scratch,left.text,right.text,signal,cleanupTimeoutMs);
 const space=async()=>{while([' ','\t','\r','\n'].includes(await cursor.peek()))await cursor.take();};
 async function string(keyMode=false){const start=cursor.position();if(await cursor.take()!=='"')bad();const useSource=Boolean(keyMode&&sourceText);let text=useSource?null:await wait(scratch.createText(),signal);let buffer='',length=0,valid=true,pendingHigh=false;
  async function append(unit){const code=unit.charCodeAt(0);if(pendingHigh){if(code>=0xdc00&&code<=0xdfff){pendingHigh=false;}else{valid=false;pendingHigh=code>=0xd800&&code<=0xdbff;}}else if(code>=0xd800&&code<=0xdbff)pendingHigh=true;else if(code>=0xdc00&&code<=0xdfff)valid=false;if(!useSource)buffer+=unit;length=exact(length+1);if(buffer.length===16384)await flush();}
  async function flush(){if(buffer){stats.maxStringChunkUnits=Math.max(stats.maxStringChunkUnits,buffer.length);await wait(scratch.appendText(text,buffer),signal);buffer='';}}
  for(;;){let char=await cursor.take();if(char===null)bad();if(char==='"')break;if(char.charCodeAt(0)<32)bad();if(char==='\\'){char=await cursor.take();if(char==='u'){let hex='';for(let i=0;i<4;i++){const digit=await cursor.take();if(digit===null||!/[0-9a-fA-F]/.test(digit))bad();hex+=digit;}char=String.fromCharCode(parseInt(hex,16));}else{const escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(!Object.hasOwn(escapes,char))bad();char=escapes[char];}}await append(char);}
  await flush();if(pendingHigh)valid=false;const end=cursor.position(),span={kind:'source-key-span',start,end,utf16Length:length};
  if(useSource){if(valid)text=span;else{text=await wait(scratch.createText(),signal);for await(const chunk of sourceText.chunks(span))await wait(scratch.appendText(text,chunk),signal);}}
  const result={text,utf16Length:length,start,end,valid};if(valid)result.ref=await writer.textFromChunks(useSource?sourceText.chunks(span):scratch.textChunks(text,{signal}),{signal});return result;}
 async function value(depth){cancelled(signal);stats.maxDepth=Math.max(stats.maxDepth,depth);stats.values++;await space();const start=cursor.position(),char=await cursor.peek();let result;
  if(char==='"'){const parsed=await string();result=parsed.valid?{ref:parsed.ref}:invalid('unicode',start,parsed.end);}
  else if(char==='['){await cursor.take();const sequence=await wait(scratch.createSequence(),signal);let count=0,invalidChild=null;await space();if(await cursor.peek()!==']')for(;;){const child=await value(depth+1);await wait(scratch.append(sequence,child),signal);count++;invalidChild??=child.invalid;await space();const separator=await cursor.take();if(separator===']')break;if(separator!==',')bad();}else await cursor.take();result=invalidChild?invalid('array-child',start,cursor.position()):{ref:await writer.array((async function*(){for await(const child of scratch.records(sequence,{signal}))yield child.ref;})(),{signal})};result.sequence=sequence;result.count=count;}
  else if(char==='{'){await cursor.take();const sequence=await wait(scratch.createSequence(),signal);let ordinal=0;await space();if(await cursor.peek()!=='}')for(;;){await space();const key=await string(true);await space();if(await cursor.take()!==':')bad();const child=await value(depth+1),memberEnd=cursor.position();await wait(scratch.append(sequence,{key,value:child,ordinal:ordinal++,start:key.start,end:memberEnd}),signal);stats.occurrences++;await space();const separator=await cursor.take();if(separator==='}')break;if(separator!==',')bad();}else await cursor.take();
   const sorted=await sortOccurrences(sequence,scratch,signal,stats,cleanupTimeoutMs,compareKey),winners=await wait(scratch.createSequence(),signal);let previous=null,firstOrdinal=0,invalidWinner=false,count=0;
   async function winner(){if(!previous)return;await wait(scratch.append(winners,{...previous,firstOrdinal}),signal);count++;invalidWinner||=!previous.key.valid||Boolean(previous.value.invalid);}
   if(sorted)for await(const row of scratch.records(sorted,{signal})){if(previous&&await compareKey(previous.key,row.key)!==0){await winner();previous=null;}if(!previous)firstOrdinal=row.ordinal;previous=row;}await winner();if(sorted)await wait(scratch.remove(sorted),signal);
   result=invalidWinner?invalid('object-member',start,cursor.position()):{ref:await writer.object((async function*(){for await(const row of scratch.records(winners,{signal}))yield {key:row.key.ref,value:row.value.ref};})(),{signal})};result.sequence=sequence;result.winners=winners;result.count=count;
  }else if(char==='t'||char==='f'||char==='n'){const literal=char==='t'?'true':char==='f'?'false':'null';for(const unit of literal)if(await cursor.take()!==unit)bad();result={ref:await writer.primitive(literal==='true'?true:literal==='false'?false:null,{signal})};}
  else if(char==='-'||char>='0'&&char<='9'){const atom=createJsonNumberAccumulator();let buffer='';for(;;){const unit=await cursor.peek();if(unit===null||[' ',',',']','}','\t','\r','\n'].includes(unit))break;buffer+=await cursor.take();if(buffer.length===1024){numberStep(atom,'push',buffer);buffer='';}}if(buffer)numberStep(atom,'push',buffer);const number=numberStep(atom,'finish');result=Number.isSafeInteger(number)&&!Object.is(number,-0)?{ref:await writer.primitive(number,{signal})}:invalid('number',start,cursor.position());}
  else bad();result.start=start;result.end=cursor.position();return result;}
 try{root=await value(0);await space();if(await cursor.peek()!==null)bad();cancelled(signal);if(root.invalid)throw Object.assign(new TypeError('Effective original JSON payload is not canonical.'),{code:'JSON_CANONICAL_INVALID',reason:root.invalid});return Object.freeze({root:root.ref,occurrenceRoot:root.sequence||null,prepared:root,...cursor.stats(),stats:Object.freeze(stats)});}
 catch(error){primary={error};if(['JSON_SOURCE_SYNTAX_INVALID','JSON_SOURCE_ENCODING_INVALID'].includes(error?.code)){try{await cursor.drainFailure(error);}catch(drainError){primary={error:drainError};throw drainError;}}throw error;}finally{await cursor.close(primary);}
}

// END EXACT DERIVED BODY: json-ingestion/stream-json-source.mjs
return Object.freeze({createSourceCursor,createKeySourceText,prepareJsonSource,sourceCleanupStatus,copySourceCleanup,compareScratchText:compareText});
})();
const identity=(()=>{
// BEGIN EXACT DERIVED BODY: json-ingestion/source-identity.mjs
// Exact canonical-node comparison for String(payload?.job?.JOB_ID ||
// payload?.jobId || '').trim(). Does not assemble the source identity.
async function matchesProjectIdentity(reader,root,expected,{signal}={}){
 if(typeof expected!=='string')throw TypeError('Expected identity must be a string.');
 const cancelled=()=>{if(signal?.aborted)throw Object.assign(Error('Identity comparison cancelled.'),{code:'JSON_PREPARATION_CANCELLED'});};
 async function textEquals(ref,wanted){let at=0,match=true;for await(const chunk of reader.streamText(ref,{signal}))for(const unit of chunk){for(let i=0;i<unit.length;i++){if(unit[i]!==wanted[at++])match=false;}}return match&&at===wanted.length;}
 async function property(ref,name){if(!ref)return null;const node=await reader.readNode(ref,{signal});if(node.type!=='object')return null;for await(const entry of reader.iterateObjectEntries(ref,{signal}))if(await textEquals(entry.key,name))return entry.value;return null;}
 async function truthy(ref){if(!ref)return false;const node=await reader.readNode(ref,{signal});return node.type==='text'?node.utf16Length!==0:node.type==='null'||node.type==='false'?false:node.type==='integer'?node.value!==0:true;}
 async function* stringify(ref){cancelled();const node=await reader.readNode(ref,{signal});
  if(node.type==='text'){yield* reader.streamText(ref,{signal});return;}
  if(node.type==='object'){if(await property(ref,'toString'))throw new TypeError('Cannot convert object to primitive value');yield '[object Object]';return;}
  if(node.type==='array'){let first=true;for await(const child of reader.iterateArrayRefs(ref,{signal})){if(!first)yield ',';first=false;if(child.type!=='null')yield* stringify(child);}return;}
  yield String(node.value);
 }
 cancelled();const job=await property(root,'job'),jobID=await property(job,'JOB_ID'),fallback=await property(root,'jobId'),selected=await truthy(jobID)?jobID:await truthy(fallback)?fallback:null;
 if(!selected){cancelled();return expected==='';}
 let began=false,at=0,mismatch=false,lastMismatch=false,lastLength=0;
 for await(const chunk of stringify(selected)){cancelled();for(let i=0;i<chunk.length;i++){const unit=chunk[i],trim=unit.trim()==='';if(!began&&trim)continue;began=true;if(unit!==expected[at])mismatch=true;at++;if(!Number.isSafeInteger(at))throw RangeError('Identity length exceeds exact representation.');if(!trim){lastMismatch=mismatch;lastLength=at;}}}
 cancelled();return !lastMismatch&&lastLength===expected.length;
}
// END EXACT DERIVED BODY: json-ingestion/source-identity.mjs
return Object.freeze({matchesProjectIdentity});
})();
const verifier=(()=>{
const {prepareJsonSource,copySourceCleanup,createKeySourceText}=parser;
const {matchesProjectIdentity}=identity;
// BEGIN EXACT DERIVED BODY: json-ingestion/verify-original-source.mjs
// Isolated replacement preparation for the import-owned source verifier.
// Its caller owns scratch staging, cleanup, pin lifetime and final publication.
const mismatch=message=>Object.assign(Error(message),{code:'SOURCE_ARCHIVE_INTEGRITY_FAILED'});
const blobSize=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get,blobSlice=Blob.prototype.slice,blobArrayBuffer=Blob.prototype.arrayBuffer;
// A route budget, never an accepted-source size limit. Larger sources and
// native engine representation failures continue through the streaming owner.
const SMALL_ORIGINAL_SOURCE_BYTES=262144,nativeJsonParse=JSON.parse;
const sourceCancelled=signal=>{if(signal?.aborted)throw Object.assign(Error('Source preparation cancelled.'),{code:'JSON_PREPARATION_CANCELLED'});};
async function waitSourceRead(promise,signal){
 const observed=Promise.resolve(promise);observed.catch(()=>{});sourceCancelled(signal);let listener;
 const abort=signal?new Promise((_,reject)=>{listener=()=>{try{sourceCancelled(signal);}catch(error){reject(error);}};signal.addEventListener('abort',listener,{once:true});if(signal.aborted)listener();}):null;
 try{const value=await (abort?Promise.race([observed,abort]):observed);sourceCancelled(signal);return value;}catch(error){sourceCancelled(signal);throw error;}finally{if(listener)signal.removeEventListener('abort',listener);}
}
async function verifySmallOriginalSource({blob,binding,actualSize,expectedJobId,hash,readWithDeadline,signal}){
 sourceCancelled(signal);
 const bytes=new Uint8Array(actualSize),raw=hash.createSha256();let completedBytes=0;
 // Preserve the existing per-64-KiB read owner and label. Complete all reads
 // before decoding, so a late native read error wins over encoding/syntax.
 for(let offset=0;offset<actualSize;offset+=65536){
  let part;
  try{part=new Uint8Array(await waitSourceRead(readWithDeadline(blobArrayBuffer.call(blobSlice.call(blob,offset,offset+65536)),'Reading original project source'),signal));}
  catch(error){sourceCancelled(signal);if(binding.sourceEncoding==='UTF-8'&&!['IO_READ_TIMEOUT','JSON_PREPARATION_CANCELLED'].includes(error?.code))throw mismatch('Original project source bytes are not valid UTF-8.');throw error;}
  bytes.set(part,offset);completedBytes+=part.length;raw.update(part);
 }
 sourceCancelled(signal);let text;
 if(binding.sourceEncoding==='UTF-8'){
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{throw mismatch('Original project source bytes are not valid UTF-8.');}
 }else{
  // This profile contains raw UTF16 code units: no BOM removal, replacement
  // decoding or normalization, including overwritten lone-surrogate values.
  const pieces=[];
  for(let offset=0;offset<bytes.length;offset+=16384){const end=Math.min(offset+16384,bytes.length),units=new Uint16Array((end-offset)/2);for(let i=offset;i<end;i+=2)units[(i-offset)/2]=bytes[i]|bytes[i+1]<<8;pieces.push(String.fromCharCode(...units));}
  text=pieces.join('');
 }
 let payload;
 try{payload=nativeJsonParse(text);}catch(error){if(error instanceof RangeError)return null;throw mismatch('Original source bytes are not the recorded JSON payload.');}
 sourceCancelled(signal);
 // Admission precedes raw-SHA refusal, as in the streaming parser. This uses
 // the actual canonical owner (iterative ancestry frames), not JSON.stringify.
 for(const chunk of hash.canonicalChunks(payload))void chunk;
 if(completedBytes!==actualSize||raw.digest()!==binding.sha256)throw mismatch('Original source bytes differ from their recorded digest.');
 let jobId;
 try{jobId=String(payload?.job?.JOB_ID||payload?.jobId||'').trim();}
 catch(error){if(error instanceof RangeError)return null;throw error;}
 sourceCancelled(signal);
 const parsedPayloadSha256=hash.sha256Value(payload);
 if(parsedPayloadSha256!==binding.parsedPayloadSha256||jobId!==expectedJobId)throw mismatch('Original source bytes do not match their project and parsed-payload binding.');
 sourceCancelled(signal);
 return Object.freeze({jobId:expectedJobId,parsedPayloadSha256,rawSha256:binding.sha256,rawByteSize:binding.byteSize,sourceEncoding:binding.sourceEncoding,parserIdentity:binding.parserIdentity,parserVersion:binding.parserVersion});
}

async function verifyOriginalSourceBlob({blob,source,expectedJobId,hash,readWithDeadline,writer,reader,scratch,signal}){
 if(typeof expectedJobId!=='string'||typeof readWithDeadline!=='function')throw TypeError('Immutable Blob, known identity and read deadline owner required.');const actualSize=blobSize.call(blob);if(!Number.isSafeInteger(actualSize)||actualSize<0)throw TypeError('Native Blob size is unavailable.');
 const binding=Object.freeze({byteSize:source.byteSize,sha256:source.sha256,sourceEncoding:source.sourceEncoding,parsedPayloadSha256:source.parsedPayloadSha256,parserIdentity:source.parser?.identity,parserVersion:source.parser?.version});
 if(!Number.isSafeInteger(binding.byteSize)||binding.byteSize<0||binding.byteSize!==actualSize||typeof binding.sha256!=='string'||!/^([a-f0-9]{64})$/.test(binding.sha256)||typeof binding.parsedPayloadSha256!=='string'||!/^([a-f0-9]{64})$/.test(binding.parsedPayloadSha256)||!['UTF-8','UTF-16LE_CODE_UNITS'].includes(binding.sourceEncoding)||typeof binding.parserIdentity!=='string'||!binding.parserIdentity||typeof binding.parserVersion!=='string'||!binding.parserVersion)throw mismatch('Original source binding is invalid.');
 // Mirrors the precise parser pair already required by the provenance owner.
 // The caller must still run its complete schema/location/artifact gate.
 if(binding.parserVersion!=='1'||binding.parserIdentity!==(binding.sourceEncoding==='UTF-16LE_CODE_UNITS'?'closed-loop-legacy-json-reader':'closed-loop-project-package-json-reader'))throw mismatch('Original source parser provenance is invalid.');
 if(binding.sourceEncoding==='UTF-16LE_CODE_UNITS'&&actualSize%2)throw mismatch('Original source code units are incomplete.');
 if(actualSize<=SMALL_ORIGINAL_SOURCE_BYTES){const small=await verifySmallOriginalSource({blob,binding,actualSize,expectedJobId,hash,readWithDeadline,signal});if(small)return small;}
 const raw=hash.createSha256();let completed=false;
 async function* chunks(){for(let offset=0;offset<actualSize;offset+=65536){let bytes;try{bytes=new Uint8Array(await readWithDeadline(blobArrayBuffer.call(blobSlice.call(blob,offset,offset+65536)),'Reading original project source'));}catch(error){if(binding.sourceEncoding==='UTF-8'&&!['IO_READ_TIMEOUT','JSON_PREPARATION_CANCELLED'].includes(error?.code))throw mismatch('Original project source bytes are not valid UTF-8.');throw error;}raw.update(bytes);yield bytes;}completed=true;}
 const sourceText=createKeySourceText({blob,encoding:binding.sourceEncoding,signal,nativeBlobSize:blobSize,nativeBlobSlice:blobSlice,nativeBlobArrayBuffer:blobArrayBuffer,readWithDeadline:async(promise,label)=>{try{return await readWithDeadline(promise,label);}catch(error){if(binding.sourceEncoding==='UTF-8'&&!['IO_READ_TIMEOUT','JSON_PREPARATION_CANCELLED'].includes(error?.code))throw mismatch('Original project source bytes are not valid UTF-8.');throw error;}}});
 try{let prepared;try{prepared=await prepareJsonSource({chunks:chunks(),encoding:binding.sourceEncoding,writer,reader,scratch,sourceText,signal});}catch(error){
  if(error?.code==='JSON_SOURCE_SYNTAX_INVALID')throw copySourceCleanup(error,mismatch('Original source bytes are not the recorded JSON payload.'));
  if(error?.code==='JSON_SOURCE_ENCODING_INVALID')throw copySourceCleanup(error,mismatch(binding.sourceEncoding==='UTF-8'?'Original project source bytes are not valid UTF-8.':'Original source code units are incomplete.'));
  // Canonical admission stays outside source syntax normalization, as in the
  // legacy owner. Its bounded diagnostic differs from whole-graph hash paths.
  if(error?.code==='JSON_CANONICAL_INVALID')throw copySourceCleanup(error,new TypeError(error.message,{cause:error}));throw error;
 }
 if(!completed||prepared.sourceBytes!==binding.byteSize||raw.digest()!==binding.sha256)throw mismatch('Original source bytes differ from their recorded digest.');
 const identityMatches=await matchesProjectIdentity(reader,prepared.root,expectedJobId,{signal}),parsedPayloadSha256=await reader.canonicalSha256(prepared.root,{signal});
 if(parsedPayloadSha256!==binding.parsedPayloadSha256||!identityMatches)throw mismatch('Original source bytes do not match their project and parsed-payload binding.');
 return Object.freeze({jobId:expectedJobId,parsedPayloadSha256,rawSha256:binding.sha256,rawByteSize:binding.byteSize,sourceEncoding:binding.sourceEncoding,parserIdentity:binding.parserIdentity,parserVersion:binding.parserVersion});
 }finally{sourceText.close();}
}
// END EXACT DERIVED BODY: json-ingestion/verify-original-source.mjs
return Object.freeze({verifyOriginalSourceBlob});
})();
return Object.freeze({...parser,...identity,...verifier});
}
globalThis.closedLoopJsonSourcePreparation=Object.freeze({createSourcePreparation});
})();
