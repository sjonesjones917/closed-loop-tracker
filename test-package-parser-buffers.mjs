import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

// Parser-only byte and source-association controls. Public import/export owners
// remain separate; parsed graphs and native Blob backing are not bounded here.
export async function verifyPackageParserBuffers({storeSource=fs.readFileSync(new URL('./project-store.js',import.meta.url),'utf8'),faultControls=true}={}){
 const slice=(a,b)=>{const start=storeSource.indexOf(a),end=storeSource.indexOf(b,start);assert(start>=0&&end>start,'PACKAGE_BUFFER_SOURCE_ORACLE '+a);return storeSource.slice(start,end);};
 const helper=slice('function createBlobAccumulator(){','// Decode the unchanged JSON package'),parser=slice('async function readPackageJson(','async function base64BlobToBlob('),sha=value=>createHash('sha256').update(value).digest('hex');
 const schema=projectStoreRuntime().runtime.closedLoopWorkflowSchema,cases=[];
 function runtime({failBlob=null}={}){
  let constructorCalls=0,cancelled=false,released=false;
  class ObservedBlob extends Blob{constructor(parts,options){constructorCalls++;if(failBlob&&constructorCalls===failBlob.at)throw failBlob.error;super(parts,options);}}
  Object.defineProperty(ObservedBlob.prototype,'size',Object.getOwnPropertyDescriptor(Blob.prototype,'size'));
  const owner=Function('hash','globalThis','Blob',helper+parser+'\nreturn readPackageJson;')({readWithDeadline:promise=>promise},{closedLoopWorkflowSchema:schema},ObservedBlob);
  function input(text,{compressed=false,step=65536}={}){
   const bytes=compressed?gzipSync(Buffer.from(text)):Buffer.from(text);let offset=0;
   return {stream(){const source=new ReadableStream({pull(controller){if(offset===bytes.length){controller.close();return;}const end=Math.min(bytes.length,offset+step);controller.enqueue(bytes.subarray(offset,end));offset=end;},cancel(){cancelled=true;}});if(compressed)return source;
    return {getReader(){const reader=source.getReader();return {read:()=>reader.read(),cancel(reason){cancelled=true;return reader.cancel(reason);},releaseLock(){released=true;reader.releaseLock();}};}};
   }};
  }
  return {owner,input,observed:()=>({constructorCalls,cancelled,released})};
 }
 const tinyProject='{ "text":"🙂é", "escaped":"\\ud83d\\ude42", "lone":"\\ud800", "nested":["\\\\","\\u0000"] }';
 for(const compressed of [false,true]){
  const text='{"project":'+tinyProject+',"artifacts":[{"id":"A","base64":"YQ=="},{"id":"B","base64":""}]}',r=runtime(),parsed=await r.owner(r.input(text,{compressed,step:7}),{compressed});
  const expected=JSON.parse(text);expected.artifacts[0].base64='';assert.deepEqual(parsed.payload,expected,'PACKAGE_BUFFER_VALUE_ORACLE');
  assert.equal(await parsed.projectSourceBlob.text(),tinyProject,'PACKAGE_BUFFER_PROJECT_BYTES_ORACLE');assert.equal(parsed.projectSourceBlob.type,'application/json');
  for(const [index,value]of ['YQ==',''].entries()){const source=parsed.fileContents.get(parsed.payload.artifacts[index]);assert.equal(source.encoding,'utf8');assert.equal(source.property,'base64');assert.equal(source.blob.type,'','PACKAGE_BUFFER_SPOOL_MIME_ORACLE');assert.equal(await source.blob.text(),value,'PACKAGE_BUFFER_SPOOL_BYTES_ORACLE');}
  cases.push({id:'unicode-project-and-spool-'+(compressed?'gzip':'plain'),status:'PASS'});
 }
 {
  const long='a'.repeat(16384*129),last='{ "final":"'+long+'" }',text='{"project":{"discarded":"old"},"project":'+last+',"artifacts":[{"id":"A","base64":"old","base64":"'+'A'.repeat(16384*129)+'"},{"id":"B","base64":"old","base64":null}]}',r=runtime(),parsed=await r.owner(r.input(text,{step:16384}),{compressed:false});
  assert.equal(await parsed.projectSourceBlob.text(),last,'PACKAGE_BUFFER_DUPLICATE_PROJECT_RESET_ORACLE');assert.deepEqual(parsed.payload.project,{final:long});
  const a=parsed.payload.artifacts[0],b=parsed.payload.artifacts[1];assert.equal(await parsed.fileContents.get(a).blob.text(),'A'.repeat(16384*129),'PACKAGE_BUFFER_DUPLICATE_SPOOL_REPLACE_ORACLE');assert.equal(parsed.fileContents.has(b),false,'PACKAGE_BUFFER_DUPLICATE_SPOOL_DELETE_ORACLE');assert.equal(b.base64,null);
  cases.push({id:'large-spool-carry-and-duplicate-member-reset',status:'PASS',projectBytes:Buffer.byteLength(last),spooledBytes:16384*129});
 }
 {
  const member1='"future\\u0058" : { "n":1.2300e+02,"s":"\\u0061" }',member2='"futureX" : [ "second", "🙂" ]',manifest='"packageManifest" : { "futureMetadata" : { "n":4.5600e+02 }, "artifacts":[ {"futureMember":"\\u0062"} ] }';
  assert(!schema.ORIGINAL_PACKAGE_EXTENSION_SOURCE_CONTRACT.rootKeys.includes('futureX'));
  const text='{'+member1+',"project":{"n":1},'+manifest+','+member2+'}',r=runtime(),parsed=await r.owner(r.input(text,{step:11}),{compressed:false,capturePackageExtensions:true});
  assert.deepEqual(parsed.payload,JSON.parse(text));assert.deepEqual(parsed.packageMembers.map(row=>[row.key,row.occurrence,row.hasUnknown]),[['futureX',0,false],['packageManifest',0,true],['futureX',1,false]]);
  for(const [index,expected]of [member1,manifest,member2].entries()){const row=parsed.packageMembers[index];assert.equal(await row.blob.text(),expected,'PACKAGE_BUFFER_EXTENSION_LEXICAL_BYTES_ORACLE');assert.equal(row.blob.type,'application/octet-stream');}
  assert.equal(parsed.rootMemberCounts.get('futureX'),2);cases.push({id:'exact-extension-spelling-order-duplicates-and-mime',status:'PASS'});
 }
 for(const length of [1,8*1024*1024+1]){
  const text='{"project":{"text":"'+'x'.repeat(length)+'","escaped":"\\ud800"},"artifacts":[{"base64":"YQ=="}]}',r=runtime(),parsed=await r.owner(r.input(text),{compressed:false,spoolArtifacts:false});
  assert.deepEqual(parsed.payload,JSON.parse(text),'PACKAGE_BUFFER_ORDINARY_STRING_ORACLE');assert.equal(parsed.fileContents.has(parsed.payload.artifacts[0]),false);assert.equal(parsed.projectSourceBlob??null,null);cases.push({id:'metadata-'+(length===1?'fast':'streaming')+'-ordinary-values',status:'PASS',textUnits:length});
 }
 {
  const text='{"project":{"a":1},"artifacts":[{"base64":"YWJj"}]}',error=new Error('SYNTHETIC_PARSER_BLOB_FAILURE'),r=runtime({failBlob:{at:2,error}});
  await assert.rejects(r.owner(r.input(text,{step:7}),{compressed:false}),caught=>caught===error,'PACKAGE_BUFFER_CONSTRUCTOR_ERROR_IDENTITY_ORACLE');assert.equal(r.observed().cancelled,true);assert.equal(r.observed().released,true);cases.push({id:'constructor-failure-cancels-and-releases-reader',status:'PASS'});
 }
 for(const [id,text,ErrorType]of [['malformed-tail','{"project":{"x":"unterminated}',SyntaxError],['non-ascii-base64','{"artifacts":[{"base64":"é"}]}',TypeError]]){
  const r=runtime();await assert.rejects(r.owner(r.input(text,{step:3}),{compressed:false}),ErrorType);assert.equal(r.observed().released,true);cases.push({id,status:'PASS'});
 }
 const negativeControls=[];
 if(faultControls){for(const [fault,from,to,oracle]of [
  ['omit-project-reset','projectSourceParts.clear();','void 0;','PACKAGE_BUFFER_DUPLICATE_PROJECT_RESET_ORACLE'],
  ['normalize-extension-bytes',"blob:packageCapture.parts.toBlob('application/octet-stream')","blob:new Blob([JSON.stringify(stack[0].value[packageCapture.key])],{type:'application/octet-stream'})",'PACKAGE_BUFFER_EXTENSION_LEXICAL_BYTES_ORACLE'],
  ['wrong-spool-mime','blob:blobPieces.toBlob()','blob:blobPieces.toBlob(\'application/octet-stream\')','PACKAGE_BUFFER_SPOOL_MIME_ORACLE']
 ]){assert.equal(storeSource.split(from).length,2,'PACKAGE_BUFFER_FAULT_ANCHOR_ORACLE '+fault);let caught;try{await verifyPackageParserBuffers({storeSource:storeSource.replace(from,to),faultControls:false});}catch(error){caught=error;}assert(caught?.message.includes(oracle),'PACKAGE_BUFFER_INTENDED_MUTANT_ORACLE '+fault+' '+caught?.message);negativeControls.push({fault,oracle,detected:true});}}
 return {status:'PASS',sourceSha256:sha(storeSource),helperSha256:sha(helper),parserSha256:sha(parser),caseCount:cases.length,cases,negativeControls,actualBrowser:false,boundary:'Exact private parser/Blob accumulator with synthetic raw/gzip input and independent literal bytes/JSON values. Covers original lexical sources, spooled associations, resets, MIME and failures; not public import activation, native backing or whole parsed-graph memory.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await verifyPackageParserBuffers(),null,2));
