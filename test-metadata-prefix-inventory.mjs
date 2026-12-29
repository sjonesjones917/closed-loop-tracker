import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

export async function verifyMetadataPrefixInventory({source=fs.readFileSync('project-store.js','utf8'),faultControls=true}={}){
 const anchor='globalThis.closedLoopProjectStore=Object.freeze({STORAGE_IO_TIMEOUT_MS';
 const probe='globalThis.__prefixInventoryFixture=physicalGenerationRecords;\n';
 assert.equal(source.split(anchor).length,2,'PREFIX_INVENTORY_ACTUAL_OWNER_ANCHOR');
 const observed=source.replace(anchor,probe+anchor);
 assert.equal(observed.replace(probe,''),source,'PREFIX_INVENTORY_EXACT_SOURCE');
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':observed}});
 const inventory=r.runtime.__prefixInventoryFixture;
 delete r.runtime.__prefixInventoryFixture;
 const prefix='recordPart:v1:selected-generation:',rows=new Map(),calls=[];
 const suffixes=['','-1','01','bad','\u0000','\uffff','\ufffftail',...Array.from({length:65},(_,i)=>String(i))];
 for(const suffix of suffixes){const key=prefix+suffix;rows.set(key,{key:suffix==='bad'?'damaged-row-key':key,value:{retained:suffix}});}
 // Real IndexedDB excludes non-string key domains from this string range.
 for(const key of [1,new Date(0),new Uint8Array([1]),[prefix+'array'],prefix.slice(0,-1),prefix.slice(0,-1)+';',prefix.slice(0,-1)+';tail','recordPart:v1:selected-generation-extra:0'])rows.set(key,{key,value:'outside'});
 for(let i=0;i<20000;i++)rows.set('privatePage:v2:body:'+String(i).padStart(32,'0'),{value:'unrequested'});
 let active=0,maxActive=0,returnedKeys=0;
 const tx={objectStore(name){assert.equal(name,'meta');return {
  getAllKeys(range){
   assert(range&&typeof range.includes==='function','PREFIX_INVENTORY_NATIVE_RANGE_REQUIRED');
   assert.deepEqual([range.lower,range.upper,range.lowerOpen,range.upperOpen],[prefix,prefix.slice(0,-1)+';',false,true],'PREFIX_INVENTORY_COMPLETE_RANGE');
   const selected=[...rows.keys()].filter(key=>range.includes(key)).sort();returnedKeys=selected.length;calls.push({kind:'keys',count:selected.length});return {result:selected};
  },
  get(key){
   assert(typeof key==='string'&&key.startsWith(prefix),'PREFIX_INVENTORY_UNRELATED_READ');
   calls.push({kind:'get',key});active++;maxActive=Math.max(maxActive,active);
   return {result:new Promise(resolve=>setImmediate(()=>{active--;resolve(rows.get(key));}))};
  }
 };}};
 const before=[...rows],result=await inventory(tx,'selected-generation');
 const expected=[...rows.keys()].filter(key=>typeof key==='string'&&key.startsWith(prefix)).sort();
 assert.deepEqual(Array.from(result.keys),expected,'PREFIX_INVENTORY_ALL_ACTUAL_KEYS');
 assert.equal(result.unavailable,false);
 assert.equal(result.records.length,expected.length);
 for(let i=0;i<expected.length;i++){
  assert.equal(result.records[i].key,expected[i]);
  assert.equal(result.records[i].row,rows.get(expected[i]),'PREFIX_INVENTORY_RAW_ROW_IDENTITY');
 }
 assert.deepEqual([...rows],before,'PREFIX_INVENTORY_NO_WRITES');
 assert.equal(returnedKeys,suffixes.length,'PREFIX_INVENTORY_NO_UNRELATED_KEY_CLONES');
 assert.equal(maxActive,32,'PREFIX_INVENTORY_READ_BATCH_BOUND');
 const callCount=calls.length;
 for(const generation of ['',null,'bad:generation','a'.repeat(129)]){
  const invalid=await inventory(tx,generation);assert.equal(invalid.unavailable,true);assert.equal(invalid.records.length,0);
 }
 assert.equal(calls.length,callCount,'PREFIX_INVENTORY_INVALID_GENERATION_NO_IO');
 const faults=[];
 if(faultControls){
  // Only mutate the inventory reader. Other stores also use the same
  // IndexedDB range call and must stay intact in each negative control.
  const start='async function physicalGenerationRecords(tx,generation){';
  const end='function orderedPhysicalParts(';
  assert.equal(source.split(start).length,2,'PREFIX_INVENTORY_UNIQUE_READER');
  assert.equal(source.split(end).length,2,'PREFIX_INVENTORY_UNIQUE_READER_BOUNDARY');
  const from=source.indexOf(start),to=source.indexOf(end);
  assert(to>from,'PREFIX_INVENTORY_READER_BOUNDARY_ORDER');
  const reader=source.slice(from,to);
  for(const [id,before,after,oracle] of [
   ['whole-metadata-key-list','meta.getAllKeys(range)','meta.getAllKeys()','PREFIX_INVENTORY_NATIVE_RANGE_REQUIRED'],
   ['incomplete-upper-bound',"prefix.slice(0,-1)+';'","prefix+'\\uffff'",'PREFIX_INVENTORY_COMPLETE_RANGE'],
   ['unbounded-part-reads','offset+=32){const slice=keys.slice(offset,offset+32)','offset+=keys.length){const slice=keys.slice(offset)','PREFIX_INVENTORY_READ_BATCH_BOUND']
  ]){
   assert.equal(reader.split(before).length,2,'PREFIX_INVENTORY_MUTANT_ANCHOR '+id);
   const mutant=source.slice(0,from)+reader.replace(before,after)+source.slice(to);
   await assert.rejects(()=>verifyMetadataPrefixInventory({source:mutant,faultControls:false}),error=>error.code==='ERR_ASSERTION'&&error.message.includes(oracle),'PREFIX_INVENTORY_DECISIVE_FAULT '+id);
   faults.push({id,detected:true,oracle});
  }
 }
 return {status:'PASS',actualBrowser:false,actualStoreOwner:true,sourceSha256:createHash('sha256').update(source).digest('hex'),selectedKeys:returnedKeys,unrelatedPageKeys:20000,maxConcurrentPartReads:maxActive,damagedRawRowsPreserved:true,invalidGenerations:4,faults};
}
