import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto, createHash} from 'node:crypto';
import {createVerifierRuntime} from './verifier-runtime.mjs';
import {verifyTestIrCanonicalOrder,verifyPreviousLiveRegistryCompatibility,verifyPreviouslyLiveBuildResults} from './test-test-ir-canonical-order.mjs';
import {verifyTestIrToleranceAliases} from './test-test-ir-tolerance-aliases.mjs';
import {verifyTestIrNumericContract} from './test-test-ir-numeric-contract.mjs';

const context = {console, crypto:webcrypto, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView, URL, setTimeout, clearTimeout, Date, Math, Promise};
context.globalThis = context;
createVerifierRuntime(context);
for (const file of ['hash.js', 'test-runtime.js']) vm.runInContext(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), context, {filename:file});
const runtime = context.closedLoopTestRuntime;
const literal = value => ({literal:value});
const reference = (stepRef, output='value') => ({stepRef, output});
const plain = value => JSON.parse(JSON.stringify(value));
const dag = (steps, result) => ({version:runtime.SPEC_VERSION, languageVersion:runtime.TEST_IR_LANGUAGE_VERSION, operationRegistryVersion:runtime.OPERATION_REGISTRY_VERSION, operationRegistrySha256:runtime.OPERATION_REGISTRY_SHA256, steps:steps.map((step,index)=>({stepId:`S${String(index+1).padStart(3,'0')}`, ...step})), result:result||reference(`S${String(steps.length).padStart(3,'0')}`, 'assertion')});
const eq = (actual, expected, extra={}) => ({op:'ASSERT_EQ', inputs:{actual, expected:literal(expected), ...extra}});
const execute = (spec, extra={}) => runtime.execute({spec, artifacts:{}, canonicalBindings:{}, metadata:{bindings:{}}, ...extra});
const csvConfig = {delimiter:literal(','), header:literal(false), quote:literal('"'), newline:literal('AUTO'), encoding:literal('UTF-8')};
const csv = (text, expected, config={}) => dag([{op:'PARSE_CSV', inputs:{text:literal(text), ...csvConfig, ...config}}, eq(reference('S001'), expected)]);
const json = (text, path, expected) => dag([{op:'PARSE_JSON',inputs:{text:literal(text)}}, {op:'SELECT_JSON_PATH',inputs:{value:reference('S001'),path:literal(path)}}, eq(reference('S002','selection'),expected)]);
const xml = (text, path, expected) => dag([{op:'PARSE_XML',inputs:{text:literal(text)}}, {op:'SELECT_XML',inputs:{value:reference('S001'),path:literal(path)}}, eq(reference('S002','selection'),expected)]);
const passed = async spec => {assert.equal(runtime.validateSpec(spec).valid,true,JSON.stringify(runtime.validateSpec(spec).issues));const result=await execute(spec);assert.equal(result.determination,'SATISFIED',JSON.stringify(result));return result;};
const invalid = spec => {const result=runtime.validateSpec(spec);assert.equal(result.valid,false,'Invalid Test IR passed ingestion: '+JSON.stringify(spec));return result;};
const cases=[];
const verificationObservations=[];
function rejectedResult(checkId,spec,violation){
 const result=invalid(spec),reason='Test IR result must be a registered ASSERTION output; ordinary data cannot supply a determination.';
 assert.ok(result.issues.includes(reason),'The terminal-result control failed for a different validation reason: '+JSON.stringify(result.issues));
 verificationObservations.push({checkId,requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:1840',...(violation==='externalAssertionsOverridingApplicationProof'?['specification/closed-loop-reliability-controlling-implementation-specification.txt:5519']:[])],boundary:'Application Test IR validator: declared terminal output type',expected:{accepted:false,requiredResultType:'REGISTERED_ASSERTION'},observed:{accepted:result.valid,validationIssues:plain(result.issues)},passed:true,violation,accepted:false});
}
async function check(name, operation) {try {await operation();cases.push({name,result:'PASS'});}catch(error){cases.push({name,result:'FAIL',message:String(error.stack||error)});}}

await check('D01 complete objects are compared without member-name unwrapping', async()=>{
 const actual={value:5,unit:'m'},expected={value:5,unit:'s'},result=await execute(dag([eq(literal(actual),expected)]));
 assert.equal(result.determination,'VIOLATED');assert.deepEqual(plain(result.actual),actual);
});
await check('D01 selectors address the supplied object, not its value member',()=>passed(dag([{op:'SELECT_JSON_PATH',inputs:{value:literal({value:{approved:true},approved:false}),path:literal('$.approved')}},eq(reference('S001','selection'),false)])));
await check('D01 canonical transport wrappers are unwrapped only at the binding boundary',async()=>{
 const spec=dag([{op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'SOURCE'}}},{op:'SELECT_JSON_PATH',inputs:{value:reference('S001','artifact'),path:literal('$.approved')}},eq(reference('S002','selection'),false)]);
 const result=await execute(spec,{canonicalBindings:{SOURCE:{value:{value:{approved:true},approved:false}}},metadata:{bindings:{SOURCE:{kind:'CANONICAL_VALUE',canonicalKey:'SOURCE'}}}});assert.equal(result.determination,'SATISFIED');
});
const bindingSchemaContext={console,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView,URL,setTimeout,clearTimeout,Date,Math,Promise,Event,EventTarget};
const bindingEvents=new EventTarget();Object.assign(bindingSchemaContext,{dispatchEvent:bindingEvents.dispatchEvent.bind(bindingEvents),addEventListener:bindingEvents.addEventListener.bind(bindingEvents),removeEventListener:bindingEvents.removeEventListener.bind(bindingEvents)});
bindingSchemaContext.globalThis=bindingSchemaContext;createVerifierRuntime(bindingSchemaContext);
for(const file of ['workbook.js','hash.js','test-runtime.js','workflow-schema.js'])vm.runInContext(fs.readFileSync(new URL(file,import.meta.url),'utf8'),bindingSchemaContext,{filename:file});
const bindingSpec=dag([{op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'INPUT'}}},eq(reference('S001','artifact'),true)]);
const bindingTypeObservations=[];
await check('Published input binding contract preserves the existing closed grammar and cannot mutate validator rules',()=>{
 const editable=runtime.inputBindingContract(),contract=plain(editable),names=['kind','artifactId','source','artifactRole','filename','expectedSha256','canonicalKey','valueSha256'];
 assert.deepEqual(contract.bindingValueForms,['NONEMPTY_ARTIFACT_ID_STRING','CLOSED_BINDING_OBJECT']);assert.equal(contract.closed,true);assert.equal(contract.bindingName.pattern,'^[A-Z][A-Z0-9_]{0,63}$');assert.deepEqual(Object.keys(contract.properties),names);
 for(const name of names)assert.deepEqual({valueType:contract.properties[name].valueType,required:contract.properties[name].required,nullable:contract.properties[name].nullable,nonempty:contract.properties[name].nonempty},{valueType:'STRING',required:false,nullable:false,nonempty:true});
 assert.deepEqual(contract.properties.kind.enumValues,['ARTIFACT','CANONICAL_VALUE']);assert.equal(contract.properties.kind.defaultValue,'ARTIFACT');assert.deepEqual(contract.properties.source.enumValues,['CURRENT_PRODUCT','CURRENT_SCOPE','EXPLICIT_ARTIFACT']);for(const property of ['expectedSha256','valueSha256'])assert.equal(contract.properties[property].pattern,'^[0-9a-f]{64}$');
 assert.deepEqual(contract.requirementsByKind,{ARTIFACT:{atLeastOne:['artifactId','artifactRole','filename']},CANONICAL_VALUE:{required:['canonicalKey']}});
 const unchanged=JSON.stringify(runtime.inputBindingContract());editable.properties.kind.enumValues.push('UNKNOWN');editable.properties.kind.defaultValue='UNKNOWN';editable.properties.expectedSha256.pattern='.*';assert.equal(JSON.stringify(runtime.inputBindingContract()),unchanged);assert.equal(runtime.validateBindings({INPUT:{kind:'UNKNOWN',artifactId:'ARTIFACT-1'}}).valid,false);
});
for(const property of ['kind','source','artifactId','artifactRole','filename','canonicalKey','expectedSha256','valueSha256'])for(const value of [null,false,0,1,'','  ',[],{}])await check(`Closed binding ${property} rejects present ${JSON.stringify(value)}`,()=>{
 const base=property==='canonicalKey'||property==='valueSha256'?{kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_INPUT_VERSION'}:{kind:'ARTIFACT',artifactId:'ARTIFACT-1'},bindings={INPUT:{...base,[property]:value}};
 const reason=`Binding INPUT ${property} must be a nonempty STRING when present.`,checked=runtime.validateBindings(bindings),schemaChecked=bindingSchemaContext.closedLoopWorkflowSchema.validateTestIRBindings(bindings),specChecked=runtime.validateSpec(bindingSpec,bindings);
 assert.equal(checked.valid,false);assert.ok(checked.issues.includes(reason),'Wrong rejection reason: '+JSON.stringify(checked.issues));assert.equal(schemaChecked.valid,false);assert.ok(schemaChecked.issues.includes(reason));assert.equal(specChecked.valid,false);assert.ok(specChecked.issues.includes(reason));
 bindingTypeObservations.push({property,value,valid:checked.valid,schemaValid:schemaChecked.valid,specValid:specChecked.valid});
});
for(const property of ['expectedSha256','valueSha256'])for(const value of ['a'.repeat(63),'a'.repeat(65),'A'.repeat(64),'g'.repeat(64),['a'.repeat(64)]])await check(`Closed binding ${property} rejects malformed or coerced hash ${JSON.stringify(value)}`,()=>{
 const bindings={INPUT:{kind:'ARTIFACT',artifactId:'ARTIFACT-1',[property]:value}},checked=runtime.validateBindings(bindings);
 assert.equal(checked.valid,false);assert.ok(checked.issues.includes(`Binding INPUT ${property} is invalid.`),'Hash was rejected for an unrelated reason: '+JSON.stringify(checked.issues));
});
await check('Closed bindings preserve absent optional strings and valid declared selectors and hashes',()=>{
 for(const entry of ['ARTIFACT-1',{artifactId:'ARTIFACT-1'},{kind:'ARTIFACT',artifactId:'ARTIFACT-1'},{source:'CURRENT_PRODUCT',artifactRole:'STAGE_ARTIFACT'},{source:'CURRENT_SCOPE',filename:'input.txt'},{source:'EXPLICIT_ARTIFACT',artifactId:'ARTIFACT-1'},{kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_INPUT_VERSION'},{artifactId:'ARTIFACT-1',expectedSha256:'a'.repeat(64)},{kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_INPUT_VERSION',valueSha256:'a'.repeat(64)}]){
  const bindings={INPUT:entry};assert.equal(runtime.validateBindings(bindings).valid,true,JSON.stringify(entry));assert.equal(bindingSchemaContext.closedLoopWorkflowSchema.validateTestIRBindings(bindings).valid,true);assert.equal(runtime.validateSpec(bindingSpec,bindings).valid,true);
 }
 // The existing closed object permits these optional properties across kinds;
 // type validation does not invent an additional family exclusion rule.
 assert.equal(runtime.validateBindings({INPUT:{artifactId:'ARTIFACT-1',canonicalKey:'JOB.CURRENT_INPUT_VERSION',valueSha256:'a'.repeat(64)}}).valid,true);
 assert.equal(runtime.validateBindings({INPUT:{kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_INPUT_VERSION',artifactId:'ARTIFACT-1',expectedSha256:'a'.repeat(64)}}).valid,true);
});
await check('Closed binding defaults do not forgive explicit unknown kinds, sources, properties or missing identities',()=>{
 for(const [entry,reason]of [[{},'Binding INPUT does not identify an artifact.'],[{kind:'CANONICAL_VALUE'},'Binding INPUT does not identify an immutable canonical value.'],[{artifactId:'ARTIFACT-1',kind:'UNKNOWN'},'Binding INPUT has unsupported kind UNKNOWN.'],[{artifactId:'ARTIFACT-1',source:'UNKNOWN'},'Binding INPUT has unsupported source UNKNOWN.'],[{artifactId:'ARTIFACT-1',unknown:'value'},'Binding INPUT contains unknown property unknown.']]){
  const checked=runtime.validateBindings({INPUT:entry});assert.equal(checked.valid,false);assert.ok(checked.issues.includes(reason));
 }
});
await check('Wrong binding types cannot invoke JSON-supplied coercion methods while constructing errors',()=>{
 for(const property of ['kind','source'])for(const value of [{toString:null},[{toString:null}]]){
  const bindings={INPUT:{artifactId:'ARTIFACT-1',[property]:value}},reason=`Binding INPUT ${property} must be a nonempty STRING when present.`;
  for(const validate of [runtime.validateBindings,bindingSchemaContext.closedLoopWorkflowSchema.validateTestIRBindings]){let checked;assert.doesNotThrow(()=>{checked=validate(bindings);});assert.equal(checked.valid,false);assert.ok(checked.issues.includes(reason));}
 }
});
await check('Malformed declared binding hashes fail the actual execution boundary before an assertion can pass',async()=>{
 for(const property of ['expectedSha256','valueSha256'])for(const value of [null,false,0,'']){
  const bindings={INPUT:{kind:'CANONICAL_VALUE',canonicalKey:'JOB.CURRENT_INPUT_VERSION',[property]:value}};
  await assert.rejects(()=>execute(bindingSpec,{canonicalBindings:{INPUT:{value:true}},metadata:{bindings}}),error=>error.code==='INVALID_TEST_IR'&&error.message.includes(`Binding INPUT ${property} must be a nonempty STRING when present.`));
 }
});
await check('Execution-generated default bindings omit unused members and preserve artifact and canonical input controls',async()=>{
 const canonical=await runtime.execute({spec:bindingSpec,canonicalBindings:{INPUT:{value:true}}});assert.equal(canonical.determination,'SATISFIED');
 const bytes=new TextEncoder().encode('fixture'),artifactSpec=dag([{op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'INPUT'}}},{op:'READ_BYTES',inputs:{artifact:reference('S001','artifact')}},{op:'DECODE_UTF8',inputs:{bytes:reference('S002','bytes')}},eq(reference('S003','text'),'fixture')]);
 const artifact=await runtime.execute({spec:artifactSpec,artifacts:{INPUT:{artifactId:'ARTIFACT-1',bytes}}});assert.equal(artifact.determination,'SATISFIED');assert.deepEqual(plain(artifact.inputArtifactIds),['ARTIFACT-1']);
});
verificationObservations.push({checkId:'RUNTIME-CLOSED-BINDING-STRING-TYPES-REJECTED',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:1765','specification/closed-loop-reliability-controlling-implementation-specification.txt:1449'],boundary:'Production Test IR binding validator, runtime-present canonical schema adapter, and executable-spec validation; exact declared malformed-property population',expected:{attempted:64,rejected:64,accepted:0,presentPropertyType:'NONEMPTY_STRING',hashFormat:'64_LOWERCASE_HEXADECIMAL_CHARACTERS',omission:'EXISTING_DEFAULTS'},observed:{attempted:bindingTypeObservations.length,rejected:bindingTypeObservations.filter(row=>!row.valid&&!row.schemaValid&&!row.specValid).length,accepted:bindingTypeObservations.filter(row=>row.valid||row.schemaValid||row.specValid).length},passed:bindingTypeObservations.length===64&&bindingTypeObservations.every(row=>!row.valid&&!row.schemaValid&&!row.specValid)});
await check('D02 parsed objects cannot supply a terminal determination',()=>rejectedResult('RUNTIME-EXTERNAL-DETERMINATION-PARSED-REJECTED',dag([{op:'PARSE_JSON',inputs:{text:literal('{"determination":"SATISFIED"}')}}],reference('S001')),'externalAssertionsOverridingApplicationProof'));
await check('D02 artifact literals cannot forge a terminal determination',()=>rejectedResult('RUNTIME-EXTERNAL-DETERMINATION-ARTIFACT-REJECTED',dag([{op:'LOAD_ARTIFACT',inputs:{binding:literal({determination:'SATISFIED'})}}],reference('S001','artifact')),'externalAssertionsOverridingApplicationProof'));
await check('D02 only registered assertion output ports are terminal results',()=>rejectedResult('RUNTIME-NONASSERTION-RESULT-REJECTED',dag([{op:'COUNT',inputs:{value:literal([])}}],reference('S001','count')),'nonassertionTerminalResult'));
await check('D03 an early violation remains a violation when a later result is unexecuted',async()=>{const result=await execute(dag([eq(literal(1),2),eq(literal(true),true)]));assert.equal(result.determination,'VIOLATED');assert.equal(result.actual,1);assert.equal(result.observations.length,1);});
await check('D03 selecting an earlier pass cannot mask a later violation',async()=>{const result=await execute(dag([eq(literal(true),true),eq(literal(1),2)],reference('S001','assertion')));assert.equal(result.determination,'VIOLATED');assert.equal(result.actual,1);});
for(const op of ['PARSE_JSON','PARSE_CSV','PARSE_XML']) await check(`D04 ${op} rejects non-string literals`,()=>invalid(dag([{op,inputs:{text:literal(123),...(op==='PARSE_CSV'?csvConfig:{})}},eq(reference('S001'),null)])));
await check('D04 malformed step collections return validation failures instead of throwing',()=>{for(const steps of [null,{},'not steps',123])invalid({...dag([eq(literal(true),true)]),steps});});
await check('D04 serialization cannot coerce unsupported literals into valid data',()=>{for(const value of [NaN,Infinity,-0,undefined])invalid(dag([eq(literal(value),null)]));});
for(const path of ['$..a','$[?(@.x)]','$[0:2]','$[1,2]']) await check(`D05 selector ${path} fails ingestion`,()=>invalid(dag([{op:'SELECT_JSON_PATH',inputs:{value:literal({a:1}),path:literal(path)}},eq(reference('S001','selection'),1)])));
for(const [name,value] of [['direction','SIDEWAYS'],['domain','ARBITRARY']])await check(`D06 SORT ${name} rejects unknown enum values`,()=>invalid(dag([{op:'SORT',inputs:{value:literal([2,1]),[name]:literal(value)}},eq(reference('S001'),[1,2])])));
await check('D06 equality rejects unknown numeric modes',()=>invalid(dag([eq(literal(1),1,{numericMode:literal('FLOATING_GUESS')})])));
await check('D07 approximate comparisons require an explicit tolerance',()=>invalid(dag([eq(literal('1'),'2',{numericMode:literal('APPROXIMATE')})])));
for(const key of ['absTol','relTol','absoluteTolerance','relativeTolerance'])await check(`D08 ${key} must not be negative`,()=>invalid(dag([eq(literal('1'),'2',{numericMode:literal('APPROXIMATE'),[key]:literal('-10')})])));
await check('D08 contradictory tolerance aliases are rejected',()=>invalid(dag([eq(literal('1'),'2',{numericMode:literal('APPROXIMATE'),absTol:literal('0'),absoluteTolerance:literal('10')})])));
await check('Approximate decimal arithmetic still accepts a declared exact tolerance',()=>passed(dag([eq(literal({numberType:'DECIMAL',value:'0.30000000000000004'}),{numberType:'DECIMAL',value:'0.3'},{numericMode:literal('APPROXIMATE'),absTol:literal('0.000000000001')})])));
for(const index of [0,1,10])await check(`D09 JSON array index ${index} selects the exact element`,()=>passed(json(JSON.stringify(Array.from({length:12},(_,i)=>i)),`$[${index}]`,index)));
await check('D09 indexes outside exact safe-integer representation are rejected',()=>invalid(json('[]','$[9007199254740993]',null)));
await check('D10 escaped apostrophes in bracket names retain exact identity',()=>passed(json(JSON.stringify({"a'b":7}),"$['a\\'b']",7)));
await check('D10 escaped backslashes in bracket names retain exact identity',()=>passed(json(JSON.stringify({'a\\b':9}),"$['a\\\\b']",9)));
await check('D11 object wildcard order follows the original JSON document',()=>passed(json('{"2":"two","1":"one","a":"letter"}','$.*',['two','one','letter'])));
await check('D11 nested object order survives selection',()=>passed(json('{"nested":{"2":"two","1":"one"}}','$.nested.*',['two','one'])));
for(const [pattern,flags] of [['^(a)\\1$',''],['^\\p{Letter}+$','u'],['(?=a)a',''],['(?<named>a)','']])await check(`D12 prohibited regex ${pattern} is rejected`,()=>{assert.ok(runtime.validateRegex(pattern,flags).length>0);invalid(dag([{op:'ASSERT_MATCH',inputs:{actual:literal('aa'),pattern:literal(pattern),flags:literal(flags)}}]));});
await check('D12 escaped literal backslashes do not become backreferences',()=>{assert.deepEqual(plain(runtime.validateRegex('^\\\\1$')),[]);});
await check('D13 XML mixed-content text preserves document order',()=>passed(xml('<r>A<b>B</b>C</r>','/r/text()',['ABC'])));
for(const text of ['<r a=">"/>',"<r a='>'/>"])await check(`D14 quoted greater-than characters are legal: ${text}`,()=>passed(xml(text,'/r/@a',['>'])));
for(const text of ['junk<r/>','<r/>junk','<r>&</r>','<r>&#0;</r>','<r>&#xD800;</r>','<r a="1"b="2"/>','<r a="<"/>','<r><!--a--b--></r>','<r>]]></r>','<![CDATA[x]]><r/>','< r/>','<r/ >'])await check(`D15 malformed XML is rejected: ${text}`,async()=>{await assert.rejects(()=>execute(xml(text,'/r/text()',[])),error=>/XML/.test(error.code||''));});
await check('D15 legal XML references and CDATA are preserved',()=>passed(xml('<r>A&#x1F9EA;<![CDATA[&<>]]>Z</r>','/r/text()',['A🧪&<>Z'])));
await check('D16 inherited names are not XML attributes',async()=>{
 const spec=xml('<r/>','/r/@constructor',[]);
 assert.equal(runtime.validateSpec(spec).valid,true,JSON.stringify(runtime.validateSpec(spec).issues));
 await assert.rejects(()=>execute(spec),error=>error.code==='XML_PATH_MISSING'&&error.disposition==='UNDETERMINED'&&error.message==='XML selector does not resolve: /r/@constructor.');
});
await check('D16 __proto__ remains an ordinary literal XML attribute',()=>passed(xml('<r __proto__="literal"/>','/r/@__proto__',['literal'])));
for(const index of ['0','00','9007199254740993'])await check(`D17 XML index ${index} fails ingestion`,()=>invalid(xml('<r><x/></r>',`/r/x[${index}]/text()`,[])));
await check('D18 a final quoted empty CSV record is not lost',()=>passed(csv('""',[['']])));
await check('D18 a final quoted empty CSV data row survives a header',()=>passed(csv('h\n""',[{h:''}],{header:literal(true)})));
await check('D18 CSV final delimiters and empty rows remain distinct',()=>passed(csv('a,\n\n""',[['a',''],[''],['']])));
await check('D19 content after a closing CSV quote is rejected',async()=>{await assert.rejects(()=>execute(csv('"a"x,b',[['ax','b']])),error=>error.code==='MALFORMED_CSV');});
await check('D20 supplementary Unicode CSV delimiters work',()=>passed(csv('a🧪b',[['a','b']],{delimiter:literal('🧪')})));
await check('D20 supplementary Unicode CSV quotes work',()=>passed(csv('🧪a,b🧪,c',[['a,b','c']],{quote:literal('🧪')})));
await check('D20 doubled supplementary Unicode CSV quotes work',()=>passed(csv('🧪a🧪🧪b🧪',[['a🧪b']],{quote:literal('🧪')})));
await check('CSV quoted newlines and doubled quotes preserve literal text',()=>passed(csv('"a\nb","c""d"',[['a\nb','c"d']])));
await check('Parsed data with a determination property is not labelled assertion evidence',async()=>{const result=await passed(dag([{op:'PARSE_JSON',inputs:{text:literal('{"determination":"SATISFIED"}')}},eq(reference('S001'),{determination:'SATISFIED'})]));assert.equal(result.observations[0].kind,'OBJECT');verificationObservations.push({checkId:'RUNTIME-EXTERNAL-DETERMINATION-DATA-ONLY',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:1840'],boundary:'Application Test IR execution: parsed claim is data, registered assertion supplies the result',expected:{parsedObservationKind:'OBJECT',nativeAssertionDetermination:'SATISFIED'},observed:{parsedObservationKind:result.observations[0].kind,nativeAssertionDetermination:result.determination},passed:true});});
// D21–D24: invalid-data dispositions, explicit XML node extraction, JSON member
// access and COUNT length. Expected codes, dispositions and values are literal.
const rejectsAs=async(spec,code,disposition,extra={})=>{const admitted=runtime.validateSpec(spec,extra.metadata?.bindings);assert.equal(admitted.valid,true,JSON.stringify(admitted.issues));let caught;try{await execute(spec,extra);}catch(error){caught=error;}assert.ok(caught,`expected ${code} but the execution completed`);assert.deepEqual({name:caught.name,code:caught.code,disposition:caught.disposition},{name:'ClosedLoopTestRuntimeError',code,disposition});};
for(const [name,spec,code] of [
 ['an unterminated CSV quote',csv('a,b\n"x,y\n',[]),'MALFORMED_CSV'],
 ['a ragged CSV row',csv('a,b\n1\n',[],{header:literal(true)}),'MALFORMED_CSV'],
 ['a mismatched XML closing tag',xml('<a><b></a>','/a',[]),'MALFORMED_XML'],
 ['an XML document type declaration',xml('<!DOCTYPE a><a/>','/a',[]),'UNSAFE_XML'],
 ['an undefined XML entity',xml('<a>&nbsp;</a>','/a',[]),'UNSUPPORTED_XML_ENTITY'],
 ['an XML 1.1 declaration',xml('<?xml version="1.1"?><a/>','/a',[]),'UNSUPPORTED_XML_DECLARATION'],
 ['SUM over a parsed object',dag([{op:'PARSE_JSON',inputs:{text:literal('{"a":1}')}},{op:'SUM',inputs:{value:reference('S001')}},eq(reference('S002'),1)]),'INVALID_INPUT_TYPE'],
 ['COUNT over a parsed number',dag([{op:'PARSE_JSON',inputs:{text:literal('5')}},{op:'COUNT',inputs:{value:reference('S001')}},eq(reference('S002','count'),1)]),'INVALID_INPUT_TYPE']
])await check(`D21 ${name} is invalid data and UNDETERMINED`,()=>rejectsAs(spec,code,'UNDETERMINED'));
await check('D21 a registered limit stays EXECUTION_FAILED and one published list owns the distinction',async()=>{
 await rejectsAs(csv('a\n'+'1\n'.repeat(100001),[]),'COLLECTION_LIMIT','EXECUTION_FAILED');
 assert.deepEqual(plain(runtime.authoringContract().executionContract.undeterminedErrorCodes),['INVALID_UTF8','JSON_PATH_MISSING','XML_PATH_MISSING','MALFORMED_JSON','UNSUPPORTED_JSON_NUMBER','DUPLICATE_JSON_MEMBER','UNSUPPORTED_NUMERIC_PRECISION','SORT_DOMAIN','COUNT_INPUT','EMPTY_COLLECTION','INTEGER_OVERFLOW','MALFORMED_CSV','MALFORMED_XML','UNSUPPORTED_XML_DECLARATION','UNSUPPORTED_XML_ENTITY','UNSAFE_XML','INVALID_INPUT_TYPE','XML_NODE_REQUIRED']);
});
const elementXml='<a><b id="1"><c>x</c></b><b id="2"><c>y</c></b></a>';
const elementSteps=[{op:'PARSE_XML',inputs:{text:literal(elementXml)}},{op:'SELECT_XML',inputs:{value:reference('S001'),path:literal('/a/b')}}];
const extracted=(extract,path,expected)=>dag([...elementSteps,{op:'SELECT_JSON_PATH',inputs:{value:reference('S002','selection'),path:literal(extract)}},{op:'SELECT_XML',inputs:{value:reference('S003','selection'),path:literal(path)}},eq(reference('S004','selection'),expected)]);
await check('D22 SELECT_XML accepts one element node explicitly extracted by SELECT_JSON_PATH',async()=>{
 const second=await passed(extracted('$[1]','/b/c/text()',['y']));assert.deepEqual(plain(second.actual),['y']);
 const first=await passed(extracted('$[0]','/b/@id',['1']));assert.deepEqual(plain(first.actual),['1']);
 assert.deepEqual(plain(runtime.operationContracts().SELECT_XML.inputs.value.acceptedExtractionOperations),['SELECT_JSON_PATH']);
});
await check('D22 an element-result array is never implicitly unwrapped',async()=>{
 const direct=invalid(dag([...elementSteps,{op:'SELECT_XML',inputs:{value:reference('S002','selection'),path:literal('/b')}},eq(reference('S003','selection'),[])]));
 assert.deepEqual(plain(direct.issues),['Step 2 input value requires XML_NODE but S002.selection produces VALUE.']);
 const parsedJson=invalid(dag([{op:'PARSE_JSON',inputs:{text:literal('{}')}},{op:'SELECT_XML',inputs:{value:reference('S001'),path:literal('/b')}},eq(reference('S002','selection'),[])]));
 assert.deepEqual(plain(parsedJson.issues),['Step 1 input value requires XML_NODE but S001.value produces VALUE.']);
 await rejectsAs(extracted('$','/b',[]),'XML_NODE_REQUIRED','UNDETERMINED');
});
await check('D22 a lookalike object gains no node provenance through extraction',()=>rejectsAs(dag([{op:'PARSE_JSON',inputs:{text:literal('{"n":{"name":"b","attributes":{},"children":[],"content":[]}}')}},{op:'SELECT_JSON_PATH',inputs:{value:reference('S001'),path:literal('$.n')}},{op:'SELECT_XML',inputs:{value:reference('S002','selection'),path:literal('/b')}},eq(reference('S003','selection'),[])]),'XML_NODE_REQUIRED','UNDETERMINED'));
for(const path of ['$.items.length',"$.items['0']"])await check(`D23 child selector ${path} finds no member on an array`,()=>rejectsAs(json('{"items":[7,2,3]}',path,7),'JSON_PATH_MISSING','UNDETERMINED'));
await check('D23 object members named like array properties and array indexes still resolve',async()=>{await passed(json('{"items":{"length":4,"0":"z"}}','$.items.length',4));await passed(json('{"items":{"length":4,"0":"z"}}',"$.items['0']",'z'));await passed(json('{"items":[7,2,3]}','$.items[0]',7));});
await check('D23 artifact transport metadata and bytes are not selectable structured data',async()=>{
 const bytes=new TextEncoder().encode('hello'),extra={artifacts:{P:{artifactId:'A1',filename:'p.txt',byteSize:5,bytes}},metadata:{bindings:{P:{kind:'ARTIFACT',artifactId:'A1'}}}},load={op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'P'}}};
 await rejectsAs(dag([load,{op:'SELECT_JSON_PATH',inputs:{value:reference('S001','artifact'),path:literal('$.filename')}},eq(reference('S002','selection'),'p.txt')]),'INVALID_INPUT_TYPE','UNDETERMINED',extra);
 await rejectsAs(dag([{op:'SELECT_JSON_PATH',inputs:{value:{bindingRef:'P'},path:literal('$.byteSize')}},eq(reference('S001','selection'),5)]),'INVALID_INPUT_TYPE','UNDETERMINED',extra);
 await rejectsAs(dag([load,{op:'READ_BYTES',inputs:{artifact:reference('S001','artifact')}},{op:'SELECT_JSON_PATH',inputs:{value:reference('S002','bytes'),path:literal("$['0']")}},eq(reference('S003','selection'),104)]),'INVALID_INPUT_TYPE','UNDETERMINED',extra);
 const canonical=await execute(dag([{op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'SOURCE'}}},{op:'SELECT_JSON_PATH',inputs:{value:reference('S001','artifact'),path:literal('$.filename')}},eq(reference('S002','selection'),'x')]),{canonicalBindings:{SOURCE:{value:{filename:'x',byteSize:1}}},metadata:{bindings:{SOURCE:{kind:'CANONICAL_VALUE',canonicalKey:'SOURCE'}}}});assert.equal(canonical.determination,'SATISFIED');
});
for(const length of [99999,100000,100001,150000])await check(`D24 COUNT returns byte length and UTF-16 length ${length} without the collection limit`,async()=>{
 const extra={artifacts:{P:{artifactId:'A1',bytes:new Uint8Array(length).fill(97)}},metadata:{bindings:{P:{kind:'ARTIFACT',artifactId:'A1'}}}},read=[{op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'P'}}},{op:'READ_BYTES',inputs:{artifact:reference('S001','artifact')}}];
 const byteCount=await execute(dag([...read,{op:'COUNT',inputs:{value:reference('S002','bytes')}},eq(reference('S003','count'),length)]),extra);assert.equal(byteCount.determination,'SATISFIED');assert.equal(byteCount.actual,length);
 const textCount=await execute(dag([...read,{op:'DECODE_UTF8',inputs:{bytes:reference('S002','bytes')}},{op:'COUNT',inputs:{value:reference('S003','text')}},eq(reference('S004','count'),length)]),extra);assert.equal(textCount.determination,'SATISFIED');assert.equal(textCount.actual,length);
});
await check('D24 COUNT keeps UTF-16 code units and the array collection limit',async()=>{
 await passed(dag([{op:'COUNT',inputs:{value:literal('a🧪')}},eq(reference('S001','count'),3)]));
 const items=size=>({canonicalBindings:{ITEMS:{value:Array(size).fill(0)}},metadata:{bindings:{ITEMS:{kind:'CANONICAL_VALUE',canonicalKey:'ITEMS'}}}}),counted=size=>dag([{op:'COUNT',inputs:{value:{bindingRef:'ITEMS'}}},eq(reference('S001','count'),size)]);
 const atLimit=await execute(counted(100000),items(100000));assert.equal(atLimit.determination,'SATISFIED');assert.equal(atLimit.actual,100000);
 await rejectsAs(counted(100001),'COLLECTION_LIMIT','EXECUTION_FAILED',items(100001));
});
await check('Corrected registry digests are reproducible and superseded executable identities fail closed',()=>{
 const registry=JSON.parse(fs.readFileSync(new URL('verification/runtime-integrity-registry.json',import.meta.url),'utf8'));
 for(const item of registry.registryDigests){context.registryDescriptorJson=JSON.stringify(item.descriptor);const descriptor=vm.runInContext('JSON.parse(registryDescriptorJson)',context);assert.equal(context.closedLoopHash.sha256Value(descriptor),item.sha256);assert.equal(runtime[item.constant],item.sha256);assert.notEqual(item.previousSha256,item.sha256);}
 const previous=registry.registryDigests.find(item=>item.constant==='OPERATION_REGISTRY_SHA256').previousSha256;
 invalid({...dag([eq(literal(true),true)]),operationRegistrySha256:previous});
});
let toleranceAliasEquality;await check('Exact tolerance aliases normalize mathematically without accepting invalid values or stale identities',async()=>{toleranceAliasEquality=await verifyTestIrToleranceAliases(runtime,value=>{context.toleranceAliasHashJson=JSON.stringify(value);return context.closedLoopHash.sha256Value(vm.runInContext('JSON.parse(toleranceAliasHashJson)',context));});});
let numericContract;await check('All shared decimal comparison and sorting consumers enforce their declared numeric domains',async()=>{numericContract=await verifyTestIrNumericContract(runtime,value=>{context.numericContractHashJson=JSON.stringify(value);return context.closedLoopHash.sha256Value(vm.runInContext('JSON.parse(numericContractHashJson)',context));});});
const externalClaimControls=verificationObservations.filter(row=>row.violation==='externalAssertionsOverridingApplicationProof'),externalClaimCounts={attempted:externalClaimControls.length,rejected:externalClaimControls.filter(row=>row.observed.accepted===false).length,accepted:externalClaimControls.filter(row=>row.observed.accepted===true).length};
verificationObservations.push({checkId:'RUNTIME-EXTERNAL-ASSERTION-NEGATIVE-POPULATION',requirementRefs:['specification/closed-loop-reliability-controlling-implementation-specification.txt:5519'],boundary:'Exactly the existing parsed JSON and artifact literal terminal-claim controls; no wider production population claim',expected:{attempted:2,rejected:2,accepted:0},observed:externalClaimCounts,passed:externalClaimCounts.attempted===2&&externalClaimCounts.rejected===2&&externalClaimCounts.accepted===0});
let canonicalObjectOrder;await check('Canonical object order, parser order and retained registry identity stay consistent',async()=>{canonicalObjectOrder=await verifyTestIrCanonicalOrder(runtime,value=>{context.canonicalOrderHashJson=JSON.stringify(value);return context.closedLoopHash.sha256Value(vm.runInContext('JSON.parse(canonicalOrderHashJson)',context));});
 // Built-in fault: a runtime that no longer accepts the previously live registry identity must fail the control.
 const runtimeSource=fs.readFileSync(new URL('test-runtime.js',import.meta.url),'utf8'),previousLiveEntry="Object.freeze({operationRegistrySha256:'aea1efab8e1c342d550653238ef2740bd625c2ec5bbadb0dbaf76fcd1034492d',";
 assert.equal(runtimeSource.split(previousLiveEntry).length,2,'The previously live registry fault must reach its one owner.');
 const faultRuntime=source=>{const faultContext={console,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView,URL,setTimeout,clearTimeout,Date,Math,Promise};faultContext.globalThis=faultContext;createVerifierRuntime(faultContext);
  vm.runInContext(fs.readFileSync(new URL('hash.js',import.meta.url),'utf8'),faultContext,{filename:'hash.js'});vm.runInContext(source,faultContext,{filename:'test-runtime.js'});
  return [faultContext.closedLoopTestRuntime,value=>{faultContext.canonicalOrderHashJson=JSON.stringify(value);return faultContext.closedLoopHash.sha256Value(vm.runInContext('JSON.parse(canonicalOrderHashJson)',faultContext));}];};
 await assert.rejects(()=>verifyPreviousLiveRegistryCompatibility(...faultRuntime(runtimeSource.replace(previousLiveEntry,"Object.freeze({operationRegistrySha256:'"+'f'.repeat(64)+"',"))),/PREVIOUS_LIVE_REGISTRY_UNCHANGED_OPERATIONS_ORACLE/,'PREVIOUS_LIVE_REGISTRY_FAULT_ORACLE: a runtime without the previously live registry passed.');
 canonicalObjectOrder.previousLiveRegistryFaultDetected=true;
 // Built-in faults: a runtime that drops a listed build, or accepts an unlisted one, must fail the build control.
 const listedBuild="Object.freeze({runtimeBuildIdentity:'build-sha256-f2550aabb85b62dea0dce1ae9b652a5ec3b8bb869c70b95a9880cce0d318eccc',",anyBuild="const build=PREVIOUSLY_LIVE_BUILDS.find(entry=>entry.runtimeBuildIdentity===identity?.runtimeBuildIdentity);";
 for(const anchor of [listedBuild,anyBuild])assert.equal(runtimeSource.split(anchor).length,2,'A previously live build fault must reach its one owner.');
 await assert.rejects(()=>verifyPreviouslyLiveBuildResults(...faultRuntime(runtimeSource.replace(listedBuild,"Object.freeze({runtimeBuildIdentity:'build-sha256-"+'f'.repeat(64)+"',"))),/PREVIOUS_LIVE_BUILD_RESULT_ORACLE previous-live-build-unchanged-operations/,'PREVIOUS_LIVE_BUILD_DROPPED_FAULT_ORACLE: a runtime without a listed build passed.');
 canonicalObjectOrder.previousLiveBuildDroppedFaultDetected=true;
 await assert.rejects(()=>verifyPreviouslyLiveBuildResults(...faultRuntime(runtimeSource.replace(anyBuild,"const build=PREVIOUSLY_LIVE_BUILDS.find(entry=>entry.runtimeBuildIdentity===identity?.runtimeBuildIdentity)||PREVIOUSLY_LIVE_BUILDS[0];"))),/PREVIOUS_LIVE_BUILD_RESULT_ORACLE previous-live-build-unknown-build/,'PREVIOUS_LIVE_BUILD_UNKNOWN_FAULT_ORACLE: a runtime that accepts an unlisted build passed.');
 canonicalObjectOrder.unknownBuildFaultDetected=true;});
const report={canonicalObjectOrder,toleranceAliasEquality,numericContract,verifyTestRuntimeIntegrity:cases.every(item=>item.result==='PASS')?'PASS':'FAIL',runtimeSourceSha256:createHash('sha256').update(fs.readFileSync(new URL('test-runtime.js',import.meta.url))).digest('hex'),cases:cases.length,passed:cases.filter(item=>item.result==='PASS').length,failed:cases.filter(item=>item.result==='FAIL').length,results:cases,verificationObservations};
const reportPath=process.argv.find(value=>value.startsWith('--integrity-report='))?.slice('--integrity-report='.length);
if(reportPath)fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
assert.equal(report.failed,0,`${report.failed} native runtime integrity regressions failed.`);
