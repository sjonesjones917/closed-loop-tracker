import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createVerifierRuntime} from './verifier-runtime.mjs';

// Exact production hash owners with a controlled work clock and scheduling
// adapter. This proves when they request a yield, not native browser latency.
export async function verifyCooperativeDigestWork({source=fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8'),faultControls=true}={}){
 const cases=[],sha=value=>createHash('sha256').update(value).digest('hex');
 const note=(caseId,details={})=>cases.push({caseId,passed:true,...details});
 function realm({fallback=false,dateFallback=false,abort=null,onYield=null}={}){
  let time=0;const yields=[],reads=[];
  const scheduler={yield(){assert.equal(this,scheduler,'DIGEST_YIELD_RECEIVER_ORACLE');yields.push(time);onYield?.();return abort?Promise.reject(abort):Promise.resolve();}};
  const performance={now(){assert.equal(this,performance,'DIGEST_CLOCK_RECEIVER_ORACLE');return time;}};
  class ClockDate extends Date{static now(){return time;}}
  class MeasuredBlob extends Blob{slice(start,end,type){const part=super.slice(start,end,type);reads.push([start,Math.min(end,this.size)]);return {async arrayBuffer(){time+=8;return part.arrayBuffer();}};}}
  const context=createVerifierRuntime({performance:dateFallback?{}:performance,Date:ClockDate,Blob:MeasuredBlob,scheduler:fallback?undefined:scheduler,setTimeout(callback,delay,...args){if(delay===0){yields.push(time);queueMicrotask(()=>callback(...args));return 0;}return setTimeout(callback,delay,...args);},clearTimeout});
  createVerifierRuntime.loadScript(context,source,{filename:'hash.js:cooperative-digest'});
  return {hash:context.closedLoopHash,yields,reads,Blob:MeasuredBlob,setTime:value=>{time=value;},advance:amount=>{time+=amount;}};
 }
 for(const fallback of [false,true]){
  const r=realm({fallback});function* input(){for(let i=0;i<5;i++){r.advance(8);yield String(i);}}
  assert.equal(await r.hash.sha256Chunks(input()),sha('01234'),'DIGEST_YIELD_EXACT_PREIMAGE_ORACLE');
  assert.deepEqual(r.yields,[16,32],'DIGEST_YIELD_16MS_ORACLE');note(fallback?'timer-fallback-16ms':'scheduler-16ms',{requestedYieldTimes:r.yields});
 }
 {
  const r=realm({dateFallback:true,fallback:true});function* input(){for(const time of [8,16,-10,-2,6,14]){r.setTime(time);yield 'x';}}
  assert.equal(await r.hash.sha256Chunks(input()),sha('xxxxxx'));
  assert.deepEqual(r.yields,[16,-10,6],'DIGEST_CLOCK_ROLLBACK_ORACLE');note('date-fallback-clock-rollback',{requestedYieldTimes:r.yields});
 }
 {
  const r=realm(),bytes=Uint8Array.from({length:5*65536+17},(_,i)=>(i*31+7)&255);
  assert.equal(await r.hash.sha256Bytes(new r.Blob([bytes])),sha(bytes),'DIGEST_BLOB_EXACT_BYTES_ORACLE');
  assert.deepEqual(r.yields,[16,32,48],'DIGEST_BLOB_16MS_ORACLE');
  assert.equal(r.reads.length,6);assert(r.reads.every(([start,end])=>end-start<=65536),'DIGEST_BLOB_READ_BOUND_ORACLE');
  note('blob-bounded-reads-and-yields',{reads:r.reads.length,largestRead:65536,requestedYieldTimes:r.yields});
 }
 {
  const r=realm(),pairs=[['\ud83d','\ude42'],['\ud800','x'],['a'.repeat(16383)+'🙂z'],['é🙂\r\n\u0000']];
  for(const pieces of pairs){const expected=createHash('sha256');for(const piece of pieces)expected.update(piece,'utf8');assert.equal(await r.hash.sha256Chunks(pieces),expected.digest('hex'),'DIGEST_CHUNK_UNICODE_BOUNDARY_ORACLE');}
  let coercions=0;const text={toString(){coercions++;return 'é🙂';}};assert.equal(await r.hash.sha256Chunks([text]),sha('é🙂'));assert.equal(coercions,1,'DIGEST_SINGLE_COERCION_ORACLE');
  const buffer=new Uint8Array([99,0,17,128,255,88]).buffer,view=new DataView(buffer,1,4);
  assert.equal(await r.hash.sha256Chunks([view]),sha(new Uint8Array(buffer,1,4)),'DIGEST_VIEW_OFFSET_ORACLE');
  assert.equal(await r.hash.sha256Chunks([buffer]),sha(String(buffer)),'DIGEST_RAW_BUFFER_LEGACY_COERCION_ORACLE');
  note('unicode-coercion-and-view-contracts',{unicodeShapes:pairs.length});
 }
 {
  const bytes=new Uint8Array(262144).fill(71),original=sha(Buffer.concat([Buffer.from(bytes),Buffer.from('tail')]));
  const r=realm({onYield:()=>bytes.fill(83)});function* input(){r.advance(16);yield bytes;yield 'tail';}
  assert.equal(await r.hash.sha256Chunks(input()),original,'DIGEST_MUTABLE_CHUNK_SNAPSHOT_ORACLE');assert.equal(bytes[0],83);note('mutable-byte-chunk-consumed-before-yield');
 }
 {
  const intended=new Error('SYNTHETIC_TASK_ABORT'),r=realm({abort:intended});let closed=false;
  async function* input(){try{r.advance(16);yield 'first';yield 'never';}finally{closed=true;}}
  await assert.rejects(r.hash.sha256Chunks(input()),error=>error===intended,'DIGEST_SCHEDULER_REJECTION_ORACLE');assert(closed,'DIGEST_REJECTED_ITERATOR_CLOSE_ORACLE');note('scheduler-rejection-closes-source');
 }
 {
  const r=realm(),bytes=new Uint8Array([1,2,3,255]);assert.equal(await r.hash.sha256Bytes(bytes),sha(bytes));assert.deepEqual(r.yields,[]);note('native-buffer-digest-remains-unchanged');
 }
 const negativeControls=[];
 if(faultControls){
  for(const [fault,from,to,oracle] of [
   ['restore-48ms-interval','observed-lastYield>=16','observed-lastYield>=48','DIGEST_YIELD_16MS_ORACLE'],
   ['remove-yield','await yieldDigestWork();','await Promise.resolve();','DIGEST_YIELD_16MS_ORACLE'],
   ['ignore-clock-rollback','||observed<lastYield','','DIGEST_CLOCK_ROLLBACK_ORACLE']
  ]){
   assert.equal(source.split(from).length,3,'DIGEST_FAULT_ANCHOR_ORACLE '+fault);
   let caught;try{await verifyCooperativeDigestWork({source:source.replaceAll(from,to),faultControls:false});}catch(error){caught=error;}
   assert(caught?.message.includes(oracle),'DIGEST_INTENDED_MUTANT_ORACLE '+fault);negativeControls.push({fault,oracle,detected:true});
  }
 }
 return {status:'PASS',sourceSha256:sha(source),caseCount:cases.length,cases,negativeControls,synthetic:true,actualBrowser:false,boundary:'Actual cooperative hash functions with controlled clocks/scheduling; exact independent Node SHA preimages. Measures yield requests only. No bound on producer or individual chunk execution, synchronous hashes, native UI latency, transaction duration or whole-project memory.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await verifyCooperativeDigestWork()));
