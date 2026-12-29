import assert from 'node:assert/strict';
import {isolatedVerifierWorkerClass} from './verifier-runtime.mjs';
const plain=value=>JSON.parse(JSON.stringify(value));
const literal=value=>({literal:value});
// §§21.6/34.1/42: source documents preserve source order, while canonical
// structured values use the same scalar key order as their immutable identity.
export async function verifyTestIrCanonicalOrder(runtime,hashValue){
 const base={version:runtime.SPEC_VERSION,languageVersion:runtime.TEST_IR_LANGUAGE_VERSION,operationRegistryVersion:runtime.OPERATION_REGISTRY_VERSION,operationRegistrySha256:runtime.OPERATION_REGISTRY_SHA256};
 const spec=value=>({...base,steps:[{stepId:'S001',op:'SELECT_JSON_PATH',inputs:{value:literal(value),path:literal('$.*')}},{stepId:'S002',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S001',output:'selection'},expected:literal(['ten','two','a','b','bmp','astral'])}}],result:{stepRef:'S002',output:'assertion'}});
 const objects=[{b:'b',a:'a','2':'two','10':'ten','\u{10000}':'astral','\ue000':'bmp'},{'\ue000':'bmp','\u{10000}':'astral','10':'ten','2':'two',a:'a',b:'b'}],cases=[],literalResults=[];
 for(const [index,value]of objects.entries()){const definition=spec(value),before=JSON.stringify(definition),result=await runtime.execute({spec:definition,metadata:{bindings:{}}});assert.equal(result.determination,'SATISFIED','TEST_IR_CANONICAL_LITERAL_ORDER_ORACLE '+index);assert.deepEqual(plain(result.actual),['ten','two','a','b','bmp','astral']);assert.equal(JSON.stringify(definition),before,'TEST_IR_CANONICAL_SOURCE_PRESERVATION_ORACLE');literalResults.push(result);cases.push({caseId:'literal-'+index,actual:plain(result.actual),hash:result.testSpecSha256});}
 assert.equal(literalResults[0].testSpecSha256,literalResults[1].testSpecSha256,'TEST_IR_CANONICAL_LITERAL_HASH_EQUIVALENCE_ORACLE');
 const canonicalSpec=spec(null);canonicalSpec.steps[0].inputs.value={bindingRef:'OBJECT'};const canonicalResults=[];
 for(const [index,value]of objects.entries()){const valueSha256=hashValue(value),result=await runtime.execute({spec:canonicalSpec,canonicalBindings:{OBJECT:{canonicalKey:'SELECTED_OBJECT',valueSha256,value}},metadata:{bindings:{OBJECT:{kind:'CANONICAL_VALUE',canonicalKey:'SELECTED_OBJECT',valueSha256}}}});assert.equal(result.determination,'SATISFIED','TEST_IR_CANONICAL_BINDING_ORDER_ORACLE '+index);assert.deepEqual(plain(result.actual),['ten','two','a','b','bmp','astral']);canonicalResults.push(result);cases.push({caseId:'canonical-'+index,actual:plain(result.actual),valueSha256});}
 assert.deepEqual(plain(canonicalResults[0].inputCanonicalIdentities),plain(canonicalResults[1].inputCanonicalIdentities),'TEST_IR_CANONICAL_BINDING_HASH_EQUIVALENCE_ORACLE');
 const parser=(op,text,expected,settings={})=>({...base,steps:[{stepId:'S001',op,inputs:{text:literal(text),...settings}},{stepId:'S002',op:'SELECT_JSON_PATH',inputs:{value:{stepRef:'S001',output:'value'},path:literal(op==='PARSE_CSV'?'$[0].*':'$.*')}},{stepId:'S003',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S002',output:'selection'},expected:literal(expected)}}],result:{stepRef:'S003',output:'assertion'}});
 for(const [caseId,definition,expected]of [
  ['parsed-json-order-a',parser('PARSE_JSON','{"b":"b","a":"a","2":"two","10":"ten","𐀀":"astral","":"bmp"}',['b','a','two','ten','astral','bmp']),['b','a','two','ten','astral','bmp']],
  ['parsed-json-order-b',parser('PARSE_JSON','{"a":"a","b":"b"}',['a','b']),['a','b']],
  ['parsed-csv-reverse-numeric-header-order',parser('PARSE_CSV','10,2,b,a\nten,two,b,a',['ten','two','b','a'],{delimiter:literal(','),header:literal(true),quote:literal('"'),newline:literal('LF'),encoding:literal('UTF-8')}),['ten','two','b','a']],
  ['parsed-csv-header-order',parser('PARSE_CSV','2,10,b,a\ntwo,ten,b,a',['two','ten','b','a'],{delimiter:literal(','),header:literal(true),quote:literal('"'),newline:literal('LF'),encoding:literal('UTF-8')}),['two','ten','b','a']]
 ]){const result=await runtime.execute({spec:definition,metadata:{bindings:{}}});assert.equal(result.determination,'SATISFIED','TEST_IR_PARSER_DOCUMENT_ORDER_ORACLE '+caseId);assert.deepEqual(plain(result.actual),expected);cases.push({caseId,actual:plain(result.actual),hash:result.testSpecSha256});}
 const freshSpec=spec(objects[0]),freshHash=hashValue(freshSpec),fields={TEST_ID:'SYNTHETIC-IDENTITY-CONTROL',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_SPEC:freshSpec,EXECUTABLE_INPUT_BINDINGS:{},EXECUTABLE_SPEC_SHA256:freshHash};assert.equal(runtime.supports({fields}),true,'TEST_IR_CURRENT_ACCEPTED_IDENTITY_ORACLE');
 let workerLaunches=0;class MustNotLaunch{constructor(){workerLaunches++;throw Error('stale definition reached worker');}}
 for(const [caseId,change]of [['wrong-hash',f=>f.EXECUTABLE_SPEC_SHA256='0'.repeat(64)],['missing-hash',f=>delete f.EXECUTABLE_SPEC_SHA256],['empty-hash',f=>f.EXECUTABLE_SPEC_SHA256=''],['null-hash',f=>f.EXECUTABLE_SPEC_SHA256=null]]){const test={fields:structuredClone(fields)};change(test.fields);assert.equal(runtime.supports(test),false,'TEST_IR_STALE_CAPABILITY_ORACLE '+caseId);const result=await runtime.executeTest(test,{}, {},{Worker:MustNotLaunch});assert.equal(result.failure.code,'STALE_EXECUTABLE_SPEC_IDENTITY','TEST_IR_STALE_EXECUTION_ORACLE '+caseId);assert.equal(result.determination,'UNDETERMINED');assert.deepEqual(plain(result.observations),[]);cases.push({caseId,code:result.failure.code,workerStarted:false});}
 const priorDigest='21b4c97a596fecd7ec5dca7788ded488827ef71c0aee3a041f89bd19d0eede00';
 const unaffected={...base,operationRegistrySha256:priorDigest,steps:[{stepId:'S001',op:'ASSERT_EQ',inputs:{actual:literal(true),expected:literal(true)}}],result:{stepRef:'S001',output:'assertion'}};
 const retained={fields:{...fields,EXECUTABLE_SPEC:unaffected,EXECUTABLE_SPEC_SHA256:hashValue(unaffected)}};
 assert.equal(runtime.validateSpec(unaffected,{}).valid,false,'TEST_IR_NEW_AUTHOR_PRIOR_REGISTRY_ORACLE');
 assert.equal(runtime.supports(retained),true,'TEST_IR_RETAINED_EXPLICIT_COMPATIBILITY_ORACLE');
 assert.deepEqual(plain(runtime.normalizeTestSpec(retained)),unaffected);
 const oldReceipt=await runtime.execute({spec:runtime.normalizeTestSpec(retained),metadata:{bindings:{}}});
 assert.equal(oldReceipt.determination,'SATISFIED');assert.equal(oldReceipt.operationRegistrySha256,priorDigest,'TEST_IR_PRIOR_RECEIPT_IDENTITY_ORACLE');assert.equal(oldReceipt.testSpecSha256,retained.fields.EXECUTABLE_SPEC_SHA256);assert.equal(oldReceipt.jsonSelectorRegistrySha256,null);
 cases.push({caseId:'prior-explicit-unaffected',determination:oldReceipt.determination,operationRegistrySha256:oldReceipt.operationRegistrySha256,testSpecSha256:oldReceipt.testSpecSha256});
 const legacy={version:'closed-loop-test-spec/1',steps:[{op:'LOAD_ARTIFACT',binding:'VALUE'},{op:'ASSERT_EQ',value:true}]};
 const legacyPrior={...base,operationRegistrySha256:priorDigest,steps:[{stepId:'S001',op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'VALUE'}}},{stepId:'S002',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S001',output:'artifact'},expected:literal(true)}}],result:{stepRef:'S002',output:'assertion'}};
 const retainedLegacy={fields:{...fields,EXECUTABLE_SPEC:legacy,EXECUTABLE_INPUT_BINDINGS:{VALUE:{kind:'CANONICAL_VALUE',canonicalKey:'VALUE'}},EXECUTABLE_SPEC_SHA256:hashValue(legacyPrior)}};
 assert.equal(runtime.supports(retainedLegacy),true,'TEST_IR_RETAINED_LEGACY_COMPATIBILITY_ORACLE');assert.deepEqual(plain(runtime.normalizeTestSpec(retainedLegacy)),legacyPrior);
 // Execute the production worker entry in an isolated Node worker. A bridge
 // that calls execute directly misses the worker's own admission boundary.
 let priorPayload;const NativeWorker=isolatedVerifierWorkerClass();class ObservedWorker extends NativeWorker{postMessage(payload,transfer){priorPayload=payload;super.postMessage(payload,transfer);}}
 const priorWorker=await runtime.executeTest(retainedLegacy,{}, {VALUE:{value:true}}, {Worker:ObservedWorker});assert.equal(priorWorker.determination,'SATISFIED');assert.equal(priorPayload.spec.operationRegistrySha256,priorDigest);assert.equal(priorWorker.operationRegistrySha256,priorDigest);assert.equal(priorWorker.testSpecSha256,retainedLegacy.fields.EXECUTABLE_SPEC_SHA256);
 cases.push({caseId:'prior-legacy-exact-hash',determination:priorWorker.determination,operationRegistrySha256:priorWorker.operationRegistrySha256,testSpecSha256:priorWorker.testSpecSha256,actualIsolatedWorker:true});
 for(const [caseId,mutate,code]of [
  ['prior-unknown-registry',t=>{t.fields.EXECUTABLE_SPEC.operationRegistrySha256='1'.repeat(64);t.fields.EXECUTABLE_SPEC_SHA256=hashValue(t.fields.EXECUTABLE_SPEC);},'INVALID_TEST_IR'],
  ['prior-changed-content',t=>t.fields.EXECUTABLE_SPEC.steps[0].inputs.actual.literal=false,'STALE_EXECUTABLE_SPEC_IDENTITY'],
  ['prior-invalid-input',t=>{t.fields.EXECUTABLE_SPEC.steps[0].inputs.forbidden=literal(true);t.fields.EXECUTABLE_SPEC_SHA256=hashValue(t.fields.EXECUTABLE_SPEC);},'INVALID_TEST_IR'],
  ['prior-unused-selector',t=>{t.fields.EXECUTABLE_SPEC.steps.unshift({stepId:'S000',op:'SELECT_JSON_PATH',inputs:{value:literal({b:1,a:2}),path:literal('$.*')}});t.fields.EXECUTABLE_SPEC_SHA256=hashValue(t.fields.EXECUTABLE_SPEC);},'INVALID_TEST_IR']
 ]){const test=structuredClone(retained);mutate(test);assert.equal(runtime.supports(test),false,'TEST_IR_BOUNDED_COMPATIBILITY_REJECTION_ORACLE '+caseId);const result=await runtime.executeTest(test,{}, {},{Worker:MustNotLaunch});assert.equal(result.failure.code,code,'TEST_IR_COMPATIBILITY_FAILURE_ROUTE_ORACLE '+caseId);assert.equal(result.determination,'UNDETERMINED');assert.deepEqual(plain(result.observations),[]);cases.push({caseId,code,workerStarted:false});}
 for(const [caseId,mutate]of [['prior-legacy-wrong-hash',t=>t.fields.EXECUTABLE_SPEC_SHA256='0'.repeat(64)],['prior-legacy-changed-content',t=>t.fields.EXECUTABLE_SPEC.steps[1].value=false]]){const test=structuredClone(retainedLegacy);mutate(test);assert.equal(runtime.supports(test),false,'TEST_IR_BOUNDED_LEGACY_COMPATIBILITY_ORACLE '+caseId);const result=await runtime.executeTest(test,{}, {},{Worker:MustNotLaunch});assert.equal(result.failure.code,'STALE_EXECUTABLE_SPEC_IDENTITY');cases.push({caseId,code:result.failure.code,workerStarted:false});}
 cases.push(...await verifyPreviousLiveRegistryCompatibility(runtime,hashValue));
 cases.push(...await verifyPreviouslyLiveBuildResults(runtime,hashValue));
 const stale={...freshSpec,operationRegistrySha256:priorDigest};assert.equal(runtime.validateSpec(stale,{}).valid,false,'TEST_IR_SUPERSEDED_DAG_ORACLE');assert(runtime.validateSpec(stale,{}).issues.includes('Operation registry digest does not match the current registered semantics.'));assert.equal(runtime.supports({fields:{...fields,EXECUTABLE_SPEC:stale,EXECUTABLE_SPEC_SHA256:hashValue(stale)}}),false,'TEST_IR_PRIOR_SELECTOR_NOT_COMPATIBLE_ORACLE');assert.equal(workerLaunches,0);
 return {passed:true,checkId:'test-ir.canonical-object-order',cases,literalHashEqual:true,canonicalBindingHashEqual:true,parserDocumentOrderPreserved:true,staleDagRejected:true,priorCompatibilityBounded:true,priorReceiptIdentityPreserved:true,workerLaunches,boundary:'Production runtime and actual isolated worker entry, declared spec hashing, accepted-record native capability and pre-worker stale refusal; no native browser or project acceptance/storage/gate claim.',synthetic:true,actualBrowser:false};
}

// The batch 1/2 build published operation registry aea1efab…; its accepted native definitions are retained in projects
// that build saved. One whose operations are all unchanged since then and that reads only artifact bindings stays
// supported with its original identity; a changed operation, a canonical-value binding or changed content is refused
// before any worker starts. Throws when the runtime does not accept that prior.
export async function verifyPreviousLiveRegistryCompatibility(runtime,hashValue){
 const previousLive='aea1efab8e1c342d550653238ef2740bd625c2ec5bbadb0dbaf76fcd1034492d',cases=[];
 const base={version:runtime.SPEC_VERSION,languageVersion:runtime.TEST_IR_LANGUAGE_VERSION,operationRegistryVersion:runtime.OPERATION_REGISTRY_VERSION,operationRegistrySha256:previousLive};
 assert.notEqual(runtime.OPERATION_REGISTRY_SHA256,previousLive,'The previously live registry identity is not the current one.');
 const product={...base,steps:[{stepId:'S001',op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'PRODUCT'}}},{stepId:'S002',op:'READ_BYTES',inputs:{artifact:{stepRef:'S001',output:'artifact'}}},{stepId:'S003',op:'DECODE_UTF8',inputs:{bytes:{stepRef:'S002',output:'bytes'}}},{stepId:'S004',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S003',output:'text'},expected:literal('VERIFIED\n')}}],result:{stepRef:'S004',output:'assertion'}};
 const bindings={PRODUCT:{filename:'result.txt',source:'CURRENT_PRODUCT'}};
 const retained=(spec,inputBindings=bindings)=>({fields:{TEST_ID:'SYNTHETIC-PREVIOUS-LIVE-REGISTRY',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_SPEC:spec,EXECUTABLE_INPUT_BINDINGS:inputBindings,EXECUTABLE_SPEC_SHA256:hashValue(spec)}});
 assert.equal(runtime.validateSpec(product,bindings).valid,false,'PREVIOUS_LIVE_REGISTRY_NEW_AUTHOR_ORACLE: a new definition cannot use the previously live registry.');
 assert.equal(runtime.supports(retained(product)),true,'PREVIOUS_LIVE_REGISTRY_UNCHANGED_OPERATIONS_ORACLE: a retained definition of unchanged operations on an artifact binding is unsupported.');
 assert.deepEqual(plain(runtime.normalizeTestSpec(retained(product))),product,'PREVIOUS_LIVE_REGISTRY_IDENTITY_PRESERVED_ORACLE');
 cases.push({caseId:'previous-live-registry-unchanged-operations',supported:true,operationRegistrySha256:previousLive});
 const assertion={...base,steps:[{stepId:'S001',op:'ASSERT_EQ',inputs:{actual:literal('VERIFIED'),expected:literal('VERIFIED')}}],result:{stepRef:'S001',output:'assertion'}};
 const receipt=await runtime.execute({spec:runtime.normalizeTestSpec(retained(assertion,{})),metadata:{bindings:{}}});
 assert.equal(receipt.determination,'SATISFIED');assert.equal(receipt.operationRegistrySha256,previousLive,'PREVIOUS_LIVE_REGISTRY_RECEIPT_IDENTITY_ORACLE');
 cases.push({caseId:'previous-live-registry-receipt-identity',determination:receipt.determination,operationRegistrySha256:receipt.operationRegistrySha256});
 // Each refused form is valid under the current registry, so only the previous-live compatibility bound refuses it.
 const counted={...product,steps:[...product.steps.slice(0,3),{stepId:'S004',op:'COUNT',inputs:{value:{stepRef:'S003',output:'text'}}},{stepId:'S005',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S004',output:'count'},expected:literal(9)}}],result:{stepRef:'S005',output:'assertion'}};
 const canonicalBindings={PRODUCT:{kind:'CANONICAL_VALUE',canonicalKey:'PRODUCT'}};
 for(const [spec,inputBindings] of [[counted,bindings],[product,canonicalBindings]])assert.equal(runtime.validateSpec({...spec,operationRegistrySha256:runtime.OPERATION_REGISTRY_SHA256},inputBindings).valid,true,'PREVIOUS_LIVE_REGISTRY_CONTROL_VALID_ORACLE');
 let workerLaunches=0;class MustNotLaunch{constructor(){workerLaunches++;throw Error('refused previous-live definition reached worker');}}
 for(const [caseId,test,code]of [
  ['previous-live-registry-changed-operation',retained(counted),'INVALID_TEST_IR'],
  ['previous-live-registry-canonical-binding',retained(product,canonicalBindings),'INVALID_TEST_IR'],
  ['previous-live-registry-changed-content',(test=>{test.fields.EXECUTABLE_SPEC.steps[3].inputs.expected.literal='CHANGED';return test;})(structuredClone(retained(product))),'STALE_EXECUTABLE_SPEC_IDENTITY']
 ]){assert.equal(runtime.supports(test),false,'PREVIOUS_LIVE_REGISTRY_BOUNDED_ORACLE '+caseId);const result=await runtime.executeTest(test,{}, {},{Worker:MustNotLaunch});assert.equal(result.failure.code,code,'PREVIOUS_LIVE_REGISTRY_FAILURE_ROUTE_ORACLE '+caseId);assert.equal(result.determination,'UNDETERMINED');cases.push({caseId,code,workerStarted:false});}
 assert.equal(workerLaunches,0);
 return cases;
}

// A result an earlier live build recorded stays current only for a listed build identity, only when it completed with a
// real outcome on a registry that build accepted, no operation it declares changed meaning since that build and, for the
// batch 1/2 build, only on artifact bindings. Throws when a
// listed build is refused or an unlisted one is accepted.
export async function verifyPreviouslyLiveBuildResults(runtime,hashValue){
 const batch12='build-sha256-f2550aabb85b62dea0dce1ae9b652a5ec3b8bb869c70b95a9880cce0d318eccc',batch3='build-sha256-27c0b73b26b38654cf47d894ae05241180993271785b2153dd6a0a49e82a5d40',cloudflare='build-sha256-1b398b33e3df3e053f75442d5681324f3c12b6d6664727b3f1c321d942a64112',unknown='build-sha256-'+'2'.repeat(64),cases=[];
 const test=(spec,bindings={})=>({fields:{TEST_ID:'SYNTHETIC-PREVIOUS-LIVE-BUILD',EXECUTION_MODE:'APPLICATION_DETERMINISTIC',REQUIRED_CAPABILITY:'CLOSED_LOOP_TEST_IR',EXECUTABLE_KIND:'TEST_IR',EXECUTABLE_SPEC_VERSION:'closed-loop-test-spec/1',EXECUTABLE_SPEC:spec,EXECUTABLE_INPUT_BINDINGS:bindings,EXECUTABLE_SPEC_SHA256:hashValue(spec)}});
 const dag=(registry,steps)=>({version:runtime.SPEC_VERSION,languageVersion:runtime.TEST_IR_LANGUAGE_VERSION,operationRegistryVersion:runtime.OPERATION_REGISTRY_VERSION,operationRegistrySha256:registry,steps,result:{stepRef:steps.at(-1).stepId,output:'assertion'}});
 const previous='aea1efab8e1c342d550653238ef2740bd625c2ec5bbadb0dbaf76fcd1034492d',current=runtime.OPERATION_REGISTRY_SHA256;
 const unchanged=test(dag(previous,[{stepId:'S001',op:'ASSERT_EQ',inputs:{actual:literal('VERIFIED'),expected:literal('VERIFIED')}}]));
 const counted=test(dag(current,[{stepId:'S001',op:'COUNT',inputs:{value:literal('VERIFIED')}},{stepId:'S002',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S001',output:'count'},expected:literal(8)}}]));
 const canonical=test(dag(current,[{stepId:'S001',op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'VALUE'}}},{stepId:'S002',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S001',output:'artifact'},expected:literal(true)}}]),{VALUE:{kind:'CANONICAL_VALUE',canonicalKey:'VALUE'}});
 const NativeWorker=isolatedVerifierWorkerClass(),result=async(definition,canonicalBindings={})=>runtime.executeTest(definition,{},canonicalBindings,{Worker:NativeWorker});
 const retainedPrior='21b4c97a596fecd7ec5dca7788ded488827ef71c0aee3a041f89bd19d0eede00';
 const priorCounted=test(dag(retainedPrior,[{stepId:'S001',op:'COUNT',inputs:{value:literal('VERIFIED')}},{stepId:'S002',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S001',output:'count'},expected:literal(8)}}]));
 const currentAssertion=test(dag(current,[{stepId:'S001',op:'ASSERT_EQ',inputs:{actual:literal('VERIFIED'),expected:literal('VERIFIED')}}]));
 const unreadable=test(dag(previous,[{stepId:'S001',op:'LOAD_ARTIFACT',inputs:{binding:{bindingRef:'PRODUCT'}}},{stepId:'S002',op:'READ_BYTES',inputs:{artifact:{stepRef:'S001',output:'artifact'}}},{stepId:'S003',op:'DECODE_UTF8',inputs:{bytes:{stepRef:'S002',output:'bytes'}}},{stepId:'S004',op:'ASSERT_EQ',inputs:{actual:{stepRef:'S003',output:'text'},expected:literal('VERIFIED')}}]),{PRODUCT:{filename:'result.txt',source:'CURRENT_PRODUCT'}});
 const results=new Map([[unchanged,await result(unchanged)],[counted,await result(counted)],[canonical,await result(canonical,{VALUE:{value:true}})],[priorCounted,await result(priorCounted)],[currentAssertion,await result(currentAssertion)],[unreadable,await result(unreadable)]]);
 assert.equal(results.get(unreadable).determination,'UNDETERMINED','PREVIOUS_LIVE_BUILD_FAILED_EXECUTION_SETUP_ORACLE');
 const current_=(definition,build)=>{const recorded={...results.get(definition),runtimeBuildIdentity:build??results.get(definition).runtimeBuildIdentity};const checked=runtime.nativeExecutionIdentity(definition,recorded);return {valid:checked.valid,codes:checked.issues.map(issue=>issue.code+': '+issue.message)};};
 for(const definition of results.keys()){if(definition!==unreadable)assert.equal(results.get(definition).determination,'SATISFIED');assert.equal(current_(definition).valid,true,'PREVIOUS_LIVE_BUILD_SAME_BUILD_CONTROL_ORACLE '+JSON.stringify(current_(definition).codes));}
 for(const [caseId,definition,build,valid] of [
  ['previous-live-build-unchanged-operations',unchanged,batch12,true],
  ['previous-live-build-batch3-current-registry',counted,batch3,true],
  ['previous-live-build-unknown-build',unchanged,unknown,false],
  ['previous-live-build-changed-operation',priorCounted,batch12,false],
  ['previous-live-build-canonical-binding',canonical,batch12,false],
  ['previous-live-build-batch3-canonical-binding',canonical,batch3,true],
  ['previous-live-build-failed-execution',unreadable,batch12,false],
  ['previous-live-build-registry-not-in-build',currentAssertion,batch12,false],
  ['previous-live-build-cloudflare-current-registry',counted,cloudflare,true]
 ]){const checked=current_(definition,build);assert.equal(checked.valid,valid,'PREVIOUS_LIVE_BUILD_RESULT_ORACLE '+caseId+' '+JSON.stringify(checked.codes));if(!valid)assert.deepEqual(plain(checked.codes),['NATIVE_EXECUTION_IDENTITY_MISMATCH: runtimeBuildIdentity does not match the accepted definition and loaded runtime.'],'PREVIOUS_LIVE_BUILD_REFUSAL_UNCHANGED_ORACLE '+caseId);cases.push({caseId,runtimeBuildIdentity:build,current:checked.valid});}
 return cases;
}
