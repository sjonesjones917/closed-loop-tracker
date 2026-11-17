import {testIrLimitFixtures} from './test-fixtures.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {checkedVerifier} from './verify-conformance-regressions.mjs';

const context={console,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView,URL,setTimeout,clearTimeout,Date,Math,Promise};context.globalThis=context;createVerifierRuntime(context);
vm.runInContext(fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8'),context,{filename:'hash.js'});
const runtimeSource=fs.readFileSync(new URL('./test-runtime.js',import.meta.url),'utf8');
vm.runInContext(runtimeSource,context,{filename:'test-runtime.js'});
const runtime=context.closedLoopTestRuntime;const encoder=new TextEncoder();
assert.equal(context.closedLoopHash?.canonicalizationVersion,'closed-loop-canonical-json/1','Test IR verifier must load the shared canonical hash authority before the runtime.');
const spec=steps=>({version:'closed-loop-test-spec/1',steps});
const binding=(id,bytes)=>({artifactId:id,filename:`${id}.bin`,bytes});
const metadata=names=>({bindings:Object.fromEntries(names.map(name=>[name,{kind:'ARTIFACT',artifactId:`ART-${name}`}]))});
async function rejectsCode(promise,code){await assert.rejects(promise,error=>error?.code===code,`expected ${code}`);}

for(const [name,value] of Object.entries(runtime.LIMITS))assert.equal(Number.isFinite(value)&&value>0,true,`limit ${name} must be an explicit positive finite constant`);
for(const name of ['maxTotalInputBytes','maxDecompressedBytes','maxTextBytes','maxSteps','maxSelectorDepth','maxParsedDepth','maxParsedNodes','maxCollectionItems','maxRegexPatternBytes','maxRegexInputBytes','maxCsvCells','maxXmlNodes','workerTimeoutMs','maxArchiveExpansionBytes'])assert.ok(name in runtime.LIMITS,`missing centralized limit ${name}`);

assert.equal(runtime.validateResourceEnvelope({totalInputBytes:runtime.LIMITS.maxTotalInputBytes}).valid,true);
assert.equal(runtime.validateResourceEnvelope({totalInputBytes:runtime.LIMITS.maxTotalInputBytes+1}).valid,false);
assert.equal(runtime.validateResourceEnvelope({decompressedBytes:runtime.LIMITS.maxDecompressedBytes}).valid,true);
assert.equal(runtime.validateResourceEnvelope({decompressedBytes:runtime.LIMITS.maxDecompressedBytes+1}).valid,false);
assert.equal(runtime.validateResourceEnvelope({archiveExpansionBytes:runtime.LIMITS.maxArchiveExpansionBytes}).valid,true);
assert.equal(runtime.validateResourceEnvelope({archiveExpansionBytes:runtime.LIMITS.maxArchiveExpansionBytes+1}).valid,false);
const resourceEnvelopeBoundaries=true;

// The schema publishes its own copy of the Test IR limits because it loads before the runtime, and the regex
// unbounded-quantifier limit sits outside the limits table. Both published values must equal what the runtime
// enforces, so editing one copy cannot leave an agent told one limit and refused at another. A drift must be caught.
const schemaSourceForLimits=fs.readFileSync(new URL('./workflow-schema.js',import.meta.url),'utf8');
function publishedSchemaLimits(source=schemaSourceForLimits){
 const schemaContext={console,crypto:webcrypto,TextEncoder,TextDecoder,dispatchEvent(){},Event:function Event(type){this.type=type;}};schemaContext.globalThis=schemaContext;createVerifierRuntime(schemaContext);
 for(const file of ['workbook.js','hash.js'])vm.runInContext(fs.readFileSync(new URL('./'+file,import.meta.url),'utf8'),schemaContext,{filename:file});
 vm.runInContext(source,schemaContext,{filename:'workflow-schema.js'});
 return JSON.parse(JSON.stringify(schemaContext.closedLoopWorkflowSchema.TEST_IR.limits));
}
const enforcedLimits=JSON.parse(JSON.stringify(runtime.LIMITS));
assert.deepEqual(publishedSchemaLimits(),enforcedLimits,'TEST_IR_LIMIT_COPIES_ORACLE: workflow-schema.js TEST_IR.limits differs from the enforced test-runtime.js LIMITS.');
{
 const before='workerTimeoutMs:5000,maxArchiveExpansionBytes:67108864})';assert.equal(schemaSourceForLimits.split(before).length,2,'TEST_IR_LIMIT_COPIES_FAULT_ANCHOR');
 assert.notDeepEqual(publishedSchemaLimits(schemaSourceForLimits.replace(before,'workerTimeoutMs:5001,maxArchiveExpansionBytes:67108864})')),enforcedLimits,'TEST_IR_LIMIT_COPIES_INTENDED_FAULT_ORACLE');
}
const publishedUnboundedQuantifiers=runtime.authoringContract().regex.maxUnboundedQuantifiers;
assert.equal(publishedUnboundedQuantifiers,16,'TEST_IR_REGEX_QUANTIFIER_LIMIT_ORACLE: the published unbounded-quantifier limit changed.');
const quantifierIssues=count=>Array.from(runtime.validateSpec(spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'ASSERT_MATCH',pattern:'a*'.repeat(count)}])).issues,String);
assert.deepEqual(quantifierIssues(publishedUnboundedQuantifiers),[],'TEST_IR_REGEX_QUANTIFIER_LIMIT_ORACLE: a pattern at the published limit is refused.');
assert.deepEqual(quantifierIssues(publishedUnboundedQuantifiers+1),['Step 3: Regex contains too many unbounded quantifiers.'],'TEST_IR_REGEX_QUANTIFIER_LIMIT_ORACLE: a pattern above the published limit is accepted.');
const publishedLimitsMatchEnforced=true;

const totalBytes=new Uint8Array(runtime.LIMITS.maxTotalInputBytes+1);
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'ASSERT_EQ',value:true}]),artifacts:{PRODUCT:binding('ART-PRODUCT',totalBytes)},metadata:metadata(['PRODUCT'])}),'INPUT_BYTE_LIMIT');

const textBytes=new Uint8Array(runtime.LIMITS.maxTextBytes+1);textBytes.fill(97);
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'ASSERT_EQ',value:'x'}]),artifacts:{PRODUCT:binding('ART-PRODUCT',textBytes)},metadata:metadata(['PRODUCT'])}),'TEXT_BYTE_LIMIT');

let deep={leaf:true};for(let i=0;i<runtime.LIMITS.maxParsedDepth+2;i++)deep={next:deep};
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'PARSE_JSON'},{op:'ASSERT_EQ',value:true}]),artifacts:{PRODUCT:binding('ART-PRODUCT',encoder.encode(JSON.stringify(deep)))},metadata:metadata(['PRODUCT'])}),'PARSED_DEPTH_LIMIT');

const largeCollection=Array(runtime.LIMITS.maxCollectionItems+1).fill(0);
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'PARSE_JSON'},{op:'COUNT'},{op:'ASSERT_EQ',value:0}]),artifacts:{PRODUCT:binding('ART-PRODUCT',encoder.encode(JSON.stringify(largeCollection)))},metadata:metadata(['PRODUCT'])}),'COLLECTION_LIMIT');

const limitFixtures=testIrLimitFixtures(runtime);
function verifyLimitValidation(implementation){
 const cases=[];
 for(const row of limitFixtures){
  const oracle='TEST_IR_LIMIT_'+row.caseId+'_ORACLE',bindings=row.execution.metadata.bindings;
  const control=implementation.validateSpec(row.control,bindings);assert.equal(control.valid,true,oracle+': the at-limit control must be valid: '+JSON.stringify(control.issues));
  const rejected=implementation.validateSpec(row.invalid,bindings);assert.equal(rejected.valid,false,oracle+': the one-limit violation was accepted');
  assert.ok(rejected.issues.length>0&&rejected.issues.every(issue=>String(issue).includes(row.expectedIssue)),oracle+': rejection must cite only the intended limit: '+JSON.stringify(rejected.issues));
  assert.equal(implementation.validateSpec(row.control,bindings).valid,true,oracle+': removing the violation restores a valid case');
  cases.push({caseId:row.caseId,limit:row.limit,issues:Array.from(rejected.issues),controlValid:true,result:'PASS'});
 }
 return cases;
}
const limitValidationCases=verifyLimitValidation(runtime);
for(const row of limitFixtures){const result=await runtime.execute({spec:row.control,...row.execution});assert.equal(result.determination,'SATISFIED','TEST_IR_LIMIT_CONTROL_EXECUTION_ORACLE: '+row.caseId);}
const limitFaults=[];
for(const [fault,before,after,caseId]of [
 ['json-selector-depth',"if(parts.length>LIMITS.maxSelectorDepth)fail('SELECTOR_LIMIT','JSON selector exceeds the registered depth limit.');",'', 'JSON_SELECTOR_DEPTH'],
 ['xml-selector-depth',"if(raw.length>LIMITS.maxSelectorDepth)fail('SELECTOR_LIMIT','XML selector exceeds the registered depth limit.');",'', 'XML_SELECTOR_DEPTH'],
 ['regex-byte-limit','byteLength(pattern)>LIMITS.maxRegexPatternBytes||','false||','REGEX_PATTERN_BYTES'],
 ['regex-character-limit','||pattern.length>LIMITS.maxRegexLength','','REGEX_PATTERN_CHARACTERS']
]){
 assert.equal(runtimeSource.split(before).length,2,'Unique Test IR limit fault required: '+fault);
 const altered=createVerifierRuntime({console,crypto:webcrypto});
 createVerifierRuntime.loadScript(altered,fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8'),{filename:'hash.js'});
 createVerifierRuntime.loadScript(altered,runtimeSource.replace(before,after),{filename:'test-runtime.js'});
 assert.throws(()=>verifyLimitValidation(altered.closedLoopTestRuntime),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith('TEST_IR_LIMIT_'+caseId+'_ORACLE'),'TEST_IR_LIMIT_FAULT_DETECTION_ORACLE: '+fault);
 limitFaults.push({fault,caseId,result:'DETECTED'});
}
verifyLimitValidation(runtime);
const regexInput='a'.repeat(runtime.LIMITS.maxRegexInputBytes+1);
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'TEXT'},{op:'ASSERT_MATCH',pattern:'a+'}]),canonicalBindings:{TEXT:{value:regexInput}},metadata:{bindings:{TEXT:{kind:'CANONICAL_VALUE',canonicalKey:'TEXT'}}}}),'REGEX_INPUT_LIMIT');

const csvCells=runtime.LIMITS.maxCsvCells+1;const csvText=Array(csvCells).fill('x').join(',');
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'PARSE_CSV',delimiter:',',header:false,quote:'"',newline:'AUTO',encoding:'UTF-8'},{op:'COUNT'},{op:'ASSERT_EQ',value:1}]),artifacts:{PRODUCT:binding('ART-CSV',encoder.encode(csvText))},metadata:metadata(['PRODUCT'])}),'CSV_CELL_LIMIT');

const xmlText='<root>'+Array(runtime.LIMITS.maxXmlNodes+1).fill('<n/>').join('')+'</root>';
await rejectsCode(runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'PARSE_XML'},{op:'SELECT_XML',path:'/root/n'},{op:'COUNT'},{op:'ASSERT_EQ',value:1}]),artifacts:{PRODUCT:binding('ART-XML',encoder.encode(xmlText))},metadata:metadata(['PRODUCT'])}),'XML_NODE_LIMIT');

const closedControl=spec([{op:'LOAD_ARTIFACT',binding:'VALUE'},{op:'ASSERT_EQ',value:true}]);
assert.equal(runtime.validateSpec(closedControl).valid,true,'CLOSED_TEST_IR_CONTROL_ORACLE');
const forbidden=[
 ...['javascript','python'].map(field=>({field,candidate:spec([{op:'LOAD_ARTIFACT',binding:'VALUE'},{op:'ASSERT_EQ',value:true,[field]:'arbitrary source'}]),issue:'unknown property '+field})),
 {field:'operation',candidate:spec([{op:'LOAD_ARTIFACT',binding:'VALUE'},{op:'SHELL',value:true}]),issue:'unknown operation'}
];
for(const row of forbidden){const result=runtime.validateSpec(row.candidate);assert.equal(result.valid,false,'CLOSED_TEST_IR_REJECTION_ORACLE: '+row.field);assert.ok(result.issues.some(issue=>String(issue).toLowerCase().includes(row.issue.toLowerCase())),'CLOSED_TEST_IR_REASON_ORACLE: '+row.field);}


const bytes=encoder.encode('hash authority');
const hashResult=await runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'HASH_SHA256'},{op:'ASSERT_EQ',value:createHash('sha256').update(bytes).digest('hex')}]),artifacts:{PRODUCT:binding('ART-HASH',bytes)},metadata:metadata(['PRODUCT'])});
assert.equal(hashResult.determination,'SATISFIED');

const one=await runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'ONE'},{op:'READ_BYTES'},{op:'DECODE_UTF8'},{op:'ASSERT_EQ',value:'one'}]),artifacts:{ONE:binding('ART-ONE',encoder.encode('one'))},metadata:metadata(['ONE'])});
assert.equal(one.determination,'SATISFIED');
const two=await runtime.execute({spec:spec([{op:'LOAD_ARTIFACT',binding:'LEFT'},{op:'READ_BYTES'},{op:'BYTE_COMPARE',binding:'RIGHT'},{op:'ASSERT_EQ',value:true}]),artifacts:{LEFT:binding('ART-LEFT',encoder.encode('same')),RIGHT:binding('ART-RIGHT',encoder.encode('same'))},metadata:metadata(['LEFT','RIGHT'])});
assert.equal(two.determination,'SATISFIED');assert.equal(new Set(two.inputArtifactIds).size,2);

// Observation emission bound. Observations and the returned outcome are evidence about one execution, not a copy of its
// data: intermediate step outputs exist only for the current execution unless explicitly emitted. A STRING above
// OBSERVATION_VALUE_POLICY.maxValueCodeUnits, or an ARRAY/OBJECT whose canonical JSON is, is emitted as its type, size,
// SHA-256 and a short leading excerpt; every other value is emitted exactly as before; and the returned outcome is exactly
// the selected assertion's emitted values, so a bounded outcome still has a valid native execution identity.
const sha256Text=text=>createHash('sha256').update(text).digest('hex'),plain=value=>JSON.parse(JSON.stringify(value));
async function verifyObservationBound(implementation,hashAuthority){
 const oracle=caseId=>'TEST_IR_OBSERVATION_BOUND_'+caseId+'_ORACLE',policy=implementation.OBSERVATION_VALUE_POLICY;
 assert.ok(policy&&policy.schema==='closed-loop-observation-value-summary/1'&&Number.isSafeInteger(policy.maxValueCodeUnits)&&policy.maxValueCodeUnits>0&&Number.isSafeInteger(policy.excerptCodeUnits)&&policy.excerptCodeUnits>0&&policy.excerptCodeUnits<=policy.maxValueCodeUnits,oracle('POLICY')+': the runtime publishes no explicit positive emission bound');
 const summary=(valueType,text)=>({observationSummary:policy.schema,valueType,utf16CodeUnits:text.length,utf8Bytes:encoder.encode(text).byteLength,sha256:sha256Text(text),excerpt:text.slice(0,policy.excerptCodeUnits)});
 const run=async(steps,text,message)=>{
  const definition=implementation.normalizeSpec(spec(steps)),bindings=metadata(['PRODUCT']).bindings,test={TEST_ID:'TEST-OBSERVATION-BOUND',EXECUTABLE_SPEC:definition,EXECUTABLE_SPEC_SHA256:hashAuthority.sha256Value(definition),EXECUTABLE_INPUT_BINDINGS:bindings};
  const result=await implementation.execute({spec:definition,artifacts:{PRODUCT:binding('ART-PRODUCT',encoder.encode(text))},metadata:{testId:test.TEST_ID,bindings}}),stamp=new Date().toISOString();
  // The unmanifested identity of this in-process runtime: valid for exactly this definition and outcome, never release-bearing.
  const identity=implementation.nativeExecutionIdentity(test,{...result,runtimeBuildIdentity:'UNMANIFESTED_LOCAL_RUNTIME',testWorkerSha256:null,workerProtocolVersion:'closed-loop-test-worker-protocol/1',startedAtDeviceTime:stamp,endedAtDeviceTime:stamp});
  return {result,observations:plain(result.observations),serialized:JSON.stringify(result.observations),identity};
 };
 const decodeSteps=[{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'DECODE_UTF8'}];
 // Values at or below the bound are emitted exactly as before the bound existed.
 const small=await run([...decodeSteps,{op:'PARSE_JSON'},{op:'SELECT_JSON_PATH',path:'$.a'},{op:'ASSERT_EQ',value:'x',message:'small values are retained'}],'{"a":"x","b":[1,2,3]}');
 assert.deepEqual({observations:small.observations,expected:small.result.expected,actual:small.result.actual},{observations:[{stepId:'S001',op:'LOAD_ARTIFACT',outputPort:'artifact',kind:'BYTES',byteLength:21},{stepId:'S002',op:'READ_BYTES',outputPort:'bytes',kind:'BYTES',byteLength:21},{stepId:'S003',op:'DECODE_UTF8',outputPort:'text',kind:'string',value:'{"a":"x","b":[1,2,3]}'},{stepId:'S004',op:'PARSE_JSON',outputPort:'value',kind:'OBJECT',keys:['a','b']},{stepId:'S005',op:'SELECT_JSON_PATH',outputPort:'selection',kind:'string',value:'x'},{stepId:'S006',op:'ASSERT_EQ',outputPort:'assertion',kind:'ASSERTION',determination:'SATISFIED',expected:'x',actual:'x',message:'small values are retained'}],expected:'x',actual:'x'},oracle('UNCHANGED_SMALL')+': a small-value execution no longer emits exactly its values');
 const atLimitText='a'.repeat(policy.maxValueCodeUnits),atLimit=await run([...decodeSteps,{op:'ASSERT_CONTAINS',value:'a'}],atLimitText);
 assert.ok(atLimit.observations[2].value===atLimitText&&atLimit.observations[3].actual===atLimitText&&atLimit.result.actual===atLimitText,oracle('AT_LIMIT')+': a value of exactly the bound was not emitted unchanged');
 // A megabyte-class decoded input is not retained by any step observation.
 const largeText=JSON.stringify({marker:'VERIFIED',filler:'DECODED-CONTENT-'.repeat(65536)}),large=await run([...decodeSteps,{op:'PARSE_JSON'},{op:'SELECT_JSON_PATH',path:'$.marker'},{op:'ASSERT_EQ',value:'VERIFIED'}],largeText);
 assert.ok(encoder.encode(largeText).byteLength>1024*1024&&large.result.determination==='SATISFIED',oracle('SCALAR_OUTPUT')+': megabyte control did not execute');
 assert.deepEqual(large.observations[2],{stepId:'S003',op:'DECODE_UTF8',outputPort:'text',kind:'string',value:summary('STRING',largeText)},oracle('SCALAR_OUTPUT')+': the decoded megabyte text was not emitted as its exact bounded summary');
 assert.ok(large.serialized.length<8*policy.maxValueCodeUnits&&!large.serialized.includes('DECODED-CONTENT-'.repeat(Math.ceil(policy.excerptCodeUnits/16)+1)),oracle('SCALAR_OUTPUT')+': serialized observations retain decoded content beyond the excerpt ('+large.serialized.length+' characters)');
 // Assertion operands and an operand-derived message are bounded the same way; the determination is unaffected.
 const haystack='line of ordinary text 0123456789\n'.repeat(3200)+'NEEDLE\n';
 for(const [needle,determination]of [['NEEDLE','SATISFIED'],['ABSENT','VIOLATED']]){
  const contains=await run([...decodeSteps,{op:'ASSERT_CONTAINS',value:needle}],haystack),row=contains.observations.at(-1);
  assert.ok(contains.result.determination===determination&&row.determination===determination,oracle('ASSERTION_VALUES')+': bounded emission changed the '+determination+' determination');
  assert.deepEqual({expected:row.expected,actual:row.actual},{expected:'contains '+JSON.stringify(needle),actual:summary('STRING',haystack)},oracle('ASSERTION_VALUES')+': the '+determination+' assertion operands were not emitted as exact bounded values');
  assert.ok(contains.serialized.length<8*policy.maxValueCodeUnits,oracle('ASSERTION_VALUES')+': serialized observations are unbounded ('+contains.serialized.length+' characters)');
 }
 const ids=Array.from({length:20000},(_,index)=>index),structured=await run([...decodeSteps,{op:'PARSE_JSON'},{op:'SELECT_JSON_PATH',path:'$.ids'},{op:'ASSERT_EQ',value:[1,2,3]}],JSON.stringify({ids}));
 assert.deepEqual({determination:structured.result.determination,expected:structured.observations.at(-1).expected,actual:structured.observations.at(-1).actual},{determination:'VIOLATED',expected:[1,2,3],actual:summary('ARRAY',JSON.stringify(ids))},oracle('ASSERTION_VALUES')+': a large structured operand was not emitted as the exact summary of its canonical JSON');
 // The returned outcome is exactly the selected assertion's emission, including a null actual value.
 for(const [label,outcome]of [['bounded',await run([...decodeSteps,{op:'ASSERT_CONTAINS',value:'ABSENT'}],haystack)],['structured',structured],['small',small],['null',await run([...decodeSteps,{op:'PARSE_JSON'},{op:'SELECT_JSON_PATH',path:'$.a'},{op:'ASSERT_EQ',value:null}],'{"a":null}')]]){
  const row=outcome.observations.at(-1);
  assert.deepEqual({expected:plain(outcome.result.expected??null),actual:plain(outcome.result.actual??null)},{expected:row.expected??null,actual:row.actual??null},oracle('OUTCOME')+': the '+label+' returned outcome is not the selected assertion emission');
  assert.ok(outcome.identity.valid===true&&outcome.identity.releaseBearing===false,oracle('OUTCOME')+': the '+label+' outcome lost its valid native execution identity: '+JSON.stringify(outcome.identity.issues));
 }
 return {maxValueCodeUnits:policy.maxValueCodeUnits,excerptCodeUnits:policy.excerptCodeUnits,megabyteInputBytes:encoder.encode(largeText).byteLength,megabyteObservationCharacters:large.serialized.length,result:'PASS'};
}
const observationBound=await verifyObservationBound(runtime,context.closedLoopHash),observationBoundFaults=[];
for(const [fault,before,after,caseId]of [
 ['scalar-output-unbounded','return {kind:typeof value,value:await boundedObservationValue(value)};','return {kind:typeof value,value};','SCALAR_OUTPUT'],
 ['assertion-operands-unbounded','expected:await boundedObservationValue(value.expected),actual:await boundedObservationValue(value.actual)','expected:value.expected,actual:value.actual','ASSERTION_VALUES'],
 ['structured-operands-unbounded',"else if(value&&typeof value==='object'){try{text=canonical(value);}catch{return value;}","else if(false){try{text=canonical(value);}catch{return value;}",'ASSERTION_VALUES'],
 ['bound-excludes-its-own-limit','text.length<=OBSERVATION_VALUE_POLICY.maxValueCodeUnits)return value;','text.length<OBSERVATION_VALUE_POLICY.maxValueCodeUnits)return value;','AT_LIMIT'],
 ['outcome-not-the-emitted-assertion','expected:emittedResult?.expected??null,actual:emittedResult?.actual??null','expected:resultValue?.expected??null,actual:resultValue?.actual??resultValue','OUTCOME']
]){
 assert.equal(runtimeSource.split(before).length,2,'Unique Test IR observation-bound fault required: '+fault);
 const altered=createVerifierRuntime({console,crypto:webcrypto});
 createVerifierRuntime.loadScript(altered,fs.readFileSync(new URL('./hash.js',import.meta.url),'utf8'),{filename:'hash.js'});
 createVerifierRuntime.loadScript(altered,runtimeSource.replace(before,after),{filename:'test-runtime.js'});
 await assert.rejects(()=>verifyObservationBound(altered.closedLoopTestRuntime,altered.closedLoopHash),error=>error.code==='ERR_ASSERTION'&&error.message.startsWith('TEST_IR_OBSERVATION_BOUND_'+caseId+'_ORACLE'),'TEST_IR_OBSERVATION_BOUND_FAULT_DETECTION_ORACLE: '+fault);
 observationBoundFaults.push({fault,caseId,result:'DETECTED'});
}

class SilentWorker{postMessage(){}terminate(){this.terminated=true;}}
const timeoutTest={TEST_ID:'TEST-TIMEOUT',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_INPUT_BINDINGS:{PRODUCT:{kind:'ARTIFACT',artifactId:'ART-TIMEOUT'}},EXECUTABLE_SPEC:spec([{op:'LOAD_ARTIFACT',binding:'PRODUCT'},{op:'READ_BYTES'},{op:'ASSERT_EQ',value:true}])};
const timeout=await runtime.executeTest(timeoutTest,{PRODUCT:binding('ART-TIMEOUT',encoder.encode('x'))},{},{Worker:SilentWorker,timeoutMs:5,workerUrl:'test-worker.js'});
assert.equal(timeout.status,'EXECUTION_FAILED');assert.equal(timeout.failure.code,'WORKER_TIMEOUT');assert.equal(Array.isArray(timeout.observations)&&timeout.observations.length===0,true);

await checkedVerifier(process.execPath,[new URL('./verify-test-runtime-integrity.mjs',import.meta.url).pathname],{stdio:'inherit'});

console.log(JSON.stringify({verifyTestRuntimeLimits:'PASS',publishedLimitsMatchEnforced,limits:Object.keys(runtime.LIMITS).sort(),totalInputBoundary:true,textBoundary:true,parsedDepthBoundary:true,collectionBoundary:true,selectorDepthBoundary:true,regexPatternBoundary:true,regexInputBoundary:true,csvCellBoundary:true,xmlNodeBoundary:true,workerTimeoutBoundary:true,hashAuthority:true,oneArtifact:true,multiArtifact:true,arbitraryCodeImpossible:true,resourceEnvelopeBoundaries,limitValidationCases,limitFaults,observationBound,observationBoundFaults}));
